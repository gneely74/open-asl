import type { Piece, QueryEnv, SideId } from '@asl/engine';
import { afvLeadTally, areaVp, hexName, mmcLost, victoryLeaves, vpTally, type VpTallyItem, type AreaVpUnit, casualties, losFirepower, type LosFirepowerUnit, cvpThresholds, exitVp, vehicleExitVp, exitVpCondition, exitedPieces, exitRows, type ExitRow, type Casualty, type ScenarioDef, type Statics, type VictoryCondition, clearAreasTally, squadEquivalentsLost, type ClearAreaState, integrityOf, tallyRows, cvpLedger, exitVpAtEnd, type CvpLedger, UNKNOWN_DEF_ID } from '@asl/rules';
import { counterImage } from '../game/assets';
import { defLabel, NATION } from '../game/describe';
import { Modal } from '../ui/Modal';
import type { ReactNode } from 'react';

interface Props {
  env: QueryEnv;
  scenario: ScenarioDef;
  /** The side whose tally was clicked: shown first. */
  first: SideId;
  sideName(s: SideId): string;
  onClose(): void;
}

/** A side's victory point tally: exited VP, or casualty VP, with the goal its conditions set. */
export type SideTally =
  /** `armor`: the part of the exit VP the card wants from AFV (S30), scored and required. */
  /** `atEnd`: what the end of the scenario would add now (full ASL: prisoners' exit rows double, ASLRB A26.23). */
  | { kind: 'vp'; points: number; goal?: number; effect?: 'wins' | 'denies'; armor?: { points: number; goal: number }; atEnd?: number }
  /**
   * `atEnd`: what the end of the scenario would add now (full ASL: prisoners still under guard and Guns still captured
   * double, ASLRB A20.1, A26.222); `abandoned`: abandoned prisoners whose CVP count but do not double (A20.1, A20.53).
   */
  | { kind: 'cvp'; points: number; goal?: number; effect?: 'wins' | 'denies'; atEnd?: number; abandoned?: number }
  /** The AFV race of an `afvLead` condition (S21): enemy AFV eliminated plus own AFV exited, against own AFV lost. */
  | { kind: 'afv'; points: number; eliminated: number; exited: number; lost: number; countsExits: boolean }
  /**
   * The FP a `losFirepower` condition counts: Good Order units seeing the hexes, against its goal. It is a LOS check, so
   * while the game is on it is `pending` (no points, no units): no LOS may be checked outside an attack (ASLRB A6.11)
   * and the condition is judged at game end.
   */
  | { kind: 'fp'; points: number; goal: number; units: LosFirepowerUnit[]; label: string; pending?: boolean }
  /** The VP of a `goodOrderVp` condition (S17): Good Order Infantry in the area now, against its goal. */
  | { kind: 'area'; points: number; goal: number; units: AreaVpUnit[]; label: string }
  /**
   * MMC a side has lost, where a condition compares them (LMA5: "having lost fewer MMC than the German player"):
   * `other` is the other side's count; `wins` marks the side that needs fewer.
   */
  | { kind: 'mmc'; points: number; other: number; wins: boolean }
  /** VP summed from the card's sources (S32: Controlled building hexes, eliminated ART Guns), against its game-end goal. */
  | { kind: 'points'; points: number; goal: number; items: VpTallyItem[] }
  /**
   * Areas to clear of Good Order enemy units, condition by condition (LMA7: 3 of the 4 hills of each board), and the
   * squad equivalents each side has lost when the side must also lose fewer.
   */
  | { kind: 'areas'; groups: { label: string; clear: number; need: number; areas: ClearAreaState[] }[]; lost?: { mine: number; theirs: number } };

/** A goal as shown: '?' while a roll still has to set it (S20's Chart 1). */
export const goalText = (goal: number): string => (Number.isFinite(goal) ? String(goal) : '?');

/** A side's casualty victory points: the enemy losses it has amassed, as a total and goal. */
export function cvpTally(env: QueryEnv, scenario: ScenarioDef, side: SideId): { points: number; goal?: number; effect?: 'wins' | 'denies'; atEnd?: number; abandoned?: number } {
  const enemy = scenario.sides.find((s) => s.side !== side)?.side ?? side;
  const points = casualties(env, enemy).reduce((a, c) => a + c.vp, 0);
  // The lowest threshold is the one that matters first.
  const goal = cvpThresholds(scenario, env)
    .filter((t) => t.side === side)
    .sort((a, b) => a.cvp - b.cvp)[0];
  const l = cvpLedger(env, enemy);
  const abandoned = l.captured.filter((c) => c.abandoned).length;
  const extra = { ...(l.atEnd ? { atEnd: l.atEnd } : {}), ...(abandoned ? { abandoned } : {}) };
  return goal ? { points, goal: goal.cvp, effect: goal.effect, ...extra } : { points, ...extra };
}

