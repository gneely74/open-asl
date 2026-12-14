import {
  Layer,
  type Action,
  type Ctx,
  type HexId,
  type Piece,
  type PieceId,
  type QueryEnv,
  type RuleModule,
  type SideId,
} from '@asl/engine';
import { locOf } from '../common/location';
import { byId, defOf, hexOf, isVehicleDef, otherSide, personnelAt, statics, swHeldBy } from '../common/pieces';
import type { SwDef, VehicleDef } from '../common/statics';
import { PHASE_DECISION } from '../common/turn';
import { ccStateOf } from '../sk1/closeCombat';
import { hasLos } from '../sk1/known';
import { P as MP, applyElr, eliminate, elrReplacement, type FailMcFn, type UnitFn } from '../sk1/morale';
import { T, isBroken, isCx, isGoodOrder, isPinned, mmc, pieceOf, setTags, sideSetup, smc } from '../sk1/status';
import { cowerExempt } from './cowering';
import { DISRUPTED } from './disruption';
import { FANATIC } from './fanatic';
import { freshId } from './freshId';
import { isBerserk } from './heatOfBattle';
import { nationalityYear } from './nationalities';
import { isUnarmedDef } from './prisoners';
import { STEALTHY, isLax } from './stealth';

/**
 * Full ASL Chapter G PTO Nationalities (ASLRB G1 The Japanese, G17 U.S.M.C. & Early US Army,
 * G18 The Chinese).
 *
 * - G1 The Japanese:
 *   - G1.11–G1.12 Step Reduction: armed, non-berserk Japanese squads (and infantry-crews) have no
 *     broken side; a failed MC Step Reduces them (Full-Strength → Reduced-Strength/Striped →
 *     unbroken Half-Squad → eliminated on subsequent CR) while retaining pinned/TI/CX/FL/Acq.
 *   - G1.42–G1.424 Tank-Hunter (T-H) Heroes: Good Order Japanese squad/HS within 8 hexes/MF and LOS
 *     of an enemy AFV (MPh ≤ 8, APh ADJACENT, CCPh same hex) may attempt (Final dr ≤ 3; +1 HS,
 *     +2 Conscript, -2 possessing DC; Original 6 pins creator unless Banzai) to create a T-H Hero
 *     (ATMM/DC, 8 MF, impervious to pins, charges target AFV).
 *   - G1.64 Hand-to-Hand CC: Japanese Infantry/Cavalry ATTACKER or ambusher forces H-t-H CC with
 *     an extra -1 DRM (unless every participating Japanese unit is pinned/Unarmed); never vs AFV/PRC.
 *   - G1.62 No Quarter / G1.61 No PAATC / G1.63 Knee Mortars (50mm Type 89 Light Mortar).
 * - G17 U.S.M.C. & Early US Army:
 *   - G17.1–G17.5: Elite MMC (ELR 5, no Disruption), 7-6-8 / 6-6-8 Assault Fire & Spraying Fire,
 *     free setup / leaderless NTC Deploy for 7-6-8, Stealthy Raiders (5-5-8/2-3-8), Paramarines,
 *     60mm Mortar OBA capability, and broken-side Morale not +1 over Good Order.
 * - G18 The Chinese:
 *   - G18.2 G.M.D. vs G18.3 Red Chinese: Red Chinese use Partisan rules (A25.24), are immune to
 *     Cowering, and may use Commissars (G18.31: failed rally does not Replace/eliminate).
 *   - G18.43 Temporary Crews (+2 drm to A21.22 AFV Start dr), G18.44 4× Captured Equipment VP,
 *     G18.5 Human Wave (GMD & Red), G18.7 No Quarter vs Japanese.
 *   - G18.6–G18.62 Dare-Death Squads (≤ 10% FRU non-5-3-7 squads): become Fanatic + Stealthy +
 *     eligible for Human Wave / AT attack and Japanese-style H-t-H CC (-1 CC DRM vs Personnel).
 */

export const PTO_NATIONALITIES_EXT = 'asl.ptoNationalities';
export const TH_HERO_TAG = 'thHero';
export const DARE_DEATH_TAG = 'dareDeath';

export const TH_HERO_CREATED_EVENT = 'asl.pto.thHeroCreated';
export const DARE_DEATH_DECLARED_EVENT = 'asl.pto.dareDeathDeclared';
export const PTO_STEP_REDUCED_EVENT = 'asl.pto.stepReduced';

export interface ThHeroEvent {
  heroId: PieceId | null;
  unit: PieceId;
  targetVehicle: PieceId;
  side: SideId;
  hex: HexId;
  dr: number;
  drm: number;
  finalDr: number;
  created: boolean;
  pinnedCreator: boolean;
  hasDc: boolean;
  hasAtmm: boolean;
  mfAllowance: number;
  pinExempt: boolean;
}

export interface DareDeathEvent {
  unit: PieceId;
  side: SideId;
  hex: HexId;
  fanatic: boolean;
  stealthy: boolean;
  humanWaveEligible: boolean;
  atAttackEligible: boolean;
}

export interface PtoNationalitiesState {
  thHeroesCreated: ThHeroEvent[];
  thHeroAttemptsThisPhase: PieceId[];
  dareDeathUnits: PieceId[];
  dareDeathDeclarations: DareDeathEvent[];
}

export type ThHeroCreateAction = Action & {
  type: 'pto.thHero';
  unit: PieceId;
  targetVehicle: PieceId;
};

