import type { Action, Ctx, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { hexOfLoc, locOf } from '../common/location';
import { mod6 } from '../common/hexCorners';
import {
  defOf,
  hexOf,
  isOnMap,
  isPersonnelDef,
  isSmcDef,
  isVehicleDef,
  otherSide,
  personnelAt,
  statics,
  unitsInHex,
} from '../common/pieces';
import { PHASE_DECISION } from '../common/turn';
import { FIRST_FIRE } from '../sk1/movement';
import { T, isBroken, isGoodOrder, isPinned, pieceOf, setTags } from '../sk1/status';
import { isOrchardRoad, isRoadHex, isWoodsRoad, terrainOf } from '../sk1/terrain';
import { blazeAt, blazeLocations } from './fire';
import { interiorBuildingHex } from './levels';

/*
 * Full ASL Night Rules (ASLRB E1):
 * - Night Visibility Range (NVR, E1.1): 0–6 hexes base visibility range; Illuminated Locations (E1.9) and Gunflashes (E1.8)
 *   may be seen beyond NVR, while units in an Illuminated Location can see only Illuminated areas and Gunflashes (E1.101).
 * - Freedom of Movement & No Move counters (E1.21): Scenario Defender units start restricted by No Move counters until
 *   attacked, seeing a Known enemy unit, or freed via a Freedom of Movement dr.
 * - Cloaking (E1.4–E1.41): Scenario Attacker Infantry may be Cloaked, granting +1 MF allotment (E1.41) and enhanced
 *   concealment until decloaked.
 * - Straying (E1.53–E1.531): moving into a non-road, non-illuminated hex without a leader or familiarity requires a
 *   Straying check; a Straying dr maps to a Hex Grain Random Direction (B.8).
 * - Night Low Visibility (LV) +1 DRM (E1.7): attacks against non-illuminated targets (except Residual FP, mines, DC,
 *   same-hex attacks) suffer a +1 Night LV Hindrance DRM.
 * - Gunflashes (E1.8): firing units reveal their Location beyond NVR via a Gunflash marker (or fire counter) until cleared.
 * - Illumination, Starshells & IR (E1.9–E1.94): Leaders (Usage dr ≤ 4) and MMC/Crew/CE AFV (Usage dr ≤ 2, with +1 drm
 *   for nationalities such as Russian/Italian/Axis Minor/Partisan) may fire Starshells in PFPh, Defensive First Fire, or
 *   DFPh to place a 3-hex radius Illumination zone (IR: 6 hexes; Blaze: 2 × blazing levels). Starshells and IR are removed
 *   at the end of the CCPh (E1.923, E1.933).
 */

export const NIGHT_EXT = 'asl.night';
export const CLOAKED_TAG = 'cloaked';
export const NO_MOVE_TAG = 'noMove';
export const GUNFLASH_TAG = 'gunflash';

/** Maximum Starshell initial placement range (ASLRB E1.922). */
const STARSHELL_MAX_RANGE = 6;
/** Illumination radius of a Starshell in hexes (ASLRB E1.923). */
const STARSHELL_RADIUS = 3;
/** Minimum and maximum Base NVR (ASLRB E1.1, E1.12). */
const MIN_NVR = 0;
const MAX_NVR = 6;
/** Nationalities suffering a +1 Starshell Usage drm (ASLRB E1.921 / E1 fn 12). */
const STARSHELL_PENALTY_NATS = new Set(['ru', 'it', 'ax', 'pa', 'ch']);

export interface IlluminationSource {
  hex: HexId;
  radius: number;
  kind: 'starshell' | 'ir' | 'blaze';
  side?: SideId;
}

export interface NightState {
  active: boolean;
  /** Base Night Visibility Range in hexes (0–6, ASLRB E1.1). */
  nvr: number;
  /** Scenario Attacker side (eligible for Cloaking, E1.4). */
  attacker?: SideId;
  /** Scenario Defender side (subject to No Move / Freedom of Movement, E1.21). */
  defender?: SideId;
  /** Whether each side has achieved Freedom of Movement (E1.21). */
  freedomOfMovement: Partial<Record<SideId, boolean>>;
  /** Active Starshell / IR illumination counters (removed at end of CCPh, E1.923/E1.933). */
  illuminations: IlluminationSource[];
  /** Hexes explicitly marked with a Gunflash counter (E1.8). */
  gunflashHexes: HexId[];
  /** Whether Starshells/IR have been unlocked for general use (E1.91). */
  starshellsUnlocked: boolean;
  /** Hexes that have already attempted a Starshell this phase (one per hex per phase, E1.92). */
  starshellAttemptedHexes?: HexId[];
  /** Sides with terrain familiarity (exempt from Straying, E1.53). */
  familiarSides?: SideId[];
}

export type NightStarshellAction = Action & { type: 'night.starshell'; unit: PieceId; hex: HexId };
export type NightCloakAction = Action & { type: 'night.cloak'; unit: PieceId };
export type NightDecloakAction = Action & { type: 'night.decloak'; unit: PieceId };

export interface StarshellEvent {
  unit: PieceId;
  side: SideId;
  firerHex: HexId;
  targetHex: HexId;
  finalHex: HexId | null;
  usageDr: number;
  usageDrm: number;
  usageNeeded: number;
  success: boolean;
  radius: number;
}

export interface StrayCheckEvent {
  unit: PieceId;
  side: SideId;
  fromHex: HexId;
  toHex: HexId;
  strayed: boolean;
  dr?: number;
  direction?: number;
}

declare module '@asl/engine' {
  interface QueryCatalog {
    /** Current Night state (ASLRB E1). */
    'night.state': { ctx: Record<string, never>; value: NightState };
    /** Current Base Night Visibility Range in hexes (0–6, ASLRB E1.1). */
    'night.nvr': { ctx: Record<string, never>; value: number };
    /** Whether `hex` is currently Illuminated by Starshell, IR, or Blaze (ASLRB E1.9). */
    'night.illuminated': { ctx: { hex: HexId }; value: boolean };
  }
}

const clampNvr = (n: number): number => Math.max(MIN_NVR, Math.min(MAX_NVR, Math.floor(n)));

const INACTIVE_NIGHT_STATE: NightState = {
  active: false,
  nvr: 0,
  freedomOfMovement: {},
  illuminations: [],
  gunflashHexes: [],
  starshellsUnlocked: false,
};

function nightSsrParams(env: QueryEnv): Record<string, unknown> | null {
  const ssr = statics(env).scenario.ssr.find(
    (s) => s.module === 'night' || s.module === NIGHT_EXT || (s.params as Record<string, unknown> | undefined)?.night === true,
  );
  if (!ssr) return null;
  return (ssr.params as Record<string, unknown> | undefined) ?? {};
}

function defaultNightState(env: QueryEnv): NightState {
  const params = nightSsrParams(env);
  if (!params) return INACTIVE_NIGHT_STATE;
  const sc = statics(env).scenario;
  const nvrRaw = typeof params.nvr === 'number' ? params.nvr : 3;
  const attacker = (typeof params.attacker === 'string' ? params.attacker : sc.firstSide) as SideId;
  const defender = (typeof params.defender === 'string' ? params.defender : otherSide(env.state, attacker)) as SideId;
  const familiarSides = Array.isArray(params.familiarSides) ? (params.familiarSides as SideId[]) : undefined;
  return {
    active: true,
    nvr: clampNvr(nvrRaw),
    attacker,
    defender,
    freedomOfMovement: { [attacker]: true, [defender]: false },
    illuminations: [],
    gunflashHexes: [],
    starshellsUnlocked: params.starshellsUnlocked === true,
    starshellAttemptedHexes: [],
    ...(familiarSides ? { familiarSides } : {}),
  };
}

/** Current Night state from game state extension or scenario SSR (ASLRB E1). */
export function nightState(env: QueryEnv): NightState {
  return (env.state.ext[NIGHT_EXT] as NightState | undefined) ?? defaultNightState(env);
}

/** Whether Night rules (ASLRB E1) are active in this scenario. */
export function isNightScenario(env: QueryEnv): boolean {
  return nightState(env).active;
}

/** Current Base Night Visibility Range (0–6 hexes, ASLRB E1.1). */
export function nvrOf(env: QueryEnv): number {
  const st = nightState(env);
  if (!st.active) return 0;
  return clampNvr(st.nvr);
}

/** Whether `hex` is Illuminated by a Starshell, IR, or Blaze (ASLRB E1.9, E1.923, E1.933, E1.94). */
export function isIlluminated(env: QueryEnv, hex: HexId): boolean {
  if (!isNightScenario(env)) return false;
  const st = nightState(env);
  const h = hexOfLoc(hex);
  const map = statics(env).map;

  // Explicit hex marker illumination
  if (env.state.hexMarkers[h]?.['illuminated'] === true) return true;

  // Blazes illuminate their own hex at all levels and a zone of 2 × blazing levels around them (E1.94)
  if (blazeAt(env, h)) return true;
  const blazes = blazeLocations(env);
  if (blazes.length > 0) {
    const levelsByHex = new Map<HexId, number>();
    for (const loc of blazes) {
      const bh = hexOfLoc(loc);
      levelsByHex.set(bh, (levelsByHex.get(bh) ?? 0) + 1);
    }
    for (const [bh, levels] of levelsByHex) {
      if (map.distance(bh, h) <= levels * 2) return true;
    }
  }

  // Starshells (radius 3) & IR (radius 6) do not illuminate Interior Building hexes (E1.923, E1.933)
  const interior = interiorBuildingHex(env, h);
  for (const src of st.illuminations) {
    if (map.distance(src.hex, h) <= src.radius) {
      if (src.kind === 'blaze' || !interior) return true;
    }
  }

  return false;
}

/** Whether piece `p` is marked with a Gunflash or a fire counter that creates a Gunflash (ASLRB E1.8). */
export function hasGunflash(p: Piece): boolean {
  return p.tags[GUNFLASH_TAG] === true || p.tags[T.fire] !== undefined;
}

/** Whether `hex` contains a Gunflash marker or a unit marked with a Gunflash (ASLRB E1.8). */
export function hexHasGunflash(env: QueryEnv, hex: HexId): boolean {
  const h = hexOfLoc(hex);
  const st = nightState(env);
  if (st.gunflashHexes.includes(h)) return true;
  if (env.state.hexMarkers[h]?.[GUNFLASH_TAG] === true) return true;
  return unitsInHex(env, h).some((u) => hasGunflash(u));
}

/** Night Low Visibility Hindrance DRM (+1 when night is active and targetHex is non-illuminated, ASLRB E1.7). */
export function nightLvDrm(env: QueryEnv, targetHex: HexId): number {
  if (!isNightScenario(env)) return 0;
  if (isIlluminated(env, targetHex)) return 0;
  return 1;
}

/**
 * Whether Night visibility rules allow LOS from `fromHex` to `toHex` (ASLRB E1.1, E1.101, E1.8, E1.9):
 * - Always allowed outside Night scenarios or within the same hex.
 * - Allowed beyond NVR if `toHex` is Illuminated (Starshell/IR/Blaze) or has a Gunflash.
 * - A viewer in an Illuminated hex can see only Illuminated hexes or Gunflashes (E1.101).
 * - Otherwise allowed if hex distance ≤ Base NVR.
 */
export function nightLosAllowed(env: QueryEnv, fromHex: HexId, toHex: HexId): boolean {
  if (!isNightScenario(env)) return true;
  const from = hexOfLoc(fromHex);
  const to = hexOfLoc(toHex);
  const dist = statics(env).map.distance(from, to);
  if (dist === 0) return true;
  if (isIlluminated(env, to) || hexHasGunflash(env, to)) return true;
  if (isIlluminated(env, from)) return false;
  return dist <= nvrOf(env);
}

/** Whether piece `p` is currently Cloaked (ASLRB E1.4). */
export function isCloaked(p: Piece): boolean {
  return p.tags[CLOAKED_TAG] === true;
}

/** Cloaking MF bonus: +1 MF for Cloaked Infantry units in a Night scenario (ASLRB E1.41). */
export function cloakingMfBonus(env: QueryEnv, p: Piece): number {
  if (!isNightScenario(env)) return 0;
  if (!isCloaked(p)) return 0;
  if (!isPersonnelDef(defOf(env, p))) return 0;
  return 1;
}

/** Why `unitId` may not Cloak now, or null if legal (ASLRB E1.4–E1.41). */
export function nightCloakIllegal(env: QueryEnv, unitId: PieceId, side: SideId): string | null {
  if (!isNightScenario(env)) return 'Night rules are not in effect (ASLRB E1.1)';
  const p = env.state.pieces[unitId];
  if (!p) return `Unit ${unitId} not found`;
  if (p.side !== side) return `Unit ${unitId} belongs to the other side`;
  if (!isOnMap(p)) return `Unit ${unitId} is not on the map`;
  const st = nightState(env);
  if (st.attacker && st.attacker !== side) return 'Only the Scenario Attacker uses Cloaking (ASLRB E1.4)';
  if (!isPersonnelDef(defOf(env, p))) return 'Only Infantry can be Cloaked (ASLRB E1.41)';
  if (isBroken(p)) return 'Broken units cannot be Cloaked (ASLRB E1.4)';
  if (isCloaked(p)) return `${unitId} is already Cloaked (ASLRB E1.4)`;
  return null;
}

/** Why `unitId` may not Decloak now, or null if legal (ASLRB E1.4). */
export function nightDecloakIllegal(env: QueryEnv, unitId: PieceId, side: SideId): string | null {
  if (!isNightScenario(env)) return 'Night rules are not in effect (ASLRB E1.1)';
  const p = env.state.pieces[unitId];
  if (!p) return `Unit ${unitId} not found`;
  if (p.side !== side) return `Unit ${unitId} belongs to the other side`;
  if (!isOnMap(p)) return `Unit ${unitId} is not on the map`;
  if (!isCloaked(p)) return `${unitId} is not Cloaked (ASLRB E1.4)`;
  return null;
}

/** Whether piece `p` is marked with a No Move counter (ASLRB E1.21). */
export function hasNoMove(p: Piece): boolean {
  return p.tags[NO_MOVE_TAG] === true;
}

/** Whether `side` currently has Freedom of Movement (ASLRB E1.21). */
export function freedomOfMovementActive(env: QueryEnv, side: SideId): boolean {
  if (!isNightScenario(env)) return true;
  const st = nightState(env);
  if (st.freedomOfMovement[side] === true) return true;
  if (st.defender && st.defender !== side) return true;
  if (st.defender === side) return false;
  return !Object.values(env.state.pieces).some((p) => p.side === side && isOnMap(p) && hasNoMove(p));
}

/** Starshell Usage dr threshold and nationality drm (ASLRB E1.921 / E1 fn 12). */
export function starshellUsageNumbers(env: QueryEnv, p: Piece): { threshold: number; drm: number } {
  const def = defOf(env, p);
  const threshold = isSmcDef(def) ? 4 : 2;
  const drm = STARSHELL_PENALTY_NATS.has(def.nationality) ? 1 : 0;
  return { threshold, drm };
}

/** Why `unitId` may not attempt to fire a Starshell at `hex`, or null if legal (ASLRB E1.92–E1.922). */
export function starshellIllegal(env: QueryEnv, unitId: PieceId, hex: HexId, side: SideId): string | null {
  if (!isNightScenario(env)) return 'Night rules are not in effect (ASLRB E1.1)';
  const phase = env.state.phase;
  const isAttacker = env.state.attacker === side;
  const validPhase = (phase === 'PFPh' && isAttacker) || ((phase === 'MPh' || phase === 'DFPh') && !isAttacker);
  if (!validPhase) return 'Starshells may only be fired in PFPh (Attacker) or MPh/DFPh (Defender) (ASLRB E1.92)';

  const p = env.state.pieces[unitId];
  if (!p) return `Unit ${unitId} not found`;
  if (p.side !== side) return `Unit ${unitId} belongs to the other side`;
  if (!isOnMap(p)) return `Unit ${unitId} is not on the map`;

  const def = defOf(env, p);
  if (isPersonnelDef(def)) {
    if (!isGoodOrder(env, p)) return `${unitId} must be in Good Order to fire a Starshell (ASLRB E1.921)`;
    if (isPinned(p)) return `${unitId} is Pinned and cannot fire a Starshell (ASLRB E1.921)`;
  } else if (isVehicleDef(def)) {
    if (p.tags['wreck'] === true) return `${unitId} is a wreck and cannot fire a Starshell (ASLRB E1.921)`;
    if (p.tags['bu'] === true) return `${unitId} must be CE to fire a Starshell (ASLRB E1.921)`;
    if (p.tags['stun'] === true || p.tags['shock'] === true) return `${unitId} is stunned/shocked (ASLRB E1.921)`;
  } else {
    return `${unitId} cannot fire a Starshell (ASLRB E1.92)`;
  }

  const firerHex = hexOf(env.state, p);
  if (!firerHex) return `Unit ${unitId} is not on the map`;
  if (interiorBuildingHex(env, firerHex)) return 'Cannot fire a Starshell from an Interior Building hex (ASLRB E1.921)';

  const st = nightState(env);
  if (st.starshellAttemptedHexes?.includes(firerHex)) {
    return 'A Starshell attempt has already been made from this hex this phase (ASLRB E1.92)';
  }

  const target = hexOfLoc(hex);
  const map = statics(env).map;
  if (!map.hex(target)) return `Target hex ${target} is not on the map`;
  if (map.distance(firerHex, target) > STARSHELL_MAX_RANGE) {
    return `Starshell initial placement range cannot exceed ${STARSHELL_MAX_RANGE} hexes (ASLRB E1.922)`;
  }

  return null;
}

/**
 * Whether `unitId` needs a Straying check when moving into `toHex` (ASLRB E1.53–E1.531):
 * required at night when moving to a new, non-road, non-illuminated hex without a Good Order friendly leader or familiarity.
 */
export function strayCheckNeeded(env: QueryEnv, unitId: PieceId, toHex: HexId): boolean {
  if (!isNightScenario(env)) return false;
  const p = env.state.pieces[unitId];
  if (!p || !isOnMap(p)) return false;
  if (p.tags['berserk'] === true) return false;

  const from = hexOf(env.state, p);
  const to = hexOfLoc(toHex);
  if (!from || from === to) return false;

  // Familiarity exemption (E1.53)
  const st = nightState(env);
  if (p.tags['familiar'] === true || st.familiarSides?.includes(p.side)) return false;

  // Road, Illuminated, or linear terrain (gully/stream/river) exemption (E1.531)
  if (isIlluminated(env, to)) return false;
  if (isRoadHex(env, to) || isWoodsRoad(env, to) || isOrchardRoad(env, to)) return false;
  const toTerrain = terrainOf(env, to).id;
  if (toTerrain === 'gully' || toTerrain === 'stream' || toTerrain === 'river') return false;

  // Good Order leader present (unit itself is a Good Order SMC or stacked with one)
  const def = defOf(env, p);
  if (isSmcDef(def) && isGoodOrder(env, p)) return false;
  const loc = locOf(env.state, p);
  const stackedWithLeader =
    loc !== null &&
    personnelAt(env, loc, p.side).some((u) => u.id !== p.id && isSmcDef(defOf(env, u)) && isGoodOrder(env, u));
  if (stackedWithLeader) return false;

  return true;
}

/** Hex Grain Random Direction (0–5 in `sideToward` numbering) for a Straying colored dr 1–6 (ASLRB E1.53, B.8). */
export function strayDirectionFromDr(dr: number): number {
  return mod6(dr + 3);
}

function updateNightState(ctx: Ctx, next: NightState): void {
  ctx.emit('asl.night.state', { state: next });
}

export const aslNightModule: RuleModule = {
  id: 'asl.night',
  ref: 'ASLRB E1',
  summary: 'Full ASL Night rules: NVR, Night LV +1, Starshells & Illumination, Gunflash, Cloaking, No Move, Freedom of Movement, and Straying.',
  requires: ['sk1.terrain', 'sk1.fire', 'sk1.movement', 'asl.fire'],
  install(r) {
    // ---------------------------------------------------------------- Events
    r.event<{ state: NightState }>({
      type: 'asl.night.state',
      apply(d, p) {
        d.ext[NIGHT_EXT] = p.state;
      },
    });
    r.event<StarshellEvent>({
      type: 'asl.night.starshell',
      apply(d, p) {
        const cur = (d.ext[NIGHT_EXT] as NightState | undefined) ?? { ...INACTIVE_NIGHT_STATE, active: true };
        const attempted = cur.starshellAttemptedHexes ?? [];
        const nextAttempted = attempted.includes(p.firerHex) ? attempted : [...attempted, p.firerHex];
        const nextIlluminations =
          p.success && p.finalHex
            ? [...cur.illuminations, { hex: p.finalHex, radius: p.radius, kind: 'starshell' as const, side: p.side }]
            : cur.illuminations;
        d.ext[NIGHT_EXT] = {
          ...cur,
          illuminations: nextIlluminations,
          starshellsUnlocked: cur.starshellsUnlocked || p.success,
          starshellAttemptedHexes: nextAttempted,
        };
      },
    });
    r.event<{ unit: PieceId; side: SideId }>({ type: 'asl.night.cloaked', apply() {} });
    r.event<{ unit: PieceId; side: SideId }>({ type: 'asl.night.decloaked', apply() {} });
    r.event<StrayCheckEvent>({ type: 'asl.night.strayed', apply() {} });

    // ---------------------------------------------------------------- Setup
    r.setup({
      id: 'asl.night.start',
      priority: -5,
      run(ctx) {
        const initial = defaultNightState(ctx);
        if (initial.active) {
          updateNightState(ctx, initial);
        }
      },
    });

    // ---------------------------------------------------------------- Queries
    r.contribute({
      id: 'asl.night.query.state',
      query: 'night.state',
      ref: 'ASLRB E1',
      apply: (_v, _c, env) => nightState(env),
    });
    r.contribute({
      id: 'asl.night.query.nvr',
      query: 'night.nvr',
      ref: 'ASLRB E1.1',
      apply: (_v, _c, env) => nvrOf(env),
    });
    r.contribute({
      id: 'asl.night.query.illuminated',
      query: 'night.illuminated',
      ref: 'ASLRB E1.9',
      apply: (_v, { hex }, env) => isIlluminated(env, hex),
    });

    // ---------------------------------------------------------------- Night LV +1 DRM (E1.7)
    r.contribute({
      id: 'asl.night.lv',
      query: 'fire.drm',
      ref: 'ASLRB E1.7',
      label: '+1 Night LV',
      when: ({ attack }, env) => {
        if (!isNightScenario(env)) return false;
        if (attack.residual || attack.mine || attack.dcThrown) return false;
        if (attack.parts.length > 0 && attack.parts.every((p) => p.dist === 0)) return false;
        return nightLvDrm(env, hexOfLoc(attack.target)) > 0;
      },
      apply: (v, { attack }, env) => v + nightLvDrm(env, hexOfLoc(attack.target)),
    });

    // ---------------------------------------------------------------- Cloaking +1 MF (E1.41)
    r.contribute({
      id: 'asl.night.cloakingMf',
      query: 'unit.mf',
      layer: 155,
      ref: 'ASLRB E1.41',
      label: '+1 MF Cloaked',
      when: ({ unit }, env) => cloakingMfBonus(env, pieceOf(env, unit)) > 0,
      apply: (v, { unit }, env) => v + cloakingMfBonus(env, pieceOf(env, unit)),
    });

    // ---------------------------------------------------------------- Actions
    r.action<NightStarshellAction>({
      type: 'night.starshell',
      decisionKinds: [PHASE_DECISION, FIRST_FIRE],
      legal(env, decision) {
        if (!isNightScenario(env)) return [];
        const side = decision.owner;
        const out: { type: 'night.starshell'; unit: PieceId; hex: HexId }[] = [];
        for (const p of Object.values(env.state.pieces)) {
          if (p.side !== side || !isOnMap(p)) continue;
          const h = hexOf(env.state, p);
          if (!h) continue;
          if (starshellIllegal(env, p.id, h, side) === null) {
            out.push({ type: 'night.starshell', unit: p.id, hex: h });
          }
        }
        return out;
      },
      validate(env, a, decision) {
        return starshellIllegal(env, a.unit, a.hex, decision.owner);
      },
      resolve(ctx, a) {
        const side = a.side;
        const p = pieceOf(ctx, a.unit);
        const firerHex = hexOf(ctx.state, p)!;
        const targetHex = hexOfLoc(a.hex);
        const { threshold, drm } = starshellUsageNumbers(ctx, p);
        const usageDr = ctx.roll('Starshell Usage dr', 1).total;
        const success = usageDr + drm <= threshold;

        // Ensure night state is materialized in ext before emitting starshell event
        if (!ctx.state.ext[NIGHT_EXT]) {
          updateNightState(ctx, nightState(ctx));
        }

        // E1.921: a Cloaked unit that fires a Starshell loses Cloaking (placed onboard beneath '?')
        if (success && isCloaked(p)) {
          setTags(ctx, p.id, { [CLOAKED_TAG]: null });
          ctx.emit('asl.night.decloaked', { unit: p.id, side });
        }

        ctx.emit('asl.night.starshell', {
          unit: p.id,
          side,
          firerHex,
          targetHex,
          finalHex: success ? targetHex : null,
          usageDr,
          usageDrm: drm,
          usageNeeded: threshold,
          success,
          radius: STARSHELL_RADIUS,
        });
      },
    });

    r.action<NightCloakAction>({
      type: 'night.cloak',
      decisionKinds: [PHASE_DECISION],
      legal(env, decision) {
        if (!isNightScenario(env)) return [];
        const side = decision.owner;
        return Object.values(env.state.pieces)
          .filter((p) => nightCloakIllegal(env, p.id, side) === null)
          .map((p) => ({ type: 'night.cloak' as const, unit: p.id }));
      },
      validate(env, a, decision) {
        return nightCloakIllegal(env, a.unit, decision.owner);
      },
      resolve(ctx, a) {
        setTags(ctx, a.unit, { [CLOAKED_TAG]: true });
        ctx.emit('asl.night.cloaked', { unit: a.unit, side: a.side });
      },
    });

    r.action<NightDecloakAction>({
      type: 'night.decloak',
      decisionKinds: [PHASE_DECISION],
      legal(env, decision) {
        if (!isNightScenario(env)) return [];
        const side = decision.owner;
        return Object.values(env.state.pieces)
          .filter((p) => nightDecloakIllegal(env, p.id, side) === null)
          .map((p) => ({ type: 'night.decloak' as const, unit: p.id }));
      },
      validate(env, a, decision) {
        return nightDecloakIllegal(env, a.unit, decision.owner);
      },
      resolve(ctx, a) {
        setTags(ctx, a.unit, { [CLOAKED_TAG]: null });
        ctx.emit('asl.night.decloaked', { unit: a.unit, side: a.side });
      },
    });

    // ---------------------------------------------------------------- Phase lifecycle
    r.on<{ phase: string }>({
      id: 'asl.night.phaseStarted',
      event: 'turn.phaseStarted',
      handler(ctx) {
        const st = nightState(ctx);
        if (!st.active) return;
        if (st.starshellAttemptedHexes?.length) {
          updateNightState(ctx, { ...st, starshellAttemptedHexes: [] });
        }
      },
    });

    r.on<{ phase: string }>({
      id: 'asl.night.phaseEnded',
      event: 'turn.phaseEnded',
      handler(ctx, ev) {
        const st = nightState(ctx);
        if (!st.active) return;
        // E1.8: Gunflash markers remain until end of AFPh
        if (ev.payload.phase === 'AFPh' && st.gunflashHexes.length > 0) {
          updateNightState(ctx, { ...st, gunflashHexes: [] });
        }
        // E1.923 / E1.933: Starshells and IR are removed at the end of each CCPh
        if (ev.payload.phase === 'CCPh') {
          const remaining = st.illuminations.filter((src) => src.kind === 'blaze');
          if (remaining.length !== st.illuminations.length || st.gunflashHexes.length > 0) {
            updateNightState(ctx, { ...st, illuminations: remaining, gunflashHexes: [] });
          }
        }
      },
    });
  },
};
