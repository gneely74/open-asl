import { Layer, type HexId, type QueryEnv, type RuleModule } from '@asl/engine';
import { sideToward } from '../common/hexCorners';
import { hexOfLoc } from '../common/location';
import { hexOf, statics } from '../common/pieces';
import type { TerrainDef } from '../common/statics';
import { MOVE_ENTERED, MOVE_FINISH, moveInternals, moveState, type MoveEnteredFn, type MoveFinishFn, type MoveState } from '../sk1/movement';
import { isBroken, mmc, pieceOf, setTags, smc, T } from '../sk1/status';
import { isRoadHex, terrainOf } from '../sk1/terrain';
import { isCe, moverDef } from '../sk3/status';

/**
 * Full ASL Chapter B Minor Terrain definitions (ASLRB B2, B16, B17, B18, B19, B20, B21).
 *
 * Merge with `SK4_TERRAIN` (`{ ...SK4_TERRAIN, ...ASL_EXTRA_TERRAIN }`) when building full ASL maps
 * containing these Chapter B terrain types.
 *
 * Notes on exact ASLRB values:
 * - B2 Shellholes: 2 MF (default, claiming +1 TEM & negating FFMO), 0 LOS effect.
 * - B16 Marsh: all MF (base 4 MF; B16.4), 0 TEM, +1 same-level LOS Hindrance (B16.2), not Open Ground (B16.3).
 * - B17 Crags: 2 MF (B17.4), +1 TEM (B17.3), Inherent +1 same-level LOS Hindrance (B17.1–.2), no vehicles/Bypass.
 * - B18 Graveyards: 1 MF (B18.41), +1 TEM (B18.3), Inherent +1 same-level LOS Hindrance (B18.1–.2).
 * - B19 Gullies: 2 MF (B19.4), 0 TEM, Open Ground for TEM/Rout (B19.3).
 * - B20 Streams: Shallow by default (3 MF, B20.42); Dry = 2 MF (B20.41); Deep = 4 MF + CX (B20.43); 0 TEM, Open Ground.
 * - B21 Water Obstacle: impassable to normal Infantry/non-amphibious vehicles, 0 TEM, Open Ground.
 */
export const ASL_EXTRA_TERRAIN: Record<string, TerrainDef> = {
  shellholes: { id: 'shellholes', name: 'Shellholes', mf: 2, tem: 1, los: 'none', openGround: false },
  marsh: { id: 'marsh', name: 'Marsh', mf: 4, tem: 0, los: 'hindrance', openGround: false, concealment: true },
  crag: { id: 'crag', name: 'Crag', mf: 2, tem: 1, los: 'hindrance', openGround: false, inherent: true, concealment: true },
  graveyard: { id: 'graveyard', name: 'Graveyard', mf: 1, tem: 1, los: 'hindrance', openGround: false, inherent: true, concealment: true },
  gully: { id: 'gully', name: 'Gully', mf: 2, tem: 0, los: 'none', openGround: true },
  stream: { id: 'stream', name: 'Stream', mf: 3, tem: 0, los: 'none', openGround: true },
  'stream-dry': { id: 'stream-dry', name: 'Dry Stream', mf: 2, tem: 0, los: 'none', openGround: true },
  'stream-shallow': { id: 'stream-shallow', name: 'Shallow Stream', mf: 3, tem: 0, los: 'none', openGround: true },
  'stream-deep': { id: 'stream-deep', name: 'Deep Stream', mf: 4, tem: 0, los: 'none', openGround: true },
  water: { id: 'water', name: 'Water Obstacle', mf: Infinity, tem: 0, los: 'none', openGround: true },
};

const isInfantry = (env: QueryEnv, unit: string) => {
  const p = pieceOf(env, unit);
  return !!mmc(env, p) || !!smc(env, p);
};

const hexTerrainId = (env: QueryEnv, hex: HexId): string | null => {
  const map = statics(env).map;
  if (!map.hex(hex)) return null;
  return terrainOf(env, hex).id;
};

type HexWithHexsides = { hexsides?: Record<number, string> };

/**
 * True if the hexside between `a` and `b` is a cliff (ASLRB B11.1).
 * Recognizes all three map representations symmetrically:
 * - `map.hexside(a, b)` containing `{ kind: 'cliff' }`
 * - `hex.features` containing `'cliff:<neighborHex>'`
 * - `hex.hexsides[dir] === 'cliff'` (where `dir = sideToward(map, a, b)`)
 */