export type DareDeathDeclareAction = Action & {
  type: 'pto.dareDeath';
  unit: PieceId;
};

export interface JapaneseStepReductionResult {
  applicable: boolean;
  stage: 'full' | 'reduced' | 'hs' | 'crew' | 'na';
  outcome: 'stripe' | 'halfSquad' | 'eliminate' | 'break' | 'na';
  nextDefId: string | null;
  staysUnbroken: boolean;
  retainsStatus: boolean;
}

export interface UsmcCapabilities {
  isUsmc: boolean;
  elite: boolean;
  elr: number;
  noDisruption: boolean;
  assaultFire: boolean;
  sprayingFire: boolean;
  mortar60mmOba: boolean;
  stealthyRaider: boolean;
  paramarine: boolean;
  freeSetupDeploy: boolean;
  leaderlessDeployNtc: boolean;
  brokenMoraleNotIncreased: boolean;
}

export interface ChineseCapabilities {
  faction: 'gmd' | 'red' | 'none';
  isChinese: boolean;
  isRedChinese: boolean;
  commissarsAllowed: boolean;
  commissarNoReplacementOnFail: boolean;
  humanWaveAllowed: boolean;
  cowerImmune: boolean;
  partisanRules: boolean;
  temporaryCrewStartDrm: number;
  noQuarterInEffect: boolean;
  capturedEquipmentVpMultiplier: 4 | 2;
  redThNumbers: boolean;
  dareDeathEligible: boolean;
  onePaatc: boolean;
  laxAtNight: boolean;
  wpCapable: boolean;
}

declare module '@asl/engine' {
  interface QueryCatalog {
    /** Full ASL Chapter G PTO Nationalities state (ASLRB G1, G17–G18). */
    'pto.nationalitiesState': {
      ctx: Record<string, unknown>;
      value: PtoNationalitiesState;
    };
  }
}

interface PtoSsrParams {
  side?: SideId;
  defs?: string[];
  redChinese?: boolean;
  usmc?: boolean;
  raider?: boolean;
  paramarine?: boolean;
  mortar60mmOba?: boolean;
}

const EMPTY_STATE: PtoNationalitiesState = {
  thHeroesCreated: [],
  thHeroAttemptsThisPhase: [],
  dareDeathUnits: [],
  dareDeathDeclarations: [],
};

const USMC_DEF_RE = /^am\.(768|668|558|558r|558p|458|348h|238h|238rh|238ph|248h|228)(\.|$)/;
const USMC_768_RE = /^am\.768(\.|$)/;
const USMC_668_RE = /^am\.668(\.|$)/;
const USMC_RAIDER_RE = /^am\.(558r|238rh)(\.|$)/;
const USMC_PARA_RE = /^am\.(558p|238ph)(\.|$)/;
const CHINESE_537_RE = /^(cn|ch|gmd)\.537(\.|$)/;
const TH_HERO_PHASES = new Set<string>(['MPh', 'APh', 'CCPh']);

const ssrEntries = (env: QueryEnv, modules: readonly string[]): PtoSsrParams[] =>
  statics(env)
    .scenario.ssr.filter((s) => modules.includes(s.module))
    .map((s) => (s.params ?? {}) as unknown as PtoSsrParams);

const ssrMatches = (env: QueryEnv, modules: readonly string[], side: SideId, defId: string): boolean =>
  ssrEntries(env, modules).some((q) => (!q.side || q.side === side) && (!q.defs || q.defs.includes(defId)));

const enemyHasNationality = (env: QueryEnv, side: SideId, nat: string): boolean => {
  if (env.state.sides.length < 2) return false;
  const enemy = otherSide(env.state, side);
  const setup = statics(env).scenario.sides.find((s) => s.side === enemy);
  if (setup && (setup.nationality === nat || setup.nationalities?.includes(nat))) return true;
  return Object.values(env.state.pieces).some((p) => p.side === enemy && defOf(env, p).nationality === nat);
};

const isAfvPiece = (env: QueryEnv, p: Piece): boolean => {
  const def = defOf(env, p);
  if (!isVehicleDef(def)) return false;
  if ((def as VehicleDef).unarmored) return false;
  if (p.tags['wreck'] === true || p.tags['burning'] === true) return false;
  return true;
};

const hasDcPossessed = (env: QueryEnv, unitId: PieceId): boolean =>
  swHeldBy(env.state, unitId).some((w) => (defOf(env, w) as SwDef).type === 'DC');

/** Read the PTO Nationalities extension state (ASLRB G1, G17–G18). */
export function ptoNationalitiesState(env: QueryEnv): PtoNationalitiesState {
  const raw = env.state.ext[PTO_NATIONALITIES_EXT] as PtoNationalitiesState | undefined;
  return raw ?? EMPTY_STATE;
}

// ---------------------------------------------------------------- G1: The Japanese

/** G1: True when `p` is a Japanese unit (`nationality === 'ja'`, `ja.` counter, or `japanese` tag). */
export function isJapaneseUnit(env: QueryEnv, p: Piece): boolean {
  const nat = defOf(env, p).nationality;
  return nat === 'ja' || p.defId.startsWith('ja.') || p.tags['japanese'] === true;
}

const isJapaneseInfantry = (env: QueryEnv, p: Piece): boolean =>
  isJapaneseUnit(env, p) && !!(mmc(env, p) || smc(env, p)) && !isUnarmedDef(env, p);

