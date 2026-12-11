import { Layer, type Action, type Ctx, type HexId, type PieceId, type QueryEnv, type RuleModule } from '@asl/engine';
import { byId, defOf, personnelAt, statics } from '../common/pieces';
import { acrossSide, mod6, sidePoint } from '../common/hexCorners';
import { hexOfLoc, isGroundLoc, locOf, type LocId } from '../common/location';
import { hexPixel } from '../common/map';
import { PHASE_DECISION } from '../common/turn';
import { ffmoApplies, type FireAttackCtx } from '../sk1/fire';
import { afterMfExpenditure, inPlaceIllegal, moveState, remaining, spendInPlace } from '../sk1/movement';
import { T, fireMarker, isBroken, isGoodOrder, isPinned, mmc, pieceOf, setTags, smc } from '../sk1/status';
import { heightAdvantage, levelOf } from '../sk2/elevation';

/*
 * Depressions (Gullies & Streams) and Crest Status (ASLRB B19, B20; full ASL only).
 *
 * - B19.2 / B20.2: A gully or stream hex (`gully`, `stream`, `stream-dry`, `stream-shallow`, `stream-deep`) is a
 *   Depression one level below its hex's printed elevation (`hex.elevation - 1`) for units IN the Depression.
 * - B19.4 / B20.4: Infantry pay 2 MF to enter a gully or dry stream, 3 MF for a shallow (or default) stream, and 4 MF
 *   for a deep stream. Moving along a contiguous Depression (Depression -> Depression) pays the Depression entry cost
 *   without an elevation penalty. Exiting a Depression to higher ground pays `COT + 1` MF (not doubled).
 * - B19.2 TEM: Units IN a Depression receive +1 TEM against non-Depression fire, or 0 TEM against fire from along the
 *   Depression.
 * - B20.9 Crest Status: Stored per unit in `state.ext[CREST_EXT]` (`Record<PieceId, { ca: number }>`), where `ca` is
 *   the centre hexside direction (0–5) protecting the 3 frontal hexsides (`ca - 1`, `ca`, `ca + 1`).
 *   - `crest.claim` (2 MF in MPh, or in APh, B20.91) places the unit in Crest status at the hex's base elevation
 *     (`hex.elevation`, NOT `-1`).
 *   - `crest.drop` (1 MF in MPh, or in APh, B20.93) drops the unit back IN the Depression.
 *   - B20.92 TEM: Units in Crest status receive +2 TEM against Direct Fire crossing their 3 protected frontal hexsides
 *     (and 0 TEM from the rear).
 *   - B20.93 / B20.95–B20.96: Moving out of the hex or breaking immediately loses Crest status.
 */

export const CREST_EXT = 'asl.crest';

export interface CrestRecord {
  /** Centre hexside direction (0–5) of the 3 protected frontal hexsides (ca - 1, ca, ca + 1). */
  ca: number;
}

export type CrestState = Record<PieceId, CrestRecord>;

export type CrestClaimAction = Action & { type: 'crest.claim'; unit: PieceId; ca: number };
export type CrestDropAction = Action & { type: 'crest.drop'; unit: PieceId };

const STREAM_TERRAINS = new Set(['stream', 'stream-dry', 'stream-shallow', 'stream-deep']);
const DEPRESSION_TERRAINS = new Set(['gully', ...STREAM_TERRAINS]);

const rawTerrainId = (env: QueryEnv, loc: HexId | LocId): string => {
  const hex = hexOfLoc(loc);
  const map = statics(env).map;
  return map.hex(hex)?.terrain ?? map.offboardHex(hex)?.terrain ?? 'open';
};

/** Whether `loc` is a gully hex (ASLRB B19). */
export const isGully = (env: QueryEnv, loc: HexId | LocId): boolean => isGroundLoc(loc) && rawTerrainId(env, loc) === 'gully';

/** Whether `loc` is a stream hex (dry, shallow, deep, or default shallow; ASLRB B20). */
export const isStream = (env: QueryEnv, loc: HexId | LocId): boolean => isGroundLoc(loc) && STREAM_TERRAINS.has(rawTerrainId(env, loc));

