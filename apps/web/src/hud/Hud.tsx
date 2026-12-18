import { useEffect, useRef, type ReactNode } from 'react';
import type { SideId } from '@asl/engine';
import type { ScenarioDef, Weather } from '@asl/rules';
import { NATION } from '../game/describe';
import { sanTitle } from '../game/sniper';
import type { FxLevel } from '../fx/settings';
import { DiceIcon } from '../ui/DiceIcon';
import { MapDisplayMenu } from './MapDisplayMenu';
import { GearIcon } from '../ui/GearIcon';
import { atEndText, atEndTip, fmtSe, goalText, type SideTally } from '../panels/CasualtyLedger';
import { WeatherChip, type AslWindView } from './WeatherChip';
import { Emblem, chitStock } from '../fx/TurnChit';
import { t, tx, type MessageKey } from '../i18n';

interface Props {
  /** The game's length in force (a rule may change it in play: S36's secret length, once revealed). */
  length?: { turns: number; halfFinalTurn: boolean };
  scenario: ScenarioDef;
  phases: readonly string[];
  phase: string;
  turn: number;
  attacker: SideId;
  /** Side that owns the pending decision. */
  acting?: SideId;
  sideName(s: SideId): string;
  /** Who plays each side (the computer's seat by its name), shown under the side's name; a side missing here shows none. */
  players?: Record<SideId, string>;
  /**
   * Each side's victory point tally, when its conditions turn on one: exit VP for a side that
   * wins by exiting, else casualty VP where a CVP condition exists; null shows nothing.
   */
  tally: Record<SideId, SideTally | null>;
  /** Open the ledger behind a side's tally. */
  onTally(side: SideId): void;
  /** Panzerfaust shots each side has left of its scenario total (SK4 4.4.2), public to both players; null where it has none. */
  pf?: Record<SideId, { left: number; cap: number } | null>;
  /** Off-board artillery fire missions a side has left (SSR), and whether one is on its way; public to both players. */
  oba?: Record<SideId, { left: number; total: number; label: string; pending: unknown } | null>;
  /** The weather in play and where the wind blows to on screen (degrees clockwise from up). */
  weather: Weather;
  windAngle: number;
  /** Full ASL (ASLRB B25.5, B25.63–B25.651): the wind force and direction, Gusts this Player Turn, and the EC; null under the Starter Kit. */
  aslWind?: AslWindView | null;
  fx: FxLevel;
  onFx(l: FxLevel): void;
  /** Turn the map a quarter turn: +1 clockwise, -1 counterclockwise. */
  onRotate(dir: 1 | -1): void;
  onSettings(): void;
  /** Open the keyboard and mouse controls card. */
  onShortcuts(): void;
  /** Open the quick-reference charts. */
  onCharts(): void;
  /** Open the mission briefing. */
  onBriefing(): void;
  /** The dice log (the last rolls) is open; the button toggles it. */
  diceLog: boolean;
  onToggleDiceLog(): void;
  /** Counters are hidden so the terrain can be seen. */
  unitsHidden: boolean;
  onToggleUnits(): void;
  /** Markers are left off the counters so the counters can be read. */
  markersHidden: boolean;
  onToggleMarkers(): void;
  objectivesHidden: boolean;
  onToggleObjectives(): void;
  controlMarkersHidden: boolean;
  onToggleControlMarkers(): void;
  /** Full ASL: the sides under an Ammunition Shortage (ASLRB A19.131), shown as a badge on their side chip. */
  ammoShort?: Record<string, boolean>;
  /** Full ASL: the sides that have invoked No Quarter (ASLRB A20.3), shown as VASL's "No Quarter Declared" counter. */
  noQuarter?: Record<string, { image: string | null; tip: string }>;
  /** Full ASL: each side's current ELR where it differs from the card's (ASLRB A16.2, A20.4), by nationality. */
  elrNow?: Record<string, Record<string, number>>;
  /** Full ASL: each side's SAN now (ASLRB A14.1, A14.4), when it differs from the card's. */
  sanNow?: Record<string, number | undefined>;
  /** Full ASL: each side's Sniper pinned this Player Turn (ASLRB A14.31), or its counter removed (A14.1). */
  sniperMarks?: Record<string, { pinned: boolean; removed: boolean }>;
  /** Full ASL: each side's Battlefield Integrity cell (ASLRB A16): tally / base and losses, with its tooltip. */
  integrity?: Record<string, { text: string; tip: string } | null>;
  /** The step can be finished by the acting player (end the phase, confirm the setup): a button, besides the wheel. */
  endPhase?: { label: string; icon?: string; blocked: string | null; hint?: string; onClick(): void; attention?: boolean } | null;
  /** Buttons a deployment adds to the tool row, before Settings. */
  tools?: ReactNode;
}

