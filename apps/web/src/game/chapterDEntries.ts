import type { HexId, Piece, PieceId, QueryEnv, SideId } from '@asl/engine';
import {
  abandonAfvIllegal,
  armoredAssaultIllegal,
  armoredAssaultState,
  bogRemovalIllegal,
  ccReactionFireIllegal,
  defOf,
  esbBaseNumber,
  esbIllegal,
  gunDuelIllegal,
  hexOfLoc,
  isAbandoned,
  motionAttemptIllegal,
  motionAttemptNeeded,
  nonCcReactionFireIllegal,
  ovrDrm,
  ovrFp,
  ovrMpCost,
  pieceLabel,
  platoonDeclareIllegal,
  platoonState,
  prcAboard,
  prcBailOutIllegal,
  prcLoadIllegal,
  prcOf,
  prcTowIllegal,
  prcUnhookIllegal,
  prcUnloadIllegal,
  recrewIllegal,
  scuttleIllegal,
  sideToward,
  statics,
  towedBy,
  vbmIllegal,
  vbmMpCost,
  vehicleOvrIllegal,
  vehicleTransportCapacity,
  type MoveState,
} from '@asl/rules';
import type { ActionCheck, GroupedWheelOption, SimpleWheelOption } from './chaptersBcEntries';

/*
 * Pure UI models for Full ASL Chapter D (Vehicles) player actions:
 * - Phase 1: VBM (D2.3), DEFENDER Motion Attempt (D2.401), ESB (D2.5), Bog Removal (D8.3)
 * - Phase 2: Vehicular Overrun (D7.1), CC / Non-CC Reaction Fire (D7.21–D7.22), Gun Duels (C2.2401, D3.3)
 * - Phase 3: Abandon / Re-crew / Scuttle AFV (D5.4), Armored Assault (D9.31)
 * - Phase 4: PRC Load / Unload / Bail Out & Gun Towing (D6, C10), Platoon Movement (D14)
 *
 * Every disabled option carries the rule reason so the wheel follows CONTRIBUTING.md §4.
 */

const shortUnit = (env: QueryEnv, id: PieceId): string => {
  const p = env.state.pieces[id];
  return p ? pieceLabel(env, p).replace(/^\S+ /, '') : id;
};

const hLabel = (hex: HexId): string => hexOfLoc(hex).replace(/^[a-z]/, '');

const isVehicle = (env: QueryEnv, p: Piece): boolean => defOf(env, p).kind === 'vehicle';

const isInfantry = (env: QueryEnv, p: Piece): boolean => {
  const k = defOf(env, p).kind;
  return k === 'squad' || k === 'hs' || k === 'crew' || k === 'leader';
};

const isGun = (env: QueryEnv, p: Piece): boolean => {
  const d = defOf(env, p);
  return d.kind === 'gun';
};

const piecesInHex = (env: QueryEnv, hex: HexId): Piece[] =>
  Object.values(env.state.pieces).filter((p) => p.loc.kind === 'hex' && hexOfLoc(p.loc.hex) === hexOfLoc(hex));

// ------------------------------------------------------------------ Moving vehicle (MPh): VBM, Overrun, ESB

