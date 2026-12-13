import type { HexId, Piece, PieceId, QueryEnv, SideId } from '@asl/engine';
import {
  captureEquipmentIllegal,
  cavalryDismountIllegal,
  cavalryGallopIllegal,
  cavalryMountIllegal,
  cavalryState,
  cliffClimbIllegal,
  cycleDismountIllegal,
  cycleKindOf,
  ddScreenIllegal,
  defOf,
  hexOfLoc,
  isDdScreenUp,
  isDdTank,
  isGalloping,
  isMounted,
  isRiverHex,
  nahverteidigungswaffeIllegal,
  obaParams,
  obaState,
  pieceLabel,
  radioRepairIllegal,
  ramIllegal,
  reverseMoveIllegal,
  reverseMoveMpCost,
  sNUsageNumber,
  statics,
  streamDepthAt,
  swimIllegal,
  atmmIllegal,
  type MoveState,
} from '@asl/rules';
import type { ActionCheck, GroupedWheelOption, SimpleWheelOption } from './chaptersBcEntries';

/*
 * Pure UI models for Full ASL Chapters A–D completion actions:
 * - Chapter A: Cavalry (A13), Captured Equipment (A21)
 * - Chapter B: Swimming (B21.4), Cliff Climbing (B11.4)
 * - Chapter C: OBA Radio Repair (C1.22), ATMM (C13.7)
 * - Chapter D: Nahverteidigungswaffe sN (D13.5), Reverse Move (D2.23), Ram (D7.3),
 *              Motorcycles/Bicycles (D15), DD Tank Screen (D16)
 *
 * Every disabled option carries the rule reason so the wheel follows CONTRIBUTING.md §4.
 */

const shortUnit = (env: QueryEnv, id: PieceId): string => {
  const p = env.state.pieces[id];
  return p ? pieceLabel(env, p).replace(/^\S+ /, '') : id;
};

const hLabel = (hex: HexId): string => hexOfLoc(hex).replace(/^[a-z]/, '');

const isInfantry = (env: QueryEnv, p: Piece): boolean => {
  const k = defOf(env, p).kind;
  return k === 'squad' || k === 'hs' || k === 'crew' || k === 'leader';
};

const isVehicle = (env: QueryEnv, p: Piece): boolean => defOf(env, p).kind === 'vehicle';

const piecesInHex = (env: QueryEnv, hex: HexId): Piece[] =>
  Object.values(env.state.pieces).filter((p) => p.loc.kind === 'hex' && hexOfLoc(p.loc.hex) === hexOfLoc(hex));

// ------------------------------------------------------------------ Moving vehicle (MPh): Reverse, Ram, sN, DD Screen

/** Additional Chapter D actions for the currently moving vehicle (Reverse Move, Ram, sN, DD Screen). */
export function movingVehicleAdExtrasEntries(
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

  // Reverse Movement (D2.23) when right-clicking a rear adjacent hex
  if (adjacent && fromHex) {
    const revAct = { type: 'vmove.reverse', to: targetHex };
    const revWhy = check(revAct) ?? reverseMoveIllegal(env, v.id, targetHex);
    if (!revWhy || !/rear/i.test(revWhy)) {
      const mp = reverseMoveMpCost(env, v.id, targetHex);
      out.push({
        label: `Reverse → ${hLabel(targetHex)} (${mp} MP)`,
        action: revAct,
        icon: '↶',
        disabled: !!revWhy,
        hint: revWhy ?? `Reverse into ${hLabel(targetHex)} (${mp} MP; ASLRB D2.23)`,
      });
    }
  }

  // Ramming (D7.3) when right-clicking a hex with an enemy vehicle
  if (fromHex && targetHex === fromHex) {
    const enemyVehs = piecesInHex(env, targetHex).filter((p) => p.side !== v.side && isVehicle(env, p) && !p.tags['wreck']);
    for (const ev of enemyVehs) {
      const ramAct = { type: 'vmove.ram', target: ev.id };
      const ramWhy = check(ramAct) ?? ramIllegal(env, v.id, ev.id);
      out.push({
        label: `Ram ${shortUnit(env, ev.id)} (D7.3)`,
        action: ramAct,
        icon: '💥',
        disabled: !!ramWhy,
        hint: ramWhy ?? `Ram ${shortUnit(env, ev.id)} in ${hLabel(targetHex)} (ASLRB D7.3)`,
      });
    }

    // Nahverteidigungswaffe sN (D13.5)
    if ((sNUsageNumber(env, v.id) ?? 0) > 0) {
      const snHe = { type: 'vehicle.sN', vehicle: v.id, mode: 'he' as const };
      const snSm = { type: 'vehicle.sN', vehicle: v.id, mode: 'smoke' as const };
      const heWhy = check(snHe) ?? nahverteidigungswaffeIllegal(env, v.id, v.side, 'he');
      const smWhy = check(snSm) ?? nahverteidigungswaffeIllegal(env, v.id, v.side, 'smoke');
      out.push({
        label: 'sN Dispenser (D13.5)…',
        icon: '☁',
        hint: 'German Nahverteidigungswaffe close-defense HE / Smoke dispenser (ASLRB D13.5)',
        items: [
          {
            label: 'Fire sN HE (own hex)',
            action: snHe,
            icon: '✸',
            disabled: !!heWhy,
            hint: heWhy ?? 'Fire Nahverteidigungswaffe HE vs enemy unarmored units in this hex (ASLRB D13.5)',
          },
          {
            label: 'Place sN Smoke',
            action: snSm,
            icon: '☁',
            disabled: !!smWhy,
            hint: smWhy ?? 'Place Dispersed Smoke in this hex with sN dispenser (ASLRB D13.5)',
          },
        ],
      });
    }

    // DD Tank flotation screen (D16)
    if (isDdTank(env, v.id)) {
      const up = !isDdScreenUp(v);
      const ddAct = { type: 'amphibian.ddScreen', vehicle: v.id, up };
      const ddWhy = check(ddAct) ?? ddScreenIllegal(env, v.id, up, v.side);
      out.push({
        label: up ? 'Raise DD Screen (D16)' : 'Drop DD Screen (D16)',
        action: ddAct,
        icon: '⚓',
        disabled: !!ddWhy,
        hint: ddWhy ?? (up ? 'Raise DD Tank flotation screen for amphibious crossing (ASLRB D16)' : 'Lower DD Tank flotation screen to enable MA fire (ASLRB D16)'),
      });
    }
  }

  return out;
}