/** Whether `loc` is a Depression hex (gully or stream; ASLRB B19, B20). */
export const isDepression = (env: QueryEnv, loc: HexId | LocId): boolean => isGroundLoc(loc) && DEPRESSION_TERRAINS.has(rawTerrainId(env, loc));

/** Base MF cost to enter a Depression hex by terrain type (B19.4, B20.41–B20.43; undefined stream = shallow). */
function depressionEntryMf(terrainId: string): number {
  if (terrainId === 'gully' || terrainId === 'stream-dry') return 2;
  if (terrainId === 'stream-deep') return 4;
  return 3; // 'stream' | 'stream-shallow'
}

/** Current Crest status records for all units in Crest (`state.ext[CREST_EXT]`). */
export const crestState = (env: QueryEnv): CrestState => (env.state.ext[CREST_EXT] as CrestState | undefined) ?? {};

/** Whether `unit` is currently in Crest status (ASLRB B20.9). */
export const inCrest = (env: QueryEnv, unit: PieceId): boolean => crestState(env)[unit] !== undefined;

/** The Crest CA direction (0–5) of `unit`, or undefined if not in Crest status. */
export const crestCaOf = (env: QueryEnv, unit: PieceId): number | undefined => crestState(env)[unit]?.ca;

/**
 * The hexside (0–5) of `targetHex` that a straight line from `firerHex` enters through.
 * Null when the hexes are the same or missing from the map.
 */
function incomingHexside(env: QueryEnv, targetHex: HexId, firerHex: HexId): number | null {
  if (targetHex === firerHex) return null;
  const map = statics(env).map;
  const th = map.hex(targetHex);
  const fh = map.hex(firerHex);
  if (!th || !fh) return null;
  const pt = hexPixel(th.cube);
  const pf = hexPixel(fh.cube);
  const vx = pf.x - pt.x;
  const vy = pf.y - pt.y;
  const vLen = Math.hypot(vx, vy);
  if (vLen < 1e-9) return null;
  let best = 0;
  let bestCos = -2;
  for (let k = 0; k < 6; k++) {
    const m = sidePoint(th.cube, k);
    const wx = m.x - pt.x;
    const wy = m.y - pt.y;
    const wLen = Math.hypot(wx, wy) || 1;
    const cos = (vx * wx + vy * wy) / (vLen * wLen);
    if (cos > bestCos + 1e-9) {
      bestCos = cos;
      best = k;
    }
  }
  return best;
}

/**
 * Whether `unit`'s Crest status protects it against Direct Fire from `firerLoc` (ASLRB B20.91, B20.92):
 * fire must cross one of the 3 frontal hexsides (`ca - 1`, `ca`, `ca + 1`), and not a connecting Depression hexside.
 */
export function crestProtects(env: QueryEnv, unit: PieceId, firerLoc: LocId): boolean {
  const ca = crestCaOf(env, unit);
  if (ca === undefined) return false;
  const p = env.state.pieces[unit];
  if (!p) return false;
  const targetLoc = locOf(env.state, p);
  if (!targetLoc || !isGroundLoc(targetLoc)) return false;
  const targetHex = hexOfLoc(targetLoc);
  const firerHex = hexOfLoc(firerLoc);
  const side = incomingHexside(env, targetHex, firerHex);
  if (side === null) return false;
  const diff = Math.min(mod6(side - ca), mod6(ca - side));
  if (diff > 1) return false;
  // B20.91: Crest does not protect a hexside intersected by a connecting Depression.
  const adj = acrossSide(statics(env).map, targetHex, side);
  if (adj && isDepression(env, adj)) return false;
  return true;
}

