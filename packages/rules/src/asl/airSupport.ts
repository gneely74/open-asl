import {
  cubeNeighbors,
  type Action,
  type Cube,
  type Ctx,
  type HexId,
  type Piece,
  type PieceId,
  type QueryEnv,
  type RuleModule,
  type SideId,
} from '@asl/engine';
import { locKey, type LocId } from '../common/location';
import { byId, defOf, isVehicleDef, statics } from '../common/pieces';
import type { GunDef, SwDef, VehicleDef } from '../common/statics';
import { PHASE_DECISION, askPhaseOwner } from '../common/turn';
import { FP, iftColumn, type ApplyResultFn, type FireAttackCtx } from '../sk1/fire';
import { phaseOwner } from '../sk1/firePhases';
import { P as MP, type FlushFn } from '../sk1/morale';
import { FIRST_FIRE } from '../sk1/movement';
import { northIndex } from '../sk1/scatterSetup';
import { T, isBroken, isGoodOrder, isPinned, mmc, setTags, smc } from '../sk1/status';
import { terrainOf } from '../sk1/terrain';
import { weatherOf } from '../sk1/weather';

/*
 * Full ASL Air Support (ASLRB E7).
 *
 * - **E7.2 Arrival & Aircraft Types:** Fighter-Bombers (`fb` without bombs, `fbBomb` with bombs)
 *   and Dive-Bombers (`stuka`). Aircraft remain active until Recalled (E7.24, E7.31, E7.511) or
 *   Shot Down / Eliminated (E7.221, E7.511, E7.52).
 * - **E7.3 Sighting TC & E7.31–E7.32 Mistaken Attack:** Base 7 Sighting TC modified by concealment
 *   (+2), cover terrain (+1 woods/building/orchard/rubble), moving/unconcealed Open Ground (-1),
 *   and Overcast (+1). An Original DR of 12 triggers Recall (E7.31) and Mistaken Attack on a
 *   friendly unit (E7.32).
 * - **E7.4 Ground Support:** Conducted during the opponent's MPh or friendly DFPh via Point Attack
 *   (E7.402), 4-hex Strafing Run (E7.401), or Bombing Run (E7.42). Stukas making a Point Attack /
 *   dive-bombing automatically Pin unbroken Infantry in the target hex (E7.403). Each aircraft
 *   carrying bombs may expend its bomb load once (E7.42).
 * - **E7.5 Light AA Fire:** Eligible AA Guns with IFE, HMG, vehicular AAMG, and AA-capable MA
 *   resolve Light AA on the IFT vs attacking aircraft: KIA/K shoots the aircraft down; PTC/MC
 *   damages and Recalls it.
 */

export const AIR_SUPPORT_EXT = 'asl.airSupport';

/** Base Sighting Task Check number (ASLRB E7.3). */
export const SIGHTING_TC_BASE = 7;

export type AircraftKind = 'fb' | 'fbBomb' | 'stuka';
export type AirAttackKind = 'point' | 'strafing' | 'bomb';
export type AaFireOutcomeKind = 'noEffect' | 'recalled' | 'shotDown';

export interface AircraftRecord {
  id: string;
  side: SideId;
  kind: AircraftKind;
  /** Bomb loads remaining (E7.42: 1 for `fbBomb`/`stuka`, 0 for `fb`). */
  bombs: number;
  /** Optional scenario year (default 1944) for E7.31/E7.41 rules. */
  year?: number;
  /** Optional positive AA counter DRM (E7.511; defaults to 0 when omitted). */
  aaDrm?: number;
  /** Whether the aircraft has been Recalled (E7.24, E7.31, E7.511). */
  recalled: boolean;
  /** Whether the aircraft has been Shot Down / Eliminated (E7.221, E7.511, E7.52). */
  shotDown: boolean;
  /** Whether the aircraft's MG permanently broke down on an Original 12 (E7.41). */
  mgDisabled?: boolean;
  /** Stamp (`${turn}:${attacker}`) of the Player Turn in which this aircraft last attacked. */
  attackedTurnStamp?: string;
  /** Last targeted hex (for tracking current attack run position). */
  hex?: HexId;
}

