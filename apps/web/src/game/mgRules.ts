import type { GameState, HexId, PieceId, QueryEnv, SideId } from '@asl/engine';
import {
  arcsFor,
  arcNeighbours,
  fieldOfFireWeapon,
  inMgCa,
  locOf,
  scenarioRuleset,
  computeLane,
  defOf,
  dmCapable,
  fireLanes,
  hexOfLoc,
  hexPixel,
  statics as staticsOf,
  isSwMg,
  laneGrains,
  laneHindrances,
  laneState,
  mgCaOf,
  mgHelperIllegal,
  smc,
  type FireDeclaration,
  type FireMode,
  type MgCa,
  type LaneGrain,
  type Statics,
} from '@asl/rules';
import type { LaneDrawing } from '../board/fireLaneArt';

/*
 * The MG rules in the app (ASLRB A9.12, A9.21, A9.22-A9.223, A9.73, A9.8): what the fire panel offers (a Fire Lane box per MG,
 * the second SMC on a SMC's MG), the Fire Lane placement step, the lanes and fixed arcs drawn on the board, the Snap Shot
 * choice of an Alternate Hex Grain lane, and the weapon entries of the wheel. The rules decide every refusal; these functions
 * only word what the engine says.
 */

export interface LaneChoice {
  mg: PieceId;
  label: string;
  disabled: boolean;
  hint: string;
}

const LANE_HINT = 'Declared with this attack; after the dice, place it along a Hex Grain (or Alternate Hex Grain) through the target, in or beyond it (ASLRB A9.22)';

/**
 * The Fire Lane box of each SW MG in a Defensive First Fire declaration: enabled when that MG may lay one with this attack,
 * greyed with the engine's reason otherwise (marked First Fire, beyond Normal Range, another level, a lone SMC, pinned ...).
 */
export function laneChoices(env: QueryEnv, decl: FireDeclaration, mode: FireMode, side: SideId, name: (id: PieceId) => string): LaneChoice[] {
  return decl.sw
    .filter((mg) => isSwMg(env, mg))
    .map((mg) => {
      const why = env.query('fire.laneIllegal', { decl: { ...decl, fireLane: [mg] }, mode, side }, 'No Fire Lanes in the Starter Kit (ASLRB A9.22)');
      return { mg, label: `Fire Lane (${name(mg)})`, disabled: !!why, hint: why ?? LANE_HINT };
    });
}

/** The Fire button's words: "Fire (HMG lays a Fire Lane)" when the declaration lays any. */
export function fireButtonLabel(decl: FireDeclaration, name: (id: PieceId) => string, base = 'Fire'): string {
  const lanes = decl.fireLane ?? [];
  if (!lanes.length) return base;
  return `${base} (${lanes.map(name).join(', ')} ${lanes.length === 1 ? 'lays a Fire Lane' : 'each lay a Fire Lane'})`;
}

export interface HelperChoice {
  mg: PieceId;
  helper: PieceId;
  label: string;
  disabled: boolean;
  hint: string;
}

/** The second SMC who may fire a SMC's MG with him at full FP (ASLRB A9.12; SK1/SK4 4.1), one box per MG and SMC there. */
export function helperChoices(env: QueryEnv, decl: FireDeclaration, mode: FireMode, side: SideId, name: (id: PieceId) => string): HelperChoice[] {
  const out: HelperChoice[] = [];
  for (const mg of decl.sw) {
    const w = env.state.pieces[mg];
    if (!w || w.loc.kind !== 'held') continue;
    const holder = env.state.pieces[w.loc.by];
    if (!holder || !smc(env, holder)) continue;
    const d = defOf(env, w) as { type?: string };
    if (!['LMG', 'MMG', 'HMG'].includes(d.type ?? '')) continue;
    const at = JSON.stringify(holder.loc);
    for (const p of Object.values(env.state.pieces)) {
      if (p.id === holder.id || p.side !== side || !smc(env, p) || JSON.stringify(p.loc) !== at) continue;
      const why = mgHelperIllegal(env, mg, p.id, mode, side) ?? (decl.directors?.includes(p.id) ? `${name(p.id)} is directing this attack` : null);
      out.push({
        mg,
        helper: p.id,
        label: `${name(p.id)} helps fire the ${name(mg)}: full FP; he loses his leadership this phase (A9.12)`,
        disabled: !!why,
        hint: why ?? 'Two SMC stacked together fire one MG at full FP; alone a SMC fires it as Area Fire (ASLRB A9.12; SK1 4.1)',
      });
    }
  }
  return out;
}

