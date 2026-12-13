import { cubeEquals, type Action, type Ctx, type HexId, type Piece, type PieceId, type QueryEnv, type RuleModule, type SideId } from '@asl/engine';
import { mod6, sideToward } from '../common/hexCorners';
import { hexOfLoc, isGroundLoc, locOf, type LocId } from '../common/location';
import { statics, vehiclesInHex } from '../common/pieces';
import { PHASE_DECISION } from '../common/turn';
import { moveInternals, moveState } from '../sk1/movement';
import { mmc, pieceOf, setTags, smc } from '../sk1/status';
import { inPlay, smokeIn, terrainOf } from '../sk1/terrain';
import { SPINES, arcNeighbours } from '../sk2/arc';
import { levelOf } from '../sk2/elevation';
import { T2 } from '../sk2/status';
import { T3, isMobile, isWreck, moverDef, moverVca, tcaOf, vcaOf, vehicle } from '../sk3/status';
import { movingVehicle } from '../sk3/vehicleMove';
import { isAblaze } from './fire';
import { rubbleAt } from './rubble';

/*
 * Full ASL Vehicular Bypass Movement (VBM, ASLRB D2.3) and VBM Freeze / Target Selection Limits (ASLRB A7.212).
 *
 * - D2.3: A mobile vehicle during its MPh may use VBM to enter an adjacent woods or building hex along an open
 *   hexside without entering the obstacle, paying double the Open Ground MP cost (2 MP for fully-tracked/halftrack,
 *   double Open Ground for wheeled/armored cars, +1 for SMOKE, +4 for higher elevation).
 * - D2.32: VBM normally avoids the woods/building obstacle Bog Check, unless bypassing through narrow/rubble/woods-edge
 *   conditions.
 * - A7.212 (VBM Freeze / Target Selection Limits): While a mobile, non-wreck, armed/armored enemy AFV is in VBM in a
 *   hex, non-vehicle Infantry in the ground Location of that hex are restricted to firing only at targets in that hex.
 * - VBM status clears automatically when the vehicle leaves the bypassed hex, becomes a wreck, or is eliminated.
 */

export const VBM_EXT = 'asl.vbm';

export interface VbmRecord {
  hex: HexId;
  ca: number;
  hexsides: [number, number];
}

export type VbmState = Record<PieceId, VbmRecord>;

export type VbmStepAction = Action & {
  type: 'vmove.vbm';
  to: HexId;
  ca: number;
  hexside?: number;
};

const IMPASSABLE_TERRAINS = new Set(['water', 'river', 'canal', 'pond', 'lake', 'ocean', 'flooded', 'cliff']);

/** Current VBM records for all vehicles in VBM (`state.ext[VBM_EXT]`). */
export const vbmState = (env: QueryEnv): VbmState =>
  (env.state.ext[VBM_EXT] as VbmState | undefined) ?? {};

/** Whether `vehicleId` is currently in VBM status (ASLRB D2.3). */
export const inVbm = (env: QueryEnv, vehicleId: PieceId): boolean =>
  vbmState(env)[vehicleId] !== undefined;

/** All vehicle piece IDs currently in VBM in `hex`. */
export const vbmHexes = (env: QueryEnv, hex: HexId): PieceId[] =>
  Object.entries(vbmState(env))
    .filter(([, rec]) => rec.hex === hex)
    .map(([id]) => id)
    .sort();

/** Whether a vehicle is an armed or armored AFV capable of imposing A7.212 Target Selection Limits. */
function isFreezingAfv(env: QueryEnv, p: Piece): boolean {
  const d = vehicle(env, p);
  if (!d) return false;
  if (isWreck(p) || !isMobile(p)) return false;
  const armed = !!d.ma || Object.values(d.mg ?? {}).some((x) => typeof x === 'number' && x > 0);
  return !(d.unarmored && !armed);
}