/**
 * G1.11–G1.12 Japanese Step Reduction:
 * Armed, non-berserk Japanese squads (and infantry-crews) undergo Step Reduction rather than breaking
 * on a failed MC: Full-Strength → Reduced-Strength (Stripe, unbroken) → Half-Squad (unbroken) →
 * eliminated on subsequent reduction.
 */
export function japaneseStepReduction(env: QueryEnv, p: Piece): JapaneseStepReductionResult {
  const na: JapaneseStepReductionResult = {
    applicable: false,
    stage: 'na',
    outcome: 'na',
    nextDefId: null,
    staysUnbroken: false,
    retainsStatus: false,
  };
  if (!isJapaneseUnit(env, p) || isBerserk(p)) return na;
  const m = mmc(env, p);
  if (!m || m.unarmed) return na;

  if (m.kind === 'crew') {
    if (m.stepTo) {
      return {
        applicable: true,
        stage: 'crew',
        outcome: 'stripe',
        nextDefId: m.stepTo,
        staysUnbroken: true,
        retainsStatus: true,
      };
    }
    if (m.fullOf) {
      return {
        applicable: true,
        stage: 'crew',
        outcome: m.reducesTo ? 'break' : 'eliminate',
        nextDefId: m.reducesTo ?? null,
        staysUnbroken: false,
        retainsStatus: false,
      };
    }
    return na;
  }

  if (m.kind === 'squad') {
    // Full-Strength squad with explicit Reduced-Strength (`stepTo`) side → flips to Striped side (G1.121).
    if (m.stepTo) {
      return {
        applicable: true,
        stage: 'full',
        outcome: 'stripe',
        nextDefId: m.stepTo,
        staysUnbroken: true,
        retainsStatus: true,
      };
    }
    // Reduced-Strength (Striped) squad → exchanged for unbroken Half-Squad (G1.122).
    if (m.fullOf || p.tags['striped'] === true) {
      return {
        applicable: true,
        stage: 'reduced',
        outcome: m.reducesTo ? 'halfSquad' : 'eliminate',
        nextDefId: m.reducesTo ?? null,
        staysUnbroken: Boolean(m.reducesTo),
        retainsStatus: Boolean(m.reducesTo),
      };
    }
    // Simplified Japanese squad counter without explicit `stepTo` → Step Reduces to Half-Squad if `reducesTo` exists.
    if (m.noBrokenSide || m.reducesTo) {
      return {
        applicable: true,
        stage: 'full',
        outcome: m.reducesTo ? 'halfSquad' : 'eliminate',
        nextDefId: m.reducesTo ?? null,
        staysUnbroken: Boolean(m.reducesTo),
        retainsStatus: Boolean(m.reducesTo),
      };
    }
    return na;
  }

  // Half-Squad: cannot step-reduce further; subsequent reduction eliminates it.
  return {
    applicable: true,
    stage: 'hs',
    outcome: 'eliminate',
    nextDefId: null,
    staysUnbroken: false,
    retainsStatus: false,
  };
}

/**
 * G1.64 Hand-to-Hand CC:
 * Japanese Infantry/Cavalry may enter/force Hand-to-Hand CC (receiving an extra -1 DRM) when at
 * least one unbroken, unpinned, armed Japanese Infantry/Cavalry unit of `side` is present
 * (and, when a `hex` is specified, `side` is the ATTACKER or ambusher there and was not ambushed).
 */
export function japaneseHthCcAllowed(env: QueryEnv, side: SideId, hex?: HexId): boolean {
  const candidates = (hex ? personnelAt(env, hex, side) : Object.values(env.state.pieces)).filter(
    (p) => p.side === side && p.loc.kind === 'hex' && isJapaneseInfantry(env, p),
  );
  const eligible = candidates.filter((p) => !isBroken(p) && !isPinned(p));
  if (eligible.length === 0) return false;
  if (hex) {
    const st = ccStateOf(env);
    if (st?.hex === hex && st.ambusher && st.ambusher !== side) return false;
    if (env.state.phase === 'CCPh' && env.state.attacker !== side && st?.ambusher !== side) return false;
  }
  return true;
}

/** G1.421: Maximum T-H Heroes allowed in the scenario based on year and Japanese squad OB count. */
function maxThHeroesForSide(env: QueryEnv, side: SideId): number {
  let squads = 0;
  for (const p of Object.values(env.state.pieces)) {
    if (p.side === side && isJapaneseUnit(env, p) && mmc(env, p)?.kind === 'squad') squads++;
  }
  const year = nationalityYear(env) ?? 1944;
  let pct = 0.33;
  if (year < 1943) pct = enemyHasNationality(env, side, 'ru') ? 0.2 : 0.1;
  else if (year === 1943) pct = 0.2;
  else if (year === 1944) pct = 0.33;
  else pct = 0.5;
  return squads > 0 ? Math.max(1, Math.ceil(squads * pct)) : 0;
}

/**
 * G1.421 Tank-Hunter (T-H) Hero creation validation.
 * Returns null if legal, or a human-readable refusal reason if illegal.
 */
