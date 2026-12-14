import {
  cubeNeighbors,
  type Action,
  type Cube,
  type Ctx,
  type HexId,
  type PieceId,
  type QueryEnv,
  type RuleModule,
  type SideId,
} from '@asl/engine';
import { locKey, type LocId } from '../common/location';
import { byId, defOf, hexOf, isVehicleDef, statics } from '../common/pieces';
import type { VehicleDef } from '../common/statics';
import { PHASE_DECISION, askPhaseOwner } from '../common/turn';
import { FP, iftColumn, type ApplyResultFn, type FireAttackCtx } from '../sk1/fire';
import { phaseOwner } from '../sk1/firePhases';
import { P as MP, type FlushFn } from '../sk1/morale';
import { northIndex } from '../sk1/scatterSetup';
import { mmc, setTags, smc } from '../sk1/status';
import { type LosTrace } from '../sk1/terrain';
import { AMMO_OUT, ammoOut } from '../sk2/ammo';
import { T3, crewCanAct, isRecalled, isWreck, moverDef } from '../sk3/status';
import { SPECIAL_AMMO_EXT, depletedAmmoOf, type SpecialAmmoType } from './specialAmmo';

/*
 * Full ASL Ammo Vehicles, Convoys & Barrage / Creeping Barrage (ASLRB E10, E11, E12).
 *
 * - **Ammo Vehicles (E10):** Vehicles carrying an Ammo Supply counter (`ammoVehicles` or tag
 *   `ammoVehicle: true`). Adjacent or same-hex friendly units with Low Ammo (D3.71 / E10.3) or
 *   depleted Special Ammunition (C8.9 / E10.31) can be resupplied (`ammoVehicle.resupply`),
 *   clearing Low Ammo and restoring Special Ammunition depletion. A destroyed/burning Ammo Vehicle
 *   explodes as a detonated Goliath (24 FP IFT in-hex, 12 FP in adjacent hexes; E10.5).
 * - **Convoys (E11):** Motorized vehicles moving in column (`convoyVehicles` or tag `convoy`).
 *   A Convoy vehicle cannot break out of its Convoy until it has been fired upon, is Recalled,
 *   or has LOS to a Known enemy ground unit (E11.2, E11.251, E11.253).
 * - **Barrage & Creeping Barrage (E12):** Pre-plotted line of hexes (E12.11, E12.2–E12.6) firing
 *   automatic IFT attacks across all onboard hexes in the line with no Observer or Radio required.
 *   A Creeping Barrage (E12.7) advances 1 hex per turn in its declared direction (`barrage.creep`)
 *   and fires automatically (`barrage.fire`) until its Lift turn (E12.76).
 */

export const LOGISTICS_BARRAGE_EXT = 'asl.logisticsBarrage';
export const AMMO_VEHICLE_TAG = 'ammoVehicle';
export const CONVOY_TAG = 'convoy';

export interface BarrageRecord {
  id: string;
  side: SideId;
  /** Starting/anchor hex of the barrage line (ASLRB E12.11, E12.2). */
  anchorHex: HexId;
  /** Hex-grain direction (1–6, 1 = north clockwise) along which the barrage line extends. */
  lineDir: number;
  /** Number of hexes in the barrage line (standard ASL Barrage is 9 hexes; E12.11). */
  length: number;
  /** Barrage IFT FP (one column left of normal HE concentration; E12.5). */
  fp: number;
  /** True for a Creeping Barrage (ASLRB E12.7). */
  creeping?: boolean;
  /** Declared creep direction (1–6, 1 = north clockwise; E12.71). */
  creepDir?: number;
  /** Optional Game Turn on which the Creeping Barrage Lifts/ends (E12.71, E12.76). */
  liftTurn?: number;
  /** True once the barrage has permanently lifted. */
  lifted?: boolean;
  /** Phase stamp (`${turn}:${attacker}:${phase}`) of the last firing, preventing double-fire in one phase. */
  firedStamp?: string;
  /** Game Turn on which the Creeping Barrage last crept (max once per turn). */
  creptTurn?: number;
}