/** Whether a hex contains a visible enemy AFV (non-wreck, non-HIP) that blocks VBM entry (ASLRB D2.3). */
function enemyAfvInHex(env: QueryEnv, hex: HexId, friendlySide: SideId): boolean {
  return vehiclesInHex(env, hex).some(
    (v) => v.side !== friendlySide && !isWreck(v) && v.tags[T2.hip] !== true,
  );
}

/** Whether `hex` is a woods or building hex eligible for VBM (ASLRB D2.3). */
function isVbmTerrain(env: QueryEnv, hex: HexId): boolean {
  const h = statics(env).map.hex(hex);
  if (!h) return false;
  const t = terrainOf(env, hex).id;
  return t === 'woods' || t.startsWith('building') || !!h.buildingId;
}

/** Whether VBM into `hex` triggers a Bog Check due to narrow, rubble, or woods-edge restriction (ASLRB D2.32). */
function vbmNeedsBogCheck(env: QueryEnv, hex: HexId): boolean {
  if (rubbleAt(env, hex) || terrainOf(env, hex).id.startsWith('rubble')) return true;
  const h = statics(env).map.hex(hex);
  if (!h) return false;
  if (h.features?.some((f) => f === 'narrow' || f === 'woods-edge' || f.startsWith('narrow-street'))) return true;
  if (h.bypassBlocked && h.bypassBlocked.length >= 4) return true;
  return false;
}

/** MP cost for `p` to enter `to` via VBM from `fromHex` (ASLRB D2.3: double Open Ground MP, +1 SMOKE, +4 uphill). */
export function vbmMpCost(env: QueryEnv, p: Piece, fromHex: HexId | null, to: HexId): number {
  const d = moverDef(env, p)!;
  const openGroundMp = d.tracked ? 1 : 3;
  let cost = openGroundMp * 2;
  if (smokeIn(env, to)) cost += 1;
  const map = statics(env).map;
  if (fromHex && (map.hex(fromHex) || map.offboardHex(fromHex)) && levelOf(env, to) > levelOf(env, fromHex)) {
    cost += 4;
  }
  return cost;
}

/** Resolve the two contiguous hexsides traversed by VBM into `to`. */
function resolveVbmHexsides(env: QueryEnv, fromHex: HexId | null, to: HexId, explicitHexside?: number): [number, number] {
  if (explicitHexside !== undefined) {
    const s = mod6(explicitHexside);
    return [s, mod6(s + 1)];
  }
  const map = statics(env).map;
  const mask = map.bypassSides?.(to) ?? 0b111111;
  const entry = fromHex ? sideToward(map, to, fromHex) : null;
  if (entry !== null) {
    const cw = mod6(entry + 1);
    if ((mask & (1 << cw)) !== 0) return [cw, mod6(cw + 1)];
    const ccw = mod6(entry - 1);
    if ((mask & (1 << ccw)) !== 0) return [ccw, mod6(ccw - 1)];
    return [cw, mod6(cw + 1)];
  }
  for (let k = 0; k < 6; k++) {
    if ((mask & (1 << k)) !== 0) return [k, mod6(k + 1)];
  }
  return [0, 1];
}

/**
 * Why `vehicleId` may not perform Vehicular Bypass Movement into `to` with final VCA `ca`, or `null` if legal (ASLRB D2.3).
 */
