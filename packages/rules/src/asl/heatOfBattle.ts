import type { Action, Ctx, Piece, PieceId, QueryEnv, RuleModule } from '@asl/engine';
import { defOf, isMmcDef, isSmcDef, statics } from '../common/pieces';
import type { MmcDef, SmcDef } from '../common/statics';
import { P as MP, type AfterOriginalTwoFn, type OriginalTwo, type UnitFn } from '../sk1/morale';
import { DISRUPTED } from './disruption';
import { locOf } from '../common/location';
import { knownEnemiesFrom } from '../sk1/known';
import { type DrmNote, T, isBroken, mmc, pieceOf, setTags, smc } from '../sk1/status';
import { queueHobSurrender, receiversOf, surrenderExempt } from './surrender';
import { isUnarmedDef } from './prisoners';
import { isFanatic } from './fanatic';
import { isHwActive } from './hwStatus';

/**
 * Heat of Battle (ASLRB A15.1): "A Heat of Battle DR follows any Original MC or Rally (not Self-Rally) DR of 2", for every
 * unit not exempt: "Unarmed units, Cavalry, PRC, Heroes, crews ..., participants in a Human Wave attack, already berserk
 * units, Climbing/Swimming/Wading units, and units in boats/on parachute counters" (the chart adds Banzai and Panji MC).
 * The DR comes after the MC's own result, for a unit that survives it (Q&A to A10.3 & A15.: a broken HS eliminated by its
 * failure rolls none), inside the attack's checks (a leader's result is known before the next unit checks: Q&A to A15.1
 * & A15.41), and before any Leader Loss check (Q&A to A10.21). Its DRM (cumulative): -1 Elite (Class E; "SMC are elite",
 * A1.11), British, Finnish; +1 Broken ("even if the unit rallied as a result of the 2 DR"), Inexperienced; +1 French,
 * Partisan; +2 Russian, Allied Minor; +3 Axis Minor, Italian; +4 Japanese (those not in full ASL play are not listed).
 *
 * Results by the Final DR: ≤ 6 Hero creation (A15.21); 5–8 Battle Hardening (A15.3), so 5 and 6 both; 9–11 Berserk
 * (A15.4); ≥ 12 Surrender (A15.5) [non-elite Italians on ≥ 10]. "Treat as Berserk" a Surrender of a Fanatic, of SS vs
 * Russians, or of a unit subject to No Quarter (A15.5); "Treat as Battle Hardening" a Berserk result with "no Known Enemy
 * units in LOS (15.44)".
 */

export const BERSERK = 'berserk';
export const HEROIC = 'heroic';
export const HOB_EVENT = 'asl.hob';
export const HARDEN_DECISION = 'asl.hobHarden';
export const HARDENED_EVENT = 'asl.hob.hardened';

export type HobResult = 'hero' | 'harden' | 'berserk' | 'surrender';
export interface HobEvent {
  unit: PieceId;
  /** What called it: the MC's reason, or a leader's rally. */
  source: string;
  dr: number;
  drm: number;
  final: number;
  explain: DrmNote[];
  /** The results the table gives, in the order they apply. */
  results: HobResult[];
  /** A result the table gave that a rule turned into another (A15.5 "Treat as Berserk", A15.44). */
  treated?: { from: HobResult; to: HobResult; why: string };
  /** Results the table (or a treatment) gave that a rule takes away from this unit, with why (`hob.resultBarred`). */
  barred?: { result: HobResult; why: string }[];
}
export interface HardenedEvent {
  unit: PieceId;
  from: string;
  /** The new counter, or 'fanatic'. */
  to: string;
  accepted: boolean;
}
export interface HardenQuestion {
  unit: PieceId;
  from: string;
  to: string;
  /**
   * What brought the question, shown with it: the resolution that asks is suspended, so nothing of it (the attack, the
   * Original 2, the Heat of Battle DR) has reached the log yet. A Heat of Battle DR (A15.1) gives what called it (the
   * MC's reason or the rally) and the DR; a berserk charge with no route to any Known enemy gives its reason (A15.45).
   */
  cause?: HardenCause;
}
export type HardenCause = { kind: 'hob'; source: string; dr: number; drm: number; final: number } | { kind: 'other'; why: string };
export type HardenAction = Action & { type: 'hob.harden'; accept: boolean };

export const isBerserk = (p: Piece) => p.tags[BERSERK] === true;
export const isHeroic = (p: Piece) => p.tags[HEROIC] === true;
/** A hero counter (A15.2), not a heroic leader. */
export const isHeroDef = (env: QueryEnv, p: Piece) => !!(defOf(env, p) as SmcDef).hero && isSmcDef(defOf(env, p));
/** A hero or a heroic leader: "a hero" for every rule that names one (A15.2, A15.21). */
export const isHeroLike = (env: QueryEnv, p: Piece) => isHeroDef(env, p) || isHeroic(p);
/** A leader in the full sense: a SMC with leadership, not a hero counter (A15.2: a hero is not a leader). */
export const isLeaderUnit = (env: QueryEnv, p: Piece) => !!smc(env, p) && !isHeroDef(env, p);

