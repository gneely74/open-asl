import {
  cubeNeighbors,
  nextU32,
  type Action,
  type Cube,
  type Ctx,
  type HexId,
  type Piece,
  type PieceId,
  type QueryEnv,
  type RngState,
  type RuleModule,
  type SideId,
} from '@asl/engine';
import { byId, otherSide, statics } from '../common/pieces';
import { locKey, type LocId } from '../common/location';
import { PHASE_DECISION, askPhaseOwner } from '../common/turn';
import { FP, iftColumn, type ApplyResultFn, type FireAttackCtx } from '../sk1/fire';
import { phaseOwner } from '../sk1/firePhases';
import { hasLos } from '../sk1/known';
import { P as MP, type FlushFn } from '../sk1/morale';
import { northIndex } from '../sk1/scatterSetup';
import { T, isGoodOrder, mmc, pieceOf, setTags, smc } from '../sk1/status';
import { smoke58Counters, smoke58Markers, type LosTrace } from '../sk1/terrain';
import { isAirBurst } from './mortarsAndGuns';
import { placeWp } from './wp';

/*
 * Full ASL Offboard Artillery — OBA (ASLRB C1.1–C1.7).
 *
 * - **Radio / Field Phone Contact & Maintenance (C1.2, C1.22, C1.23):** Good Order leader Observer
 *   attempts Contact or Maintenance during PFPh or DFPh (`oba.contact`). Radio Contact requires
 *   DR ≤ 7 (configurable via `contactNumber`), Maintenance receives -1 DRM (-2 for 70–82mm mortar OBA).
 *   Field Phone Contact & Maintenance pass on DR ≤ 11 (C1.23). Original 12 malfunctions the radio/phone.
 * - **Battery Access Draw Pile (C1.21, C1.211):** Deterministic draw from the battery's Black/Red chit
 *   deck using the engine's seeded `xoshiro128**` RNG (`nextU32`). Black chit grants Battery Access
 *   (permanently removed from deck unless an extra chit). Red chit denies access and cancels any active
 *   mission for the phase; the 2nd permanent Red chit permanently cancels the OBA module for the scenario.
 *   Extra chit draws (`extraChit: true`, C1.21) are returned to the deck after reveal and do not count
 *   toward permanent 2nd-Red cancellation.
 * - **AR, Spotting Round & Accuracy (C1.3, C1.31, C1.4, C1.62, C1.732):** Placing an AR (`oba.placeAr`)
 *   or Correcting an SR (`oba.correct`, max 6 hexes in LOS / 3 hexes out of LOS) rolls an Accuracy dr
 *   (≤ 2 normal, ≤ 3 on Pre-Registered Hex per C1.732; +2 if out of LOS, or LOS hindrance drm).
 *   Inaccurate rounds drift along a random hex direction (colored die 1–6) and distance (white die 1–6,
 *   halved FRU on Pre-Registered Hex).
 * - **FFE Resolution & Lifecycle (C1.33, C1.34, C1.5, C1.7):** Converting SR → `FFE:1` (`oba.convertFfe`)
 *   and advancing `FFE:1` → `FFE:2` → `FFE:C` → removed (`oba.advanceFfe`) resolves the 7-hex blast area
 *   (`blastHexes`):
 *   - `HE` / `HARASSING` (C1.72): IFT attack at `obaFfeFp` on every unit in the 7-hex blast area,
 *     applying Location TEM or -1 Air Burst in woods (`isAirBurst`).
 *   - `SMOKE` (C1.71): places fresh +3 ⅝" Smoke in all 7 blast hexes.
 *   - `WP` (C1.71): calls `placeWp` in all 7 blast hexes (WP Smoke + WP NMC + WP Flame check).
 * - **Cancellation (C1.35):** `oba.cancel` removes an active SR (keeping Access) or FFE (losing Access).
 */

export const OBA_MODULE = 'oba';
export const OBA_EXT = 'asl.oba';

export type ObaMission = 'HE' | 'SMOKE' | 'WP' | 'HARASSING';
export type FfeStage = 'FFE:1' | 'FFE:2' | 'FFE:C';

export interface ObaModuleConfig {
  id: string;
  side: SideId;
  caliber: number;
  fp: number;
  blackChits: number;
  redChits: number;
  radioType: 'radio' | 'phone';
  /** Optional Radio/Phone Contact DR threshold override (defaults: Radio ≤ 7, Field Phone ≤ 11). */
  contactNumber?: number;
  smoke?: boolean;
  wp?: boolean;
  preRegHex?: HexId;
  observerId?: PieceId;
}

export interface ObaParams {
  modules: ObaModuleConfig[];
  rule?: string;
}

export interface ObaState {
  contact: boolean;
  access: boolean;
  deck: ('black' | 'red')[];
  redDrawn: number;
  cancelled: boolean;
  arHex?: HexId;
  srHex?: HexId;
  ffeHex?: HexId;
  ffeStage?: FfeStage;
  mission?: ObaMission;
  observer?: PieceId;
  actedThisPhase?: boolean;
  /** Phase stamp `${turn}:${attacker}:${phase}` of last contact attempt. */
  contactStamp?: string;
  /** Number of chit draws made from this module's deck (used as deterministic RNG salt). */
  drawCount?: number;
  /** Whether the radio/field phone malfunctioned on an Original 12 (C1.22, C1.24). */
  malfunctioned?: boolean;
}