export interface LogisticsBarrageState {
  /** Vehicle IDs designated as Ammo Vehicles (ASLRB E10.12). */
  ammoVehicles: PieceId[];
  /** Ammo Vehicles depleted of ammunition (ASLRB E10.3). */
  depletedAmmoVehicles: PieceId[];
  /** Vehicle IDs currently in a Convoy (ASLRB E11.1). */
  convoyVehicles: PieceId[];
  /** Convoy vehicles that have been fired upon (eligible to break convoy; E11.251). */
  convoyFiredUpon: PieceId[];
  /** Convoy vehicles that have already left/broken from their Convoy. */
  convoyBroken: PieceId[];
  /** Configured Barrages / Creeping Barrages keyed by `barrageId` (ASLRB E12). */
  barrages: Record<string, BarrageRecord>;
}

export type AmmoResupplyAction = Action & {
  type: 'ammoVehicle.resupply';
  vehicle: PieceId;
  target: PieceId;
};

export type BarrageFireAction = Action & {
  type: 'barrage.fire';
  barrageId: string;
};

export type BarrageCreepAction = Action & {
  type: 'barrage.creep';
  barrageId: string;
  dir: number;
};

export interface AmmoResuppliedEvent {
  vehicle: PieceId;
  target: PieceId;
  side: SideId;
  hex: HexId;
  clearedLowAmmo: boolean;
  restoredSpecialAmmo: string[];
}

export interface BarrageFiredEvent {
  barrageId: string;
  side: SideId;
  anchorHex: HexId;
  hexes: HexId[];
  attackedHexes: HexId[];
  fp: number;
  column: number;
}

export interface BarrageCreptEvent {
  barrageId: string;
  side: SideId;
  dir: number;
  fromAnchorHex: HexId;
  toAnchorHex: HexId;
  hexes: HexId[];
  turn: number;
}

export interface AmmoVehicleExplosionFp {
  readonly inHex: 24;
  readonly adjacent: 12;
}

type LogisticsVehicleDef = VehicleDef & {
  ammoVehicle?: boolean;
};

const NO_LOS: LosTrace = { clear: true, hindrance: 0, parts: [] };

const phaseStamp = (env: QueryEnv): string => `${env.state.turn}:${env.state.attacker}:${env.state.phase}`;

const isBarragePhase = (env: QueryEnv, side: SideId): boolean =>
  (env.state.phase === 'PFPh' || env.state.phase === 'DFPh') && phaseOwner(env) === side;

function stepCube(env: QueryEnv, from: Cube, dir: number, n: number): Cube {
  const normDir = (((dir - 1) % 6) + 6) % 6;
  const idx = (northIndex(env) + normDir) % 6;
  let cur = from;
  for (let i = 0; i < n; i++) cur = cubeNeighbors(cur)[idx]!;
  return cur;
}

function hexAtCube(env: QueryEnv, c: Cube): HexId | null {
  for (const h of statics(env).map.hexes()) {
    if (h.cube.q === c.q && h.cube.r === c.r) return h.id;
  }
  return null;
}

function reAskCurrent(ctx: Ctx, fallbackOwner: SideId): void {
  const prev = ctx.state.decisions[ctx.state.decisions.length - 1];
  const owner = prev?.owner ?? fallbackOwner;
  const extra = prev?.data ? { ...prev.data } : undefined;
  if (extra) delete extra['phase'];
  ctx.popDecision();
  askPhaseOwner(ctx, owner, extra && Object.keys(extra).length > 0 ? extra : undefined);
}

// ---------------------------------------------------------------------------
// State Helper
// ---------------------------------------------------------------------------

/** Read the runtime Logistics & Barrage extension state (with empty defaults). */
export function logisticsBarrageState(env: QueryEnv): LogisticsBarrageState {
  const existing = env.state.ext[LOGISTICS_BARRAGE_EXT] as Partial<LogisticsBarrageState> | undefined;
  return {
    ammoVehicles: existing?.ammoVehicles ?? [],
    depletedAmmoVehicles: existing?.depletedAmmoVehicles ?? [],
    convoyVehicles: existing?.convoyVehicles ?? [],
    convoyFiredUpon: existing?.convoyFiredUpon ?? [],
    convoyBroken: existing?.convoyBroken ?? [],
    barrages: existing?.barrages ?? {},
  };
}

