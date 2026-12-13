import { cubeEquals, type Action, type Ctx, type HexId, type Piece, type PieceId, type QueryEnv, type RuleModule } from '@asl/engine';
import { noteOriginalDr } from '../common/dice';
import { sideToward } from '../common/hexCorners';
import { otherSide, personnelAt, statics } from '../common/pieces';
import type { IftResult } from '../common/statics';
import { PHASE_DECISION } from '../common/turn';
import { FP, iftColumn, type ApplyResultFn, type FireAttackCtx } from '../sk1/fire';
import { P as MP, type FlushFn } from '../sk1/morale';
import { MOVE_BEFORE_FIRST_FIRE, moveInternals, moveState, type MoveHoldFn } from '../sk1/movement';
import { T, fireMarker, isMalf, pieceOf, setTags, sw } from '../sk1/status';
import { inPlay, isWoodsRoad, terrainOf } from '../sk1/terrain';
import { arcNeighbours } from '../sk2/arc';
import { T2 } from '../sk2/status';
import {
  T3,
  crewCanAct,
  hasStunPlus1,
  isBogged,
  isCe,
  isMobile,
  isWreck,
  moverDef,
  moverVca,
  vehicleMgs,
  type VehicleMgKind,
} from '../sk3/status';
import { vehicleMgUnavailable } from '../sk3/vehicleMg';
import { movingVehicle, vehicleEntryCost } from '../sk3/vehicleMove';
import { isAblaze } from './fire';

/*
 * Full ASL Vehicular Overrun (OVR, ASLRB D7.1, D7.11–D7.15).
 *
 * - D7.1: During its MPh, a mobile, non-stopped vehicle may enter an adjacent hex containing enemy Infantry
 *   within its Vehicle Covered Arc and conduct an Overrun (OVR) attack against all enemy personnel in that hex.
 *   OVR is prohibited into buildings, woods (except Woods-Road entered along the road), rubble, Blaze, or
 *   impassable terrain.
 * - D7.11: OVR costs the normal terrain entry MP cost plus 1/4 of the vehicle's printed MP allotment (FRU).
 *   OVR FP = 4 (armored AFV/halftrack) or 2 (unarmored vehicle) + full printed FP of all usable (functioning,
 *   unfired, non-malfunctioned, non-disabled) BMG, CMG, and (if CE) AAMG; halved as Area Fire if all enemy
 *   targets in the hex are concealed.
 * - D7.15: OVR DRM = target hex TEM, -1 if armored vehicle vs unprotected/open-ground target (TEM <= 0),
 *   +1 if Buttoned Up (BU), +1 if Red MP vehicle, +1 if Stun +1 crew counter applies.
 * - Following the OVR attack, the vehicle's participating MGs are marked fired (BFF) and DEFENDER is offered
 *   its Defensive First Fire / Reaction Fire window (`moveInternals.offerFirstFire`).
 */

export const OVR_EXT = 'asl.ovr';

export type OvrAction = Action & {
  type: 'vmove.ovr';
  to: HexId;
};

export interface OvrRecord {
  vehicle: PieceId;
  hex: HexId;
  fp: number;
  column: number | null;
  drm: number;
  dr: [number, number];
  result: Record<PieceId, IftResult>;
  mpCost: number;
}

export interface OvrPending {
  vehicle: PieceId;
  hex: HexId;
  fp: number;
  drm: number;
  mpCost: number;
  mgs: PieceId[];
}

export interface OvrState {
  attacks: OvrRecord[];
  pending?: OvrPending;
}

const WOODS_LIKE = new Set(['woods', 'jungle', 'jungle-light', 'bamboo']);
const IMPASSABLE_TERRAINS = new Set(['water', 'river', 'canal', 'pond', 'lake', 'ocean', 'flooded', 'cliff']);
const OVR_MG_KINDS: readonly VehicleMgKind[] = ['bmg', 'cmg', 'aamg'];