export function thHeroIllegal(
  env: QueryEnv,
  unitId: PieceId,
  targetVehicleId: PieceId,
  side: SideId,
): string | null {
  const unit = env.state.pieces[unitId];
  if (!unit) return 'Creating unit does not exist';
  if (unit.side !== side) return 'Unit does not belong to the acting side';
  if (unit.loc.kind !== 'hex') return 'Creating unit must be on-map';
  if (!isJapaneseUnit(env, unit)) return 'Only Japanese units may create Tank-Hunter Heroes (ASLRB G1.421)';

  const m = mmc(env, unit);
  if (!m || (m.kind !== 'squad' && m.kind !== 'hs')) {
    return 'Only a Japanese Infantry squad or Half-Squad may create a Tank-Hunter Hero (ASLRB G1.421)';
  }
  if (m.unarmed) return 'An Unarmed unit may not create a Tank-Hunter Hero (ASLRB G1.421)';
  if (!isGoodOrder(env, unit)) return 'Creating unit must be in Good Order (ASLRB G1.421)';
  if (isPinned(unit) || unit.tags[T.fire] || unit.tags['ti'] || unit.tags['bff']) {
    return 'Creating unit is marked with Fire, Pin, or TI and cannot attempt T-H Hero creation (ASLRB G1.421)';
  }

  const phase = env.state.phase;
  if (!TH_HERO_PHASES.has(phase)) {
    return `Tank-Hunter Hero creation is not allowed in ${phase} (ASLRB G1.421)`;
  }

  const target = env.state.pieces[targetVehicleId];
  if (!target) return 'Target vehicle does not exist';
  if (target.side === side) return 'Target must be an enemy AFV (ASLRB G1.421)';
  if (target.loc.kind !== 'hex') return 'Target AFV must be on-map';
  if (!isAfvPiece(env, target)) return 'Target must be an active enemy AFV (ASLRB G1.421)';

  const unitHex = hexOf(env.state, unit)!;
  const targetHex = hexOf(env.state, target)!;
  const dist = statics(env).map.distance(unitHex, targetHex);
  const maxDist = phase === 'CCPh' ? 0 : phase === 'APh' ? 1 : 8;
  if (dist > maxDist) {
    return `Target AFV is ${dist} hexes away (max ${maxDist} in ${phase}; ASLRB G1.421)`;
  }

  const uLoc = locOf(env.state, unit)!;
  const tLoc = locOf(env.state, target)!;
  if (dist > 0 && !hasLos(env, uLoc, tLoc)) {
    return 'Creating unit has no LOS to target AFV (ASLRB G1.421)';
  }

  const st = ptoNationalitiesState(env);
  if (st.thHeroAttemptsThisPhase.includes(unitId)) {
    return 'This MMC has already attempted T-H Hero creation in this phase (ASLRB G1.421)';
  }
  const createdCount = st.thHeroesCreated.filter((e) => e.side === side && e.created).length;
  const cap = maxThHeroesForSide(env, side);
  if (cap > 0 && createdCount >= cap) {
    return `Maximum Tank-Hunter Heroes (${cap}) already created (ASLRB G1.421)`;
  }

  return null;
}

// ---------------------------------------------------------------- G17: U.S.M.C. & Early US Army

/** G17.1: True when `p` is a U.S.M.C. unit (counter def, `usmc` nationality/tag, or SSR). */
export function isUsmc(env: QueryEnv, p: Piece): boolean {
  const nat = defOf(env, p).nationality;
  if (nat === 'usmc') return true;
  if (p.tags['usmc'] === true) return true;
  if (USMC_DEF_RE.test(p.defId)) return true;
  return ssrMatches(env, ['usmc', 'usmc-raider', 'usmcRaider'], p.side, p.defId);
}

/**
 * G17.1–G17.5 U.S.M.C. Capabilities:
 * - Elite MMC with ELR 5 and no Disruption (G17.1).
 * - 7-6-8 & 6-6-8 squads: Assault Fire and Spraying Fire; 7-6-8 may Deploy freely at setup or via
 *   leaderless NTC in RPh (G17.11).
 * - Raiders (5-5-8/2-3-8): Stealthy while Good Order, unpinned, non-CX, non-Lax (G17.111).
 * - 60mm Mortar OBA capability (G17.2 / G17.5).
 */
export function usmcCapabilities(env: QueryEnv, p: Piece): UsmcCapabilities {
  const usmc = isUsmc(env, p);
  const m = mmc(env, p);
  if (!usmc) {
    return {
      isUsmc: false,
      elite: false,
      elr: sideSetup(env, p.side).elr,
      noDisruption: false,
      assaultFire: m?.assaultFire ?? false,
      sprayingFire: m?.sprayingFire ?? false,
      mortar60mmOba: false,
      stealthyRaider: false,
      paramarine: false,
      freeSetupDeploy: false,
      leaderlessDeployNtc: false,
      brokenMoraleNotIncreased: false,
    };
  }

  const is768 = USMC_768_RE.test(p.defId);
  const is668 = USMC_668_RE.test(p.defId);
  const isRaider =
    Boolean(m?.raider) ||
    USMC_RAIDER_RE.test(p.defId) ||
    p.tags['raider'] === true ||
    ssrMatches(env, ['usmc-raider', 'usmcRaider'], p.side, p.defId);
  const isPara =
    USMC_PARA_RE.test(p.defId) ||
    p.tags['paramarine'] === true ||
    ssrMatches(env, ['paramarine'], p.side, p.defId);

  const assaultFire = Boolean(m?.assaultFire) || is768 || is668;
  const sprayingFire = Boolean(m?.sprayingFire) || is768 || is668;
  const stealthyRaider = isRaider && !isBroken(p) && !isPinned(p) && !isCx(p) && !isLax(env, p);

  return {
    isUsmc: true,
    elite: m ? m.quality === 'E' || true : true,
    elr: 5,
    noDisruption: true,
    assaultFire,
    sprayingFire,
    mortar60mmOba: true,
    stealthyRaider,
    paramarine: isPara,
    freeSetupDeploy: is768 && isGoodOrder(env, p),
    leaderlessDeployNtc: is768 && isGoodOrder(env, p),
    brokenMoraleNotIncreased: true,
  };
}

