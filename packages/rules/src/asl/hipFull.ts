import type { Action, Ctx, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { byId, defOf, isVehicleDef, otherSide } from '../common/pieces';
import { UNKNOWN_DEF_ID } from '../common/statics';
import { hexOfLoc, locOf, type LocId } from '../common/location';
import type { SetupAction } from '../sk1/scenario';
import { enemyUnits, hasLos, hiddenFrom } from '../sk1/known';
import { gun, mmc, smc, sw } from '../sk1/status';
import { HIP_ACT, type HipActFn } from '../sk2/hip';
import { REVEAL_GUN } from '../sk2/guns';
import { T2, isHidden } from '../sk2/status';
import { CONCEAL_RTPH_DECISION, concealmentActive } from '../sk4/concealment';
import { goodOrderWatchers, isCz, revealBeneathCz } from './concealment';
import { isPillboxLoc } from './fortifications';

/*
 * Full HIP (ASLRB A12.3-A12.32), the acts of a hidden unit.
 *
 * - A12.31 (errata: "or if placed on board voluntarily") with Q&A [K33] to A12.14 & A12.3: "revealed" means the involuntary
 *   forfeiture of hidden status; a hidden unit may sacrifice it and become concealed at any time, in or out of enemy LOS, and
 *   "to perform the listed activity, they must not be HIP". So every activity of a hidden unit (fire, Deploy, Recombine,
 *   and every Case C act of A12.141: entrenching, a Fire, a PF check, Clearance, rallying a broken unit or applying a
 *   leadership modifier, a CA change, placing SMOKE, Transfer/Recovery, Searching, Mopping Up, the Opportunity Fire
 *   designation, a Voluntary Break, a Sniper Check) first places it beneath a "?" in the same transition (`HIP_ACT`), and the Concealment
 *   Table then decides whether that "?" is lost, as for any concealed unit: a squad firing at 18 hexes keeps it, within 16
 *   hexes in a Good Order enemy's LOS loses it. The involuntary causes (an enemy entering or advancing into its Location, an
 *   attack affecting it, overstacking, berserk, Withdrawal, CC) stay reveals.
 * - Only the unit that acts comes out, with the weapons it holds and the Gun it mans (A12.2: a Gun and its manning Infantry
 *   share their status; A4.43 possession). Another hidden unit in the Location stays hidden (A12.3 records units one by one).
 * - "Come out beneath a '?'" (`hip.comeOut`): the owner places a hidden unit beneath a "?" whenever he holds a decision, at
 *   no cost and as no activity (Q&A [K33] to A12.14 & A12.3 "or to undertake no activity at all"). A full reveal is that
 *   followed by dropping the "?" (A12.14 "The owning player can voluntarily remove any concealment at any time"), so it is
 *   not an action of its own.
 * - A12.3 "in Concealment Terrain": a `hidden-units` special rule that names no terrain limits HIP to Concealment Terrain
 *   (the Terrain Chart's red terrain); a card's own words ("not in Open Ground") stand as written.
 * - A12.34, hidden Guns: an Emplaced Gun and its crew may set up hidden in Concealment Terrain (a pillbox is, B30.7) even in
 *   enemy LOS; elsewhere only out of the LOS of every enemy ground unit then on the map that its owner can see (the "?"
 *   stacks counted, real or not: legality never rests on what lies beneath them); never with a crew holding a non-inherent
 *   SW (Q&A [J1]). Out of Concealment Terrain it is placed beneath a "?" as soon as a Good Order enemy ground unit has a LOS
 *   to it at any range (so an enemy setting up later in its LOS puts it there as play begins, "e.g., at the start of the
 *   first RPh"). Its shot keeps HIP when no Good Order enemy ground unit has a LOS to it, and when its Special Ammunition's
 *   Depletion Number shows it never fired (C8.9; Q&A [K33] to A12.34 & C8.9); otherwise Case G decides as before.
 * - A hidden vehicle (A12.3 records "the TCA/VCA for AFVs") acts as any hidden unit does: to start, stop, turn its hull or
 *   turret, attempt Motion, fire its MA or MG, or fire a Smoke Dispenser it is first placed beneath a 5/8" "?" (A12.32: "may
 *   not move (even within their hex or to change a CA) ... and remain hidden"; A12.2: a "?" over a vehicle is 5/8"), and the
 *   vehicle row of the Table then decides (Case B at any range in a Good Order LOS, Case D within 16 hexes). A12.34 is for an
 *   Emplaced non-vehicular Gun: a vehicle's MA shot never keeps HIP by it. It may come out beneath a 5/8" "?" at will too.
 */

/** The "?"-loss activities (A12.14, A12.141) a hidden unit performs beneath a "?" (`sk4.concealment.lost` reasons). */
export const HIDDEN_ACTS: ReadonlySet<string> = new Set([
  'fire', 'smoke', 'dc', 'dcThrow', 'dcSet', 'ca', 'transfer', 'deploy', 'recombine', 'leadership', 'lltc', 'tc', 'entrench', 'kindle', 'pf', 'clearance',
  'search', 'mopUp', 'opportunity', 'volBreak', 'comeOut', 'ccReaction', 'sniperCheck',
]);

/**
 * The losses of concealment regardless of LOS (A12.14: a unit that breaks, is wounded or suffers Casualty Reduction) that reach
 * a hidden unit other than through an attack's result (which reveals it at once): a Leader Loss Morale Check, for one. Hidden
 * Status being the equal of concealment (A12.3), the unit is placed beneath a "?" and the Table takes it off.
 */
export const HIDDEN_LOSSES: ReadonlySet<string> = new Set(['broken', 'wounded', 'reduced']);

/**
 * The acts of a hidden vehicle beyond `HIDDEN_ACTS`: spending MP or gaining Motion (start, stop, Delay, a VCA change, a Motion
 * attempt), and firing a Smoke Dispenser (A12.32 "may not move ... and remain hidden"; A12.2, Case B).
 */
export const HIDDEN_VEHICLE_ACTS: ReadonlySet<string> = new Set(['moved', 'motion', 'smokeDispenser']);

const isInfantry = (env: QueryEnv, p: Piece) => !!mmc(env, p) || !!smc(env, p);
const isVehicle = (env: QueryEnv, p: Piece) => isVehicleDef(defOf(env, p)) && p.tags['wreck'] !== true;
/** A unit that hides on its own and comes out beneath a "?" (a 5/8" one for a vehicle, A12.2): Infantry or a vehicle with its crew. */
const hidingUnit = (env: QueryEnv, p: Piece) => isInfantry(env, p) || isVehicle(env, p);

/**
 * Why `unit` may not come out of hiding beneath a "?" now, or null: hidden Infantry or a hidden vehicle (beneath a 5/8" "?",
 * A12.2) of `side` on the map, with concealment in play. A Gun it dropped (still hidden, waiting for it) would be left behind
 * hidden, so such a crew is refused.
 */
export function comeOutIllegal(env: QueryEnv, side: string, unit: PieceId): string | null {
  const p = env.state.pieces[unit];
  if (!p || p.side !== side) return `${unit} is not yours`;
  if (!isHidden(p)) return 'Not hidden';
  if (p.loc.kind !== 'hex') return 'Only a unit on the map comes out beneath a "?"';
  if (!hidingUnit(env, p)) return gun(env, p) ? 'A Gun comes out with the unit manning it (A12.2)' : 'Only a unit comes out beneath a "?": a weapon comes out with the unit holding it (A12.2)';
  if (!concealmentActive(env)) return 'Concealment is not in play (SSR): a hidden unit could only be revealed';
  if (Object.values(env.state.pieces).some((g) => g.tags[T2.hipCrew] === unit && g.loc.kind !== 'held' && isHidden(g))) return 'Its hidden Gun is not in its possession (A12.2)';
  return null;
}

/** A12.34: Concealment Terrain for a hidden Gun's Location (the Terrain Chart's red terrain; a pillbox, B30.7). */
const gunInConcealmentTerrain = (env: QueryEnv, loc: LocId): boolean => isPillboxLoc(loc) || env.query('hex.concealmentTerrain', { hex: hexOfLoc(loc) }, false);

/**
 * A12.34 "provided it sets up out of the LOS of all enemy ground units": an enemy unit on the map the Gun's side can see, or
 * a "?" stack (which may hold one), with a LOS to `loc`. Hidden enemy units are not counted: the owner cannot know of them.
 */
function enemyLosAtSetup(env: QueryEnv, loc: LocId, side: SideId): boolean {
  const enemy = otherSide(env.state, side);
  // The "?" counters themselves: the other side sees a stand-in in their Location (in its own redacted view, that stand-in),
  // never the counters, so all are counted and the answer is the same in either view.
  const stacks = Object.values(env.state.pieces).filter((p) => (isCz(p) || p.defId === UNKNOWN_DEF_ID) && p.side === enemy && p.loc.kind === 'hex');
  return [...enemyUnits(env, side), ...stacks].some((e) => hasLos(env, locOf(env.state, e)!, loc));
}

/** The non-inherent SW (any SW counter; a Gun is not one) a Gun's crew would hold, with the setup's own assignments. */
function crewSw(env: QueryEnv, gunId: PieceId, assigned?: Record<PieceId, PieceId>): Piece[] {
  const g = env.state.pieces[gunId];
  const holder = (p: Piece) => assigned?.[p.id] ?? (p.loc.kind === 'held' ? p.loc.by : null);
  const crew = g ? holder(g) : null;
  if (!g || !crew) return [];
  return Object.values(env.state.pieces).filter((w) => w.side === g.side && w.id !== g.id && !gun(env, w) && !!sw(env, w) && holder(w) === crew);
}

/** Why the Gun may not set up hidden at `loc` under A12.34, or null. */
export function gunHipIllegal(env: QueryEnv, gunId: PieceId, loc: LocId, assigned?: Record<PieceId, PieceId>): string | null {
  const g = env.state.pieces[gunId];
  if (!g) return null;
  if (crewSw(env, gunId, assigned).length) return `${gunId}: a crew holding a support weapon may not set up hidden with its Gun (A12.34)`;
  if (!gunInConcealmentTerrain(env, loc) && enemyLosAtSetup(env, loc, g.side)) return `${gunId}: out of Concealment Terrain a Gun sets up hidden only out of the LOS of every enemy ground unit (A12.34)`;
  return null;
}

export type ComeOutAction = Action & { type: 'hip.comeOut'; units: PieceId[] };

export const aslHipFullModule: RuleModule = {
  id: 'asl.hipFull',
  ref: 'ASLRB A12.3, A12.31, A12.32',
  summary: 'Full HIP: a hidden unit acts beneath a "?" and the Concealment Table decides; it may come out beneath a "?" at will; HIP only in Concealment Terrain.',
  requires: ['sk2.hip', 'asl.concealment'],
  install(r) {
    // An enemy weapon left hidden (a Gun whose crew is gone, A12.34) is not there for a unit that cannot see it: Recovery is
    // refused as for nothing, so neither the offer nor the refusal tells it is there (A12.1).
    r.contribute({
      id: 'asl.hip.recoverUnseen',
      query: 'recover.unseen',
      ref: 'ASLRB A12.34, A12.1',
      apply: (v, { unit, sw: w }, env) => v || (!!env.state.pieces[w] && isHidden(env.state.pieces[w]!) && env.state.pieces[w]!.side !== env.state.pieces[unit]?.side),
    });
    r.procedure<HipActFn>(HIP_ACT, (next) => (ctx: Ctx, unit, reason) => {
      const p = ctx.state.pieces[unit];
      const act = HIDDEN_ACTS.has(reason) || HIDDEN_LOSSES.has(reason) || (!!p && isVehicle(ctx, p) && HIDDEN_VEHICLE_ACTS.has(reason));
      if (!act || comeOutIllegal(ctx, p?.side ?? '', unit)) return next?.(ctx, unit, reason) ?? false;
      revealBeneathCz(ctx, p!, reason === 'comeOut' ? 'comeOut' : HIDDEN_LOSSES.has(reason) ? 'hip' : 'hipAct');
      return true;
    });
    // A hidden vehicle's MA shot (the shared code reveals it as a hidden Gun firing, SK4 6.4): beneath a 5/8" "?" instead
    // (A12.32, A12.31 errata), and the Table's Case B decides once it has fired.
    r.procedure<(c: Ctx, gun: PieceId, reason: string) => void>(REVEAL_GUN, (next) => (ctx, gunId, reason) => {
      const v = ctx.state.pieces[gunId];
      if (v && isVehicle(ctx, v) && isHidden(v) && ctx.proc<HipActFn>(HIP_ACT)(ctx, gunId, reason)) return;
      next?.(ctx, gunId, reason);
    });

    // A12.3: HIP "in Concealment Terrain" unless the card says otherwise.
    r.contribute({
      id: 'asl.hip.concealmentTerrain',
      query: 'hiddenUnits.params',
      ref: 'ASLRB A12.3',
      apply: (v) => (v && !v.notOpenGround && !v.inConcealmentTerrain ? { ...v, inConcealmentTerrain: true } : v),
    });

    // ---------------------------------------------------------------- A12.34 hidden Guns
    r.contribute({
      id: 'asl.hip.gunAllowed',
      query: 'hip.allowed',
      layer: 1,
      ref: 'ASLRB A12.34',
      // On top of the Emplacement the shared code asks for (no paved road); the no-HIP special rule still overrides it.
      apply: (v, { gun: g, hex }, env) => v && gunHipIllegal(env, g, hex) === null,
    });
    r.contribute({
      id: 'asl.hip.gunSetupIllegal',
      query: 'setup.illegal',
      layer: 50,
      ref: 'ASLRB A12.34',
      // The reason, before the shared "may not use Hidden Initial Placement there"; with the setup's own SW assignments.
      apply(v, { action }, env) {
        if (v) return v;
        const a = action as SetupAction;
        for (const [id, spec] of Object.entries(a.guns ?? {}).sort()) {
          if (!spec.hip) continue;
          const g = env.state.pieces[id];
          const by = a.sw?.[id] ?? (g?.loc.kind === 'held' ? g.loc.by : null);
          const loc = by ? a.placements[by] : undefined;
          const why = loc ? gunHipIllegal(env, id, loc, a.sw) : null;
          if (why) return why;
        }
        return null;
      },
    });
    // Out of Concealment Terrain: beneath a "?" (the Gun's 'seen' reveal places it there) as soon as a Good Order enemy ground
    // unit has a LOS to it, at any range; in Concealment Terrain no LOS takes it out (A12.34; A12.33's reveal is for
    // Fortifications).
    r.contribute({
      id: 'asl.hip.gunSeen',
      query: 'hip.gunSeen',
      ref: 'ASLRB A12.34',
      apply: (_v, { loc, side }, env) => !gunInConcealmentTerrain(env, loc) && goodOrderWatchers(env, loc, side).length > 0,
    });
    // Its shot (A12.34 EXC): HIP kept when no Good Order enemy ground unit has a LOS to it as it fires (FB/DB not in play);
    // with Special Ammunition the reveal waits for the Depletion Number (C8.9); otherwise revealed, then Case G.
    r.contribute({
      id: 'asl.hip.gunShot',
      query: 'ordnance.hipShot',
      ref: 'ASLRB A12.34, C8.9',
      apply(v, { gun: g, special }, env) {
        const p = env.state.pieces[g];
        const loc = p ? locOf(env.state, p) : null;
        // A vehicle's MA is no Emplaced non-vehicular Gun: its shot is a hidden unit's act (A12.32).
        if (!p || !loc || isVehicle(env, p)) return v;
        if (goodOrderWatchers(env, loc, p.side).length === 0) return 'keep';
        return special ? 'afterAmmo' : v;
      },
    });

    // What each vehicle saw as the Player Turn began (`sk3.losStart`) is kept per vehicle: the view drops a hidden vehicle's
    // record, and the event as a seat receives it drops it too, so that a hidden vehicle never turns the event into a patch the
    // other seat could tell apart from the event (A12.3; A12.1 footnote 18).
    r.redact({
      id: 'asl.hip.losStart.redact',
      events: ['sk3.losStart'],
      redactEvent(ev, viewer, env) {
        const seen = (ev.payload as { seen: Record<PieceId, PieceId[]> }).seen;
        const hidden = hiddenFrom(env, env.state, viewer);
        if (!hidden.size) return ev;
        const out: Record<PieceId, PieceId[]> = {};
        for (const [v, ids] of Object.entries(seen)) if (!hidden.has(v)) out[v] = ids.filter((id) => !hidden.has(id));
        return { ...ev, payload: { seen: out } };
      },
    });

    r.action<ComeOutAction>({
      type: 'hip.comeOut',
      // As the "?" may be dropped (A12.14): in any decision its owner holds. Listed for random play, every hidden unit of a
      // Location that may come out; the computer opponent leaves `hip.comeOut` out of its candidates.
      decisionKinds: ['phase', 'firstFire', 'rofResidual', 'ccDeclare', 'ccArrange', CONCEAL_RTPH_DECISION],
      legal: (env, d) => {
        const byLoc = new Map<string, PieceId[]>();
        for (const p of Object.values(env.state.pieces)) {
          if (p.side !== d.owner || !isHidden(p) || p.loc.kind !== 'hex' || comeOutIllegal(env, d.owner, p.id)) continue;
          const loc = locOf(env.state, p)!;
          byLoc.set(loc, [...(byLoc.get(loc) ?? []), p.id]);
        }
        return [...byLoc.keys()].sort().map((loc) => ({ type: 'hip.comeOut', units: byLoc.get(loc)!.sort() }) as ComeOutAction);
      },
      validate(env, a) {
        if (!a.units?.length) return 'Choose the hidden units coming out beneath a "?"';
        for (const id of a.units) {
          const why = comeOutIllegal(env, a.side, id);
          if (why) return why;
        }
        if (new Set(a.units.map((id) => locOf(env.state, env.state.pieces[id]!))).size > 1) return 'One Location at a time';
        return null;
      },
      resolve(ctx, a) {
        for (const id of [...new Set(a.units)].sort()) {
          const p = ctx.state.pieces[id];
          if (p && isHidden(p)) revealBeneathCz(ctx, p, 'comeOut');
        }
      },
    });
  },
};

/** The hidden Infantry and vehicles of `side` in a Location that may come out beneath a "?" (for the interface). */
export const comeOutUnits = (env: QueryEnv, side: string, loc: string): PieceId[] =>
  Object.values(env.state.pieces)
    .filter((p) => p.side === side && isHidden(p) && p.loc.kind === 'hex' && locOf(env.state, p) === loc && hidingUnit(env, p))
    .sort(byId)
    .map((p) => p.id);