export interface AirSupportState {
  /** Active/tracked aircraft keyed by `aircraftId`. */
  aircraft: Record<string, AircraftRecord>;
  /** Light AA firings this turn (`${turn}:${attacker}:${firerId}:${aircraftId}`). */
  aaFiredThisTurn: string[];
  /** Optional overcast override (also checked via `weatherOf(env).sky === 'overcast'`). */
  overcast?: boolean;
}

export interface AirSupportSsrParams {
  aircraft: Array<Partial<AircraftRecord> & { id: string; side: SideId; kind: AircraftKind }>;
  overcast?: boolean;
}

export interface AirAttackProfile {
  /** Base IFT Firepower for the attack (E7.41–E7.42). */
  fp: number;
  /** Base attack DRM. */
  drm: number;
  /** Maximum hexes attacked along the Hex Grain (4 for Strafing Run, 1 for Point/Bomb; E7.401–E7.403). */
  maxHexes: number;
  /** Number of attacks against the target hex (2 for Point Attack, 1 for Strafing/Bomb; E7.402–E7.403). */
  attacksOnTarget: number;
  /** To Hit range column ('0-6' for Point/Stuka dive, '7-12' for 4-hex Strafing/FB bomb; E7.402–E7.42). */
  thRange: '0-6' | '7-12';
  /** HE Basic TK# for bombs (C7.34 / E7.42) or AP TK# for MG (C7.31 / E7.41). */
  tk: number;
  /** True when a Stuka Point Attack / dive-bomb siren automatically Pins unbroken Infantry (E7.403). */
  stukaPin: boolean;
  /** True when this attack expends a bomb load (E7.42). */
  usesBomb: boolean;
}

export type AirAttackAction = Action & {
  type: 'air.attack';
  aircraftId: string;
  targetHex: HexId;
  attackKind: AirAttackKind;
  hexGrainDir?: number;
  /** Optional explicit concealment override for Sighting TC (defaults to inspecting target hex). */
  isConcealed?: boolean;
  /** Optional explicit moving override for Sighting TC (defaults to inspecting target hex). */
  isMoving?: boolean;
};

export type AirAaFireAction = Action & {
  type: 'air.aaFire';
  firer: PieceId;
  aircraftId: string;
};

export interface AirAttackEvent {
  aircraftId: string;
  side: SideId;
  kind: AircraftKind;
  targetHex: HexId;
  attackKind: AirAttackKind;
  hexGrainDir?: number;
  sightingDr: [number, number];
  sightingTotal: number;
  sightingDrm: number;
  sightingPassed: boolean;
  mistakenAttack: boolean;
  recalledBySighting: boolean;
  attackHexes: HexId[];
  fp: number;
  drm: number;
  bombExpended: boolean;
  stukaPin: boolean;
  attackDr?: [number, number];
  mgDisabled?: boolean;
}

export interface AirAaFireEvent {
  firer: PieceId;
  side: SideId;
  aircraftId: string;
  fp: number;
  dr: [number, number];
  total: number;
  drm: number;
  finalDr: number;
  outcome: AaFireOutcomeKind;
  recalled: boolean;
  shotDown: boolean;
}

declare module '@asl/engine' {
  interface QueryCatalog {
    /** Current Air Support state (ASLRB E7). */
    'air.state': { ctx: Record<string, never>; value: AirSupportState };
  }
}

const EMPTY_STATE: AirSupportState = {
  aircraft: {},
  aaFiredThisTurn: [],
};

const COVER_TERRAINS = new Set([
  'woods',
  'building',
  'building-wood',
  'building-stone',
  'stone_building',
  'wooden_building',
  'orchard',
  'rubble',
  'stone_rubble',
  'wooden_rubble',
]);

/** Standard IFT columns and max DR thresholds for KIA/K (`killMax`) and MC/NMC/PTC (`mcMax`). */
const IFT_AA_THRESHOLDS: ReadonlyArray<{ col: number; killMax: number; mcMax: number }> = [
  { col: 1, killMax: 2, mcMax: 5 },
  { col: 2, killMax: 3, mcMax: 6 },
  { col: 4, killMax: 3, mcMax: 7 },
  { col: 6, killMax: 4, mcMax: 8 },
  { col: 8, killMax: 5, mcMax: 9 },
  { col: 12, killMax: 6, mcMax: 10 },
  { col: 16, killMax: 7, mcMax: 11 },
  { col: 20, killMax: 8, mcMax: 12 },
  { col: 24, killMax: 9, mcMax: 13 },
  { col: 30, killMax: 10, mcMax: 14 },
  { col: 36, killMax: 11, mcMax: 15 },
];