export interface MgWheelEntry {
  kind: 'lane' | 'helper';
  label: string;
  /** The declaration this entry fires: the group's, with the MG's Fire Lane or its second SMC. */
  decl: FireDeclaration;
  disabled: boolean;
  hint: string;
}

/**
 * The MG entries of the wheel on the target, beside the plain fire entries (full ASL): in Defensive First Fire "Fire + Fire
 * Lane (HMG)" for each SW MG of the group (A9.22), and in any fire phase "Fire the MMG with 9-2 and 8-0 (full FP)" for a SMC's
 * MG another SMC may help fire (A9.12). Each is disabled with the reason `refuse` (the engine's `fire.illegal` for that very
 * declaration, so an entry is live exactly when the engine takes it) or the helper's own. A lane from a SMC's MG brings
 * the first SMC who may help, since a lone SMC does not fully man it.
 */
export function mgWheelEntries(env: QueryEnv, decl: FireDeclaration, mode: FireMode, side: SideId, firstFire: boolean, name: (id: PieceId) => string, refuse: (d: FireDeclaration) => string | null): MgWheelEntry[] {
  const out: MgWheelEntry[] = [];
  const helpers = helperChoices(env, decl, mode, side, name);
  if (firstFire) {
    for (const c of laneChoices(env, decl, mode, side, name)) {
      const help = helpers.find((h) => h.mg === c.mg && !h.disabled);
      const d: FireDeclaration = { ...decl, fireLane: [c.mg], ...(help ? { mgHelpers: { ...decl.mgHelpers, [c.mg]: help.helper } } : {}) };
      const why = refuse(d);
      out.push({ kind: 'lane', label: `Fire + Fire Lane (${name(c.mg)})${help ? ` with ${name(help.helper)}` : ''}`, decl: d, disabled: !!why, hint: why ?? c.hint });
    }
  }
  for (const h of helpers) {
    const d: FireDeclaration = { ...decl, mgHelpers: { ...decl.mgHelpers, [h.mg]: h.helper } };
    const why = h.disabled ? h.hint : refuse(d);
    const holder = env.state.pieces[env.state.pieces[h.mg]?.loc.kind === 'held' ? (env.state.pieces[h.mg]!.loc as { by: PieceId }).by : ''];
    const smcName = (id: PieceId) => name(id).replace(/ leader$/, '');
    out.push({ kind: 'helper', label: `Fire the ${name(h.mg)} with ${holder ? `${smcName(holder.id)} and ` : ''}${smcName(h.helper)} (full FP)`, decl: d, disabled: !!why, hint: why ?? `${h.label}. ${h.hint}` });
  }
  return out;
}

export interface LanePreview {
  grain: LaneGrain;
  to: HexId;
  label: string;
  /** The MG's hex, the grain's hexes from it to the counter, the counter's FP (A9.22). */
  from: HexId;
  path: HexId[];
  fp: number;
  /** FP per hex where the lane would exert it, and the hexes of its grain where it would not (out of LOS or range). */
  chips: { hex: HexId; fp: number }[];
  gaps: HexId[];
}

const GRAIN_NAME: Record<LaneGrain, string> = { hex: 'Hex Grain', 'alt-left': 'Alternate Hex Grain, left', 'alt-right': 'Alternate Hex Grain, right' };

