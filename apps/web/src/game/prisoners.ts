import type { Decision, HexId, Piece, PieceId, QueryEnv, SideId } from '@asl/engine';
import {
  CAPTURE_CHOICE_DECISION,
  GUARD_CHOICE_DECISION,
  REARM_CHOICE_DECISION,
  type GuardChoice,
  type RearmChoice,
  ESCAPE_DECISION,
  SURRENDER_DECISION,
  UNARMED_HS,
  UNARMED_SQUAD,
  guardOf,
  guardRoom,
  hexOfLoc,
  isPrisoner,
  locOf,
  massacreTargets,
  noQuarterBy,
  edgeName,
  friendlyEdges,
  friendlyEdgesAt,
  pieceLabel,
  prisonersOf,
  prisonersState,
  stackReceivers,
  statics,
  surrenderRemaining,
  fitting,
  usNumber,
  type SurrenderDecisionData,
} from '@asl/rules';
import { t } from '../i18n';

/**
 * Prisoners on the board (ASLRB A20): the captor's surrender decision as map marks, the wheel entries of Guards and
 * Massacre, the StackPeek lines of prisoners and Unarmed units, the No Quarter badges. Pure functions of the game state.
 */

const short = (env: QueryEnv, p: Piece | undefined) => (p ? pieceLabel(env, p).replace(/^\S+ /, '') : '?');
/** Pieces named as the log names them, with their nationality, alike ones counted: "2 Russian Unarmed squads, Russian Unarmed HS". */
export function countedNames(env: QueryEnv, ps: Piece[]): string {
  const n = new Map<string, number>();
  for (const p of ps) n.set(pieceLabel(env, p), (n.get(pieceLabel(env, p)) ?? 0) + 1);
  return [...n].map(([label, k]) => (k === 1 ? label : `${k} ${/ HS$/.test(label) ? label : `${label}s`}`)).join(', ');
}

export interface SurrenderReceiver {
  unit: PieceId;
  hex: HexId;
  room: number;
  /** The units of the stack it takes on a click (all that fit). */
  fit: PieceId[];
  text: string;
}
export interface SurrenderView {
  loc: string;
  hex: HexId;
  units: PieceId[];
  receivers: SurrenderReceiver[];
  /** The stack is accepted in part: no refusal now (A20.21). */
  accepted: boolean;
}

/** The surrender the captor is asked about, as the map shows it: the stack, and each unit that may receive it, lit. */
export function surrenderView(env: QueryEnv, d: Decision | null | undefined): SurrenderView | null {
  if (!d || d.kind !== SURRENDER_DECISION) return null;
  const data = d.data as unknown as SurrenderDecisionData;
  const units = surrenderRemaining(env, data);
  const receivers = stackReceivers(env, data).map((g) => {
    const fit = fitting(env, g, units);
    const room = Math.max(0, guardRoom(env, g));
    const us = 5 * usNumber(env, g);
    const params = { guard: short(env, g), used: us - room, capacity: us };
    const text = fit.length ? t('game.prisoners.takes', { ...params, units: fit.map((u) => short(env, env.state.pieces[u])).join(', ') }) : t('game.prisoners.noRoom', params);
    return { unit: g.id, hex: hexOfLoc(locOf(env.state, g)!) as HexId, room, fit, text };
  });
  return { loc: data.at, hex: hexOfLoc(data.at) as HexId, units, receivers, accepted: !!data.accepted };
}

/** What a click on `hex` does in the surrender: take the stack to the receiving unit there with most room. */
export function surrenderClick(view: SurrenderView, hex: HexId): { type: 'surrender.accept'; to: PieceId; units: PieceId[] } | null {
  const r = view.receivers.filter((x) => x.hex === hex && x.fit.length).sort((a, b) => b.room - a.room)[0];
  return r ? { type: 'surrender.accept', to: r.unit, units: r.fit } : null;
}

