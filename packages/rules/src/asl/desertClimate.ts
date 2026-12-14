import type { HexId, QueryEnv, RuleModule } from '@asl/engine';
import { hexOfLoc } from '../common/location';
import { hexPixel } from '../common/map';
import { defOf, isVehicleDef, statics, type PieceEvents } from '../common/pieces';

/*
 * Full ASL Chapter F: Arid Climatic Conditions (ASLRB F11).
 *
 * - F11.3 / F11.61 Sun Blindness: +1 DRM when firing directly toward the sun hexgrain
 *   during Early Morning (easterly) or Late Afternoon (westerly) in non-overcast Desert scenarios.
 * - F11.5 / F11.62 Heat Haze & Extreme Heat / Water Shortage: Heat Haze adds +1 LV Hindrance
 *   beyond 6 hexes (+1 per 6 hexes beyond 6; Intense Heat Haze +2); Water Shortage / Extreme Heat
 *   imposes CX and +1 morale/MC penalty.
 * - F11.71–F11.732 Dust LV & Hindrance:
 *   - Light Dust: +1/6 hexes (or subsequent dr halved FRD).
 *   - Moderate Dust: +1/3 hexes (or subsequent dr halved FRU).
 *   - Heavy Dust: +1/2 hexes FRU (plus Light Dust dr when dr supplied).
 *   - Extremely Heavy Dust: range + 1 (or range + Moderate Dust dr when dr supplied; NVR-like cap).
 * - F11.74 Vehicular Dust: A moving non-wreck vehicle in a desert scenario (without Rain or
 *   Heavy-Wind Sandstorm) creates a +2 Hindrance Vehicular Dust plume in its newly entered hex
 *   (downgrading any prior hex in the same phase to a +1 trailing plume), cleared at phase end.
 * - F11.76–F11.77 Wind-borne Sandstorms & Rain: Rain immediately eliminates all Dust for the
 *   remainder of the scenario; Heavy-Wind Sandstorms suppress Vehicular Dust plumes.
 */

export const DESERT_CLIMATE_EXT = 'asl.desertClimate';

export type DustLevel = 'none' | 'light' | 'moderate' | 'heavy' | 'extremelyHeavy';

export type TimeOfDay = 'none' | 'earlyMorning' | 'midMorning' | 'midday' | 'midAfternoon' | 'lateAfternoon' | 'night';

export type SunDirection = 'east' | 'west';

export interface VehicularDustRecord {
  vehicleId: string;
  hex: HexId;
  hindrance: 1 | 2;
  phase: string;
}

export interface DustPlumeEvent {
  vehicleId: string;
  hex: HexId;
  hindrance: 1 | 2;
  phase: string;
}

export interface HeatHazeWaterShortage {
  heatHaze: boolean;
  intenseHeatHaze: boolean;
  heatHazeLvBeyond6: number;
  extremeHeat: boolean;
  waterShortage: boolean;
  moralePenalty: number;
  cxPenalty: boolean;
}

export interface DesertClimateState {
  desert: boolean;
  dustLevel: DustLevel;
  timeOfDay: TimeOfDay;
  sunDirection?: SunDirection;
  overcast: boolean;
  rain: boolean;
  heatHaze: boolean;
  intenseHeatHaze: boolean;
  extremeHeat: boolean;
  waterShortage: boolean;
  sandstorm: boolean;
  vehicularDust: VehicularDustRecord[];
  /** Optional deterministic Dust dr (1–6) for DLV fire.drm evaluation. */
  dustDr?: number;
}

declare module '@asl/engine' {
  interface QueryCatalog {
    /** Full ASL Chapter F Arid Climatic Conditions state (ASLRB F11). */
    'desert.climate': {
      ctx: Record<string, unknown>;
      value: DesertClimateState;
    };
  }
}

const VALID_DUST = new Set<string>(['none', 'light', 'moderate', 'heavy', 'extremelyHeavy']);
const VALID_TIME_OF_DAY = new Set<string>([
  'none',
  'earlyMorning',
  'midMorning',
  'midday',
  'midAfternoon',
  'lateAfternoon',
  'night',
]);
const VALID_SUN_DIR = new Set<string>(['east', 'west']);