// ---------------------------------------------------------------------------
// ASLRB E10 — Ammo Vehicles
// ---------------------------------------------------------------------------

/** True if `vehicleId` is an active (non-wreck, non-depleted) Ammo Vehicle (ASLRB E10.1, E10.12). */
export function isAmmoVehicle(env: QueryEnv, vehicleId: PieceId): boolean {
  const p = env.state.pieces[vehicleId];
  if (!p || isWreck(p)) return false;
  const d = moverDef(env, p) as LogisticsVehicleDef | null;
  if (!d) return false;
  const st = logisticsBarrageState(env);
  if (st.depletedAmmoVehicles.includes(vehicleId)) return false;
  return st.ammoVehicles.includes(vehicleId) || p.tags[AMMO_VEHICLE_TAG] === true || d.ammoVehicle === true;
}

/**
 * Why `vehicleId` cannot resupply `targetId` for `side` right now, or null (ASLRB E10.2–E10.31).
 * Requires an active friendly Ammo Vehicle in the same or adjacent hex as a friendly unit suffering
 * Low Ammo or depleted Special Ammunition.
 */
export function ammoResupplyIllegal(
  env: QueryEnv,
  vehicleId: PieceId,
  targetId: PieceId,
  side: SideId,
): string | null {
  const veh = env.state.pieces[vehicleId];
  if (!veh) return `Unknown vehicle "${vehicleId}"`;
  if (veh.side !== side) return 'Ammo Vehicle belongs to the other side';
  if (veh.loc.kind !== 'hex') return 'Ammo Vehicle is not on the map';
  if (!isAmmoVehicle(env, vehicleId)) return 'Vehicle is not an active Ammo Vehicle (ASLRB E10.12)';
  if (!crewCanAct(veh)) return 'Ammo Vehicle crew cannot act (Shocked/Stunned/Wreck; ASLRB E10.3)';

  if (targetId === vehicleId) return 'Ammo Vehicle cannot resupply itself (ASLRB E10.3)';
  const target = env.state.pieces[targetId];
  if (!target) return `Unknown target "${targetId}"`;
  if (target.side !== side) return 'Resupply target belongs to the other side';
  if (target.loc.kind !== 'hex') return 'Resupply target is not on the map';
  if (isWreck(target)) return 'Cannot resupply a wreck (ASLRB E10.3)';

  const targetDef = defOf(env, target);
  if (!isVehicleDef(targetDef) && targetDef.kind !== 'gun') {
    return 'Ammo Vehicle may only resupply a vehicle or Gun (ASLRB E10.1, E10.3)';
  }

  const vHex = hexOf(env.state, veh);
  const tHex = hexOf(env.state, target);
  if (!vHex || !tHex) return 'Units must be on the map to resupply';
  if (vHex !== tHex && !statics(env).map.neighbors(vHex).includes(tHex)) {
    return 'Ammo Vehicle must be in the same or an adjacent hex to resupply (ASLRB E10.2, E10.3)';
  }

  const hasLowAmmo = target.tags[T3.lowAmmo] === true;
  const hasDepletedSpecial = ammoOut(target).length > 0 || depletedAmmoOf(env, targetId).length > 0;
  if (!hasLowAmmo && !hasDepletedSpecial) {
    return 'Target has neither Low Ammo nor depleted Special Ammunition (ASLRB E10.3, E10.31)';
  }

  return null;
}

/**
 * Explosion IFT Firepower when an Ammo Vehicle is destroyed / becomes a Burning Wreck (ASLRB E10.5,
 * German Vehicle Note 93 — detonates as a Goliath): 24 FP in-hex and 12 FP in adjacent hexes.
 */
export function ammoVehicleExplosionFp(): AmmoVehicleExplosionFp {
  return { inHex: 24, adjacent: 12 } as const;
}

// ---------------------------------------------------------------------------
// ASLRB E11 — Convoys
// ---------------------------------------------------------------------------