/** Why `unit` may not claim Crest status with facing `ca` right now, or null (ASLRB B20.91). */
export function crestClaimIllegal(env: QueryEnv, unit: PieceId, ca: number): string | null {
  const phase = env.state.phase;
  if (phase !== 'MPh' && phase !== 'APh') return 'Crest status may only be claimed in the MPh or APh (ASLRB B20.91)';
  if (!Number.isInteger(ca) || ca < 0 || ca > 5) return 'Crest CA must be a hexside direction 0–5 (ASLRB B20.91)';
  const p = env.state.pieces[unit];
  if (!p || p.side !== env.state.attacker) return `${unit} is not yours`;
  if (!mmc(env, p) && !smc(env, p)) return `${unit} is not Infantry`;
  if (!isGoodOrder(env, p) || isPinned(p)) return `${unit} must be Good Order and unpinned to claim Crest status (ASLRB B20.91)`;
  const loc = locOf(env.state, p);
  if (!loc || !isGroundLoc(loc) || !isDepression(env, loc)) return `${unit} is not in a Depression hex (ASLRB B20.91)`;
  if (inCrest(env, unit)) return `${unit} is already in Crest status`;

  if (phase === 'MPh') {
    const ms = moveState(env);
    if (ms) {
      if (ms.vehicle) return 'Vehicles cannot claim Crest status (ASLRB B20.91)';
      if (ms.halted) return 'The moving stack is halted';
      if (!ms.units.includes(unit)) return `${unit} is not part of the moving stack`;
      if (remaining(env, ms, unit) < 2) return `${unit} needs 2 MF remaining to claim Crest status (ASLRB B20.91)`;
      const why = inPlaceIllegal(env, ms, 2);
      if (why) return why;
    } else {
      if (p.tags[T.moved]) return `${unit} has already moved this phase`;
      if (fireMarker(p) || p.tags[T.firedSw]) return `${unit} fired in the PFPh`;
      if (env.query('unit.mf', { unit, stack: [unit], doubleTime: false }, 0) < 2) {
        return `${unit} needs 2 MF to claim Crest status (ASLRB B20.91)`;
      }
    }
  } else {
    if (p.tags['advanced']) return `${unit} has already advanced this phase`;
    const why = env.query('unit.cannotAdvance', { unit }, null);
    if (why) return `${unit}: ${why}`;
  }

  return null;
}

/** Why `unit` may not voluntarily drop Crest status right now, or null (ASLRB B20.93). */
export function crestDropIllegal(env: QueryEnv, unit: PieceId): string | null {
  const phase = env.state.phase;
  if (phase !== 'MPh' && phase !== 'APh') return 'Crest status may only be dropped in the MPh or APh (ASLRB B20.93)';
  const p = env.state.pieces[unit];
  if (!p || p.side !== env.state.attacker) return `${unit} is not yours`;
  if (!mmc(env, p) && !smc(env, p)) return `${unit} is not Infantry`;
  if (!inCrest(env, unit)) return `${unit} is not in Crest status`;
  if (!isGoodOrder(env, p) || isPinned(p)) return `${unit} must be Good Order and unpinned to drop Crest status voluntarily`;

  if (phase === 'MPh') {
    const ms = moveState(env);
    if (ms) {
      if (ms.vehicle) return 'Vehicles cannot drop Crest status';
      if (ms.halted) return 'The moving stack is halted';
      if (!ms.units.includes(unit)) return `${unit} is not part of the moving stack`;
      if (remaining(env, ms, unit) < 1) return `${unit} needs 1 MF remaining to drop Crest status (ASLRB B20.93)`;
      const why = inPlaceIllegal(env, ms, 1);
      if (why) return why;
    } else {
      if (p.tags[T.moved]) return `${unit} has already moved this phase`;
      if (fireMarker(p) || p.tags[T.firedSw]) return `${unit} fired in the PFPh`;
      if (env.query('unit.mf', { unit, stack: [unit], doubleTime: false }, 0) < 1) {
        return `${unit} needs 1 MF to drop Crest status (ASLRB B20.93)`;
      }
    }
  } else {
    if (p.tags['advanced']) return `${unit} has already advanced this phase`;
    const why = env.query('unit.cannotAdvance', { unit }, null);
    if (why) return `${unit}: ${why}`;
  }

  return null;
}

const partsFt = (env: QueryEnv, attack: FireAttackCtx): boolean =>
  attack.parts.some((p) => p.kind === 'sw' && (defOf(env, pieceOf(env, p.piece)) as { type?: string }).type === 'FT');

