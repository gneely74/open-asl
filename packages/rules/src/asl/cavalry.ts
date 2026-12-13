import type { Action, Ctx, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { byId, defOf, hexOf, isVehicleDef, personnelInHex } from '../common/pieces';
import { locOf } from '../common/location';
import { PHASE_DECISION, askPhaseOwner } from '../common/turn';
import {
  T,
  inMelee,
  isBroken,
  isCx,
  isGoodOrder,
  isPinned,
  mmc,
  pieceOf,
  setTags,
  smc,
} from '../sk1/status';
import { terrainOf } from '../sk1/terrain';

/*
 * Full ASL Cavalry (ASLRB A13.1–A13.6).
 *
 * - A13.1 Cavalry: Any Personnel unit riding a horse (`tags.mounted === true`). Dismounting turns it
 *   into Infantry and leaves an unmounted Horse counter in the hex (`dismountedHorses[hex]`).
 * - A13.31 / A13.34 / A13.36 Movement & Gallop: Mounted Cavalry have a 12 MF allowance; declaring a
 *   Gallop during the owner's MPh (`cavalry.gallop`) sets `tags.gallop === true` and raises the
 *   allowance to 14 MF.
 * - A13.31 Mounting & Dismounting: Good Order Personnel may dismount (`cavalry.dismount`) or remount
 *   an available unmounted horse in the same hex (`cavalry.mount`) during the owner's MPh.
 * - A13.5 Vulnerability: Mounted Cavalry suffer a -2 IFT DRM when fired upon (not cumulative with
 *   FFMO/FFNAM; NA to minefields).
 * - A13.1 / A11.11 / A11.4 Close Combat: Mounted Cavalry suffer a -1 CC DRM when attacked as Riders
 *   and a +2 Ambush drm.
 * - A13.51 / A13.511 Horse Casualty & Panic Checks: When a mounted unit breaks, its horse bolts and
 *   is removed from play (`outcome: 'bolted'`); when attacked by fire causing KIA/K or eliminated,
 *   the horse suffers a casualty (`outcome: 'casualty'`); otherwise fire results record a survival
 *   check (`outcome: 'survived'`).
 */

export const CAVALRY_EXT = 'asl.cavalry';
export const MOUNTED_TAG = 'mounted';
export const GALLOP_TAG = 'gallop';

export const CAVALRY_MOUNTED_MF = 12;
export const CAVALRY_GALLOP_MF = 14;

export interface CavalryHorseCheckEvent {
  unit: PieceId;
  hex: HexId | null;
  reason: string;
  outcome: 'bolted' | 'casualty' | 'survived';
  dr?: [number, number];
}

export interface CavalryState {
  /** Number of unmounted Horse counters currently in each hex. */
  dismountedHorses: Record<HexId, number>;
  /** Horse Casualty / Panic checks recorded during play. */
  horseChecks: CavalryHorseCheckEvent[];
}

export type CavalryMountAction = Action & {
  type: 'cavalry.mount';
  unit: PieceId;
};

export type CavalryDismountAction = Action & {
  type: 'cavalry.dismount';
  unit: PieceId;
};

export type CavalryGallopAction = Action & {
  type: 'cavalry.gallop';
  unit: PieceId;
};

export interface CavalryMountedEvent {
  unit: PieceId;
  hex: HexId;
}

export interface CavalryDismountedEvent {
  unit: PieceId;
  hex: HexId;
}

export interface CavalryGallopEvent {
  unit: PieceId;
  hex: HexId;
  mfAllowance: number;
}

const GALLOP_PROHIBITED_TERRAINS = new Set([
  'marsh',
  'deep_stream',
  'deep-stream',
  'water',
  'water_obstacle',
  'water-obstacle',
]);

const EMPTY_STATE: CavalryState = {
  dismountedHorses: {},
  horseChecks: [],
};

function isPersonnelUnit(env: QueryEnv, p: Piece): boolean {
  return !isVehicleDef(defOf(env, p)) && (!!mmc(env, p) || !!smc(env, p));
}

/** Current Cavalry state from `state.ext[CAVALRY_EXT]`. */
export function cavalryState(env: QueryEnv): CavalryState {
  return (env.state.ext[CAVALRY_EXT] as CavalryState | undefined) ?? EMPTY_STATE;
}

/** True if piece `p` is currently mounted Cavalry (`tags.mounted === true`; ASLRB A13.1). */
export function isMounted(p: Piece): boolean {
  return p.tags[MOUNTED_TAG] === true;
}

/** True if piece `p` is currently mounted and Galloping (`tags.gallop === true`; ASLRB A13.36). */
export function isGalloping(p: Piece): boolean {
  return isMounted(p) && p.tags[GALLOP_TAG] === true;
}

/**
 * MF allowance for mounted Cavalry (ASLRB A13.31, A13.34, A13.36):
 * 12 MF when mounted, 14 MF when Galloping, or 0 if not mounted.
 */
export function cavalryMfAllowance(env: QueryEnv, unitId: PieceId): number {
  const p = env.state.pieces[unitId];
  if (!p || !isMounted(p)) return 0;
  return isGalloping(p) ? CAVALRY_GALLOP_MF : CAVALRY_MOUNTED_MF;
}

/**
 * IFT DRM applied when firing at mounted Cavalry (ASLRB A13.5):
 * -2 while mounted, 0 otherwise. Not cumulative with FFMO/FFNAM.
 */
export function cavalryFireDrm(env: QueryEnv, unitId: PieceId): number {
  const p = env.state.pieces[unitId];
  if (!p || !isMounted(p)) return 0;
  return -2;
}

/**
 * CC DRM applied against mounted Cavalry (ASLRB A13.1, A11.11):
 * -1 while mounted, 0 otherwise.
 */
export function cavalryCcDrm(env: QueryEnv, unitId: PieceId): number {
  const p = env.state.pieces[unitId];
  if (!p || !isMounted(p)) return 0;
  return -1;
}

/**
 * Why `unitId` of `side` may not mount a horse now, or null if legal (ASLRB A13.31).
 */
export function cavalryMountIllegal(env: QueryEnv, unitId: PieceId, side: SideId): string | null {
  if (env.state.phase !== 'MPh') {
    return "Mounting a horse is only allowed during the owner's MPh (ASLRB A13.31)";
  }
  if (side !== env.state.attacker) {
    return 'Only the ATTACKER may mount a horse during their MPh (ASLRB A13.31)';
  }
  const u = env.state.pieces[unitId];
  if (!u || !isPersonnelUnit(env, u)) {
    return 'Only Personnel units may mount a horse (ASLRB A13.1)';
  }
  if (u.side !== side) return 'Not your unit (ASLRB A13.31)';
  if (u.loc.kind !== 'hex') return 'Unit is not on the map (ASLRB A13.31)';
  if (isMounted(u)) return 'Unit is already mounted (ASLRB A13.1)';
  if (isBroken(u)) return 'A broken unit cannot mount a horse (ASLRB A13.31)';
  if (isPinned(u)) return 'A pinned unit cannot mount a horse (ASLRB A13.31)';
  if (inMelee(env, locOf(env.state, u))) return 'A unit in Melee cannot mount a horse (ASLRB A13.31)';
  if (!isGoodOrder(env, u)) return 'Only Good Order Personnel may mount a horse (ASLRB A13.31)';

  const hex = hexOf(env.state, u)!;
  const available = cavalryState(env).dismountedHorses[hex] ?? 0;
  if (available <= 0) {
    return 'No unmounted horses are available in this hex (ASLRB A13.31)';
  }
  return null;
}

/**
 * Why `unitId` of `side` may not dismount now, or null if legal (ASLRB A13.31).
 */
export function cavalryDismountIllegal(env: QueryEnv, unitId: PieceId, side: SideId): string | null {
  if (env.state.phase !== 'MPh') {
    return "Dismounting is only allowed during the owner's MPh (ASLRB A13.31)";
  }
  if (side !== env.state.attacker) {
    return 'Only the ATTACKER may dismount during their MPh (ASLRB A13.31)';
  }
  const u = env.state.pieces[unitId];
  if (!u || !isPersonnelUnit(env, u)) {
    return 'Only Personnel units may dismount (ASLRB A13.1)';
  }
  if (u.side !== side) return 'Not your unit (ASLRB A13.31)';
  if (u.loc.kind !== 'hex') return 'Unit is not on the map (ASLRB A13.31)';
  if (!isMounted(u)) return 'Unit is not mounted (ASLRB A13.1)';
  if (isBroken(u)) return 'A broken unit cannot voluntarily dismount (ASLRB A13.51)';
  if (isPinned(u)) return 'A pinned unit cannot dismount (ASLRB A13.31)';
  if (inMelee(env, locOf(env.state, u))) return 'A unit in Melee cannot dismount (ASLRB A13.31)';
  if (!isGoodOrder(env, u)) return 'Only Good Order Cavalry may dismount (ASLRB A13.31)';
  return null;
}

/**
 * Why `unitId` of `side` may not declare a Gallop now, or null if legal (ASLRB A13.36).
 */
export function cavalryGallopIllegal(env: QueryEnv, unitId: PieceId, side: SideId): string | null {
  if (env.state.phase !== 'MPh') {
    return "Declaring a Gallop is only allowed during the owner's MPh (ASLRB A13.36)";
  }
  if (side !== env.state.attacker) {
    return 'Only the ATTACKER may declare a Gallop during their MPh (ASLRB A13.36)';
  }
  const u = env.state.pieces[unitId];
  if (!u || !isPersonnelUnit(env, u)) {
    return 'Only Personnel units may declare a Gallop (ASLRB A13.36)';
  }
  if (u.side !== side) return 'Not your unit (ASLRB A13.36)';
  if (u.loc.kind !== 'hex') return 'Unit is not on the map (ASLRB A13.36)';
  if (!isMounted(u)) return 'Only mounted Cavalry may declare a Gallop (ASLRB A13.36)';
  if (isGalloping(u)) return 'Unit is already Galloping (ASLRB A13.36)';
  if (isBroken(u)) return 'A broken unit cannot declare a Gallop (ASLRB A13.36)';
  if (isPinned(u)) return 'A pinned unit cannot declare a Gallop (ASLRB A13.36)';
  if (isCx(u)) return 'A CX unit cannot declare a Gallop (ASLRB A13.36)';
  if (inMelee(env, locOf(env.state, u))) return 'A unit in Melee cannot declare a Gallop (ASLRB A13.36)';
  if (!isGoodOrder(env, u)) return 'Only Good Order Cavalry may declare a Gallop (ASLRB A13.36)';

  const hex = hexOf(env.state, u)!;
  const terrain = terrainOf(env, hex);
  if (GALLOP_PROHIBITED_TERRAINS.has(terrain.id)) {
    return `Cannot declare a Gallop in ${terrain.name} (ASLRB A13.36)`;
  }
  return null;
}

/** Emit a Horse Casualty / Panic check event and dismount/remove horse if lost (ASLRB A13.51, A13.511). */
function emitHorseCheck(
  ctx: Ctx,
  unitId: PieceId,
  reason: string,
  outcome: CavalryHorseCheckEvent['outcome'],
  dr?: [number, number],
): void {
  const u = ctx.state.pieces[unitId];
  const hex = u ? hexOf(ctx.state, u) : null;
  if (u && (outcome === 'bolted' || outcome === 'casualty') && isMounted(u)) {
    setTags(ctx, unitId, { [MOUNTED_TAG]: null, [GALLOP_TAG]: null });
  }
  ctx.emit('asl.cavalry.horseCheck', {
    unit: unitId,
    hex,
    reason,
    outcome,
    ...(dr ? { dr } : {}),
  } satisfies CavalryHorseCheckEvent);
}

export const aslCavalryModule: RuleModule = {
  id: 'asl.cavalry',
  ref: 'ASLRB A13.1–A13.6',
  summary: 'Full ASL Cavalry: mount/dismount, Gallop MF allowance, mounted fire/CC DRMs, and Horse Casualty/Panic checks.',
  requires: ['common.pieces', 'sk1.status', 'sk1.movement', 'sk1.fire', 'sk1.cc'],
  install(r) {
    r.event<CavalryMountedEvent>({
      type: 'asl.cavalry.mounted',
      apply(d, payload) {
        const cur = (d.ext[CAVALRY_EXT] as CavalryState | undefined) ?? EMPTY_STATE;
        const prevCount = cur.dismountedHorses[payload.hex] ?? 0;
        const nextHorses = { ...cur.dismountedHorses };
        if (prevCount <= 1) {
          delete nextHorses[payload.hex];
        } else {
          nextHorses[payload.hex] = prevCount - 1;
        }
        d.ext[CAVALRY_EXT] = {
          ...cur,
          dismountedHorses: nextHorses,
        } satisfies CavalryState;
      },
    });

    r.event<CavalryDismountedEvent>({
      type: 'asl.cavalry.dismounted',
      apply(d, payload) {
        const cur = (d.ext[CAVALRY_EXT] as CavalryState | undefined) ?? EMPTY_STATE;
        const prevCount = cur.dismountedHorses[payload.hex] ?? 0;
        d.ext[CAVALRY_EXT] = {
          ...cur,
          dismountedHorses: {
            ...cur.dismountedHorses,
            [payload.hex]: prevCount + 1,
          },
        } satisfies CavalryState;
      },
    });

    r.event<CavalryGallopEvent>({
      type: 'asl.cavalry.gallop',
      apply() {
        // Gallop state is stored on the unit's `gallop` tag via setTags.
      },
    });

    r.event<CavalryHorseCheckEvent>({
      type: 'asl.cavalry.horseCheck',
      apply(d, payload) {
        const cur = (d.ext[CAVALRY_EXT] as CavalryState | undefined) ?? EMPTY_STATE;
        d.ext[CAVALRY_EXT] = {
          ...cur,
          horseChecks: [...cur.horseChecks, payload],
        } satisfies CavalryState;
      },
    });

    // Clear Gallop status at the end of the MPh (ASLRB A13.36).
    r.on<{ phase: string }>({
      id: 'asl.cavalry.clearGallopAtMphEnd',
      event: 'turn.phaseEnded',
      handler(ctx, ev) {
        if (ev.payload.phase !== 'MPh') return;
        for (const p of Object.values(ctx.state.pieces).sort(byId)) {
          if (p.tags[GALLOP_TAG] === true) {
            setTags(ctx, p.id, { [GALLOP_TAG]: null });
          }
        }
      },
    });

    // Horse Panic / Bolting (ASLRB A13.51): when a mounted unit breaks, its horse bolts and is removed from play.
    r.on<{ id: PieceId; tags: Record<string, unknown> }>({
      id: 'asl.cavalry.horseBoltOnBreak',
      event: 'piece.tagged',
      handler(ctx, ev) {
        if (ev.payload.tags[T.broken] !== true) return;
        const u = ctx.state.pieces[ev.payload.id];
        if (!u || !isMounted(u)) return;
        emitHorseCheck(ctx, u.id, 'Mounted unit broke; horse bolted (ASLRB A13.51)', 'bolted');
      },
    });

    // Horse Casualty on fire result (ASLRB A13.511): track horse check when mounted Cavalry is attacked.
    r.on<{ unit: PieceId; result: { kind: string }; finalDr?: number }>({
      id: 'asl.cavalry.horseCheckOnFire',
      event: 'sk1.fire.result',
      handler(ctx, ev) {
        const u = ctx.state.pieces[ev.payload.unit];
        if (!u || !isMounted(u)) return;
        const kind = ev.payload.result.kind;
        if (kind === 'KIA' || kind === 'K') {
          emitHorseCheck(ctx, u.id, `Fire attack (${kind}) killed horse (ASLRB A13.511)`, 'casualty');
        } else if (kind === 'MC' || kind === 'NMC' || kind === 'PTC') {
          emitHorseCheck(ctx, u.id, `Fire attack (${kind}) vs mounted Cavalry (ASLRB A13.511)`, 'survived');
        }
      },
    });

    // Mounted MF allowance: 12 MF mounted / 14 MF Gallop (ASLRB A13.31, A13.34, A13.36).
    // Layer 155 overrides base + leader-bonus (Cavalry receive no leader-MF bonus, A13.3) while keeping portage (layer 170).
    r.contribute({
      id: 'asl.cavalry.mf',
      query: 'unit.mf',
      layer: 155,
      ref: 'ASLRB A13.31, A13.34, A13.36',
      label: ({ unit }, env) => (isGalloping(pieceOf(env, unit)) ? '14 MF (Cavalry Gallop)' : '12 MF (mounted Cavalry)'),
      when: ({ unit }, env) => {
        const p = env.state.pieces[unit];
        return !!p && isMounted(p);
      },
      apply: (_v, { unit }, env) => cavalryMfAllowance(env, unit),
    });

    // ASLRB A13.5: -2 IFT DRM vs mounted Cavalry is not cumulative with FFMO/FFNAM.
    r.suppress<'fire.drm'>({
      id: 'asl.cavalry.noFfnam',
      query: 'fire.drm',
      target: 'sk1.drm.ffnam',
      ref: 'ASLRB A13.5',
      label: 'no FFNAM (Cavalry -2 DRM supersedes, A13.5)',
      when: ({ attack }, env) =>
        attack.targets.length > 0 &&
        attack.targets.every((u) => {
          const p = env.state.pieces[u];
          return !!p && isMounted(p);
        }),
    });

    r.suppress<'fire.drm'>({
      id: 'asl.cavalry.noFfmo',
      query: 'fire.drm',
      target: 'sk1.drm.ffmo',
      ref: 'ASLRB A13.5',
      label: 'no FFMO (Cavalry -2 DRM supersedes, A13.5)',
      when: ({ attack }, env) =>
        attack.targets.length > 0 &&
        attack.targets.every((u) => {
          const p = env.state.pieces[u];
          return !!p && isMounted(p);
        }),
    });

    // ASLRB A13.5: -2 IFT DRM when firing at mounted Cavalry (NA vs minefield attacks).
    r.contribute({
      id: 'asl.cavalry.fireDrm',
      query: 'fire.unitDrm',
      ref: 'ASLRB A13.5',
      label: '-2 vs mounted Cavalry',
      when: ({ attack, unit }, env) => !attack.mine && cavalryFireDrm(env, unit) !== 0,
      apply: (v, { unit }, env) => v + cavalryFireDrm(env, unit),
    });

    // ASLRB A13.1 / A11.11: -1 CC DRM against mounted Cavalry targets.
    r.contribute({
      id: 'asl.cavalry.ccDrm',
      query: 'cc.drm',
      ref: 'ASLRB A13.1, A11.11',
      label: '-1 vs mounted Cavalry',
      when: ({ targets }, env) => targets.some((t) => cavalryCcDrm(env, t) !== 0),
      apply: (v) => v - 1,
    });

    // ASLRB A11.4: +2 Ambush drm for Cavalry.
    r.contribute({
      id: 'asl.cavalry.ambushDrm',
      query: 'cc.ambushDrm',
      ref: 'ASLRB A11.4',
      label: '+2 Cavalry',
      when: ({ units }, env) =>
        units.some((u) => {
          const p = env.state.pieces[u];
          return !!p && isMounted(p);
        }),
      apply: (v) => v + 2,
    });

    // Action: cavalry.dismount
    r.action<CavalryDismountAction>({
      type: 'cavalry.dismount',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        if (env.state.phase !== 'MPh' || d.owner !== env.state.attacker) return [];
        const out: { type: 'cavalry.dismount'; unit: PieceId }[] = [];
        for (const p of Object.values(env.state.pieces).sort(byId)) {
          if (p.side === d.owner && isMounted(p) && !cavalryDismountIllegal(env, p.id, d.owner)) {
            out.push({ type: 'cavalry.dismount', unit: p.id });
          }
        }
        return out;
      },
      validate(env, a) {
        return cavalryDismountIllegal(env, a.unit, a.side);
      },
      resolve(ctx, a) {
        const u = pieceOf(ctx, a.unit);
        const hex = hexOf(ctx.state, u)!;
        setTags(ctx, a.unit, { [MOUNTED_TAG]: null, [GALLOP_TAG]: null });
        ctx.emit('asl.cavalry.dismounted', { unit: a.unit, hex } satisfies CavalryDismountedEvent);
        ctx.popDecision();
        askPhaseOwner(ctx, a.side);
      },
    });

    // Action: cavalry.mount
    r.action<CavalryMountAction>({
      type: 'cavalry.mount',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        if (env.state.phase !== 'MPh' || d.owner !== env.state.attacker) return [];
        const horses = cavalryState(env).dismountedHorses;
        const out: { type: 'cavalry.mount'; unit: PieceId }[] = [];
        for (const hex of Object.keys(horses).sort()) {
          if ((horses[hex] ?? 0) <= 0) continue;
          for (const u of personnelInHex(env, hex, d.owner).sort(byId)) {
            if (!cavalryMountIllegal(env, u.id, d.owner)) {
              out.push({ type: 'cavalry.mount', unit: u.id });
            }
          }
        }
        return out;
      },
      validate(env, a) {
        return cavalryMountIllegal(env, a.unit, a.side);
      },
      resolve(ctx, a) {
        const u = pieceOf(ctx, a.unit);
        const hex = hexOf(ctx.state, u)!;
        setTags(ctx, a.unit, { [MOUNTED_TAG]: true });
        ctx.emit('asl.cavalry.mounted', { unit: a.unit, hex } satisfies CavalryMountedEvent);
        ctx.popDecision();
        askPhaseOwner(ctx, a.side);
      },
    });

    // Action: cavalry.gallop
    r.action<CavalryGallopAction>({
      type: 'cavalry.gallop',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        if (env.state.phase !== 'MPh' || d.owner !== env.state.attacker) return [];
        const out: { type: 'cavalry.gallop'; unit: PieceId }[] = [];
        for (const p of Object.values(env.state.pieces).sort(byId)) {
          if (p.side === d.owner && isMounted(p) && !cavalryGallopIllegal(env, p.id, d.owner)) {
            out.push({ type: 'cavalry.gallop', unit: p.id });
          }
        }
        return out;
      },
      validate(env, a) {
        return cavalryGallopIllegal(env, a.unit, a.side);
      },
      resolve(ctx, a) {
        const u = pieceOf(ctx, a.unit);
        const hex = hexOf(ctx.state, u)!;
        setTags(ctx, a.unit, { [GALLOP_TAG]: true });
        ctx.emit('asl.cavalry.gallop', {
          unit: a.unit,
          hex,
          mfAllowance: CAVALRY_GALLOP_MF,
        } satisfies CavalryGallopEvent);
        ctx.popDecision();
        askPhaseOwner(ctx, a.side);
      },
    });
  },
};