/** Why a unit takes no Heat of Battle DR (A15.1), or null. */
export function hobExempt(env: QueryEnv, p: Piece): string | null {
  if (p.loc.kind !== 'hex') return 'not on the map';
  const d = defOf(env, p);
  if (!isMmcDef(d) && !isSmcDef(d)) return 'not Infantry';
  if (isUnarmedDef(env, p)) return 'Unarmed (ASLRB A15.1)';
  if (isMmcDef(d) && d.kind === 'crew') return 'a crew (ASLRB A15.1)';
  if (isHeroLike(env, p)) return 'a hero (ASLRB A15.1)';
  if (isBerserk(p)) return 'already berserk (ASLRB A15.1)';
  if (isHwActive(p)) return 'part of a Human Wave (ASLRB A15.1, A25.23)';
  return null;
}

/** Whether a unit is elite for Heat of Battle: Class E, or any SMC (A1.11 "SMC are elite"). */
export const isEliteUnit = (env: QueryEnv, p: Piece) => !!smc(env, p) || mmc(env, p)?.quality === 'E';

const NATION_DRM: Record<string, [number, string]> = { br: [-1, 'British'], ru: [2, 'Russian'], al: [2, 'Allied Minor'], it: [3, 'Italian'], fr: [1, 'French'], fi: [-1, 'Finnish'], ja: [4, 'Japanese'] };

/** The Heat of Battle DRM for `p` (A15.1's list), each with its label. */
export function hobDrm(env: QueryEnv, p: Piece, wasBroken: boolean): { value: number; notes: DrmNote[] } {
  const notes: DrmNote[] = [];
  let value = 0;
  const add = (id: string, n: number, why: string) => {
    value += n;
    notes.push({ id, label: `${n > 0 ? '+' : ''}${n} ${why}` });
  };
  if (isEliteUnit(env, p)) add('hob.elite', -1, 'Elite');
  const nat = NATION_DRM[defOf(env, p).nationality];
  if (nat) add('hob.nation', nat[0], nat[1]);
  if (wasBroken || isBroken(p)) add('hob.broken', 1, 'broken');
  if (env.query('unit.inexperienced', { unit: p.id }, false)) add('hob.inexperienced', 1, 'Inexperienced');
  return { value, notes };
}

/** Non-elite Italian (and Axis Minor) Personnel surrender on a Final DR ≥ 10 instead of going berserk (A15.4, A15.1 †). */
const surrendersOnTen = (env: QueryEnv, p: Piece) => defOf(env, p).nationality === 'it' && !isEliteUnit(env, p);

/** The table (A15.1): the results of a Final Heat of Battle DR. */
export function hobResults(env: QueryEnv, p: Piece, final: number): HobResult[] {
  if (final >= 12 || (final >= 10 && surrendersOnTen(env, p))) return ['surrender'];
  if (final >= 9) return ['berserk'];
  const out: HobResult[] = [];
  if (final <= 6) out.push('hero');
  if (final >= 5) out.push('harden');
  return out;
}

/** The unit `p` is Battle Hardened into (A15.3): its def's exchange, or null where it has none (a crew, an Unarmed unit). */
export function hardenTo(env: QueryEnv, p: Piece): string | null {
  const d = defOf(env, p) as MmcDef | SmcDef;
  // The counter's exchange, unless a nationality rule gives another (A25.211's Russian SMG squads).
  const to = d.battleHardening ? env.query('unit.hardenTo', { unit: p.id }, d.battleHardening) : undefined;
  if (!to) return null;
  if (to !== 'fanatic' && !statics(env).counters[to]) return null;
  return to;
}

/** Whether Battle Hardening would change anything for `p`: an exchange, Fanaticism gained, or a broken/pinned unit rallied. */
function hardenChanges(env: QueryEnv, p: Piece, to: string): boolean {
  if (to !== 'fanatic') return true;
  return !isFanatic(p) || isBroken(p) || p.tags[T.pinned] === true;
}

/**
 * Battle Hardening (A15.3): "exchanging it for an unbroken, unpinned unit of the same size but the next higher quality"
 * (`battleHardening` on its counter); "An already elite MMC (or best possible leader ...) which is Battle Hardened also
 * becomes Fanatic (10.8) and is marked with a Fanatic counter ... but cannot attain any loftier status due to yet another
 * Battle Hardening result". "Battle Hardening can be refused": its owner is asked as the result comes, and the rest of the
 * resolution waits (`ctx.suspend`); the timeout accepts. The unit keeps what rides the piece (its fire and move status,
 * A19.13's Unit Substitution; Fanatic, A15.3); a broken unit is rallied (no DM, not Disrupted).
 */