const turnStamp = (env: QueryEnv): string => `${env.state.turn}:${env.state.attacker}`;

function stepCube(env: QueryEnv, from: Cube, dir: number, n: number): Cube {
  const normDir = (((dir - 1) % 6) + 6) % 6;
  const idx = (northIndex(env) + normDir) % 6;
  let cur = from;
  for (let i = 0; i < n; i++) cur = cubeNeighbors(cur)[idx]!;
  return cur;
}

function hexAtCube(env: QueryEnv, c: Cube): HexId | null {
  for (const h of statics(env).map.hexes()) {
    if (h.cube.q === c.q && h.cube.r === c.r) return h.id;
  }
  return null;
}

function strafingHexes(env: QueryEnv, startHex: HexId, dir: number, maxHexes: number): HexId[] {
  const start = statics(env).map.hex(startHex);
  if (!start) return [];
  const out: HexId[] = [startHex];
  for (let step = 1; step < maxHexes; step++) {
    const next = hexAtCube(env, stepCube(env, start.cube, dir, step));
    if (!next) break;
    out.push(next);
  }
  return out;
}

function isCoverTerrain(env: QueryEnv, hex: HexId): boolean {
  const mapHex = statics(env).map.hex(hex);
  if (!mapHex) return false;
  if (COVER_TERRAINS.has(mapHex.terrain) || mapHex.terrain.startsWith('building')) return true;
  const t = terrainOf(env, hex);
  return COVER_TERRAINS.has(t.id) || t.id.startsWith('building');
}

function isOpenGroundHex(env: QueryEnv, hex: HexId): boolean {
  const mapHex = statics(env).map.hex(hex);
  if (!mapHex) return false;
  return !isCoverTerrain(env, hex) && (mapHex.terrain === 'open' || mapHex.terrain === 'road' || terrainOf(env, hex).id === 'open');
}

function aaFireFp(env: QueryEnv, firerId: PieceId): number {
  const p = env.state.pieces[firerId];
  if (!p) return 0;
  const def = defOf(env, p);
  if (def.kind === 'gun') {
    const g = def as GunDef;
    if (g.type === 'AA' && (g.ife ?? 0) > 0) return g.ife!;
    return 0;
  }
  if (def.kind === 'sw') {
    const s = def as SwDef;
    if (s.type === 'HMG' || s.type === 'AAMG') return s.fp;
    return 0;
  }
  if (isVehicleDef(def)) {
    const v = def as VehicleDef;
    if (v.ma?.type === 'AA' && (v.ma.ife ?? 0) > 0) return v.ma.ife!;
    if ((v.mg?.aamg ?? 0) > 0) return v.mg!.aamg!;
    return 0;
  }
  return 0;
}

function firerOnBoardAndGoodOrder(env: QueryEnv, p: Piece): boolean {
  if (p.loc.kind === 'hex') {
    const gunHex = p.loc.hex;
    if (defOf(env, p).kind === 'gun') {
      // An onboard AA Gun requires a Good Order friendly personnel unit in the same hex
      const hasOperator = Object.values(env.state.pieces).some(
        (u) =>
          u.side === p.side &&
          u.loc.kind === 'hex' &&
          u.loc.hex === gunHex &&
          (mmc(env, u) || smc(env, u)) &&
          isGoodOrder(env, u),
      );
      return hasOperator;
    }
    if (isVehicleDef(defOf(env, p))) {
      return p.tags['wreck'] !== true && p.tags['stunned'] !== true && p.tags['shock'] !== true;
    }
    return isGoodOrder(env, p);
  }
  if (p.loc.kind === 'held') {
    const holder = env.state.pieces[p.loc.by];
    return !!holder && holder.side === p.side && holder.loc.kind === 'hex' && isGoodOrder(env, holder);
  }
  return false;
}

function defaultConcealedInHex(env: QueryEnv, targetHex: HexId, attackerSide: SideId): boolean {
  const enemies = Object.values(env.state.pieces).filter(
    (p) => p.side !== attackerSide && p.loc.kind === 'hex' && p.loc.hex === targetHex,
  );
  if (enemies.length === 0) return false;
  return enemies.every((p) => p.tags['concealed'] === true);
}

