import type { HexId, PieceId, QueryEnv, RuleModule } from '@asl/engine';
import { hexOfLoc } from '../common/location';
import { isVehicleDef, statics } from '../common/pieces';
import { hasFeature } from '../sk1/terrain';
import { moverDef } from '../sk3/status';

/*
 * Full ASL Chapter G — PTO Terrain & Tropical Climatic Conditions
 * (ASLRB G.1, G2 Jungle, G3 Bamboo, G4 Palm Trees, G5 Huts, G6 Kunai, G7 Swamp,
 *  G8 Rice Paddies, G9 Panjis, G10 Animal Pack, G16 Tropical Climatic Conditions).
 *
 * - G2 Jungle: Light Jungle (+1 TEM, 2 MF, 2-level obstacle, bypass allowed) and
 *   Dense Jungle (+2 TEM, -1 vs Air Bursts, 2 MF, 2-level inherent obstacle, no bypass,
 *   +2 Bog DRM, 2 SE stacking, no multi-hex FG).
 * - G3 Bamboo: +1 TEM (-1 vs DC/HE/Bombardment), all MF (Minimum Move / Advance vs
 *   Difficult Terrain, CX), 1-level inherent obstacle, concealment terrain, 2 SE stacking.
 * - G4 Palm Trees: always in-season orchard (+1 inherent LOS hindrance, obstacle between
 *   levels, 1 MF, 1 MP, concealment terrain, AFV Riders allowed).
 * - G5 Huts: +1 TEM, 1-level +1 LOS hindrance (never an obstacle), 2 MF, collapses on
 *   DC/HE KIA, AFV/glider entry or CA change, or Blaze (Collapsed Hut: 0 TEM, normal +1 hindrance).
 * - G6 Kunai: treated as brush (2 MF, +1 hindrance, concealment terrain, no multi-hex FG).
 * - G7 Swamp: treated as non-flooded marsh (4 MF / CX, +1 TEM, -1 vs Air Bursts, 2-level
 *   obstacle, impassable to non-amphibious vehicles, accessible adjacent hexes <= level are Bog).
 * - G8 Rice Paddies: Dry/In-Season, Drained (Open Ground interior, 1 MF/MP), and Irrigated
 *   (mud interior, 3 MF / 4 MP tracked, +1 mud TEM, Bog); Bank hexside grants +1 TEM / Hull Down
 *   to units IN the paddy against direct fire across a bank hexside.
 * - G9 Panjis: Covered hexsides trigger a 1 FP IFT attack / Panji NMC (+1 MF) upon entry
 *   unless bypassed, cleared, or entered via trench/subterranean passage.
 * - G10 Animal Pack: Mule/horse pack transport in PTO terrain and (Un)Packing period
 *   calculation (12 - M# + 1 if non-MTR, minimum 1 Game Turn; doubled at Night).
 * - G16 Tropical Climate & G.1 PTO Terrain Transformation: Woods -> Jungle, Brush -> Bamboo,
 *   Grain -> Kunai, Orchards -> Palm Trees, Marsh adjacent to Jungle -> Swamp, multi-building
 *   wooden Single-Story Houses -> Huts; Heavy Rain / Monsoon weather table (G16.2).
 */

export const PTO_TERRAIN_EXT = 'asl.ptoTerrain';

export type PtoTerrainKind =
  | 'lightJungle'
  | 'denseJungle'
  | 'bamboo'
  | 'palmTrees'
  | 'hut'
  | 'kunai'
  | 'swamp'
  | 'ricePaddyDry'
  | 'ricePaddyIrrigated'
  | 'ricePaddyDrained'
  | 'panji';

export type RicePaddyState = 'dry' | 'irrigated' | 'drained' | 'inSeason';

export type TropicalWeatherKind =
  | 'heavyRainMud'
  | 'heavyRain'
  | 'mudOvercast'
  | 'mud'
  | 'overcast'
  | 'clearGusty'
  | 'clear';

export interface PtoTerrainInfo {
  kind: PtoTerrainKind;
  tem: number;
  hindrance: number;
  mfCost: number;
  mpCost: number;
  bogCheck: boolean;
  concealmentTerrain: boolean;
  blocksLos: boolean;
  height?: number;
  inherent?: boolean;
  bypassAllowed?: boolean;
  airBurstTem?: number;
  heTem?: number;
  cxOnEntry?: boolean;
  allMf?: boolean;
  bogDrm?: number;
  collapsed?: boolean;
  impassableToNonAmphibVehicles?: boolean;
  bankTem?: number;
  hullDownEligible?: boolean;
  ricePaddyState?: RicePaddyState;
  panjiAttackFp?: number;
  panjiExtraMf?: number;
  noMultiHexFg?: boolean;
  stackingSeLimit?: number;
  kindlingNumber?: number;
  spreadNumber?: number;
}