/** True if `vehicleId` is currently a vehicle in a Convoy (ASLRB E11.1). */
export function isConvoyVehicle(env: QueryEnv, vehicleId: PieceId): boolean {
  const p = env.state.pieces[vehicleId];
  if (!p || isWreck(p)) return false;
  if (!moverDef(env, p)) return false;
  const st = logisticsBarrageState(env);
  if (st.convoyBroken.includes(vehicleId)) return false;
  return (
    st.convoyVehicles.includes(vehicleId) ||
    p.tags[CONVOY_TAG] === true ||
    typeof p.tags[CONVOY_TAG] === 'string'
  );
}

/**
 * Why `vehicleId` cannot break out of its Convoy right now, or null (ASLRB E11.2, E11.251, E11.253).
 * A Convoy vehicle moves in column and cannot break convoy until it has been fired upon, is Recalled,
 * or has LOS to a Known enemy ground unit.
 */
export function convoyBreakIllegal(env: QueryEnv, vehicleId: PieceId): string | null {
  if (!isConvoyVehicle(env, vehicleId)) {
    return 'Vehicle is not currently part of a Convoy (ASLRB E11.1)';
  }
  const veh = env.state.pieces[vehicleId]!;
  if (isRecalled(veh)) return null;

  const st = logisticsBarrageState(env);
  if (st.convoyFiredUpon.includes(vehicleId) || veh.tags['convoyFiredUpon'] === true) {
    return null;
  }

  const vHex = hexOf(env.state, veh);
  if (vHex) {
    for (const u of Object.values(env.state.pieces)) {
      if (u.side === veh.side || u.loc.kind !== 'hex') continue;
      if (isWreck(u)) continue;
      const isGroundUnit = !!(mmc(env, u) || smc(env, u) || moverDef(env, u));
      if (!isGroundUnit) continue;
      if (!env.query('piece.knownTo', { piece: u.id, viewer: veh.side }, true)) continue;
      const trace = env.query('los.trace', { from: vHex, to: u.loc.hex }, NO_LOS);
      if (trace.clear) return null;
    }
  }

  return 'Convoy vehicle cannot break convoy until fired upon, Recalled, or enemy sighted within LOS (ASLRB E11.2, E11.251)';
}

// ---------------------------------------------------------------------------
// ASLRB E12 — Barrage & Creeping Barrage
// ---------------------------------------------------------------------------

/**
 * Compute the onboard hexes along a pre-plotted Barrage line starting at `anchorHex` and extending
 * `length` hexes in direction `lineDir` (1–6, 1 = north clockwise; ASLRB E12.11, E12.2–E12.6).
 */
export function barrageLineHexes(
  env: QueryEnv,
  anchorHex: HexId,
  lineDir: number,
  length: number,
): HexId[] {
  const map = statics(env).map;
  const origin = map.hex(anchorHex);
  if (!origin) return [];
  const count = Math.floor(length);
  if (count <= 0) return [];
  if (!Number.isInteger(lineDir) || lineDir < 1 || lineDir > 6) return [];

  const out: HexId[] = [];
  for (let i = 0; i < count; i++) {
    const c = i === 0 ? origin.cube : stepCube(env, origin.cube, lineDir, i);
    const hex = hexAtCube(env, c);
    if (hex) out.push(hex);
  }
  return out;
}

/**
 * Why `side` cannot fire Barrage `barrageId` right now, or null (ASLRB E12.1–E12.7).
 * No Observer or Radio is required; fires in the owning side's PFPh or DFPh at most once per phase.
 */
export function barrageFireIllegal(env: QueryEnv, barrageId: string, side: SideId): string | null {
  if (!isBarragePhase(env, side)) {
    return 'Barrage may only fire during your PFPh or DFPh (ASLRB E12.73)';
  }
  const barrage = logisticsBarrageState(env).barrages[barrageId];
  if (!barrage) return `Unknown barrage "${barrageId}"`;
  if (barrage.side !== side) return 'Barrage belongs to the other side';
  if (barrage.lifted || (barrage.liftTurn !== undefined && env.state.turn >= barrage.liftTurn)) {
    return 'Barrage has lifted (ASLRB E12.76)';
  }
  if (barrage.firedStamp === phaseStamp(env)) {
    return 'Barrage has already fired this phase (ASLRB E12)';
  }
  if (barrageLineHexes(env, barrage.anchorHex, barrage.lineDir, barrage.length).length === 0) {
    return 'Barrage line has no onboard hexes (ASLRB E12.11)';
  }
  if (iftColumn(env, barrage.fp) === null) {
    return 'Barrage FP does not correspond to a valid IFT column (ASLRB E12.5)';
  }
  return null;
}