/** Chapter D actions for the currently moving vehicle in MPh (VBM, OVR, ESB). */
export function movingVehicleChapterDEntries(
  env: QueryEnv,
  ms: MoveState | null | undefined,
  hex: HexId,
  check: ActionCheck,
): (SimpleWheelOption | GroupedWheelOption)[] {
  if (!ms || !ms.vehicle) return [];
  const vehId = ms.units[0];
  if (!vehId) return [];
  const v = env.state.pieces[vehId];
  if (!v) return [];

  const out: (SimpleWheelOption | GroupedWheelOption)[] = [];
  const fromHex = ms.hex ? hexOfLoc(ms.hex) : null;
  const targetHex = hexOfLoc(hex);
  const adjacent = !!fromHex && statics(env).map.neighbors(fromHex).includes(targetHex);

  // VBM (D2.3): right-clicking an adjacent hex offers Bypass entry
  if (adjacent && fromHex) {
    const ca = sideToward(statics(env).map, fromHex, targetHex) ?? Number(v.tags['vca'] ?? 0);
    const cost = vbmMpCost(env, v, fromHex, targetHex);
    const action = { type: 'vmove.vbm', to: targetHex, ca };
    const why = check(action) ?? vbmIllegal(env, v.id, targetHex, ca);
    if (!why || !/no bypassable|not adjacent/i.test(why)) {
      out.push({
        label: `VBM → ${hLabel(targetHex)} (${cost} MP)`,
        action,
        icon: '⤢',
        disabled: !!why,
        hint: why ?? `Enter ${hLabel(targetHex)} in Vehicular Bypass Movement along the obstacle hexside (${cost} MP; ASLRB D2.3, A7.212)`,
      });
    }
  }

  // Vehicular Overrun (D7.1): right-clicking an adjacent hex with enemy units
  if (adjacent && fromHex) {
    const hasEnemy = piecesInHex(env, targetHex).some((p) => p.side !== v.side && !p.tags['wreck']);
    if (hasEnemy) {
      const action = { type: 'vmove.ovr', to: targetHex };
      const why = check(action) ?? vehicleOvrIllegal(env, v.id, targetHex);
      const mp = ovrMpCost(env, v.id, targetHex);
      const fp = ovrFp(env, v.id, targetHex);
      const drm = ovrDrm(env, v.id, targetHex);
      const drmStr = drm === 0 ? '±0' : drm > 0 ? `+${drm}` : `${drm}`;
      out.push({
        label: `Overrun (OVR) → ${hLabel(targetHex)} (${mp} MP)`,
        action,
        icon: '⚡',
        disabled: !!why,
        hint: why ?? `Overrun ${hLabel(targetHex)}: ${fp} FP IFT (${drmStr} DRM), costs ${mp} MP (ASLRB D7.1)`,
      });
    }
  }

  // ESB (D2.5): right-clicking the moving vehicle's own hex
  if (fromHex && targetHex === fromHex) {
    const base = esbBaseNumber(env, v.id);
    const items: SimpleWheelOption[] = ([1, 2, 3] as const).map((extraMp) => {
      const action = { type: 'vmove.esb', extraMp };
      const why = check(action) ?? esbIllegal(env, v.id, extraMp);
      return {
        label: `+${extraMp} MP (DR ≤ ${base - extraMp})`,
        action,
        icon: '⚙',
        disabled: !!why,
        hint: why ?? `Attempt Excessive Speed Breakdown for +${extraMp} MP (needs DR ≤ ${base - extraMp} or vehicle Immobilizes; ASLRB D2.5)`,
      };
    });
    out.push({
      label: 'ESB (Extra MP)…',
      icon: '⚙',
      hint: `Attempt Excessive Speed Breakdown for +1 to +3 extra MP (base ${base}; ASLRB D2.5)`,
      items,
    });
  }

  return out;
}

// ------------------------------------------------------------------ Non-moving vehicle / hex actions (MPh)