function defaultMovingInHex(env: QueryEnv, targetHex: HexId, attackerSide: SideId): boolean {
  return Object.values(env.state.pieces).some(
    (p) =>
      p.side !== attackerSide &&
      p.loc.kind === 'hex' &&
      p.loc.hex === targetHex &&
      (p.tags['moved'] === true || p.tags['motion'] === true),
  );
}

// ---------------------------------------------------------------- Pure Helpers

/** Read the current Air Support extension state (`state.ext[AIR_SUPPORT_EXT]`). */
export function airSupportState(env: QueryEnv): AirSupportState {
  const raw = env.state.ext[AIR_SUPPORT_EXT] as Partial<AirSupportState> | undefined;
  if (!raw) return EMPTY_STATE;
  return {
    aircraft: raw.aircraft ?? {},
    aaFiredThisTurn: raw.aaFiredThisTurn ?? [],
    ...(raw.overcast !== undefined ? { overcast: raw.overcast } : {}),
  };
}

/**
 * Sighting TC DRM for an aircraft attempting to sight `targetHex` (ASLRB E7.3).
 *
 * Base 7 TC modified by:
 * - `+2` if target is concealed
 * - `+1` if target hex is woods, building, orchard, or rubble
 * - `-1` if target is moving (or vehicular/moving), and `-1` if unconcealed in Open Ground
 * - `+1` if weather is Overcast
 */
export function sightingTcDrm(
  env: QueryEnv,
  targetHex: HexId,
  isConcealed: boolean,
  isMoving: boolean,
): number {
  let drm = 0;
  if (isConcealed) drm += 2;
  if (isCoverTerrain(env, targetHex)) drm += 1;
  if (isMoving) drm -= 1;
  if (!isConcealed && isOpenGroundHex(env, targetHex)) drm -= 1;
  if (weatherOf(env).sky === 'overcast' || airSupportState(env).overcast === true) drm += 1;
  return drm;
}

/**
 * Whether an Original Sighting TC DR triggers a Mistaken Attack on a friendly unit (ASLRB E7.31–E7.32).
 * Original DR 12 always triggers a Mistaken Attack (and Recall per E7.31).
 */
export function isMistakenAttack(sightingDr: number, _is1944OrLater = false): boolean {
  return sightingDr >= 12;
}

/**
 * Why `side` cannot execute `air.attack` with `aircraftId` against `targetHex` right now, or `null` (ASLRB E7.2–E7.4).
 */
export function airAttackIllegal(
  env: QueryEnv,
  aircraftId: string,
  targetHex: HexId,
  attackKind: AirAttackKind,
  side: SideId,
): string | null {
  if (env.state.phase !== 'MPh' && env.state.phase !== 'DFPh') {
    return 'Air Support ground attacks are only allowed during the opponent MPh or friendly DFPh (ASLRB E7.4)';
  }
  if (env.state.attacker === side) {
    return 'Air Support may only attack during the opponent MPh or your own DFPh (ASLRB E7.4)';
  }
  if (weatherOf(env).sky === 'fog') {
    return 'Air Support cannot attack a Location in or beneath Fog (ASLRB E7.2)';
  }

  const st = airSupportState(env);
  const ac = st.aircraft[aircraftId];
  if (!ac) return `Unknown aircraft "${aircraftId}"`;
  if (ac.side !== side) return 'Aircraft belongs to the other side';
  if (ac.shotDown) return 'Aircraft has been shot down (ASLRB E7.511)';
  if (ac.recalled) return 'Aircraft has been Recalled (ASLRB E7.24, E7.31)';
  if (ac.attackedTurnStamp === turnStamp(env)) {
    return 'Aircraft has already conducted an attack run this Player Turn (ASLRB E7.4)';
  }

  if (!statics(env).map.hex(targetHex)) {
    return `Target hex "${targetHex}" is not on the map`;
  }

  if (attackKind === 'bomb') {
    if (ac.bombs <= 0) {
      return 'Aircraft has no bombs remaining (ASLRB E7.42)';
    }
  } else if (attackKind === 'point' || attackKind === 'strafing') {
    if (ac.mgDisabled) {
      return 'Aircraft MG is permanently disabled (ASLRB E7.41)';
    }
  } else {
    return `Unknown air attack kind "${String(attackKind)}"`;
  }

  return null;
}