const PHASE_SHORT = { RPh: 'hud.hud.phaseRPh', PFPh: 'hud.hud.phasePFPh', MPh: 'hud.hud.phaseMPh', DFPh: 'hud.hud.phaseDFPh', AFPh: 'hud.hud.phaseAFPh', RtPh: 'hud.hud.phaseRtPh', APh: 'hud.hud.phaseAPh', CCPh: 'hud.hud.phaseCCPh' } as const satisfies Record<string, MessageKey>;
/** A phase's abbreviation on the phase strip, or the phase itself. */
const phaseShort = (p: string): string => {
  const key = (PHASE_SHORT as Partial<Record<string, (typeof PHASE_SHORT)[keyof typeof PHASE_SHORT]>>)[p];
  return key ? t(key) : p;
};

const FX_LABEL = { full: 'hud.hud.fxFull', fast: 'hud.hud.fxFast', off: 'hud.hud.fxOff' } as const satisfies Record<FxLevel, MessageKey>;

/** Top bar over the board: scenario, turn track, who is attacking, and the phase strip. */
/** The tally chip is lit when the side has what its condition asks for (a goal met, or the AFV lead). */
function tallyReached(t: SideTally): boolean {
  if (t.kind === 'mmc') return t.wins && t.points < t.other;
  if (t.kind === 'afv') return t.points > t.lost;
  if (t.kind === 'areas') return t.groups.every((g) => g.clear >= g.need) && (!t.lost || t.lost.mine < t.lost.theirs);
  if (t.kind === 'fp' && t.pending) return false;
  if (t.kind === 'fp' || t.kind === 'area' || t.kind === 'points') return t.points >= t.goal;
  return t.goal !== undefined && t.points >= t.goal && (t.kind !== 'vp' || !t.armor || t.armor.points >= t.armor.goal);
}

export function tallyTitle(tl: SideTally, side: string): string {
  const base = tallyBaseTitle(tl, side);
  if ((tl.kind !== 'cvp' && tl.kind !== 'vp') || (!tl.atEnd && !(tl.kind === 'cvp' && tl.abandoned))) return base;
  return `${base}\n${atEndTip(tl)}`;
}

function tallyBaseTitle(tl: SideTally, side: string): string {
  if (tl.kind === 'areas') {
    const groups = tl.groups.map((g) => t('hud.hud.areasGroup', { clear: g.clear, total: g.areas.length, label: g.label, need: g.need })).join('; ');
    return tl.lost ? t('hud.hud.areasTitleLost', { groups, side, mine: fmtSe(tl.lost.mine), theirs: fmtSe(tl.lost.theirs) }) : t('hud.hud.areasTitle', { groups });
  }
  if (tl.kind === 'vp') return tl.armor ? t('hud.hud.vpTitleArmor', { side, afv: tl.armor.points, goal: tl.armor.goal }) : t('hud.hud.vpTitle', { side });
  if (tl.kind === 'mmc') return tl.wins ? t('hud.hud.mmcTitleWins', { side, other: tl.other }) : t('hud.hud.mmcTitle', { side });
  if (tl.kind === 'cvp') return t('hud.hud.cvpTitle', { side });
  if (tl.kind === 'points') return t('hud.hud.pointsTitle', { side, goal: tl.goal });
  if (tl.kind === 'area') return t('hud.hud.areaTitle', { side, label: tl.label, goal: tl.goal });
  if (tl.kind === 'fp' && tl.pending) return t('hud.hud.fpPendingTitle', { side, label: tl.label, goal: tl.goal });
  if (tl.kind === 'fp') return t('hud.hud.fpTitle', { side, label: tl.label, goal: tl.goal });
  return tl.countsExits
    ? t('hud.hud.afvTitleExits', { eliminated: tl.eliminated, exited: tl.exited, lost: tl.lost, side })
    : t('hud.hud.afvTitle', { eliminated: tl.eliminated, lost: tl.lost, side });
}

