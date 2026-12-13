import type { Action, Ctx, Location, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { byId, defOf, hexOf, isMmcDef, isSmcDef, personnelInHex, swHeldBy, vehiclesInHex } from '../common/pieces';
import { locOf } from '../common/location';
import type { MmcDef, SmcDef, VehicleDef } from '../common/statics';
import { PHASE_DECISION, askPhaseOwner } from '../common/turn';
import { P as MP, type CasualtyFn, type FailMcFn } from '../sk1/morale';
import { moveState } from '../sk1/movement';
import {
  T,
  gun,
  inMelee,
  isBroken,
  isGoodOrder,
  isPinned,
  mmc,
  pieceOf,
  ppOf,
  setTags,
  smc,
  sw,
} from '../sk1/status';
import { ACQ_CLEAR, T2, gunsOf } from '../sk2/status';
import { T3, inMotion, isWreck, vehicle } from '../sk3/status';

/*
 * Full ASL PRC — Passengers, Riders, Bail Out / Collateral Attacks, and Gun Towing (ASLRB D6.1–D6.8, C10).
 *
 * - D6.1 / D6.4 Passengers: Good Order Infantry may load onto a stopped friendly transport (halftrack/truck)
 *   during the owner's MPh up to the vehicle's PP capacity (default 10 PP or VehicleDef.pp).
 * - D6.2 Riders: Good Order Infantry may mount a stopped friendly non-OT armored AFV during the owner's MPh
 *   (10 PP capacity: 1 squad + SMC, or equivalent).
 * - D6.5 Unloading: Passengers/Riders may unload during the owner's MPh when their carrying vehicle is Stopped.
 * - D6.24 Bail Out: Voluntary (`prc.bailOut`) or forced (when the carrying vehicle becomes a wreck) dismount;
 *   each bailing unit must take a Normal Morale Check (NMC), breaking on failure, and is removed from `aboard`.
 * - C10 / D6.8 Gun Towing: During the owner's MPh, a stopped friendly vehicle with towing capability may hook up
 *   a friendly Gun in the same hex (`prc.tow`, marking the Gun `limbered: true`), move it automatically with the
 *   vehicle, and unhook it (`prc.unhook`, clearing `limbered`) while Stopped.
 */

export const PRC_EXT = 'asl.prc';
export const LIMBERED_TAG = 'limbered';

export type PrcRole = 'passenger' | 'rider';

export interface PrcRecord {
  vehicle: PieceId;
  role: PrcRole;
}

export interface PrcState {
  aboard: Record<PieceId, PrcRecord>;
  towed: Record<PieceId, PieceId>;
}

export type PrcLoadAction = Action & {
  type: 'prc.load';
  unit: PieceId;
  vehicle: PieceId;
  role: PrcRole;
};

export type PrcUnloadAction = Action & {
  type: 'prc.unload';
  unit: PieceId;
};

export type PrcBailOutAction = Action & {
  type: 'prc.bailOut';
  unit: PieceId;
};

export type PrcTowAction = Action & {
  type: 'prc.tow';
  gun: PieceId;
  vehicle: PieceId;
};

export type PrcUnhookAction = Action & {
  type: 'prc.unhook';
  gun: PieceId;
};

export interface PrcLoadedEvent {
  unit: PieceId;
  vehicle: PieceId;
  role: PrcRole;
}

export interface PrcUnloadedEvent {
  unit: PieceId;
  vehicle: PieceId;
  role: PrcRole;
}

export interface PrcBailedOutEvent {
  unit: PieceId;
  vehicle: PieceId;
  mcDr: [number, number];
  broken: boolean;
}

export interface PrcTowedEvent {
  gun: PieceId;
  vehicle: PieceId;
}

export interface PrcUnhookedEvent {
  gun: PieceId;
  vehicle: PieceId;
}

type PrcVehicleDef = VehicleDef & {
  pp?: number;
  towing?: boolean;
  halftrack?: boolean;
  transport?: boolean;
};

const TRANSPORT_NAME_RE = /\b(truck|halftrack|half-track|ht|carrier|transport|jeep|kubelwagen|blitz|bren|universal|m3a1|251|250)\b/i;

function isArmoredAfv(d: VehicleDef): boolean {
  return !d.unarmored && (d.af.hull.front > 0 || d.af.hull.side > 0 || d.af.hull.rear > 0);
}

function isTransportVehicle(d: VehicleDef): boolean {
  const ext = d as PrcVehicleDef;
  if (typeof ext.pp === 'number') return ext.pp > 0;
  if (ext.transport === true || ext.halftrack === true) return true;
  if (d.unarmored) return true;
  return TRANSPORT_NAME_RE.test(d.name);
}

function canTowGun(d: VehicleDef): boolean {
  const ext = d as PrcVehicleDef;
  if (typeof ext.towing === 'boolean') return ext.towing;
  return isTransportVehicle(d);
}

function isVehicleStopped(env: QueryEnv, v: Piece): boolean {
  if (inMotion(v)) return false;
  const ms = moveState(env);
  if (ms?.vehicle && ms.units[0] === v.id && !ms.vehicle.stopped) return false;
  return true;
}

/** Portage Point weight of an Infantry unit (including any SW PP above its IPC; ASLRB D6.1). */
function unitPrcPp(env: QueryEnv, unitId: PieceId): number {
  const p = env.state.pieces[unitId];
  if (!p) return 0;
  const m = mmc(env, p);
  let base = 0;
  let ipc = 0;
  if (m) {
    base = m.kind === 'squad' ? 10 : 5;
    ipc = m.kind === 'squad' ? 3 : 2;
  } else if (smc(env, p)) {
    base = 1;
    ipc = 1;
  } else {
    return 0;
  }
  const swPp = swHeldBy(env.state, unitId)
    .filter((w) => !!sw(env, w))
    .reduce((sum, w) => sum + ppOf(env, w), 0);
  return base + Math.max(0, swPp - ipc);
}

/** Total PP of all units aboard `vehicleId` plus an optional candidate `adding`, accounting for D6.2 Rider SMC allowance. */
function totalPrcPp(env: QueryEnv, vehicleId: PieceId, role: PrcRole, adding?: PieceId): number {
  const units = [...prcAboard(env, vehicleId)];
  if (adding && !units.includes(adding)) units.push(adding);
  if (role === 'rider') {
    let mmcPp = 0;
    let smcCount = 0;
    let smcExcessSw = 0;
    for (const id of units) {
      const p = env.state.pieces[id];
      if (!p) continue;
      if (smc(env, p)) {
        smcCount += 1;
        smcExcessSw += Math.max(0, unitPrcPp(env, id) - 1);
      } else {
        mmcPp += unitPrcPp(env, id);
      }
    }
    // ASLRB D6.2: 1 squad (10 PP) + 1 SMC may ride on a tank; 1 SMC rides free alongside MMC.
    const countedSmc = mmcPp > 0 ? Math.max(0, smcCount - 1) : smcCount;
    return mmcPp + countedSmc + smcExcessSw;
  }
  return units.reduce((sum, id) => sum + unitPrcPp(env, id), 0);
}

/** Current PRC & Towing state from `state.ext[PRC_EXT]`. */
export function prcState(env: QueryEnv): PrcState {
  return (env.state.ext[PRC_EXT] as PrcState | undefined) ?? { aboard: {}, towed: {} };
}

/** Sorted list of PieceIds currently aboard `vehicleId`. */
export function prcAboard(env: QueryEnv, vehicleId: PieceId): PieceId[] {
  const { aboard } = prcState(env);
  return Object.entries(aboard)
    .filter(([unitId, rec]) => rec.vehicle === vehicleId && env.state.pieces[unitId]?.loc.kind !== 'eliminated')
    .map(([unitId]) => unitId)
    .sort();
}

/** PRC record for `unitId` if currently aboard a vehicle, or null. */
export function prcOf(env: QueryEnv, unitId: PieceId): PrcRecord | null {
  return prcState(env).aboard[unitId] ?? null;
}

/** Gun currently towed by `vehicleId`, or null. */
export function towedBy(env: QueryEnv, vehicleId: PieceId): PieceId | null {
  const { towed } = prcState(env);
  for (const [gunId, vId] of Object.entries(towed).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (vId === vehicleId && env.state.pieces[gunId]?.loc.kind !== 'eliminated') return gunId;
  }
  return null;
}

/**
 * PP transport capacity of `vehicleId` for `role` (ASLRB D6.1, D6.2):
 * - Riders: 10 PP (1 squad + SMC per D6.2) on non-OT armored AFVs; 0 otherwise.
 * - Passengers: `VehicleDef.pp` if present, otherwise 10 PP on halftracks/trucks/transports; 0 otherwise.
 */
export function vehicleTransportCapacity(env: QueryEnv, vehicleId: PieceId, role: PrcRole): number {
  const v = env.state.pieces[vehicleId];
  const d = v && vehicle(env, v);
  if (!v || !d) return 0;
  if (role === 'rider') {
    return isArmoredAfv(d) && !d.openTopped ? 10 : 0;
  }
  if (!isTransportVehicle(d)) return 0;
  const ext = d as PrcVehicleDef;
  return typeof ext.pp === 'number' ? ext.pp : 10;
}

/**
 * Why `unitId` of `side` may not load onto `vehicleId` as `role`, or null if legal (ASLRB D6.2, D6.4).
 */
export function prcLoadIllegal(
  env: QueryEnv,
  unitId: PieceId,
  vehicleId: PieceId,
  role: PrcRole,
  side: SideId,
): string | null {
  if (env.state.phase !== 'MPh') {
    return "Loading PRC is only allowed during the owner's MPh (ASLRB D6.4)";
  }
  if (side !== env.state.attacker) {
    return 'Only the ATTACKER may load PRC during their MPh (ASLRB D6.4)';
  }
  const u = env.state.pieces[unitId];
  if (!u || (!mmc(env, u) && !smc(env, u))) {
    return 'Only Infantry units may load as PRC (ASLRB D6.1)';
  }
  if (u.side !== side) return 'Not your unit (ASLRB D6.4)';
  if (u.loc.kind !== 'hex') return 'Unit is not on the map (ASLRB D6.4)';
  if (isBroken(u)) return 'A broken unit cannot load onto a vehicle (ASLRB D6.4)';
  if (isPinned(u)) return 'A pinned unit cannot load onto a vehicle (ASLRB D6.4)';
  if (inMelee(env, locOf(env.state, u))) return 'A unit in Melee cannot load onto a vehicle (ASLRB D6.4)';
  if (!isGoodOrder(env, u)) return 'Only Good Order Infantry may load onto a vehicle (ASLRB D6.4)';
  if (prcOf(env, unitId)) return 'Unit is already aboard a vehicle (ASLRB D6.4)';

  const v = env.state.pieces[vehicleId];
  const vd = v && vehicle(env, v);
  if (!v || !vd) return 'Not a vehicle (ASLRB D6.4)';
  if (v.side !== side) return 'Cannot load onto an enemy vehicle (ASLRB D6.4)';
  if (v.loc.kind !== 'hex') return 'Vehicle is not on the map (ASLRB D6.4)';
  if (isWreck(v)) return 'Cannot load onto a wreck (ASLRB D6.4)';
  if (hexOf(env.state, u) !== hexOf(env.state, v)) {
    return 'Unit must be in the same hex as the vehicle to load (ASLRB D6.4)';
  }
  if (!isVehicleStopped(env, v)) {
    return 'Vehicle must be Stopped to load PRC (ASLRB D6.4)';
  }

  if (role === 'rider') {
    if (!isArmoredAfv(vd)) {
      return 'Riders may only mount a non-OT armored AFV (ASLRB D6.2)';
    }
    if (vd.openTopped) {
      return 'Open-Topped vehicles cannot carry Riders (ASLRB D6.2)';
    }
  } else if (!isTransportVehicle(vd)) {
    return 'Only a halftrack, truck, or transport vehicle may carry Passengers (ASLRB D6.1, D6.4)';
  }

  const cap = vehicleTransportCapacity(env, vehicleId, role);
  const needed = totalPrcPp(env, vehicleId, role, unitId);
  if (cap <= 0 || needed > cap) {
    return role === 'rider'
      ? `Exceeds vehicle Rider capacity (${needed} PP > ${cap} PP; ASLRB D6.2)`
      : `Exceeds vehicle Passenger capacity (${needed} PP > ${cap} PP; ASLRB D6.1, D6.4)`;
  }

  return null;
}

/**
 * Why `unitId` of `side` may not unload from its carrying vehicle, or null if legal (ASLRB D6.5).
 */
export function prcUnloadIllegal(env: QueryEnv, unitId: PieceId, side: SideId): string | null {
  if (env.state.phase !== 'MPh') {
    return "Unloading PRC is only allowed during the owner's MPh (ASLRB D6.5)";
  }
  if (side !== env.state.attacker) {
    return 'Only the ATTACKER may unload PRC during their MPh (ASLRB D6.5)';
  }
  const u = env.state.pieces[unitId];
  if (!u || u.loc.kind === 'eliminated') return 'No such unit';
  if (u.side !== side) return 'Not your unit (ASLRB D6.5)';
  const rec = prcOf(env, unitId);
  if (!rec) return 'Unit is not aboard a vehicle (ASLRB D6.5)';
  const v = env.state.pieces[rec.vehicle];
  if (!v || !vehicle(env, v)) return 'Carrying vehicle not found (ASLRB D6.5)';
  if (v.side !== side) return 'Not your vehicle (ASLRB D6.5)';
  if (!isVehicleStopped(env, v)) {
    return 'Vehicle must be Stopped to unload PRC (ASLRB D6.5)';
  }
  return null;
}

/**
 * Why `unitId` of `side` may not voluntarily Bail Out now, or null if legal (ASLRB D6.24).
 */
export function prcBailOutIllegal(env: QueryEnv, unitId: PieceId, side: SideId): string | null {
  const u = env.state.pieces[unitId];
  if (!u || u.loc.kind === 'eliminated') return 'No such unit';
  if (u.side !== side) return 'Not your unit (ASLRB D6.24)';
  const rec = prcOf(env, unitId);
  if (!rec) return 'Unit is not aboard a vehicle (ASLRB D6.24)';
  const v = env.state.pieces[rec.vehicle];
  if (!v) return 'Carrying vehicle not found (ASLRB D6.24)';
  return null;
}

/**
 * Why `gunId` of `side` may not be hooked up to `vehicleId` for towing, or null if legal (ASLRB C10.1, D6.8).
 */
export function prcTowIllegal(
  env: QueryEnv,
  gunId: PieceId,
  vehicleId: PieceId,
  side: SideId,
): string | null {
  if (env.state.phase !== 'MPh') {
    return "Hooking up a Gun for towing is only allowed during the owner's MPh (ASLRB C10.1, D6.8)";
  }
  if (side !== env.state.attacker) {
    return 'Only the ATTACKER may hook up a Gun during their MPh (ASLRB C10.1, D6.8)';
  }
  const g = env.state.pieces[gunId];
  if (!g || !gun(env, g)) return 'Not a Gun (ASLRB C10.1)';
  if (g.side !== side) return 'Not your Gun (ASLRB C10.1)';
  if (g.loc.kind === 'eliminated') return 'Gun is eliminated (ASLRB C10.1)';
  if (prcState(env).towed[gunId]) return 'Gun is already being towed (ASLRB C10.1)';

  const v = env.state.pieces[vehicleId];
  const vd = v && vehicle(env, v);
  if (!v || !vd) return 'Not a vehicle (ASLRB C10.1)';
  if (v.side !== side) return 'Not your vehicle (ASLRB C10.1)';
  if (v.loc.kind !== 'hex') return 'Vehicle is not on the map (ASLRB C10.1)';
  if (isWreck(v)) return 'A wreck cannot tow a Gun (ASLRB C10.1)';
  if (!canTowGun(vd)) return 'Vehicle lacks towing capability (ASLRB C10.1, D6.8)';
  if (towedBy(env, vehicleId) !== null) return 'Vehicle is already towing a Gun (ASLRB C10.1)';
  if (hexOf(env.state, g) !== hexOf(env.state, v)) {
    return 'Gun must be in the same hex as the towing vehicle (ASLRB C10.1)';
  }
  if (!isVehicleStopped(env, v)) {
    return 'Vehicle must be Stopped to hook up a Gun (ASLRB C10.1, D6.8)';
  }
  return null;
}

/**
 * Why `gunId` of `side` may not be unhooked from its towing vehicle, or null if legal (ASLRB C10.1, D6.8).
 */
export function prcUnhookIllegal(env: QueryEnv, gunId: PieceId, side: SideId): string | null {
  if (env.state.phase !== 'MPh') {
    return "Unhooking a towed Gun is only allowed during the owner's MPh (ASLRB C10.1, D6.8)";
  }
  if (side !== env.state.attacker) {
    return 'Only the ATTACKER may unhook a Gun during their MPh (ASLRB C10.1, D6.8)';
  }
  const g = env.state.pieces[gunId];
  if (!g || !gun(env, g)) return 'Not a Gun (ASLRB C10.1)';
  if (g.side !== side) return 'Not your Gun (ASLRB C10.1)';
  const vehicleId = prcState(env).towed[gunId];
  if (!vehicleId) return 'Gun is not being towed (ASLRB C10.1)';
  const v = env.state.pieces[vehicleId];
  if (!v || !vehicle(env, v)) return 'Towing vehicle not found (ASLRB C10.1)';
  if (v.side !== side) return 'Not your vehicle (ASLRB C10.1)';
  if (!isVehicleStopped(env, v)) {
    return 'Vehicle must be Stopped to unhook a Gun (ASLRB C10.1, D6.8)';
  }
  return null;
}

/** Resolve a voluntary or forced Bail Out NMC for `unitId` from `vehicleId` (ASLRB D6.24). */
function resolveBailOut(ctx: Ctx, unitId: PieceId, vehicleId: PieceId, reason: string): void {
  const u = ctx.state.pieces[unitId];
  if (!u || u.loc.kind === 'eliminated') return;
  const d = defOf(ctx, u);
  if (!isMmcDef(d) && !isSmcDef(d)) return;

  const wasBroken = isBroken(u);
  const morale = ctx.query(
    'unit.morale',
    { unit: unitId, check: reason },
    wasBroken ? (d as MmcDef | SmcDef).brokenMorale : (d as MmcDef | SmcDef).morale,
  );
  const extraDrm = ctx.query('mc.drm', { unit: unitId, kind: 'MC', reason }, 0);
  const roll = ctx.roll(`Bail Out NMC for ${unitId} from ${vehicleId}`);
  const mcDr = roll.dice as [number, number];
  const final = roll.total + extraDrm;

  let broken = wasBroken;
  if (roll.total === 12) {
    if (wasBroken) {
      ctx.emit('piece.eliminated', { id: unitId, reason: `${reason}: original 12 on Bail Out NMC while broken` });
    } else {
      ctx.proc<FailMcFn>(MP.failMc)(ctx, unitId, Math.max(0, final - morale), reason);
      ctx.proc<CasualtyFn>(MP.casualtyReduce)(ctx, unitId, `${reason}: original 12 on Bail Out NMC`);
    }
    broken = true;
  } else if (final > morale) {
    if (wasBroken) {
      ctx.proc<CasualtyFn>(MP.casualtyReduce)(ctx, unitId, `${reason}: failed Bail Out NMC while broken`);
    } else {
      ctx.proc<FailMcFn>(MP.failMc)(ctx, unitId, final - morale, reason);
    }
    broken = true;
  }

  ctx.emit('asl.prc.bailedOut', {
    unit: unitId,
    vehicle: vehicleId,
    mcDr,
    broken,
  });
}

export const aslPrcModule: RuleModule = {
  id: 'asl.prc',
  ref: 'ASLRB D6.1–D6.8, C10',
  summary: 'Full ASL PRC: Passengers, Riders, Bail Out / Collateral NMC, and Gun Towing.',
  requires: ['common.pieces', 'sk1.status', 'sk1.morale', 'sk3.vehicleMove'],
  install(r) {
    r.event<PrcLoadedEvent>({
      type: 'asl.prc.loaded',
      apply(d, payload) {
        const cur = (d.ext[PRC_EXT] as PrcState | undefined) ?? { aboard: {}, towed: {} };
        d.ext[PRC_EXT] = {
          ...cur,
          aboard: { ...cur.aboard, [payload.unit]: { vehicle: payload.vehicle, role: payload.role } },
        };
      },
    });

    r.event<PrcUnloadedEvent>({
      type: 'asl.prc.unloaded',
      apply(d, payload) {
        const cur = (d.ext[PRC_EXT] as PrcState | undefined) ?? { aboard: {}, towed: {} };
        const nextAboard = { ...cur.aboard };
        delete nextAboard[payload.unit];
        d.ext[PRC_EXT] = { ...cur, aboard: nextAboard };
      },
    });

    r.event<PrcBailedOutEvent>({
      type: 'asl.prc.bailedOut',
      apply(d, payload) {
        const cur = (d.ext[PRC_EXT] as PrcState | undefined) ?? { aboard: {}, towed: {} };
        const nextAboard = { ...cur.aboard };
        delete nextAboard[payload.unit];
        d.ext[PRC_EXT] = { ...cur, aboard: nextAboard };
      },
    });

    r.event<PrcTowedEvent>({
      type: 'asl.prc.towed',
      apply(d, payload) {
        const cur = (d.ext[PRC_EXT] as PrcState | undefined) ?? { aboard: {}, towed: {} };
        d.ext[PRC_EXT] = {
          ...cur,
          towed: { ...cur.towed, [payload.gun]: payload.vehicle },
        };
      },
    });

    r.event<PrcUnhookedEvent>({
      type: 'asl.prc.unhooked',
      apply(d, payload) {
        const cur = (d.ext[PRC_EXT] as PrcState | undefined) ?? { aboard: {}, towed: {} };
        const nextTowed = { ...cur.towed };
        delete nextTowed[payload.gun];
        d.ext[PRC_EXT] = { ...cur, towed: nextTowed };
      },
    });

    // Automatic transport movement: when a vehicle moves to a new hex, all aboard PRC and any towed Gun move with it.
    r.on<{ id: PieceId; loc: Location }>({
      id: 'asl.prc.followVehicle',
      event: 'piece.moved',
      handler(ctx, ev) {
        const p = ctx.state.pieces[ev.payload.id];
        if (!p || !vehicle(ctx, p)) return;
        if (ev.payload.loc.kind !== 'hex') return;
        const targetHex = ev.payload.loc.hex;

        for (const unitId of prcAboard(ctx, p.id)) {
          const u = ctx.state.pieces[unitId];
          if (!u || u.loc.kind === 'eliminated') continue;
          if (u.loc.kind === 'hex' && u.loc.hex === targetHex) continue;
          ctx.emit('piece.moved', { id: unitId, loc: { ...ev.payload.loc } });
        }

        const gunId = towedBy(ctx, p.id);
        if (gunId) {
          const g = ctx.state.pieces[gunId];
          if (g && g.loc.kind !== 'eliminated' && (g.loc.kind !== 'hex' || g.loc.hex !== targetHex)) {
            ctx.emit('piece.moved', { id: gunId, loc: { ...ev.payload.loc } });
          }
        }
      },
    });

    // Forced Bail Out (ASLRB D6.24): when a carrying vehicle becomes a wreck, every Passenger/Rider aboard must Bail Out.
    r.on<{ id: PieceId; tags: Record<string, unknown> }>({
      id: 'asl.prc.bailOutOnWreck',
      event: 'piece.tagged',
      handler(ctx, ev) {
        if (ev.payload.tags[T3.wreck] !== true) return;
        const v = ctx.state.pieces[ev.payload.id];
        if (!v || !vehicle(ctx, v)) return;
        const aboard = prcAboard(ctx, v.id);
        for (const unitId of aboard) {
          resolveBailOut(ctx, unitId, v.id, `Forced Bail Out from wrecked ${v.id} (ASLRB D6.24)`);
        }
      },
    });

    r.action<PrcLoadAction>({
      type: 'prc.load',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        if (env.state.phase !== 'MPh' || d.owner !== env.state.attacker) return [];
        const out: { type: 'prc.load'; unit: PieceId; vehicle: PieceId; role: PrcRole }[] = [];
        const vehicles = Object.values(env.state.pieces)
          .filter((p) => p.side === d.owner && p.loc.kind === 'hex' && !!vehicle(env, p) && !isWreck(p))
          .sort(byId);
        for (const v of vehicles) {
          const hex = hexOf(env.state, v)!;
          for (const u of personnelInHex(env, hex, d.owner).sort(byId)) {
            for (const role of ['passenger', 'rider'] as const) {
              if (!prcLoadIllegal(env, u.id, v.id, role, d.owner)) {
                out.push({ type: 'prc.load', unit: u.id, vehicle: v.id, role });
              }
            }
          }
        }
        return out;
      },
      validate(env, a) {
        return prcLoadIllegal(env, a.unit, a.vehicle, a.role, a.side);
      },
      resolve(ctx, a) {
        setTags(ctx, a.unit, { [T.moved]: true });
        ctx.emit('asl.prc.loaded', { unit: a.unit, vehicle: a.vehicle, role: a.role });
        ctx.popDecision();
        askPhaseOwner(ctx, a.side);
      },
    });

    r.action<PrcUnloadAction>({
      type: 'prc.unload',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        if (env.state.phase !== 'MPh' || d.owner !== env.state.attacker) return [];
        return Object.keys(prcState(env).aboard)
          .sort()
          .filter((unitId) => !prcUnloadIllegal(env, unitId, d.owner))
          .map((unit) => ({ type: 'prc.unload' as const, unit }));
      },
      validate(env, a) {
        return prcUnloadIllegal(env, a.unit, a.side);
      },
      resolve(ctx, a) {
        const rec = prcOf(ctx, a.unit)!;
        setTags(ctx, a.unit, { [T.moved]: true });
        ctx.emit('asl.prc.unloaded', { unit: a.unit, vehicle: rec.vehicle, role: rec.role });
        ctx.popDecision();
        askPhaseOwner(ctx, a.side);
      },
    });

    r.action<PrcBailOutAction>({
      type: 'prc.bailOut',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        return Object.keys(prcState(env).aboard)
          .sort()
          .filter((unitId) => !prcBailOutIllegal(env, unitId, d.owner))
          .map((unit) => ({ type: 'prc.bailOut' as const, unit }));
      },
      validate(env, a) {
        return prcBailOutIllegal(env, a.unit, a.side);
      },
      resolve(ctx, a) {
        const rec = prcOf(ctx, a.unit)!;
        resolveBailOut(ctx, a.unit, rec.vehicle, `Bail Out from ${rec.vehicle} (ASLRB D6.24)`);
        ctx.popDecision();
        askPhaseOwner(ctx, a.side);
      },
    });

    r.action<PrcTowAction>({
      type: 'prc.tow',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        if (env.state.phase !== 'MPh' || d.owner !== env.state.attacker) return [];
        const out: { type: 'prc.tow'; gun: PieceId; vehicle: PieceId }[] = [];
        const guns = gunsOf(env, d.owner);
        for (const g of guns) {
          const hex = hexOf(env.state, g);
          if (!hex) continue;
          for (const v of vehiclesInHex(env, hex, d.owner, true).sort(byId)) {
            if (!prcTowIllegal(env, g.id, v.id, d.owner)) {
              out.push({ type: 'prc.tow', gun: g.id, vehicle: v.id });
            }
          }
        }
        return out;
      },
      validate(env, a) {
        return prcTowIllegal(env, a.gun, a.vehicle, a.side);
      },
      resolve(ctx, a) {
        const g = pieceOf(ctx, a.gun);
        const v = pieceOf(ctx, a.vehicle);
        if (g.loc.kind === 'held' && v.loc.kind === 'hex') {
          ctx.emit('piece.moved', { id: a.gun, loc: { ...v.loc } });
        }
        setTags(ctx, a.gun, { [LIMBERED_TAG]: true, [T2.emplaced]: null, ...ACQ_CLEAR });
        ctx.emit('asl.prc.towed', { gun: a.gun, vehicle: a.vehicle });
        ctx.popDecision();
        askPhaseOwner(ctx, a.side);
      },
    });

    r.action<PrcUnhookAction>({
      type: 'prc.unhook',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        if (env.state.phase !== 'MPh' || d.owner !== env.state.attacker) return [];
        return Object.keys(prcState(env).towed)
          .sort()
          .filter((gunId) => !prcUnhookIllegal(env, gunId, d.owner))
          .map((gun) => ({ type: 'prc.unhook' as const, gun }));
      },
      validate(env, a) {
        return prcUnhookIllegal(env, a.gun, a.side);
      },
      resolve(ctx, a) {
        const vehicleId = prcState(ctx).towed[a.gun]!;
        setTags(ctx, a.gun, { [LIMBERED_TAG]: null });
        ctx.emit('asl.prc.unhooked', { gun: a.gun, vehicle: vehicleId });
        ctx.popDecision();
        askPhaseOwner(ctx, a.side);
      },
    });
  },
};