/**
 * Why `side` cannot creep Creeping Barrage `barrageId` in direction `dir` right now, or null
 * (ASLRB E12.7–E12.76). Creeps 1 hex per turn in its declared direction.
 */
export function barrageCreepIllegal(
  env: QueryEnv,
  barrageId: string,
  dir: number,
  side: SideId,
): string | null {
  if (!isBarragePhase(env, side)) {
    return 'Creeping Barrage may only creep during your PFPh or DFPh (ASLRB E12.73)';
  }
  const barrage = logisticsBarrageState(env).barrages[barrageId];
  if (!barrage) return `Unknown barrage "${barrageId}"`;
  if (barrage.side !== side) return 'Barrage belongs to the other side';
  if (!barrage.creeping) return 'Only a Creeping Barrage may creep (ASLRB E12.7)';
  if (barrage.lifted || (barrage.liftTurn !== undefined && env.state.turn >= barrage.liftTurn)) {
    return 'Creeping Barrage has lifted (ASLRB E12.76)';
  }
  if (!Number.isInteger(dir) || dir < 1 || dir > 6) {
    return 'Creep direction must be an integer 1–6 (ASLRB E12.7)';
  }
  if (barrage.creepDir !== undefined && barrage.creepDir !== dir) {
    return 'Creeping Barrage must creep in its declared direction (ASLRB E12.71)';
  }
  if (barrage.creptTurn === env.state.turn) {
    return 'Creeping Barrage has already crept this turn (ASLRB E12.7)';
  }
  const origin = statics(env).map.hex(barrage.anchorHex);
  if (!origin) return 'Barrage anchor hex is not on the map';
  const nextAnchor = hexAtCube(env, stepCube(env, origin.cube, dir, 1));
  if (!nextAnchor || barrageLineHexes(env, nextAnchor, barrage.lineDir, barrage.length).length === 0) {
    return 'Creeping Barrage cannot creep off the map (ASLRB E12.7)';
  }
  return null;
}

// ---------------------------------------------------------------------------
// RuleModule
// ---------------------------------------------------------------------------