/**
 * Firepower, DRM, target hex count, To Hit range column, and TK profile for an air attack (ASLRB E7.4).
 *
 * - FB MG: 12 FP (1944–45 standard; 4-hex Strafing Run per E7.401 or 2-attack Point Attack per E7.402).
 * - Stuka MG: 4 FP (20mm/7.92mm; Point Attack pins unbroken Infantry in target hex per E7.403).
 * - Bombing Run (E7.42): FB bomb load (24 FP / TK 20, 7-12 TH); Stuka dive-bomb (36 FP / TK 26, 0-6 TH, auto-pin).
 */
export function airAttackFpAndDrm(
  aircraftKind: AircraftKind,
  attackKind: AirAttackKind,
  hasBombs: boolean,
): AirAttackProfile {
  if (attackKind === 'bomb') {
    if (!hasBombs) {
      return {
        fp: 0,
        drm: 0,
        maxHexes: 0,
        attacksOnTarget: 0,
        thRange: '7-12',
        tk: 0,
        stukaPin: false,
        usesBomb: false,
      };
    }
    if (aircraftKind === 'stuka') {
      return {
        fp: 36,
        drm: 0,
        maxHexes: 1,
        attacksOnTarget: 1,
        thRange: '0-6',
        tk: 26,
        stukaPin: true,
        usesBomb: true,
      };
    }
    return {
      fp: 24,
      drm: 0,
      maxHexes: 1,
      attacksOnTarget: 1,
      thRange: '7-12',
      tk: 20,
      stukaPin: false,
      usesBomb: true,
    };
  }

  if (attackKind === 'point') {
    if (aircraftKind === 'stuka') {
      return {
        fp: 4,
        drm: 0,
        maxHexes: 1,
        attacksOnTarget: 2,
        thRange: '0-6',
        tk: 6,
        stukaPin: true,
        usesBomb: false,
      };
    }
    return {
      fp: 12,
      drm: 0,
      maxHexes: 1,
      attacksOnTarget: 2,
      thRange: '0-6',
      tk: 8,
      stukaPin: false,
      usesBomb: false,
    };
  }

  // Strafing Run (E7.401): up to 4 hexes along the Hex Grain
  if (aircraftKind === 'stuka') {
    return {
      fp: 4,
      drm: 0,
      maxHexes: 4,
      attacksOnTarget: 1,
      thRange: '7-12',
      tk: 6,
      stukaPin: false,
      usesBomb: false,
    };
  }
  return {
    fp: 12,
    drm: 0,
    maxHexes: 4,
    attacksOnTarget: 1,
    thRange: '7-12',
    tk: 8,
    stukaPin: false,
    usesBomb: false,
  };
}

/**
 * Why `firerId` cannot conduct Light AA Fire against `aircraftId` right now, or `null` (ASLRB E7.51).
 */
export function aaFireIllegal(
  env: QueryEnv,
  firerId: PieceId,
  aircraftId: string,
  side: SideId,
): string | null {
  if (env.state.phase !== 'MPh' && env.state.phase !== 'DFPh') {
    return 'Light AA fire is only allowed during the MPh or DFPh (ASLRB E7.51)';
  }

  const st = airSupportState(env);
  const ac = st.aircraft[aircraftId];
  if (!ac) return `Unknown aircraft "${aircraftId}"`;
  if (ac.side === side) return 'Cannot fire Light AA at a friendly aircraft (ASLRB E7.51)';
  if (ac.shotDown) return 'Target aircraft has already been shot down (ASLRB E7.511)';
  if (ac.recalled) return 'Target aircraft has already been Recalled (ASLRB E7.511)';

  const firer = env.state.pieces[firerId];
  if (!firer) return `Unknown firer "${firerId}"`;
  if (firer.side !== side) return 'Firer belongs to the other side';
  if (!firerOnBoardAndGoodOrder(env, firer)) {
    return 'Firer must be onboard and Good Order to conduct Light AA fire (ASLRB E7.51)';
  }

  const fp = aaFireFp(env, firerId);
  if (fp <= 0) {
    return 'Firer is not a Light AA-capable weapon (AA Gun with IFE, HMG, or vehicular AAMG/AA MA; ASLRB E7.51)';
  }

  const aaKey = `${turnStamp(env)}:${firerId}:${aircraftId}`;
  if (st.aaFiredThisTurn.includes(aaKey)) {
    return 'This weapon has already fired Light AA at that aircraft this Player Turn (ASLRB E7.51)';
  }

  return null;
}