/** tan(30°) + small epsilon for flat-topped VASL hexgrid sun-hexgrain cone checks. */
const SUN_HEXGRAIN_TAN_LIMIT = Math.tan(Math.PI / 6) + 0.01;

const EMPTY_STATE: DesertClimateState = {
  desert: false,
  dustLevel: 'none',
  timeOfDay: 'none',
  overcast: false,
  rain: false,
  heatHaze: false,
  intenseHeatHaze: false,
  extremeHeat: false,
  waterShortage: false,
  sandstorm: false,
  vehicularDust: [],
};

function deriveInitialDesertClimate(env: QueryEnv): DesertClimateState {
  const sc = statics(env).scenario;
  let desert = false;
  let explicitDesert: boolean | undefined;
  let dustLevel: DustLevel = 'none';
  let timeOfDay: TimeOfDay = 'none';
  let sunDirection: SunDirection | undefined;
  let overcast = sc.weather?.sky === 'overcast' || sc.weather?.sky === 'rain' || sc.weather?.sky === 'fallingSnow';
  let rain = sc.weather?.sky === 'rain';
  let heatHaze = false;
  let intenseHeatHaze = false;
  let extremeHeat = false;
  let waterShortage = false;
  let sandstorm = false;
  let dustDr: number | undefined;

  for (const s of sc.ssr) {
    const params = s.params as Record<string, unknown> | undefined;
    if (!params) continue;
    const isDesertModule = s.module === DESERT_CLIMATE_EXT;

    if (typeof params.desert === 'boolean') {
      explicitDesert = params.desert;
      desert = params.desert;
    } else if (isDesertModule) {
      desert = true;
    }

    if (typeof params.dustLevel === 'string' && VALID_DUST.has(params.dustLevel)) {
      dustLevel = params.dustLevel as DustLevel;
      if (explicitDesert === undefined) desert = true;
    }
    if (typeof params.timeOfDay === 'string' && VALID_TIME_OF_DAY.has(params.timeOfDay)) {
      timeOfDay = params.timeOfDay as TimeOfDay;
      if (explicitDesert === undefined && timeOfDay !== 'none') desert = true;
    }
    if (typeof params.sunDirection === 'string' && VALID_SUN_DIR.has(params.sunDirection)) {
      sunDirection = params.sunDirection as SunDirection;
      if (explicitDesert === undefined) desert = true;
    }
    if (typeof params.overcast === 'boolean') overcast = params.overcast;
    if (typeof params.rain === 'boolean') rain = params.rain;
    if (typeof params.heatHaze === 'boolean') {
      heatHaze = params.heatHaze;
      if (heatHaze && explicitDesert === undefined) desert = true;
    }
    if (typeof params.intenseHeatHaze === 'boolean') {
      intenseHeatHaze = params.intenseHeatHaze;
      if (intenseHeatHaze && explicitDesert === undefined) desert = true;
    }
    if (typeof params.extremeHeat === 'boolean') {
      extremeHeat = params.extremeHeat;
      if (extremeHeat && explicitDesert === undefined) desert = true;
    }
    if (typeof params.waterShortage === 'boolean') {
      waterShortage = params.waterShortage;
      if (waterShortage && explicitDesert === undefined) desert = true;
    }
    if (typeof params.sandstorm === 'boolean') {
      sandstorm = params.sandstorm;
      if (sandstorm && explicitDesert === undefined) desert = true;
    }
    if (typeof params.dustDr === 'number' && params.dustDr >= 1 && params.dustDr <= 6) {
      dustDr = Math.floor(params.dustDr);
    }
  }

  if (rain) {
    // ASLRB F11.77: Rain permanently eliminates all Dust.
    dustLevel = 'none';
    overcast = true;
  }

  return {
    desert,
    dustLevel: desert ? dustLevel : 'none',
    timeOfDay: desert ? timeOfDay : 'none',
    ...(desert && sunDirection ? { sunDirection } : {}),
    overcast,
    rain,
    heatHaze: desert && heatHaze,
    intenseHeatHaze: desert && intenseHeatHaze,
    extremeHeat: desert && extremeHeat,
    waterShortage: desert && waterShortage,
    sandstorm: desert && sandstorm,
    vehicularDust: [],
    ...(dustDr !== undefined ? { dustDr } : {}),
  };
}