/** A ledger value with its sign: "+2", "−2", "0". */
export const signedVp = (vp: number): string => (vp > 0 ? `+${vp}` : vp < 0 ? `−${-vp}` : '0');

/** The chip's muted suffix: what the end of the scenario would add now (ASLRB A26.222, A20.1, A26.23). */
export const atEndText = (n: number | undefined): string => (n ? `(+${n} at end)` : '');

/** Why the chip has the suffix, for its tooltip. */
export function atEndTip(t: { kind: 'cvp' | 'vp'; atEnd?: number; abandoned?: number }): string {
  const parts: string[] = [];
  if (t.atEnd)
    parts.push(
      t.kind === 'vp'
        ? `${t.atEnd} Exit VP of prisoners who left the map with their Guard count again at the end of the scenario (ASLRB A26.23)`
        : `${t.atEnd} CVP of prisoners and captured Guns double at the end of the scenario (ASLRB A26.222, A20.1)`,
    );
  if (t.kind === 'cvp' && t.abandoned) parts.push(`${t.abandoned === 1 ? 'an abandoned prisoner keeps its' : `${t.abandoned} abandoned prisoners keep their`} CVP but ${t.abandoned === 1 ? 'is' : 'are'} not doubled: no longer under guard (ASLRB A20.1, A20.53)`);
  return parts.join('; ');
}

/**
 * The tally a side's victory conditions turn on, or null when they turn on neither: exit VP for
 * a side that wins by exiting victory points, casualty VP where a CVP condition names the side.
 */
export function sideTally(env: QueryEnv, scenario: ScenarioDef, side: SideId): SideTally | null {
  const exit = exitVpCondition(scenario, side);
  if (exit)
    return { kind: 'vp', points: exitVp(env, side), goal: exit.vp, effect: 'wins', ...(exit.afvVpAtLeast !== undefined ? { armor: { points: vehicleExitVp(env, side), goal: exit.afvVpAtLeast } } : {}), ...(exitVpAtEnd(env, side) ? { atEnd: exitVpAtEnd(env, side) } : {}) };
  const afv = scenario.victory.find((v): v is Extract<VictoryCondition, { kind: 'afvLead' }> => v.kind === 'afvLead' && v.side === side);
  if (afv) {
    const t = afvLeadTally(env, afv);
    return { kind: 'afv', points: t.eliminated + t.exited, ...t, countsExits: !!afv.exitedCountAsEliminated };
  }
  const fp = scenario.victory.find((v): v is Extract<VictoryCondition, { kind: 'losFirepower' }> => v.kind === 'losFirepower' && v.side === side);
  if (fp) {
    if (!env.state.result) return { kind: 'fp', points: 0, goal: fp.fp, units: [], label: fp.hexesLabel ?? 'hexes', pending: true };
    const t = losFirepower(env, fp);
    return { kind: 'fp', points: t.total, goal: fp.fp, units: t.units, label: fp.hexesLabel ?? 'hexes' };
  }
  const area = scenario.victory.find((v): v is Extract<VictoryCondition, { kind: 'goodOrderVp' }> => v.kind === 'goodOrderVp' && v.side === side);
  if (area) {
    const t = areaVp(env, area);
    return { kind: 'area', points: t.total, goal: area.vp, units: t.units, label: area.hexesLabel ?? 'area' };
  }
  const sum = scenario.victory.find((v): v is Extract<VictoryCondition, { kind: 'vpTally' }> => v.kind === 'vpTally' && v.side === side);
  if (sum) {
    const t = vpTally(env, sum);
    return { kind: 'points', points: t.total, goal: sum.vp, items: t.items };
  }
  const fewer = victoryLeaves(scenario).find((v): v is Extract<VictoryCondition, { kind: 'fewerMmcLost' }> => v.kind === 'fewerMmcLost');
  if (fewer) {
    const other = scenario.sides.find((s) => s.side !== side)?.side ?? side;
    return { kind: 'mmc', points: mmcLost(env, side).length, other: mmcLost(env, other).length, wins: fewer.side === side };
  }
  const clear = victoryLeaves(scenario).filter((v): v is Extract<VictoryCondition, { kind: 'clearAreas' }> => v.kind === 'clearAreas' && v.side === side);
  if (clear.length) {
    const enemy = scenario.sides.find((s) => s.side !== side)?.side ?? side;
    const losses = victoryLeaves(scenario).some((v) => v.kind === 'fewerLosses' && v.side === side);
    return {
      kind: 'areas',
      groups: clear.map((vc) => {
        const t = clearAreasTally(env, vc);
        return { label: vc.areasLabel ?? 'areas', clear: t.clear, need: vc.atLeast, areas: t.areas };
      }),
      ...(losses ? { lost: { mine: squadEquivalentsLost(env, side), theirs: squadEquivalentsLost(env, enemy) } } : {}),
    };
  }
  const cvp = cvpTally(env, scenario, side);
  return cvp.goal !== undefined ? { kind: 'cvp', ...cvp } : null;
}