/**
 * Light AA Fire IFT outcome vs an aircraft (ASLRB E7.511).
 *
 * - KIA / K on the IFT column destroys the aircraft (`'shotDown'`).
 * - MC / NMC / PTC on the IFT column damages / Recalls the aircraft (`'recalled'`).
 * - Otherwise `'noEffect'`.
 */
export function aaFireOutcome(dr: number, fp: number): AaFireOutcomeKind {
  if (fp < 1) return 'noEffect';
  let chosen = IFT_AA_THRESHOLDS[0]!;
  for (const row of IFT_AA_THRESHOLDS) {
    if (row.col <= fp) chosen = row;
  }
  if (dr <= chosen.killMax) return 'shotDown';
  if (dr <= chosen.mcMax) return 'recalled';
  return 'noEffect';
}

// ---------------------------------------------------------------- Module

function reAskAfterAirAction(ctx: Ctx) {
  const top = ctx.state.decisions[ctx.state.decisions.length - 1];
  if (top && top.kind === FIRST_FIRE) {
    const { kind, owner, deadlineClass, data } = top;
    ctx.popDecision();
    ctx.pushDecision({ kind, owner, deadlineClass, data });
    return;
  }
  ctx.popDecision();
  askPhaseOwner(ctx, phaseOwner(ctx));
}