export function TallyChip({ t: tl, side, onClick }: { t: SideTally; side: string; onClick(): void }) {
  return (
    <button className={`cvp ${tallyReached(tl) ? 'reached' : ''}`} onClick={onClick} title={tallyTitle(tl, side)}>
      {tl.kind === 'areas' ? (
        <>
          {tl.groups.map((g, i) => (
            <span key={g.label}>
              {i > 0 ? ' · ' : `${t('hud.hud.clear')} `}
              <b>{g.clear}</b>
              <span className="goal">/{g.need}</span>
            </span>
          ))}
          {tl.lost && (
            <>
              {' '}{t('hud.hud.lost')} <b>{fmtSe(tl.lost.mine)}</b>
              <span className="goal"> {t('hud.hud.vs', { n: fmtSe(tl.lost.theirs) })}</span>
            </>
          )}
        </>
      ) : tl.kind === 'mmc' ? (
        <>
          {t('hud.hud.mmcLost')} <b>{tl.points}</b>
        </>
      ) : tl.kind === 'fp' ? (
        <>
          {t('hud.hud.fp')} <b>{tl.pending ? '?' : tl.points}</b>
          <span className="goal">/{tl.goal}</span>
        </>
      ) : tl.kind === 'area' || tl.kind === 'points' ? (
        <>
          {t('hud.hud.vp')} <b>{tl.points}</b>
          <span className="goal">/{tl.goal}</span>
        </>
      ) : tl.kind === 'afv' ? (
        <>
          {t('hud.hud.afv')} <b>{tl.points}</b>
          <span className="goal"> {t('hud.hud.vs', { n: tl.lost })}</span>
        </>
      ) : (
        <>
          {tl.kind === 'vp' ? t('hud.hud.vp') : t('hud.hud.cvp')} <b>{tl.points}</b>
          {tl.goal !== undefined && <span className="goal">/{goalText(tl.goal)}</span>}
          {tl.atEnd ? <span className="goal at-end"> {atEndText(tl.atEnd)}</span> : null}
          {tl.kind === 'vp' && tl.armor && (
            <>
              {' '}{t('hud.hud.afv')} <b>{tl.armor.points}</b>
              <span className="goal">/{tl.armor.goal}</span>
            </>
          )}
        </>
      )}
    </button>
  );
}

/**
 * Each side's ELR and SAN, the two numbers a player checks at a glance all game: a small two-row
 * table beside the side chips, one row per side in its colour, so the chips keep room for the
 * tallies. A side whose card prints an ELR per nationality (S9: Americans 5, British 3) shows the
 * others after its own. The Starter Kit has no snipers, so the SAN reads N/A unless the scenario prints one; in full ASL the
 * cell shows the SAN now (ASLRB A14.1, A14.4), the card's struck through beside it once reduced.
 */
