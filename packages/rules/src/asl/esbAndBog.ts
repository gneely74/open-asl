import type { Action, Ctx, HexId, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { byId, statics, swHeldBy } from '../common/pieces';
import type { VehicleDef } from '../common/statics';
import { PHASE_DECISION, askPhaseOwner } from '../common/turn';
import { moveInternals, moveState } from '../sk1/movement';
import { T, fireMarker, pieceOf, setTags } from '../sk1/status';
import { isWoodsRoad, terrainOf } from '../sk1/terrain';
import { T3, crewCanAct, isBogged, isMobile, isWreck, moverDef, stunWord } from '../sk3/status';
import { movingVehicle } from '../sk3/vehicleMove';

/*
 * Full ASL Excessive Speed Breakdown (ESB, ASLRB D2.5) and Bog Removal (ASLRB D8.3).
 *
 * - ESB (D2.5): A mobile vehicle currently executing its MPh move may attempt ESB once per MPh to
 *   gain 1, 2, or 3 extra MP. It rolls 2d6 + DRM (0 for +1 MP, +1 for +2 MP, +2 for +3 MP, plus
 *   +1 if the vehicle has a Red MP number) against its base ESB number (default 10 for tracked,
 *   9 for armored car, 8 for truck/halftrack, or `def.esb` when specified). If Final DR <= ESB#,
 *   the vehicle gains +extraMp MP for its current move; otherwise it is Immobilized and its move
 *   ends immediately.
 * - Bog Removal (D8.3): During its owner's MPh, a Bogged (not Mired) vehicle that has not fired,
 *   moved, or already attempted Bog Removal this MPh, and whose crew is neither Shocked nor
 *   Stunned, may roll 2d6 + DRM (terrain DRM + prior failed attempts). Final DR <= 7 clears the
 *   Bog counter; Original 12 or Final DR >= 11 makes the vehicle Mired; otherwise it stays Bogged
 *   and is marked moved for the MPh.
 */

export const ESB_BOG_EXT = 'asl.esbBog';

export type EsbAction = Action & { type: 'vmove.esb'; extraMp: 1 | 2 | 3 };
export type BogRemovalAction = Action & { type: 'vmove.unbog'; vehicle: PieceId };

export interface EsbBogState {
  /** Vehicles that have already attempted ESB this MPh (ASLRB D2.5). */
  esbAttempted: PieceId[];
  /** Extra MP granted by ESB this MPh, keyed by vehicle id. */
  esbGranted: Record<PieceId, number>;
  /** Vehicles that have already attempted Bog Removal this MPh (ASLRB D8.3). */
  unbogAttempted: PieceId[];
  /** Prior failed Bog Removal attempts per vehicle across MPhs (ASLRB D8.3). */
  unbogAttempts: Record<PieceId, number>;
}

export interface EsbResultEvent {
  vehicle: PieceId;
  extraMp: 1 | 2 | 3;
  dr: [number, number];
  drm: number;
  final: number;
  needed: number;
  passed: boolean;
  immobilized: boolean;
}

export interface BogRemovalEvent {
  vehicle: PieceId;
  dr: [number, number];
  drm: number;
  final: number;
  unbogged: boolean;
  mired: boolean;
}

type VehicleDefWithEsb = VehicleDef & { esb?: number; halftrack?: boolean };

const EMPTY_STATE: EsbBogState = {
  esbAttempted: [],
  esbGranted: {},
  unbogAttempted: [],
  unbogAttempts: {},
};

const WOODS_LIKE = new Set(['woods', 'jungle', 'jungle-light', 'bamboo']);

function isBogRemovalTerrain(env: QueryEnv, hex: HexId): boolean {
  const mapHex = statics(env).map.hex(hex);
  if (!mapHex) return false;
  const t = terrainOf(env, hex);
  const woods = WOODS_LIKE.has(t.id) && !isWoodsRoad(env, hex);
  const building = !!mapHex.buildingId && !t.building;
  const rubble = t.id.startsWith('rubble');
  return woods || building || rubble;
}

/** Current ESB & Bog Removal per-MPh tracking state. */
export function esbBogState(env: QueryEnv): EsbBogState {
  return (env.state.ext[ESB_BOG_EXT] as EsbBogState | undefined) ?? EMPTY_STATE;
}

/** Base ESB number for `vehicleId` (ASLRB D2.5): `def.esb` if present, else 10 tracked / 9 armored car / 8 truck or halftrack. */
export function esbBaseNumber(env: QueryEnv, vehicleId: PieceId): number {
  const p = env.state.pieces[vehicleId];
  const d = p && (moverDef(env, p) as VehicleDefWithEsb | null);
  if (!d) return 0;
  if (typeof d.esb === 'number') return d.esb;
  if (d.unarmored || d.halftrack) return 8;
  return d.tracked ? 10 : 9;
}

/** Why `vehicleId` may not attempt ESB for `extraMp` now, or null (ASLRB D2.5). */
export function esbIllegal(env: QueryEnv, vehicleId: PieceId, extraMp: number): string | null {
  if (env.state.phase !== 'MPh') return 'Excessive Speed Breakdown is attempted only in the Movement Phase (ASLRB D2.5)';
  if (!Number.isInteger(extraMp) || extraMp < 1 || extraMp > 3) return 'ESB may request 1, 2, or 3 extra MP (ASLRB D2.5)';
  const p = env.state.pieces[vehicleId];
  const d = p && moverDef(env, p);
  if (!p || !d) return 'Not a vehicle (ASLRB D2.5)';
  if (p.side !== env.state.attacker) return 'Not your vehicle (ASLRB D2.5)';
  if (isWreck(p)) return 'A wreck may not attempt ESB (ASLRB D2.5)';
  if (p.tags[T3.immob]) return 'An Immobilized vehicle may not attempt ESB (ASLRB D2.5)';
  if (isBogged(p)) return 'A Bogged vehicle may not attempt ESB (ASLRB D2.5)';
  if (!crewCanAct(p)) {
    return p.tags[T3.shock]
      ? 'A Shocked vehicle may not attempt ESB (ASLRB D2.5)'
      : `A ${stunWord(p, 'Stunned')} vehicle may not attempt ESB (ASLRB D2.5)`;
  }
  if (!isMobile(p)) return 'Only a mobile vehicle may attempt ESB (ASLRB D2.5)';
  const mv = movingVehicle(env);
  if (!mv || mv.p.id !== vehicleId) return 'Only the currently moving vehicle may attempt ESB (ASLRB D2.5)';
  if (!mv.ms.vehicle.started || mv.ms.vehicle.stopped) return 'A stopped vehicle may not attempt ESB: start moving first (ASLRB D2.5)';
  if (mv.ms.halted || mv.ms.vehicle.ending) return 'The vehicle has ended its move and may not attempt ESB (ASLRB D2.5)';
  if (esbBogState(env).esbAttempted.includes(vehicleId)) return 'A vehicle may attempt ESB at most once per MPh (ASLRB D2.5)';
  return null;
}

/** Why `vehicleId` may not attempt Bog Removal now, or null (ASLRB D8.3). */
export function bogRemovalIllegal(env: QueryEnv, vehicleId: PieceId, side: SideId): string | null {
  if (env.state.phase !== 'MPh') return 'Bog Removal is attempted only in the Movement Phase (ASLRB D8.3)';
  const p = env.state.pieces[vehicleId];
  const d = p && moverDef(env, p);
  if (!p || !d) return 'Not a vehicle (ASLRB D8.3)';
  if (p.side !== side || p.side !== env.state.attacker) return 'Bog Removal may only be attempted by the owner in their MPh (ASLRB D8.3)';
  if (isWreck(p)) return 'A wreck may not attempt Bog Removal (ASLRB D8.3)';
  if (p.tags[T3.immob]) return 'An Immobilized vehicle may not attempt Bog Removal (ASLRB D8.3)';
  if (!crewCanAct(p)) {
    return p.tags[T3.shock]
      ? 'A Shocked vehicle may not attempt Bog Removal (ASLRB D8.3)'
      : `A ${stunWord(p, 'Stunned')} vehicle may not attempt Bog Removal (ASLRB D8.3)`;
  }
  if (p.tags[T3.bog] === 'mired') return 'A Mired vehicle may not attempt Bog Removal (ASLRB D8.3)';
  if (p.tags[T3.bog] !== 'bogged') return 'Only a Bogged vehicle may attempt Bog Removal (ASLRB D8.3)';
  if (p.loc.kind !== 'hex') return 'The vehicle must be on the map to attempt Bog Removal (ASLRB D8.3)';
  if (moveState(env)) return 'Finish moving the current stack before attempting Bog Removal (ASLRB D8.3)';
  if (p.tags[T.moved]) return 'The vehicle has already moved this MPh (ASLRB D8.3)';
  if (fireMarker(p) || p.tags[T3.bff] || swHeldBy(env.state, vehicleId).some((w) => fireMarker(w))) {
    return 'A vehicle that has fired may not attempt Bog Removal (ASLRB D8.3)';
  }
  if (esbBogState(env).unbogAttempted.includes(vehicleId)) return 'A vehicle may attempt Bog Removal at most once per MPh (ASLRB D8.3)';
  return null;
}

export const aslEsbAndBogModule: RuleModule = {
  id: 'asl.esbAndBog',
  ref: 'ASLRB D2.5, D8.3',
  summary: 'Excessive Speed Breakdown (D2.5) for +1/+2/+3 extra MP and Bog Removal (D8.3) to clear Bog or risk becoming Mired.',
  requires: ['sk1.movement', 'sk3.vehicleMove'],
  install(r) {
    r.event<EsbResultEvent>({
      type: 'asl.esb.result',
      apply(d, p) {
        const cur = (d.ext[ESB_BOG_EXT] as EsbBogState | undefined) ?? {
          esbAttempted: [],
          esbGranted: {},
          unbogAttempted: [],
          unbogAttempts: {},
        };
        d.ext[ESB_BOG_EXT] = {
          ...cur,
          esbAttempted: cur.esbAttempted.includes(p.vehicle) ? cur.esbAttempted : [...cur.esbAttempted, p.vehicle],
          esbGranted: p.passed ? { ...cur.esbGranted, [p.vehicle]: p.extraMp } : cur.esbGranted,
        };
      },
    });

    r.event<BogRemovalEvent>({
      type: 'asl.bog.removal',
      apply(d, p) {
        const cur = (d.ext[ESB_BOG_EXT] as EsbBogState | undefined) ?? {
          esbAttempted: [],
          esbGranted: {},
          unbogAttempted: [],
          unbogAttempts: {},
        };
        const unbogAttempts = { ...cur.unbogAttempts };
        if (p.unbogged || p.mired) {
          delete unbogAttempts[p.vehicle];
        } else {
          unbogAttempts[p.vehicle] = (unbogAttempts[p.vehicle] ?? 0) + 1;
        }
        d.ext[ESB_BOG_EXT] = {
          ...cur,
          unbogAttempted: cur.unbogAttempted.includes(p.vehicle) ? cur.unbogAttempted : [...cur.unbogAttempted, p.vehicle],
          unbogAttempts,
        };
      },
    });

    r.event<{ phase: string }>({
      type: 'asl.esbBog.reset',
      apply(d) {
        const cur = d.ext[ESB_BOG_EXT] as EsbBogState | undefined;
        if (!cur) return;
        d.ext[ESB_BOG_EXT] = {
          esbAttempted: [],
          esbGranted: {},
          unbogAttempted: [],
          unbogAttempts: { ...cur.unbogAttempts },
        };
      },
    });

    // Reflect granted ESB MP in the unit.mf query while the MPh is active.
    r.contribute({
      id: 'asl.esb.mpAllowance',
      query: 'unit.mf',
      layer: 162,
      ref: 'ASLRB D2.5',
      label: 'ESB extra MP',
      when: ({ unit }, env) => env.state.phase === 'MPh' && (esbBogState(env).esbGranted[unit] ?? 0) > 0,
      apply: (v, { unit }, env) => v + (esbBogState(env).esbGranted[unit] ?? 0),
    });

    // Reset per-MPh tracking at MPh boundaries.
    const resetIfNeeded = (ctx: Ctx, phase: string) => {
      if (phase !== 'MPh') return;
      const cur = esbBogState(ctx);
      if (cur.esbAttempted.length || Object.keys(cur.esbGranted).length || cur.unbogAttempted.length) {
        ctx.emit('asl.esbBog.reset', { phase });
      }
    };
    r.on<{ phase: string }>({
      id: 'asl.esbBog.mph-end',
      event: 'turn.phaseEnded',
      handler(ctx, ev) {
        resetIfNeeded(ctx, ev.payload.phase);
      },
    });
    r.on<{ phase: string }>({
      id: 'asl.esbBog.mph-start',
      event: 'turn.phaseStarted',
      handler(ctx, ev) {
        resetIfNeeded(ctx, ev.payload.phase);
      },
    });

    // ---------------------------------------------------------------- ESB (ASLRB D2.5)
    r.action<EsbAction>({
      type: 'vmove.esb',
      decisionKinds: [PHASE_DECISION],
      legal(env) {
        const mv = movingVehicle(env);
        if (!mv) return [];
        const out: { type: 'vmove.esb'; extraMp: 1 | 2 | 3 }[] = [];
        for (const extraMp of [1, 2, 3] as const) {
          if (!esbIllegal(env, mv.p.id, extraMp)) out.push({ type: 'vmove.esb', extraMp });
        }
        return out;
      },
      validate(env, a) {
        const mv = movingVehicle(env);
        if (!mv) return 'Only the currently moving vehicle may attempt ESB (ASLRB D2.5)';
        return esbIllegal(env, mv.p.id, a.extraMp);
      },
      resolve(ctx, a) {
        const mv = movingVehicle(ctx)!;
        const vid = mv.p.id;
        const d = moverDef(ctx, mv.p)!;
        const needed = esbBaseNumber(ctx, vid);
        const drm = (a.extraMp - 1) + (d.redMp ? 1 : 0);
        const roll = ctx.roll(`ESB (+${a.extraMp} MP) for ${vid}`);
        const dr = roll.dice as [number, number];
        const final = roll.total + drm;
        const passed = final <= needed;
        const immobilized = !passed;

        ctx.emit('asl.esb.result', {
          vehicle: vid,
          extraMp: a.extraMp,
          dr,
          drm,
          final,
          needed,
          passed,
          immobilized,
        });

        const cur = moveState(ctx)!;
        if (passed) {
          const allowance = { ...cur.allowance, [vid]: (cur.allowance[vid] ?? d.mp) + a.extraMp };
          ctx.emit('sk1.move.state', { state: { ...cur, allowance } });
          moveInternals.reAskMover(ctx);
          return;
        }

        setTags(ctx, vid, { [T3.immob]: true, [T3.motion]: null });
        ctx.emit('sk1.move.state', {
          state: {
            ...cur,
            halted: true,
            vehicle: { ...cur.vehicle!, stopped: true, started: false, freeStop: false },
          },
        });
        moveInternals.reAskMover(ctx);
      },
    });

    // ---------------------------------------------------------------- Bog Removal (ASLRB D8.3)
    r.action<BogRemovalAction>({
      type: 'vmove.unbog',
      decisionKinds: [PHASE_DECISION],
      legal(env) {
        if (env.state.phase !== 'MPh' || moveState(env)) return [];
        return Object.values(env.state.pieces)
          .filter((p) => p.side === env.state.attacker && !!moverDef(env, p) && !bogRemovalIllegal(env, p.id, env.state.attacker))
          .sort(byId)
          .map((p) => ({ type: 'vmove.unbog' as const, vehicle: p.id }));
      },
      validate: (env, a) => bogRemovalIllegal(env, a.vehicle, a.side),
      resolve(ctx, a) {
        const p = pieceOf(ctx, a.vehicle);
        const hex = (p.loc as { kind: 'hex'; hex: HexId }).hex;
        const terrainDrm = isBogRemovalTerrain(ctx, hex) ? 1 : 0;
        const priorDrm = esbBogState(ctx).unbogAttempts[a.vehicle] ?? 0;
        const drm = terrainDrm + priorDrm;
        const roll = ctx.roll(`Bog Removal for ${a.vehicle}`);
        const dr = roll.dice as [number, number];
        const original = roll.total;
        const final = original + drm;
        const mired = original === 12 || final >= 11;
        const unbogged = !mired && final <= 7;

        if (unbogged) {
          setTags(ctx, a.vehicle, { [T3.bog]: null });
        } else if (mired) {
          setTags(ctx, a.vehicle, { [T3.bog]: 'mired', [T.moved]: true });
        } else {
          setTags(ctx, a.vehicle, { [T.moved]: true });
        }

        ctx.emit('asl.bog.removal', {
          vehicle: a.vehicle,
          dr,
          drm,
          final,
          unbogged,
          mired,
        });

        ctx.popDecision();
        askPhaseOwner(ctx, ctx.state.attacker);
      },
    });
  },
};