export interface PanjiAttackEvent {
  unit?: PieceId;
  hex: HexId;
  hexside: number;
  fp: number;
  extraMf: number;
  panjiMc?: boolean;
  result?: string;
}

export interface PanjiAttackCheckResult {
  triggered: boolean;
  coveredHexside: boolean;
  fp: number;
  extraMf: number;
  panjiMc: boolean;
  reason?: string;
}

export interface AnimalPackState {
  animal: 'mule' | 'horse';
  loadedGunId?: PieceId;
  packTi?: boolean;
  turnsRemaining?: number;
}

export interface AnimalPackInfo {
  isAnimalPack: boolean;
  animal: 'mule' | 'horse' | null;
  loadedGunId: PieceId | null;
  packTi: boolean;
  turnsRemaining: number;
  stackingSe: number;
}

export interface TropicalWeatherResult {
  weather: TropicalWeatherKind;
  heavyRain: boolean;
  mud: boolean;
  overcast: boolean;
  gusts: boolean;
  streamsFlooded: boolean;
  streamsDeep: boolean;
}

export interface PtoTerrainState {
  /** Whether G.1 / G16.1 PTO Terrain transformation is active for the scenario. */
  isPto: boolean;
  /** Default jungle density when woods transform to jungle (G2.1: Dense unless specified Light). */
  jungleType: 'light' | 'dense';
  /** Scenario-wide Rice Paddy state override (G8.1). */
  ricePaddyState?: RicePaddyState;
  /** Per-hex Rice Paddy state overrides (G8.1). */
  ricePaddyStateByHex: Record<HexId, RicePaddyState>;
  /** Hut hexes that have Collapsed (G5.5). */
  collapsedHuts: HexId[];
  /** Covered Panji hexsides (0–5) indexed by hex (G9.3). */
  panjiHexsides: Record<HexId, number[]>;
  /** Hexes whose Panji counters have been cleared. */
  clearedPanjis: HexId[];
  /** Recorded Panji entry attacks (G9.3–G9.4). */
  panjiAttacks: PanjiAttackEvent[];
  /** Active Animal Pack unit states (G10). */
  animalPacks: Record<PieceId, AnimalPackState>;
  /** Active Tropical Climatic Weather (G16.2). */
  tropicalWeather?: TropicalWeatherKind;
  /** Whether Heavy Rain / Monsoon is currently falling (G16.2). */
  heavyRain?: boolean;
  monsoon?: boolean;
}

export interface HutCollapseCheckOpts {
  attackKind: 'dc' | 'he' | 'afvEntry' | 'afvCaChange' | 'blaze' | 'smallArms';
  isKia?: boolean;
  vehicleTargetType?: boolean;
  collateralOrResidual?: boolean;
  isDozer?: boolean;
}

export interface HutCollapseCheckResult {
  collapses: boolean;
  ptcRequired: boolean;
  ptcMorale: number;
}

declare module '@asl/engine' {
  interface QueryCatalog {
    /** Full ASL Chapter G PTO terrain descriptor for a hex (ASLRB G2–G9, G16). */
    'pto.terrainInfo': { ctx: { hex: HexId }; value: PtoTerrainInfo | null };
    /** Rice Paddy Bank TEM (+1 when inside Irrigated/Drained paddy, else 0; ASLRB G8.2–G8.3). */
    'pto.ricePaddyBankTem': { ctx: { hex: HexId; inPaddy: boolean }; value: number };
    /** Panji hexside entry attack check (ASLRB G9.2–G9.4). */
    'pto.panjiAttackCheck': { ctx: { hex: HexId; hexside: number }; value: PanjiAttackCheckResult };
  }
}

const EMPTY_STATE: PtoTerrainState = {
  isPto: false,
  jungleType: 'dense',
  ricePaddyStateByHex: {},
  collapsedHuts: [],
  panjiHexsides: {},
  clearedPanjis: [],
  panjiAttacks: [],
  animalPacks: {},
};

/** Read the current PTO Terrain extension state. */
export function ptoTerrainState(env: QueryEnv): PtoTerrainState {
  const raw = env.state.ext[PTO_TERRAIN_EXT] as Partial<PtoTerrainState> | undefined;
  if (!raw) return EMPTY_STATE;
  return {
    isPto: raw.isPto ?? false,
    jungleType: raw.jungleType ?? 'dense',
    ricePaddyState: raw.ricePaddyState,
    ricePaddyStateByHex: raw.ricePaddyStateByHex ?? {},
    collapsedHuts: raw.collapsedHuts ?? [],
    panjiHexsides: raw.panjiHexsides ?? {},
    clearedPanjis: raw.clearedPanjis ?? [],
    panjiAttacks: raw.panjiAttacks ?? [],
    animalPacks: raw.animalPacks ?? {},
    tropicalWeather: raw.tropicalWeather,
    heavyRain: raw.heavyRain,
    monsoon: raw.monsoon,
  };
}