export function hasCliffBetween(env: QueryEnv, a: HexId | null | undefined, b: HexId | null | undefined): boolean {
  if (!a || !b || a === b) return false;
  const map = statics(env).map;
  if (map.hexside?.(a, b)?.some((h) => h.kind === 'cliff')) return true;
  if (map.hexside?.(b, a)?.some((h) => h.kind === 'cliff')) return true;
  const ha = map.hex(a);
  const hb = map.hex(b);
  if (ha?.features.includes(`cliff:${b}`)) return true;
  if (hb?.features.includes(`cliff:${a}`)) return true;
  const sideAB = sideToward(map, a, b);
  if (sideAB !== null && (ha as HexWithHexsides | undefined)?.hexsides?.[sideAB] === 'cliff') return true;
  const sideBA = sideToward(map, b, a);
  if (sideBA !== null && (hb as HexWithHexsides | undefined)?.hexsides?.[sideBA] === 'cliff') return true;
  return false;
}

const isViaRoadTo = (env: QueryEnv, ms: MoveState, to: HexId): boolean =>
  !!(ms.hex ?? ms.off) && moveInternals.roadSideTo(env, ms, to) && isRoadHex(env, to);

const onGraveyardRoadNow = (env: QueryEnv, hex: HexId): boolean => {
  const ms = moveState(env);
  return !!ms && ms.hex === hex && ms.viaRoad && isRoadHex(env, hex);
};

/**
 * Full ASL Chapter B Minor Terrain Pack (ASLRB B2 Shellholes, B11 Cliffs, B13.3 Woods-Road,
 * B16 Marsh, B17 Crags, B18 Graveyards, plus B19–B21 Gully/Stream/Water movement guards).
 *
 * B13.3 Woods-Road (1 MF along road hexside, no Woods +1 TEM & FFMO applies vs fire traced strictly
 * along the road) is already wired in `sk1.terrain`, `sk1.movement`, and `sk1.fire`.
 */