/** Chapter D actions for vehicles, PRC, Towing, Armored Assault, and Platoon Movement in a hex during MPh. */
export function hexVehicleChapterDEntries(
  env: QueryEnv,
  hex: HexId,
  owner: SideId,
  phase: string,
  ms: MoveState | null | undefined,
  check: ActionCheck,
): (SimpleWheelOption | GroupedWheelOption)[] {
  if (phase !== 'MPh' || ms) return [];
  const targetHex = hexOfLoc(hex);
  const here = piecesInHex(env, targetHex);
  const ownVehs = here.filter((p) => p.side === owner && isVehicle(env, p) && !p.tags['wreck']);
  const ownInf = here.filter((p) => p.side === owner && isInfantry(env, p));
  const ownGuns = here.filter((p) => p.side === owner && isGun(env, p));
  const out: (SimpleWheelOption | GroupedWheelOption)[] = [];

  // 1. Bog Removal (D8.3)
  for (const v of ownVehs) {
    if (v.tags['bog'] === 'bogged' || v.tags['bog'] === 'mired') {
      const action = { type: 'vmove.unbog', vehicle: v.id };
      const why = check(action) ?? bogRemovalIllegal(env, v.id, owner);
      out.push({
        label: `Bog Removal: ${shortUnit(env, v.id)}`,
        action,
        icon: '⚒',
        disabled: !!why,
        hint: why ?? `Attempt to free ${shortUnit(env, v.id)} from ${String(v.tags['bog'])} status (ASLRB D8.3)`,
      });
    }
  }

  // 2. Abandon / Scuttle / Re-crew AFV (D5.4)
  const crewOps: SimpleWheelOption[] = [];
  for (const v of ownVehs) {
    if (!isAbandoned(v)) {
      const abAct = { type: 'vehicle.abandon', vehicle: v.id };
      const abWhy = check(abAct) ?? abandonAfvIllegal(env, v.id, owner);
      crewOps.push({
        label: `Abandon ${shortUnit(env, v.id)}`,
        action: abAct,
        icon: '⏏',
        disabled: !!abWhy,
        hint: abWhy ?? `Crew voluntarily abandons ${shortUnit(env, v.id)} as an Inherent Crew counter (ASLRB D5.4)`,
      });
      const scAct = { type: 'vehicle.scuttle', vehicle: v.id };
      const scWhy = check(scAct) ?? scuttleIllegal(env, v.id, owner);
      crewOps.push({
        label: `Scuttle ${shortUnit(env, v.id)}`,
        action: scAct,
        icon: '✕',
        disabled: !!scWhy,
        hint: scWhy ?? `Destroy ${shortUnit(env, v.id)} to deny capture (ASLRB D5.43)`,
      });
    } else {
      for (const c of ownInf.filter((u) => defOf(env, u).kind === 'crew')) {
        const rcAct = { type: 'vehicle.recrew', crew: c.id, vehicle: v.id };
        const rcWhy = check(rcAct) ?? recrewIllegal(env, c.id, v.id, owner);
        crewOps.push({
          label: `Re-crew ${shortUnit(env, v.id)} (${shortUnit(env, c.id)})`,
          action: rcAct,
          icon: '⮐',
          disabled: !!rcWhy,
          hint: rcWhy ?? `${shortUnit(env, c.id)} re-enters abandoned ${shortUnit(env, v.id)} (ASLRB D5.42)`,
        });
      }
    }
  }
  if (crewOps.length > 0) {
    out.push({
      label: 'Crew / Abandon AFV…',
      icon: '⏏',
      hint: 'Voluntary Abandonment, Re-crewing, and Scuttling (ASLRB D5.4–D5.43)',
      items: crewOps,
    });
  }

  // 3. Armored Assault (D9.31)
  const aa = armoredAssaultState(env);
  if (aa.active && aa.active.side === owner) {
    const endAct = { type: 'armoredAssault.end' };
    const endWhy = check(endAct);
    out.push({
      label: 'End Armored Assault',
      action: endAct,
      icon: '🛡',
      disabled: !!endWhy,
      hint: endWhy ?? 'End the current Armored Assault stack movement (ASLRB D9.31)',
    });
  } else if (ownVehs.length > 0 && ownInf.length > 0) {
    const aaItems: SimpleWheelOption[] = ownVehs.map((v) => {
      const unitIds = ownInf.map((u) => u.id);
      const action = { type: 'armoredAssault.start', vehicle: v.id, units: unitIds };
      const why = check(action) ?? armoredAssaultIllegal(env, v.id, unitIds, owner);
      return {
        label: `With ${shortUnit(env, v.id)} (${unitIds.length} inf)`,
        action,
        icon: '🛡',
        disabled: !!why,
        hint: why ?? `Move ${unitIds.length} infantry unit(s) with ${shortUnit(env, v.id)} for +1 AFV TEM and no FFMO (ASLRB D9.31)`,
      };
    });
    out.push({
      label: 'Armored Assault…',
      icon: '🛡',
      hint: 'Move Infantry alongside a friendly AFV for +1 TEM and FFMO protection (ASLRB D9.31)',
      items: aaItems,
    });
  }

  // 4. PRC & Gun Towing (D6, C10)
  const prcItems: SimpleWheelOption[] = [];
  for (const v of ownVehs) {
    const aboard = prcAboard(env, v.id);
    // Unload / Bail Out for aboard units
    for (const uId of aboard) {
      const uAct = { type: 'prc.unload', unit: uId };
      const uWhy = check(uAct) ?? prcUnloadIllegal(env, uId, owner);
      prcItems.push({
        label: `Unload ${shortUnit(env, uId)}`,
        action: uAct,
        icon: '⬇',
        disabled: !!uWhy,
        hint: uWhy ?? `Unload ${shortUnit(env, uId)} from ${shortUnit(env, v.id)} (ASLRB D6.5)`,
      });
      const bAct = { type: 'prc.bailOut', unit: uId };
      const bWhy = check(bAct) ?? prcBailOutIllegal(env, uId, owner);
      prcItems.push({
        label: `Bail Out ${shortUnit(env, uId)}`,
        action: bAct,
        icon: '⚠',
        disabled: !!bWhy,
        hint: bWhy ?? `${shortUnit(env, uId)} Bails Out of ${shortUnit(env, v.id)} with a NMC (ASLRB D6.24)`,
      });
    }
    // Load Passengers / Riders for infantry not already aboard
    const passCap = vehicleTransportCapacity(env, v.id, 'passenger');
    const riderCap = vehicleTransportCapacity(env, v.id, 'rider');
    for (const u of ownInf) {
      if (prcOf(env, u.id)) continue;
      if (passCap > 0) {
        const lAct = { type: 'prc.load', unit: u.id, vehicle: v.id, role: 'passenger' as const };
        const lWhy = check(lAct) ?? prcLoadIllegal(env, u.id, v.id, 'passenger', owner);
        prcItems.push({
          label: `Load Passenger: ${shortUnit(env, u.id)} → ${shortUnit(env, v.id)}`,
          action: lAct,
          icon: '⬆',
          disabled: !!lWhy,
          hint: lWhy ?? `Load ${shortUnit(env, u.id)} as Passenger aboard ${shortUnit(env, v.id)} (ASLRB D6.4)`,
        });
      }
      if (riderCap > 0) {
        const rAct = { type: 'prc.load', unit: u.id, vehicle: v.id, role: 'rider' as const };
        const rWhy = check(rAct) ?? prcLoadIllegal(env, u.id, v.id, 'rider', owner);
        prcItems.push({
          label: `Mount Rider: ${shortUnit(env, u.id)} → ${shortUnit(env, v.id)}`,
          action: rAct,
          icon: '⬆',
          disabled: !!rWhy,
          hint: rWhy ?? `Mount ${shortUnit(env, u.id)} as Rider on ${shortUnit(env, v.id)} (ASLRB D6.2)`,
        });
      }
    }
    // Tow / Unhook Guns (C10)
    const hooked = towedBy(env, v.id);
    if (hooked) {
      const uhAct = { type: 'prc.unhook', gun: hooked };
      const uhWhy = check(uhAct) ?? prcUnhookIllegal(env, hooked, owner);
      prcItems.push({
        label: `Unhook ${shortUnit(env, hooked)}`,
        action: uhAct,
        icon: '⛓',
        disabled: !!uhWhy,
        hint: uhWhy ?? `Unhook ${shortUnit(env, hooked)} from ${shortUnit(env, v.id)} (ASLRB C10.1)`,
      });
    } else {
      for (const g of ownGuns) {
        const tAct = { type: 'prc.tow', gun: g.id, vehicle: v.id };
        const tWhy = check(tAct) ?? prcTowIllegal(env, g.id, v.id, owner);
        prcItems.push({
          label: `Tow ${shortUnit(env, g.id)} with ${shortUnit(env, v.id)}`,
          action: tAct,
          icon: '⛓',
          disabled: !!tWhy,
          hint: tWhy ?? `Limber and hook ${shortUnit(env, g.id)} to ${shortUnit(env, v.id)} (ASLRB C10.1)`,
        });
      }
    }
  }
  if (prcItems.length > 0) {
    out.push({
      label: 'PRC & Towing…',
      icon: '⬆',
      hint: 'Load/Unload Passengers & Riders, Bail Out, or Tow/Unhook Guns (ASLRB D6, C10)',
      items: prcItems,
    });
  }

  // 5. Platoon Movement (D14)
  const ps = platoonState(env);
  if (ps.active && ps.active.side === owner) {
    const endAct = { type: 'platoon.end' };
    const endWhy = check(endAct);
    out.push({
      label: `End Platoon Move (${ps.active.vehicles.length} AFVs)`,
      action: endAct,
      icon: '■',
      disabled: !!endWhy,
      hint: endWhy ?? 'End the active Platoon Movement impulse sequence (ASLRB D14.2)',
    });
  } else if (ownVehs.length > 0) {
    // Collect own unmoved vehicles in this hex + adjacent hexes for Platoon Movement declaration
    const adjHexes = new Set<HexId>([targetHex, ...statics(env).map.neighbors(targetHex)]);
    const nearbyVehs = Object.values(env.state.pieces).filter(
      (p) =>
        p.side === owner &&
        isVehicle(env, p) &&
        !p.tags['wreck'] &&
        !p.tags['moved'] &&
        p.loc.kind === 'hex' &&
        adjHexes.has(hexOfLoc(p.loc.hex)),
    );
    if (nearbyVehs.length >= 2) {
      const ids = nearbyVehs.slice(0, 3).map((v) => v.id);
      const declAct = { type: 'platoon.declare', vehicles: ids };
      const declWhy = check(declAct) ?? platoonDeclareIllegal(env, ids, owner);
      out.push({
        label: `Platoon Move (${ids.length} AFVs)`,
        action: declAct,
        icon: '⇒',
        disabled: !!declWhy,
        hint: declWhy ?? `Declare Platoon Movement for ${ids.map((id) => shortUnit(env, id)).join(', ')} (ASLRB D14.1–D14.2)`,
      });
    }
  }

  return out;
}

