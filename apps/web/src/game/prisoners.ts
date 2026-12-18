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
    const what = fit.length ? `Takes ${fit.map((u) => short(env, env.state.pieces[u])).join(', ')} prisoner` : 'No room for any of them';
    return { unit: g.id, hex: hexOfLoc(locOf(env.state, g)!) as HexId, room, fit, text: `${short(env, g)}: ${what}; Guard capacity ${us - room} of ${us} US# (A20.51)` };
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
  return best ? { text: `${best.text}. Click to accept the surrender (A20.21).`, barred: false } : { text: here[0]!.text, barred: true };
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

const enemyName = (env: QueryEnv, side: SideId) => statics(env).scenario.sides.find((s) => s.side !== side)?.name ?? 'enemy';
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
        label: `Refuse: No Quarter (A20.3)`,
        icon: '✖',
        danger: true,
        action: { type: 'surrender.refuse' },
        hint: `The stack is eliminated, and ${enemyName(env, owner)} units will never surrender to you again by the RtPh method, even if Disrupted (A20.3)`,
      });
      for (const u of v.units) out.push({ label: `Free as Unarmed: ${short(env, env.state.pieces[u])}`, icon: '⇢', action: { type: 'surrender.free', unit: u }, hint: 'No Guard has room for it: it is freed as an Unarmed unit in its Location (A20.21, A20.51)' });
    }
    return out;
  }
  // The captor's choice of Guard (A20.5) and the owner's choice of counter (A20.551), on the stack concerned.
  if (d.kind === GUARD_CHOICE_DECISION) {
    const g = d.data as unknown as GuardChoice;
    const cur = env.state.pieces[g.units[0]!]?.loc;
    for (const to of g.candidates) {
      const t = env.state.pieces[to];
      if (!t || t.loc.kind !== 'hex' || t.loc.hex !== hex) continue;
      const now = cur?.kind === 'guarded' && cur.by === to;
      out.push({ label: `Guard: ${short(env, t)}${now ? ' (as now)' : ''} · room ${Math.max(0, guardRoom(env, t))} US#`, icon: '⛓', action: { type: 'prisoners.chooseGuard', to }, hint: `${short(env, t)} guards ${g.units.map((u) => short(env, env.state.pieces[u])).join(', ')}: the captor's choice among the units able to (ASLRB A20.5)` });
    }
    return out;
  }
  if (d.kind === REARM_CHOICE_DECISION) {
    const r = d.data as unknown as RearmChoice;
    const p = env.state.pieces[r.unit];
    if (p?.loc.kind === 'hex' && p.loc.hex === hex)
      for (const def of r.options) {
        const c = statics(env).counters[def];
        out.push({ label: `Rearm as ${c ? pieceLabel(env, { ...p, defId: def }).replace(/^\S+ /, '') : def}${p.defId === def ? ' (as now)' : ''}`, icon: '⚒', action: { type: 'prisoners.rearmAs', unit: r.unit, def }, hint: 'A Green or Conscript squad/HS of its size and nationality, the owner\'s choice (ASLRB A20.551)' });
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
        out.push({ label: `Transfer ${names} to ${short(env, to)}`, icon: '⇄', action: { type: 'prisoners.transfer', units: ids, to: to.id }, hint: 'Above another unit in the Location, as a SW is (A20.5, A4.431); it costs neither unit its RPh/APh action' });
      }
      out.push({ label: `Abandon ${names}`, icon: '⇣', action: { type: 'prisoners.abandon', units: ids }, hint: 'Still a prisoner while an enemy unit is in its Location, still protected by No Quarter and Massacre (A20.5, A20.53)' });
      const hs = ps.filter((p) => p.defId === UNARMED_HS);
      if (hs.length >= 2) out.push({ label: 'Combine two prisoner HS into an Unarmed squad', icon: '⊕', action: { type: 'prisoners.exchange', units: [hs[0]!.id, hs[1]!.id] }, hint: 'Automatic (A20.51)' });
      for (const sq of ps.filter((p) => p.defId === UNARMED_SQUAD)) out.push({ label: `Split ${short(env, sq)} into two HS`, icon: '⊖', action: { type: 'prisoners.exchange', units: [sq.id] }, hint: 'Automatic (A20.51)' });
      out.push({ label: `Deploy ${short(env, g)} (Guard: automatic)`, icon: '⑂', action: { type: 'prisoners.guardDeploy', guard: g.id }, hint: 'An unbroken Guard squad Deploys into HS at any time, no NTC (A20.5); the prisoners stay above the first HS while it has room' });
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
      out.push({
        label: `Massacre prisoners (A20.4) by ${short(env, p)}: ${targets.map((t) => short(env, env.state.pieces[t])).join(', ')}`,
        icon: '☠',
        danger: true,
        action: { type: 'prisoners.massacre', unit: p.id, targets },
        hint: `${short(env, p)} eliminates them as its SW use; ${enemy} ELR +1, No Quarter against you (A20.4, A20.3)`,
        confirm: {
          title: 'Massacre prisoners?',
          lines: [
            `${short(env, p)} eliminates ${targets.map((t) => short(env, env.state.pieces[t])).join(', ')} (ASLRB A20.4), as its SW use this phase.`,
            `Every ${enemy} unit's ELR rises by one for the rest of the scenario (at most 6).`,
            `No Quarter: ${enemy} units will never surrender to you by the RtPh method, even if Disrupted (A20.3).`,
          ],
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
  if (g) out.push(`${owner} prisoner, guarded by ${pieceLabel(env, g)} (A20.5)`);
  else if (p.tags['prisoner'] === true) out.push(`${owner} prisoner, abandoned (A20.53)`);
  if ((statics(env).counters[p.defId] as { unarmed?: true } | undefined)?.unarmed) out.push('Unarmed: (1) in CC only; Inexperienced; never broken, a failed MC is Casualty Reduction (A20.5, A20.54, A19.3)');
  const was = p.tags['wasDef'] as string | undefined;
  const wd = was ? statics(env).counters[was] : undefined;
  if (wd && 'fp' in wd) out.push(`Was a ${pieceLabel(env, { ...p, defId: was!, loc: { kind: 'eliminated' } }).replace(/^\S+ /, '')}`);
  if (p.tags['escaping'] === true) out.push('Escaping this CCPh (A20.55)');
  return out;
}

/** The StackPeek line of a Guard. */
export function guardLine(env: QueryEnv, p: Piece): string | null {
  const ps = prisonersOf(env, p.id);
  if (!ps.length) return null;
  const us = ps.reduce((n, x) => n + usNumber(env, x), 0);
  return `Guard of ${ps.map((x) => short(env, x)).join(', ')}: ${us} of ${5 * usNumber(env, p)} US# (A20.51)${us > usNumber(env, p) ? '; over its own US#: CC only, no SW (A20.52)' : ''}`;
}

/** The No Quarter badges of the HUD: the VASL "No Quarter Declared" counter for each side that has invoked it (A20.3, A20.4). */
export function noQuarterBadges(env: QueryEnv): { side: SideId; marker: string; tip: string }[] {
  const st = prisonersState(env);
  return env.state.sides
    .filter((side) => noQuarterBy(env, side))
    .map((side) => ({
      side,
      marker: `NoQuarter-${statics(env).scenario.sides.find((s) => s.side === side)?.nationality ?? side}`,
      tip: `${sideName(env, side)}: No Quarter (ASLRB A20.3): ${enemyName(env, side)} units never surrender to them by the RtPh method${st.massacre?.includes(side) ? `; after a Massacre, ${enemyName(env, side)} ELR +1 (A20.4)` : ''}`,
    }));
}

export const PRISONER_DECISIONS = [SURRENDER_DECISION, CAPTURE_CHOICE_DECISION, ESCAPE_DECISION, GUARD_CHOICE_DECISION, REARM_CHOICE_DECISION];

/** The hexes a choice of Guard or counter is made on (lit on the map), with their badge. */
export function choiceMarks(env: QueryEnv, d: Decision | null | undefined, owner: SideId | null): { hex: HexId; text: string }[] {
  if (!d || !owner || d.owner !== owner) return [];
  if (d.kind === GUARD_CHOICE_DECISION) {
    const g = d.data as unknown as GuardChoice;
    return [...new Set(g.candidates.map((c) => env.state.pieces[c]).filter((p): p is Piece => !!p && p.loc.kind === 'hex').map((p) => (p.loc as { hex: HexId }).hex))].map((hex) => ({ hex, text: 'choose the Guard · wheel' }));
  }
  if (d.kind === REARM_CHOICE_DECISION) {
    const p = env.state.pieces[(d.data as unknown as RearmChoice).unit];
    return p?.loc.kind === 'hex' ? [{ hex: p.loc.hex as HexId, text: 'rearm as · wheel' }] : [];
  }
  return [];
}