export type ObaContactAction = Action & { type: 'oba.contact'; moduleId: string; observer: PieceId };
export type ObaAccessAction = Action & { type: 'oba.access'; moduleId: string; extraChit?: boolean };
export type ObaPlaceArAction = Action & { type: 'oba.placeAr'; moduleId: string; hex: HexId; mission: ObaMission };
export type ObaCorrectAction = Action & { type: 'oba.correct'; moduleId: string; hex: HexId };
export type ObaConvertFfeAction = Action & { type: 'oba.convertFfe'; moduleId: string; mission?: ObaMission };
export type ObaAdvanceFfeAction = Action & { type: 'oba.advanceFfe'; moduleId: string };
export type ObaCancelAction = Action & { type: 'oba.cancel'; moduleId: string };

const NO_LOS: LosTrace = { clear: true, hindrance: 0, parts: [] };

const phaseStamp = (env: QueryEnv): string => `${env.state.turn}:${env.state.attacker}:${env.state.phase}`;

const isObaPhase = (env: QueryEnv, side: SideId): boolean =>
  (env.state.phase === 'PFPh' || env.state.phase === 'DFPh') && phaseOwner(env) === side;

/** All OBA module configs declared in `scenario.ssr` under `module: 'oba'`. */
export function obaParams(env: QueryEnv): ObaModuleConfig[] {
  return statics(env)
    .scenario.ssr.filter((s) => s.module === OBA_MODULE && s.params)
    .flatMap((s) => ((s.params as unknown as ObaParams).modules ?? []));
}

/** Look up a single OBA module configuration by id. */
export function obaConfig(env: QueryEnv, moduleId: string): ObaModuleConfig | null {
  return obaParams(env).find((m) => m.id === moduleId) ?? null;
}

/** Initial deck for a configured OBA module: `blackChits` black followed by `redChits` red. */
function initialDeck(cfg: ObaModuleConfig): ('black' | 'red')[] {
  return [
    ...Array.from({ length: Math.max(0, cfg.blackChits) }, () => 'black' as const),
    ...Array.from({ length: Math.max(0, cfg.redChits) }, () => 'red' as const),
  ];
}

/** Runtime state for an OBA module (initialized lazily from its SSR config). */
export function obaState(env: QueryEnv, moduleId: string): ObaState {
  const map = env.state.ext[OBA_EXT] as Record<string, ObaState> | undefined;
  const existing = map?.[moduleId];
  if (existing) return existing;
  const cfg = obaConfig(env, moduleId);
  return {
    contact: false,
    access: false,
    deck: cfg ? initialDeck(cfg) : [],
    redDrawn: 0,
    cancelled: false,
    ...(cfg?.observerId ? { observer: cfg.observerId } : {}),
  };
}

/** Center hex + all adjacent on-map hexes (up to 7 hexes; ASLRB C1.32). */
export function blastHexes(env: QueryEnv, center: HexId): HexId[] {
  const map = statics(env).map;
  const c = map.hex(center);
  if (!c) return [];
  const out: HexId[] = [center];
  for (const n of map.neighbors(center)) {
    if (map.hex(n)) out.push(n);
  }
  return out;
}

/** Effective per-hex FP for an OBA FFE mission (ASLRB C1.5, C1.72). */
export function obaFfeFp(module: Pick<ObaModuleConfig, 'fp'>, mission: ObaMission): number {
  if (mission === 'SMOKE' || mission === 'WP') return 0;
  if (mission === 'HARASSING') return Math.max(1, Math.floor(module.fp / 2));
  return module.fp;
}

