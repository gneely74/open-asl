import type { Action, Ctx, Decision, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { Layer } from '@asl/engine';
import { byId, defOf, isSmcDef, personnelAt, statics } from '../common/pieces';
import { locOf } from '../common/location';
import type { SmcDef } from '../common/statics';
import { PHASE_DECISION, PHASE_DONE, askPhaseOwner, type PhaseDoneFn } from '../common/turn';
import { commissarOf, overseeingCommissar } from '../sk1/commissar';
import { P as MP, eliminate, type CasualtyFn, type FlushFn } from '../sk1/morale';
import { RP, attemptRally, rallyIllegal, rallyableBy, selfRally, selfRallyIllegal, type RallyFailedFn } from '../sk1/rally';
import { SETUP_DECISION, SETUP_PLACED, type SetupAction, type SetupPlacedFn } from '../sk1/scenario';
import { isBroken, isGoodOrder, isPinned, mmc, pieceOf, smc } from '../sk1/status';
import { scenarioDate } from '../sk2/ammo';
import { BERSERK_STARTED, goBerserk } from './berserk';
import { underlined } from './disruption';
import { hobExempt, isBerserk } from './heatOfBattle';

declare module '@asl/engine' {
  interface QueryCatalog {
    /**
     * Whether a leader is a Commissar: in the Starter Kit a card's SSR names him (`ssr.commissar`, after ASLRB A25.22); full
     * ASL adds the Commissar counters (A25.22, A25.224).
     */
    'unit.commissar': { ctx: { unit: PieceId }; value: boolean };
  }
}

/**
 * The Commissar in full ASL (ASLRB A25.22–A25.224), on his own counters: the VASL Commissar layer's 10-0, 9-0 and 8+1
 * (`ru.L100c`, `ru.L90c`, `ru.L8p1c`, `SmcDef.commissar`).
 *
 * - A25.22: at the start of a scenario dated 10/42 or earlier the Russian player may replace up to one 8-0 with a 9-0
 *   Commissar and/or one 8-1 with a 10-0 Commissar, if the scenario does not begin with more Commissars than other leaders
 *   in the OB; no SSR is needed. Another 9-0 may be made though the OB has one (Q&A [K33] to A25.22). It is chosen in the
 *   side's setup (`commissars` on its setup action), out of the other side's sight (A12.12), so the counters are shown
 *   only as the setup shows them. An undated scenario allows none. A25.224: an 8+1 Commissar comes only from the OB.
 * - A25.221: "superior to all leaders regardless of Morale Level": the first unit of his Location to take an IFT MC (two
 *   Commissars by Morale; Q&A [An90 …] to A25.221 & E1.21: always the "best" leader); exempt from LLMC/LLTC, and his loss
 *   causes them to every unit of his Location, leaders of higher Morale included (at no DRM: A10.2 adds only "any negative
 *   leadership modifier ... reversed", so the 8+1's +1 adds nothing).
 * - A25.221: unpinned and unbroken, +1 Morale to every other friendly Infantry unit in his Location [EXC: Commissars,
 *   Morale 10]; by Location, not hex (A10.7 "a leader cannot affect units at a different level"); a non-moving Commissar
 *   raises a moving stack attacked there (Q&A [K33-d] to A10.21); two give +1, not +2 (Q&A [K33] to A25.221 & G1.41); a
 *   unit taking a LLMC keeps it (Q&A [An93a …] to A10.21). The same Commissar bars every other leader's DRM from the
 *   morale activities of his Location: MC, PTC/TC and Rally (`leadership.moraleBarred`).
 * - A25.221: a broken Commissar must always attempt Self-Rally, even with another leader (A10.63 waived for him): rolled
 *   as his side ends its RPh if not taken, with the Self-Rally +1 and no DM immunity or Replacement (Q&A [Gen24.6 …] to
 *   A25.222, [K33] to A10.63 & A25.222). He never receives another leader's DRM for any action (MC/TC included; a FG he
 *   fires in gets no director's DRM), and is not subject to Unit Substitution (A19): never Replaced, never Disrupted.
 * - A25.222: he must attempt to rally the broken units of his Location: that is his one RPh action (A10.6, A10.7), so his
 *   other RPh actions are refused while one is untried, and those left are rolled for as his side ends its RPh. Another
 *   leader there may not rally them while he can. A unit he rallies has no DM DRM; one failing under him is Replaced by
 *   the next lower quality unit of its size (its chain's `elrReplacement`), else a squad is Casualty Reduced and a crew,
 *   HS or SMC eliminated; an underscored squad is Reduced and an underscored HS eliminated (Q&A [K33] to A1.23 &
 *   A25.222). A pinned Commissar still must rally (A25.222 names no state) but raises no Morale.
 * - A25.223: a Commissar going berserk takes every friendly Infantry unit of his Location with him [EXC: units immune to
 *   Heat of Battle], at once and without TCs (in place of A15.41's).
 *
 * A Commissar by a card's SSR (`ssr.commissar`) keeps the card's text alone; these rules are his counters'.
 */

/** The setup action's Commissar substitutions (A25.22): the 8-0 and 8-1 leaders made Commissars. */
export type CommissarSetupAction = SetupAction & { commissars?: PieceId[] };

/** A25.22's exchanges: an 8-0 for a 9-0 Commissar, an 8-1 for a 10-0 Commissar. */
export const COMMISSAR_SUBSTITUTES: Readonly<Record<string, string>> = { 'ru.L80': 'ru.L90c', 'ru.L81': 'ru.L100c' };

/** Whether `p` is a Commissar (`unit.commissar`): the card's by SSR in the Starter Kit, his counter in full ASL. */
export const isCommissar = (env: QueryEnv, p: Piece): boolean => env.query('unit.commissar', { unit: p.id }, !!commissarOf(env, p));

/** A full ASL Commissar counter (A25.22), not a card's SSR Commissar: the one these rules govern. */
export const isCommissarCounter = (env: QueryEnv, p: Piece | undefined): p is Piece =>
  !!p && !!(smc(env, p) as SmcDef | undefined)?.commissar && !commissarOf(env, p);

/** A Commissar counter of `side` in `p`'s Location, unpinned and unbroken (other than `p`): the one raising and barring (A25.221). */
export function presidingCommissar(env: QueryEnv, p: Piece, side: SideId = p.side): Piece | undefined {
  if (p.loc.kind !== 'hex') return undefined;
  const loc = locOf(env.state, p);
  if (!loc) return undefined;
  return personnelAt(env, loc, side)
    .sort(byId)
    .find((c) => c.id !== p.id && isCommissarCounter(env, c) && !isBroken(c) && !isPinned(c));
}

/** Infantry (Cavalry is not in play): a MMC or SMC. */
const isInfantry = (env: QueryEnv, p: Piece) => !!mmc(env, p) || !!smc(env, p);

/**
 * The broken units of the Commissar's Location he must still attempt to rally (A25.222): those he may rally now. Empty when
 * he may rally none (broken, in Melee, or his RPh action spent otherwise).
 */
export const commissarDue = (env: QueryEnv, commissar: PieceId): PieceId[] => {
  const c = env.state.pieces[commissar];
  if (!isCommissarCounter(env, c) || c.loc.kind !== 'hex' || env.state.phase !== 'RPh') return [];
  return rallyableBy(env, c.side, commissar);
};

export const COMMISSAR_MUST_RALLY = 'A Commissar must first rally the broken units of his Location (ASLRB A25.222)';

/** Why `commissar` may not take an RPh action other than rallying now (A25.222, A10.7), or null. */
export const commissarMustRally = (env: QueryEnv, commissar: PieceId): string | null => (commissarDue(env, commissar).length ? COMMISSAR_MUST_RALLY : null);

/** Whether the scenario is dated 10/42 or earlier (A25.22); an undated one is not. */
export const commissarDateOk = (env: QueryEnv): boolean => {
  const { year, month } = scenarioDate(env);
  if (year === undefined) return false;
  return year < 1942 || (year === 1942 && month <= 10);
};

/** The side's leaders counted by A25.22 ("more Commissars than other leaders in the OB"): heroes are no leaders (A15.2). */
const obLeaders = (env: QueryEnv, side: SideId): Piece[] =>
  Object.values(env.state.pieces)
    .filter((p) => p.side === side && p.loc.kind !== 'eliminated' && isSmcDef(defOf(env, p)) && !(defOf(env, p) as SmcDef).hero)
    .sort(byId);

/** How many of the side's `from` leaders were already exchanged at setup: the OB's count less those still on their counter. */
const alreadyMade = (env: QueryEnv, side: SideId, from: string): number => {
  const ob = statics(env)
    .scenario.forces.filter((f) => f.side === side)
    .reduce((n, f) => n + f.units.filter((u) => u.def === from).reduce((k, u) => k + u.count, 0), 0);
  const left = Object.values(env.state.pieces).filter((p) => p.side === side && p.defId === from).length;
  return Math.max(0, ob - left);
};

/**
 * Why `side` may not make `unit` a Commissar at setup with the other leaders `chosen` made too (A25.22, A25.224), or null.
 * The reason a greyed setup entry shows.
 */
export function commissarSubIllegal(env: QueryEnv, side: SideId, unit: PieceId, chosen: PieceId[] = []): string | null {
  if (env.state.phase !== 'setup') return 'Commissars are chosen at the start of the scenario only (ASLRB A25.22)';
  const p = env.state.pieces[unit];
  if (!p || p.side !== side) return 'Not one of your leaders';
  const to = COMMISSAR_SUBSTITUTES[p.defId];
  if (!to) return isCommissarCounter(env, p) ? 'Already a Commissar' : 'Only a Russian 8-0 (a 9-0 Commissar) or 8-1 (a 10-0 Commissar) may be made a Commissar (ASLRB A25.22, A25.224)';
  if (!statics(env).counters[to]) return 'No Commissar counter in this game';
  if (!commissarDateOk(env)) return 'Only in a scenario dated 10/42 or earlier (ASLRB A25.22)';
  const others = chosen.filter((id) => id !== unit);
  if (others.some((id) => env.state.pieces[id]?.defId === p.defId) || alreadyMade(env, side, p.defId) > 0) return `One ${p.defId === 'ru.L80' ? '8-0' : '8-1'} is already made a Commissar: at most one (ASLRB A25.22)`;
  const made = new Set([...others, unit]);
  const leaders = obLeaders(env, side);
  const commissars = leaders.filter((l) => made.has(l.id) || isCommissarCounter(env, l)).length;
  if (commissars > leaders.length - commissars) return 'The scenario may not begin with more Commissars than other leaders in the OB (ASLRB A25.22)';
  return null;
}

/** Why a setup action's `commissars` are illegal for `side`, or null. */
export function commissarSetupIllegal(env: QueryEnv, side: SideId, chosen: PieceId[]): string | null {
  if (new Set(chosen).size !== chosen.length) return 'A leader is named twice';
  for (const id of chosen) {
    const why = commissarSubIllegal(env, side, id, chosen);
    if (why) return why;
  }
  return null;
}

/** The leaders `side` may make Commissars now, alone (each one's reason null). */
export const commissarCandidates = (env: QueryEnv, side: SideId): PieceId[] =>
  Object.values(env.state.pieces)
    .filter((p) => p.side === side && COMMISSAR_SUBSTITUTES[p.defId] !== undefined && !commissarSubIllegal(env, side, p.id))
    .sort(byId)
    .map((p) => p.id);

type RallyAllAction = Action & { type: 'commissar.rallyAll'; leader: PieceId };

/** Rally every unit still due under `commissar`, each with its own DR (A10.6, A25.222). */
function rallyAllBy(ctx: Ctx, commissar: PieceId) {
  for (const unit of commissarDue(ctx, commissar)) {
    if (ctx.state.pieces[commissar]?.loc.kind !== 'hex' || isBroken(pieceOf(ctx, commissar))) return;
    if (!rallyIllegal(ctx, pieceOf(ctx, commissar).side, commissar, unit)) attemptRally(ctx, unit, commissar, false, false);
  }
}

/**
 * The obligations left as `side` ends its part of the RPh (A25.221, A25.222): each broken Commissar not yet tried
 * Self-Rallies, then each Commissar rallies the broken units of his Location he has not tried.
 */
function forcedRallies(ctx: Ctx, side: SideId) {
  const mine = () => Object.values(ctx.state.pieces).filter((p) => p.side === side && p.loc.kind === 'hex' && isCommissarCounter(ctx, p)).sort(byId);
  for (const c of mine()) {
    const now = ctx.state.pieces[c.id];
    if (now && isBroken(now) && !selfRallyIllegal(ctx, side, c.id)) selfRally(ctx, c.id);
  }
  for (const c of mine()) rallyAllBy(ctx, c.id);
}

export const aslCommissarModule: RuleModule = {
  id: 'asl.commissar',
  ref: 'ASLRB A25.22, A25.221, A25.222, A25.223, A25.224',
  summary: 'Commissars: the setup exchange, first to check, no Leader Loss for him and caused to all, +1 Morale and no other leader\'s DRM in his Location, forced rallies with Replacement, berserk spread.',
  requires: ['sk1.morale', 'sk1.rally', 'sk1.scenario', 'common.turn', 'asl.berserk', 'asl.disruption', 'asl.heatOfBattle'],
  install(r) {
    r.contribute({ id: 'asl.commissar.is', query: 'unit.commissar', ref: 'ASLRB A25.22', apply: (v, { unit }, env) => v || isCommissarCounter(env, env.state.pieces[unit]) });

    // A25.221: +1 Morale to every other friendly Infantry unit in the Location of an unpinned, unbroken Commissar.
    r.contribute({
      id: 'asl.commissar.morale',
      query: 'unit.morale',
      ref: 'ASLRB A25.221',
      label: '+1 Commissar',
      when: ({ unit }, env) => {
        const p = env.state.pieces[unit];
        if (!p || !isInfantry(env, p) || isCommissar(env, p)) return false;
        // "[EXC: ... units with Morale Level of 10]".
        const d = (mmc(env, p) ?? smc(env, p))!;
        if ((isBroken(p) ? d.brokenMorale : d.morale) >= 10) return false;
        // Two Commissars give +1, not +2 (Q&A [K33] to A25.221 & G1.41): a card's Commissar there already gives it.
        return !!presidingCommissar(env, p) && !overseeingCommissar(env, p);
      },
      apply: (v) => (v >= 10 ? v : v + 1),
    });

    // A25.221: the first unit of his Location to take a MC; exempt from LLMC/LLTC; his loss reaches every unit there.
    r.contribute({ id: 'asl.commissar.first', query: 'mc.checksFirst', ref: 'ASLRB A25.221', apply: (v, { unit }, env) => v || isCommissarCounter(env, env.state.pieces[unit]) });
    r.contribute({ id: 'asl.commissar.noLl', query: 'leaderLoss.exempt', ref: 'ASLRB A25.221', apply: (v, { unit }, env) => v || isCommissarCounter(env, env.state.pieces[unit]) });
    r.contribute({ id: 'asl.commissar.llToAll', query: 'leaderLoss.anyMorale', ref: 'ASLRB A25.221', apply: (v, { unit }, env) => v || isCommissarCounter(env, env.state.pieces[unit]) });

    // A25.221: never another leader's DRM for any action of his own.
    r.contribute({
      id: 'asl.commissar.receivesNone',
      query: 'unit.leadership',
      ref: 'ASLRB A25.221',
      layer: Layer.Clamp,
      when: (c, env) => !!c.for && c.for !== c.unit && isCommissarCounter(env, env.state.pieces[c.for]),
      apply: () => 0,
    });
    // A25.221: no other leader's DRM to a morale activity in his Location; none ever to him.
    r.contribute({
      id: 'asl.commissar.moraleBarred',
      query: 'leadership.moraleBarred',
      ref: 'ASLRB A25.221',
      apply(v, { leader, unit }, env) {
        if (v || leader === unit) return v;
        const l = env.state.pieces[leader];
        const u = env.state.pieces[unit];
        if (!l || !u || isCommissarCounter(env, l)) return v;
        return isCommissarCounter(env, u) || !!presidingCommissar(env, u);
      },
    });

    // A25.221, A19: not subject to Unit Substitution: never Replaced, never Disrupted; never Battle Hardened, "a form of Unit
    // Substitution" (A15.3), so a Final Heat of Battle DR of 5-8 does nothing to him (5 or 6 still creates a hero, A15.21).
    r.contribute({
      id: 'asl.commissar.noHardening',
      query: 'hob.resultBarred',
      ref: 'ASLRB A25.221, A15.3',
      apply: (v, { unit, result }, env) =>
        v ?? (result === 'harden' && isCommissar(env, pieceOf(env, unit)) ? 'a Commissar is not subject to Unit Substitution (ASLRB A25.221), of which Battle Hardening is a form (A15.3)' : null),
    });
    // The Heat of Battle Table's note to Surrender (A15.5): "Treat as Berserk if: ... Commissars".
    r.contribute({
      id: 'asl.commissar.noSurrender',
      query: 'hob.surrenderExempt',
      ref: 'ASLRB A15.5',
      apply: (v, { unit }, env) => v ?? (isCommissar(env, pieceOf(env, unit)) ? 'a Commissar is treated as Berserk (ASLRB A15.5)' : null),
    });
    // A25.221, A19: not subject to Unit Substitution: never Replaced, never Disrupted.
    r.contribute({ id: 'asl.commissar.elr', query: 'unit.elrExempt', ref: 'ASLRB A25.221, A19.12', apply: (v, { unit }, env) => v || isCommissarCounter(env, env.state.pieces[unit]) });

    // Rally (A25.221, A25.222): another leader neither rallies a Commissar nor the units a Commissar there must rally.
    r.contribute({
      id: 'asl.commissar.rallyBy',
      query: 'rally.byLeaderIllegal',
      ref: 'ASLRB A25.221, A25.222',
      apply(v, { leader, unit }, env) {
        if (v) return v;
        const l = env.state.pieces[leader];
        const u = env.state.pieces[unit];
        if (!l || !u) return v;
        if (isCommissarCounter(env, u) && leader !== unit) return 'A Commissar never receives another leader\'s DRM: he must Self-Rally (ASLRB A25.221)';
        if (isCommissarCounter(env, l)) return v;
        const loc = locOf(env.state, u);
        if (!loc || u.loc.kind !== 'hex') return v;
        const c = personnelAt(env, loc, u.side)
          .sort(byId)
          .find((x) => x.id !== leader && isCommissarCounter(env, x) && !rallyIllegal(env, u.side, x.id, unit));
        return c ? 'The Commissar here must rally it (ASLRB A25.222)' : v;
      },
    });
    r.contribute({
      id: 'asl.commissar.otherActions',
      query: 'rally.actionIllegal',
      ref: 'ASLRB A25.222, A10.7',
      apply: (v, { unit, action }, env) => v ?? (action === 'rally' ? null : commissarMustRally(env, unit)),
    });
    // A25.222: "immune to DM status while being rallied by a Commissar"; never for his own Self-Rally (Q&A [K33]).
    r.suppress({
      id: 'asl.commissar.noDm',
      query: 'rally.drm',
      target: 'sk1.rally.dm',
      ref: 'ASLRB A25.222',
      label: 'no DM: rallied by a Commissar',
      when: ({ leader, self }, env) => !self && !!leader && isCommissarCounter(env, env.state.pieces[leader]),
    });
    // A25.222: a MMC failing under him is Replaced, else Reduced or eliminated; a crew, HS or SMC with none is eliminated.
    r.procedure<RallyFailedFn>(RP.rallyFailed, (next) => (ctx, unit, leader) => {
      next?.(ctx, unit, leader);
      const p = ctx.state.pieces[unit];
      if (!p || p.loc.kind !== 'hex' || !leader || leader === unit || !isCommissarCounter(ctx, ctx.state.pieces[leader])) return;
      const m = mmc(ctx, p);
      const l = smc(ctx, p);
      const why = 'failed to rally under a Commissar (ASLRB A25.222)';
      const lower = m ? (m.kind !== 'crew' && !underlined(ctx, p) ? m.elrReplacement : undefined) : l?.elrReplacement;
      if (lower && statics(ctx).counters[lower]) {
        ctx.emit('piece.replaced', { id: unit, defId: lower, from: p.defId, reason: 'commissar' });
        return;
      }
      if (m && m.kind === 'squad' && m.reducesTo) ctx.proc<CasualtyFn>(MP.casualtyReduce)(ctx, unit, why);
      else eliminate(ctx, unit, why);
      ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
    });

    // "Rally all (Commissar)": his one RPh action, every broken unit of his Location he may rally, each with its own DR.
    r.action<RallyAllAction>({
      type: 'commissar.rallyAll',
      decisionKinds: [PHASE_DECISION],
      legal: (env, d) =>
        env.state.phase !== 'RPh'
          ? []
          : Object.values(env.state.pieces)
              .filter((p) => p.side === d.owner && isCommissarCounter(env, p) && commissarDue(env, p.id).length > 0)
              .sort(byId)
              .map((p) => ({ type: 'commissar.rallyAll' as const, leader: p.id })),
      validate(env, a, d) {
        if (env.state.phase !== 'RPh') return 'Not the Rally Phase';
        const c = env.state.pieces[a.leader];
        if (!c || c.side !== d.owner) return 'Not your leader';
        if (!isCommissarCounter(env, c)) return 'Not a Commissar';
        if (isBroken(c)) return 'A broken Commissar must Self-Rally first (ASLRB A25.221)';
        if (!isGoodOrder(env, c)) return 'A Commissar in Melee is not in Good Order, so he cannot rally others';
        return commissarDue(env, a.leader).length ? null : 'No broken unit here for him to rally';
      },
      resolve(ctx, a, d: Decision) {
        rallyAllBy(ctx, a.leader);
        ctx.popDecision();
        askPhaseOwner(ctx, d.owner, { side: d.owner });
      },
    });

    // What a Commissar has not done by the end of his side's part of the RPh is rolled for then (A25.221, A25.222).
    r.procedure<PhaseDoneFn>(PHASE_DONE, (next) => (ctx: Ctx, decision: Decision) => {
      if (ctx.state.phase === 'RPh') forcedRallies(ctx, decision.owner);
      next!(ctx, decision);
    });

    // A25.223: his berserk status spreads to every friendly Infantry unit of his Location not immune to Heat of Battle, at
    // once (no A15.41 TC is left to take).
    r.procedure<(c: Ctx, u: PieceId) => void>(BERSERK_STARTED, (next) => (ctx, unit) => {
      next!(ctx, unit);
      const c = ctx.state.pieces[unit];
      if (!isCommissarCounter(ctx, c) || c.loc.kind !== 'hex' || !isBerserk(c)) return;
      const loc = locOf(ctx.state, c);
      if (!loc) return;
      for (const u of personnelAt(ctx, loc, c.side).sort(byId)) {
        const now = ctx.state.pieces[u.id];
        if (!now || now.id === unit || !isInfantry(ctx, now) || hobExempt(ctx, now)) continue;
        goBerserk(ctx, u.id, 'the Commissar went berserk (ASLRB A25.223)');
      }
    });

    // A25.22: the substitution, chosen in the side's setup.
    r.contribute({
      id: 'asl.commissar.setup',
      query: 'setup.illegal',
      ref: 'ASLRB A25.22',
      apply: (v, { side, action }, env) => v ?? ((action as CommissarSetupAction).commissars?.length ? commissarSetupIllegal(env, side, (action as CommissarSetupAction).commissars!) : null),
    });
    // Random play's and the computer opponent's other setup: every exchange allowed taken, 8-1 first (A25.22).
    r.contribute({
      id: 'asl.commissar.setupVariant',
      query: 'setup.variants',
      ref: 'ASLRB A25.22',
      apply(v, { side, todo, action }, env) {
        const chosen: PieceId[] = [];
        const candidates = commissarCandidates(env, side);
        const ordered = [...candidates.filter((id) => env.state.pieces[id]!.defId === 'ru.L81'), ...candidates.filter((id) => env.state.pieces[id]!.defId !== 'ru.L81')];
        for (const id of ordered) if (!commissarSubIllegal(env, side, id, [...chosen, id])) chosen.push(id);
        if (!chosen.length) return v;
        const variant: CommissarSetupAction = { ...action, commissars: chosen.sort() };
        return env.query('setup.illegal', { side, todo, action: variant }, null) ? v : [...v, variant];
      },
    });
    // After the setup's own steps (concealment among them), so a leader set up under "?" is exchanged out of sight (A12.12).
    r.procedure<SetupPlacedFn>(SETUP_PLACED, (next) => (ctx, action, decision) => {
      next?.(ctx, action, decision);
      if (decision.kind !== SETUP_DECISION) return;
      for (const id of [...((action as CommissarSetupAction).commissars ?? [])].sort()) {
        const p = pieceOf(ctx, id);
        ctx.emit('piece.replaced', { id, defId: COMMISSAR_SUBSTITUTES[p.defId]!, from: p.defId, reason: 'commissar-sub' });
      }
    });
  },
};