export function battleHarden(ctx: Ctx, unit: PieceId, cause?: HardenCause) {
  const p = pieceOf(ctx, unit);
  const to = hardenTo(ctx, p);
  if (!to || !hardenChanges(ctx, p, to)) return;
  const question: HardenQuestion = { unit, from: p.defId, to, ...(cause ? { cause } : {}) };
  const answer = (ctx.answer() ?? ctx.suspend({ kind: HARDEN_DECISION, owner: p.side, deadlineClass: 'interrupt', data: question as unknown as Record<string, unknown> })) as HardenAction;
  const accepted = answer.accept !== false;
  ctx.emit(HARDENED_EVENT, { unit, from: p.defId, to, accepted } satisfies HardenedEvent);
  if (!accepted) return;
  if (to !== 'fanatic') ctx.emit('piece.replaced', { id: unit, defId: to, from: p.defId, reason: 'bh' });
  setTags(ctx, unit, { [T.broken]: null, [T.dm]: null, [T.pinned]: null, disrupted: null, ...(to === 'fanatic' ? { fanatic: true } : {}) });
  ctx.proc<HardenedFn>(HOB_HARDENED)(ctx, unit, to);
}

/** What follows an accepted Battle Hardening, once the unit is exchanged (A16.3's regain attempt after a leader's). */
export type HardenedFn = (ctx: Ctx, unit: PieceId, to: string) => void;
export const HOB_HARDENED = 'asl.hob.hardened';

export const HOB_SURRENDER_EVENT = 'asl.hob.surrender';
/**
 * Heat of Battle Surrender (A15.5): "become broken if it is not already, and Disrupted (19.12), and to Surrender
 * immediately to any ADJACENT Known Good Order armed enemy Infantry ... as if they shared the same Location. If no such
 * enemy unit is ADJACENT, the unit is only Disrupted instead". Disrupted, it is under DM (Q&A to A10.62, A15. & E1.54:
 * "Because it is newly disrupted, it is DM"); a leader of any grade (A19.12 "Non-6+1 leaders become Disrupted only by
 * Heat of Battle"). The surrender itself is the captor's decision, asked as the next decision is (`asl/surrender.ts`).
 */
export function hobSurrender(ctx: Ctx, unit: PieceId) {
  ctx.proc<UnitFn>(MP.breakUnit)(ctx, unit, 'heatOfBattle');
  if (!ctx.state.pieces[unit] || ctx.state.pieces[unit]!.loc.kind !== 'hex') return;
  setTags(ctx, unit, { [DISRUPTED]: true, [T.dm]: true });
  const receivers = receiversOf(ctx, pieceOf(ctx, unit), true).map((r) => r.id);
  ctx.emit(HOB_SURRENDER_EVENT, { unit, receivers });
  if (receivers.length) queueHobSurrender(ctx, unit);
}

/** What the HoB DR's results do, in order (`results`); each later commit of a result kind adds its effect here. */
export type HobEffectFn = (ctx: Ctx, unit: PieceId, result: HobResult, ev: HobEvent) => void;
export const HOB_EFFECT = 'asl.hob.effect';

/** The Heat of Battle DR for `unit` after its Original 2 (A15.1), its results applied. */
export function heatOfBattle(ctx: Ctx, unit: PieceId, info: OriginalTwo) {
  const p = ctx.state.pieces[unit];
  if (!p || hobExempt(ctx, p)) return;
  const drm = hobDrm(ctx, p, info.wasBroken);
  const roll = ctx.roll(`Heat of Battle DR for ${unit}`);
  const final = roll.total + drm.value;
  let results = hobResults(ctx, p, final);
  let treated: HobEvent['treated'];
  // A15.5: units that never surrender "instead become berserk"; A15.44: a berserk result with no Known enemy in LOS is
  // Battle Hardening instead.
  const exempt = results[0] === 'surrender' ? ctx.query('hob.surrenderExempt', { unit }, null) : null;
  if (exempt) {
    results = ['berserk'];
    treated = { from: 'surrender', to: 'berserk', why: exempt };
  }
  if (results[0] === 'berserk' && !ctx.query('hob.berserkPossible', { unit }, true)) {
    treated = { from: treated?.from ?? 'berserk', to: 'harden', why: 'no Known enemy unit in its LOS (ASLRB A15.44)' };
    results = ['harden'];
  }
  // A result no rule lets this unit have (a Commissar's Battle Hardening, A25.221) has no effect.
  const barred = results.flatMap((result) => {
    const why = ctx.query('hob.resultBarred', { unit, result }, null);
    return why ? [{ result, why }] : [];
  });
  if (barred.length) results = results.filter((x) => !barred.some((b) => b.result === x));
  const ev: HobEvent = { unit, source: info.reason, dr: roll.total, drm: drm.value, final, explain: drm.notes, results, ...(treated ? { treated } : {}), ...(barred.length ? { barred } : {}) };
  ctx.emit(HOB_EVENT, ev);
  for (const r of results) {
    if (ctx.state.pieces[unit]?.loc.kind !== 'hex') return;
    ctx.proc<HobEffectFn>(HOB_EFFECT)(ctx, unit, r, ev);
  }
}