/** The pointer over a hex during the surrender: who there would take whom, or nothing. */
export function surrenderHover(view: SurrenderView, hex: HexId): { text: string; barred: boolean } | null {
  const here = view.receivers.filter((x) => x.hex === hex);
  if (!here.length) return null;
  const best = here.filter((x) => x.fit.length).sort((a, b) => b.room - a.room)[0];
  return best ? { text: t('game.prisoners.clickAccept', { text: best.text }), barred: false } : { text: here[0]!.text, barred: true };
}

/** An entry of a stack's action wheel, with the action it runs; `confirm` asks first in the in-app Modal. */
export interface PrisonerEntry {
  label: string;
  icon: string;
  action: Record<string, unknown> & { type: string };
  hint: string;
  danger?: boolean;
  confirm?: { title: string; lines: string[] };
}

const enemyName = (env: QueryEnv, side: SideId) => statics(env).scenario.sides.find((s) => s.side !== side)?.name ?? t('game.prisoners.enemy');
const sideName = (env: QueryEnv, side: SideId) => statics(env).scenario.sides.find((s) => s.side === side)?.name ?? side;

/**
 * The prisoner entries of the wheel on the stack in `hex` for `owner` now (the reason a greyed one is refused comes from
 * the engine: `check`).
 */
export function prisonerEntries(env: QueryEnv, d: Decision | null | undefined, owner: SideId | null, hex: HexId): PrisonerEntry[] {
  if (!d || !owner || d.owner !== owner) return [];
  const out: PrisonerEntry[] = [];
  const here = Object.values(env.state.pieces).filter((p) => p.loc.kind === 'hex' && p.loc.hex === hex).sort((a, b) => (a.id < b.id ? -1 : 1));
  if (d.kind === SURRENDER_DECISION) {
    const v = surrenderView(env, d);
    if (v && v.hex === hex) {
      out.push({
        label: t('game.prisoners.refuse'),
        icon: '✖',
        danger: true,
        action: { type: 'surrender.refuse' },
        hint: t('game.prisoners.refuseHint', { enemy: enemyName(env, owner) }),
      });
      for (const u of v.units) out.push({ label: t('game.prisoners.free', { unit: short(env, env.state.pieces[u]) }), icon: '⇢', action: { type: 'surrender.free', unit: u }, hint: t('game.prisoners.freeHint') });
    }
    return out;
  }
  // The captor's choice of Guard (A20.5) and the owner's choice of counter (A20.551), on the stack concerned.
  if (d.kind === GUARD_CHOICE_DECISION) {
    const g = d.data as unknown as GuardChoice;
    const cur = env.state.pieces[g.units[0]!]?.loc;
    for (const to of g.candidates) {
      const guard = env.state.pieces[to];
      if (!guard || guard.loc.kind !== 'hex' || guard.loc.hex !== hex) continue;
      const now = cur?.kind === 'guarded' && cur.by === to;
      const params = { guard: short(env, guard), room: Math.max(0, guardRoom(env, guard)) };
      out.push({ label: now ? t('game.prisoners.guardAsNow', params) : t('game.prisoners.guard', params), icon: '⛓', action: { type: 'prisoners.chooseGuard', to }, hint: t('game.prisoners.guardHint', { guard: short(env, guard), units: g.units.map((u) => short(env, env.state.pieces[u])).join(', ') }) });
    }
    return out;
  }
  if (d.kind === REARM_CHOICE_DECISION) {
    const r = d.data as unknown as RearmChoice;
    const p = env.state.pieces[r.unit];
    if (p?.loc.kind === 'hex' && p.loc.hex === hex)
      for (const def of r.options) {
        const c = statics(env).counters[def];
        const as = c ? pieceLabel(env, { ...p, defId: def }).replace(/^\S+ /, '') : def;
        out.push({ label: p.defId === def ? t('game.prisoners.rearmAsNow', { as }) : t('game.prisoners.rearm', { as }), icon: '⚒', action: { type: 'prisoners.rearmAs', unit: r.unit, def }, hint: t('game.prisoners.rearmHint') });
      }
    return out;
  }
  if (d.kind !== 'phase') return out;
  const phase = env.state.phase;
  if (phase === 'RPh' || phase === 'APh') {
    for (const g of here.filter((p) => p.side === owner && prisonersOf(env, p.id).length)) {
      const ps = prisonersOf(env, g.id);
      const ids = ps.map((p) => p.id);
      const names = ps.map((p) => short(env, p)).join(', ');
      for (const to of here.filter((p) => p.side === owner && p.id !== g.id && (statics(env).counters[p.defId]?.kind ?? '') !== 'sw')) {
        out.push({ label: t('game.prisoners.transfer', { prisoners: names, to: short(env, to) }), icon: '⇄', action: { type: 'prisoners.transfer', units: ids, to: to.id }, hint: t('game.prisoners.transferHint') });
      }
      out.push({ label: t('game.prisoners.abandon', { prisoners: names }), icon: '⇣', action: { type: 'prisoners.abandon', units: ids }, hint: t('game.prisoners.abandonHint') });
      const hs = ps.filter((p) => p.defId === UNARMED_HS);
      if (hs.length >= 2) out.push({ label: t('game.prisoners.combine'), icon: '⊕', action: { type: 'prisoners.exchange', units: [hs[0]!.id, hs[1]!.id] }, hint: t('game.prisoners.automatic') });
      for (const sq of ps.filter((p) => p.defId === UNARMED_SQUAD)) out.push({ label: t('game.prisoners.split', { squad: short(env, sq) }), icon: '⊖', action: { type: 'prisoners.exchange', units: [sq.id] }, hint: t('game.prisoners.automatic') });
      out.push({ label: t('game.prisoners.deploy', { guard: short(env, g) }), icon: '⑂', action: { type: 'prisoners.guardDeploy', guard: g.id }, hint: t('game.prisoners.deployHint') });
    }
  }
  // A20.53: a Guard escorts its prisoners off its side's Friendly Board Edge in the MPh or APh, not eliminated for the VC;
  // greyed elsewhere with the engine's reason (not on that edge, not moving yet, its MF spent).
  if (phase === 'MPh' || phase === 'APh') {
    for (const g of here.filter((p) => p.side === owner && prisonersOf(env, p.id).length)) {
      const edges = friendlyEdgesAt(env, owner, hex);
      const edge = (edges.length ? edges : friendlyEdges(env, owner)).map(edgeName).join(' or ');
      out.push({
        label: `Escort prisoners off${edge ? ` (${edge} edge)` : ''}${here.filter((p) => p.side === owner && prisonersOf(env, p.id).length).length > 1 ? `: ${short(env, g)}` : ''}`,
        icon: '⇥',
        action: { type: 'escort.off', unit: g.id },
        hint: `${short(env, g)} leaves the map with ${countedNames(env, prisonersOf(env, g.id))}: not eliminated for the Victory Conditions, and they stay captured, their CVP doubled at the end (A20.53, A26.221, A20.1)`,
      });
    }
  }
  if (phase === 'PFPh' || phase === 'DFPh' || phase === 'AFPh') {
    for (const p of here.filter((u) => u.side === owner && !isPrisoner(u) && (statics(env).counters[u.defId]?.kind === 'squad' || statics(env).counters[u.defId]?.kind === 'hs' || statics(env).counters[u.defId]?.kind === 'leader'))) {
      const targets = massacreTargets(env, p.id);
      if (!targets.length) continue;
      const enemy = sideName(env, env.state.pieces[targets[0]!]!.side);
      const unit = short(env, p);
      const prisoners = targets.map((x) => short(env, env.state.pieces[x])).join(', ');
      out.push({
        label: t('game.prisoners.massacre', { unit, prisoners }),
        icon: '☠',
        danger: true,
        action: { type: 'prisoners.massacre', unit: p.id, targets },
        hint: t('game.prisoners.massacreHint', { unit, enemy }),
        confirm: {
          title: t('game.prisoners.massacreTitle'),
          lines: [t('game.prisoners.massacreEliminates', { unit, prisoners }), t('game.prisoners.massacreElr', { enemy }), t('game.prisoners.massacreNoQuarter', { enemy })],
        },
      });
    }
  }
  return out;
}