export function vbmIllegal(
  env: QueryEnv,
  vehicleId: PieceId,
  to: HexId,
  ca: number,
  hexside?: number,
): string | null {
  if (env.state.phase !== 'MPh') return 'Vehicular Bypass Movement is only allowed in the Movement Phase (ASLRB D2.3)';
  const p = env.state.pieces[vehicleId];
  const d = p && moverDef(env, p);
  if (!p || !d) return `${vehicleId} is not a vehicle (ASLRB D2.3)`;
  if (p.side !== env.state.attacker) return `${vehicleId} is not your vehicle`;
  if (isWreck(p)) return 'A wreck cannot use VBM (ASLRB D2.3)';
  if (!isMobile(p)) return 'Only a mobile vehicle with an active crew may use VBM (ASLRB D2.3)';

  const ms = moveState(env);
  if (!ms?.vehicle || ms.units[0] !== vehicleId) {
    return 'The vehicle must be actively moving in its MPh to use VBM (ASLRB D2.3)';
  }
  if (ms.halted) return 'The vehicle has come to a halt';
  if (!ms.vehicle.started) {
    return ms.vehicle.stopped ? 'The vehicle is stopped: start it first (1 MP)' : 'The vehicle has not started';
  }

  if (!Number.isInteger(ca) || ca < 0 || ca >= SPINES) {
    return 'VBM VCA must be a hexspine 0–5 (ASLRB D2.3)';
  }
  if (hexside !== undefined && (!Number.isInteger(hexside) || hexside < 0 || hexside > 5)) {
    return 'VBM hexside must be 0–5 (ASLRB D2.3)';
  }

  const map = statics(env).map;
  const toHex = map.hex(to);
  if (!toHex || !inPlay(env, to)) return `${to} is not an in-play map hex (ASLRB D2.3)`;

  const fromHex = ms.hex ?? ms.off ?? null;
  if (!fromHex) return 'The vehicle is not on the map';
  if (fromHex === to) return 'VBM must enter an adjacent woods or building hex (ASLRB D2.3)';

  const entrySide = sideToward(map, to, fromHex);
  if (entrySide === null) return `${to} is not adjacent to ${fromHex} (ASLRB D2.3)`;

  // VCA alignment: vehicle must enter `to` within its current Vehicle Covered Arc (ASLRB D2.3).
  const fromMapHex = map.hex(fromHex) ?? map.offboardHex(fromHex);
  if (fromMapHex) {
    const front = arcNeighbours(fromMapHex.cube, moverVca(env, p));
    if (!front.some((c) => cubeEquals(c, toHex.cube))) {
      return 'A vehicle must enter VBM within its current Vehicle Covered Arc: turn VCA first (ASLRB D2.3)';
    }
  }

  const t = terrainOf(env, to).id;
  if (isAblaze(env, to)) return `${to} is Ablaze: no VBM through a Blaze (ASLRB D2.3, B25.4)`;
  if (IMPASSABLE_TERRAINS.has(t)) return `${to} is impassable terrain (${t}): no VBM (ASLRB D2.3)`;
  if (!isVbmTerrain(env, to)) return `VBM is only allowed in woods or building hexes, not ${t} (ASLRB D2.3)`;

  const openMask = map.bypassSides?.(to) ?? 0b111111;
  if (openMask === 0) return `The obstacle in ${to} touches every hexside: no VBM possible (ASLRB D2.3)`;
  if (hexside !== undefined && (openMask & (1 << mod6(hexside))) === 0) {
    return `Hexside ${hexside} of ${to} is blocked by the obstacle: no VBM along it (ASLRB D2.3)`;
  }

  if (enemyAfvInHex(env, to, p.side)) {
    return `${to} contains an enemy AFV: no VBM into an enemy AFV hex (ASLRB D2.3)`;
  }

  const cost = vbmMpCost(env, p, fromHex, to);
  const left = moveInternals.remaining(ms, vehicleId);
  if (cost > left) return `VBM into ${to} costs ${cost} MP (${left} MP left) (ASLRB D2.3)`;

  return null;
}

/**
 * Whether VBM Freeze (ASLRB A7.212 Target Selection Limits) is active in `hex` against `firerSide`:
 * true when a mobile, non-wreck, armed/armored enemy AFV is currently in VBM in `hex`.
 */
export function vbmFreezeActive(env: QueryEnv, hex: HexId, firerSide: SideId): boolean {
  for (const vid of vbmHexes(env, hex)) {
    const v = env.state.pieces[vid];
    if (!v || v.side === firerSide) continue;
    if (v.loc.kind !== 'hex' || v.loc.hex !== hex) continue;
    if (isFreezingAfv(env, v)) return true;
  }
  return false;
}

/**
 * Why `firerId` may not fire at `targetHex` due to VBM Freeze / Target Selection Limits (ASLRB A7.212), or `null`.
 * Non-vehicle Infantry in the ground Location of a hex with a freezing enemy VBM AFV may only fire at targets in that hex.
 */