const pieceName = (p: Piece) => p.defId.replace(/^[a-z]+\./, '');

/** Squad equivalents as a mixed number: 1½, ½, 2. */
export const fmtSe = (n: number): string => (n % 1 ? `${Math.floor(n) || ''}½` : String(n));

/**
 * The ledger's title: what its sections show. A card whose Victory Conditions keep no tally but that plays Battlefield
 * Integrity (ASLRB A16) shows only the BPV sections, so it is titled after them.
 */
export function ledgerTitle(f: { anyClear: boolean; anyMmc: boolean; anyAfv: boolean; anyFp: boolean; anyVp: boolean; tallies: number; integrity: boolean }): string {
  if (f.tallies === 0 && f.integrity) return 'Battlefield Integrity';
  return f.anyClear ? 'Objectives and losses' : f.anyMmc ? 'MMC lost' : f.anyAfv ? 'AFV losses' : f.anyFp ? 'Firepower on the objective' : f.anyVp ? 'Victory points' : 'Casualty victory points';
}

/** A side's Integrity Base Losses as the ledger says them, with the Case A DRM the next check takes (A16.2: one more). */
export const integrityLossesText = (losses: number): string =>
  `${losses ? `${losses} Integrity Base Loss${losses === 1 ? '' : 'es'}` : 'no Integrity Base Loss yet'}: the next check +${losses + 1} (A16.2 Case A)`;

