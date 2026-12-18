import type { Action, Ctx, Decision, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { byId, otherSide, personnelAt, statics } from '../common/pieces';
import { locOf, type LocId } from '../common/location';
import { CCP, ccStateOf, type CcFn, type ResolveCcAttackFn } from '../sk1/closeCombat';
import { inMelee, isBroken, mmc, pieceOf, setTags, smc } from '../sk1/status';
import { pieceLabel } from '../labels';
import { ESCAPING, PRISONER, WAS_DEF, guardOf, isArmedPersonnel, isPrisoner, isUnarmedDef, rearm, setGuard, usNumber } from './prisoners';

/**
 * Escape (ASLRB A20.55, A11.33, A11.34, A20.551).
 *
 * - "Unless a Melee exists in the Location, prisoners must pass a NTC before they can attack their Guard. This attack can only
 *   occur during the CCPh and only if the Guard is broken. Once a Melee exists within the Location, prisoners may ... attack
 *   without passing a NTC and even if the Guard is not broken." A captured leader's leadership applies to the others' NTC
 *   (Q&A to A20.54 & A20.55).
 * - "Prisoners must eliminate their Guard before they can attack any other units in that Location unless they attack their
 *   Guard and other units in the same Location as part of the same CC attack."
 * - "Prisoner CC attacks are sequential in that the prisoners may make all of their CC attacks before they can be attacked in
 *   turn by the survivors and any other enemy units" (A11.33; first of the sequential criteria, A11.34); a combined attack with
 *   other friendly units gets the same benefit (Q&A to A20.55).
 * - Escape succeeds when no enemy unit (other than prisoners) is left in the Location, or by Withdrawal from Melee or
 *   Infiltration (A11.22); otherwise the escapers are in Melee with their captors. A non-participating prisoner "remains under
 *   control of the Guard". Only Infantry escape; Italians and Japanese do not unless abandoned.
 * - A20.551's rearming for an armed enemy unit eliminated in CC is `asl/capture.ts`'s, for every CC attack.
 * Played: as the CCPh begins, the prisoners that may try are set in their Guard's Location (`escapeFrom`), so that it is a CC
 * Location; as its CC begins their owner tries them one by one (the NTC at once) or not, then declares their attacks, before
 * any other attack there. Those that do not escape go back above their Guard.
 */

export const ESCAPE_DECISION = 'asl.escape';
export const ESCAPE_EVENT = 'asl.escape.ntc';
/** A prisoner set in its Guard's Location for this CCPh's escape (the Guard's id); off when it escapes or goes back. */
export const ESCAPE_FROM = 'escapeFrom';

/**
 * A prisoner taking no part in combat: under guard or abandoned (A20.5, A20.53), not set out for this CCPh's escape nor in
 * the act of it, nor in a Melee its escape left (A20.55: "Once Melee exists with a Guard, prisoners may attempt Withdrawal
 * from Melee"). "A CC attack against a Guard does not affect its prisoners" (A20.54): such a prisoner is in no CC and holds
 * no one in Melee.
 */
export const isNonCombatantPrisoner = (env: QueryEnv, p: Piece): boolean =>
  isPrisoner(p) && p.tags[ESCAPING] !== true && p.tags[ESCAPE_FROM] === undefined && !(p.loc.kind === 'hex' && inMelee(env, locOf(env.state, p)));

export interface EscapeData {
  loc: LocId;
  side: SideId;
  step: 'ntc' | 'attack';
}
export interface EscapeNtcEvent {
  unit: PieceId;
  dr: [number, number] | null;
  drm: number;
  morale: number;
  passed: boolean;
}

/** A prisoner who may try to escape now: Infantry, not Italian or Japanese unless abandoned (A20.55, footnote 27). */
function mayEscape(env: QueryEnv, p: Piece): boolean {
  const g = guardOf(env, p);
  if (!g || g.loc.kind !== 'hex') return false;
  const nat = statics(env).counters[(p.tags[WAS_DEF] as string | undefined) ?? p.defId]?.nationality;
  if (nat === 'it' || nat === 'ja') return false;
  return isBroken(g) || inMelee(env, locOf(env.state, g));
}

/** Prisoners set in `loc` for its escape this CCPh. */
export const escapersAt = (env: QueryEnv, loc: LocId, side?: SideId): Piece[] =>
  Object.values(env.state.pieces)
    .filter((p) => p.tags[ESCAPE_FROM] !== undefined && p.loc.kind === 'hex' && locOf(env.state, p) === loc && (!side || p.side === side))
    .sort(byId);

const morale = (env: QueryEnv, p: Piece) => smc(env, p)?.morale ?? mmc(env, p)?.morale ?? 6;
/** The best leadership of the other captured leaders there (Q&A to A20.54 & A20.55). */
function leaderDrm(env: QueryEnv, p: Piece): number {
  const loc = locOf(env.state, p)!;
  return Math.min(0, ...escapersAt(env, loc, p.side).filter((x) => x.id !== p.id && !!smc(env, x)).map((x) => smc(env, x)!.leadership));
}

/** Back above its Guard (it did not try, or failed its NTC). */
function back(ctx: Ctx, p: Piece) {
  const g = ctx.state.pieces[p.tags[ESCAPE_FROM] as PieceId];
  setTags(ctx, p.id, { [ESCAPE_FROM]: null, [ESCAPING]: null });
  if (g && g.loc.kind === 'hex') setGuard(ctx, [p.id], g.id, 'succession', null);
}

/** Why `unit` may not try to escape now, or null. */
export function escapeTryIllegal(env: QueryEnv, d: EscapeData, unit: PieceId): string | null {
  const p = env.state.pieces[unit];
  if (!p || p.side !== d.side || p.tags[ESCAPE_FROM] === undefined || locOf(env.state, p) !== d.loc) return 'Not a prisoner that may escape here';
  if (p.tags[ESCAPING] === true) return 'Already escaping';
  return null;
}

/** Why the escapers' attack may not be made, or null (A20.55). */
export function escapeAttackIllegal(env: QueryEnv, d: EscapeData, attackers: PieceId[], targets: PieceId[]): string | null {
  if (!attackers.length || !targets.length) return 'Name the attackers and their targets';
  const done = new Set(ccStateOf(env)?.attacked ?? []);
  const escapers = attackers.filter((a) => env.state.pieces[a]?.tags[ESCAPING] === true);
  if (!escapers.length) return 'Only an attack with escaping prisoners goes first (ASLRB A20.55)';
  for (const a of attackers) {
    const p = env.state.pieces[a];
    if (!p || p.side !== d.side || p.loc.kind !== 'hex' || locOf(env.state, p) !== d.loc) return 'Not a unit of yours here';
    if (done.has(a)) return `${pieceLabel(env, p)} has attacked`;
    if (p.tags[ESCAPE_FROM] !== undefined && p.tags[ESCAPING] !== true) return `${pieceLabel(env, p)} has not passed its NTC (ASLRB A20.55)`;
    if (p.tags[ESCAPE_FROM] === undefined && (isBroken(p) || !isArmedPersonnel(env, p))) return `${pieceLabel(env, p)} may not attack`;
  }
  for (const t of targets) {
    const p = env.state.pieces[t];
    if (!p || p.side === d.side || p.loc.kind !== 'hex' || locOf(env.state, p) !== d.loc) return 'Not an enemy unit here';
  }
  // "Prisoners must eliminate their Guard before they can attack any other units ... unless ... part of the same CC attack."
  for (const e of escapers) {
    const g = env.state.pieces[env.state.pieces[e]!.tags[ESCAPE_FROM] as PieceId];
    if (g && g.loc.kind === 'hex' && locOf(env.state, g) === d.loc && !targets.includes(g.id)) return `The Guard (${pieceLabel(env, g)}) first, or in the same attack (ASLRB A20.55)`;
  }
  return null;
}

function escapeAttackOptions(env: QueryEnv, d: EscapeData): { attackers: PieceId[]; targets: PieceId[] }[] {
  const done = new Set(ccStateOf(env)?.attacked ?? []);
  const mine = escapersAt(env, d.loc, d.side).filter((p) => p.tags[ESCAPING] === true && !done.has(p.id)).map((p) => p.id);
  if (!mine.length) return [];
  const enemy = personnelAt(env, d.loc, otherSide(env.state, d.side)).map((p) => p.id);
  const guards = [...new Set(mine.map((u) => env.state.pieces[u]!.tags[ESCAPE_FROM] as PieceId))].filter((g) => enemy.includes(g));
  const out = [{ attackers: mine, targets: guards.length ? guards : enemy }];
  if (guards.length && enemy.length > guards.length) out.push({ attackers: mine, targets: enemy });
  return out.filter((o) => o.targets.length && !escapeAttackIllegal(env, d, o.attackers, o.targets));
}

export const aslEscapeModule: RuleModule = {
  id: 'asl.escape',
  ref: 'ASLRB A20.55, A11.33, A11.34, A20.551',
  summary: 'Escape: the NTC, the prisoners\' attacks first, rearming.',
  requires: ['asl.prisoners', 'asl.capture'],
  install(r) {
    r.event<EscapeNtcEvent>({ type: ESCAPE_EVENT, apply() {} });
    r.event<{ units: PieceId[] }>({
      type: 'asl.escape.offer',
      apply(d, p) {
        for (const u of p.units) {
          const piece = d.pieces[u]!;
          if (piece.loc.kind !== 'guarded') continue;
          const g = d.pieces[piece.loc.by]!;
          piece.tags[ESCAPE_FROM] = g.id;
          piece.loc = g.loc.kind === 'hex' ? { kind: 'hex', hex: g.loc.hex, ...(g.loc.level ? { level: g.loc.level } : {}), ...(g.loc.sub ? { sub: g.loc.sub } : {}) } : piece.loc;
        }
      },
    });

    // As the CCPh begins (before its CC Locations are found), the prisoners that may try are set in their Guard's Location.
    r.on<{ phase: string }>({
      id: 'asl.escape.offer',
      event: 'turn.phaseStarted',
      priority: -5,
      handler(ctx, ev) {
        if (ev.payload.phase !== 'CCPh') return;
        const units = Object.values(ctx.state.pieces).filter((p) => p.loc.kind === 'guarded' && mayEscape(ctx, p)).map((p) => p.id).sort();
        if (units.length) ctx.emit('asl.escape.offer', { units });
        // Escapers already in Melee with their captors: no NTC, and their attacks still come first ("Prisoner CC attacks are
        // sequential").
        for (const p of Object.values(ctx.state.pieces).filter((x) => x.loc.kind === 'hex' && x.tags[PRISONER] === true && inMelee(ctx, locOf(ctx.state, x))).sort(byId)) {
          setTags(ctx, p.id, { [ESCAPE_FROM]: '', [ESCAPING]: true });
        }
      },
    });

    // At its Location's CC: the NTCs, then the escapers' attacks, before anything else there.
    r.procedure<CcFn>(CCP.startLocation, (next) => (ctx) => {
      const loc = ccStateOf(ctx)?.hex;
      const ready = loc ? escapersAt(ctx, loc) : [];
      const side = ready[0]?.side;
      if (loc && side && ready.some((p) => p.tags[ESCAPING] !== true)) {
        ctx.pushDecision({ kind: ESCAPE_DECISION, owner: side, deadlineClass: 'turn', data: { loc, side, step: 'ntc' } satisfies EscapeData as unknown as Record<string, unknown> });
        return;
      }
      if (loc && side && escapeAttackOptions(ctx, { loc, side, step: 'attack' }).length) {
        ctx.pushDecision({ kind: ESCAPE_DECISION, owner: side, deadlineClass: 'turn', data: { loc, side, step: 'attack' } satisfies EscapeData as unknown as Record<string, unknown> });
        return;
      }
      next!(ctx);
    });

    r.action<Action & { unit: PieceId }>({
      type: 'escape.try',
      decisionKinds: [ESCAPE_DECISION],
      legal: (env, d) => {
        const data = d.data as unknown as EscapeData;
        return data.step === 'ntc' ? escapersAt(env, data.loc, data.side).filter((p) => !escapeTryIllegal(env, data, p.id)).map((p) => ({ type: 'escape.try', unit: p.id })) : [];
      },
      validate: (env, a, d) => ((d.data as unknown as EscapeData).step === 'ntc' ? escapeTryIllegal(env, d.data as unknown as EscapeData, a.unit) : 'The NTCs are over'),
      resolve(ctx, a, d) {
        const data = d.data as unknown as EscapeData;
        const p = pieceOf(ctx, a.unit);
        const melee = inMelee(ctx, data.loc);
        const drm = leaderDrm(ctx, p);
        const m = morale(ctx, p);
        let dr: [number, number] | null = null;
        let passed = true;
        if (!melee) {
          const roll = ctx.roll(`Escape NTC for ${a.unit} (Morale ${m})`);
          dr = roll.dice as [number, number];
          passed = roll.total + drm <= m;
        }
        ctx.emit(ESCAPE_EVENT, { unit: a.unit, dr, drm, morale: m, passed } satisfies EscapeNtcEvent);
        if (passed) setTags(ctx, a.unit, { [ESCAPING]: true });
        else back(ctx, p);
        ctx.popDecision(d.id);
        ctx.proc<CcFn>(CCP.startLocation)(ctx);
      },
    });
    r.action<Action>({
      type: 'escape.done',
      decisionKinds: [ESCAPE_DECISION],
      legal: () => [{ type: 'escape.done' }],
      resolve(ctx, _a, d) {
        const data = d.data as unknown as EscapeData;
        // The NTCs over: those that did not try go back above their Guard. The attacks over: no more escape attacks first.
        for (const p of escapersAt(ctx, data.loc, data.side)) {
          if (p.tags[ESCAPING] !== true) back(ctx, p);
          else if (data.step === 'attack') setTags(ctx, p.id, { [ESCAPE_FROM]: null });
        }
        ctx.popDecision(d.id);
        ctx.proc<CcFn>(CCP.startLocation)(ctx);
      },
    });
    r.action<Action & { attackers: PieceId[]; targets: PieceId[] }>({
      type: 'escape.attack',
      decisionKinds: [ESCAPE_DECISION],
      legal: (env, d) => {
        const data = d.data as unknown as EscapeData;
        return data.step === 'attack' ? escapeAttackOptions(env, data).map((o) => ({ type: 'escape.attack', ...o })) : [];
      },
      validate: (env, a, d) => {
        const data = d.data as unknown as EscapeData;
        return data.step === 'attack' ? escapeAttackIllegal(env, data, a.attackers, a.targets) : 'Pass the NTCs first';
      },
      resolve(ctx, a, d) {
        const data = d.data as unknown as EscapeData;
        ctx.proc<ResolveCcAttackFn>(CCP.resolveAttack)(ctx, data.side, { attackers: [...a.attackers], targets: [...a.targets] });
        const st = ccStateOf(ctx)!;
        ctx.emit('sk1.cc.state', { state: { ...st, attacked: [...new Set([...(st.attacked ?? []), ...a.attackers])].sort() } });
        ctx.popDecision(d.id);
        if (!escapeAttackOptions(ctx, data).length) {
          for (const p of escapersAt(ctx, data.loc, data.side)) setTags(ctx, p.id, { [ESCAPE_FROM]: null });
        }
        ctx.proc<CcFn>(CCP.startLocation)(ctx);
      },
    });
    r.autoResolver({ id: 'asl.escape.timeout', decisionKind: ESCAPE_DECISION, resolve: (_env, _d, reason) => (reason === 'timeout' ? { type: 'escape.done' } : null) });

    // Nothing of an escape outlives the CCPh: any escaper still set out goes back above its Guard.
    r.on<{ phase: string }>({
      id: 'asl.escape.end',
      event: 'turn.phaseEnded',
      priority: -5,
      handler(ctx, ev) {
        if (ev.payload.phase !== 'CCPh') return;
        for (const p of Object.values(ctx.state.pieces).filter((x) => x.tags[ESCAPE_FROM] !== undefined).sort(byId)) {
          if (p.loc.kind === 'hex' && p.tags[ESCAPING] !== true) back(ctx, p);
          else setTags(ctx, p.id, { [ESCAPE_FROM]: null });
        }
      },
    });
  },
};