// ---------------------------------------------------------------- G18: The Chinese

/** G18: True when `p` is a Chinese unit (G.M.D. or Red Chinese). */
export function isChinese(env: QueryEnv, p: Piece): boolean {
  const nat = defOf(env, p).nationality;
  if (nat === 'cn' || nat === 'ch' || nat === 'gmd' || nat === 'rc') return true;
  if (p.defId.startsWith('cn.') || p.defId.startsWith('ch.') || p.defId.startsWith('rc.')) return true;
  if (p.tags['chinese'] === true || p.tags['redChinese'] === true) return true;
  return ssrMatches(env, ['chinese', 'gmd', 'red-chinese', 'redChinese'], p.side, p.defId);
}

/** G18.3: True when `p` is a Red Chinese unit (Partisan counters/rules, Commissars, Cower-immune). */
export function isRedChinese(env: QueryEnv, p: Piece): boolean {
  if (!isChinese(env, p)) return false;
  const nat = defOf(env, p).nationality;
  if (nat === 'rc' || p.defId.startsWith('rc.') || p.defId.includes('.red')) return true;
  if (p.tags['redChinese'] === true || p.tags['partisan'] === true) return true;
  return ssrMatches(env, ['red-chinese', 'redChinese'], p.side, p.defId);
}

/**
 * G18.2–G18.7 Chinese Capabilities (G.M.D. vs Red Chinese):
 * - G18.2 G.M.D.: non-elite take 1PAATC, always Lax at night, 5-3-7 WP capable.
 * - G18.3 Red Chinese: Partisan rules (A25.24), immune to Cowering, Commissars allowed (G18.31:
 *   failed rally does not Replace/eliminate).
 * - Shared: Human Wave (G18.5), Temporary Crew +2 AFV Start drm (G18.43), 4× Captured Equipment VP
 *   (G18.44), Red TH# ordnance (G18.41), No Quarter vs Japanese (G18.7), Dare-Death eligible (G18.6,
 *   except 5-3-7 squads).
 */
export function chineseCapabilities(env: QueryEnv, p: Piece): ChineseCapabilities {
  const chinese = isChinese(env, p);
  if (!chinese) {
    return {
      faction: 'none',
      isChinese: false,
      isRedChinese: false,
      commissarsAllowed: false,
      commissarNoReplacementOnFail: false,
      humanWaveAllowed: false,
      cowerImmune: false,
      partisanRules: false,
      temporaryCrewStartDrm: 0,
      noQuarterInEffect: false,
      capturedEquipmentVpMultiplier: 2,
      redThNumbers: false,
      dareDeathEligible: false,
      onePaatc: false,
      laxAtNight: false,
      wpCapable: false,
    };
  }

  const red = isRedChinese(env, p);
  const m = mmc(env, p);
  const is537 = CHINESE_537_RE.test(p.defId);
  const vsJapanese = enemyHasNationality(env, p.side, 'ja');

  return {
    faction: red ? 'red' : 'gmd',
    isChinese: true,
    isRedChinese: red,
    commissarsAllowed: red,
    commissarNoReplacementOnFail: red,
    humanWaveAllowed: true,
    cowerImmune: red,
    partisanRules: red,
    temporaryCrewStartDrm: m && (m.kind === 'hs' || m.kind === 'crew') ? 2 : 0,
    noQuarterInEffect: vsJapanese,
    capturedEquipmentVpMultiplier: 4,
    redThNumbers: true,
    dareDeathEligible: Boolean(m && m.kind === 'squad' && !is537),
    onePaatc: !red && Boolean(m && m.quality !== 'E'),
    laxAtNight: !red,
    wpCapable: is537,
  };
}

/** G18.6: Maximum Dare-Death squads allowed (≤ 10% FRU of Chinese squads in OB, min 1 if eligible). */
function maxDareDeathForSide(env: QueryEnv, side: SideId): number {
  let squads = 0;
  for (const p of Object.values(env.state.pieces)) {
    if (p.side === side && isChinese(env, p) && mmc(env, p)?.kind === 'squad') squads++;
  }
  return squads > 0 ? Math.max(1, Math.ceil(squads * 0.1)) : 0;
}

/**
 * G18.6 Dare-Death Squad declaration validation.
 * Returns null if legal, or a human-readable refusal reason if illegal.
 */