export const aslAirSupportModule: RuleModule = {
  id: 'asl.airSupport',
  ref: 'ASLRB E7',
  summary:
    'Full ASL Air Support (E7): Fighter-Bombers, Stukas, Sighting TC & Mistaken Attack, Point/Strafing/Bombing runs, Stuka siren pin, and Light AA fire.',
  requires: ['sk1.fire', 'sk1.firePhases', 'sk1.morale', 'sk1.movement', 'sk1.weather'],
  install(r) {
    // ---------------------------------------------------------------- Queries
    r.contribute({
      id: 'asl.airSupport.stateQuery',
      query: 'air.state',
      ref: 'ASLRB E7',
      apply: (_v, _ctx, env) => airSupportState(env),
    });

    // ---------------------------------------------------------------- Setup (SSR)
    r.setup({
      id: 'asl.airSupport.setup',
      priority: 5,
      run(ctx) {
        const ssr = statics(ctx).scenario.ssr.find((s) => s.module === AIR_SUPPORT_EXT);
        if (!ssr) return;
        const params = ssr.params as unknown as AirSupportSsrParams;
        const aircraft: Record<string, AircraftRecord> = {};
        for (const raw of params.aircraft ?? []) {
          aircraft[raw.id] = {
            id: raw.id,
            side: raw.side,
            kind: raw.kind,
            bombs: raw.bombs ?? (raw.kind === 'fb' ? 0 : 1),
            ...(raw.year !== undefined ? { year: raw.year } : {}),
            ...(raw.aaDrm !== undefined ? { aaDrm: raw.aaDrm } : {}),
            recalled: raw.recalled ?? false,
            shotDown: raw.shotDown ?? false,
            ...(raw.mgDisabled ? { mgDisabled: true } : {}),
            ...(raw.hex ? { hex: raw.hex } : {}),
          };
        }
        ctx.emit('asl.air.state', {
          aircraft,
          aaFiredThisTurn: [],
          ...(params.overcast !== undefined ? { overcast: params.overcast } : {}),
        });
      },
    });

    // ---------------------------------------------------------------- Events
    r.event<AirSupportState>({
      type: 'asl.air.state',
      apply(d, p) {
        d.ext[AIR_SUPPORT_EXT] = p;
      },
    });

    r.event<AirAttackEvent>({
      type: 'asl.air.attacked',
      apply(d, p) {
        const prev = (d.ext[AIR_SUPPORT_EXT] as Partial<AirSupportState> | undefined) ?? EMPTY_STATE;
        const cur = prev.aircraft?.[p.aircraftId];
        if (!cur) return;
        const stamp = `${d.turn}:${d.attacker}`;
        const updated: AircraftRecord = {
          ...cur,
          bombs: p.bombExpended ? Math.max(0, cur.bombs - 1) : cur.bombs,
          recalled: cur.recalled || p.recalledBySighting,
          ...(p.mgDisabled ? { mgDisabled: true } : {}),
          attackedTurnStamp: stamp,
          hex: p.targetHex,
        };
        d.ext[AIR_SUPPORT_EXT] = {
          aircraft: { ...prev.aircraft, [p.aircraftId]: updated },
          aaFiredThisTurn: prev.aaFiredThisTurn ?? [],
          ...(prev.overcast !== undefined ? { overcast: prev.overcast } : {}),
        };
      },
    });

    r.event<AirAaFireEvent>({
      type: 'asl.air.aaFired',
      apply(d, p) {
        const prev = (d.ext[AIR_SUPPORT_EXT] as Partial<AirSupportState> | undefined) ?? EMPTY_STATE;
        const cur = prev.aircraft?.[p.aircraftId];
        if (!cur) return;
        const aaKey = `${d.turn}:${d.attacker}:${p.firer}:${p.aircraftId}`;
        const updated: AircraftRecord = {
          ...cur,
          recalled: cur.recalled || p.recalled,
          shotDown: cur.shotDown || p.shotDown,
        };
        const aaFiredThisTurn = (prev.aaFiredThisTurn ?? []).includes(aaKey)
          ? (prev.aaFiredThisTurn ?? [])
          : [...(prev.aaFiredThisTurn ?? []), aaKey];
        d.ext[AIR_SUPPORT_EXT] = {
          aircraft: { ...prev.aircraft, [p.aircraftId]: updated },
          aaFiredThisTurn,
          ...(prev.overcast !== undefined ? { overcast: prev.overcast } : {}),
        };
      },
    });

    // ---------------------------------------------------------------- Action: air.attack (E7.3–E7.4)
    r.action<AirAttackAction>({
      type: 'air.attack',
      decisionKinds: [PHASE_DECISION, FIRST_FIRE],
      validate: (env, a) => airAttackIllegal(env, a.aircraftId, a.targetHex, a.attackKind, a.side),
      resolve(ctx, a) {
        const ac = airSupportState(ctx).aircraft[a.aircraftId]!;
        const isConcealed = a.isConcealed ?? defaultConcealedInHex(ctx, a.targetHex, a.side);
        const isMoving = a.isMoving ?? defaultMovingInHex(ctx, a.targetHex, a.side);
        const sDrm = sightingTcDrm(ctx, a.targetHex, isConcealed, isMoving);

        const sRoll = ctx.roll(`Air Support ${ac.id}: Sighting TC on ${a.targetHex}`, 2);
        const mistakenAttack = isMistakenAttack(sRoll.total, (ac.year ?? 1944) >= 1944);
        const recalledBySighting = sRoll.total === 12;
        const sightingPassed = !mistakenAttack && sRoll.total + sDrm <= SIGHTING_TC_BASE;

        const profile = airAttackFpAndDrm(ac.kind, a.attackKind, ac.bombs > 0);
        const dir = a.hexGrainDir ?? 1;
        const attackHexes =
          a.attackKind === 'strafing'
            ? strafingHexes(ctx, a.targetHex, dir, profile.maxHexes)
            : [a.targetHex];

        let attackDr: [number, number] | undefined;
        let mgDisabled = false;
        let bombExpended = false;
        let stukaPinApplied = false;

        if (sightingPassed || mistakenAttack) {
          const aRoll = ctx.roll(
            `Air Support ${ac.id} (${a.attackKind}) on ${a.targetHex}: ${profile.fp} FP`,
            2,
          );
          attackDr = aRoll.dice as [number, number];
          if (!profile.usesBomb && aRoll.total === 12) {
            mgDisabled = true;
          }
          if (profile.usesBomb) {
            bombExpended = true;
          }

          // E7.403: Stuka Point Attack / dive-bombing automatically pins unbroken Infantry in targetHex
          if (profile.stukaPin) {
            for (const u of Object.values(ctx.state.pieces).sort(byId)) {
              const isTargetSide = mistakenAttack ? u.side === a.side : u.side !== a.side;
              if (
                isTargetSide &&
                u.loc.kind === 'hex' &&
                u.loc.hex === a.targetHex &&
                (mmc(ctx, u) || smc(ctx, u)) &&
                !isBroken(u) &&
                !isPinned(u)
              ) {
                setTags(ctx, u.id, { [T.pinned]: true });
                stukaPinApplied = true;
              }
            }
          }

          const column = iftColumn(ctx, profile.fp);
          if (column !== null) {
            for (const hex of attackHexes) {
              const byLoc = new Map<LocId, PieceId[]>();
              for (const u of Object.values(ctx.state.pieces).sort(byId)) {
                const isTargetSide = mistakenAttack ? u.side === a.side : u.side !== a.side;
                if (!isTargetSide || u.loc.kind !== 'hex' || u.loc.hex !== hex) continue;
                if (!(mmc(ctx, u) || smc(ctx, u))) continue;
                const loc = locKey(u.loc);
                byLoc.set(loc, [...(byLoc.get(loc) ?? []), u.id]);
              }
              for (const [loc, units] of [...byLoc].sort(([x], [y]) => (x < y ? -1 : 1))) {
                const targets = units.filter((u) => ctx.state.pieces[u]?.loc.kind === 'hex');
                if (targets.length === 0) continue;
                const attack: FireAttackCtx = {
                  mode: 'final',
                  side: a.side,
                  target: loc,
                  parts: [],
                  targets,
                  hindrance: 0,
                  ...(profile.usesBomb
                    ? { ordnance: { targetType: 'ITT' as const, ch: false, column, indirect: false } }
                    : {}),
                };
                const drmRes = ctx.explain('fire.drm', { attack }, profile.drm);
                ctx.emit('sk1.fire.attack', {
                  attack: { mode: 'final', target: loc, parts: [] },
                  from: [],
                  fp: profile.fp,
                  column,
                  dr: attackDr,
                  drm: drmRes.value,
                  cowered: false,
                  explain: [
                    {
                      id: 'asl.airSupport.attack',
                      label: `Air Support ${ac.kind} (${a.attackKind}): ${column} FP`,
                    },
                  ],
                });
                ctx.proc<ApplyResultFn>(FP.applyResult)(ctx, attack, column, aRoll.total + drmRes.value, {});
                ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
                if (ctx.state.result) break;
              }
              if (ctx.state.result) break;
            }
          }
        }

        ctx.emit('asl.air.attacked', {
          aircraftId: a.aircraftId,
          side: a.side,
          kind: ac.kind,
          targetHex: a.targetHex,
          attackKind: a.attackKind,
          ...(a.hexGrainDir !== undefined ? { hexGrainDir: a.hexGrainDir } : {}),
          sightingDr: sRoll.dice as [number, number],
          sightingTotal: sRoll.total,
          sightingDrm: sDrm,
          sightingPassed,
          mistakenAttack,
          recalledBySighting,
          attackHexes,
          fp: profile.fp,
          drm: profile.drm,
          bombExpended,
          stukaPin: stukaPinApplied || profile.stukaPin,
          ...(attackDr ? { attackDr } : {}),
          ...(mgDisabled ? { mgDisabled: true } : {}),
        });

        reAskAfterAirAction(ctx);
      },
    });

    // ---------------------------------------------------------------- Action: air.aaFire (E7.5)
    r.action<AirAaFireAction>({
      type: 'air.aaFire',
      decisionKinds: [PHASE_DECISION, FIRST_FIRE],
      validate: (env, a) => aaFireIllegal(env, a.firer, a.aircraftId, a.side),
      resolve(ctx, a) {
        const ac = airSupportState(ctx).aircraft[a.aircraftId]!;
        const fp = aaFireFp(ctx, a.firer);
        const drm = ac.aaDrm ?? 0;
        const roll = ctx.roll(`Light AA ${a.firer} vs ${a.aircraftId} (${fp} FP)`, 2);
        const finalDr = roll.total + drm;
        const outcome = aaFireOutcome(finalDr, fp);
        const shotDown = outcome === 'shotDown';
        const recalled = outcome === 'recalled';

        ctx.emit('asl.air.aaFired', {
          firer: a.firer,
          side: a.side,
          aircraftId: a.aircraftId,
          fp,
          dr: roll.dice as [number, number],
          total: roll.total,
          drm,
          finalDr,
          outcome,
          recalled,
          shotDown,
        });

        reAskAfterAirAction(ctx);
      },
    });
  },
};
