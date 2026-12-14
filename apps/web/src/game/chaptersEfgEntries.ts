import type { HexId, Piece, PieceId, QueryEnv, SideId } from '@asl/engine';
import {
  airAttackIllegal,
  airSupportState,
  ammoResupplyIllegal,
  barrageCreepIllegal,
  barrageFireIllegal,
  dareDeathIllegal,
  defOf,
  dozerClearIllegal,
  groundConditionOf,
  hexOfLoc,
  interrogateIllegal,
  isAmmoVehicle,
  isBeached,
  isBulldozer,
  isChinese,
  isCloaked,
  isJapaneseUnit,
  isLandingCraft,
  isNightScenario,
  isRampDown,
  lcBeachIllegal,
  lcRampIllegal,
  logisticsBarrageState,
  navalObaIllegal,
  nightCloakIllegal,
  nightDecloakIllegal,
  onSkis,
  pieceLabel,
  seaborneState,
  skiToggleIllegal,
  starshellIllegal,
  statics,
  thHeroIllegal,
  type MoveState,
} from '@asl/rules';
import type { ActionCheck, GroupedWheelOption, SimpleWheelOption } from './chaptersBcEntries';

/*
 * Pure UI models for Full ASL Chapters E (Miscellaneous), F (North Africa), and G (Pacific Theater):
 * - Chapter E: Night (Starshells, Cloaking), Interrogation, Ski Troops, Air Support, Ammo Vehicles, Barrage
 * - Chapter G: Japanese TH Heroes, Chinese Dare-Death Squads, Bulldozers, Landing Craft Ramp/Beach, Naval OBA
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

/** Contextual wheel entries for Chapters E, F, and G in a hex. */
export function hexEfgEntries(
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
  const ownVehs = here.filter((p) => p.side === owner && isVehicle(env, p) && !p.tags['wreck']);
  const out: (SimpleWheelOption | GroupedWheelOption)[] = [];

  // 1. Night (E1): Starshells & Cloaking
  if (isNightScenario(env) && ownInf.length > 0) {
    const nightItems: SimpleWheelOption[] = [];
    const primary = ownInf[0]!;
    const ssAct = { type: 'night.starshell', unit: primary.id, hex: targetHex };
    const ssWhy = check(ssAct) ?? starshellIllegal(env, primary.id, targetHex, owner);
    nightItems.push({
      label: `Fire Starshell → ${hLabel(targetHex)}`,
      action: ssAct,
      icon: '✦',
      disabled: !!ssWhy,
      hint: ssWhy ?? `Attempt Starshell illumination centered on ${hLabel(targetHex)} (3-hex radius; ASLRB E1.92)`,
    });
    for (const u of ownInf) {
      if (isCloaked(u)) {
        const dAct = { type: 'night.decloak', unit: u.id };
        const dWhy = check(dAct) ?? nightDecloakIllegal(env, u.id, owner);
        nightItems.push({
          label: `Decloak ${shortUnit(env, u.id)}`,
          action: dAct,
          icon: '👁',
          disabled: !!dWhy,
          hint: dWhy ?? `Remove Cloaking from ${shortUnit(env, u.id)} (ASLRB E1.42)`,
        });
      } else {
        const cAct = { type: 'night.cloak', unit: u.id };
        const cWhy = check(cAct) ?? nightCloakIllegal(env, u.id, owner);
        nightItems.push({
          label: `Cloak ${shortUnit(env, u.id)}`,
          action: cAct,
          icon: '☾',
          disabled: !!cWhy,
          hint: cWhy ?? `Place ${shortUnit(env, u.id)} under Cloaking (+1 MF; ASLRB E1.41)`,
        });
      }
    }
    out.push({
      label: 'Night (E1)…',
      icon: '☾',
      hint: 'Night Starshell illumination and Cloaking actions (ASLRB E1)',
      items: nightItems,
    });
  }

  // 2. Interrogation (E2)
  if (ownInf.length > 0) {
    const prisoners = here.filter((p) => p.tags['prisoner'] === true);
    if (prisoners.length > 0) {
      const guard = ownInf[0]!;
      const pris = prisoners[0]!;
      const iAct = { type: 'interrogate.attempt', guard: guard.id, prisoner: pris.id };
      const iWhy = check(iAct) ?? interrogateIllegal(env, guard.id, pris.id, owner);
      out.push({
        label: `Interrogate ${shortUnit(env, pris.id)} (E2)`,
        action: iAct,
        icon: '?',
        disabled: !!iWhy,
        hint: iWhy ?? `Interrogate prisoner for HIP/Dummy intelligence (ASLRB E2.2)`,
      });
    }
  }

  // 3. Ski Troops (E4) on snow
  const gc = groundConditionOf(env);
  if (ownInf.length > 0 && (gc === 'groundSnow' || gc === 'deepSnow' || ownInf.some((u) => onSkis(u)))) {
    const u = ownInf[0]!;
    const nextOn = !onSkis(u);
    const sAct = { type: 'ski.toggle', unit: u.id, on: nextOn };
    const sWhy = check(sAct) ?? skiToggleIllegal(env, u.id, nextOn, owner);
    out.push({
      label: nextOn ? `Don Skis: ${shortUnit(env, u.id)} (E4)` : `Doff Skis: ${shortUnit(env, u.id)} (E4)`,
      action: sAct,
      icon: '⛷',
      disabled: !!sWhy,
      hint: sWhy ?? (nextOn ? 'Put on Skis for snow movement bonus (ASLRB E4)' : 'Remove Skis to fire/fight normally (ASLRB E4)'),
    });
  }

  // 4. Air Support (E7)
  const airSt = airSupportState(env);
  const ownAircraft = Object.values(airSt.aircraft).filter((ac) => ac.side === owner && !ac.recalled && !ac.shotDown);
  if (ownAircraft.length > 0 && (phase === 'MPh' || phase === 'DFPh')) {
    const ac = ownAircraft[0]!;
    const airItems: SimpleWheelOption[] = (['point', 'strafing', 'bomb'] as const).map((attackKind) => {
      const aAct = { type: 'air.attack', aircraftId: ac.id, targetHex, attackKind };
      const aWhy = check(aAct) ?? airAttackIllegal(env, ac.id, targetHex, attackKind, owner);
      return {
        label: `${attackKind === 'point' ? 'Point Attack' : attackKind === 'strafing' ? 'Strafing Run' : 'Bombing Run'} → ${hLabel(targetHex)}`,
        action: aAct,
        icon: '✈',
        disabled: !!aWhy,
        hint: aWhy ?? `Execute ${attackKind} air attack on ${hLabel(targetHex)} (ASLRB E7.4)`,
      };
    });
    out.push({
      label: `Air Support (${ac.kind.toUpperCase()})…`,
      icon: '✈',
      hint: 'Sighting TC and Air Support attack runs (ASLRB E7)',
      items: airItems,
    });
  }

  // 5. Ammo Vehicles (E10) & Barrage (E12)
  for (const v of ownVehs) {
    if (isAmmoVehicle(env, v.id)) {
      const adjHexes = new Set<HexId>([targetHex, ...statics(env).map.neighbors(targetHex)]);
      const friendlyTargets = Object.values(env.state.pieces).filter(
        (p) => p.side === owner && p.id !== v.id && p.loc.kind === 'hex' && adjHexes.has(hexOfLoc(p.loc.hex)) && (p.tags['lowAmmo'] === true || isVehicle(env, p) || defOf(env, p).kind === 'gun'),
      );
      if (friendlyTargets.length > 0) {
        const tgt = friendlyTargets[0]!;
        const rAct = { type: 'ammoVehicle.resupply', vehicle: v.id, target: tgt.id };
        const rWhy = check(rAct) ?? ammoResupplyIllegal(env, v.id, tgt.id, owner);
        out.push({
          label: `Resupply ${shortUnit(env, tgt.id)} (E10)`,
          action: rAct,
          icon: '📦',
          disabled: !!rWhy,
          hint: rWhy ?? `Ammo Vehicle resupplies ${shortUnit(env, tgt.id)} (ASLRB E10.3)`,
        });
      }
    }
  }
  const lbSt = logisticsBarrageState(env);
  for (const b of Object.values(lbSt.barrages).filter((x) => x.side === owner && !x.lifted)) {
    const fAct = { type: 'barrage.fire', barrageId: b.id };
    const fWhy = check(fAct) ?? barrageFireIllegal(env, b.id, owner);
    const items: SimpleWheelOption[] = [
      {
        label: `Fire Barrage (${b.fp} FP)`,
        action: fAct,
        icon: '✸',
        disabled: !!fWhy,
        hint: fWhy ?? `Fire pre-plotted Barrage line (ASLRB E12.2)`,
      },
    ];
    if (b.creeping) {
      const cAct = { type: 'barrage.creep', barrageId: b.id, dir: b.creepDir ?? 0 };
      const cWhy = check(cAct) ?? barrageCreepIllegal(env, b.id, b.creepDir ?? 0, owner);
      items.push({
        label: 'Creep Barrage (1 hex)',
        action: cAct,
        icon: '⇒',
        disabled: !!cWhy,
        hint: cWhy ?? 'Advance Creeping Barrage line 1 hex (ASLRB E12.7)',
      });
    }
    out.push({
      label: `Barrage (${b.id})…`,
      icon: '✸',
      hint: 'Offboard Barrage and Creeping Barrage (ASLRB E12)',
      items,
    });
  }

  // 6. PTO Nationalities (G1 TH Hero, G18 Dare-Death)
  if (phase === 'MPh' || phase === 'PFPh') {
    for (const u of ownInf) {
      if (isJapaneseUnit(env, u)) {
        const enemyAfv = Object.values(env.state.pieces).find(
          (p) => p.side !== owner && isVehicle(env, p) && !p.tags['wreck'] && p.loc.kind === 'hex',
        );
        if (enemyAfv) {
          const thAct = { type: 'pto.thHero', unit: u.id, targetVehicle: enemyAfv.id };
          const thWhy = check(thAct) ?? thHeroIllegal(env, u.id, enemyAfv.id, owner);
          out.push({
            label: `Create TH Hero vs ${shortUnit(env, enemyAfv.id)} (G1.42)`,
            action: thAct,
            icon: '⚔',
            disabled: !!thWhy,
            hint: thWhy ?? `Create Japanese Tank-Hunter Hero charging ${shortUnit(env, enemyAfv.id)} (ASLRB G1.42)`,
          });
        }
        break;
      }
      if (isChinese(env, u)) {
        const ddAct = { type: 'pto.dareDeath', unit: u.id };
        const ddWhy = check(ddAct) ?? dareDeathIllegal(env, u.id, owner);
        out.push({
          label: `Declare Dare-Death: ${shortUnit(env, u.id)} (G18.6)`,
          action: ddAct,
          icon: '!',
          disabled: !!ddWhy,
          hint: ddWhy ?? `Designate Chinese Dare-Death Squad (Fanatic + Stealthy; ASLRB G18.6)`,
        });
        break;
      }
    }
  }

  // 7. Bulldozers (G15) & Landing Craft (G12)
  for (const v of ownVehs) {
    if (isBulldozer(env, v.id) && phase === 'MPh') {
      const clrAct = { type: 'dozer.clear', vehicle: v.id, targetHex, obstacle: 'wire' as const };
      const clrWhy = check(clrAct) ?? dozerClearIllegal(env, v.id, targetHex, 'wire', owner);
      out.push({
        label: `Dozer Clear: ${shortUnit(env, v.id)} (G15.4)`,
        action: clrAct,
        icon: '⚒',
        disabled: !!clrWhy,
        hint: clrWhy ?? `Clear obstacle in ${hLabel(targetHex)} with Bulldozer blade (ASLRB G15.4)`,
      });
    }
    if (isLandingCraft(env, v.id) && phase === 'MPh') {
      const nextDown = !isRampDown(v);
      const rAct = { type: 'lc.ramp', craft: v.id, down: nextDown };
      const rWhy = check(rAct) ?? lcRampIllegal(env, v.id, nextDown, owner);
      const nextBeached = !isBeached(v);
      const bAct = { type: 'lc.beach', craft: v.id, beached: nextBeached };
      const bWhy = check(bAct) ?? lcBeachIllegal(env, v.id, nextBeached, owner);
      out.push({
        label: `Landing Craft (${shortUnit(env, v.id)})…`,
        icon: '⚓',
        hint: 'Landing Craft Ramp and Beaching controls (ASLRB G12)',
        items: [
          {
            label: nextDown ? 'Drop Ramp' : 'Raise Ramp',
            action: rAct,
            icon: '⬇',
            disabled: !!rWhy,
            hint: rWhy ?? (nextDown ? 'Drop ramp for unloading (ASLRB G12.4)' : 'Raise ramp for armor protection (ASLRB G12.4)'),
          },
          {
            label: nextBeached ? 'Beach Craft' : 'Unbeach Craft',
            action: bAct,
            icon: '⚓',
            disabled: !!bWhy,
            hint: bWhy ?? (nextBeached ? 'Beach Landing Craft on shore (ASLRB G12.6)' : 'Unbeach Landing Craft (ASLRB G12.6)'),
          },
        ],
      });
    }
  }

  // 8. Naval OBA (G14.6)
  const sbSt = seaborneState(env);
  if (phase === 'PFPh' || phase === 'DFPh') {
    for (const mod of Object.values(sbSt.navalObaModules).filter((m) => m.side === owner)) {
      const nAct = { type: 'navalOba.fire', moduleId: mod.id, targetHex };
      const nWhy = check(nAct) ?? navalObaIllegal(env, mod.id, targetHex, owner);
      out.push({
        label: `Naval OBA (${mod.caliber}mm) → ${hLabel(targetHex)}`,
        action: nAct,
        icon: '✸',
        disabled: !!nWhy,
        hint: nWhy ?? `Fire ${mod.caliber}mm Naval OBA on ${hLabel(targetHex)} (ASLRB G14.6)`,
      });
    }
  }

  return out;
}