function Ratings({ sc, sideName, elrNow = {}, sanNow = {}, sniperMarks = {}, integrity = {}, onLedger }: { sc: ScenarioDef; sideName(s: SideId): string; elrNow?: Record<string, Record<string, number>>; sanNow?: Record<string, number | undefined>; sniperMarks?: Record<string, { pinned: boolean; removed: boolean }>; integrity?: Record<string, { text: string; tip: string } | null>; onLedger?(side: SideId): void }) {
  const name = (n: string) => sc.nationalityNames?.[n] ?? NATION[n] ?? n;
  // Full ASL Battlefield Integrity (ASLRB A16): a BI cell per side that has it; a side without it gets an empty one.
  const withBi = sc.sides.some((s) => integrity[s.side]);
  /** An ELR as shown: the card's number struck through and the current one beside it when they differ (A16.2, A20.4). */
  const shown = (printed: number, now: number | undefined) =>
    now === undefined || now === printed ? (
      <>{printed}</>
    ) : (
      <>
        <s className="was">{printed}</s> <b className={now < printed ? 'lower' : 'higher'}>{now}</b>
      </>
    );
  return (
    <div className={`ratings ${withBi ? 'with-bi' : ''}`} title={t('hud.hud.ratingsTitle')}>
      {sc.sides.map((s) => {
        const extras = Object.entries(s.elrs ?? {}).filter(([n]) => n !== s.nationality);
        const now = elrNow[s.side] ?? {};
        const changed = Object.entries(now).filter(([n, v]) => v !== (s.elrs?.[n] ?? s.elr));
        const elr = `${s.elr}${extras.map(([n, e]) => `, ${name(n)} ${e}`).join('')}`;
        const elrTitle = changed.length
          ? t('hud.hud.elrTitleChanged', { side: sideName(s.side), elr, now: changed.map(([n, v]) => `${n === s.nationality ? '' : `${name(n)} `}${v}`).join(', ') })
          : t('hud.hud.elrTitle', { side: sideName(s.side), elr });
        const bi = integrity[s.side];
        return (
          <div key={s.side} className={`rating side-${s.side}`}>
            <span className="sw" />
            <span className="k" title={elrTitle}>
              {t('hud.hud.elr')}
            </span>
            <span className="v" title={elrTitle}>
              {shown(s.elr, now[s.nationality])}
              {extras.map(([n, e]) => (
                <span key={n} className="extra">
                  {n} {shown(e, now[n])}
                </span>
              ))}
            </span>
            <span className="k" title={sanTitle(s.san, sanNow[s.side], sc.ruleset === 'full-asl')}>
              {t('hud.hud.san')}
            </span>
            <span className={`v ${s.san === undefined ? 'na' : ''}`} title={sanTitle(s.san, sanNow[s.side], sc.ruleset === 'full-asl')}>
              {s.san === undefined ? t('hud.hud.na') : shown(s.san, sanNow[s.side])}
              {sniperMarks[s.side]?.pinned && (
                <span className="san-pinned" title={t('hud.hud.sniperPinnedTitle', { side: sideName(s.side) })}>
                  {t('hud.hud.sniperPinned')}
                </span>
              )}
            </span>
            {withBi && (
              <>
                <span className="k" title={bi?.tip ?? t('hud.hud.noBi', { side: sideName(s.side) })}>
                  {bi ? t('hud.hud.bi') : ''}
                </span>
                <span className={`v bi ${bi ? '' : 'na'}`} title={bi?.tip}>
                  {bi && onLedger ? (
                    <button type="button" className="bi-open" onClick={() => onLedger(s.side)}>
                      {bi.text}
                    </button>
                  ) : (
                    (bi?.text ?? '')
                  )}
                </span>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** "North is up" and the like, for the compass rose's tooltip. */
export function northWords(north: number): string {
  const n = ((north % 360) + 360) % 360;
  return n === 0 ? t('hud.hud.northUp') : n === 90 ? t('hud.hud.northRight') : n === 180 ? t('hud.hud.northDown') : n === 270 ? t('hud.hud.northLeft') : t('hud.hud.northAngle', { degrees: n });
}

export function Hud({ scenario, length, phases, phase, turn, attacker, acting, sideName, players, tally, onTally, pf, oba, weather, windAngle, aslWind, fx, onFx, onRotate, onSettings, onShortcuts, onCharts, onBriefing, diceLog, onToggleDiceLog, unitsHidden, onToggleUnits, markersHidden, onToggleMarkers, objectivesHidden, onToggleObjectives, controlMarkersHidden, onToggleControlMarkers, endPhase, tools, ammoShort, noQuarter, elrNow, sanNow, sniperMarks, integrity }: Props) {
  const [code, ...rest] = scenario.title.split(' ');
  const defender = scenario.sides.find((s) => s.side !== attacker)?.side ?? attacker;
  const attackerNat = scenario.sides.find((s) => s.side === attacker)?.nationality ?? attacker;
  const idx = phases.indexOf(phase);
  const setup = phase === 'setup';
  // The bar wraps onto more rows in a narrow window: what sits under it (the "your call" strip) reads its height.
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    const pane = el?.parentElement;
    if (!el || !pane || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => pane.style.setProperty('--hud-h', `${el.offsetHeight}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div className="hud" ref={ref}>
      <div className="hud-bar">
        <button className="title-block" onClick={onBriefing} title={t('hud.hud.briefingTitle')}>
          <span className="scenario-code">{code}</span>
          <span className="scenario-name">{rest.join(' ')}</span>
          <span className="briefing-tag">{t('hud.hud.briefing')}</span>
        </button>
        <div className="turn-track">
          <span className="lbl">{t('hud.hud.turn')}</span>
          <div className="pips">
            {Array.from({ length: (length ?? scenario).turns }, (_, i) => i + 1).map((n) => (
              <span
                key={n}
                className={`pip ${!setup && n === turn ? `now side-${attacker}` : !setup && n < turn ? 'done' : ''} ${(length ?? scenario).halfFinalTurn && n === (length ?? scenario).turns ? 'half' : ''}`}
                style={!setup && n === turn ? { ['--chit' as string]: chitStock(attackerNat) } : undefined}
                title={[!setup && n === turn ? t('hud.hud.turnNow', { turn: n, side: sideName(attacker) }) : '', (length ?? scenario).halfFinalTurn && n === (length ?? scenario).turns ? t('hud.hud.halfTurn', { turn: n }) : ''].filter(Boolean).join(' · ') || undefined}
              >
                {/* The turn marker, as at the table: turned to the side whose Player Turn it is, its emblem on the stock colour. */}
                {!setup && n === turn && (
                  <svg className="pip-emblem" viewBox="-24 -24 48 48" aria-hidden="true">
                    <Emblem side={attackerNat} />
                  </svg>
                )}
                {n}
              </span>
            ))}
          </div>
        </div>
        <div className="sides">
          {scenario.sides.map((s) => (
            <span key={s.side} className={`side-chip side-${s.side} ${acting === s.side ? 'acting' : ''}`}>
              <span className="sw" />
              <span className="who">
                <span className="side-line">
                  {sideName(s.side)}
                  <span className="role">{setup ? '' : s.side === attacker ? t('hud.hud.attacking') : t('hud.hud.defending')}</span>
                </span>
                {players?.[s.side] && (
                  <span className="player" title={t('hud.hud.playsSide', { player: players[s.side]!, side: sideName(s.side) })}>
                    {players[s.side]}
                  </span>
                )}
              </span>
              {tally[s.side] && <TallyChip t={tally[s.side]!} side={sideName(s.side)} onClick={() => onTally(s.side)} />}
              {oba?.[s.side] && (
                <span
                  className={`cvp pf ${oba[s.side]!.left === 0 && !oba[s.side]!.pending ? 'spent' : ''}`}
                  title={t(oba[s.side]!.pending ? 'hud.hud.obaTitlePending' : 'hud.hud.obaTitle', { label: oba[s.side]!.label, side: sideName(s.side), left: oba[s.side]!.left, total: oba[s.side]!.total })}
                >
                  {oba[s.side]!.pending ? '✸ ' : ''}{t('hud.hud.oba')} <b>{oba[s.side]!.left}</b>
                  <span className="goal">/{oba[s.side]!.total}</span>
                </span>
              )}
              {noQuarter?.[s.side] && (
                <span className="cvp no-quarter" title={noQuarter[s.side]!.tip}>
                  {noQuarter[s.side]!.image ? <img src={noQuarter[s.side]!.image!} alt={t('hud.hud.noQuarterAlt')} /> : t('hud.hud.noQuarter')}
                </span>
              )}
              {ammoShort?.[s.side] && (
                <span className="cvp pf spent" title={t('hud.hud.ammoTitle', { side: sideName(s.side) })}>
                  {tx('hud.hud.ammoShort', { short: <b>{t('hud.hud.short')}</b> })}
                </span>
              )}
              {pf?.[s.side] && (
                <span
                  className={`cvp pf ${pf[s.side]!.left === 0 ? 'spent' : ''}`}
                  title={t('hud.hud.pfTitle', { side: sideName(s.side), left: pf[s.side]!.left, cap: pf[s.side]!.cap })}
                >
                  {t('hud.hud.pf')} <b>{pf[s.side]!.left}</b>
                  <span className="goal">/{pf[s.side]!.cap}</span>
                </span>
              )}
            </span>
          ))}
        </div>
        <Ratings sc={scenario} sideName={sideName} elrNow={elrNow} sanNow={sanNow} {...(sniperMarks ? { sniperMarks } : {})} integrity={integrity} onLedger={onTally} />
        <WeatherChip weather={weather} windAngle={windAngle} aslWind={aslWind} />
        <div className={`phase-strip side-${attacker}`} style={{ ['--def-side' as string]: `var(--${defender})` }}>
          {setup ? (
            <span className="ph now">{t('hud.hud.setup')}</span>
          ) : (
            phases.map((p, i) => (
              <span key={p} className={`ph ${i === idx ? 'now' : i < idx ? 'done' : ''} ${p === 'DFPh' ? 'defender' : ''}`} title={p}>
                {phaseShort(p)}
              </span>
            ))
          )}
        </div>
      </div>
      {endPhase && (
        <button className={`end-btn primary${endPhase.attention ? ' attention' : ''}`} onClick={endPhase.onClick} disabled={!!endPhase.blocked} title={endPhase.blocked ?? endPhase.hint ?? t('hud.hud.endPhaseTitle', { action: endPhase.label })}>
          {endPhase.label}
        </button>
      )}
      <div className="hud-tools">
        <div className="map-ctl">
          <span className="lbl muted small">{t('hud.hud.map')}</span>
          <span className="seg">
            <button onClick={() => onRotate(-1)} title={t('hud.hud.rotateCcwTitle')} aria-label={t('hud.hud.rotateCcw')}>
              ↺
            </button>
            <button onClick={() => onRotate(1)} title={t('hud.hud.rotateCwTitle')} aria-label={t('hud.hud.rotateCw')}>
              ↻
            </button>
          </span>
          <MapDisplayMenu
            unitsHidden={unitsHidden} onToggleUnits={onToggleUnits}
            markersHidden={markersHidden} onToggleMarkers={onToggleMarkers}
            objectivesHidden={objectivesHidden} onToggleObjectives={onToggleObjectives}
            controlMarkersHidden={controlMarkersHidden} onToggleControlMarkers={onToggleControlMarkers}
          />
        </div>
        <div className="fx-ctl">
          <span className="lbl muted small">{t('hud.hud.fx')}</span>
          <span className="seg">
            {(['full', 'fast', 'off'] as FxLevel[]).map((l) => (
              <button key={l} className={fx === l ? 'on' : ''} onClick={() => onFx(l)}>
                {t(FX_LABEL[l])}
              </button>
            ))}
          </span>
        </div>
        <button className={`log-btn ${diceLog ? 'on' : ''}`} onClick={onToggleDiceLog} title={diceLog ? t('hud.hud.diceLogClose') : t('hud.hud.diceLogOpen')} aria-label={t('hud.hud.diceLog')} aria-pressed={diceLog}>
          <DiceIcon />
          <span>{t('hud.hud.dice')}</span>
        </button>
        <button className="keys-btn charts-btn" onClick={onCharts} title={t('hud.hud.chartsTitle')} aria-label={t('hud.hud.charts')}>
          {t('hud.hud.charts')}
        </button>
        <button className="keys-btn" onClick={onShortcuts} title={t('hud.hud.controlsTitle')} aria-label={t('hud.hud.controls')}>
          ?
        </button>
        {tools}
        <button className="gear-btn" onClick={onSettings} title={t('hud.hud.settings')} aria-label={t('hud.hud.settings')}>
          <GearIcon />
        </button>
      </div>
    </div>
  );
}