/** The placements of the pending Fire Lane, each with what it would exert (A9.22, A9.221): the `fireLane` decision's options. */
export function lanePreviews(env: QueryEnv, label: (hex: HexId) => string): LanePreview[] {
  const p = laneState(env).pending?.[0];
  const w = p ? env.state.pieces[p.mg] : undefined;
  if (!p || !w || w.loc.kind !== 'held') return [];
  const holder = env.state.pieces[w.loc.by];
  if (!holder || holder.loc.kind !== 'hex') return [];
  const out: LanePreview[] = [];
  const seen = new Set<string>();
  for (const g of laneGrains(env, holder.loc.hex, hexOfLoc(p.target))) {
    for (const to of g.placements) {
      const key = `${g.grain}|${to}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const lane = computeLane(env, p, g.grain, to);
      if (!lane) continue;
      const lit = new Set(lane.locs.map((l) => hexOfLoc(l.loc)));
      out.push({ grain: g.grain, to, label: `${GRAIN_NAME[g.grain]} to ${label(to)}`, from: hexOfLoc(holder.loc.hex), path: lane.path, fp: lane.fp, chips: lane.locs.map((l) => ({ hex: hexOfLoc(l.loc), fp: l.fp })), gaps: lane.path.filter((h) => !lit.has(h)) });
    }
  }
  return out;
}

/** The placement hovered in the `fireLane` step, as the board draws it (amber, its counter ghosted). */
export const previewDrawing = (p: LanePreview, id: string): LaneDrawing => ({ id, from: p.from, grain: p.grain, path: p.path, end: p.to, chips: p.chips, gaps: p.gaps, fp: p.fp, preview: true });

/** The letter the next lane will take (A9.22: the lanes in place take A, B, ... in turn). */
export const nextLaneId = (env: QueryEnv): string => String.fromCharCode(65 + fireLanes(env).length);

/**
 * Every grain the pending lane's counter may go along, for the board to draw faint in the `fireLane` step (A9.22, A9.221):
 * the Hex Grain and each side of an Alternate Hex Grain through the MG's hex and the target hex, out to the last hex the
 * counter may go in, with those hexes ringed. The counter may lie beyond the MG's Normal Range, where it exerts nothing.
 */
export function laneGrainHints(env: QueryEnv): LaneDrawing[] {
  const p = laneState(env).pending?.[0];
  const w = p ? env.state.pieces[p.mg] : undefined;
  if (!p || !w || w.loc.kind !== 'held') return [];
  const holder = env.state.pieces[w.loc.by];
  if (!holder || holder.loc.kind !== 'hex') return [];
  const from = hexOfLoc(holder.loc.hex);
  return laneGrains(env, from, hexOfLoc(p.target)).flatMap((g) => {
    const last = g.placements[g.placements.length - 1];
    if (!last) return [];
    return [{ id: `${g.grain}-${g.k}`, from, grain: g.grain, path: g.path.slice(0, g.path.indexOf(last) + 1), end: last, chips: [], gaps: [], fp: 0, faint: true, placements: g.placements }];
  });
}

/** The placements of the `fireLane` step whose counter goes in hex `to`: one on a Hex Grain, the left and right of an Alternate. */
export const placementsAt = (previews: LanePreview[], to: HexId): LanePreview[] => previews.filter((p) => p.to === to);

/** The placement chosen at a hex: its Hex Grain one, else the side asked for (the left when that side has none). */
export function placementFor(previews: LanePreview[], to: HexId, side: 'alt-left' | 'alt-right'): LanePreview | null {
  const here = placementsAt(previews, to);
  return here.find((p) => p.grain === 'hex') ?? here.find((p) => p.grain === side) ?? here[0] ?? null;
}

/**
 * Where the on-map handles of a chosen placement go, as screen angles (degrees clockwise from up, the map turned by
 * `rotation`) about the counter's hex: Place straight on beyond it, away from the MG; on an Alternate Hex Grain, Left and
 * Right on the two sides of its line of fire, each over the hexes that side includes (A9.221). A handle whose spot would fall
 * on a hex holding counters (`occupied`) swings round, by 30° at a time and staying on its side, to a free one if there is one.
 */
export function placementHandles(env: QueryEnv, here: LanePreview[], rotation: number, occupied: (hex: HexId) => boolean = () => false, dist = 0.9): { place: number; sides: { grain: 'alt-left' | 'alt-right'; angle: number }[] } | null {
  const first = here[0];
  if (!first) return null;
  const map = staticsOf(env).map;
  const px = (h: HexId) => hexPixel(map.hex(h)!.cube);
  const a = px(first.from);
  const b = px(first.to);
  const fwd = Math.atan2(b.x - a.x, -(b.y - a.y));
  const deg = (r: number) => ((((r * 180) / Math.PI + rotation) % 360) + 360) % 360;
  const step = Math.hypot(px(first.path[0]!).x - a.x, px(first.path[0]!).y - a.y);
  // The hex a handle at map angle `r` would sit over: the neighbour of the counter's hex nearest its spot.
  const over = (r: number): HexId | null => {
    const x = b.x + Math.sin(r) * dist * step;
    const y = b.y - Math.cos(r) * dist * step;
    let best: HexId | null = null;
    let bd = Math.hypot(x - b.x, y - b.y);
    for (const n of map.neighbors(first.to)) {
      const c = px(n);
      const d = Math.hypot(x - c.x, y - c.y);
      if (d < bd) [best, bd] = [n, d];
    }
    return best;
  };
  const free = (r: number) => {
    const h = over(r);
    return !h || !occupied(h);
  };
  const D = Math.PI / 6;
  const pick = (base: number, swings: number[]) => {
    for (const k of swings) if (free(base + k * D)) return base + k * D;
    return base;
  };
  const sides = here.flatMap((p) => {
    if (p.grain === 'hex') return [];
    // The zigzag's hex before the counter's lies off the line, on the side the lane includes.
    const off = p.path[p.path.length - 2];
    if (!off) return [];
    const o = px(off);
    const cross = (b.x - a.x) * (o.y - b.y) - (b.y - a.y) * (o.x - b.x);
    const sign = cross > 0 ? 1 : -1;
    // Straight out to its side first, then toward the front or the back, never across the line of fire.
    return [{ grain: p.grain as 'alt-left' | 'alt-right', angle: deg(pick(fwd + sign * (Math.PI / 2), [0, -sign, sign, -2 * sign, 2 * sign])) }];
  });
  return { place: deg(pick(fwd, [0, 1, -1])), sides };
}

export interface LaneOnBoard {
  id: string;
  mg: PieceId;
  from: HexId;
  end: HexId;
  chips: { hex: HexId; text: string }[];
  gaps: HexId[];
}

/** The lanes in place, for the board: "FL A 4" on each hex where it exerts FP, its gaps, the counter at its end (A9.22). */
export function lanesOnBoard(env: QueryEnv): LaneOnBoard[] {
  return fireLanes(env).map((l) => {
    const lit = new Set(l.locs.map((x) => hexOfLoc(x.loc)));
    return {
      id: l.id,
      mg: l.mg,
      from: hexOfLoc(l.from),
      end: l.end,
      chips: l.locs.map((x) => ({ hex: hexOfLoc(x.loc), text: `FL ${l.id} ${x.fp}` })),
      gaps: l.path.filter((h) => !lit.has(h)),
    };
  });
}

/** The lanes in place as the board draws them: ribbon, chips, gaps and counter (A9.22). */
export function laneDrawings(env: QueryEnv): LaneDrawing[] {
  return fireLanes(env).map((l) => {
    const lit = new Set(l.locs.map((x) => hexOfLoc(x.loc)));
    return { id: l.id, from: hexOfLoc(l.from), grain: l.grain, path: l.path, end: l.end, chips: l.locs.map((x) => ({ hex: hexOfLoc(x.loc), fp: x.fp })), gaps: l.path.filter((h) => !lit.has(h)), fp: l.fp };
  });
}

/**
 * The move preview's pill for each lane that exerts FP in hex `hex` (a step there is attacked by it, A9.222): its FP and the
 * Hard Hindrances between the MG and the hex, which are DRM to it (Soft ones are not): "Fire Lane A: 2 FP, +1 orchard".
 */
export function lanePills(env: QueryEnv, hex: HexId): string[] {
  return fireLanes(env).flatMap((l) =>
    l.locs
      .filter((x) => hexOfLoc(x.loc) === hex)
      .map((x) => {
        const drm = laneHindrances(env, l, x.loc).map((h) => `+${h.drm} ${h.terrain.replace(/[-_]/g, ' ')}`);
        return `Fire Lane ${l.id}: ${x.fp} FP${drm.length ? `, ${drm.join(', ')}` : ''}`;
      }),
  );
}

/** StackPeek's lines for the lanes in a hex (where two or more cross, their owner picks the order, A9.222), and the counter if it lies there. */
export function lanePeekLines(env: QueryEnv, hex: HexId, name: (id: PieceId) => string, label: (hex: HexId) => string): { id: string; text: string }[] {
  return fireLanes(env).flatMap((l) => {
    const fp = l.locs.filter((x) => hexOfLoc(x.loc) === hex);
    const counter = l.end === hex ? '; its counter lies here' : '';
    const from = `from the ${name(l.mg)} in ${label(hexOfLoc(l.from))}`;
    if (fp.length) return fp.map((x) => ({ id: l.id, text: `Fire Lane ${l.id}: ${x.fp} FP ${from}; attacks after the hex's Residual FP${counter} (A9.222)` }));
    if (l.path.includes(hex)) return [{ id: l.id, text: `Fire Lane ${l.id}: no FP here (out of the ${name(l.mg)}'s LOS or Normal Range)${counter} (A9.22)` }];
    return [];
  });
}