/** Step `n` hexes from `from` in card direction `dir` (1 = north, clockwise). */
function stepCube(env: QueryEnv, from: Cube, dir: number, n: number): Cube {
  const idx = (northIndex(env) + dir - 1) % 6;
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

/** Deterministically select a chit index in `[0, deckLen)` using the engine's seeded RNG state. */
function drawChitIndex(rng: RngState, salt: number, deckLen: number): number {
  let cur: RngState = {
    s: [
      (rng.s[0] ^ (Math.imul(salt + 1, 2654435761) >>> 0)) >>> 0,
      (rng.s[1] ^ (Math.imul(salt + 7, 2246822519) >>> 0)) >>> 0,
      rng.s[2],
      rng.s[3],
    ],
    ...(rng.mirror ? { mirror: true } : {}),
  };
  let v = 0;
  for (let i = 0; i < 3; i++) [v, cur] = nextU32(cur);
  return v % deckLen;
}

function setObaState(ctx: Ctx, moduleId: string, state: ObaState) {
  ctx.emit('asl.oba.state', { moduleId, state });
}

function observerLocOf(env: QueryEnv, observerId: PieceId | undefined): LocId | null {
  if (!observerId) return null;
  const p = env.state.pieces[observerId];
  if (!p || p.loc.kind !== 'hex') return null;
  return locKey(p.loc);
}

/** Whether C1.21 requires an extra chit draw: ≥1 non-hidden enemy ground unit in/adjacent to `hex`, none Known to Observer. */
function needsExtraChit(env: QueryEnv, side: SideId, observerId: PieceId | undefined, hex: HexId): boolean {
  const obsLoc = observerLocOf(env, observerId);
  if (!obsLoc) return true;
  const enemy = otherSide(env.state, side);
  const area = new Set(blastHexes(env, hex));
  const enemies = Object.values(env.state.pieces).filter(
    (p) => p.side === enemy && p.loc.kind === 'hex' && area.has(p.loc.hex) && !p.tags['hip'],
  );
  if (enemies.length === 0) return false;
  return !enemies.some((e) => e.loc.kind === 'hex' && hasLos(env, obsLoc, locKey(e.loc)));
}

function drawAccessChit(
  ctx: Ctx,
  cfg: ObaModuleConfig,
  st: ObaState,
  extraChit: boolean,
): { chit: 'black' | 'red'; next: ObaState } {
  const drawCount = st.drawCount ?? 0;
  const idx = drawChitIndex(ctx.state.rng, drawCount, st.deck.length);
  const chit = st.deck[idx]!;
  // C1.211: permanent draws are removed from the pile; extra chits are returned after reveal.
  const deck = extraChit ? [...st.deck] : st.deck.filter((_, i) => i !== idx);
  let next: ObaState;
  if (chit === 'black') {
    next = {
      ...st,
      access: true,
      deck,
      drawCount: drawCount + 1,
    };
  } else {
    const redDrawn = extraChit ? st.redDrawn : st.redDrawn + 1;
    const cancelled = st.cancelled || redDrawn >= 2;
    next = {
      ...st,
      access: false,
      deck,
      redDrawn,
      cancelled,
      actedThisPhase: true,
      drawCount: drawCount + 1,
    };
    delete next.arHex;
    delete next.srHex;
    delete next.ffeHex;
    delete next.ffeStage;
    delete next.mission;
  }
  ctx.emit('asl.oba.access', {
    moduleId: cfg.id,
    side: cfg.side,
    chit,
    extraChit,
    redDrawn: next.redDrawn,
    cancelled: next.cancelled,
    remaining: next.deck.length,
  });
  return { chit, next };
}

// ---------------------------------------------------------------- Legality helpers

/** Why `observer` cannot attempt Radio/Phone Contact or Maintenance for `moduleId` now, or null. */
export function obaContactIllegal(env: QueryEnv, side: SideId, moduleId: string, observer: PieceId): string | null {
  if (!isObaPhase(env, side)) return 'OBA Contact may only be attempted during your PFPh or DFPh (ASLRB C1.2)';
  const cfg = obaConfig(env, moduleId);
  if (!cfg) return `Unknown OBA module "${moduleId}"`;
  if (cfg.side !== side) return 'OBA module belongs to the other side';
  const st = obaState(env, moduleId);
  if (st.cancelled) return 'OBA module is permanently cancelled (ASLRB C1.21)';
  if (st.malfunctioned) return 'Radio/Field Phone is malfunctioned (ASLRB C1.22)';
  if (st.actedThisPhase || st.contactStamp === phaseStamp(env)) return 'Observer has already attempted OBA Contact this phase (ASLRB C1.2)';
  if (cfg.observerId && cfg.observerId !== observer) return 'Observer does not match this OBA module';
  const p = env.state.pieces[observer];
  if (!p || p.side !== side || p.loc.kind !== 'hex') return 'Observer must be a friendly unit on the map';
  if (!smc(env, p) || !isGoodOrder(env, p)) return 'Observer must be a Good Order leader (ASLRB C1.2, C1.6)';
  if (p.tags[T.fire]) return 'Observer has already fired this phase (ASLRB C1.6)';
  return null;
}

/** Why `side` cannot draw a Battery Access chit for `moduleId` now, or null. */
export function obaAccessIllegal(env: QueryEnv, side: SideId, moduleId: string, extraChit = false): string | null {
  if (!isObaPhase(env, side)) return 'Battery Access may only be attempted during your PFPh or DFPh (ASLRB C1.21)';
  const cfg = obaConfig(env, moduleId);
  if (!cfg) return `Unknown OBA module "${moduleId}"`;
  if (cfg.side !== side) return 'OBA module belongs to the other side';
  const st = obaState(env, moduleId);
  if (st.cancelled) return 'OBA module is permanently cancelled (ASLRB C1.21)';
  if (!st.contact) return 'Radio/Phone Contact is required before drawing Battery Access (ASLRB C1.21)';
  if (st.actedThisPhase) return 'OBA module has already completed its actions for this phase';
  if (!extraChit && st.access && st.ffeStage !== 'FFE:C') return 'Battery Access is already established';
  if (st.deck.length === 0) return 'No chits remaining in Battery Access draw pile';
  return null;
}

/** Why `side` cannot place an AR in `hex` with `mission` for `moduleId` now, or null. */
export function obaArIllegal(env: QueryEnv, side: SideId, moduleId: string, hex: HexId, mission: ObaMission): string | null {
  if (!isObaPhase(env, side)) return 'AR may only be placed during your PFPh or DFPh (ASLRB C1.3)';
  const cfg = obaConfig(env, moduleId);
  if (!cfg) return `Unknown OBA module "${moduleId}"`;
  if (cfg.side !== side) return 'OBA module belongs to the other side';
  const st = obaState(env, moduleId);
  if (st.cancelled) return 'OBA module is permanently cancelled (ASLRB C1.21)';
  if (!st.contact) return 'Radio/Phone Contact is required to place an AR (ASLRB C1.3)';
  if (!st.access) return 'Battery Access is required to place an AR (ASLRB C1.3)';
  if (st.actedThisPhase) return 'OBA module has already acted this phase (ASLRB C1.322)';
  if (st.srHex) return 'An active Spotting Round is already onboard; Correct, Convert, or Cancel it first';
  if (st.ffeHex && st.ffeStage !== 'FFE:C') return 'An active FFE is already onboard';
  if (!statics(env).map.hex(hex)) return 'Target hex is not on the map';
  if (mission === 'SMOKE' && !cfg.smoke) return 'This OBA battery does not have Smoke capability (ASLRB C1.71)';
  if (mission === 'WP' && !cfg.wp) return 'This OBA battery does not have WP capability (ASLRB C1.71)';
  return null;
}

/** Why `side` cannot correct the active SR/FFE to `hex` now, or null. */
export function obaCorrectIllegal(env: QueryEnv, side: SideId, moduleId: string, hex: HexId): string | null {
  if (!isObaPhase(env, side)) return 'OBA Correction is only allowed during your PFPh or DFPh (ASLRB C1.4)';
  const cfg = obaConfig(env, moduleId);
  if (!cfg) return `Unknown OBA module "${moduleId}"`;
  if (cfg.side !== side) return 'OBA module belongs to the other side';
  const st = obaState(env, moduleId);
  if (st.cancelled) return 'OBA module is permanently cancelled';
  if (!st.contact || !st.access) return 'Radio Contact and Battery Access are required to Correct (ASLRB C1.4)';
  if (st.actedThisPhase) return 'OBA module has already acted this phase';
  const fromHex = st.srHex ?? (st.ffeStage === 'FFE:1' || st.ffeStage === 'FFE:2' ? st.ffeHex : undefined);
  if (!fromHex) return 'No active SR or FFE:1/2 onboard to Correct';
  const map = statics(env).map;
  if (!map.hex(hex)) return 'Target hex is not on the map';
  const obsLoc = observerLocOf(env, st.observer);
  const seesFrom = obsLoc ? hasLos(env, obsLoc, fromHex) : false;
  const maxDist = seesFrom ? 6 : 3;
  const dist = map.distance(fromHex, hex);
  if (dist > maxDist) return `Correction exceeds maximum distance of ${maxDist} hexes (ASLRB C1.4)`;
  return null;
}

/** Why `side` cannot convert SR / FFE:C to FFE:1 and fire `moduleId` now, or null. */
export function obaFireIllegal(env: QueryEnv, side: SideId, moduleId: string, mission?: ObaMission): string | null {
  if (!isObaPhase(env, side)) return 'OBA FFE may only be resolved during your PFPh or DFPh (ASLRB C1.5)';
  const cfg = obaConfig(env, moduleId);
  if (!cfg) return `Unknown OBA module "${moduleId}"`;
  if (cfg.side !== side) return 'OBA module belongs to the other side';
  const st = obaState(env, moduleId);
  if (st.cancelled) return 'OBA module is permanently cancelled';
  if (!st.contact || !st.access) return 'Radio Contact and Battery Access are required to Convert to FFE (ASLRB C1.33)';
  if (st.actedThisPhase) return 'OBA module has already acted this phase';
  const targetHex = st.srHex ?? (st.ffeStage === 'FFE:C' ? st.ffeHex : undefined);
  if (!targetHex) return 'No Spotting Round or FFE:C onboard to Convert to FFE:1 (ASLRB C1.33)';
  const effectiveMission = mission ?? st.mission ?? 'HE';
  if (effectiveMission === 'SMOKE' && !cfg.smoke) return 'This OBA battery does not have Smoke capability (ASLRB C1.71)';
  if (effectiveMission === 'WP' && !cfg.wp) return 'This OBA battery does not have WP capability (ASLRB C1.71)';
  return null;
}

/** Why `side` cannot advance an active FFE (`FFE:1 -> FFE:2 -> FFE:C -> removed`) now, or null. */
export function obaAdvanceIllegal(env: QueryEnv, side: SideId, moduleId: string): string | null {
  if (!isObaPhase(env, side)) return 'FFE advancement occurs during your PFPh or DFPh (ASLRB C1.5)';
  const cfg = obaConfig(env, moduleId);
  if (!cfg) return `Unknown OBA module "${moduleId}"`;
  if (cfg.side !== side) return 'OBA module belongs to the other side';
  const st = obaState(env, moduleId);
  if (st.cancelled) return 'OBA module is permanently cancelled';
  if (st.actedThisPhase) return 'OBA module has already acted this phase';
  if (!st.ffeHex || !st.ffeStage) return 'No active FFE onboard to advance';
  return null;
}

/** Why `side` cannot cancel an active SR/FFE for `moduleId` now, or null. */
export function obaCancelIllegal(env: QueryEnv, side: SideId, moduleId: string): string | null {
  if (!isObaPhase(env, side)) return 'OBA Cancellation occurs during your PFPh or DFPh (ASLRB C1.35)';
  const cfg = obaConfig(env, moduleId);
  if (!cfg) return `Unknown OBA module "${moduleId}"`;
  if (cfg.side !== side) return 'OBA module belongs to the other side';
  const st = obaState(env, moduleId);
  if (st.cancelled) return 'OBA module is already permanently cancelled';
  if (!st.arHex && !st.srHex && !st.ffeHex) return 'No active AR, SR, or FFE to cancel';
  return null;
}

// ---------------------------------------------------------------- Accuracy & FFE Resolution

function rollAccuracyAndDrift(
  ctx: Ctx,
  cfg: ObaModuleConfig,
  observerId: PieceId | undefined,
  targetHex: HexId,
): { srHex?: HexId; accurate: boolean; accDr: number; accDrm: number; accNeed: number; driftDir?: number; driftDist: number } {
  const isPreReg = cfg.preRegHex === targetHex;
  const obsLoc = observerLocOf(ctx, observerId);
  const los = obsLoc ? ctx.query('los.trace', { from: obsLoc, to: targetHex }, NO_LOS) : { clear: false, hindrance: 0, parts: [] };
  const accNeed = isPreReg ? 3 : 2;
  const accDrm = isPreReg ? 0 : !los.clear ? 2 : los.hindrance;
  const accDr = ctx.roll(`OBA ${cfg.id}: Accuracy dr on ${targetHex} (≤ ${accNeed}, drm +${accDrm})`, 1).total;
  const accurate = accDr + accDrm <= accNeed;
  if (accurate) {
    return { srHex: targetHex, accurate: true, accDr, accDrm, accNeed, driftDist: 0 };
  }
  // C1.31: Extent of Error DR — white die = distance (halved FRU on Pre-Reg per C1.732), colored die = direction (1–6).
  const errRoll = ctx.roll(`OBA ${cfg.id}: Extent of Error DR from ${targetHex}`, 2);
  const rawDist = errRoll.dice[0]!;
  const driftDir = errRoll.dice[1]!;
  const driftDist = isPreReg ? Math.ceil(rawDist / 2) : rawDist;
  const targetCube = statics(ctx).map.hex(targetHex)!.cube;
  const landedCube = stepCube(ctx, targetCube, driftDir, driftDist);
  const srHex = hexAtCube(ctx, landedCube) ?? undefined;
  return { srHex, accurate: false, accDr, accDrm, accNeed, driftDir, driftDist };
}

/** Resolve an OBA FFE blast across its 7-hex blast area (`HE`, `HARASSING`, `SMOKE`, or `WP`). */
function resolveFfeBlast(ctx: Ctx, cfg: ObaModuleConfig, ffeHex: HexId, mission: ObaMission, stage: FfeStage): { hexes: HexId[]; airBurstHexes: HexId[] } {
  const hexes = blastHexes(ctx, ffeHex);
  const airBurstHexes: HexId[] = [];

  if (mission === 'SMOKE') {
    for (const hex of hexes) {
      const m = ctx.state.hexMarkers[hex];
      for (const e of smoke58Markers(hex, m, [...smoke58Counters(m), { kind: 'smoke', dispersed: false, side: cfg.side }])) {
        ctx.emit('hex.marker', e);
      }
      ctx.emit('sk2.smoke.placed', { hex, kind: 'smoke', dispersed: false, side: cfg.side });
    }
    return { hexes, airBurstHexes };
  }

  if (mission === 'WP') {
    for (const hex of hexes) {
      placeWp(ctx, hex, { side: cfg.side });
    }
    return { hexes, airBurstHexes };
  }

  // HE or HARASSING: resolve IFT attack in each blast hex containing Personnel (both sides, ASLRB C1.5).
  const fp = obaFfeFp(cfg, mission);
  const column = iftColumn(ctx, fp);
  if (column === null) return { hexes, airBurstHexes };

  for (const hex of hexes) {
    const byLoc = new Map<LocId, PieceId[]>();
    for (const u of Object.values(ctx.state.pieces).sort(byId)) {
      if (u.loc.kind !== 'hex' || u.loc.hex !== hex || !(mmc(ctx, u) || smc(ctx, u))) continue;
      const loc = locKey(u.loc);
      byLoc.set(loc, [...(byLoc.get(loc) ?? []), u.id]);
    }
    let ift: ReturnType<Ctx['roll']> | undefined;
    for (const [loc, units] of [...byLoc].sort(([a], [b]) => (a < b ? -1 : 1))) {
      const targets = units.filter((u) => ctx.state.pieces[u]?.loc.kind === 'hex');
      if (targets.length === 0) continue;
      if (!ctx.query('fire.indirectLocations', { target: loc }, [loc]).includes(loc)) continue;
      const attack: FireAttackCtx = {
        mode: 'final',
        side: cfg.side,
        target: loc,
        parts: [],
        targets,
        hindrance: 0,
        ordnance: { targetType: 'ATT', ch: false, column, indirect: true },
      };
      if (isAirBurst(ctx, attack) && !airBurstHexes.includes(hex)) {
        airBurstHexes.push(hex);
      }
      const drm = ctx.explain('fire.drm', { attack }, 0);
      ift ??= ctx.roll(`OBA ${cfg.id} (${cfg.caliber}mm ${mission} ${stage}) on ${hex}: ${column} FP`);
      ctx.emit('sk1.fire.attack', {
        attack: { mode: 'final', target: loc, parts: [] },
        from: [],
        fp,
        column,
        dr: ift.dice as [number, number],
        drm: drm.value,
        cowered: false,
        explain: [
          { id: 'asl.oba', label: `OBA ${cfg.caliber}mm (${mission} ${stage}): ${column} FP` },
          ...drm.trace
            .filter((t) => !t.suppressedBy && t.label && t.before !== t.after)
            .map((t) => ({ id: t.id, label: t.label! })),
        ],
      });
      ctx.proc<ApplyResultFn>(FP.applyResult)(ctx, attack, column, ift.total + drm.value, {});
      ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
      if (ctx.state.result) return { hexes, airBurstHexes };
    }
  }
  return { hexes, airBurstHexes };
}

function finishObaAction(ctx: Ctx) {
  ctx.popDecision();
  askPhaseOwner(ctx, phaseOwner(ctx));
}

// ---------------------------------------------------------------- RuleModules

export const obaSsrModule: RuleModule = {
  id: 'ssr.oba',
  ref: 'ASLRB C1',
  summary: 'SSR marker module for Offboard Artillery (OBA) batteries configured in scenario.ssr.',
  install() {},
};

export const aslObaModule: RuleModule = {
  id: 'asl.oba',
  ref: 'ASLRB C1',
  summary: 'Full ASL Offboard Artillery (C1.1–C1.7): Radio/Field Phone Contact, Battery Access draw pile, AR/SR Accuracy & Drift, FFE:1/FFE:2/FFE:C 7-hex blast resolution (HE, Smoke, WP, Harassing Fire, Air Bursts, Pre-Registered Hexes).',
  requires: ['sk1.fire', 'sk1.firePhases', 'sk1.morale', 'sk1.terrain', 'sk2.ordnance', 'asl.wp', 'asl.mortarsAndGuns'],
  install(r) {
    // ---------------------------------------------------------------- Events
    r.event<{ moduleId: string; state: ObaState }>({
      type: 'asl.oba.state',
      apply(d, p) {
        const prev = (d.ext[OBA_EXT] as Record<string, ObaState> | undefined) ?? {};
        d.ext[OBA_EXT] = { ...prev, [p.moduleId]: p.state };
      },
    });
    r.event<{
      moduleId: string;
      side: SideId;
      observer: PieceId;
      maintenance: boolean;
      dr: number;
      dice: [number, number];
      drm: number;
      need: number;
      success: boolean;
      malfunctioned: boolean;
    }>({ type: 'asl.oba.contact', apply() {} });
    r.event<{
      moduleId: string;
      side: SideId;
      chit: 'black' | 'red';
      extraChit: boolean;
      redDrawn: number;
      cancelled: boolean;
      remaining: number;
    }>({ type: 'asl.oba.access', apply() {} });
    r.event<{
      moduleId: string;
      side: SideId;
      arHex: HexId;
      srHex?: HexId;
      mission: ObaMission;
      accurate: boolean;
      accDr: number;
      accDrm: number;
      accNeed: number;
      driftDir?: number;
      driftDist: number;
    }>({ type: 'asl.oba.ar', apply() {} });
    r.event<{
      moduleId: string;
      side: SideId;
      fromHex: HexId;
      arHex: HexId;
      srHex?: HexId;
      accurate: boolean;
      accDr: number;
      accDrm: number;
      accNeed: number;
      driftDir?: number;
      driftDist: number;
    }>({ type: 'asl.oba.correct', apply() {} });
    r.event<{
      moduleId: string;
      side: SideId;
      ffeHex: HexId;
      stage: FfeStage;
      mission: ObaMission;
      hexes: HexId[];
      airBurstHexes: HexId[];
    }>({ type: 'asl.oba.ffe', apply() {} });
    r.event<{ moduleId: string; side: SideId; wasFfe: boolean }>({ type: 'asl.oba.cancelled', apply() {} });

    // ---------------------------------------------------------------- Phase Reset & Observer Good Order Check (C1.61)
    r.on<{ phase: string }>({
      id: 'asl.oba.phaseReset',
      event: 'turn.phaseStarted',
      handler(ctx, ev) {
        if (ev.payload.phase !== 'PFPh' && ev.payload.phase !== 'DFPh') return;
        for (const cfg of obaParams(ctx)) {
          const cur = (ctx.state.ext[OBA_EXT] as Record<string, ObaState> | undefined)?.[cfg.id];
          if (!cur) continue;
          let contact = cur.contact;
          if (contact && cur.observer) {
            const obs = ctx.state.pieces[cur.observer];
            if (!obs || obs.loc.kind !== 'hex' || !isGoodOrder(ctx, obs)) {
              contact = false;
            }
          }
          if (cur.actedThisPhase || contact !== cur.contact) {
            setObaState(ctx, cfg.id, { ...cur, contact, actedThisPhase: false });
          }
        }
      },
    });

    // ---------------------------------------------------------------- Action: oba.contact (C1.2, C1.22, C1.23)
    r.action<ObaContactAction>({
      type: 'oba.contact',
      decisionKinds: [PHASE_DECISION],
      validate: (env, a) => obaContactIllegal(env, a.side, a.moduleId, a.observer),
      legal(env, decision) {
        const side = decision.owner;
        if (!isObaPhase(env, side)) return [];
        const leaders = Object.values(env.state.pieces)
          .filter((p) => p.side === side && p.loc.kind === 'hex' && !!smc(env, p) && isGoodOrder(env, p) && !p.tags[T.fire])
          .sort(byId);
        const out: Omit<ObaContactAction, 'side' | 'decisionId'>[] = [];
        for (const cfg of obaParams(env)) {
          if (cfg.side !== side) continue;
          for (const l of leaders) {
            if (!obaContactIllegal(env, side, cfg.id, l.id)) {
              out.push({ type: 'oba.contact', moduleId: cfg.id, observer: l.id });
            }
          }
        }
        return out;
      },
      resolve(ctx, a) {
        const cfg = obaConfig(ctx, a.moduleId)!;
        const st = obaState(ctx, a.moduleId);
        const maintenance = st.contact;
        const isPhone = cfg.radioType === 'phone';
        const need = cfg.contactNumber ?? (isPhone ? 11 : 7);
        const drm = isPhone ? 0 : maintenance ? (cfg.caliber >= 70 && cfg.caliber <= 82 ? -2 : -1) : 0;
        const roll = ctx.roll(
          `OBA ${cfg.id}: ${isPhone ? 'Field Phone' : 'Radio'} ${maintenance ? 'Maintenance' : 'Contact'} (DR ${drm ? `${drm} ` : ''}≤ ${need})`,
          2,
        );
        const malfunctioned = roll.total === 12;
        const success = !malfunctioned && roll.total + drm <= need;
        const next: ObaState = {
          ...st,
          contact: success,
          observer: a.observer,
          contactStamp: phaseStamp(ctx),
          ...(malfunctioned ? { malfunctioned: true } : {}),
          ...(success ? {} : { actedThisPhase: true }),
        };
        ctx.emit('asl.oba.contact', {
          moduleId: cfg.id,
          side: a.side,
          observer: a.observer,
          maintenance,
          dr: roll.total,
          dice: roll.dice as [number, number],
          drm,
          need,
          success,
          malfunctioned,
        });
        setObaState(ctx, cfg.id, next);
        // C1.6: Observer is marked with Prep Fire (PFPh) or Final Fire (DFPh).
        setTags(ctx, a.observer, { [T.fire]: ctx.state.phase === 'PFPh' ? 'prep' : 'final' });
        finishObaAction(ctx);
      },
    });

    // ---------------------------------------------------------------- Action: oba.access (C1.21)
    r.action<ObaAccessAction>({
      type: 'oba.access',
      decisionKinds: [PHASE_DECISION],
      validate: (env, a) => obaAccessIllegal(env, a.side, a.moduleId, !!a.extraChit),
      legal(env, decision) {
        const side = decision.owner;
        if (!isObaPhase(env, side)) return [];
        const out: Omit<ObaAccessAction, 'side' | 'decisionId'>[] = [];
        for (const cfg of obaParams(env)) {
          if (cfg.side === side && !obaAccessIllegal(env, side, cfg.id, false)) {
            out.push({ type: 'oba.access', moduleId: cfg.id });
          }
        }
        return out;
      },
      resolve(ctx, a) {
        const cfg = obaConfig(ctx, a.moduleId)!;
        const st = obaState(ctx, a.moduleId);
        const { next } = drawAccessChit(ctx, cfg, st, !!a.extraChit);
        setObaState(ctx, cfg.id, next);
        finishObaAction(ctx);
      },
    });

    // ---------------------------------------------------------------- Action: oba.placeAr (C1.3, C1.31, C1.732)
    r.action<ObaPlaceArAction>({
      type: 'oba.placeAr',
      decisionKinds: [PHASE_DECISION],
      validate: (env, a) => obaArIllegal(env, a.side, a.moduleId, a.hex, a.mission),
      resolve(ctx, a) {
        const cfg = obaConfig(ctx, a.moduleId)!;
        let st = obaState(ctx, a.moduleId);
        // C1.21: Extra chit draw if >=1 non-hidden enemy ground unit is in/adjacent to AR and none are Known to Observer.
        if (needsExtraChit(ctx, a.side, st.observer, a.hex) && st.deck.length > 0) {
          const { chit, next } = drawAccessChit(ctx, cfg, st, true);
          st = next;
          if (chit === 'red') {
            setObaState(ctx, cfg.id, st);
            finishObaAction(ctx);
            return;
          }
        }
        const res = rollAccuracyAndDrift(ctx, cfg, st.observer, a.hex);
        const next: ObaState = {
          ...st,
          arHex: a.hex,
          mission: a.mission,
          actedThisPhase: true,
        };
        if (res.srHex) next.srHex = res.srHex;
        else delete next.srHex;
        delete next.ffeHex;
        delete next.ffeStage;

        ctx.emit('asl.oba.ar', {
          moduleId: cfg.id,
          side: a.side,
          arHex: a.hex,
          ...(res.srHex ? { srHex: res.srHex } : {}),
          mission: a.mission,
          accurate: res.accurate,
          accDr: res.accDr,
          accDrm: res.accDrm,
          accNeed: res.accNeed,
          ...(res.driftDir !== undefined ? { driftDir: res.driftDir } : {}),
          driftDist: res.driftDist,
        });
        setObaState(ctx, cfg.id, next);
        finishObaAction(ctx);
      },
    });

    // ---------------------------------------------------------------- Action: oba.correct (C1.4)
    r.action<ObaCorrectAction>({
      type: 'oba.correct',
      decisionKinds: [PHASE_DECISION],
      validate: (env, a) => obaCorrectIllegal(env, a.side, a.moduleId, a.hex),
      resolve(ctx, a) {
        const cfg = obaConfig(ctx, a.moduleId)!;
        const st = obaState(ctx, a.moduleId);
        const fromHex = st.srHex ?? st.ffeHex!;
        const res = rollAccuracyAndDrift(ctx, cfg, st.observer, a.hex);
        const next: ObaState = {
          ...st,
          arHex: a.hex,
          actedThisPhase: true,
        };
        if (st.srHex) {
          if (res.srHex) next.srHex = res.srHex;
          else delete next.srHex;
        } else {
          if (res.srHex) next.ffeHex = res.srHex;
          else {
            delete next.ffeHex;
            delete next.ffeStage;
          }
        }
        ctx.emit('asl.oba.correct', {
          moduleId: cfg.id,
          side: a.side,
          fromHex,
          arHex: a.hex,
          ...(res.srHex ? { srHex: res.srHex } : {}),
          accurate: res.accurate,
          accDr: res.accDr,
          accDrm: res.accDrm,
          accNeed: res.accNeed,
          ...(res.driftDir !== undefined ? { driftDir: res.driftDir } : {}),
          driftDist: res.driftDist,
        });
        setObaState(ctx, cfg.id, next);
        finishObaAction(ctx);
      },
    });

    // ---------------------------------------------------------------- Action: oba.convertFfe (C1.33, C1.5, C1.7)
    r.action<ObaConvertFfeAction>({
      type: 'oba.convertFfe',
      decisionKinds: [PHASE_DECISION],
      validate: (env, a) => obaFireIllegal(env, a.side, a.moduleId, a.mission),
      legal(env, decision) {
        const side = decision.owner;
        if (!isObaPhase(env, side)) return [];
        const out: Omit<ObaConvertFfeAction, 'side' | 'decisionId'>[] = [];
        for (const cfg of obaParams(env)) {
          if (cfg.side === side && !obaFireIllegal(env, side, cfg.id)) {
            out.push({ type: 'oba.convertFfe', moduleId: cfg.id });
          }
        }
        return out;
      },
      resolve(ctx, a) {
        const cfg = obaConfig(ctx, a.moduleId)!;
        const st = obaState(ctx, a.moduleId);
        const ffeHex = (st.srHex ?? st.ffeHex)!;
        const mission: ObaMission = a.mission ?? st.mission ?? 'HE';
        const next: ObaState = {
          ...st,
          ffeHex,
          ffeStage: 'FFE:1',
          mission,
          actedThisPhase: true,
        };
        delete next.srHex;
        delete next.arHex;
        setObaState(ctx, cfg.id, next);
        const { hexes, airBurstHexes } = resolveFfeBlast(ctx, cfg, ffeHex, mission, 'FFE:1');
        ctx.emit('asl.oba.ffe', {
          moduleId: cfg.id,
          side: a.side,
          ffeHex,
          stage: 'FFE:1',
          mission,
          hexes,
          airBurstHexes,
        });
        if (!ctx.state.result) finishObaAction(ctx);
      },
    });

    // ---------------------------------------------------------------- Action: oba.advanceFfe (C1.5, C1.34)
    r.action<ObaAdvanceFfeAction>({
      type: 'oba.advanceFfe',
      decisionKinds: [PHASE_DECISION],
      validate: (env, a) => obaAdvanceIllegal(env, a.side, a.moduleId),
      legal(env, decision) {
        const side = decision.owner;
        if (!isObaPhase(env, side)) return [];
        const out: Omit<ObaAdvanceFfeAction, 'side' | 'decisionId'>[] = [];
        for (const cfg of obaParams(env)) {
          if (cfg.side === side && !obaAdvanceIllegal(env, side, cfg.id)) {
            out.push({ type: 'oba.advanceFfe', moduleId: cfg.id });
          }
        }
        return out;
      },
      resolve(ctx, a) {
        const cfg = obaConfig(ctx, a.moduleId)!;
        const st = obaState(ctx, a.moduleId);
        const ffeHex = st.ffeHex!;
        const mission: ObaMission = st.mission ?? 'HE';

        if (st.ffeStage === 'FFE:1') {
          const next: ObaState = { ...st, ffeStage: 'FFE:2', actedThisPhase: true };
          setObaState(ctx, cfg.id, next);
          const { hexes, airBurstHexes } = resolveFfeBlast(ctx, cfg, ffeHex, mission, 'FFE:2');
          ctx.emit('asl.oba.ffe', {
            moduleId: cfg.id,
            side: a.side,
            ffeHex,
            stage: 'FFE:2',
            mission,
            hexes,
            airBurstHexes,
          });
          if (!ctx.state.result) finishObaAction(ctx);
          return;
        }

        if (st.ffeStage === 'FFE:2') {
          const next: ObaState = { ...st, ffeStage: 'FFE:C', actedThisPhase: true };
          setObaState(ctx, cfg.id, next);
          ctx.emit('asl.oba.ffe', {
            moduleId: cfg.id,
            side: a.side,
            ffeHex,
            stage: 'FFE:C',
            mission,
            hexes: blastHexes(ctx, ffeHex),
            airBurstHexes: [],
          });
          finishObaAction(ctx);
          return;
        }

        // FFE:C -> removed; Battery Access is lost until next draw (ASLRB C1.21, C1.34).
        const next: ObaState = { ...st, access: false, actedThisPhase: true };
        delete next.ffeHex;
        delete next.ffeStage;
        delete next.mission;
        delete next.arHex;
        setObaState(ctx, cfg.id, next);
        ctx.emit('asl.oba.cancelled', { moduleId: cfg.id, side: a.side, wasFfe: true });
        finishObaAction(ctx);
      },
    });

    // ---------------------------------------------------------------- Action: oba.cancel (C1.35)
    r.action<ObaCancelAction>({
      type: 'oba.cancel',
      decisionKinds: [PHASE_DECISION],
      validate: (env, a) => obaCancelIllegal(env, a.side, a.moduleId),
      legal(env, decision) {
        const side = decision.owner;
        if (!isObaPhase(env, side)) return [];
        const out: Omit<ObaCancelAction, 'side' | 'decisionId'>[] = [];
        for (const cfg of obaParams(env)) {
          if (cfg.side === side && !obaCancelIllegal(env, side, cfg.id)) {
            out.push({ type: 'oba.cancel', moduleId: cfg.id });
          }
        }
        return out;
      },
      resolve(ctx, a) {
        const cfg = obaConfig(ctx, a.moduleId)!;
        const st = obaState(ctx, a.moduleId);
        const wasFfe = !!st.ffeHex;
        const next: ObaState = {
          ...st,
          // C1.35: Cancelling a FFE:1/2 loses Battery Access; cancelling a SR keeps Access.
          access: wasFfe ? false : st.access,
        };
        delete next.arHex;
        delete next.srHex;
        delete next.ffeHex;
        delete next.ffeStage;
        delete next.mission;
        setObaState(ctx, cfg.id, next);
        ctx.emit('asl.oba.cancelled', { moduleId: cfg.id, side: a.side, wasFfe });
        finishObaAction(ctx);
      },
    });
  },
};