/** True if PTO Terrain (G.1 / G16.1) is active via extension state or scenario SSR. */
export function isPtoTerrainActive(env: QueryEnv): boolean {
  const st = ptoTerrainState(env);
  if (st.isPto) return true;
  const ssrs = statics(env).scenario.ssr ?? [];
  return ssrs.some(
    (s) => s.module === 'pto-terrain' || s.module === 'pto' || s.module === 'asl.ptoTerrain' || s.module === 'tropical',
  );
}

// ---------------------------------------------------------------------------
// G.1 / G16.1 — PTO Terrain Transformation
// ---------------------------------------------------------------------------

/**
 * Transform a base temperate terrain id under G.1 / G16.1 PTO Terrain rules.
 * - Woods -> Light Jungle (or Dense Jungle when `opts.jungleType === 'dense'`)
 * - Brush -> Bamboo
 * - Grain -> Kunai
 * - Orchards -> Palm Trees
 * - Marsh -> Swamp (when adjacent to jungle or by default in PTO)
 * - Wooden Single-Story House (with >=2 separate buildings) -> Hut
 */
export function ptoTerrainTransform(
  baseTerrain: string,
  isPto: boolean,
  opts: {
    jungleType?: 'light' | 'dense';
    adjacentToJungle?: boolean;
    multiSeparateWoodBuildings?: boolean;
  } = {},
): PtoTerrainKind | string {
  if (!isPto) return baseTerrain;
  const norm = baseTerrain.toLowerCase();
  if (norm === 'woods') {
    return opts.jungleType === 'dense' ? 'denseJungle' : 'lightJungle';
  }
  if (norm === 'brush') return 'bamboo';
  if (norm === 'grain') return 'kunai';
  if (norm === 'orchard' || norm === 'orchards') return 'palmTrees';
  if (norm === 'marsh' && opts.adjacentToJungle !== false) return 'swamp';
  if (norm === 'building-wood' && opts.multiSeparateWoodBuildings) return 'hut';
  return baseTerrain;
}

// ---------------------------------------------------------------------------
// G2–G9 — Unified PTO Terrain Descriptor (`ptoTerrainInfo`)
// ---------------------------------------------------------------------------