/** What a Location holds of lanes, in the order they attack (A9.222), for StackPeek and the move preview pill. */
export function lanesAt(env: QueryEnv, loc: string): string[] {
  return fireLanes(env).flatMap((l) => l.locs.filter((x) => x.loc === loc).map((x) => `Fire Lane ${l.id}: ${x.fp} FP (A9.22)`));
}

/** The DEFENDER's choices for a crossing of an Alternate Hex Grain lane's line of fire (A9.221). */
export function laneSnapChoices(env: QueryEnv, label: (loc: string) => string): { type: 'fireLane.snap' | 'fireLane.inHex'; lane: string; label: string; hint: string }[] {
  const lanes = fireLanes(env);
  return (laneState(env).offers ?? []).flatMap((o) => {
    const fp = lanes.find((l) => l.id === o.lane)?.locs.find((x) => x.loc === o.loc)?.fp ?? 0;
    const inHexFp = o.inHex ? (lanes.find((l) => l.id === o.lane)?.locs.find((x) => x.loc === o.inHex)?.fp ?? 0) : 0;
    return [
      { type: 'fireLane.snap' as const, lane: o.lane, label: `Fire Lane ${o.lane}: Snap Shot at ${label(o.hexside[0])}-${label(o.hexside[1])} (${fp} FP, not halved)`, hint: 'At the hexside crossed along its line of fire: no TEM, FFNAM or FFMO of the hex entered; its FP not halved (ASLRB A9.221)' },
      ...(o.inHex ? [{ type: 'fireLane.inHex' as const, lane: o.lane, label: `Fire Lane ${o.lane}: in ${label(o.inHex)} (${inHexFp} FP)`, hint: 'The lane\'s attack in the Location entered, with its TEM, FFNAM and FFMO; taken if you pass (ASLRB A9.221, A9.222)' }] : []),
    ];
  });
}