/** Current Overrun state (`state.ext[OVR_EXT]`). */
export const ovrState = (env: QueryEnv): OvrState =>
  (env.state.ext[OVR_EXT] as OvrState | undefined) ?? { attacks: [] };

/** Visible (non-HIP) enemy personnel in `hex` that can be overrun by `side`. */
function ovrEnemyPersonnel(env: QueryEnv, hex: HexId, side: string): Piece[] {
  const enemy = otherSide(env.state, side);
  return personnelAt(env, hex, enemy).filter((u) => u.tags[T2.hip] !== true);
}

/** Usable vehicular MGs participating in an OVR attack (ASLRB D7.11: functioning, unfired BMG, CMG, and CE AAMG). */
function ovrUsableMgs(env: QueryEnv, vehicleId: PieceId): Piece[] {
  const mgs = vehicleMgs(env, vehicleId);
  const out: Piece[] = [];
  for (const kind of OVR_MG_KINDS) {
    const mg = mgs[kind];
    if (!mg) continue;
    if (isMalf(mg) || mg.tags[T3.mgDisabled] === true) continue;
    if (fireMarker(mg)) continue;
    if (vehicleMgUnavailable(env, mg.id) !== null) continue;
    out.push(mg);
  }
  return out;
}

/**
 * Total MP cost for `vehicleId` to perform an Overrun into `to` (ASLRB D7.11):
 * normal entry MP cost + 1/4 of printed MP allotment (FRU).
 */
export function ovrMpCost(env: QueryEnv, vehicleId: PieceId, to: HexId): number {
  const p = env.state.pieces[vehicleId];
  const d = p && moverDef(env, p);
  if (!p || !d) return Infinity;
  const ms = moveState(env);
  const active = ms?.vehicle && ms.units[0] === vehicleId ? ms : null;
  const from = active ? (active.hex ?? active.off ?? null) : (p.loc.kind === 'hex' ? p.loc.hex : null);
  const viaRoad = active && from
    ? moveInternals.roadSideTo(env, active, to)
    : !!from && (statics(env).map.roadHexside?.(from, to) ?? false);
  const entryCost = vehicleEntryCost(env, p, from, to, { viaRoad });
  if (!Number.isFinite(entryCost)) return Infinity;
  return entryCost + Math.ceil(d.mp / 4);
}

/**
 * Overrun IFT firepower for `vehicleId` attacking `to` (ASLRB D7.11):
 * - 4 FP base for armored vehicles (2 FP if unarmored)
 * - plus full printed FP of all usable BMG, CMG, and (if CE) AAMG
 * - halved as Area Fire if all enemy personnel in `to` are concealed (ASLRB D7.11, A12.13).
 */
export function ovrFp(env: QueryEnv, vehicleId: PieceId, to: HexId): number {
  const p = env.state.pieces[vehicleId];
  const d = p && moverDef(env, p);
  if (!p || !d) return 0;

  let fp = d.unarmored ? 2 : 4;
  for (const mg of ovrUsableMgs(env, vehicleId)) {
    fp += sw(env, mg)?.fp ?? 0;
  }

  const enemies = ovrEnemyPersonnel(env, to, p.side);
  if (enemies.length > 0 && enemies.every((u) => u.tags['concealed'] === true)) {
    fp /= 2;
  }
  return fp;
}

/**
 * Overrun IFT DRM for `vehicleId` attacking `to` (ASLRB D7.15):
 * - Target hex TEM applies
 * - -1 if armored vehicle attacking an unprotected/open-ground target (TEM <= 0)
 * - +1 if Buttoned Up (BU)
 * - +1 if Red MP vehicle
 * - +1 if crew carries a Stun +1 counter (ASLRB D5.34, D7.15).
 */
export function ovrDrm(env: QueryEnv, vehicleId: PieceId, to: HexId): number {
  const p = env.state.pieces[vehicleId];
  const d = p && moverDef(env, p);
  if (!p || !d) return 0;

  const tem = env.query('hex.tem', { hex: to }, 0);
  let drm = tem;
  if (!d.unarmored && tem <= 0) drm -= 1;
  if (!isCe(p)) drm += 1;
  if (d.redMp) drm += 1;
  if (hasStunPlus1(p)) drm += 1;
  return drm;
}