// ------------------------------------------------------------------ DEFENDER First Fire window: Motion Attempt, Reaction Fire, Gun Duel

/** Chapter D actions available to the DEFENDER during a firstFire decision window. */
export function firstFireChapterDEntries(
  env: QueryEnv,
  hex: HexId,
  owner: SideId,
  ms: MoveState | null | undefined,
  check: ActionCheck,
): (SimpleWheelOption | GroupedWheelOption)[] {
  if (!ms || !ms.vehicle) return [];
  const movingVehId = ms.units[0];
  if (!movingVehId) return [];

  const targetHex = hexOfLoc(hex);
  const here = piecesInHex(env, targetHex);
  const ownVehs = here.filter((p) => p.side === owner && isVehicle(env, p) && !p.tags['wreck']);
  const ownInf = here.filter((p) => p.side === owner && isInfantry(env, p));
  const out: (SimpleWheelOption | GroupedWheelOption)[] = [];

  // 1. DEFENDER Motion Attempt (D2.401) & Gun Duel (C2.2401, D3.3) for defending vehicles
  for (const v of ownVehs) {
    const mAct = { type: 'vmove.motionAttempt', vehicle: v.id };
    const mWhy = check(mAct) ?? motionAttemptIllegal(env, v.id, owner);
    const needed = motionAttemptNeeded(env, v.id);
    out.push({
      label: `Motion Attempt (D2.401): ${shortUnit(env, v.id)}`,
      action: mAct,
      icon: '➜',
      disabled: !!mWhy,
      hint: mWhy ?? `DEFENDER Motion Attempt (needs dr ≤ ${needed}; ASLRB D2.401)`,
    });

    const gdAct = { type: 'gunDuel.declare', attacker: movingVehId, defender: v.id };
    const gdWhy = check(gdAct) ?? gunDuelIllegal(env, movingVehId, v.id);
    out.push({
      label: `Gun Duel: ${shortUnit(env, v.id)} vs ${shortUnit(env, movingVehId)}`,
      action: gdAct,
      icon: '⚔',
      disabled: !!gdWhy,
      hint: gdWhy ?? `Declare a Gun Duel against ${shortUnit(env, movingVehId)} (lowest Firer-Based TH DRM fires first; ASLRB C2.2401, D3.3)`,
    });
  }

  // 2. CC Reaction Fire (D7.21) & Non-CC Reaction Fire (D7.22) for infantry in the moving vehicle's hex
  if (ms.hex && hexOfLoc(ms.hex) === targetHex && ownInf.length > 0) {
    const ccIds = ownInf.map((u) => u.id);
    const ccAct = { type: 'reactionFire.cc', units: ccIds, vehicle: movingVehId };
    const ccWhy = check(ccAct) ?? ccReactionFireIllegal(env, ccIds, movingVehId, owner);
    out.push({
      label: `CC Reaction Fire (D7.21) (${ccIds.length})`,
      action: ccAct,
      icon: '⚔',
      disabled: !!ccWhy,
      hint: ccWhy ?? `Close Combat Reaction Fire against ${shortUnit(env, movingVehId)} after PAATC (ASLRB D7.21)`,
    });

    const nonCcItems: SimpleWheelOption[] = ownInf.map((u) => {
      const nAct = { type: 'reactionFire.nonCc', unit: u.id, vehicle: movingVehId };
      const nWhy = check(nAct) ?? nonCcReactionFireIllegal(env, u.id, movingVehId, owner);
      return {
        label: `${shortUnit(env, u.id)} vs ${shortUnit(env, movingVehId)}`,
        action: nAct,
        icon: '✦',
        disabled: !!nWhy,
        hint: nWhy ?? `Non-CC Reaction Fire (TPBF / LATW / FT / MG) vs ${shortUnit(env, movingVehId)} (ASLRB D7.22)`,
      };
    });
    if (nonCcItems.length === 1) {
      out.push({ ...nonCcItems[0]!, label: `Non-CC Reaction Fire (D7.22): ${shortUnit(env, ownInf[0]!.id)}` });
    } else if (nonCcItems.length > 1) {
      out.push({
        label: 'Non-CC Reaction Fire (D7.22)…',
        icon: '✦',
        hint: `TPBF / LATW / FT / MG Reaction Fire against ${shortUnit(env, movingVehId)} (ASLRB D7.22)`,
        items: nonCcItems,
      });
    }
  }

  return out;
}