/**
 * The `fireLaneOrder` step (A9.222: where Fire Lanes intersect "each Fire Lane Residual FP attack must be resolved separately
 * (in an order chosen by the firer)"): the lanes in place with those the owner may pick next lit, for the board.
 */
export function orderDrawings(env: QueryEnv, lanes: readonly string[]): LaneDrawing[] {
  return laneDrawings(env).map((d) => (lanes.includes(d.id) ? { ...d, lit: true } : d));
}

export interface OrderHandle {
  lane: string;
  /** Screen angle (degrees clockwise from up, the map turned by `rotation`) about the Location's hex: back along the lane. */
  angle: number;
  hint: string;
}

/**
 * The on-map handles of the `fireLaneOrder` step: one per lane the owner may pick next, on the Location's hex, pointing back
 * along that lane toward its MG; two lanes from the same direction are spread 30° apart.
 */
export function orderHandles(env: QueryEnv, loc: string, lanes: readonly string[], rotation: number, name: (id: PieceId) => string, label: (hex: HexId) => string): OrderHandle[] {
  const map = staticsOf(env).map;
  const px = (h: HexId) => hexPixel(map.hex(h)!.cube);
  const at = hexOfLoc(loc);
  const b = px(at);
  const used: number[] = [];
  const out: OrderHandle[] = [];
  for (const l of fireLanes(env).filter((x) => lanes.includes(x.id))) {
    const a = px(hexOfLoc(l.from));
    let deg = ((((Math.atan2(a.x - b.x, -(a.y - b.y)) * 180) / Math.PI + rotation) % 360) + 360) % 360;
    for (let k = 1; used.some((u) => Math.abs(((u - deg + 540) % 360) - 180) < 20) && k < 12; k++) deg = (deg + (k % 2 ? 30 * k : -30 * k) + 360) % 360;
    used.push(deg);
    const fp = l.locs.find((x) => x.loc === loc)?.fp ?? 0;
    out.push({ lane: l.id, angle: deg, hint: `Fire Lane ${l.id} (the ${name(l.mg)} in ${label(hexOfLoc(l.from))}) attacks next here with ${fp} FP; the others follow in the order you pick (ASLRB A9.222)` });
  }
  return out;
}