/** Current Chapter F Arid Climatic Conditions state (`state.ext[DESERT_CLIMATE_EXT]`). */
export function desertClimateState(env: QueryEnv): DesertClimateState {
  const base = deriveInitialDesertClimate(env);
  const raw = env.state.ext[DESERT_CLIMATE_EXT] as Partial<DesertClimateState> | undefined;
  if (!raw) return base;

  const desert = raw.desert ?? base.desert;
  const rain = raw.rain ?? base.rain;
  const overcast = raw.overcast ?? (base.overcast || rain);
  const dustLevel: DustLevel = !desert || rain ? 'none' : (raw.dustLevel ?? base.dustLevel);
  const timeOfDay: TimeOfDay = desert ? (raw.timeOfDay ?? base.timeOfDay) : 'none';
  const sunDirection = desert ? (raw.sunDirection ?? base.sunDirection) : undefined;
  const dustDr = raw.dustDr ?? base.dustDr;

  return {
    desert,
    dustLevel,
    timeOfDay,
    ...(sunDirection ? { sunDirection } : {}),
    overcast,
    rain,
    heatHaze: desert && (raw.heatHaze ?? base.heatHaze),
    intenseHeatHaze: desert && (raw.intenseHeatHaze ?? base.intenseHeatHaze),
    extremeHeat: desert && (raw.extremeHeat ?? base.extremeHeat),
    waterShortage: desert && (raw.waterShortage ?? base.waterShortage),
    sandstorm: desert && (raw.sandstorm ?? base.sandstorm),
    vehicularDust: desert && !rain ? (raw.vehicularDust ?? EMPTY_STATE.vehicularDust) : [],
    ...(dustDr !== undefined ? { dustDr } : {}),
  };
}

/** Active Dust density level for the scenario (ASLRB F11.71–F11.732). Returns `'none'` in non-desert scenarios. */
export function dustLevelOf(env: QueryEnv): DustLevel {
  const st = desertClimateState(env);
  return st.desert && !st.rain ? st.dustLevel : 'none';
}

/**
 * Dust LV / LOS Hindrance DRM at `range` hexes (ASLRB F11.71–F11.732).
 *
 * - Without `dr`: deterministic range-scaled LV Hindrance:
 *   - `light`: +1 per 6 hexes (`Math.floor(range / 6)`)
 *   - `moderate`: +1 per 3 hexes (`Math.floor(range / 3)`)
 *   - `heavy`: +1 per 2 hexes FRU (`Math.ceil(range / 2)`)
 *   - `extremelyHeavy`: `range + 1` (NVR-like visibility cap)
 * - With explicit subsequent `dr` (1–6):
 *   - `light`: `Math.floor(dr / 2)` (F11.71: dr halved FRD)
 *   - `moderate`: `Math.ceil(dr / 2)` (F11.72: dr halved FRU)
 *   - `heavy`: `Math.ceil(range / 2) + Math.floor(dr / 2)` (F11.73: half range FRU + Light Dust)
 *   - `extremelyHeavy`: `range + Math.ceil(dr / 2)` (F11.732: full range + Moderate Dust)
 */
export function dustLvDrm(dustLevel: DustLevel, range: number, dr?: number): number {
  if (dustLevel === 'none' || range < 0) return 0;

  if (dr !== undefined) {
    const clampedDr = Math.max(1, Math.min(6, Math.floor(dr)));
    switch (dustLevel) {
      case 'light':
        return Math.floor(clampedDr / 2);
      case 'moderate':
        return Math.ceil(clampedDr / 2);
      case 'heavy':
        return Math.ceil(range / 2) + Math.floor(clampedDr / 2);
      case 'extremelyHeavy':
        return range + Math.ceil(clampedDr / 2);
    }
  }

  switch (dustLevel) {
    case 'light':
      return Math.floor(range / 6);
    case 'moderate':
      return Math.floor(range / 3);
    case 'heavy':
      return Math.ceil(range / 2);
    case 'extremelyHeavy':
      return range + 1;
  }
}