export const aslTerrainPackModule: RuleModule = {
  id: 'asl.terrainPack',
  ref: 'ASLRB B2, B11, B13.3, B16, B17, B18',
  summary: 'Chapter B minor terrain: Shellholes (B2), Cliffs (B11), Woods-Road (B13.3), Marsh (B16), Crags (B17), Graveyards (B18), and Gully/Stream/Water basics (B19–B21).',
  requires: ['sk1.terrain', 'sk1.movement', 'sk1.advance', 'sk1.rout', 'sk1.fire'],
  install(r) {
    // ---------------------------------------------------------------- B11 Cliffs
    r.contribute({
      id: 'asl.terrainPack.cliff.move',
      query: 'move.stepIllegal',
      ref: 'ASLRB B11.4',
      when: ({ ms, to }, env) => !ms.vehicle && hasCliffBetween(env, ms.hex ?? ms.off ?? null, hexOfLoc(to)),
      apply: (v) => v ?? 'Cannot cross a cliff hexside without Climbing (ASLRB B11.4)',
    });
    r.contribute({
      id: 'asl.terrainPack.cliff.bypass',
      query: 'move.bypassIllegal',
      ref: 'ASLRB B11.4, A4.3',
      when: ({ ms, to, bypass }, env) => {
        const toHex = hexOfLoc(to);
        if (hasCliffBetween(env, ms.hex ?? ms.off ?? null, toHex)) return true;
        return !!bypass?.some((nb) => hasCliffBetween(env, toHex, nb));
      },
      apply: (v) => v ?? 'Cannot Bypass across or along a cliff hexside (ASLRB B11.4)',
    });
    r.contribute({
      id: 'asl.terrainPack.cliff.vehicle',
      query: 'vehicle.stepIllegal',
      ref: 'ASLRB B11.4',
      when: ({ ms, to }, env) => hasCliffBetween(env, ms.hex ?? ms.off ?? null, to),
      apply: (v) => v ?? 'Vehicles cannot cross a cliff hexside (ASLRB B11.4)',
    });
    r.contribute({
      id: 'asl.terrainPack.cliff.advance',
      query: 'advance.illegal',
      ref: 'ASLRB B11.4, B11.432',
      apply(v, { units, to }, env) {
        if (v) return v;
        const toHex = hexOfLoc(to);
        for (const u of units) {
          if (hasCliffBetween(env, hexOf(env.state, pieceOf(env, u)), toHex)) {
            return 'Cannot advance across a cliff hexside (ASLRB B11.4, B11.432)';
          }
        }
        return null;
      },
    });
    r.contribute({
      id: 'asl.terrainPack.cliff.rout',
      query: 'rout.stepIllegal',
      ref: 'ASLRB B11.4',
      when: ({ from, to }, env) => hasCliffBetween(env, hexOfLoc(from), hexOfLoc(to)),
      apply: (v) => v ?? 'Cannot rout across a cliff hexside (ASLRB B11.4)',
    });
    r.contribute({
      id: 'asl.terrainPack.cliff.cost',
      query: 'move.cost',
      layer: Layer.Multiply + 100,
      ref: 'ASLRB B11.4',
      when: ({ from, off, to }, env) => hasCliffBetween(env, from ?? off ?? null, to),
      apply: () => Infinity,
    });

    // ---------------------------------------------------------------- B2 Shellholes
    r.contribute({
      id: 'asl.terrainPack.shellholes.bogIn',
      query: 'vehicle.bogIn',
      ref: 'ASLRB B2, D8.2',
      when: ({ hex, turn }, env) => !turn && hexTerrainId(env, hex) === 'shellholes',
      apply: () => true,
    });

    // ---------------------------------------------------------------- B16 Marsh
    const marshStep = ({ ms, to }: { ms: MoveState; to: string }, env: QueryEnv) =>
      !ms.vehicle && hexTerrainId(env, hexOfLoc(to)) === 'marsh';

    r.contribute({
      id: 'asl.terrainPack.marsh.cost',
      query: 'move.cost',
      layer: 2,
      ref: 'ASLRB B16.4',
      label: 'all MF (Marsh)',
      when: ({ to, unit }, env) => hexTerrainId(env, to) === 'marsh' && isInfantry(env, unit),
      apply: (_v, { unit }, env) => Math.max(1, env.query('unit.mf', { unit, stack: [unit], doubleTime: false }, 4)),
    });
    r.contribute({
      id: 'asl.terrainPack.marsh.stepCost',
      query: 'move.stepCost',
      layer: 2,
      ref: 'ASLRB B16.4',
      label: 'all MF (Marsh)',
      when: marshStep,
      apply: (_v, { ms }) => Math.max(1, Math.min(...ms.units.map((u) => ms.allowance[u] ?? 4))),
    });
    r.contribute({
      id: 'asl.terrainPack.marsh.fresh',
      query: 'move.stepIllegal',
      ref: 'ASLRB B16.4',
      when: (q, env) => marshStep(q, env) && q.ms.units.some((u) => (q.ms.spent[u] ?? 0) > 0),
      apply: (v) => v ?? 'Entering marsh costs all of a unit\'s MF: only a stack that has spent none may enter (ASLRB B16.4)',
    });
    r.contribute({
      id: 'asl.terrainPack.marsh.noManhandle',
      query: 'move.stepIllegal',
      ref: 'ASLRB B16.41',
      when: ({ ms, to }, env) => !!ms.manhandle && hexTerrainId(env, hexOfLoc(to)) === 'marsh',
      apply: (v) => v ?? 'A Gun may not be manhandled into a marsh hex (ASLRB B16.41)',
    });
    r.contribute({
      id: 'asl.terrainPack.marsh.noAdvance',
      query: 'advance.illegal',
      ref: 'ASLRB B16.4',
      when: ({ to }, env) => hexTerrainId(env, hexOfLoc(to)) === 'marsh',
      apply: (v) => v ?? 'Infantry cannot advance into a marsh hex during the APh (ASLRB B16.4)',
    });
    r.contribute({
      id: 'asl.terrainPack.marsh.vehicleMp',
      query: 'vehicle.terrainMp',
      ref: 'ASLRB B16.41',
      when: ({ hex }, env) => hexTerrainId(env, hex) === 'marsh',
      apply: () => Infinity,
    });
    r.contribute({
      id: 'asl.terrainPack.marsh.vehicleIllegal',
      query: 'vehicle.stepIllegal',
      ref: 'ASLRB B16.41',
      when: ({ to }, env) => hexTerrainId(env, to) === 'marsh',
      apply: (v) => v ?? 'Non-amphibious vehicles cannot enter a marsh hex (ASLRB B16.41)',
    });
    r.contribute({
      id: 'asl.terrainPack.marsh.adjacentBog',
      query: 'vehicle.bogIn',
      ref: 'ASLRB B16.43',
      when: ({ hex, turn }, env) => {
        if (turn) return false;
        const map = statics(env).map;
        const h = map.hex(hex);
        if (!h || (h.elevation ?? 0) > 0) return false;
        const ms = moveState(env);
        if (ms && ms.hex === hex && ms.viaRoad) return false;
        return map.neighbors(hex).some((n) => hexTerrainId(env, n) === 'marsh');
      },
      apply: () => true,
    });

    // Spending all MF on entering Marsh (B16.4), plus CX if allowance < 4 MF or entering Deep Stream (B20.43).
    r.procedure<MoveEnteredFn>(MOVE_ENTERED, (next) => (ctx, ms) => {
      next?.(ctx, ms);
      const cur = moveState(ctx);
      if (!cur || !cur.hex || cur.vehicle || hexTerrainId(ctx, cur.hex) !== 'marsh') return;
      const all = Object.fromEntries(cur.units.map((u) => [u, Math.max(cur.spent[u] ?? 0, cur.allowance[u] ?? 0)]));
      ctx.emit('sk1.move.state', { state: { ...cur, spent: all, mfHere: Math.max(cur.mfHere, ...Object.values(all)) } });
    });
    r.procedure<MoveFinishFn>(MOVE_FINISH, (next) => (ctx) => {
      const ms = moveState(ctx);
      const hex = ms && !ms.vehicle && ms.hex && ms.hexesEntered > 0 ? ms.hex : null;
      const tid = hex ? hexTerrainId(ctx, hex) : null;
      const cxUnits =
        ms && (tid === 'stream-deep' || tid === 'marsh')
          ? [...ms.units, ...(ms.stopped ?? [])].filter((u) => tid === 'stream-deep' || (ms.allowance[u] ?? 4) < 4)
          : [];
      next?.(ctx);
      for (const u of cxUnits) {
        const p = ctx.state.pieces[u];
        if (!p || p.loc.kind !== 'hex' || isBroken(p)) continue;
        setTags(ctx, u, { [T.cx]: true });
      }
    });

    // ---------------------------------------------------------------- B17 Crags
    r.contribute({
      id: 'asl.terrainPack.crag.noBypass',
      query: 'move.bypassIllegal',
      ref: 'ASLRB B17.4',
      when: ({ to }, env) => hexTerrainId(env, hexOfLoc(to)) === 'crag',
      apply: (v) => v ?? 'Cannot Bypass a Crag hex (ASLRB B17.4)',
    });
    r.contribute({
      id: 'asl.terrainPack.crag.noManhandle',
      query: 'move.stepIllegal',
      ref: 'ASLRB B17.4',
      when: ({ ms, to }, env) => !!ms.manhandle && hexTerrainId(env, hexOfLoc(to)) === 'crag',
      apply: (v) => v ?? 'A Gun may not be manhandled into a crag hex (ASLRB B17.4)',
    });
    r.contribute({
      id: 'asl.terrainPack.crag.vehicleMp',
      query: 'vehicle.terrainMp',
      ref: 'ASLRB B17.4',
      when: ({ hex }, env) => hexTerrainId(env, hex) === 'crag',
      apply: () => Infinity,
    });
    r.contribute({
      id: 'asl.terrainPack.crag.vehicleIllegal',
      query: 'vehicle.stepIllegal',
      ref: 'ASLRB B17.4',
      when: ({ to }, env) => hexTerrainId(env, to) === 'crag',
      apply: (v) => v ?? 'Vehicles cannot enter a crag hex (ASLRB B17.4)',
    });

    // ---------------------------------------------------------------- B18 Graveyards
    r.contribute({
      id: 'asl.terrainPack.graveyard.vehicleMp',
      query: 'vehicle.terrainMp',
      ref: 'ASLRB B18.41',
      when: ({ hex }, env) => hexTerrainId(env, hex) === 'graveyard',
      apply: (_v, { vehicle: vid }, env) => {
        const d = moverDef(env, pieceOf(env, vid));
        return d?.tracked ? d.mp / 2 : Infinity;
      },
    });
    r.contribute({
      id: 'asl.terrainPack.graveyard.vehicleIllegal',
      query: 'vehicle.stepIllegal',
      ref: 'ASLRB B18.41',
      when: ({ ms, to }, env) => {
        if (hexTerrainId(env, to) !== 'graveyard' || isViaRoadTo(env, ms, to)) return false;
        const d = moverDef(env, pieceOf(env, ms.units[0]!));
        return !d?.tracked;
      },
      apply: (v) => v ?? 'Only fully-tracked vehicles may enter a graveyard off-road (ASLRB B18.41)',
    });
    r.contribute({
      id: 'asl.terrainPack.graveyard.roadExtraMp',
      query: 'vehicle.extraMp',
      ref: 'ASLRB B18.41',
      when: ({ hex }, env) => hexTerrainId(env, hex) === 'graveyard' && onGraveyardRoadNow(env, hex),
      apply: (v, { vehicle: vid }, env) => v + (isCe(pieceOf(env, vid)) ? 0.5 : 1),
    });
    r.contribute({
      id: 'asl.terrainPack.graveyard.bogIn',
      query: 'vehicle.bogIn',
      ref: 'ASLRB B18.41, D8.21',
      when: ({ hex, turn }, env) => !turn && hexTerrainId(env, hex) === 'graveyard' && !onGraveyardRoadNow(env, hex),
      apply: () => true,
    });
    r.contribute({
      id: 'asl.terrainPack.graveyard.bogDrm',
      query: 'vehicle.bogDrm',
      ref: 'ASLRB B18.41, D8.21',
      label: '+3 Graveyard (B18.41)',
      when: ({ hex }, env) => hexTerrainId(env, hex) === 'graveyard' && !onGraveyardRoadNow(env, hex),
      apply: (v) => v + 3,
    });
    r.contribute({
      id: 'asl.terrainPack.graveyard.noManhandle',
      query: 'move.stepIllegal',
      ref: 'ASLRB B18.43',
      when: ({ ms, to }, env) => !!ms.manhandle && hexTerrainId(env, hexOfLoc(to)) === 'graveyard' && !isViaRoadTo(env, ms, hexOfLoc(to)),
      apply: (v) => v ?? 'A Gun may not be manhandled into a graveyard off-road (ASLRB B18.43)',
    });

    // ---------------------------------------------------------------- B21 Water Obstacle
    r.contribute({
      id: 'asl.terrainPack.water.move',
      query: 'move.stepIllegal',
      ref: 'ASLRB B21',
      when: ({ ms, to }, env) => !ms.vehicle && hexTerrainId(env, hexOfLoc(to)) === 'water',
      apply: (v) => v ?? 'Infantry cannot enter a Water Obstacle (ASLRB B21)',
    });
    r.contribute({
      id: 'asl.terrainPack.water.advance',
      query: 'advance.illegal',
      ref: 'ASLRB B21',
      when: ({ to }, env) => hexTerrainId(env, hexOfLoc(to)) === 'water',
      apply: (v) => v ?? 'Infantry cannot advance into a Water Obstacle (ASLRB B21)',
    });
    r.contribute({
      id: 'asl.terrainPack.water.rout',
      query: 'rout.stepIllegal',
      ref: 'ASLRB B21',
      when: ({ to }, env) => hexTerrainId(env, hexOfLoc(to)) === 'water',
      apply: (v) => v ?? 'Infantry cannot rout into a Water Obstacle (ASLRB B21)',
    });
    r.contribute({
      id: 'asl.terrainPack.water.vehicleMp',
      query: 'vehicle.terrainMp',
      ref: 'ASLRB B21',
      when: ({ hex }, env) => hexTerrainId(env, hex) === 'water',
      apply: () => Infinity,
    });
    r.contribute({
      id: 'asl.terrainPack.water.vehicleIllegal',
      query: 'vehicle.stepIllegal',
      ref: 'ASLRB B21',
      when: ({ to }, env) => hexTerrainId(env, to) === 'water',
      apply: (v) => v ?? 'Non-amphibious vehicles cannot enter a Water Obstacle (ASLRB B21)',
    });
  },
};