/** The chits behind each side's CVP total: every enemy unit eliminated or Casualty Reduced, with when and how. */
export function CasualtyLedger({ env, scenario, first, sideName, onClose }: Props) {
  const counters = (env.statics as Statics).counters;
  const sides = [...scenario.sides].sort((a, b) => Number(b.side === first) - Number(a.side === first));
  /** A ledger row; `struck`: a capture taken back, crossed out with the release's turn and reason. */
  const row = (c: Casualty, i: number, opt: { struck?: Casualty; note?: string; key?: string } = {}) => {
    // A unit the viewer may not see, or beneath a stack he may not inspect: its CVP, not its counter (ASLRB A12.16).
    const unseen = c.defId === UNKNOWN_DEF_ID;
    const d = unseen ? undefined : counters[c.defId];
    const img = unseen ? null : counterImage(c.defId, false);
    const base = unseen ? 'a unit not shown to you' : d ? defLabel(d) : c.defId;
    const what = c.kind === 'reduced' ? `${base} Casualty Reduced to a half-squad` : c.kind === 'captured' && !c.double && d?.kind !== 'gun' ? `${base} (prisoner)` : base;
    const by = opt.struck ?? c;
    return (
      <li key={opt.key ?? `${c.unit}-${i}`} className={`ledger-row side-${c.side}${opt.struck ? ' struck' : ''}`}>
        {img ? <img src={img} alt="" width={36} height={36} draggable={false} /> : <span className="noimg" />}
        <span className="what">
          <span className={`nat nat-${d?.nationality ?? c.side}`}>{NATION[d?.nationality ?? c.side] ?? c.side}</span> <span className="name">{what}</span>
          <span className="meta">
            Turn {by.turn} {by.phase} · {by.reason}
            {opt.note ? ` · ${opt.note}` : ''}
          </span>
        </span>
        <span className="vp">{signedVp(c.vp)}</span>
      </li>
    );
  };
  /** A side's losses in the ledger's groups (ASLRB A26.22, A26.222, A20.1); one list when nothing was ever captured. */
  const cvpGroups = (l: CvpLedger, all: Casualty[]) => {
    if (!l.captured.length && !l.released.length && !l.doubled.length) return all.length === 0 ? <p className="ledger-empty">No casualties yet.</p> : <ul className="ledger-rows">{all.map((c, i) => row(c, i))}</ul>;
    const group = (title: string, items: ReactNode[]) =>
      items.length ? (
        <>
          <h4 className="ledger-group">{title}</h4>
          <ul className="ledger-rows">{items}</ul>
        </>
      ) : null;
    return (
      <>
        {group('Eliminated', l.eliminated.map((c, i) => row(c, i, { key: `el-${i}` })))}
        {group(
          'Captured (doubled at game end)',
          l.captured.map((c, i) => row(c.row, i, { key: `cap-${i}`, ...(c.abandoned ? { note: 'abandoned: keeps its CVP, not doubled at the end (ASLRB A20.1, A20.53)' } : {}) })),
        )}
        {group('Released', l.released.map((r, i) => (r.of ? row(r.of, i, { key: `rel-${i}`, struck: r.row }) : row(r.row, i, { key: `rel-${i}` }))))}
        {group('Doubled at game end', l.doubled.map((c, i) => row(c, i, { key: `dbl-${i}` })))}
      </>
    );
  };
  /** An exited unit and the victory points it took off the map. */
  const exitRow = (p: Piece) => {
    const d = counters[p.defId];
    const img = counterImage(p.defId, false);
    const vp = env.query('vp.exit', { unit: p.id }, 0);
    return (
      <li key={p.id} className={`ledger-row side-${p.side}`}>
        {img ? <img src={img} alt="" width={36} height={36} draggable={false} /> : <span className="noimg" />}
        <span className="what">
          <span className={`nat nat-${d?.nationality ?? p.side}`}>{NATION[d?.nationality ?? p.side] ?? p.side}</span> {d ? defLabel(d) : p.defId}
          <span className="meta">exited</span>
        </span>
        <span className="vp">+{vp}</span>
      </li>
    );
  };
  /** A prisoner taken off the map by its Guard (A26.23): the captor's Exit VP, indented under its Guard's row; again at the end. */
  const prisonerExitRow = (r: ExitRow, i: number) => {
    const p = env.state.pieces[r.unit];
    const def = p ? counters[(p.tags['wasDef'] as string | undefined) ?? p.defId] : undefined;
    const img = p ? counterImage(p.defId, false) : null;
    const g = r.guard ? env.state.pieces[r.guard] : undefined;
    const gd = g ? counters[g.defId] : undefined;
    // Named as the log names it: its side's nationality and its Unarmed counter, then the unit it was (ASLRB A20.5).
    const now = p ? counters[p.defId] : undefined;
    const nat = p ? (scenario.sides.find((x) => x.side === p.side)?.nationality ?? p.side) : '';
    return (
      <li key={`pw-${r.unit}-${r.double ? 'end' : 'now'}-${i}`} className="ledger-row" style={r.double ? undefined : { paddingLeft: '1.5em' }}>
        {img ? <img src={img} alt="" width={36} height={36} draggable={false} /> : <span className="noimg" />}
        <span className="what">
          {p && <span className={`nat nat-${nat}`}>{NATION[nat] ?? nat}</span>} {now ? defLabel(now) : r.unit}
          {def && def !== now ? ` (was ${defLabel(def)})` : ''} <span className="meta">{r.double ? 'prisoner exited: counts again at the end (A26.23)' : `prisoner, exited with ${gd ? defLabel(gd) : 'its Guard'}${env.state.result ? '' : ': double at game end'} (A26.23)`}</span>
        </span>
        <span className="vp">+{r.vp}</span>
      </li>
    );
  };
  const shown = sides.map((s) => ({ side: s.side, tally: sideTally(env, scenario, s.side) })).filter((x): x is { side: SideId; tally: SideTally } => !!x.tally);
  const anyVp = shown.some((x) => x.tally.kind === 'vp');
  const anyAfv = shown.some((x) => x.tally.kind === 'afv');
  const anyFp = shown.some((x) => x.tally.kind === 'fp');
  const anyArea = shown.some((x) => x.tally.kind === 'area' || x.tally.kind === 'points');
  const anyMmc = shown.some((x) => x.tally.kind === 'mmc');
  const anyClear = shown.some((x) => x.tally.kind === 'areas');
  return (
    <Modal title={ledgerTitle({ anyClear, anyMmc, anyAfv, anyFp, anyVp: anyVp || anyArea, tallies: shown.length, integrity: sides.some((x) => !!integrityOf(env, x.side)) })} kicker="Ledger" onClose={onClose} wide>
      <div className="ledger">
        {shown.map(({ side, tally }) => {
          if (tally.kind === 'vp') {
            const out = exitedPieces(env, side);
            const pw = exitRows(env, side).filter((r) => r.prisoner || r.double);
            return (
              <section key={side} className={`ledger-side side-${side}`}>
                <h3>
                  <span className="sw" /> {sideName(side)}
                </h3>
                <div className="total">
                  <b>{tally.points}</b> VP
                  {tally.atEnd ? <span className="at-end">{atEndText(tally.atEnd)}</span> : null}
                  {tally.goal !== undefined && <span className={`goal ${tally.points >= tally.goal ? 'reached' : ''}`}>wins at {tally.goal}</span>}
                </div>
                <p className="muted small">Victory points exited off the map by the {sideName(side)} side.</p>
                {tally.atEnd ? <p className="muted small ledger-at-end">{atEndTip(tally)}.</p> : null}
                {out.length === 0 && pw.length === 0 ? <p className="ledger-empty">Nothing has exited yet.</p> : <ul className="ledger-rows">{out.flatMap((p) => [exitRow(p), ...pw.filter((r) => !r.double && r.guard === p.id).map(prisonerExitRow)])}{pw.filter((r) => r.double || !out.some((p) => p.id === r.guard)).map(prisonerExitRow)}</ul>}
              </section>
            );
          }
          if (tally.kind === 'mmc') {
            const lost = mmcLost(env, side);
            return (
              <section key={side} className={`ledger-side side-${side}`}>
                <h3>
                  <span className="sw" /> {sideName(side)}
                </h3>
                <div className="total">
                  <b>{tally.points}</b> MMC lost
                  {tally.wins && <span className={`goal ${tally.points < tally.other ? 'reached' : ''}`}>must stay under the other side's {tally.other}</span>}
                </div>
                <p className="muted small">{sideName(side)} squads, half-squads and crews eliminated (a Casualty Reduction to a half-squad is not an MMC lost).</p>
                {lost.length === 0 ? <p className="ledger-empty">No MMC lost yet.</p> : <ul className="ledger-rows">{lost.map((c, i) => row(c, i))}</ul>}
              </section>
            );
          }
          if (tally.kind === 'points') {
            return (
              <section key={side} className={`ledger-side side-${side}`}>
                <h3>
                  <span className="sw" /> {sideName(side)}
                </h3>
                <div className="total">
                  <b>{tally.points}</b> VP
                  <span className={`goal ${tally.points >= tally.goal ? 'reached' : ''}`}>wins at game end with {tally.goal}</span>
                </div>
                <ul className="ledger-rows">
                  {tally.items.map((i) => (
                    <li key={i.label} className={`ledger-row side-${side}`}>
                      <span className="noimg" />
                      <span className="what">
                        {i.ids.length} × {i.label}
                        <span className="meta">{i.each} VP each{i.ids.length ? ` · ${i.ids.map((h) => (env.state.pieces[h] ? pieceName(env.state.pieces[h]!) : hexName(env, h))).join(', ')}` : ''}</span>
                      </span>
                      <span className="vp">{i.vp}</span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          }
          if (tally.kind === 'area') {
            return (
              <section key={side} className={`ledger-side side-${side}`}>
                <h3>
                  <span className="sw" /> {sideName(side)}
                </h3>
                <div className="total">
                  <b>{tally.points}</b> VP
                  <span className={`goal ${tally.points >= tally.goal ? 'reached' : ''}`}>wins at game end with {tally.goal}</span>
                </div>
                <p className="muted small">Good Order infantry {tally.label}: a squad or crew 2 VP, a half-squad 1, a leader 1 plus 1 for each minus modifier.</p>
                {tally.units.length === 0 ? (
                  <p className="ledger-empty">No Good Order unit is there.</p>
                ) : (
                  <ul className="ledger-rows">
                    {tally.units.map((u) => {
                      const p = env.state.pieces[u.unit]!;
                      const d = counters[p.defId];
                      const img = counterImage(p.defId, false);
                      return (
                        <li key={u.unit} className={`ledger-row side-${side}`}>
                          {img ? <img src={img} alt="" width={36} height={36} draggable={false} /> : <span className="noimg" />}
                          <span className="what">
                            {d ? defLabel(d) : p.defId}
                            <span className="meta">in {hexName(env, u.hex)}</span>
                          </span>
                          <span className="vp">{u.vp}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          }
          if (tally.kind === 'fp') {
            return (
              <section key={side} className={`ledger-side side-${side}`}>
                <h3>
                  <span className="sw" /> {sideName(side)}
                </h3>
                {tally.pending ? (
                  <p className="muted small">
                    Judged at game end: the FP of the Good Order units with a LOS to the {tally.label}, each with the best attack it could make on one of them, against {tally.goal}. No LOS is checked before then (ASLRB A6.11).
                  </p>
                ) : (
                  <>
                    <div className="total">
                      <b>{tally.points}</b> FP
                      <span className={`goal ${tally.points >= tally.goal ? 'reached' : ''}`}>wins at game end with {tally.goal}</span>
                    </div>
                    <p className="muted small">Good Order units with a LOS to the {tally.label}, each with the best attack it could make on one of them.</p>
                  </>
                )}
                {tally.pending ? null : tally.units.length === 0 ? (
                  <p className="ledger-empty">No unit sees the {tally.label}.</p>
                ) : (
                  <ul className="ledger-rows">
                    {tally.units.map((u) => {
                      const p = env.state.pieces[u.unit]!;
                      const d = counters[p.defId];
                      const img = counterImage(p.defId, false);
                      return (
                        <li key={u.unit} className={`ledger-row side-${side}`}>
                          {img ? <img src={img} alt="" width={36} height={36} draggable={false} /> : <span className="noimg" />}
                          <span className="what">
                            {d ? defLabel(d) : p.defId}
                            <span className="meta">vs {hexName(env, u.target)}</span>
                          </span>
                          <span className="vp">{u.fp}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          }
          if (tally.kind === 'areas') {
            const enemy = scenario.sides.find((x) => x.side !== side)?.side ?? side;
            return (
              <section key={side} className={`ledger-side side-${side}`}>
                <h3>
                  <span className="sw" /> {sideName(side)}
                </h3>
                {tally.groups.map((g) => (
                  <div key={g.label}>
                    <div className="total">
                      <b>{g.clear}</b> of {g.areas.length} {g.label} clear
                      <span className={`goal ${g.clear >= g.need ? 'reached' : ''}`}>needs {g.need} at game end</span>
                    </div>
                    <ul className="ledger-rows">
                      {g.areas.map((a) => (
                        <li key={a.label} className={`ledger-row side-${a.clear ? side : enemy}`}>
                          <span className="noimg" />
                          <span className="what">
                            {a.label}
                            <span className="meta">
                              {a.clear
                                ? `no Good Order ${sideName(enemy)} unit`
                                : `held by ${a.holders.map((id) => (env.state.pieces[id] ? `${pieceName(env.state.pieces[id]!)} in ${hexName(env, String((env.state.pieces[id]!.loc as { hex?: string }).hex ?? ''))}` : id)).join(', ')}`}
                            </span>
                          </span>
                          <span className="vp">{a.clear ? '✔' : '✖'}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                {tally.lost && (
                  <>
                    <div className="total">
                      <b>{fmtSe(tally.lost.mine)}</b> squad equivalents lost
                      <span className={`goal ${tally.lost.mine < tally.lost.theirs ? 'reached' : ''}`}>must be fewer than the {sideName(enemy)}’s {fmtSe(tally.lost.theirs)}</span>
                    </div>
                    <p className="muted small">A squad counts 1, a half-squad or crew ½; a squad Casualty Reduced has lost ½. Leaders and weapons do not count.</p>
                    {(() => {
                      const lostRows = [...casualties(env, side), ...casualties(env, enemy)].filter((c) => ['squad', 'hs', 'crew'].includes(counters[c.defId]?.kind ?? ''));
                      return lostRows.length === 0 ? <p className="ledger-empty">No squad lost yet.</p> : <ul className="ledger-rows">{lostRows.map((c, i) => row({ ...c, vp: c.kind === 'reduced' || counters[c.defId]?.kind !== 'squad' ? 0.5 : 1 }, i))}</ul>;
                    })()}
                  </>
                )}
              </section>
            );
          }
          const s = { side };
          const enemy = scenario.sides.find((x) => x.side !== s.side)?.side ?? s.side;
          const lost = casualties(env, enemy);
          if (tally.kind === 'afv') {
            const out = tally.countsExits ? exitedPieces(env, side) : [];
            return (
              <section key={s.side} className={`ledger-side side-${s.side}`}>
                <h3>
                  <span className="sw" /> {sideName(s.side)}
                </h3>
                <div className="total">
                  <b>{tally.points}</b> AFV
                  <span className={`goal ${tally.points > tally.lost ? 'reached' : ''}`}>against {tally.lost} lost · wins with more</span>
                </div>
                <p className="muted small">
                  {sideName(enemy)} AFV eliminated by the {sideName(s.side)} side{tally.countsExits ? `, and ${sideName(s.side)} AFV exited (each counts as an eliminated enemy AFV)` : ''}.
                </p>
                {lost.length === 0 && out.length === 0 ? <p className="ledger-empty">No losses yet.</p> : <ul className="ledger-rows">{[...lost.map((c, i) => row(c, i)), ...out.map(exitRow)]}</ul>}
              </section>
            );
          }
          return (
            <section key={s.side} className={`ledger-side side-${s.side}`}>
              <h3>
                <span className="sw" /> {sideName(s.side)}
              </h3>
              <div className="total">
                <b>{tally.points}</b> CVP
                {tally.goal !== undefined && (
                  <span className={`goal ${tally.points >= tally.goal ? 'reached' : ''}`}>
                    {tally.effect === 'wins' ? `wins at ${goalText(tally.goal)}` : `denies the ${sideName(enemy)} win at ${goalText(tally.goal)}`}
                  </span>
                )}
              </div>
              <p className="muted small">{sideName(enemy)} losses, scored by the {sideName(s.side)} side.</p>
              {tally.atEnd || tally.abandoned ? <p className="muted small ledger-at-end">{atEndTip(tally)}.</p> : null}
              {cvpGroups(cvpLedger(env, enemy), lost)}
            </section>
          );
        })}
        {sides.filter((x) => integrityOf(env, x.side)).map((x) => {
          // Full ASL Battlefield Integrity (ASLRB A16.1, A16.11): the BPV each loss added to the side's Casualty Tally.
          const rec = integrityOf(env, x.side)!;
          const rows = tallyRows(env, x.side);
          return (
            <section key={`bi-${x.side}`} className={`ledger-side ledger-bi side-${x.side}`}>
              <h3>
                <span className="sw" /> {sideName(x.side)} Battlefield Integrity
              </h3>
              <div className="total">
                <b>{rec.tally}</b> of {rec.base} BPV
                <span className="goal">{integrityLossesText(rec.losses)}</span>
              </div>
              <p className="muted small">
                The BPV of the {sideName(x.side)} MMC lost (A16.11: a Reduction the squad less its HS, a prisoner once; Deployment, Unit Substitution and rejected or massacred prisoners never). When the tally reaches the Integrity Base it is subtracted and the side checks (A16.1, A16.2); reinforcements raise the base by 10% of their BPV (A16.12).
              </p>
              {rows.length === 0 ? (
                <p className="ledger-empty">No MMC lost yet.</p>
              ) : (
                <ul className="ledger-rows">
                  {rows.map((r, i) => {
                    const c = r.casualty;
                    const d = counters[c.defId];
                    const img = counterImage(c.defId, false);
                    const what = c.kind === 'reduced' ? `${d ? defLabel(d) : c.defId} Reduced to a HS` : c.kind === 'captured' ? `${d ? defLabel(d) : c.defId} captured${r.pending ? ' (until its CC ends, A20.221)' : ''}` : d ? defLabel(d) : c.defId;
                    return (
                      <li key={`bi-${c.unit}-${i}`} className={`ledger-row side-${c.side}`}>
                        {img ? <img src={img} alt="" width={36} height={36} draggable={false} /> : <span className="noimg" />}
                        <span className="what">
                          {what}
                          <span className="meta">
                            Turn {c.turn} {c.phase}
                          </span>
                        </span>
                        <span className="vp">{r.pending ? `(${r.bpv})` : `+${r.bpv}`} BPV</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </Modal>
  );
}
