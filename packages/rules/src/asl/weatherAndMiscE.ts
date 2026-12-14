import type { Action, Ctx, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { hexOfLoc } from '../common/location';
import { byId, defOf, hexOf, otherSide, statics } from '../common/pieces';
import { PHASE_DECISION } from '../common/turn';
import { isGoodOrder, isPinned, mmc, pieceOf, setTags, smc } from '../sk1/status';
import { terrainOf } from '../sk1/terrain';
import { isConcealed } from '../sk4/status';
import { UNARMED_SQUAD, isPrisoner } from './prisoners';

/*
 * Full ASL Chapter E: Interrogation (E2), Weather (E3), Ski Troops (E4), and Swimming (E6).
 *
 * - E2 Interrogation: A Good Order Guard with a Prisoner in its Location may attempt Interrogation
 *   (once per Prisoner per E2.1, once per Guard per turn). Final DR (with E2.2 cumulative DRMs):
 *   >= 6 No Effect, 5 Concealed Unit(s) Revealed (E2.21), 4 HIP Unit(s) Revealed (E2.22),
 *   3 Hidden Fortification(s) Revealed (E2.23), <= 2 Defenses Compromised (E2.24), subject to
 *   the 8-hex / LOS restriction (E2.3).
 * - E3 Weather:
 *   - E3.1 / E3.32 / E3.51 / E3.71 Low Visibility (LV) Hindrance DRM:
 *     - Mist / Rain / Falling Snow: +1 per 6 hexes (or fraction) beyond 6 hexes (0 at <= 6, +1 at 7–12, +2 at 13–18).
 *     - Heavy Rain (E3.51) / Heavy Falling Snow (E3.71): +1 at <= 6 hexes, and +1 more per 6 hexes beyond 6.
 *   - E3.5 Overcast: Storm clouds present (always accompanies Rain and Falling Snow); prohibits Air Support (E3.55, E7.2).
 *   - E3.6 Mud: +1/2 MF infantry / +1 MP vehicle off paved roads (E3.64), increased vehicular Bog (E3.61), +1 HE Open Ground TEM (E3.62).
 *   - E3.72 Ground Snow: +1/2 MF infantry off-road/uphill, +1 MP non-tracked vehicles (E3.723–E3.724).
 *   - E3.73 Deep Snow: +1 MF infantry off plowed roads, +2 MP vehicle / bog penalty (E3.733–E3.7331).
 * - E4 Ski Troops: Snow scenarios only (Ground or Deep Snow, E4.2). Toggle between ski and foot mode in
 *   MPh/RtPh/APh (0 MF off, 2 MF on [1 MF Finns], NA if Pinned/TI/Berserk or in restricted terrain).
 *   Skiers ignore snow MF penalties (1 MF Open Ground), gain +2 MF downhill per Crest Line (E4.31),
 *   suffer +2/-2 CC DRMs (E4.5), and cannot fire Guns/ordnance SW/MMG/HMG while on skis (E4.6).
 * - E6 Swimming: Non-frigid water only (E6.1, E3.713), jump MC DRM equals elevation drop (E6.1),
 *   drowning DR thresholds at APh end by current strength (E6.21: Slow >= 12, Moderate >= 11, Heavy >= 10).
 */

export const WEATHER_MISC_E_EXT = 'asl.weatherMiscE';
export const SKI_TAG = 'skis';

export type PrecipitationKind = 'none' | 'mist' | 'rain' | 'heavyRain' | 'fallingSnow';
export type GroundCondition = 'normal' | 'mud' | 'groundSnow' | 'deepSnow';

export type InterrogationOutcome =
  | 'none'
  | 'concealedRevealed'
  | 'hipRevealed'
  | 'fortificationRevealed'
  | 'defensesCompromised';

export interface InterrogationEvent {
  guard: PieceId;
  prisoner: PieceId;
  side: SideId;
  hex: HexId;
  dr: [number, number];
  drm: number;
  finalDr: number;
  outcome: InterrogationOutcome;
  revealed: PieceId[];
}

export interface SkiToggleEvent {
  unit: PieceId;
  side: SideId;
  hex: HexId;
  on: boolean;
  mfCost: number;
}

export interface WeatherEState {
  precipitation: PrecipitationKind;
  ground: GroundCondition;
  overcast: boolean;
  /** Gusty SSR (E3.4): Gusts occur on Wind Change DR >= 10 instead of 12. */
  gusty?: boolean;
  /** Heavy Falling Snow (E3.71: intensified snowfall adds +1 LV at all ranges). */
  heavySnow?: boolean;
  /** Prisoners that have already been interrogated (ASLRB E2.1: never remade for the same Prisoner). */
  interrogatedPrisoners: PieceId[];
  /** Guards that have already attempted interrogation during the current Player Turn. */
  interrogatedGuardsThisTurn: PieceId[];
  /** Recorded interrogation results. */
  interrogations: InterrogationEvent[];
  /** Recorded ski mode toggles. */
  skiToggles: SkiToggleEvent[];
}

export type InterrogateAction = Action & {
  type: 'interrogate.attempt';
  guard: PieceId;
  prisoner: PieceId;
};

export type SkiToggleAction = Action & {
  type: 'ski.toggle';
  unit: PieceId;
  on: boolean;
};

declare module '@asl/engine' {
  interface QueryCatalog {
    /** Full ASL Chapter E weather, interrogation, and ski state (ASLRB E2–E4, E6). */
    'weather.eState': {
      ctx: Record<string, unknown>;
      value: WeatherEState;
    };
  }
}

const VALID_PRECIP = new Set<string>(['none', 'mist', 'rain', 'heavyRain', 'fallingSnow']);
const VALID_GROUND = new Set<string>(['normal', 'mud', 'groundSnow', 'deepSnow']);
const SKI_TOGGLE_PHASES = new Set<string>(['MPh', 'RtPh', 'APh']);

const EMPTY_STATE: WeatherEState = {
  precipitation: 'none',
  ground: 'normal',
  overcast: false,
  interrogatedPrisoners: [],
  interrogatedGuardsThisTurn: [],
  interrogations: [],
  skiToggles: [],
};

function deriveInitialWeather(env: QueryEnv): Pick<WeatherEState, 'precipitation' | 'ground' | 'overcast' | 'gusty' | 'heavySnow'> {
  const sc = statics(env).scenario;
  let precipitation: PrecipitationKind = 'none';
  let ground: GroundCondition = 'normal';
  let overcast = false;
  let gusty: boolean | undefined;
  let heavySnow: boolean | undefined;

  // Scenario weather card fields
  const sky = sc.weather?.sky;
  if (sky === 'mist') precipitation = 'mist';
  else if (sky === 'rain') {
    precipitation = 'rain';
    overcast = true;
  } else if (sky === 'fallingSnow') {
    precipitation = 'fallingSnow';
    overcast = true;
  } else if (sky === 'overcast') {
    overcast = true;
  }

  const scGround = sc.weather?.ground;
  if (scGround === 'mud') ground = 'mud';
  else if (scGround === 'snow') ground = 'groundSnow';

  // SSR overrides
  for (const s of sc.ssr) {
    const params = s.params as Record<string, unknown> | undefined;
    if (!params) continue;
    if (typeof params.precipitation === 'string' && VALID_PRECIP.has(params.precipitation)) {
      precipitation = params.precipitation as PrecipitationKind;
    }
    const g = params.groundCondition ?? params.ground;
    if (typeof g === 'string' && VALID_GROUND.has(g)) {
      ground = g as GroundCondition;
    } else if (params.deepSnow === true) {
      ground = 'deepSnow';
    } else if (params.groundSnow === true) {
      ground = 'groundSnow';
    } else if (params.mud === true) {
      ground = 'mud';
    }
    if (typeof params.overcast === 'boolean') overcast = params.overcast;
    if (typeof params.gusty === 'boolean') gusty = params.gusty;
    if (typeof params.heavySnow === 'boolean') heavySnow = params.heavySnow;
  }

  if (precipitation === 'rain' || precipitation === 'heavyRain' || precipitation === 'fallingSnow') {
    overcast = true;
  }

  return {
    precipitation,
    ground,
    overcast,
    ...(gusty !== undefined ? { gusty } : {}),
    ...(heavySnow !== undefined ? { heavySnow } : {}),
  };
}

/** Current Chapter E weather, interrogation, and ski state (`state.ext[WEATHER_MISC_E_EXT]`). */
export function weatherEState(env: QueryEnv): WeatherEState {
  const base = deriveInitialWeather(env);
  const raw = env.state.ext[WEATHER_MISC_E_EXT] as Partial<WeatherEState> | undefined;
  if (!raw) {
    return { ...EMPTY_STATE, ...base };
  }
  const precipitation = raw.precipitation ?? base.precipitation;
  const ground = raw.ground ?? base.ground;
  const overcast =
    raw.overcast ??
    (base.overcast || precipitation === 'rain' || precipitation === 'heavyRain' || precipitation === 'fallingSnow');
  const gusty = raw.gusty ?? base.gusty;
  const heavySnow = raw.heavySnow ?? base.heavySnow;

  return {
    precipitation,
    ground,
    overcast,
    ...(gusty !== undefined ? { gusty } : {}),
    ...(heavySnow !== undefined ? { heavySnow } : {}),
    interrogatedPrisoners: raw.interrogatedPrisoners ?? EMPTY_STATE.interrogatedPrisoners,
    interrogatedGuardsThisTurn: raw.interrogatedGuardsThisTurn ?? EMPTY_STATE.interrogatedGuardsThisTurn,
    interrogations: raw.interrogations ?? EMPTY_STATE.interrogations,
    skiToggles: raw.skiToggles ?? EMPTY_STATE.skiToggles,
  };
}

/**
 * Low Visibility (LV) Hindrance DRM due to precipitation at `range` hexes (ASLRB E3.1, E3.32, E3.51, E3.52, E3.71).
 * - None: 0
 * - Mist / Rain / Falling Snow: 0 at <= 6 hexes; +1 per 6 hexes (or fraction) beyond 6 (7–12 -> +1, 13–18 -> +2).
 * - Heavy Rain (or Heavy Falling Snow): +1 at <= 6 hexes, plus +1 per 6 hexes beyond 6 (0–6 -> +1, 7–12 -> +2, 13–18 -> +3).
 */
export function weatherLvDrm(env: QueryEnv, range: number): number {
  if (range < 0) return 0;
  const st = weatherEState(env);
  if (st.precipitation === 'none') return 0;

  const mistSteps = range > 6 ? Math.ceil((range - 6) / 6) : 0;
  if (st.precipitation === 'heavyRain' || (st.precipitation === 'fallingSnow' && st.heavySnow)) {
    return 1 + mistSteps;
  }
  return mistSteps;
}

/** Active ground condition (ASLRB E3.6, E3.72, E3.73). */
export function groundConditionOf(env: QueryEnv): GroundCondition {
  return weatherEState(env).ground;
}

/**
 * Extra MF (infantry) or MP (vehicle) cost imposed by ground weather conditions (ASLRB E3.64, E3.723–E3.724, E3.733–E3.7331).
 * - Normal: 0
 * - Mud: 0 on paved road; +0.5 MF infantry / +1 MP vehicle off-road
 * - Ground Snow: 0 on plowed road; +0.5 MF infantry / +1 MP vehicle off-road
 * - Deep Snow: 0 on plowed road; +1 MF infantry / +2 MP vehicle off-road
 */
export function weatherMfExtra(env: QueryEnv, isVehicle: boolean, onRoad: boolean): number {
  const ground = groundConditionOf(env);
  if (ground === 'normal' || onRoad) return 0;
  if (ground === 'mud') return isVehicle ? 1 : 0.5;
  if (ground === 'groundSnow') return isVehicle ? 1 : 0.5;
  return isVehicle ? 2 : 1;
}

/** Whether Overcast conditions are in effect, preventing Air Support (ASLRB E3.5, E3.55, E7.2). */
export function isOvercast(env: QueryEnv): boolean {
  const st = weatherEState(env);
  return st.overcast || st.precipitation === 'rain' || st.precipitation === 'heavyRain' || st.precipitation === 'fallingSnow';
}

// ---------------------------------------------------------------- E2 Interrogation

function isPersonnelPiece(env: QueryEnv, p: Piece): boolean {
  return Boolean(mmc(env, p) || smc(env, p));
}

function isPiecePrisoner(p: Piece): boolean {
  return isPrisoner(p) || p.loc.kind === 'guarded';
}

function sameLocationAsGuard(guard: Piece, prisoner: Piece): boolean {
  if (guard.loc.kind !== 'hex') return false;
  if (prisoner.loc.kind === 'guarded') return prisoner.loc.by === guard.id;
  if (prisoner.loc.kind === 'hex') return hexOfLoc(prisoner.loc.hex) === hexOfLoc(guard.loc.hex);
  return false;
}

/** Why `guardId` cannot interrogate `prisonerId` for `side`, or `null` if legal (ASLRB E2.1–E2.2). */
export function interrogateIllegal(env: QueryEnv, guardId: PieceId, prisonerId: PieceId, side: SideId): string | null {
  const guard = env.state.pieces[guardId];
  if (!guard) return 'Guard unit not found (ASLRB E2)';
  if (guard.side !== side) return 'Guard does not belong to the active side (ASLRB E2)';
  if (guard.loc.kind !== 'hex') return 'Guard must be on the map (ASLRB E2)';
  if (!isPersonnelPiece(env, guard)) return 'Only Personnel units may interrogate prisoners (ASLRB E2)';
  if (!isGoodOrder(env, guard)) return 'Guard must be in Good Order to interrogate (ASLRB E2)';

  const prisoner = env.state.pieces[prisonerId];
  if (!prisoner) return 'Prisoner unit not found (ASLRB E2)';
  if (prisoner.side === side) return 'Cannot interrogate a friendly unit (ASLRB E2)';
  if (!isPiecePrisoner(prisoner)) return 'Target unit is not a Prisoner (ASLRB E2.1)';
  if (!sameLocationAsGuard(guard, prisoner)) {
    return 'Guard and Prisoner must be in the same hex (ASLRB E2.1)';
  }

  const st = weatherEState(env);
  if (st.interrogatedPrisoners.includes(prisonerId)) {
    return 'Prisoner has already been interrogated (ASLRB E2.1)';
  }
  if (st.interrogatedGuardsThisTurn.includes(guardId)) {
    return 'Guard has already attempted interrogation this turn (ASLRB E2)';
  }

  return null;
}

function isInexperiencedUnit(env: QueryEnv, p: Piece): boolean {
  if (p.tags['inexperienced'] === true) return true;
  const def = defOf(env, p);
  const quality = 'quality' in def ? (def as { quality?: string }).quality : undefined;
  return quality === 'G' || quality === 'C';
}

function isEliteUnit(env: QueryEnv, p: Piece): boolean {
  if (p.tags['elite'] === true) return true;
  const def = defOf(env, p);
  const quality = 'quality' in def ? (def as { quality?: string }).quality : undefined;
  return quality === 'E';
}

/** Cumulative Interrogation Table DRMs (ASLRB E2.2). */
export function interrogationDrm(env: QueryEnv, guard: Piece, prisoner: Piece): number {
  let drm = 0;
  const def = defOf(env, prisoner);
  if (prisoner.defId === UNARMED_SQUAD || def.kind === 'squad') drm -= 1;
  if (isInexperiencedUnit(env, prisoner)) drm -= 1;
  if (prisoner.tags['hero'] === true) drm += 1;
  if (isEliteUnit(env, prisoner)) drm += 1;
  if (isInexperiencedUnit(env, guard)) drm += 1;
  if (smc(env, prisoner)) drm += 1;
  return drm;
}

/** Map a Final Interrogation DR to its E2.2 table outcome. */
export function interrogationOutcomeFor(finalDr: number): InterrogationOutcome {
  if (finalDr <= 2) return 'defensesCompromised';
  if (finalDr === 3) return 'fortificationRevealed';
  if (finalDr === 4) return 'hipRevealed';
  if (finalDr === 5) return 'concealedRevealed';
  return 'none';
}

function closestMatchingEnemyHex(
  env: QueryEnv,
  originHex: HexId,
  enemySide: SideId,
  predicate: (p: Piece) => boolean,
): Piece[] {
  const map = statics(env).map;
  let bestDist = Infinity;
  let bestHex: HexId | null = null;
  const byHex = new Map<HexId, Piece[]>();

  for (const p of Object.values(env.state.pieces).sort(byId)) {
    if (p.side !== enemySide || p.loc.kind !== 'hex') continue;
    if (!predicate(p)) continue;
    const h = hexOfLoc(p.loc.hex);
    const dist = map.distance(originHex, h);
    // E2.3: No unit/Fortification is revealed if out of LOS and > 8 hexes away.
    if (dist > 8) continue;
    const list = byHex.get(h) ?? [];
    list.push(p);
    byHex.set(h, list);
    if (dist < bestDist || (dist === bestDist && bestHex !== null && h < bestHex)) {
      bestDist = dist;
      bestHex = h;
    }
  }

  return bestHex ? (byHex.get(bestHex) ?? []) : [];
}

// ---------------------------------------------------------------- E4 Ski Troops

/** Whether `p` is currently in ski mode (ASLRB E4.2). */
export const onSkis = (p: Piece): boolean => p.tags[SKI_TAG] === true;

function isRestrictedSkiTerrain(env: QueryEnv, hex: HexId): boolean {
  const mapHex = statics(env).map.hex(hex);
  if (mapHex?.buildingId) return true;
  const t = terrainOf(env, hex).id;
  if (t.startsWith('building') || t.startsWith('rubble') || t === 'debris') return true;
  const features = mapHex?.features ?? [];
  return features.some((f) => f === 'pillbox' || f.startsWith('pillbox:') || f === 'wire');
}

/** MF cost to toggle ski mode (ASLRB E4.2: 0 MF off, 2 MF on, 1 MF for Finnish Infantry). */
export function skiToggleMfCost(env: QueryEnv, unit: Piece, on: boolean): number {
  if (!on) return 0;
  const def = defOf(env, unit) as { nationality?: string };
  if (def.nationality === 'fi' || def.nationality === 'finnish' || unit.tags['finnish'] === true) return 1;
  return 2;
}

/** Why `unitId` cannot toggle ski mode to `on` for `side`, or `null` if legal (ASLRB E4.2, E4.3, E4.7). */
export function skiToggleIllegal(env: QueryEnv, unitId: PieceId, on: boolean, side: SideId): string | null {
  const ground = groundConditionOf(env);
  if (ground !== 'groundSnow' && ground !== 'deepSnow') {
    return 'Ski troops require Ground Snow or Deep Snow (ASLRB E4.2)';
  }
  if (!SKI_TOGGLE_PHASES.has(env.state.phase)) {
    return 'Ski mode may only be toggled during MPh, RtPh, or APh (ASLRB E4.2)';
  }

  const unit = env.state.pieces[unitId];
  if (!unit) return 'Unit not found (ASLRB E4.2)';
  if (unit.side !== side) return 'Unit does not belong to the active side (ASLRB E4.2)';
  if (unit.loc.kind !== 'hex') return 'Unit must be on the map to toggle skis (ASLRB E4.2)';
  if (!isPersonnelPiece(env, unit)) return 'Only Personnel units may use skis (ASLRB E4.2)';
  if (unit.tags['skiCapable'] === false) return 'Unit is not ski-capable (ASLRB E4.2)';
  if (isPinned(unit) || unit.tags['ti'] === true) return 'Pinned or TI units may not toggle ski mode (ASLRB E4.2)';
  if (unit.tags['berserk'] === true) return 'Berserk units may not toggle ski mode (ASLRB E4.7)';

  if (on && onSkis(unit)) return 'Unit is already on skis (ASLRB E4.2)';
  if (!on && !onSkis(unit)) return 'Unit is not on skis (ASLRB E4.2)';

  if (on) {
    const hex = hexOfLoc(unit.loc.hex);
    if (isRestrictedSkiTerrain(env, hex)) {
      return 'Cannot enter ski mode in restricted terrain (ASLRB E4.3)';
    }
  }

  return null;
}

/**
 * MF bonus for a unit on skis in snow (ASLRB E4.3, E4.31).
 * - Returns `2` when crossing a Crest Line downhill (`downhill === true`) while on skis in snow (E4.31).
 * - Returns `0` otherwise (skiers also pay 0 extra snow MF for Open Ground per E4.3).
 */
export function skiMfBonus(env: QueryEnv, unitId: PieceId, downhill = false): number {
  const ground = groundConditionOf(env);
  if (ground !== 'groundSnow' && ground !== 'deepSnow') return 0;
  const unit = env.state.pieces[unitId];
  if (!unit || !onSkis(unit)) return 0;
  return downhill ? 2 : 0;
}

// ---------------------------------------------------------------- E6 Swimming helpers

/** Drowning DR elimination threshold at end of friendly APh by river current strength (ASLRB E6.21). */
export function drowningThreshold(current: 'none' | 'slow' | 'moderate' | 'heavy'): number {
  if (current === 'slow') return 12;
  if (current === 'moderate') return 11;
  if (current === 'heavy') return 10;
  return Infinity;
}

/** Jump MC DRM when entering water across a cliff hexside or from an elevated bridge/building (ASLRB E6.1). */
export function swimJumpMcDrm(elevationDrop: number): number {
  return Math.max(0, elevationDrop);
}

/** Whether Water Obstacles are frigid due to snow conditions, prohibiting swimming (ASLRB E3.713, E6.1). */
export function isFrigidWater(env: QueryEnv): boolean {
  const st = weatherEState(env);
  return st.precipitation === 'fallingSnow' || st.ground === 'groundSnow' || st.ground === 'deepSnow';
}

// ---------------------------------------------------------------- RuleModule

export const aslWeatherMiscEModule: RuleModule = {
  id: 'asl.weatherMiscE',
  ref: 'ASLRB E2–E4, E6',
  summary:
    'Full ASL Chapter E extensions: Interrogation (E2), Weather LV/Mud/Snow/Overcast/Gusty (E3), Ski Troops (E4), and Swimming helpers (E6).',
  requires: ['common.pieces', 'sk1.terrain', 'sk1.fire', 'asl.wind', 'asl.prisoners'],
  install(r) {
    // ---------------------------------------------------------------- Events
    r.event<{ state: WeatherEState }>({
      type: 'asl.weatherMiscE.init',
      apply(d, p) {
        d.ext[WEATHER_MISC_E_EXT] = p.state;
      },
    });

    r.event<Record<string, never>>({
      type: 'asl.weatherMiscE.turnReset',
      apply(d) {
        const cur = (d.ext[WEATHER_MISC_E_EXT] as Partial<WeatherEState> | undefined) ?? EMPTY_STATE;
        d.ext[WEATHER_MISC_E_EXT] = {
          ...EMPTY_STATE,
          ...cur,
          interrogatedGuardsThisTurn: [],
        } satisfies WeatherEState;
      },
    });

    r.event<InterrogationEvent>({
      type: 'asl.interrogate.result',
      apply(d, payload) {
        const cur = (d.ext[WEATHER_MISC_E_EXT] as Partial<WeatherEState> | undefined) ?? EMPTY_STATE;
        const prevPrisoners = cur.interrogatedPrisoners ?? [];
        const prevGuards = cur.interrogatedGuardsThisTurn ?? [];
        const prevLog = cur.interrogations ?? [];
        d.ext[WEATHER_MISC_E_EXT] = {
          ...EMPTY_STATE,
          ...cur,
          interrogatedPrisoners: prevPrisoners.includes(payload.prisoner)
            ? prevPrisoners
            : [...prevPrisoners, payload.prisoner],
          interrogatedGuardsThisTurn: prevGuards.includes(payload.guard)
            ? prevGuards
            : [...prevGuards, payload.guard],
          interrogations: [...prevLog, payload],
        } satisfies WeatherEState;
      },
    });

    r.event<SkiToggleEvent>({
      type: 'asl.ski.toggled',
      apply(d, payload) {
        const cur = (d.ext[WEATHER_MISC_E_EXT] as Partial<WeatherEState> | undefined) ?? EMPTY_STATE;
        const prevToggles = cur.skiToggles ?? [];
        d.ext[WEATHER_MISC_E_EXT] = {
          ...EMPTY_STATE,
          ...cur,
          skiToggles: [...prevToggles, payload],
        } satisfies WeatherEState;
      },
    });

    // ---------------------------------------------------------------- Setup & Turn lifecycle
    r.setup({
      id: 'asl.weatherMiscE.start',
      priority: -3,
      run(ctx) {
        if (ctx.state.ext[WEATHER_MISC_E_EXT] === undefined) {
          ctx.emit('asl.weatherMiscE.init', { state: weatherEState(ctx) });
        }
      },
    });

    r.on<{ phase: string }>({
      id: 'asl.weatherMiscE.rphReset',
      event: 'turn.phaseStarted',
      handler(ctx, ev) {
        if (ev.payload.phase !== 'RPh') return;
        if (weatherEState(ctx).interrogatedGuardsThisTurn.length > 0) {
          ctx.emit('asl.weatherMiscE.turnReset', {});
        }
      },
    });

    // ---------------------------------------------------------------- Queries
    r.contribute({
      id: 'asl.weatherMiscE.stateQuery',
      query: 'weather.eState',
      ref: 'ASLRB E2–E4, E6',
      apply: (_v, _c, env) => weatherEState(env),
    });

    // ---------------------------------------------------------------- E3.1/E3.32/E3.51/E3.71: Weather LV Fire DRM
    r.contribute({
      id: 'asl.weatherMiscE.lvFireDrm',
      query: 'fire.drm',
      ref: 'ASLRB E3.1, E3.32, E3.51, E3.71',
      label: 'Weather LV Hindrance',
      when: ({ attack }, env) => {
        if (attack.residual || attack.mine || attack.parts.length === 0) return false;
        const maxDist = Math.max(
          ...attack.parts.map((pt) => pt.dist ?? statics(env).map.distance(hexOfLoc(pt.hex), hexOfLoc(attack.target))),
        );
        return weatherLvDrm(env, maxDist) > 0;
      },
      apply(v, { attack }, env) {
        const maxDist = Math.max(
          ...attack.parts.map((pt) => pt.dist ?? statics(env).map.distance(hexOfLoc(pt.hex), hexOfLoc(attack.target))),
        );
        return v + weatherLvDrm(env, maxDist);
      },
    });

    // ---------------------------------------------------------------- E2: Interrogation action
    r.action<InterrogateAction>({
      type: 'interrogate.attempt',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        const side = d.owner;
        if (!side) return [];
        const pieces = Object.values(env.state.pieces).sort(byId);
        const guards = pieces.filter((p) => p.side === side && p.loc.kind === 'hex' && isPersonnelPiece(env, p) && isGoodOrder(env, p));
        const prisoners = pieces.filter((p) => p.side !== side && isPiecePrisoner(p));
        const out: { type: 'interrogate.attempt'; guard: PieceId; prisoner: PieceId }[] = [];
        for (const g of guards) {
          for (const pr of prisoners) {
            if (!interrogateIllegal(env, g.id, pr.id, side)) {
              out.push({ type: 'interrogate.attempt', guard: g.id, prisoner: pr.id });
            }
          }
        }
        return out;
      },
      validate: (env, a) => interrogateIllegal(env, a.guard, a.prisoner, a.side),
      resolve(ctx: Ctx, a) {
        const guard = pieceOf(ctx, a.guard);
        const prisoner = pieceOf(ctx, a.prisoner);
        const hex = hexOf(ctx.state, guard)!;
        const roll = ctx.roll('Interrogation DR');
        const drm = interrogationDrm(ctx, guard, prisoner);
        const finalDr = roll.total + drm;
        const outcome = interrogationOutcomeFor(finalDr);
        const enemySide = otherSide(ctx.state, a.side);
        const revealed: PieceId[] = [];

        const revealHip = () => {
          const hips = closestMatchingEnemyHex(ctx, hex, enemySide, (p) => p.tags['hip'] === true);
          for (const p of hips) {
            setTags(ctx, p.id, { hip: null, concealed: true });
            revealed.push(p.id);
          }
          return hips.length > 0;
        };

        const revealConcealed = () => {
          const concealed = closestMatchingEnemyHex(
            ctx,
            hex,
            enemySide,
            (p) => p.tags['hip'] !== true && (isConcealed(p) || p.tags['concealed'] === true),
          );
          for (const p of concealed) {
            setTags(ctx, p.id, { concealed: null });
            revealed.push(p.id);
          }
          return concealed.length > 0;
        };

        if (outcome === 'concealedRevealed') {
          revealConcealed();
        } else if (outcome === 'hipRevealed') {
          if (!revealHip()) revealConcealed();
        } else if (outcome === 'fortificationRevealed') {
          if (!revealHip()) revealConcealed();
        } else if (outcome === 'defensesCompromised') {
          revealHip();
          revealConcealed();
        }

        ctx.emit('asl.interrogate.result', {
          guard: a.guard,
          prisoner: a.prisoner,
          side: a.side,
          hex,
          dr: roll.dice as [number, number],
          drm,
          finalDr,
          outcome,
          revealed,
        } satisfies InterrogationEvent);
      },
    });

    // ---------------------------------------------------------------- E4: Ski Toggle action
    r.action<SkiToggleAction>({
      type: 'ski.toggle',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        const side = d.owner;
        if (!side || !SKI_TOGGLE_PHASES.has(env.state.phase)) return [];
        const ground = groundConditionOf(env);
        if (ground !== 'groundSnow' && ground !== 'deepSnow') return [];
        const out: { type: 'ski.toggle'; unit: PieceId; on: boolean }[] = [];
        for (const p of Object.values(env.state.pieces).sort(byId)) {
          if (p.side !== side || p.loc.kind !== 'hex') continue;
          const nextOn = !onSkis(p);
          if (!skiToggleIllegal(env, p.id, nextOn, side)) {
            out.push({ type: 'ski.toggle', unit: p.id, on: nextOn });
          }
        }
        return out;
      },
      validate: (env, a) => skiToggleIllegal(env, a.unit, a.on, a.side),
      resolve(ctx: Ctx, a) {
        const unit = pieceOf(ctx, a.unit);
        const hex = hexOf(ctx.state, unit)!;
        const mfCost = skiToggleMfCost(ctx, unit, a.on);
        setTags(ctx, a.unit, { [SKI_TAG]: a.on ? true : null });
        ctx.emit('asl.ski.toggled', {
          unit: a.unit,
          side: a.side,
          hex,
          on: a.on,
          mfCost,
        } satisfies SkiToggleEvent);
      },
    });
  },
};