export const aslLogisticsBarrageModule: RuleModule = {
  id: 'asl.logisticsBarrage',
  ref: 'ASLRB E10–E12',
  summary:
    'Full ASL Ammo Vehicles (E10 resupply & 24/12 FP explosion), Convoys (E11 column break restrictions), and Barrage / Creeping Barrage (E12 pre-plotted line IFT fire & creeping advance).',
  requires: ['sk1.fire', 'sk1.firePhases', 'sk1.morale', 'asl.los', 'asl.specialAmmo'],
  install(r) {
    // ---------------------------------------------------------------- Events
    r.event<AmmoResuppliedEvent>({
      type: 'asl.ammoVehicle.resupplied',
      apply(d, p) {
        const rec = d.ext[SPECIAL_AMMO_EXT] as Record<PieceId, SpecialAmmoType[]> | undefined;
        if (rec && rec[p.target]) {
          const next = { ...rec };
          delete next[p.target];
          d.ext[SPECIAL_AMMO_EXT] = next;
        }
      },
    });

    r.event<BarrageFiredEvent>({
      type: 'asl.barrage.fired',
      apply(d, p) {
        const prev = (d.ext[LOGISTICS_BARRAGE_EXT] as Partial<LogisticsBarrageState> | undefined) ?? {};
        const barrages = prev.barrages ?? {};
        const cur = barrages[p.barrageId];
        if (!cur) return;
        const stamp = `${d.turn}:${d.attacker}:${d.phase}`;
        d.ext[LOGISTICS_BARRAGE_EXT] = {
          ammoVehicles: prev.ammoVehicles ?? [],
          depletedAmmoVehicles: prev.depletedAmmoVehicles ?? [],
          convoyVehicles: prev.convoyVehicles ?? [],
          convoyFiredUpon: prev.convoyFiredUpon ?? [],
          convoyBroken: prev.convoyBroken ?? [],
          barrages: {
            ...barrages,
            [p.barrageId]: { ...cur, firedStamp: stamp },
          },
        };
      },
    });

    r.event<BarrageCreptEvent>({
      type: 'asl.barrage.crept',
      apply(d, p) {
        const prev = (d.ext[LOGISTICS_BARRAGE_EXT] as Partial<LogisticsBarrageState> | undefined) ?? {};
        const barrages = prev.barrages ?? {};
        const cur = barrages[p.barrageId];
        if (!cur) return;
        d.ext[LOGISTICS_BARRAGE_EXT] = {
          ammoVehicles: prev.ammoVehicles ?? [],
          depletedAmmoVehicles: prev.depletedAmmoVehicles ?? [],
          convoyVehicles: prev.convoyVehicles ?? [],
          convoyFiredUpon: prev.convoyFiredUpon ?? [],
          convoyBroken: prev.convoyBroken ?? [],
          barrages: {
            ...barrages,
            [p.barrageId]: { ...cur, anchorHex: p.toAnchorHex, creptTurn: p.turn },
          },
        };
      },
    });

    // ---------------------------------------------------------------- Action: ammoVehicle.resupply (E10.3, E10.31)
    r.action<AmmoResupplyAction>({
      type: 'ammoVehicle.resupply',
      decisionKinds: [PHASE_DECISION],
      validate: (env, a) => ammoResupplyIllegal(env, a.vehicle, a.target, a.side),
      resolve(ctx, a) {
        const target = ctx.state.pieces[a.target]!;
        const clearedLowAmmo = target.tags[T3.lowAmmo] === true;
        const sk2Depleted = ammoOut(target);
        const aslDepleted = depletedAmmoOf(ctx, a.target);
        const restoredSpecialAmmo = [...new Set<string>([...sk2Depleted, ...aslDepleted])];

        const tagUpdates: Record<string, null> = {};
        if (clearedLowAmmo) tagUpdates[T3.lowAmmo] = null;
        if (sk2Depleted.length > 0) tagUpdates[AMMO_OUT] = null;
        if (Object.keys(tagUpdates).length > 0) {
          setTags(ctx, a.target, tagUpdates);
        }

        ctx.emit('asl.ammoVehicle.resupplied', {
          vehicle: a.vehicle,
          target: a.target,
          side: a.side,
          hex: hexOf(ctx.state, target)!,
          clearedLowAmmo,
          restoredSpecialAmmo,
        } satisfies AmmoResuppliedEvent);

        reAskCurrent(ctx, a.side);
      },
    });

    // ---------------------------------------------------------------- Action: barrage.fire (E12.2–E12.6)
    r.action<BarrageFireAction>({
      type: 'barrage.fire',
      decisionKinds: [PHASE_DECISION],
      validate: (env, a) => barrageFireIllegal(env, a.barrageId, a.side),
      legal(env, decision) {
        const side = decision.owner;
        if (!isBarragePhase(env, side)) return [];
        const out: Omit<BarrageFireAction, 'side' | 'decisionId'>[] = [];
        for (const b of Object.values(logisticsBarrageState(env).barrages)) {
          if (b.side === side && !barrageFireIllegal(env, b.id, side)) {
            out.push({ type: 'barrage.fire', barrageId: b.id });
          }
        }
        return out;
      },
      resolve(ctx, a) {
        const barrage = logisticsBarrageState(ctx).barrages[a.barrageId]!;
        const hexes = barrageLineHexes(ctx, barrage.anchorHex, barrage.lineDir, barrage.length);
        const column = iftColumn(ctx, barrage.fp)!;
        const attackedHexes: HexId[] = [];

        for (const hex of hexes) {
          const byLoc = new Map<LocId, PieceId[]>();
          for (const u of Object.values(ctx.state.pieces).sort(byId)) {
            if (u.loc.kind !== 'hex' || u.loc.hex !== hex || !(mmc(ctx, u) || smc(ctx, u))) continue;
            const loc = locKey(u.loc);
            byLoc.set(loc, [...(byLoc.get(loc) ?? []), u.id]);
          }
          let ift: ReturnType<Ctx['roll']> | undefined;
          for (const [loc, units] of [...byLoc].sort(([x], [y]) => (x < y ? -1 : 1))) {
            const targets = units.filter((u) => ctx.state.pieces[u]?.loc.kind === 'hex');
            if (targets.length === 0) continue;
            if (!ctx.query('fire.indirectLocations', { target: loc }, [loc]).includes(loc)) continue;
            if (!attackedHexes.includes(hex)) attackedHexes.push(hex);

            const attack: FireAttackCtx = {
              mode: 'final',
              side: barrage.side,
              target: loc,
              parts: [],
              targets,
              hindrance: 0,
              ordnance: { targetType: 'ATT', ch: false, column, indirect: true },
            };
            const drm = ctx.explain('fire.drm', { attack }, 0);
            ift ??= ctx.roll(`Barrage ${barrage.id} on ${hex}: ${column} FP`);
            ctx.emit('sk1.fire.attack', {
              attack: { mode: 'final', target: loc, parts: [] },
              from: [],
              fp: barrage.fp,
              column,
              dr: ift.dice as [number, number],
              drm: drm.value,
              cowered: false,
              explain: [
                { id: 'asl.logisticsBarrage.barrage', label: `Barrage ${barrage.id}: ${column} FP` },
                ...drm.trace
                  .filter((t) => !t.suppressedBy && t.label && t.before !== t.after)
                  .map((t) => ({ id: t.id, label: t.label! })),
              ],
            });
            ctx.proc<ApplyResultFn>(FP.applyResult)(ctx, attack, column, ift.total + drm.value, {});
            ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
            if (ctx.state.result) break;
          }
          if (ctx.state.result) break;
        }

        ctx.emit('asl.barrage.fired', {
          barrageId: barrage.id,
          side: a.side,
          anchorHex: barrage.anchorHex,
          hexes,
          attackedHexes,
          fp: barrage.fp,
          column,
        } satisfies BarrageFiredEvent);

        reAskCurrent(ctx, phaseOwner(ctx));
      },
    });

    // ---------------------------------------------------------------- Action: barrage.creep (E12.7)
    r.action<BarrageCreepAction>({
      type: 'barrage.creep',
      decisionKinds: [PHASE_DECISION],
      validate: (env, a) => barrageCreepIllegal(env, a.barrageId, a.dir, a.side),
      legal(env, decision) {
        const side = decision.owner;
        if (!isBarragePhase(env, side)) return [];
        const out: Omit<BarrageCreepAction, 'side' | 'decisionId'>[] = [];
        for (const b of Object.values(logisticsBarrageState(env).barrages)) {
          if (b.side === side && b.creeping && b.creepDir !== undefined) {
            if (!barrageCreepIllegal(env, b.id, b.creepDir, side)) {
              out.push({ type: 'barrage.creep', barrageId: b.id, dir: b.creepDir });
            }
          }
        }
        return out;
      },
      resolve(ctx, a) {
        const barrage = logisticsBarrageState(ctx).barrages[a.barrageId]!;
        const origin = statics(ctx).map.hex(barrage.anchorHex)!;
        const toAnchorHex = hexAtCube(ctx, stepCube(ctx, origin.cube, a.dir, 1))!;
        const hexes = barrageLineHexes(ctx, toAnchorHex, barrage.lineDir, barrage.length);

        ctx.emit('asl.barrage.crept', {
          barrageId: barrage.id,
          side: a.side,
          dir: a.dir,
          fromAnchorHex: barrage.anchorHex,
          toAnchorHex,
          hexes,
          turn: ctx.state.turn,
        } satisfies BarrageCreptEvent);

        reAskCurrent(ctx, phaseOwner(ctx));
      },
    });
  },
};