/**
 * Why `vehicleId` may not perform an Overrun into `to`, or `null` if legal (ASLRB D7.1, D7.11).
 */
export function ovrIllegal(env: QueryEnv, vehicleId: PieceId, to: HexId): string | null {
  if (env.state.phase !== 'MPh') return 'Overrun is only allowed in the Movement Phase (ASLRB D7.1)';

  const p = env.state.pieces[vehicleId];
  const d = p && moverDef(env, p);
  if (!p || !d) return `${vehicleId} is not a vehicle (ASLRB D7.1)`;
  if (p.side !== env.state.attacker) return `${vehicleId} is not your vehicle`;
  if (isWreck(p)) return 'A wreck cannot perform an Overrun (ASLRB D7.1)';
  if (p.tags[T3.immob]) return 'An Immobilized vehicle cannot perform an Overrun (ASLRB D7.1)';
  if (isBogged(p)) return 'A Bogged vehicle cannot perform an Overrun (ASLRB D7.1)';
  if (!crewCanAct(p)) return 'A Shocked or Stunned vehicle cannot perform an Overrun (ASLRB D7.1)';
  if (!isMobile(p)) return 'Only a mobile vehicle may perform an Overrun (ASLRB D7.1)';

  const ms = moveState(env);
  if (!ms?.vehicle || ms.units[0] !== vehicleId) {
    return 'The vehicle must be actively moving in its MPh to perform an Overrun (ASLRB D7.1)';
  }
  if (ms.halted) return 'The vehicle has halted and cannot perform an Overrun (ASLRB D7.1)';
  if (!ms.vehicle.started || ms.vehicle.stopped) {
    return 'A stopped vehicle cannot perform an Overrun: start it first (ASLRB D7.1)';
  }

  const map = statics(env).map;
  const toHex = map.hex(to);
  if (!toHex || !inPlay(env, to)) return `${to} is not an in-play map hex (ASLRB D7.1)`;

  const fromHex = ms.hex ?? ms.off ?? null;
  if (!fromHex) return 'The vehicle is not on the map';
  if (fromHex === to) return 'Overrun must enter an adjacent hex (ASLRB D7.1)';
  if (sideToward(map, to, fromHex) === null) return `${to} is not adjacent to ${fromHex} (ASLRB D7.1)`;

  const fromMapHex = map.hex(fromHex) ?? map.offboardHex(fromHex);
  if (fromMapHex) {
    const front = arcNeighbours(fromMapHex.cube, moverVca(env, p));
    if (!front.some((c) => cubeEquals(c, toHex.cube))) {
      return 'A vehicle must enter an Overrun hex within its Vehicle Covered Arc: turn VCA first (ASLRB D7.1)';
    }
  }

  const enemies = ovrEnemyPersonnel(env, to, p.side);
  if (enemies.length === 0) {
    return `${to} contains no enemy Infantry to Overrun (ASLRB D7.1)`;
  }

  const t = terrainOf(env, to).id;
  if (isAblaze(env, to)) return `${to} is Ablaze: cannot Overrun into a Blaze (ASLRB D7.1, B25.4)`;
  if (IMPASSABLE_TERRAINS.has(t)) return `${to} is impassable terrain (${t}): cannot Overrun (ASLRB D7.1)`;
  if (t.startsWith('rubble')) return `Cannot Overrun into rubble in ${to} (ASLRB D7.1)`;
  if (toHex.buildingId || t.startsWith('building')) {
    return `Cannot Overrun into a building in ${to} (ASLRB D7.1)`;
  }
  const viaRoad = moveInternals.roadSideTo(env, ms, to);
  if (WOODS_LIKE.has(t) && !(isWoodsRoad(env, to) && viaRoad)) {
    return `Cannot Overrun into woods in ${to} unless entering along a Woods-Road (ASLRB D7.1)`;
  }

  const left = moveInternals.remaining(ms, vehicleId);
  if (left <= 0) return 'No MP remaining to perform an Overrun (ASLRB D7.11)';
  const cost = ovrMpCost(env, vehicleId, to);
  if (!Number.isFinite(cost)) return `The vehicle cannot enter ${to} to Overrun (ASLRB D7.1)`;
  if (cost > left) return `Overrun into ${to} costs ${cost} MP (${left} MP left) (ASLRB D7.11)`;

  return null;
}