/**
 * Vehicular Dust LOS Hindrance in `hex` (ASLRB F11.74).
 * Moving vehicles in desert scenarios leave a +2 Hindrance plume in their current hex
 * and +1 in trailing hexes entered during the same phase, cleared at phase end.
 */
export function vehicularDustHindrance(env: QueryEnv, hex: HexId): number {
  const st = desertClimateState(env);
  if (!st.desert || st.rain || st.sandstorm) return 0;
  const targetHex = hexOfLoc(hex);
  let maxHindrance = 0;
  for (const rec of st.vehicularDust) {
    if (rec.hex === targetHex && rec.hindrance > maxHindrance) {
      maxHindrance = rec.hindrance;
    }
  }
  return maxHindrance;
}

/**
 * Sun Blindness DLV Hindrance DRM when firing from `firerHex` to `targetHex` (ASLRB F11.61).
 * Returns +1 when firing directly toward the sun hexgrain during Early Morning (east) or
 * Late Afternoon (west) in a non-overcast desert scenario; 0 otherwise.
 */
export function sunBlindnessDrm(env: QueryEnv, firerHex: HexId, targetHex: HexId): number {
  const st = desertClimateState(env);
  if (!st.desert || st.overcast || st.rain) return 0;

  const sunDir: SunDirection | null =
    st.sunDirection ??
    (st.timeOfDay === 'earlyMorning' ? 'east' : st.timeOfDay === 'lateAfternoon' ? 'west' : null);
  if (!sunDir) return 0;

  const fromId = hexOfLoc(firerHex);
  const toId = hexOfLoc(targetHex);
  if (fromId === toId) return 0;

  const map = statics(env).map;
  const fromHex = map.hex(fromId);
  const toHex = map.hex(toId);
  if (!fromHex || !toHex) return 0;

  const pa = hexPixel(fromHex.cube);
  const pb = hexPixel(toHex.cube);
  const dx = pb.x - pa.x;
  const dy = pb.y - pa.y;

  if (sunDir === 'east') {
    if (dx <= 0) return 0;
    return Math.abs(dy) <= dx * SUN_HEXGRAIN_TAN_LIMIT ? 1 : 0;
  }
  if (dx >= 0) return 0;
  return Math.abs(dy) <= Math.abs(dx) * SUN_HEXGRAIN_TAN_LIMIT ? 1 : 0;
}

/**
 * Heat Haze & Extreme Heat / Water Shortage summary (ASLRB F11.5, F11.62–F11.621).
 * - Heat Haze: +1 LV Hindrance beyond 6 hexes (Intense Heat Haze: +2), negated by Overcast/Rain.
 * - Water Shortage / Extreme Heat: imposes CX and +1 morale/MC penalty.
 */
export function heatHazeAndWaterShortage(env: QueryEnv): HeatHazeWaterShortage {
  const st = desertClimateState(env);
  if (!st.desert) {
    return {
      heatHaze: false,
      intenseHeatHaze: false,
      heatHazeLvBeyond6: 0,
      extremeHeat: false,
      waterShortage: false,
      moralePenalty: 0,
      cxPenalty: false,
    };
  }

  const clearSky = !st.overcast && !st.rain;
  const activeHeatHaze = clearSky && (st.heatHaze || st.intenseHeatHaze);
  const activeIntense = clearSky && st.intenseHeatHaze;
  const heatHazeLvBeyond6 = activeIntense ? 2 : activeHeatHaze ? 1 : 0;
  const activeWaterShortage = st.waterShortage || st.extremeHeat;

  return {
    heatHaze: activeHeatHaze,
    intenseHeatHaze: activeIntense,
    heatHazeLvBeyond6,
    extremeHeat: st.extremeHeat,
    waterShortage: activeWaterShortage,
    moralePenalty: activeWaterShortage ? 1 : 0,
    cxPenalty: activeWaterShortage,
  };
}