/** The StackPeek lines of a prisoner or Unarmed unit. */
export function prisonerLines(env: QueryEnv, p: Piece): string[] {
  const out: string[] = [];
  const g = guardOf(env, p);
  const owner = sideName(env, p.side);
  if (g) out.push(t('game.prisoners.guarded', { side: owner, guard: pieceLabel(env, g) }));
  else if (p.tags['prisoner'] === true) out.push(t('game.prisoners.abandoned', { side: owner }));
  if ((statics(env).counters[p.defId] as { unarmed?: true } | undefined)?.unarmed) out.push(t('game.prisoners.unarmed'));
  const was = p.tags['wasDef'] as string | undefined;
  const wd = was ? statics(env).counters[was] : undefined;
  if (wd && 'fp' in wd) out.push(t('game.prisoners.was', { unit: pieceLabel(env, { ...p, defId: was!, loc: { kind: 'eliminated' } }).replace(/^\S+ /, '') }));
  if (p.tags['escaping'] === true) out.push(t('game.prisoners.escaping'));
  return out;
}

/** The StackPeek line of a Guard. */
export function guardLine(env: QueryEnv, p: Piece): string | null {
  const ps = prisonersOf(env, p.id);
  if (!ps.length) return null;
  const us = ps.reduce((n, x) => n + usNumber(env, x), 0);
  const params = { prisoners: ps.map((x) => short(env, x)).join(', '), us, capacity: 5 * usNumber(env, p) };
  return us > usNumber(env, p) ? t('game.prisoners.guardLineOver', params) : t('game.prisoners.guardLine', params);
}