export function dareDeathIllegal(env: QueryEnv, unitId: PieceId, side: SideId): string | null {
  const unit = env.state.pieces[unitId];
  if (!unit) return 'Unit does not exist';
  if (unit.side !== side) return 'Unit does not belong to the acting side';
  if (unit.loc.kind !== 'hex') return 'Unit must be on-map';
  if (!isChinese(env, unit)) return 'Only Chinese squads may be declared Dare-Death (ASLRB G18.6)';

  const m = mmc(env, unit);
  if (!m || m.kind !== 'squad') {
    return 'Only a Chinese squad may be declared Dare-Death (ASLRB G18.6)';
  }
  if (m.unarmed) return 'An Unarmed unit cannot be declared Dare-Death (ASLRB G18.6)';
  if (CHINESE_537_RE.test(unit.defId)) {
    return 'A 5-3-7 Chinese squad may not be designated Dare-Death (ASLRB G18.6)';
  }
  if (!isGoodOrder(env, unit)) return 'Dare-Death squad must be in Good Order (ASLRB G18.6)';
  if (isPinned(unit) || unit.tags[T.fire] || unit.tags['ti'] || unit.tags['bff']) {
    return 'Unit marked with Fire, Pin, or TI cannot declare Dare-Death (ASLRB G18.6)';
  }
  if (unit.tags[DARE_DEATH_TAG] === true) {
    return 'Unit is already a Dare-Death squad (ASLRB G18.6)';
  }

  const st = ptoNationalitiesState(env);
  const declaredCount = st.dareDeathDeclarations.filter((d) => d.side === side).length;
  const cap = maxDareDeathForSide(env, side);
  if (cap > 0 && declaredCount >= cap) {
    return `Maximum Dare-Death squads (${cap}, 10% FRU) already declared (ASLRB G18.6)`;
  }

  return null;
}

// ---------------------------------------------------------------- Internal Helpers

function applyJapaneseStepReduction(ctx: Ctx, unit: PieceId, reason: string): boolean {
  const p = pieceOf(ctx, unit);
  const res = japaneseStepReduction(ctx, p);
  if (!res.applicable) return false;
  if (res.outcome === 'eliminate' || !res.nextDefId) {
    eliminate(ctx, unit, `${reason}: Japanese Step Reduction eliminated (ASLRB G1.11)`);
    ctx.emit(PTO_STEP_REDUCED_EVENT, { unit, from: p.defId, to: null, broken: false, reason });
    return true;
  }
  const hasCounter = Boolean(statics(ctx).counters[res.nextDefId]);
  if (hasCounter) {
    ctx.emit('piece.replaced', { id: unit, defId: res.nextDefId, from: p.defId, reason: 'step' });
  } else if (res.outcome === 'stripe') {
    setTags(ctx, unit, { striped: true });
  }
  ctx.emit(PTO_STEP_REDUCED_EVENT, {
    unit,
    from: p.defId,
    to: res.nextDefId,
    broken: !res.staysUnbroken,
    reason,
  });
  if (!res.staysUnbroken) {
    setTags(ctx, unit, { [T.broken]: true, [T.dm]: true, [T.pinned]: null, [T.cx]: null });
  }
  return true;
}

const isJapaneseStealthy = (env: QueryEnv, p: Piece): boolean => {
  if (!isJapaneseUnit(env, p)) return false;
  if (isBroken(p) || isPinned(p) || isCx(p) || isLax(env, p)) return false;
  const m = mmc(env, p);
  if (m && m.quality !== 'E' && m.quality !== '1') return false;
  return Boolean(m || smc(env, p));
};

const hasOwnJapaneseStepHandler = (env: QueryEnv): boolean =>
  env.state.ext['sk4.japanese'] !== undefined;

// ---------------------------------------------------------------- Module