/** Resolve the pending Overrun IFT attack after the vehicle enters `hex` and before DEFENDER First Fire. */
function resolvePendingOvr(ctx: Ctx, pending: OvrPending) {
  const cur = ovrState(ctx);
  const p = ctx.state.pieces[pending.vehicle];
  if (!p || p.loc.kind !== 'hex' || p.loc.hex !== pending.hex || isWreck(p) || !crewCanAct(p)) {
    ctx.emit('asl.ovr.state', { state: { attacks: cur.attacks } });
    return;
  }

  const targets = ovrEnemyPersonnel(ctx, pending.hex, p.side).map((u) => u.id).sort();
  const roll = ctx.roll(`Overrun by ${p.id} in ${pending.hex}`);
  noteOriginalDr(ctx, roll, 'IFT', p.side);
  const dr = roll.dice as [number, number];
  const column = iftColumn(ctx, pending.fp);
  const results: Record<PieceId, IftResult> = {};

  if (column !== null && targets.length > 0) {
    const attack: FireAttackCtx = {
      mode: 'bounding',
      side: p.side,
      target: pending.hex,
      parts: pending.mgs.map((id) => ({
        piece: id,
        firer: p.id,
        kind: 'sw' as const,
        hex: pending.hex,
        range: sw(ctx, pieceOf(ctx, id))?.range ?? 8,
        dist: 0,
      })),
      targets,
      hindrance: 0,
    };
    ctx.proc<ApplyResultFn>(FP.applyResult)(ctx, attack, column, roll.total + pending.drm, results);
    ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
  }

  // Mark participating MGs as fired for Bounding First Fire / OVR (ASLRB D7.11).
  for (const mgId of pending.mgs) {
    if (ctx.state.pieces[mgId]) setTags(ctx, mgId, { [T.fire]: 'bff' });
  }
  setTags(ctx, p.id, { [T3.bff]: true, [T3.bffRof]: null });

  const ms = moveState(ctx);
  if (ms?.vehicle && ms.units[0] === p.id) {
    ctx.emit('sk1.move.state', {
      state: {
        ...ms,
        vehicle: {
          ...ms.vehicle,
          bffFrom: ms.vehicle.bffFrom ?? pending.hex,
        },
      },
    });
  }

  const record: OvrRecord = {
    vehicle: p.id,
    hex: pending.hex,
    fp: pending.fp,
    column,
    drm: pending.drm,
    dr,
    result: results,
    mpCost: pending.mpCost,
  };
  ctx.emit('asl.ovr.attack', {
    vehicle: p.id,
    hex: pending.hex,
    fp: pending.fp,
    drm: pending.drm,
    dr,
    result: results,
    mpCost: pending.mpCost,
  });
  ctx.emit('asl.ovr.state', { state: { attacks: [...cur.attacks, record] } });
}