/** The No Quarter badges of the HUD: the VASL "No Quarter Declared" counter for each side that has invoked it (A20.3, A20.4). */
export function noQuarterBadges(env: QueryEnv): { side: SideId; marker: string; tip: string }[] {
  const st = prisonersState(env);
  return env.state.sides
    .filter((side) => noQuarterBy(env, side))
    .map((side) => ({
      side,
      marker: `NoQuarter-${statics(env).scenario.sides.find((s) => s.side === side)?.nationality ?? side}`,
      tip: t(st.massacre?.includes(side) ? 'game.prisoners.noQuarterMassacre' : 'game.prisoners.noQuarter', { side: sideName(env, side), enemy: enemyName(env, side) }),
    }));
}

export const PRISONER_DECISIONS = [SURRENDER_DECISION, CAPTURE_CHOICE_DECISION, ESCAPE_DECISION, GUARD_CHOICE_DECISION, REARM_CHOICE_DECISION];

/** The hexes a choice of Guard or counter is made on (lit on the map), with their badge. */
export function choiceMarks(env: QueryEnv, d: Decision | null | undefined, owner: SideId | null): { hex: HexId; text: string }[] {
  if (!d || !owner || d.owner !== owner) return [];
  if (d.kind === GUARD_CHOICE_DECISION) {
    const g = d.data as unknown as GuardChoice;
    return [...new Set(g.candidates.map((c) => env.state.pieces[c]).filter((p): p is Piece => !!p && p.loc.kind === 'hex').map((p) => (p.loc as { hex: HexId }).hex))].map((hex) => ({ hex, text: t('game.prisoners.chooseGuardMark') }));
  }
  if (d.kind === REARM_CHOICE_DECISION) {
    const p = env.state.pieces[(d.data as unknown as RearmChoice).unit];
    return p?.loc.kind === 'hex' ? [{ hex: p.loc.hex as HexId, text: t('game.prisoners.rearmMark') }] : [];
  }
  return [];
}