const otherSideOf = (env: QueryEnv, unit: PieceId) => env.state.sides.find((s) => s !== env.state.pieces[unit]!.side)!;

/** Whether a Known enemy unit is in `p`'s LOS (A15.44); prisoners are ignored (A20.4: not with them, it "will ignore them"). */
export function hasKnownEnemyInLos(env: QueryEnv, p: Piece): boolean {
  const loc = locOf(env.state, p);
  return !!loc && knownEnemiesFrom(env, p.side, loc).length > 0;
}

declare module '@asl/engine' {
  interface QueryCatalog {
    /** Why a unit given a Heat of Battle Surrender becomes berserk instead (A15.5), or null. */
    'hob.surrenderExempt': { ctx: { unit: PieceId }; value: string | null };
    /** Whether a berserk result stands: false turns it into Battle Hardening (A15.44: no Known enemy unit in its LOS). */
    'hob.berserkPossible': { ctx: { unit: PieceId }; value: boolean };
    /** Why `unit` may not have a Heat of Battle result at all (none here; a Commissar's Battle Hardening, A25.221), or null. */
    'hob.resultBarred': { ctx: { unit: PieceId; result: HobResult }; value: string | null };
    /** The def a unit Battle Hardens to (A15.3), or 'fanatic': its counter's `battleHardening`, or a nationality rule's (A25.211). */
    'unit.hardenTo': { ctx: { unit: PieceId }; value: string };
  }
}

export const aslHeatOfBattleModule: RuleModule = {
  id: 'asl.heatOfBattle',
  ref: 'ASLRB A15.1, A15.3',
  summary: 'The Heat of Battle DR after an Original 2 on a MC or a leader\'s Rally DR; Battle Hardening, refusable by its owner.',
  requires: ['sk1.morale', 'sk1.rally', 'asl.fanatic', 'asl.prisoners'],
  install(r) {
    r.event<HobEvent>({ type: HOB_EVENT, apply() {} });
    r.event<HardenedEvent>({ type: HARDENED_EVENT, apply() {} });
    r.event<{ unit: PieceId; receivers: PieceId[] }>({ type: HOB_SURRENDER_EVENT, apply() {} });
    r.procedure<AfterOriginalTwoFn>(MP.afterOriginalTwo, (next) => (ctx, unit, info) => {
      next?.(ctx, unit, info);
      heatOfBattle(ctx, unit, info);
    });
    r.contribute({
      id: 'asl.hob.surrenderExempt',
      query: 'hob.surrenderExempt',
      ref: 'ASLRB A15.5',
      // "Units subject to No Quarter, ... Fanatics ... never surrender by the RtPh method nor do SS vs Russians (20.21)".
      apply: (v, { unit }, env) => v ?? surrenderExempt(env, pieceOf(env, unit), otherSideOf(env, unit)),
    });
    r.contribute({
      id: 'asl.hob.knownEnemyInLos',
      query: 'hob.berserkPossible',
      ref: 'ASLRB A15.44',
      apply: (v, { unit }, env) => v && hasKnownEnemyInLos(env, pieceOf(env, unit)),
    });
    r.procedure<HardenedFn>(HOB_HARDENED, () => () => {});
    r.procedure<HobEffectFn>(HOB_EFFECT, () => (ctx, unit, result, ev) => {
      if (result === 'harden') battleHarden(ctx, unit, { kind: 'hob', source: ev.source, dr: ev.dr, drm: ev.drm, final: ev.final });
      if (result === 'surrender') hobSurrender(ctx, unit);
    });

    // A15.3 "Battle Hardening can be refused": the owner's answer to the suspended resolution (`battleHarden`).
    r.action<HardenAction>({
      type: 'hob.harden',
      decisionKinds: [HARDEN_DECISION],
      legal: () => [{ type: 'hob.harden', accept: true }, { type: 'hob.harden', accept: false }] as HardenAction[],
      validate: (_env, a) => (typeof a.accept === 'boolean' ? null : 'Accept or refuse the Battle Hardening'),
      resolve: () => {
        throw new Error('answered through the suspended resolution');
      },
    });
    r.autoResolver({ id: 'asl.hob.harden.timeout', decisionKind: HARDEN_DECISION, resolve: (_env, _d, reason) => (reason === 'timeout' ? { type: 'hob.harden', accept: true } : null) });
  },
};