const descriptorForKind = (kind: PtoTerrainKind, collapsed = false): PtoTerrainInfo => {
  switch (kind) {
    case 'lightJungle':
      // ASLRB G2.1: Light Jungle — treated as woods (+1 TEM, -1 vs Air Bursts), 2 MF, 2-level obstacle, bypass allowed
      return {
        kind: 'lightJungle',
        tem: 1,
        hindrance: 0,
        mfCost: 2,
        mpCost: 4,
        bogCheck: true,
        concealmentTerrain: true,
        blocksLos: true,
        height: 2,
        inherent: false,
        bypassAllowed: true,
        airBurstTem: -1,
      };
    case 'denseJungle':
      // ASLRB G2.2: Dense Jungle — +2 TEM (-1 vs Air Bursts), 2 MF, 2-level inherent obstacle, no bypass, +2 Bog DRM
      return {
        kind: 'denseJungle',
        tem: 2,
        hindrance: 0,
        mfCost: 2,
        mpCost: 4,
        bogCheck: true,
        concealmentTerrain: true,
        blocksLos: true,
        height: 2,
        inherent: true,
        bypassAllowed: false,
        airBurstTem: -1,
        bogDrm: 2,
        noMultiHexFg: true,
        stackingSeLimit: 2,
      };
    case 'bamboo':
      // ASLRB G3: Bamboo — +1 TEM (-1 vs DC/HE/Bombardment), all MF (Minimum Move / CX), 1-level inherent obstacle
      return {
        kind: 'bamboo',
        tem: 1,
        hindrance: 0,
        mfCost: Infinity,
        mpCost: Infinity,
        bogCheck: true,
        concealmentTerrain: true,
        blocksLos: true,
        height: 1,
        inherent: true,
        bypassAllowed: false,
        heTem: -1,
        cxOnEntry: true,
        allMf: true,
        noMultiHexFg: true,
        stackingSeLimit: 2,
        kindlingNumber: 10,
        spreadNumber: 10,
      };
    case 'palmTrees':
      // ASLRB G4: Palm Trees — always in-season orchard (+1 inherent LOS hindrance, 1 MF, 1 MP, concealment)
      return {
        kind: 'palmTrees',
        tem: 0,
        hindrance: 1,
        mfCost: 1,
        mpCost: 1,
        bogCheck: false,
        concealmentTerrain: true,
        blocksLos: false,
        inherent: true,
        kindlingNumber: 11,
        spreadNumber: 11,
      };
    case 'hut':
      // ASLRB G5: Hut — +1 TEM (0 if Collapsed), +1 LOS hindrance (never obstacle), 2 MF, collapses on KIA/AFV/Blaze
      return {
        kind: 'hut',
        tem: collapsed ? 0 : 1,
        hindrance: 1,
        mfCost: 2,
        mpCost: 2,
        bogCheck: collapsed,
        concealmentTerrain: true,
        blocksLos: false,
        height: collapsed ? 0 : 1,
        collapsed,
        kindlingNumber: 6,
        spreadNumber: 7,
      };
    case 'kunai':
      // ASLRB G6: Kunai — treated as brush (2 MF, +1 hindrance, concealment terrain, no multi-hex FG)
      return {
        kind: 'kunai',
        tem: 0,
        hindrance: 1,
        mfCost: 2,
        mpCost: 2,
        bogCheck: false,
        concealmentTerrain: true,
        blocksLos: false,
        noMultiHexFg: true,
        kindlingNumber: 9,
        spreadNumber: 8,
      };
    case 'swamp':
      // ASLRB G7: Swamp — +1 TEM (-1 vs Air Bursts), 4 MF / CX, impassable to non-amphibious vehicles, 2-level obstacle, Bog
      return {
        kind: 'swamp',
        tem: 1,
        hindrance: 0,
        mfCost: 4,
        mpCost: Infinity,
        bogCheck: true,
        concealmentTerrain: true,
        blocksLos: true,
        height: 2,
        airBurstTem: -1,
        cxOnEntry: true,
        impassableToNonAmphibVehicles: true,
        noMultiHexFg: true,
      };
    case 'ricePaddyDry':
      // ASLRB G8: Dry / In-Season Rice Paddy — 1.5 MF (grain), +1 hindrance, Bank +1 TEM / Hull Down
      return {
        kind: 'ricePaddyDry',
        tem: 0,
        hindrance: 1,
        mfCost: 1.5,
        mpCost: 2,
        bogCheck: false,
        concealmentTerrain: true,
        blocksLos: false,
        bankTem: 1,
        hullDownEligible: true,
        ricePaddyState: 'dry',
      };
    case 'ricePaddyDrained':
      // ASLRB G8.11: Drained Rice Paddy — Open Ground interior (1 MF, 1 MP), Bank +1 TEM / Hull Down
      return {
        kind: 'ricePaddyDrained',
        tem: 0,
        hindrance: 0,
        mfCost: 1,
        mpCost: 1,
        bogCheck: false,
        concealmentTerrain: false,
        blocksLos: false,
        bankTem: 1,
        hullDownEligible: true,
        ricePaddyState: 'drained',
      };
    case 'ricePaddyIrrigated':
      // ASLRB G8.12 / G8.2 / G8.5: Irrigated Rice Paddy — mud interior (2x mud = 3 MF, 4 MP tracked), +1 mud TEM, Bog, Bank +1 TEM / Hull Down
      return {
        kind: 'ricePaddyIrrigated',
        tem: 1,
        hindrance: 0,
        mfCost: 3,
        mpCost: 4,
        bogCheck: true,
        concealmentTerrain: false,
        blocksLos: false,
        bankTem: 1,
        hullDownEligible: true,
        ricePaddyState: 'irrigated',
      };
    case 'panji':
      // ASLRB G9: Panji — 0 TEM, 0 hindrance, 1 FP attack / Panji NMC and +1 MF on Covered hexside entry
      return {
        kind: 'panji',
        tem: 0,
        hindrance: 0,
        mfCost: 1,
        mpCost: 1,
        bogCheck: false,
        concealmentTerrain: false,
        blocksLos: false,
        panjiAttackFp: 1,
        panjiExtraMf: 1,
      };
  }
};

function resolveRicePaddyKind(env: QueryEnv, hex: HexId, rawTerrain: string): PtoTerrainKind | null {
  const st = ptoTerrainState(env);
  const perHex = st.ricePaddyStateByHex[hex];
  if (perHex === 'irrigated') return 'ricePaddyIrrigated';
  if (perHex === 'drained') return 'ricePaddyDrained';
  if (perHex === 'dry' || perHex === 'inSeason') return 'ricePaddyDry';

  if (rawTerrain === 'ricePaddyIrrigated' || rawTerrain === 'rice-paddy-irrigated' || hasFeature(env, hex, 'rice-paddy:irrigated')) {
    return 'ricePaddyIrrigated';
  }
  if (rawTerrain === 'ricePaddyDrained' || rawTerrain === 'rice-paddy-drained' || hasFeature(env, hex, 'rice-paddy:drained')) {
    return 'ricePaddyDrained';
  }
  if (
    rawTerrain === 'ricePaddyDry' ||
    rawTerrain === 'rice-paddy-dry' ||
    rawTerrain === 'rice-paddy-in-season' ||
    hasFeature(env, hex, 'rice-paddy:dry') ||
    hasFeature(env, hex, 'rice-paddy:in-season')
  ) {
    return 'ricePaddyDry';
  }

  if (rawTerrain === 'rice-paddy' || hasFeature(env, hex, 'rice-paddy')) {
    const sc = st.ricePaddyState;
    if (sc === 'irrigated') return 'ricePaddyIrrigated';
    if (sc === 'drained') return 'ricePaddyDrained';
    return 'ricePaddyDry';
  }
  return null;
}