// ------------------------------------------------------------------ Non-moving hex actions (RPh, MPh, CCPh)

/** Additional Chapters A–D actions in a hex (Cavalry, Capture, Swim, Cliff Climb, Radio Repair, ATMM, Cycles). */
export function hexAdExtrasEntries(
  env: QueryEnv,
  hex: HexId,
  owner: SideId,
  phase: string,
  ms: MoveState | null | undefined,
  check: ActionCheck,
): (SimpleWheelOption | GroupedWheelOption)[] {
  if (ms) return [];
  const targetHex = hexOfLoc(hex);
  const here = piecesInHex(env, targetHex);
  const ownInf = here.filter((p) => p.side === owner && isInfantry(env, p));
  const out: (SimpleWheelOption | GroupedWheelOption)[] = [];

  // 1. Cavalry (A13): Dismount / Gallop / Remount
  const cavItems: SimpleWheelOption[] = [];
  const cavSt = cavalryState(env);
  for (const u of ownInf) {
    if (isMounted(u)) {
      const disAct = { type: 'cavalry.dismount', unit: u.id };
      const disWhy = check(disAct) ?? cavalryDismountIllegal(env, u.id, owner);
      cavItems.push({
        label: `Dismount ${shortUnit(env, u.id)}`,
        action: disAct,
        icon: '⬇',
        disabled: !!disWhy,
        hint: disWhy ?? `Dismount ${shortUnit(env, u.id)} from Cavalry horses (ASLRB A13.34)`,
      });
      if (phase === 'MPh' && !isGalloping(u)) {
        const galAct = { type: 'cavalry.gallop', unit: u.id };
        const galWhy = check(galAct) ?? cavalryGallopIllegal(env, u.id, owner);
        cavItems.push({
          label: `Gallop ${shortUnit(env, u.id)} (14 MF)`,
          action: galAct,
          icon: '⇒',
          disabled: !!galWhy,
          hint: galWhy ?? `Declare Gallop (+2 MF to 14 MF total; ASLRB A13.31)`,
        });
      }
    } else if ((cavSt.dismountedHorses[targetHex] ?? 0) > 0) {
      const mntAct = { type: 'cavalry.mount', unit: u.id };
      const mntWhy = check(mntAct) ?? cavalryMountIllegal(env, u.id, owner);
      cavItems.push({
        label: `Remount ${shortUnit(env, u.id)}`,
        action: mntAct,
        icon: '⬆',
        disabled: !!mntWhy,
        hint: mntWhy ?? `Remount dismounted horses in ${hLabel(targetHex)} (ASLRB A13.34)`,
      });
    }
  }
  if (cavItems.length > 0) {
    out.push({
      label: 'Cavalry (A13)…',
      icon: '♞',
      hint: 'Cavalry Gallop, Dismount, and Remount actions (ASLRB A13)',
      items: cavItems,
    });
  }

  // 2. Captured Equipment (A21): claim unpossessed enemy SW/Gun or abandoned enemy AFV
  if (ownInf.length > 0 && (phase === 'RPh' || phase === 'MPh' || phase === 'CCPh')) {
    const claimable = here.filter((p) => p.side !== owner && (defOf(env, p).kind === 'sw' || defOf(env, p).kind === 'gun' || p.tags['abandoned'] === true));
    if (claimable.length > 0) {
      const claimer = ownInf[0]!;
      const capItems: SimpleWheelOption[] = claimable.map((target) => {
        const act = { type: 'equipment.capture', unit: claimer.id, target: target.id };
        const why = check(act) ?? captureEquipmentIllegal(env, claimer.id, target.id, owner);
        return {
          label: `Capture ${shortUnit(env, target.id)}`,
          action: act,
          icon: '⚑',
          disabled: !!why,
          hint: why ?? `${shortUnit(env, claimer.id)} claims enemy ${shortUnit(env, target.id)} (ASLRB A21.1–A21.2)`,
        };
      });
      out.push({
        label: 'Capture Equipment (A21)…',
        icon: '⚑',
        hint: 'Claim unpossessed enemy SW, Gun, or abandoned AFV (ASLRB A21)',
        items: capItems,
      });
    }
  }

  // 3. Swimming (B21.4) in river/deep water hexes during MPh
  if (phase === 'MPh' && ownInf.length > 0 && (isRiverHex(env, targetHex) || streamDepthAt(env, targetHex) === 'deep' || streamDepthAt(env, targetHex) === 'flooded')) {
    const u = ownInf[0]!;
    const swimAct = { type: 'water.swim', unit: u.id };
    const swimWhy = check(swimAct) ?? swimIllegal(env, u.id, owner);
    out.push({
      label: `Swim: ${shortUnit(env, u.id)} (B21.4)`,
      action: swimAct,
      icon: '≈',
      disabled: !!swimWhy,
      hint: swimWhy ?? `Enter water swimming (-2 fire DRM, drops SW; ASLRB B21.4)`,
    });
  }

  // 4. Cliff Climbing (B11.4) during MPh when adjacent to a cliff hexside
  if (phase === 'MPh' && ownInf.length > 0) {
    const u = ownInf[0]!;
    const neighbors = statics(env).map.neighbors(targetHex);
    const climbItems: SimpleWheelOption[] = [];
    for (const to of neighbors) {
      const act = { type: 'cliff.climb', unit: u.id, to };
      const why = check(act) ?? cliffClimbIllegal(env, u.id, to, owner);
      if (!why || !/no cliff/i.test(why)) {
        climbItems.push({
          label: `Climb → ${hLabel(to)}`,
          action: act,
          icon: '⛰',
          disabled: !!why,
          hint: why ?? `${shortUnit(env, u.id)} climbs cliff to ${hLabel(to)} (all MF, Hazardous Movement; ASLRB B11.4)`,
        });
      }
    }
    if (climbItems.length > 0) {
      out.push({
        label: 'Climb Cliff (B11.4)…',
        icon: '⛰',
        hint: 'Scale or descend an adjacent cliff hexside (ASLRB B11.4)',
        items: climbItems,
      });
    }
  }

  // 5. OBA Radio / Field Phone Repair (C1.22) in RPh
  if (phase === 'RPh') {
    for (const cfg of obaParams(env).filter((m) => m.side === owner)) {
      const st = obaState(env, cfg.id);
      if (st.malfunctioned) {
        const repAct = { type: 'oba.repairRadio', moduleId: cfg.id };
        const repWhy = check(repAct) ?? radioRepairIllegal(env, cfg.id, owner);
        out.push({
          label: `Repair ${cfg.caliber}mm OBA Radio (C1.22)`,
          action: repAct,
          icon: '🔧',
          disabled: !!repWhy,
          hint: repWhy ?? `Attempt Radio/Phone repair (dr 1 repairs, dr 6 disables; ASLRB C1.22)`,
        });
      }
    }
  }

  // 6. Anti-Tank Magnetic Mine (ATMM, C13.7) in MPh/CCPh
  if ((phase === 'MPh' || phase === 'CCPh') && ownInf.length > 0) {
    const enemyVehs = here.filter((p) => p.side !== owner && isVehicle(env, p) && !p.tags['wreck']);
    if (enemyVehs.length > 0) {
      const u = ownInf[0]!;
      const ev = enemyVehs[0]!;
      const atmmAct = { type: 'latw.atmm', unit: u.id, vehicle: ev.id };
      const atmmWhy = check(atmmAct) ?? atmmIllegal(env, u.id, ev.id, owner);
      if (!atmmWhy || !/german|1944/i.test(atmmWhy)) {
        out.push({
          label: `ATMM vs ${shortUnit(env, ev.id)} (C13.7)`,
          action: atmmAct,
          icon: '⚔',
          disabled: !!atmmWhy,
          hint: atmmWhy ?? `German ATMM check against ${shortUnit(env, ev.id)} (-3 CC DRM on success; ASLRB C13.7)`,
        });
      }
    }
  }

  // 7. Motorcycles & Bicycles (D15): Dismount
  for (const u of ownInf) {
    const ck = cycleKindOf(u);
    if (ck) {
      const dAct = { type: 'cycle.dismount', unit: u.id };
      const dWhy = check(dAct) ?? cycleDismountIllegal(env, u.id, owner);
      out.push({
        label: `Dismount ${ck === 'motorcycle' ? 'Motorcycle' : 'Bicycle'}: ${shortUnit(env, u.id)}`,
        action: dAct,
        icon: '⬇',
        disabled: !!dWhy,
        hint: dWhy ?? `Dismount ${ck} (ASLRB D15)`,
      });
    }
  }

  return out;
}