export function vbmTargetSelectionIllegal(
  env: QueryEnv,
  firerId: PieceId,
  targetHex: HexId | LocId,
): string | null {
  const raw = env.state.pieces[firerId];
  if (!raw) return null;
  const firer = raw.loc.kind === 'held' ? env.state.pieces[raw.loc.by] : raw;
  if (!firer) return null;
  if (vehicle(env, firer)) return null;
  if (!mmc(env, firer) && !smc(env, firer)) return null;

  const loc = locOf(env.state, firer);
  if (!loc || !isGroundLoc(loc)) return null;
  const firerHex = hexOfLoc(loc);
  if (hexOfLoc(targetHex) === firerHex) return null;

  if (vbmFreezeActive(env, firerHex, firer.side)) {
    return `${firerId} is frozen by an enemy AFV in VBM in ${firerHex} and may only fire at targets in ${firerHex} (ASLRB A7.212)`;
  }
  return null;
}

function clearVbm(ctx: Ctx, vehicleId: PieceId, reason: string) {
  if (!inVbm(ctx, vehicleId)) return;
  ctx.emit('asl.vbm.clear', { vehicle: vehicleId, reason });
}

export const aslVbmModule: RuleModule = {
  id: 'asl.vbm',
  ref: 'ASLRB D2.3, A7.212',
  summary:
    'Full ASL Vehicular Bypass Movement (D2.3): woods/building bypass at double open-ground MP, VCA alignment, conditional Bog Check, automatic VBM clear on exit/wreck/elimination, and VBM Freeze Target Selection Limits (A7.212).',
  requires: ['sk1.movement', 'sk1.fire', 'sk1.terrain', 'sk2.elevation', 'sk3.vehicles', 'sk3.vehicleMove'],
  install(r) {
    // ---------------------------------------------------------------- Events
    r.event<{ vehicle: PieceId; record: VbmRecord }>({
      type: 'asl.vbm.set',
      apply(d, p) {
        const cur = (d.ext[VBM_EXT] as VbmState | undefined) ?? {};
        d.ext[VBM_EXT] = { ...cur, [p.vehicle]: p.record };
      },
    });
    r.event<{ vehicle: PieceId; reason: string }>({
      type: 'asl.vbm.clear',
      apply(d, p) {
        const cur = d.ext[VBM_EXT] as VbmState | undefined;
        if (!cur || !(p.vehicle in cur)) return;
        const next = { ...cur };
        delete next[p.vehicle];
        if (Object.keys(next).length) d.ext[VBM_EXT] = next;
        else delete d.ext[VBM_EXT];
      },
    });

    // ---------------------------------------------------------------- D2.32: VBM Bog Check hook
    // VBM bypasses the woods/building obstacle so normal VBM does not trigger the obstacle Bog Check;
    // narrow, rubble, or woods-edge VBM still triggers a Bog Check.
    r.contribute({
      id: 'asl.vbm.bogIn',
      query: 'vehicle.bogIn',
      ref: 'ASLRB D2.32',
      when: ({ vehicle: id, hex, turn }, env) => !turn && inVbm(env, id) && vbmState(env)[id]?.hex === hex,
      apply: (_v, { hex }, env) => vbmNeedsBogCheck(env, hex),
    });

    // ---------------------------------------------------------------- A7.212: VBM Freeze Target Selection Limits
    r.contribute({
      id: 'asl.vbm.targetSelectionLimit',
      query: 'fire.illegal',
      layer: 10,
      ref: 'ASLRB A7.212',
      apply(v, { decl }, env) {
        if (v) return v;
        for (const id of [...decl.units, ...decl.sw]) {
          const why = vbmTargetSelectionIllegal(env, id, decl.target);
          if (why) return why;
        }
        return null;
      },
    });

    // ---------------------------------------------------------------- MPh: keep moving vehicle active if VBM is legal
    r.contribute({
      id: 'asl.vbm.moreToDo',
      query: 'move.moreToDo',
      apply(v, _ctx, env) {
        if (v) return v;
        const m = movingVehicle(env);
        if (!m || !m.ms.vehicle.started || m.ms.halted) return false;
        const fromHex = m.ms.hex ?? m.ms.off;
        if (!fromHex) return false;
        const map = statics(env).map;
        const neighbors = m.ms.hex ? map.neighbors(m.ms.hex) : moveInternals.offboardTargets(env, m.ms);
        return neighbors.some((to) => vbmIllegal(env, m.p.id, to, moverVca(env, m.p)) === null);
      },
    });

    // ---------------------------------------------------------------- D2.3: vmove.vbm action
    r.action<VbmStepAction>({
      type: 'vmove.vbm',
      decisionKinds: [PHASE_DECISION],
      legal(env) {
        if (env.state.phase !== 'MPh') return [];
        const m = movingVehicle(env);
        if (!m || !m.ms.vehicle.started || m.ms.halted) return [];
        const map = statics(env).map;
        const cands = m.ms.hex ? map.neighbors(m.ms.hex) : moveInternals.offboardTargets(env, m.ms);
        const out: { type: 'vmove.vbm'; to: HexId; ca: number }[] = [];
        for (const to of cands.sort()) {
          for (let ca = 0; ca < SPINES; ca++) {
            if (!vbmIllegal(env, m.p.id, to, ca)) out.push({ type: 'vmove.vbm', to, ca });
          }
        }
        return out;
      },
      validate(env, a) {
        if (a.side !== env.state.attacker) return 'Not your phase';
        const m = movingVehicle(env);
        if (!m) return 'No vehicle is currently moving (ASLRB D2.3)';
        return vbmIllegal(env, m.p.id, a.to, a.ca, a.hexside);
      },
      resolve(ctx, a) {
        const m = movingVehicle(ctx)!;
        const p = m.p;
        const d = moverDef(ctx, p)!;
        const fromHex = m.ms.hex ?? m.ms.off ?? null;
        const cost = vbmMpCost(ctx, p, fromHex, a.to);
        const hexsides = resolveVbmHexsides(ctx, fromHex, a.to, a.hexside);

        // Set VCA (and rotate TCA with hull if turreted).
        const oldVca = vcaOf(p);
        const delta = mod6(a.ca - oldVca);
        const newTca = d.turret === 'NT' ? a.ca : mod6(tcaOf(ctx, p) + delta);
        setTags(ctx, p.id, { [T3.vca]: a.ca, [T2.ca]: newTca });

        // Record VBM state before entry so MOVE_ENTERED's `vehicle.bogIn` sees VBM status.
        ctx.emit('asl.vbm.set', {
          vehicle: p.id,
          record: { hex: a.to, ca: a.ca, hexsides },
        });

        moveInternals.enter(ctx, m.ms, a.to, cost, { roadOnly: false, viaRoad: false });
      },
    });

    // ---------------------------------------------------------------- Clear VBM on exit, wreck, or elimination
    r.on<{ id: PieceId; loc: Piece['loc'] }>({
      id: 'asl.vbm.clearOnMove',
      event: 'piece.moved',
      handler(ctx, ev) {
        const rec = vbmState(ctx)[ev.payload.id];
        if (!rec) return;
        if (ev.payload.loc.kind !== 'hex' || ev.payload.loc.hex !== rec.hex) {
          clearVbm(ctx, ev.payload.id, 'moved');
        }
      },
    });
    r.on<{ id: PieceId; tags: Record<string, unknown> }>({
      id: 'asl.vbm.clearOnWreck',
      event: 'piece.tagged',
      handler(ctx, ev) {
        if (ev.payload.tags[T3.wreck] === true) clearVbm(ctx, ev.payload.id, 'wreck');
      },
    });
    r.on<{ id: PieceId }>({
      id: 'asl.vbm.clearOnEliminated',
      event: 'piece.eliminated',
      handler(ctx, ev) {
        clearVbm(ctx, ev.payload.id, 'eliminated');
      },
    });
  },
};