/**
 * Inspect `hex` and return its Chapter G PTO terrain descriptor (G2–G9, G16),
 * or `null` if the hex is not PTO terrain.
 */
export function ptoTerrainInfo(env: QueryEnv, hex: HexId): PtoTerrainInfo | null {
  const hId = hexOfLoc(hex);
  const h = statics(env).map.hex(hId);
  const st = ptoTerrainState(env);
  const raw = h?.terrain ?? 'open';

  // Explicit Rice Paddies (G8)
  const paddyKind = resolveRicePaddyKind(env, hId, raw);
  if (paddyKind) return descriptorForKind(paddyKind);

  // Explicit Swamp (G7)
  if (raw === 'swamp' || hasFeature(env, hId, 'swamp')) {
    return descriptorForKind('swamp');
  }

  // Explicit Dense / Light Jungle (G2)
  if (raw === 'denseJungle' || raw === 'dense-jungle' || raw === 'jungle' || hasFeature(env, hId, 'dense-jungle')) {
    return descriptorForKind('denseJungle');
  }
  if (raw === 'lightJungle' || raw === 'light-jungle' || raw === 'jungle-light' || hasFeature(env, hId, 'light-jungle')) {
    return descriptorForKind('lightJungle');
  }

  // Explicit Bamboo (G3)
  if (raw === 'bamboo' || hasFeature(env, hId, 'bamboo')) {
    return descriptorForKind('bamboo');
  }

  // Explicit Palm Trees (G4)
  if (raw === 'palmTrees' || raw === 'palm-trees' || raw === 'palm' || hasFeature(env, hId, 'palm-trees')) {
    return descriptorForKind('palmTrees');
  }

  // Explicit Huts (G5)
  if (raw === 'hut' || raw === 'hut-collapsed' || hasFeature(env, hId, 'hut')) {
    const collapsed =
      raw === 'hut-collapsed' ||
      hasFeature(env, hId, 'hut:collapsed') ||
      st.collapsedHuts.includes(hId) ||
      Boolean(env.state.hexMarkers?.[hId]?.['collapsedHut']);
    return descriptorForKind('hut', collapsed);
  }

  // Explicit Kunai (G6)
  if (raw === 'kunai' || hasFeature(env, hId, 'kunai')) {
    return descriptorForKind('kunai');
  }

  // Explicit Panjis (G9) — checked after underlying terrain if panji is the primary terrain or feature on open ground
  if (
    raw === 'panji' ||
    hasFeature(env, hId, 'panji') ||
    (st.panjiHexsides[hId] && st.panjiHexsides[hId].length > 0 && !st.clearedPanjis.includes(hId))
  ) {
    if (raw === 'panji' || raw === 'open') {
      return descriptorForKind('panji');
    }
  }

  // G.1 / G16.1 automatic PTO Terrain transformation when PTO is active
  if (isPtoTerrainActive(env)) {
    const transformed = ptoTerrainTransform(raw, true, {
      jungleType: st.jungleType,
      multiSeparateWoodBuildings: hasFeature(env, hId, 'hut-cluster'),
    });
    if (
      transformed === 'lightJungle' ||
      transformed === 'denseJungle' ||
      transformed === 'bamboo' ||
      transformed === 'palmTrees' ||
      transformed === 'hut' ||
      transformed === 'kunai' ||
      transformed === 'swamp'
    ) {
      const collapsed =
        transformed === 'hut' &&
        (st.collapsedHuts.includes(hId) || Boolean(env.state.hexMarkers?.[hId]?.['collapsedHut']));
      return descriptorForKind(transformed, collapsed);
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// G5.5 — Hut Collapse Check
// ---------------------------------------------------------------------------

/**
 * Determine whether an attack or vehicular event causes a non-Collapsed Hut to Collapse (ASLRB G5.5).
 * Every Infantry occupant (and Inherent crew of an entering/CA-changing AFV, exc. Dozer) must take
 * a Collapse PTC at Morale Level 8.
 */
export function hutCollapseCheck(opts: HutCollapseCheckOpts): HutCollapseCheckResult {
  if (opts.attackKind === 'blaze') {
    return { collapses: true, ptcRequired: true, ptcMorale: 8 };
  }
  if (opts.attackKind === 'afvEntry' || opts.attackKind === 'afvCaChange') {
    return { collapses: true, ptcRequired: !opts.isDozer, ptcMorale: 8 };
  }
  if ((opts.attackKind === 'dc' || opts.attackKind === 'he') && opts.isKia) {
    if (opts.collateralOrResidual || opts.vehicleTargetType) {
      return { collapses: false, ptcRequired: false, ptcMorale: 8 };
    }
    return { collapses: true, ptcRequired: true, ptcMorale: 8 };
  }
  return { collapses: false, ptcRequired: false, ptcMorale: 8 };
}

// ---------------------------------------------------------------------------
// G7.3 — Swamp Vehicle Entry Legality
// ---------------------------------------------------------------------------

/**
 * ASLRB G7.3: Swamp is impassable to all non-amphibious vehicles.
 * Returns a blocking reason string if entry is illegal, or `null` if permitted.
 */
export function swampEntryIllegal(env: QueryEnv, hex: HexId, vehicleId: PieceId): string | null {
  const info = ptoTerrainInfo(env, hex);
  if (!info || info.kind !== 'swamp') return null;
  const p = env.state.pieces[vehicleId];
  if (!p) return null;
  const v = moverDef(env, p);
  if (!v) return null;
  const isAmphib = isVehicleDef(v) && Boolean((v as { amphibious?: boolean }).amphibious);
  if (isAmphib) return null;
  return 'Swamp is impassable to non-amphibious vehicles (ASLRB G7.3)';
}

// ---------------------------------------------------------------------------
// G8.2 / G8.3 — Rice Paddy Bank TEM & Hull Down
// ---------------------------------------------------------------------------

/**
 * ASLRB G8.2 / G8.3: Units IN an Irrigated or Drained (or Dry) Rice Paddy receive +1 Bank TEM
 * against direct-fire attacks crossing a bank hexside. Units on a Bank counter (not IN the paddy)
 * or attacked by Indirect Fire do not receive Bank TEM.
 */
export function ricePaddyBankTem(
  env: QueryEnv,
  hex: HexId,
  inPaddy: boolean,
  opts: { indirectFire?: boolean; onBankCounter?: boolean } = {},
): number {
  if (!inPaddy || opts.indirectFire || opts.onBankCounter) return 0;
  const info = ptoTerrainInfo(env, hex);
  if (!info) return 0;
  if (info.kind === 'ricePaddyIrrigated' || info.kind === 'ricePaddyDrained' || info.kind === 'ricePaddyDry') {
    return info.bankTem ?? 1;
  }
  return 0;
}

/**
 * ASLRB G8.3: A vehicle IN a Rice Paddy is Hull Down behind the paddy's bank hexsides
 * against same-level or lower direct fire crossing a bank hexside.
 */
export function ricePaddyHullDown(env: QueryEnv, hex: HexId, inPaddy: boolean): boolean {
  if (!inPaddy) return false;
  const info = ptoTerrainInfo(env, hex);
  if (!info) return false;
  return Boolean(info.hullDownEligible);
}

// ---------------------------------------------------------------------------
// G9.2 / G9.3 / G9.4 — Panji Covered Hexside Entry Attack Check
// ---------------------------------------------------------------------------

function panjiCoveredHexsidesAt(env: QueryEnv, hex: HexId): number[] {
  const hId = hexOfLoc(hex);
  const st = ptoTerrainState(env);
  if (st.clearedPanjis.includes(hId)) return [];

  const fromState = st.panjiHexsides[hId];
  if (fromState && fromState.length > 0) return fromState;

  const h = statics(env).map.hex(hId);
  if (!h) return [];

  const sides = new Set<number>();
  for (const f of h.features) {
    if (f === 'panji') {
      // Bare 'panji' feature covers all 6 hexsides unless specific hexsides are listed
      for (let d = 0; d < 6; d++) sides.add(d);
    } else if (f.startsWith('panji:')) {
      const rest = f.slice('panji:'.length);
      for (const tok of rest.split(',')) {
        const n = Number(tok.trim());
        if (Number.isInteger(n) && n >= 0 && n <= 5) sides.add(n);
      }
    }
  }
  if (sides.size === 0 && h.terrain === 'panji') {
    for (let d = 0; d < 6; d++) sides.add(d);
  }
  return [...sides].sort((a, b) => a - b);
}

/**
 * ASLRB G9.2–G9.4: Check whether entering `hex` across `hexside` (0–5) triggers a Panji
 * entry attack (1 FP IFT attack / Panji NMC and +1 MF) unless bypassed, cleared, or entered
 * via trench/subterranean passage.
 */
export function panjiAttackCheck(
  env: QueryEnv,
  hex: HexId,
  hexside: number,
  opts: { bypassed?: boolean; cleared?: boolean; trenchOrSubterranean?: boolean } = {},
): PanjiAttackCheckResult {
  const hId = hexOfLoc(hex);
  const st = ptoTerrainState(env);
  if (opts.cleared || st.clearedPanjis.includes(hId)) {
    return { triggered: false, coveredHexside: false, fp: 0, extraMf: 0, panjiMc: false, reason: 'Panji cleared' };
  }
  const covered = panjiCoveredHexsidesAt(env, hId);
  const isCovered = covered.includes(hexside);
  if (!isCovered) {
    return { triggered: false, coveredHexside: false, fp: 0, extraMf: 0, panjiMc: false, reason: 'Non-covered hexside' };
  }
  if (opts.bypassed) {
    return { triggered: false, coveredHexside: true, fp: 0, extraMf: 0, panjiMc: false, reason: 'Bypassed' };
  }
  if (opts.trenchOrSubterranean) {
    return { triggered: false, coveredHexside: true, fp: 0, extraMf: 0, panjiMc: false, reason: 'Trench/subterranean entry' };
  }
  return {
    triggered: true,
    coveredHexside: true,
    fp: 1,
    extraMf: 1,
    panjiMc: true,
  };
}

// ---------------------------------------------------------------------------
// G10 — Animal Pack (Mule/Horse Pack Transport in PTO Terrain)
// ---------------------------------------------------------------------------

/**
 * ASLRB G10.3: Compute the (Un)Packing Period in complete Game Turns for a Pack Gun.
 * Formula: `max(1, 12 - M# + (isMortar ? 0 : 1))`, doubled in a Night scenario.
 */
export function animalPackPeriodTurns(manhandlingNumber: number, isMortar: boolean, isNight = false): number {
  const base = Math.max(1, 12 - manhandlingNumber + (isMortar ? 0 : 1));
  return isNight ? base * 2 : base;
}

/**
 * ASLRB G10 / G2.21 / G3.2: Whether a Mule/Horse Animal Pack unit can enter a PTO terrain kind.
 * Dense Jungle and Bamboo require a road, path, or Trail Break; Swamp is impassable to pack animals.
 */
export function animalPackCanEnter(kind: PtoTerrainKind, viaPathOrTb = false): boolean {
  if (kind === 'swamp') return false;
  if (kind === 'denseJungle' || kind === 'bamboo') return viaPathOrTb;
  return true;
}

/** Read Animal Pack status for `unit` (ASLRB G10.21: crew with Animal-Packed Gun counts as 1 squad = 1 SE). */
export function animalPackInfo(env: QueryEnv, unit: PieceId): AnimalPackInfo {
  const pack = ptoTerrainState(env).animalPacks[unit];
  if (!pack) {
    return {
      isAnimalPack: false,
      animal: null,
      loadedGunId: null,
      packTi: false,
      turnsRemaining: 0,
      stackingSe: 0,
    };
  }
  return {
    isAnimalPack: true,
    animal: pack.animal,
    loadedGunId: pack.loadedGunId ?? null,
    packTi: Boolean(pack.packTi),
    turnsRemaining: pack.turnsRemaining ?? 0,
    stackingSe: 1,
  };
}

// ---------------------------------------------------------------------------
// G16.2 — Tropical Climatic Conditions (Heavy Rain / Monsoon)
// ---------------------------------------------------------------------------

/**
 * ASLRB G16.2 Tropical Weather Chart lookup for a Final 2d6 DR.
 */
export function tropicalWeatherRoll(finalDr: number): TropicalWeatherResult {
  if (finalDr <= 2) {
    return {
      weather: 'heavyRainMud',
      heavyRain: true,
      mud: true,
      overcast: true,
      gusts: false,
      streamsFlooded: true,
      streamsDeep: false,
    };
  }
  if (finalDr === 3) {
    return {
      weather: 'heavyRain',
      heavyRain: true,
      mud: false,
      overcast: true,
      gusts: false,
      streamsFlooded: false,
      streamsDeep: true,
    };
  }
  if (finalDr === 4) {
    return {
      weather: 'mudOvercast',
      heavyRain: false,
      mud: true,
      overcast: true,
      gusts: false,
      streamsFlooded: false,
      streamsDeep: false,
    };
  }
  if (finalDr === 5) {
    return {
      weather: 'mud',
      heavyRain: false,
      mud: true,
      overcast: false,
      gusts: false,
      streamsFlooded: false,
      streamsDeep: false,
    };
  }
  if (finalDr <= 7) {
    return {
      weather: 'overcast',
      heavyRain: false,
      mud: false,
      overcast: true,
      gusts: false,
      streamsFlooded: false,
      streamsDeep: false,
    };
  }
  if (finalDr === 8) {
    return {
      weather: 'clearGusty',
      heavyRain: false,
      mud: false,
      overcast: false,
      gusts: true,
      streamsFlooded: false,
      streamsDeep: false,
    };
  }
  return {
    weather: 'clear',
    heavyRain: false,
    mud: false,
    overcast: false,
    gusts: false,
    streamsFlooded: false,
    streamsDeep: false,
  };
}

/** True if Heavy Rain or Monsoon conditions are active in the scenario (ASLRB G16.2). */
export function isHeavyRainOrMonsoon(env: QueryEnv): boolean {
  const st = ptoTerrainState(env);
  if (st.heavyRain || st.monsoon || st.tropicalWeather === 'heavyRain' || st.tropicalWeather === 'heavyRainMud') {
    return true;
  }
  const ssrs = statics(env).scenario.ssr ?? [];
  return ssrs.some((s) => s.module === 'heavy-rain' || s.module === 'monsoon');
}

// ---------------------------------------------------------------------------
// RuleModule: aslPtoTerrainModule
// ---------------------------------------------------------------------------

export const aslPtoTerrainModule: RuleModule = {
  id: 'asl.ptoTerrain',
  ref: 'ASLRB G2–G10, G16',
  summary:
    'Full ASL Chapter G PTO Terrain & Tropical Climate: Light/Dense Jungle, Bamboo, Palm Trees, Huts, Kunai, Swamp, Rice Paddies, Panjis, Animal Pack, and Tropical Weather/Terrain Transformation.',
  requires: ['sk1.terrain', 'sk1.fire', 'sk1.movement', 'sk3.vehicleMove'],
  install(r) {
    // Event: Panji covered-hexside entry attack (ASLRB G9.2–G9.4)
    r.event<PanjiAttackEvent>({
      type: 'asl.pto.panjiAttack',
      apply(d, p) {
        const cur = (d.ext[PTO_TERRAIN_EXT] as Partial<PtoTerrainState> | undefined) ?? {};
        const prev = cur.panjiAttacks ?? [];
        d.ext[PTO_TERRAIN_EXT] = {
          ...EMPTY_STATE,
          ...cur,
          panjiAttacks: [...prev, p],
        };
      },
    });

    // Event: Hut collapses due to DC/HE KIA, AFV entry/CA change, or Blaze (ASLRB G5.5)
    r.event<{ hex: HexId }>({
      type: 'asl.pto.hutCollapsed',
      apply(d, p) {
        const cur = (d.ext[PTO_TERRAIN_EXT] as Partial<PtoTerrainState> | undefined) ?? {};
        const prev = cur.collapsedHuts ?? [];
        const collapsedHuts = prev.includes(p.hex) ? prev : [...prev, p.hex];
        d.ext[PTO_TERRAIN_EXT] = {
          ...EMPTY_STATE,
          ...cur,
          collapsedHuts,
        };
      },
    });

    // Event: Panji counter cleared in hex (ASLRB G9)
    r.event<{ hex: HexId }>({
      type: 'asl.pto.panjiCleared',
      apply(d, p) {
        const cur = (d.ext[PTO_TERRAIN_EXT] as Partial<PtoTerrainState> | undefined) ?? {};
        const prev = cur.clearedPanjis ?? [];
        const clearedPanjis = prev.includes(p.hex) ? prev : [...prev, p.hex];
        d.ext[PTO_TERRAIN_EXT] = {
          ...EMPTY_STATE,
          ...cur,
          clearedPanjis,
        };
      },
    });

    // Query: 'pto.terrainInfo'
    r.contribute({
      id: 'asl.ptoTerrain.terrainInfo',
      query: 'pto.terrainInfo',
      ref: 'ASLRB G2–G9, G16',
      apply: (_v, { hex }, env) => ptoTerrainInfo(env, hex),
    });

    // Query: 'pto.ricePaddyBankTem'
    r.contribute({
      id: 'asl.ptoTerrain.ricePaddyBankTem',
      query: 'pto.ricePaddyBankTem',
      ref: 'ASLRB G8.2–G8.3',
      apply: (_v, { hex, inPaddy }, env) => ricePaddyBankTem(env, hex, inPaddy),
    });

    // Query: 'pto.panjiAttackCheck'
    r.contribute({
      id: 'asl.ptoTerrain.panjiAttackCheck',
      query: 'pto.panjiAttackCheck',
      ref: 'ASLRB G9.2–G9.4',
      apply: (_v, { hex, hexside }, env) => panjiAttackCheck(env, hex, hexside),
    });

    // G7.3: Block non-amphibious vehicles from entering Swamp
    r.contribute({
      id: 'asl.ptoTerrain.swamp.vehicleIllegal',
      query: 'vehicle.stepIllegal',
      layer: 10,
      ref: 'ASLRB G7.3',
      apply(v, { ms, to }, env) {
        if (v) return v;
        const vid = ms.units[0];
        return vid ? swampEntryIllegal(env, to, vid) : null;
      },
    });

    // G2–G8: Apply PTO terrain TEM (Dense Jungle +2, Light Jungle/Bamboo/Hut/Swamp/Irrigated Paddy +1, Collapsed Hut 0)
    r.contribute({
      id: 'asl.ptoTerrain.tem',
      query: 'hex.tem',
      layer: 5,
      ref: 'ASLRB G2–G8',
      when: ({ hex }, env) => ptoTerrainInfo(env, hexOfLoc(hex)) !== null,
      apply(v, { hex }, env) {
        const info = ptoTerrainInfo(env, hexOfLoc(hex));
        if (!info) return v;
        if (info.kind === 'hut' && info.collapsed) return 0;
        return Math.max(v, info.tem);
      },
    });
  },
};