export const aslOverrunModule: RuleModule = {
  id: 'asl.overrun',
  ref: 'ASLRB D7.1',
  summary:
    'Full ASL Vehicular Overrun (D7.1, D7.11–D7.15): entry + 1/4 MP (FRU), inherent + usable MG OVR FP, D7.15 DRM, IFT resolution, MG BFF marking, and Reaction/First Fire window.',
  requires: ['sk1.movement', 'sk1.fire', 'sk1.terrain', 'sk2.elevation', 'sk3.vehicles', 'sk3.vehicleMove', 'sk3.vehicleMg'],
  install(r) {
    // ---------------------------------------------------------------- Events
    r.event<{
      vehicle: PieceId;
      hex: HexId;
      fp: number;
      drm: number;
      dr: [number, number];
      result: Record<PieceId, IftResult>;
      mpCost: number;
    }>({
      type: 'asl.ovr.attack',
      apply() {},
    });

    r.event<{ state: OvrState }>({
      type: 'asl.ovr.state',
      apply(d, p) {
        if (p.state.attacks.length === 0 && !p.state.pending) delete d.ext[OVR_EXT];
        else d.ext[OVR_EXT] = p.state;
      },
    });

    // ---------------------------------------------------------------- Keep moving vehicle active when OVR is legal
    r.contribute({
      id: 'asl.overrun.moreToDo',
      query: 'move.moreToDo',
      apply(v, _ctx, env) {
        if (v) return v;
        const m = movingVehicle(env);
        if (!m || !m.ms.vehicle.started || m.ms.vehicle.stopped || m.ms.halted) return false;
        const map = statics(env).map;
        const cands = m.ms.hex ? map.neighbors(m.ms.hex) : moveInternals.offboardTargets(env, m.ms);
        return cands.some((to) => ovrIllegal(env, m.p.id, to) === null);
      },
    });

    // ---------------------------------------------------------------- Resolve pending OVR before DEFENDER First Fire
    r.procedure<MoveHoldFn>(MOVE_BEFORE_FIRST_FIRE, (next) => (ctx) => {
      const pending = ovrState(ctx).pending;
      const ms = moveState(ctx);
      if (pending && ms?.vehicle && ms.units[0] === pending.vehicle && ms.hex === pending.hex) {
        resolvePendingOvr(ctx, pending);
      }
      return next?.(ctx) ?? false;
    });

    // ---------------------------------------------------------------- D7.1: vmove.ovr action
    r.action<OvrAction>({
      type: 'vmove.ovr',
      decisionKinds: [PHASE_DECISION],
      legal(env) {
        if (env.state.phase !== 'MPh') return [];
        const m = movingVehicle(env);
        if (!m || !m.ms.vehicle.started || m.ms.vehicle.stopped || m.ms.halted) return [];
        const map = statics(env).map;
        const cands = m.ms.hex ? map.neighbors(m.ms.hex) : moveInternals.offboardTargets(env, m.ms);
        return cands
          .filter((to) => ovrIllegal(env, m.p.id, to) === null)
          .sort()
          .map((to) => ({ type: 'vmove.ovr' as const, to }));
      },
      validate(env, a) {
        if (a.side !== env.state.attacker) return 'Not your phase';
        const m = movingVehicle(env);
        if (!m) return 'No vehicle is currently moving (ASLRB D7.1)';
        return ovrIllegal(env, m.p.id, a.to);
      },
      resolve(ctx, a) {
        const m = movingVehicle(ctx)!;
        const p = m.p;
        const mpCost = ovrMpCost(ctx, p.id, a.to);
        const fp = ovrFp(ctx, p.id, a.to);
        const drm = ovrDrm(ctx, p.id, a.to);
        const mgs = ovrUsableMgs(ctx, p.id).map((w) => w.id);
        const cur = ovrState(ctx);

        ctx.emit('asl.ovr.state', {
          state: {
            attacks: cur.attacks,
            pending: { vehicle: p.id, hex: a.to, fp, drm, mpCost, mgs },
          },
        });

        // Enter `to` paying entry MP + 1/4 printed MP (FRU); MOVE_BEFORE_FIRST_FIRE resolves the OVR
        // attack immediately upon entry and then `afterMfExpenditure` offers DEFENDER First Fire.
        moveInternals.enter(ctx, m.ms, a.to, mpCost);

        // Safety cleanup in case entry was turned back (e.g., concealment demand) before MOVE_BEFORE_FIRST_FIRE.
        const after = ovrState(ctx);
        if (after.pending) {
          ctx.emit('asl.ovr.state', { state: { attacks: after.attacks } });
        }
      },
    });
  },
};