export const aslPtoNationalitiesModule: RuleModule = {
  id: PTO_NATIONALITIES_EXT,
  ref: 'ASLRB G1, G17–G18',
  summary:
    'Chapter G PTO Nationalities: Japanese Step Reduction, Tank-Hunter Heroes, H-t-H CC & No Quarter (G1); U.S.M.C. Elite/Assault/Spraying/Raider/60mm MTR OBA (G17); Chinese G.M.D. vs Red, Temporary Crews & Dare-Death Squads (G18).',
  requires: ['sk1.status', 'sk1.morale', 'sk1.cc', 'common.turn'],
  install(r) {
    r.event<ThHeroEvent>({
      type: TH_HERO_CREATED_EVENT,
      apply(state, ev) {
        const prev = (state.ext[PTO_NATIONALITIES_EXT] as PtoNationalitiesState | undefined) ?? EMPTY_STATE;
        const attempts = prev.thHeroAttemptsThisPhase.includes(ev.unit)
          ? prev.thHeroAttemptsThisPhase
          : [...prev.thHeroAttemptsThisPhase, ev.unit];
        state.ext[PTO_NATIONALITIES_EXT] = {
          ...prev,
          thHeroesCreated: [...prev.thHeroesCreated, ev],
          thHeroAttemptsThisPhase: attempts,
        } satisfies PtoNationalitiesState;
      },
    });

    r.event<DareDeathEvent>({
      type: DARE_DEATH_DECLARED_EVENT,
      apply(state, ev) {
        const prev = (state.ext[PTO_NATIONALITIES_EXT] as PtoNationalitiesState | undefined) ?? EMPTY_STATE;
        const units = prev.dareDeathUnits.includes(ev.unit) ? prev.dareDeathUnits : [...prev.dareDeathUnits, ev.unit];
        state.ext[PTO_NATIONALITIES_EXT] = {
          ...prev,
          dareDeathUnits: units,
          dareDeathDeclarations: [...prev.dareDeathDeclarations, ev],
        } satisfies PtoNationalitiesState;
      },
    });

    r.event<{ unit: PieceId; from: string; to: string | null; broken: boolean; reason: string }>({
      type: PTO_STEP_REDUCED_EVENT,
      apply() {},
    });

    // Clear per-phase T-H Hero attempt tracking when phase advances.
    r.on({
      id: 'asl.ptoNationalities.phaseReset',
      event: 'turn.phase',
      handler(ctx) {
        const prev = ptoNationalitiesState(ctx);
        if (prev.thHeroAttemptsThisPhase.length > 0) {
          ctx.state.ext[PTO_NATIONALITIES_EXT] = {
            ...prev,
            thHeroAttemptsThisPhase: [],
          } satisfies PtoNationalitiesState;
        }
      },
    });

    // Query: state accessor
    r.contribute({
      id: 'asl.ptoNationalities.state',
      query: 'pto.nationalitiesState',
      ref: 'ASLRB G1, G17–G18',
      apply: (_v, _c, env) => ptoNationalitiesState(env),
    });

    // ---------------------------------------------------------------- G1.11–G1.12 Step Reduction
    r.procedure<FailMcFn>(MP.failMc, (next) => (ctx, unit, failedBy, reason) => {
      const p = pieceOf(ctx, unit);
      if (!hasOwnJapaneseStepHandler(ctx) && isJapaneseUnit(ctx, p)) {
        const m = mmc(ctx, p);
        if (m && m.kind === 'squad' && !isBerserk(p) && !m.unarmed) {
          if (elrReplacement(ctx, unit, failedBy)) applyElr(ctx, unit, failedBy);
          if (applyJapaneseStepReduction(ctx, unit, reason)) return;
        }
      }
      next!(ctx, unit, failedBy, reason);
    });

    r.procedure<UnitFn>(MP.breakUnit, (next) => (ctx, unit, reason) => {
      const p = pieceOf(ctx, unit);
      if (!hasOwnJapaneseStepHandler(ctx) && reason !== 'casualtyMc' && isJapaneseUnit(ctx, p)) {
        const m = mmc(ctx, p);
        if (m && m.kind === 'squad' && !isBerserk(p) && !m.unarmed) {
          if (applyJapaneseStepReduction(ctx, unit, reason ?? 'break')) return;
        }
      }
      next!(ctx, unit, reason);
    });

    // ---------------------------------------------------------------- G1.64 / G18.62 CC & Stealth
    r.contribute({
      id: 'asl.ptoNationalities.hthCcDrm',
      query: 'cc.drm',
      ref: 'ASLRB G1.64, G18.62',
      label: '-1 Japanese H-t-H / Dare-Death CC',
      when: ({ hex, attackers, targets, side }, env) => {
        const hasPersonnelTarget = targets.some((t) => {
          const tp = pieceOf(env, t);
          return Boolean(mmc(env, tp) || smc(env, tp));
        });
        if (!hasPersonnelTarget) return false;
        const jaAttacker =
          japaneseHthCcAllowed(env, side, hex) &&
          attackers.some((id) => {
            const p = pieceOf(env, id);
            return isJapaneseInfantry(env, p) && !isPinned(p);
          });
        const dareDeathAttacker = attackers.some((id) => {
          const p = pieceOf(env, id);
          return p.tags[DARE_DEATH_TAG] === true && !isBroken(p) && !isPinned(p);
        });
        return jaAttacker || dareDeathAttacker;
      },
      apply: (v) => v - 1,
    });

    r.contribute({
      id: 'asl.ptoNationalities.ambushStealth',
      query: 'cc.ambushDrm',
      ref: 'ASLRB G1.61, G17.111, G18.6',
      label: '-1 PTO Stealthy (Japanese / USMC Raider / Dare-Death)',
      when: ({ units }, env) =>
        units.length > 0 &&
        units.every((id) => {
          const p = pieceOf(env, id);
          return (
            isJapaneseStealthy(env, p) ||
            usmcCapabilities(env, p).stealthyRaider ||
            (p.tags[DARE_DEATH_TAG] === true && !isBroken(p) && !isPinned(p) && !isLax(env, p))
          );
        }),
      apply: (v) => v - 1,
    });

    // G1.61: Japanese and T-H Heroes are exempt from PAATC.
    r.contribute({
      id: 'asl.ptoNationalities.paatcExempt',
      query: 'paatc.exempt',
      ref: 'ASLRB G1.61, G1.42',
      apply: (v, { unit }, env) => {
        const p = pieceOf(env, unit);
        return v || isJapaneseUnit(env, p) || p.tags[TH_HERO_TAG] === true;
      },
    });

    // ---------------------------------------------------------------- G17 U.S.M.C. Hooks
    r.contribute({
      id: 'asl.ptoNationalities.usmcElr',
      query: 'unit.elr',
      ref: 'ASLRB G17.1',
      layer: Layer.Clamp,
      when: ({ unit }, env) => isUsmc(env, pieceOf(env, unit)),
      apply: () => 5,
    });

    r.contribute({
      id: 'asl.ptoNationalities.usmcAssaultFire',
      query: 'unit.assaultFire',
      ref: 'ASLRB G17.11',
      apply: (v, { unit }, env) => v || usmcCapabilities(env, pieceOf(env, unit)).assaultFire,
    });

    // ---------------------------------------------------------------- G18 Red Chinese Cowering & Surrender
    r.contribute({
      id: 'asl.ptoNationalities.redChineseNoCower',
      query: 'fire.cowerShift',
      ref: 'ASLRB G18.3',
      layer: Layer.Clamp,
      when: ({ attack }, env) =>
        attack.parts.length > 0 &&
        attack.parts.every((pt) => {
          const p = env.state.pieces[pt.firer];
          return Boolean(p && (isRedChinese(env, p) || cowerExempt(env, p.id)));
        }),
      apply: () => 0,
    });

    r.contribute({
      id: 'asl.ptoNationalities.surrenderExempt',
      query: 'hob.surrenderExempt',
      ref: 'ASLRB G1.62, G17.1, G18.3',
      apply: (v, { unit }, env) => {
        if (v) return v;
        const p = pieceOf(env, unit);
        if (isJapaneseUnit(env, p)) return 'Japanese never surrender (ASLRB G1.62)';
        if (isRedChinese(env, p)) return 'Red Chinese (Partisan) never surrender (ASLRB G18.3, A25.24)';
        return null;
      },
    });

    // Ensure USMC, Japanese, and Red Chinese are never left Disrupted (G1.62, G17.1, G18.3).
    r.on<{ id: PieceId; tags: Record<string, unknown> }>({
      id: 'asl.ptoNationalities.noDisruption',
      event: 'piece.tagged',
      handler(ctx, ev) {
        if (ev.payload.tags[DISRUPTED] !== true) return;
        const p = ctx.state.pieces[ev.payload.id];
        if (!p) return;
        if (isJapaneseUnit(ctx, p) || isUsmc(ctx, p) || isRedChinese(ctx, p)) {
          setTags(ctx, p.id, { [DISRUPTED]: null });
        }
      },
    });

    // ---------------------------------------------------------------- G1.421 Action: Tank-Hunter Hero
    r.action<ThHeroCreateAction>({
      type: 'pto.thHero',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        const side = d.owner;
        if (!side || !TH_HERO_PHASES.has(env.state.phase)) return [];
        const pieces = Object.values(env.state.pieces).sort(byId);
        const creators = pieces.filter((p) => p.side === side && p.loc.kind === 'hex' && isJapaneseUnit(env, p));
        const afvs = pieces.filter((p) => p.side !== side && p.loc.kind === 'hex' && isAfvPiece(env, p));
        const out: { type: 'pto.thHero'; unit: PieceId; targetVehicle: PieceId }[] = [];
        for (const u of creators) {
          for (const v of afvs) {
            if (!thHeroIllegal(env, u.id, v.id, side)) {
              out.push({ type: 'pto.thHero', unit: u.id, targetVehicle: v.id });
            }
          }
        }
        return out;
      },
      validate: (env, a) => thHeroIllegal(env, a.unit, a.targetVehicle, a.side),
      resolve(ctx: Ctx, a) {
        const unit = pieceOf(ctx, a.unit);
        const m = mmc(ctx, unit)!;
        const hex = hexOf(ctx.state, unit)!;
        const hasDc = hasDcPossessed(ctx, a.unit);

        // G1.421: "?"-loss activity
        if (unit.tags['concealed'] === true) setTags(ctx, a.unit, { concealed: null });

        const dr = ctx.roll(`T-H Hero creation dr for ${a.unit} vs ${a.targetVehicle}`, 1).total;
        let drm = 0;
        if (m.kind === 'hs') drm += 1;
        if (m.quality === 'C') drm += 2;
        if (hasDc) drm -= 2;
        const finalDr = dr + drm;

        const pinnedCreator = dr === 6 && unit.tags['banzai'] !== true;
        if (pinnedCreator) setTags(ctx, a.unit, { [T.pinned]: true });

        const created = finalDr <= 3;
        let heroId: PieceId | null = null;
        if (created) {
          heroId = freshId(ctx, `${a.unit}.TH`);
          const counters = statics(ctx).counters;
          const heroDefId = counters['ja.thHero']
            ? 'ja.thHero'
            : counters['ja.hero']
              ? 'ja.hero'
              : unit.defId;
          ctx.emit('piece.created', {
            piece: {
              id: heroId,
              defId: heroDefId,
              side: unit.side,
              loc: { ...unit.loc },
              tags: {
                [TH_HERO_TAG]: true,
                atmm: !hasDc,
                hasDc,
                mf: 8,
                pinExempt: true,
                targetVehicle: a.targetVehicle,
              },
            },
          });
        }

        ctx.emit(TH_HERO_CREATED_EVENT, {
          heroId,
          unit: a.unit,
          targetVehicle: a.targetVehicle,
          side: a.side,
          hex,
          dr,
          drm,
          finalDr,
          created,
          pinnedCreator,
          hasDc,
          hasAtmm: !hasDc,
          mfAllowance: 8,
          pinExempt: true,
        } satisfies ThHeroEvent);
      },
    });

    // ---------------------------------------------------------------- G18.6 Action: Dare-Death Squad
    r.action<DareDeathDeclareAction>({
      type: 'pto.dareDeath',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        const side = d.owner;
        if (!side) return [];
        const out: { type: 'pto.dareDeath'; unit: PieceId }[] = [];
        for (const p of Object.values(env.state.pieces).sort(byId)) {
          if (p.side !== side || p.loc.kind !== 'hex') continue;
          if (!dareDeathIllegal(env, p.id, side)) {
            out.push({ type: 'pto.dareDeath', unit: p.id });
          }
        }
        return out;
      },
      validate: (env, a) => dareDeathIllegal(env, a.unit, a.side),
      resolve(ctx: Ctx, a) {
        const unit = pieceOf(ctx, a.unit);
        const hex = hexOf(ctx.state, unit)!;
        setTags(ctx, a.unit, {
          [DARE_DEATH_TAG]: true,
          [FANATIC]: true,
          [STEALTHY]: true,
        });
        ctx.emit(DARE_DEATH_DECLARED_EVENT, {
          unit: a.unit,
          side: a.side,
          hex,
          fanatic: true,
          stealthy: true,
          humanWaveEligible: true,
          atAttackEligible: true,
        } satisfies DareDeathEvent);
      },
    });
  },
};