/**
 * The spray's Fire Lane entries of the wheel (full ASL, Defensive First Fire): "Spray K8 and L8 + Fire Lane (MMG)" for each SW
 * MG of the group (A9.22; Q&A [K33] to A8.15, A9.22 & A9.5), each greyed with the engine's reason for that very declaration.
 */
export function sprayLaneEntries(env: QueryEnv, decl: FireDeclaration, side: SideId, name: (id: PieceId) => string, label: (loc: string) => string, refuse: (d: FireDeclaration) => string | null): MgWheelEntry[] {
  if (decl.spray === undefined) return [];
  return mgWheelEntries(env, decl, 'first', side, true, name, refuse)
    .filter((e) => e.kind === 'lane')
    .map((e) => ({ ...e, label: e.label.replace(/^Fire \+ /, `Spray ${label(decl.target)} and ${label(decl.spray!)} + `), hint: e.disabled ? e.hint : `${e.hint}. The lane's grain runs through the Location of the moving unit, not the other alone (Q&A to A9.5)` }));
}

/** The weapon's fixed arc this phase (A9.21), worded for its counter and the wheel: "CA hexspine 2" or "CA up the stairs". */
export function arcNote(env: QueryEnv, weapon: PieceId): string | null {
  const ca = mgCaOf(env.state.pieces[weapon]);
  if (ca === undefined) return null;
  return ca === 'up' || ca === 'down' ? `Field of Fire: ${ca} the stairwell only (A9.21)` : `Field of Fire: Covered Arc fixed this phase (A9.21)`;
}

export interface WeaponEntry {
  type: 'dm.dismantle' | 'dm.assemble' | 'sw.malfunction';
  label: string;
  disabled: boolean;
  hint: string;
}

/**
 * The wheel's dm and deliberate-malfunction entries for weapon `id` (A9.8, A9.73), each disabled with the engine's reason
 * (`check`: null when legal). Only weapons that may be dismantled get the dm entry.
 */
export function weaponEntries(env: QueryEnv, id: PieceId, name: string, check: (a: { type: string; sw: PieceId }) => string | null): WeaponEntry[] {
  const p = env.state.pieces[id];
  if (!p) return [];
  const out: WeaponEntry[] = [];
  if (dmCapable(env, p)) {
    const dm = p.tags['dismantled'] === true;
    const type = dm ? 'dm.assemble' : 'dm.dismantle';
    const why = check({ type, sw: id });
    out.push({ type, label: `${dm ? 'Assemble' : 'Dismantle'} ${name} (A9.8)`, disabled: !!why, hint: why ?? (dm ? 'Put it back together: a use of the SW with all its ROF this phase (ASLRB A9.8)' : 'Half its PP (a 76-82mm mortar a five PP SW); it cannot fire until reassembled, but a German MMG/HMG fires as a LMG; a use of the SW this phase (ASLRB A9.8)') });
  }
  const why = check({ type: 'sw.malfunction', sw: id });
  out.push({ type: 'sw.malfunction', label: `Malfunction ${name} (A9.73)`, disabled: !!why, hint: why ?? 'Instead of firing it: flipped to its malfunctioned side, repaired as any other (ASLRB A9.73)' });
  return out;
}

