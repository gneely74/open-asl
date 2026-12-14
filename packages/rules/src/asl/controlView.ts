import type { Ctx, HexId, Piece, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { otherSide, statics } from '../common/pieces';
import { hexOfLoc, isGroundLoc, locKey, locationsOf, parseLoc, type LocId } from '../common/location';
import { CONTROL_UPDATED, nextControl, storedControl, type ControlState, type ControlUpdatedFn } from '../sk1/scenario';
import { isVisibleTo } from '../sk1/known';
import { T2 } from '../sk2/status';
import { T4 } from '../sk4/status';

/*
 * A26.15: "Control of a Location/hex/building by a concealed or HIP armed unit need not be declared until game end";
 * "Dummies can neither gain nor deny Control". Control as declared is Control as the units both sides may see give
 * it: a hidden unit, a unit beneath a "?" and a "?" itself neither gain nor deny it there. It is kept with its own
 * history (`asl.control.declared`), built only from what both seats see, so when it changes tells neither seat
 * anything new.
 *
 * Each seat is shown the true Control of what it holds, and the declared Control of the rest: a side always knows
 * what its own units hold (its hidden and concealed units included), and of the enemy's only what was declared. So a
 * German entering a building with a hidden Russian elsewhere in it reads the building as his (the Russian denial is
 * not declared), and a building a concealed Russian stack takes still reads as it did before. Victory Conditions are
 * judged on the truth (A26.15 "until game end"). A spectator sees the declared Control.
 *
 * What a side knows of Control is kept with its own history too (`known`, per side): built from all its own units and the
 * enemy units it sees, never from the truth. So each seat's view moves only on what that seat may know: a hidden enemy unit
 * that denies the side Control (an AFV entering a Location where a hidden Good Order MMC stays hidden after its PAATC, A12.41)
 * changes the truth, and nothing in that side's view or event stream. A Location verified (a unit revealed in it, a Search,
 * a Mopping Up) is set to the truth in every side's record, as in the declared one.
 */

const DECLARED = 'asl.control.declared';
const KNOWN = 'asl.control.known';
const NONE: ControlState = { hexes: {}, buildings: {} };
type Known = Record<SideId, ControlState>;

/**
 * Whether a unit takes part in declared Control: one both sides see, not hidden, not beneath a "?" (A26.15). None does
 * while the sides set up: a unit is placed before its OB "?" or its non-OB "?" goes on (A12.12), so Control declared then
 * would name the hex of every real concealed stack and none of a Dummy stack's. Declared Control is first taken once
 * setup is over (`sk1.scenario.begin` below), from the units seen then.
 */
function declaredUnit(env: QueryEnv, p: Piece): boolean {
  if (env.state.phase === 'setup') return false;
  if (p.tags[T2.hip] === true || p.tags[T4.concealed] === true) return false;
  const enemy = otherSide(env.state, p.side);
  return !enemy || isVisibleTo(env, p, enemy);
}

/** The building a hex is part of (its `buildingId`), or null. */
function buildingOf(env: QueryEnv, h: HexId): string | null {
  return statics(env).map.hex(h)?.buildingId ?? null;
}

const declaredOf = (env: QueryEnv): ControlState => (env.state.ext[DECLARED] as ControlState | undefined) ?? NONE;
const knownAll = (env: QueryEnv): Known | undefined => env.state.ext[KNOWN] as Known | undefined;

/**
 * Control as `side` knows it (its record), or, where no record was kept yet, as it was read before records were kept: the
 * truth where it is the side's, the declared Control elsewhere.
 */
function knownOf(env: QueryEnv, side: SideId): ControlState {
  const k = knownAll(env)?.[side];
  if (k) return k;
  const stored = storedControl(env);
  const declared = declaredOf(env);
  const pick = <T extends string>(truth: Record<T, SideId> | undefined, decl: Record<T, SideId> | undefined): Record<T, SideId> => {
    const out = {} as Record<T, SideId>;
    for (const key of new Set([...Object.keys(truth ?? {}), ...Object.keys(decl ?? {})]) as Set<T>) {
      const v = truth?.[key] === side ? side : decl?.[key];
      if (v !== undefined) out[key] = v;
    }
    return out;
  };
  const out: ControlState = { hexes: pick<HexId>(stored.hexes, declared.hexes), buildings: pick(stored.buildings, declared.buildings) };
  const afv = { ...(declared.afv ?? {}) };
  for (const [h, former] of Object.entries(stored.afv ?? {})) if (stored.hexes[h] === side) afv[h] = former;
  if (Object.keys(afv).length) out.afv = afv;
  const locations = pick(stored.locations, declared.locations);
  if (Object.keys(locations).length) out.locations = locations;
  return out;
}

/** Declared Control and each side's known Control after the units' present positions act on them; one event for all. */
function updateDeclared(ctx: Ctx) {
  const { next, changed } = nextControl(ctx, declaredOf(ctx), (p) => declaredUnit(ctx, p));
  const known: Known = {};
  let knownChanged = knownAll(ctx) === undefined;
  for (const side of ctx.state.sides) {
    const k = nextControl(ctx, knownOf(ctx, side), (p) => p.side === side || declaredUnit(ctx, p));
    known[side] = k.next;
    knownChanged = knownChanged || k.changed;
  }
  if (changed || knownChanged || ctx.state.ext[DECLARED] === undefined) ctx.emit('asl.control.declared', { state: next, known });
}

/** Every side's known Control set to `f` of it (a verification: what is verified is known to all). */
function verifyKnown(ctx: Ctx, f: (c: ControlState) => ControlState): Known {
  const out: Known = {};
  for (const side of ctx.state.sides) out[side] = f(knownOf(ctx, side));
  return out;
}

/** The declared and known Control of a unit's hex, building and Location set to the truth: it has been verified (A26.15). */
function verify(ctx: Ctx, unit: string) {
  const p = ctx.state.pieces[unit];
  if (!p || p.loc.kind !== 'hex') return;
  const truth = storedControl(ctx);
  const h = p.loc.hex;
  const building = buildingOf(ctx, h);
  const loc = locKey(p.loc);
  const set = <T extends string>(rec: Record<T, SideId> | undefined, k: T | null, v: SideId | undefined): Record<T, SideId> | undefined => {
    if (k === null || rec?.[k] === v) return rec;
    const out = { ...(rec ?? ({} as Record<T, SideId>)) };
    if (v === undefined) delete out[k];
    else out[k] = v;
    return out;
  };
  const apply = (c: ControlState): ControlState => {
    const next: ControlState = { ...c, hexes: set(c.hexes, h, truth.hexes[h])!, buildings: set(c.buildings, building, building ? truth.buildings[building] : undefined)! };
    const locations = isGroundLoc(loc) ? c.locations : set(c.locations, loc, truth.locations?.[loc]);
    if (locations && Object.keys(locations).length) next.locations = locations;
    else delete next.locations;
    return next;
  };
  emitVerified(ctx, apply);
}

/** The declared and known Control after a verification `apply`, emitted when any of it changed. */
function emitVerified(ctx: Ctx, apply: (c: ControlState) => ControlState) {
  const declared = declaredOf(ctx);
  const next = apply(declared);
  const known = verifyKnown(ctx, apply);
  const before = knownAll(ctx);
  if (JSON.stringify(next) !== JSON.stringify(declared) || ctx.state.sides.some((side) => JSON.stringify(known[side]) !== JSON.stringify(before?.[side]))) ctx.emit('asl.control.declared', { state: next, known });
}

/**
 * The declared Control of `locs` set to the truth: they have been verified by a Search (A26.15 "may be verified by
 * Searching, Mopping Up, or physically occupying"). A ground Location verifies its hex; an upper one its own record; a
 * building is verified when every Location of it is among them.
 */
export function verifyLocations(ctx: Ctx, locs: LocId[]) {
  const truth = storedControl(ctx);
  const map = statics(ctx).map;
  const set = new Set(locs);
  const verifiedBuildings = [...new Set(locs.map((l) => map.hex(hexOfLoc(l))?.buildingId).filter((x): x is string => !!x))].filter((b) => {
    const all = [...map.hexes()].filter((h) => h.buildingId === b).flatMap((h) => locationsOf(ctx, h.id).filter((l) => !parseLoc(l).sub));
    return all.every((l) => set.has(l));
  });
  const put = <T extends string>(rec: Record<T, SideId>, k: T, v: SideId | undefined) => {
    if (v === undefined) delete rec[k];
    else rec[k] = v;
  };
  const apply = (c: ControlState): ControlState => {
    const hexes = { ...c.hexes };
    const locations = { ...(c.locations ?? {}) };
    const buildings = { ...c.buildings };
    for (const loc of locs) {
      if (isGroundLoc(loc)) put(hexes, hexOfLoc(loc), truth.hexes[hexOfLoc(loc)]);
      else if (!parseLoc(loc).sub) put(locations, loc, truth.locations?.[loc]);
    }
    for (const b of verifiedBuildings) put(buildings, b, truth.buildings[b]);
    const next: ControlState = { ...c, hexes, buildings, ...(Object.keys(locations).length ? { locations } : {}) };
    if (!Object.keys(locations).length) delete next.locations;
    return next;
  };
  emitVerified(ctx, apply);
}

/**
 * A building secured by Mopping Up (A12.153 "all its Locations Controlled"; A26.14): `side` Controls the building, the
 * hexes and the upper Locations given, in the truth and as declared (the securing is public). `hexes` leaves out what the
 * rules except (A26.13 EXC Mopping Up: a hex is Controlled without a ground-level MMC in it; A26.11 EXC an armed enemy
 * vehicle in Bypass).
 */
export function secureControl(ctx: Ctx, side: SideId, building: string, hexes: HexId[], upper: LocId[]) {
  const apply = (st: ControlState): ControlState => {
    const next: ControlState = { ...st, hexes: { ...st.hexes }, buildings: { ...st.buildings, [building]: side } };
    for (const h of hexes) next.hexes[h] = side;
    if (upper.length) next.locations = { ...(st.locations ?? {}), ...Object.fromEntries(upper.map((l) => [l, side])) };
    return next;
  };
  const truth = apply(storedControl(ctx));
  if (JSON.stringify(truth) !== JSON.stringify(storedControl(ctx))) ctx.emit('sk1.control', { state: truth });
  emitVerified(ctx, apply);
}

/**
 * `stored` (the truth) as `viewer` may see it: the Control the viewer knows (its own units, and the enemy's it sees), and the
 * declared Control for a spectator. Upper Locations as recorded (a pillbox's Location is added at reading, `control.adjust`).
 */
export function controlViewOf(env: QueryEnv, stored: ControlState, viewer: SideId | null): ControlState {
  const c = viewer === null ? declaredOf(env) : knownOf(env, viewer);
  // An upper Location the truth no longer records (a pillbox gone, B30.92, B24.121) is not shown either.
  if (!c.locations) return c;
  const locations = Object.fromEntries(Object.entries(c.locations).filter(([l]) => l in (stored.locations ?? {})));
  const { locations: _l, ...rest } = c;
  void _l;
  return Object.keys(locations).length ? { ...rest, locations } : rest;
}

export const aslControlViewModule: RuleModule = {
  id: 'asl.controlView',
  ref: 'ASLRB A26.15',
  summary: 'Control by hidden or concealed units is not declared to the other side until game end; Dummies neither gain nor deny it.',
  requires: ['sk1.scenario'],
  install(r) {
    r.event<{ state: ControlState; known?: Known }>({
      type: 'asl.control.declared',
      apply(d, p) {
        d.ext[DECLARED] = p.state;
        if (p.known) d.ext[KNOWN] = { ...((d.ext[KNOWN] as Known | undefined) ?? {}), ...p.known };
      },
    });
    // Each side's known Control is its own: another seat holds only its own record (A26.15), and an event that changed only
    // another side's record changes nothing it may see.
    r.redact({
      id: 'asl.control.known.redact',
      ext: KNOWN,
      redactExt: (slice, viewer) => (viewer !== null && (slice as Known)[viewer] ? { [viewer]: (slice as Known)[viewer] } : {}),
      events: ['asl.control.declared'],
      redactEvent: (ev, viewer) => {
        const p = ev.payload as { state: ControlState; known?: Known };
        if (!p.known) return ev;
        return { ...ev, payload: { state: p.state, known: viewer !== null && p.known[viewer] ? { [viewer]: p.known[viewer] } : {} } };
      },
      quietWhenUnchanged: () => true,
    });
    // Setup over, its "?" and hidden units in place: Control is declared for the units both sides see (A26.15, A12.12).
    r.procedure<(c: Ctx) => void>('sk1.scenario.begin', (next) => (ctx) => {
      next?.(ctx);
      if (ctx.state.phase !== 'setup') updateDeclared(ctx);
    });
    r.procedure<ControlUpdatedFn>(CONTROL_UPDATED, (next) => (ctx) => {
      next?.(ctx);
      updateDeclared(ctx);
    });
    // A unit revealed, or a "?" lost or gained, changes what Control is declared without moving anyone.
    r.on({
      id: 'asl.controlView.tags',
      event: 'piece.tagged',
      handler: (ctx, e) => {
        const { id: piece, tags } = e.payload as { id: string; tags: Record<string, unknown> };
        if (!(T2.hip in tags || T4.concealed in tags)) return;
        updateDeclared(ctx);
        // A unit revealed, or out from beneath its "?", verifies the Control of where it stands (A26.15).
        if (!tags[T2.hip] && !tags[T4.concealed]) verify(ctx, piece);
      },
    });
    r.contribute({ id: 'asl.controlView.view', query: 'control.view', ref: 'ASLRB A26.15', apply: (_v, c, env) => controlViewOf(env, c.stored ?? storedControl(env), c.viewer) });
  },
};