function clearCrest(ctx: Ctx, unit: PieceId, reason: string) {
  if (!inCrest(ctx, unit)) return;
  ctx.emit('asl.crest.clear', { unit, reason });
}

export const aslDepressionsModule: RuleModule = {
  id: 'asl.depressions',
  ref: 'ASLRB B19, B20',
  summary: 'Full ASL Depressions (gullies and streams) and Crest status: elevation -1 in Depression, Depression MF costs, +1 Depression TEM, Crest claim/drop actions, +2 frontal Crest TEM, and Crest loss on moving or breaking.',
  requires: ['sk1.terrain', 'sk1.movement', 'sk1.fire', 'sk1.advance', 'sk1.morale', 'sk2.elevation'],
  install(r) {
    // ---------------------------------------------------------------- Events
    r.event<{ unit: PieceId; ca: number }>({
      type: 'asl.crest.set',
      apply(d, p) {
        const cur = (d.ext[CREST_EXT] as CrestState | undefined) ?? {};
        d.ext[CREST_EXT] = { ...cur, [p.unit]: { ca: p.ca } };
      },
    });
    r.event<{ unit: PieceId; reason: string }>({
      type: 'asl.crest.clear',
      apply(d, p) {
        const cur = d.ext[CREST_EXT] as CrestState | undefined;
        if (!cur || !(p.unit in cur)) return;
        const next = { ...cur };
        delete next[p.unit];
        if (Object.keys(next).length) d.ext[CREST_EXT] = next;
        else delete d.ext[CREST_EXT];
      },
    });

    // ---------------------------------------------------------------- Terrain fallback
    // When a map uses depression terrain ids (`gully`, `stream*`) not listed in the base Starter Kit terrain table,
    // resolve `hex.terrain` to `open` so `terrainOf()` never throws while `isDepression()` reads the raw map terrain.
    r.contribute({
      id: 'asl.depressions.fallbackTerrain',
      query: 'hex.terrain',
      layer: Layer.Base,
      when: ({ hex }, env) => {
        const raw = statics(env).map.hex(hex)?.terrain;
        return !!raw && DEPRESSION_TERRAINS.has(raw) && !statics(env).terrain[raw];
      },
      apply: () => 'open',
    });

    // ---------------------------------------------------------------- B19.2 / B20.2 / B20.9: Depression elevation
    r.contribute({
      id: 'asl.depressions.height',
      query: 'loc.height',
      ref: 'ASLRB B19.2, B20.2, B20.9',
      apply(v, { loc }, env) {
        if (!isGroundLoc(loc) || !isDepression(env, loc)) return v;
        if (personnelAt(env, loc).some((p) => inCrest(env, p.id))) return levelOf(env, loc);
        return levelOf(env, loc) - 1;
      },
    });

    // ---------------------------------------------------------------- B19.4 / B20.4: Depression movement costs
    // Entry into a Depression costs 2 MF (gully/dry stream), 3 MF (shallow/default stream), or 4 MF (deep stream).
    r.contribute({
      id: 'asl.depressions.enterCost',
      query: 'move.cost',
      layer: Layer.Base + 5,
      ref: 'ASLRB B19.4, B20.4',
      label: ({ to }, env) => `${depressionEntryMf(rawTerrainId(env, to))} MF entering Depression`,
      when: ({ to, loc }, env) => isGroundLoc(loc ?? to) && isDepression(env, to),
      apply: (_v, { to }, env) => depressionEntryMf(rawTerrainId(env, to)),
    });

    // Moving along a contiguous Depression (Depression -> Depression) has no elevation penalty,
    // and exiting a Depression to higher ground pays COT + 1 rather than doubling COT.
    r.suppress<'move.cost'>({
      id: 'asl.depressions.noCrestDouble',
      query: 'move.cost',
      target: 'sk2.move.crest',
      ref: 'ASLRB B19.4, B20.45',
      when: ({ unit, from, off, to, loc }, env) => {
        const src = from ?? off;
        if (!src || !isGroundLoc(loc ?? to)) return false;
        // Contiguous Depression -> Depression: no elevation penalty.
        if (isDepression(env, src) && isDepression(env, to)) return true;
        // Exiting a Depression (while IN it) to higher ground: COT + 1 instead of doubled COT.
        if (isDepression(env, src) && !isDepression(env, to) && !inCrest(env, unit)) return true;
        // Entering a Hill Depression whose IN-Depression level is not higher than `src`.
        if (!isDepression(env, src) && isDepression(env, to) && levelOf(env, to) - 1 <= levelOf(env, src)) return true;
        return false;
      },
    });

    // Exiting a Depression to higher ground pays COT + 1 MF (B19.4).
    r.contribute({
      id: 'asl.depressions.exitCost',
      query: 'move.cost',
      layer: Layer.Base + 60,
      ref: 'ASLRB B19.4, B20.45',
      label: '+1 MF exiting Depression to higher ground',
      when: ({ unit, from, to, loc }, env) => {
        if (!from || !isGroundLoc(loc ?? to)) return false;
        if (!isDepression(env, from) || isDepression(env, to)) return false;
        const unitHeight = inCrest(env, unit) ? levelOf(env, from) : levelOf(env, from) - 1;
        return levelOf(env, to) > unitHeight;
      },
      apply: (v) => v + 1,
    });

    // ---------------------------------------------------------------- B19.2 & B20.92: Depression and Crest TEM
    // Units in Crest status receive +2 TEM against Direct Fire crossing their 3 protected frontal hexsides.
    r.contribute({
      id: 'asl.depressions.crestTem',
      query: 'fire.unitDrm',
      ref: 'ASLRB B20.92',
      label: '+2 TEM (Crest)',
      when: ({ attack, unit }, env) => {
        if (!inCrest(env, unit) || attack.snap || partsFt(env, attack)) return false;
        if (attack.ordnance?.indirect || attack.ordnance?.targetType === 'ITT') return false;
        if (attack.parts.length === 0) return false;
        return attack.parts.every((p) => {
          const fl = locOf(env.state, pieceOf(env, p.firer));
          return !!fl && crestProtects(env, unit, fl);
        });
      },
      apply(v, { attack, unit }, env) {
        const tem = env.query('hex.tem', { hex: attack.target }, 0);
        let drm = v + 2;
        if (!attack.ordnance?.airBurst) drm -= Math.max(0, tem);
        if (tem <= 0 && heightAdvantage(env, attack)) drm -= 1;
        if (ffmoApplies(env, attack) && !isPinned(pieceOf(env, unit))) drm += 1;
        return drm;
      },
    });

    // Units IN a Depression (not in Crest) receive +1 TEM against non-Depression fire, or 0 vs fire from along the Depression.
    r.contribute({
      id: 'asl.depressions.inTem',
      query: 'fire.unitDrm',
      ref: 'ASLRB B19.2',
      label: '+1 TEM (Depression)',
      when: ({ attack, unit }, env) => {
        if (!isGroundLoc(attack.target) || !isDepression(env, attack.target)) return false;
        if (inCrest(env, unit) || attack.snap || partsFt(env, attack)) return false;
        if (attack.ordnance?.targetType === 'ITT') return false;
        if (attack.parts.length === 0) return false;
        return attack.parts.every((p) => {
          const fl = locOf(env.state, pieceOf(env, p.firer));
          return !!fl && (!isDepression(env, fl) || inCrest(env, p.firer));
        });
      },
      apply(v, { attack, unit }, env) {
        const tem = env.query('hex.tem', { hex: attack.target }, 0);
        if (tem >= 1 && !attack.ordnance?.airBurst) return v;
        let drm = v + 1;
        if (tem <= 0 && heightAdvantage(env, attack)) drm -= 1;
        if (ffmoApplies(env, attack) && !isPinned(pieceOf(env, unit))) drm += 1;
        return drm;
      },
    });

    // ---------------------------------------------------------------- B20.91 / B20.93: Crest claim & drop actions
    r.contribute({
      id: 'asl.depressions.moreToDo',
      query: 'move.moreToDo',
      apply(v, _ctx, env) {
        if (v) return v;
        const ms = moveState(env);
        if (!ms?.hex || ms.vehicle || ms.halted || !isDepression(env, ms.hex)) return false;
        return ms.units.some((u) => !crestDropIllegal(env, u) || [0, 1, 2, 3, 4, 5].some((ca) => !crestClaimIllegal(env, u, ca)));
      },
    });

    r.action<CrestClaimAction>({
      type: 'crest.claim',
      decisionKinds: [PHASE_DECISION],
      legal(env) {
        const phase = env.state.phase;
        if (phase !== 'MPh' && phase !== 'APh') return [];
        const ms = phase === 'MPh' ? moveState(env) : undefined;
        const units = ms
          ? ms.units
          : Object.values(env.state.pieces)
              .filter((p) => p.side === env.state.attacker && p.loc.kind === 'hex' && isDepression(env, p.loc.hex))
              .sort(byId)
              .map((p) => p.id);
        const out: { type: 'crest.claim'; unit: PieceId; ca: number }[] = [];
        for (const unit of units) {
          for (let ca = 0; ca < 6; ca++) {
            if (!crestClaimIllegal(env, unit, ca)) out.push({ type: 'crest.claim', unit, ca });
          }
        }
        return out;
      },
      validate: (env, a) => (a.side !== env.state.attacker ? 'Not your phase' : crestClaimIllegal(env, a.unit, a.ca)),
      resolve(ctx, a) {
        if (ctx.state.phase === 'MPh') {
          const ms = moveState(ctx);
          if (ms) {
            spendInPlace(ctx, ms, 2, {});
            ctx.emit('asl.crest.set', { unit: a.unit, ca: a.ca });
            afterMfExpenditure(ctx);
            return;
          }
          ctx.emit('asl.crest.set', { unit: a.unit, ca: a.ca });
          setTags(ctx, a.unit, { [T.moved]: true });
          return;
        }
        ctx.emit('asl.crest.set', { unit: a.unit, ca: a.ca });
        setTags(ctx, a.unit, { advanced: true });
      },
    });

    r.action<CrestDropAction>({
      type: 'crest.drop',
      decisionKinds: [PHASE_DECISION],
      legal(env) {
        const phase = env.state.phase;
        if (phase !== 'MPh' && phase !== 'APh') return [];
        const ms = phase === 'MPh' ? moveState(env) : undefined;
        const units = ms
          ? ms.units
          : Object.keys(crestState(env)).sort();
        const out: { type: 'crest.drop'; unit: PieceId }[] = [];
        for (const unit of units) {
          if (!crestDropIllegal(env, unit)) out.push({ type: 'crest.drop', unit });
        }
        return out;
      },
      validate: (env, a) => (a.side !== env.state.attacker ? 'Not your phase' : crestDropIllegal(env, a.unit)),
      resolve(ctx, a) {
        if (ctx.state.phase === 'MPh') {
          const ms = moveState(ctx);
          if (ms) {
            spendInPlace(ctx, ms, 1, { residualDrmHere: null });
            clearCrest(ctx, a.unit, 'dropped');
            afterMfExpenditure(ctx);
            return;
          }
          clearCrest(ctx, a.unit, 'dropped');
          setTags(ctx, a.unit, { [T.moved]: true });
          return;
        }
        clearCrest(ctx, a.unit, 'dropped');
        setTags(ctx, a.unit, { advanced: true });
      },
    });

    // ---------------------------------------------------------------- B20.93 / B20.95–B20.96: Lose Crest on move or break
    r.on<{ id: PieceId }>({
      id: 'asl.depressions.clearOnMove',
      event: 'piece.moved',
      handler(ctx, ev) {
        clearCrest(ctx, ev.payload.id, 'moved');
      },
    });
    r.on<{ id: PieceId; tags: Record<string, unknown> }>({
      id: 'asl.depressions.clearOnBreak',
      event: 'piece.tagged',
      handler(ctx, ev) {
        if (ev.payload.tags[T.broken] === true) clearCrest(ctx, ev.payload.id, 'broken');
      },
    });
    r.on<{ id: PieceId }>({
      id: 'asl.depressions.clearOnEliminated',
      event: 'piece.eliminated',
      handler(ctx, ev) {
        clearCrest(ctx, ev.payload.id, 'eliminated');
      },
    });
  },
};