/**
 * The fixed arcs of SW MGs this phase (ASLRB A9.21, the `mgCa` tag: a hexspine; a stairwell's 'up'/'down' has no wedge): the
 * hex of the unit holding each, the hexspine and the weapon's nationality. A weapon marked Prep or Advancing Fire fires no
 * more this phase, nor does one that has laid a Fire Lane (A9.22), so its arc restricts nothing and is not drawn.
 */
export function mgFieldsOfFire(s: GameState, statics: Statics): { weapon: PieceId; hex: HexId; spine: number; nat: string }[] {
  const out: { weapon: PieceId; hex: HexId; spine: number; nat: string }[] = [];
  const lanes = laneState({ state: s, statics } as unknown as QueryEnv);
  const laying = new Set([...lanes.lanes.map((l) => l.mg), ...(lanes.pending ?? []).map((l) => l.mg)]);
  for (const p of Object.values(s.pieces)) {
    const ca = p.tags['mgCa'];
    if (typeof ca !== 'number' || p.loc.kind !== 'held' || p.tags['fire'] === 'prep' || p.tags['fire'] === 'adv' || laying.has(p.id)) continue;
    const holder = s.pieces[p.loc.by];
    if (!holder || holder.loc.kind !== 'hex') continue;
    out.push({ weapon: p.id, hex: hexOfLoc(holder.loc.hex), spine: ca, nat: defOf({ statics }, p).nationality });
  }
  return out;
}

export interface FieldOfFireChoice {
  weapon: PieceId;
  from: string;
  arcs: { value: MgCa; hexes: string[] }[];
}

/** Legal arcs of each weapon whose Field of Fire has not yet been chosen (ASLRB A9.21). */
function fieldOfFireOptions(env: QueryEnv, decl: FireDeclaration): FieldOfFireChoice[] {
  if (scenarioRuleset(staticsOf(env).scenario) !== 'full-asl') return [];
  const map = staticsOf(env).map;
  return [...new Set(decl.sw)].flatMap((weapon) => {
    const p = env.state.pieces[weapon];
    if (!fieldOfFireWeapon(env, weapon) || mgCaOf(p) !== undefined || decl.mgCa?.[weapon] !== undefined) return [];
    const from = locOf(env.state, p!)!;
    const arcs = arcsFor(env, from, decl.target).filter((ca) => decl.spray === undefined || inMgCa(env, from, ca, decl.spray));
    if (!arcs.length) return [];
    return [{ weapon, from, arcs: arcs.map((value) => ({ value, hexes: typeof value === 'number'
      ? arcNeighbours(map.hex(hexOfLoc(from))!.cube, value).map((c) => [...map.hexes()].find((h) => h.cube.q === c.q && h.cube.r === c.r)?.id ?? 'offboard')
      : [] })) }];
  });
}

/** Ambiguous arcs require an explicit choice before the dice are rolled. */
export const fieldOfFireChoices = (env: QueryEnv, decl: FireDeclaration): FieldOfFireChoice[] =>
  fieldOfFireOptions(env, decl).filter((c) => c.arcs.length > 1);

/** A spray can force the other boundary arc: record it even when there is nothing to ask. */
export function withUnambiguousFieldOfFire(env: QueryEnv, decl: FireDeclaration): FireDeclaration {
  const fixed = fieldOfFireOptions(env, decl).filter((c) => c.arcs.length === 1);
  if (!fixed.length) return decl;
  return { ...decl, mgCa: { ...decl.mgCa, ...Object.fromEntries(fixed.map((c) => [c.weapon, c.arcs[0]!.value])) } };
}