/** Heat Haze LV Hindrance DRM at `range` hexes (ASLRB F11.62: +1 per 6 hexes beyond 6; Intense: +1 per 4 hexes beyond 4). */
export function heatHazeLvDrm(env: QueryEnv, range: number): number {
  const hh = heatHazeAndWaterShortage(env);
  if (!hh.heatHaze || range <= 6) return 0;
  const base = Math.ceil((range - 6) / 6);
  return hh.intenseHeatHaze ? base + 1 : base;
}

function maxAttackRange(
  env: QueryEnv,
  attack: { target: HexId; parts: { hex: HexId; dist?: number }[] },
): number {
  return Math.max(
    ...attack.parts.map((pt) => pt.dist ?? statics(env).map.distance(hexOfLoc(pt.hex), hexOfLoc(attack.target))),
  );
}

export const aslDesertClimateModule: RuleModule = {
  id: DESERT_CLIMATE_EXT,
  ref: 'ASLRB F11',
  summary:
    'Chapter F Arid Climatic Conditions: Dust LV & Hindrance, Vehicular Dust plumes, Sun Blindness, Heat Haze, Extreme Heat / Water Shortage, and Wind-borne Sandstorms.',
  requires: ['common.pieces', 'sk1.fire', 'asl.wind'],
  install(r) {
    // ---------------------------------------------------------------- Events
    r.event<{ state: DesertClimateState }>({
      type: 'asl.desert.init',
      apply(d, payload) {
        d.ext[DESERT_CLIMATE_EXT] = payload.state;
      },
    });

    r.event<DustPlumeEvent>({
      type: 'asl.desert.dustPlume',
      apply(d, payload) {
        const cur = (d.ext[DESERT_CLIMATE_EXT] as Partial<DesertClimateState> | undefined) ?? EMPTY_STATE;
        const prev = cur.vehicularDust ?? [];
        // Downgrade any existing plume from the same vehicle in another hex to a +1 trailing plume,
        // and replace/insert the +2 plume in the newly entered hex.
        const updated: VehicularDustRecord[] = prev
          .filter((rec) => !(rec.vehicleId === payload.vehicleId && rec.hex === payload.hex))
          .map((rec) =>
            rec.vehicleId === payload.vehicleId ? { ...rec, hindrance: 1 as const } : rec,
          );
        updated.push({
          vehicleId: payload.vehicleId,
          hex: payload.hex,
          hindrance: payload.hindrance,
          phase: payload.phase,
        });
        d.ext[DESERT_CLIMATE_EXT] = {
          ...EMPTY_STATE,
          ...cur,
          desert: cur.desert ?? true,
          vehicularDust: updated,
        } satisfies DesertClimateState;
      },
    });

    r.event<{ phase: string }>({
      type: 'asl.desert.dustCleared',
      apply(d) {
        const cur = (d.ext[DESERT_CLIMATE_EXT] as Partial<DesertClimateState> | undefined) ?? EMPTY_STATE;
        d.ext[DESERT_CLIMATE_EXT] = {
          ...EMPTY_STATE,
          ...cur,
          vehicularDust: [],
        } satisfies DesertClimateState;
      },
    });

    // ---------------------------------------------------------------- Setup
    r.setup({
      id: 'asl.desertClimate.start',
      priority: -3,
      run(ctx) {
        if (ctx.state.ext[DESERT_CLIMATE_EXT] === undefined) {
          ctx.emit('asl.desert.init', { state: desertClimateState(ctx) });
        }
      },
    });

    // ---------------------------------------------------------------- F11.74: Vehicular Dust on movement & phase-end clearing
    r.on<PieceEvents['piece.moved']>({
      id: 'asl.desertClimate.vehicularDustOnMove',
      event: 'piece.moved',
      handler(ctx, ev) {
        const st = desertClimateState(ctx);
        if (!st.desert || st.rain || st.sandstorm) return;
        if (ev.payload.loc.kind !== 'hex') return;
        const piece = ctx.state.pieces[ev.payload.id];
        if (!piece || piece.tags['wreck'] === true) return;
        if (!isVehicleDef(defOf(ctx, piece))) return;

        ctx.emit('asl.desert.dustPlume', {
          vehicleId: piece.id,
          hex: hexOfLoc(ev.payload.loc.hex),
          hindrance: 2,
          phase: ctx.state.phase,
        } satisfies DustPlumeEvent);
      },
    });

    r.on<{ phase: string }>({
      id: 'asl.desertClimate.clearVehicularDustAtPhaseEnd',
      event: 'turn.phaseEnded',
      handler(ctx, ev) {
        const st = desertClimateState(ctx);
        if (st.vehicularDust.length > 0) {
          ctx.emit('asl.desert.dustCleared', { phase: ev.payload.phase });
        }
      },
    });

    // ---------------------------------------------------------------- Query: desert.climate
    r.contribute({
      id: 'asl.desertClimate.stateQuery',
      query: 'desert.climate',
      ref: 'ASLRB F11',
      apply: (_v, _c, env) => desertClimateState(env),
    });

    // ---------------------------------------------------------------- F11.71–F11.732: Dust LV Fire DRM
    r.contribute({
      id: 'asl.desertClimate.dustLvFireDrm',
      query: 'fire.drm',
      ref: 'ASLRB F11.71–F11.732',
      label: 'Desert Dust LV Hindrance',
      when: ({ attack }, env) => {
        if (attack.residual || attack.mine || attack.parts.length === 0) return false;
        const st = desertClimateState(env);
        if (!st.desert || st.rain || st.dustLevel === 'none') return false;
        return dustLvDrm(st.dustLevel, maxAttackRange(env, attack), st.dustDr) > 0;
      },
      apply(v, { attack }, env) {
        const st = desertClimateState(env);
        return v + dustLvDrm(st.dustLevel, maxAttackRange(env, attack), st.dustDr);
      },
    });

    // ---------------------------------------------------------------- F11.61: Sun Blindness Fire DRM
    r.contribute({
      id: 'asl.desertClimate.sunBlindnessFireDrm',
      query: 'fire.drm',
      ref: 'ASLRB F11.61',
      label: 'Sun Blindness',
      when: ({ attack }, env) => {
        if (attack.residual || attack.mine || attack.parts.length === 0) return false;
        const st = desertClimateState(env);
        if (!st.desert || st.overcast || st.rain) return false;
        return attack.parts.some((pt) => sunBlindnessDrm(env, pt.hex, attack.target) > 0);
      },
      apply(v, { attack }, env) {
        const drm = Math.max(...attack.parts.map((pt) => sunBlindnessDrm(env, pt.hex, attack.target)));
        return v + drm;
      },
    });

    // ---------------------------------------------------------------- F11.62: Heat Haze LV Fire DRM
    r.contribute({
      id: 'asl.desertClimate.heatHazeFireDrm',
      query: 'fire.drm',
      ref: 'ASLRB F11.62',
      label: 'Heat Haze LV Hindrance',
      when: ({ attack }, env) => {
        if (attack.residual || attack.mine || attack.parts.length === 0) return false;
        return heatHazeLvDrm(env, maxAttackRange(env, attack)) > 0;
      },
      apply(v, { attack }, env) {
        return v + heatHazeLvDrm(env, maxAttackRange(env, attack));
      },
    });

    // ---------------------------------------------------------------- F11.74: Vehicular Dust Fire DRM
    r.contribute({
      id: 'asl.desertClimate.vehicularDustFireDrm',
      query: 'fire.drm',
      ref: 'ASLRB F11.74',
      label: 'Vehicular Dust Hindrance',
      when: ({ attack }, env) => {
        if (attack.residual || attack.mine || attack.parts.length === 0) return false;
        return vehicularDustHindrance(env, attack.target) > 0;
      },
      apply(v, { attack }, env) {
        return v + vehicularDustHindrance(env, attack.target);
      },
    });
  },
};
