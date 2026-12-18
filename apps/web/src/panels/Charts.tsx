import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ATT_BANDS, COUNTERS, ITT_BANDS, IFT_COLUMNS, IFT_HE, SK1_TABLES, TO_HIT, TO_KILL_AP, VTT_BANDS } from '@asl/content';
import { SK4_TERRAIN, smokeDispenserLabel, type IftResult, type SpecialAmmoDef, type ToHitEntry, type VehicleDef } from '@asl/rules';
import { assetUrl, counterImage } from '../game/assets';
import { NATION } from '../game/describe';
import { t, tx, type MessageKey } from '../i18n';
import * as D from './chartData';

/*
 * The chart binder: the game's own quick-reference charts, one tab per section.
 * Every table the engine rolls against (IFT, Close Combat, Leader Creation, To Hit, terrain) is drawn
 * from the engine's data, so the reference can never disagree with a roll; the DRM lists are ours
 * (chartData.ts), worded for the screen with the rule numbers beside them.
 */

interface Props {
  onClose(): void;
  /** Nationalities in play, to open the To Hit chart on one of them. */
  nationalities?: string[];
  /** A full ASL game: its own rows (the Commissar, the Human Wave) are shown. */
  fullAsl?: boolean;
}

type SectionId = 'fire' | 'cc' | 'morale' | 'move' | 'terrain' | 'guns' | 'vehicles' | 'afv' | 'sequence';
const SECTIONS: { id: SectionId; name: D.ChartText; blurb: D.ChartText }[] = [
  { id: 'fire', name: 'charts.section.fire', blurb: 'charts.section.fireBlurb' },
  { id: 'cc', name: 'charts.section.cc', blurb: 'charts.section.ccBlurb' },
  { id: 'morale', name: 'charts.section.morale', blurb: 'charts.section.moraleBlurb' },
  { id: 'move', name: 'charts.section.move', blurb: 'charts.section.moveBlurb' },
  { id: 'terrain', name: 'charts.section.terrain', blurb: 'charts.section.terrainBlurb' },
  { id: 'guns', name: 'charts.section.guns', blurb: 'charts.section.gunsBlurb' },
  { id: 'vehicles', name: 'charts.section.vehicles', blurb: 'charts.section.vehiclesBlurb' },
  { id: 'afv', name: 'charts.section.afv', blurb: 'charts.section.afvBlurb' },
  { id: 'sequence', name: 'charts.section.sequence', blurb: 'charts.section.sequenceBlurb' },
];

let lastSection: SectionId = 'fire';

/** The quick-reference charts over the game. Opened with C or the top-bar button; 1–9 or ←/→ step through the sections. */
export function ChartsDialog({ onClose, nationalities, fullAsl }: Props) {
  return (
    <div className="set-backdrop" onClick={onClose}>
      <ChartsBinder
        onClose={onClose}
        nationalities={nationalities}
        fullAsl={fullAsl}
        onPopOut={() => {
          openChartsWindow(nationalities, fullAsl);
          onClose();
        }}
      />
    </div>
  );
}

/** The charts' own window name: popping them out again brings the open window forward instead of a second one. */
const CHARTS_WINDOW = 'open-asl-charts';

/** Open the charts in a window of their own (`/charts`), to keep beside the game or on a second screen. */
export function openChartsWindow(nationalities?: string[], fullAsl?: boolean) {
  const params = [...(nationalities?.length ? [`n=${encodeURIComponent(nationalities.join(','))}`] : []), ...(fullAsl ? ['r=full'] : [])];
  const q = params.length ? `?${params.join('&')}` : '';
  const w = window.open(`/charts${q}`, CHARTS_WINDOW, 'popup,width=1180,height=820');
  w?.focus();
}

/** The `/charts` page: the binder filling a window of its own, the nationalities in play from `?n=`. */
export function ChartsWindow() {
  const nationalities = useMemo(() => new URLSearchParams(window.location.search).get('n')?.split(',').filter(Boolean), []);
  const fullAsl = useMemo(() => new URLSearchParams(window.location.search).get('r') === 'full', []);
  useEffect(() => {
    const title = document.title;
    document.title = t('charts.binder.windowTitle');
    return () => {
      document.title = title;
    };
  }, []);
  return (
    <div className="charts-window">
      <ChartsBinder windowed nationalities={nationalities} fullAsl={fullAsl} onClose={() => window.close()} />
    </div>
  );
}

/** The binder itself: a rail of sections and the page, in the dialog or filling its own window (`windowed`). */
function ChartsBinder({ onClose, nationalities, fullAsl, onPopOut, windowed }: Props & { onPopOut?(): void; windowed?: boolean }) {
  const [section, setSection] = useState<SectionId>(lastSection);
  useEffect(() => {
    lastSection = section;
  }, [section]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const i = SECTIONS.findIndex((s) => s.id === section);
      let next: number | null = null;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = i + 1;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = i - 1;
      else if (/^[1-9]$/.test(e.key)) next = Number(e.key) - 1;
      if (next === null || next < 0 || next >= SECTIONS.length) return;
      e.preventDefault();
      e.stopPropagation();
      setSection(SECTIONS[next]!.id);
    };
    // Capture, so the arrows don't also reach the board behind the dialog.
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [section, onClose]);

  const body: Record<SectionId, () => ReactNode> = {
    fire: () => <FireSection />,
    cc: () => <CloseCombatSection fullAsl={!!fullAsl} />,
    morale: () => <MoraleSection fullAsl={!!fullAsl} />,
    move: () => <MovementSection fullAsl={!!fullAsl} />,
    terrain: () => <TerrainSection />,
    guns: () => <GunsSection nationalities={nationalities} />,
    vehicles: () => <VehiclesSection nationalities={nationalities} />,
    afv: () => <AfvSection nationalities={nationalities} />,
    sequence: () => <SequenceSection fullAsl={!!fullAsl} />,
  };
  const current = SECTIONS.find((s) => s.id === section)!;
  return (
    <div className={`set-panel charts${windowed ? ' windowed' : ''}`} role={windowed ? 'main' : 'dialog'} aria-label={t('charts.binder.title')} onClick={(e) => e.stopPropagation()}>
      <nav className="ch-rail" role="tablist" aria-label={t('charts.binder.sections')} aria-orientation="vertical">
        <div className="ch-brand">
          <span className="kicker">{t('charts.binder.kicker')}</span>
          <span className="ch-brand-title">{t('charts.binder.title')}</span>
        </div>
        {SECTIONS.map((s, i) => (
          <button
            key={s.id}
            role="tab"
            aria-selected={s.id === section}
            className={`ch-tab ${s.id === section ? 'on' : ''}`}
            onClick={() => setSection(s.id)}
            title={t('charts.binder.tabTitle', { section: t(s.name), n: i + 1 })}
          >
            <span className="ch-tab-n">{i + 1}</span>
            <span className="ch-tab-txt">
              <span className="ch-tab-name">{t(s.name)}</span>
              <span className="ch-tab-blurb">{t(s.blurb)}</span>
            </span>
          </button>
        ))}
        <p className="ch-rail-hint hint">
          {tx('charts.binder.hintTurn', { first: <kbd>1</kbd>, last: <kbd>{SECTIONS.length}</kbd>, back: <kbd>←</kbd>, forward: <kbd>→</kbd> })}
          <br />
          {windowed
            ? tx('charts.binder.hintCloseWindow', { esc: <kbd>{t('charts.binder.escKey')}</kbd> })
            : tx('charts.binder.hintClose', { c: <kbd>C</kbd>, esc: <kbd>{t('charts.binder.escKey')}</kbd> })}
        </p>
      </nav>
      <div className="ch-page" role="tabpanel" aria-label={t(current.name)}>
        <div className="ch-page-head">
          <h2 className="modal-title">{t(current.name)}</h2>
          <div className="ch-page-actions">
            {onPopOut && (
              <button className="ghost ch-popout" onClick={onPopOut} title={t('charts.binder.popOutTitle')}>
                ⧉ {t('charts.binder.popOut')}
              </button>
            )}
            <button className="ghost" onClick={onClose} aria-label={windowed ? t('charts.binder.closeWindow') : t('charts.binder.close')}>
              ✕
            </button>
          </div>
        </div>
        <div className="ch-page-body" key={section}>
          {body[section]()}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------ building blocks

function Card({ title, refs, children, wide }: { title: string; refs?: string; children: ReactNode; wide?: boolean }) {
  return (
    <section className={`ch-card ${wide ? 'wide' : ''}`}>
      <header>
        <h3>{title}</h3>
        {refs && <span className="ch-ref">{refs}</span>}
      </header>
      {children}
    </section>
  );
}

/** A DRM list: value on the left, what it is for, the rule number on the right. */
function DrmTable({ rows }: { rows: D.Drm[] }) {
  return (
    <table className="ch-drm">
      <tbody>
        {rows.map((r, i) =>
          'group' in r ? (
            <tr key={i} className="grp">
              <th colSpan={3}>{t(r.group)}</th>
            </tr>
          ) : (
            <tr key={i}>
              <td className={`v ${drmTone(drmValue(r))}`}>{drmValue(r)}</td>
              <td className="l">
                {t(r.label)}
                {r.note && <span className="note">{t(r.note)}</span>}
              </td>
              <td className="r">{r.ref}</td>
            </tr>
          ),
        )}
      </tbody>
    </table>
  );
}

/** A DRM row's left column: its value, or its words. */
const drmValue = (r: D.DrmRow) => (r.vText ? t(r.vText) : r.v);

/** Good for the roller (negative DRM) reads green, bad reads red; others stay neutral. */
function drmTone(v = ''): string {
  if (/^[-−]\d/.test(v)) return 'neg';
  if (/^\+\d/.test(v)) return 'pos';
  return '';
}

function Bullets({ items }: { items: D.Bullet[] }) {
  return (
    <ul className="ch-bullets">
      {items.map((b, i) => (
        <li key={i}>
          {'leadText' in b ? tx(b.text, { lead: <b>{t(b.leadText)}</b> }) : 'lead' in b ? tx(b.text, { lead: <b>{b.lead}</b> }) : t(b.text)}
          {b.ref && <span className="ch-ref inline">{b.ref}</span>}
        </li>
      ))}
    </ul>
  );
}

function Lists({ lists }: { lists: D.DrmList[] }) {
  return (
    <>
      {lists.map((l) => (
        <Card key={l.title} title={t(l.title)} refs={l.ref}>
          <DrmTable rows={l.rows} />
          {l.foot && <p className="ch-foot">{t(l.foot)}</p>}
        </Card>
      ))}
    </>
  );
}

// ------------------------------------------------------------------------------------ Infantry Fire

const IFT_ROWS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
const iftLabel = (r: IftResult) =>
  r.kind === 'none' ? '' : r.kind === 'KIA' ? `${r.n}KIA` : r.kind === 'K' ? `K/${r.n}` : r.kind === 'MC' ? `${r.n}MC` : r.kind;

function FireSection() {
  // Crosshair: the hovered cell lights its row and column, as a finger would on the paper chart.
  const [hover, setHover] = useState<[number, number] | null>(null);
  return (
    <div className="ch-grid">
      <Card title={t('charts.fire.iftTitle')} refs="SK1 3.4" wide>
        <div className="ch-scroll">
          <table className="ch-ift" onMouseLeave={() => setHover(null)}>
            <thead>
              <tr className="he">
                <th className="corner">{t('charts.fire.iftHe')} →</th>
                {IFT_COLUMNS.map((c, ci) => (
                  <th key={c} className={hover?.[1] === ci ? 'hl' : ''}>
                    {IFT_HE[c]}
                  </th>
                ))}
              </tr>
              <tr>
                <th className="corner">
                  <span>{t('charts.fire.iftFp')} →</span>
                  <span>{t('charts.fire.iftDr')} ↓</span>
                </th>
                {IFT_COLUMNS.map((c, ci) => (
                  <th key={c} className={hover?.[1] === ci ? 'hl' : ''}>
                    {c === 36 ? '36+' : c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {IFT_ROWS.map((dr, ri) => (
                <tr key={dr} className={hover?.[0] === ri ? 'hl' : ''}>
                  <th className={hover?.[0] === ri ? 'hl' : ''}>{dr === 0 ? '≤0' : dr === 15 ? '≥15' : dr}</th>
                  {IFT_COLUMNS.map((c, ci) => {
                    const r = SK1_TABLES.ift(c, dr);
                    const on = hover?.[0] === ri || hover?.[1] === ci;
                    return (
                      <td
                        key={c}
                        className={`res-${r.kind} ${on ? 'hl' : ''} ${hover?.[0] === ri && hover?.[1] === ci ? 'hit' : ''}`}
                        onMouseEnter={() => setHover([ri, ci])}
                      >
                        {iftLabel(r) || '–'}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="ch-key">
          {D.IFT_RESULTS.map((r) => (
            <div key={r.code}>
              <dt className={`res-${r.kind}`}>{r.code}</dt>
              <dd>{t(r.text)}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Lists lists={D.FIRE_LISTS} />
      <Card title={t('charts.fire.diceTitle')} refs="SK1">
        <Bullets items={D.SPECIAL_DR} />
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------------------------ Close Combat

function CloseCombatSection({ fullAsl }: { fullAsl: boolean }) {
  const cols = SK1_TABLES.ccOddsColumns;
  return (
    <div className="ch-grid">
      <Card title={t('charts.cc.cctTitle')} refs="SK1 3.8" wide>
        <div className="ch-scroll">
          <table className="ch-cct">
            <tbody>
              <tr>
                <th>{t('charts.cc.odds')}</th>
                {cols.map((c) => (
                  <td key={c}>{c.replace(':', '-')}</td>
                ))}
              </tr>
              <tr className="kill">
                <th>{t('charts.cc.kill')}</th>
                {cols.map((c) => (
                  <td key={c}>{SK1_TABLES.ccKill(c)}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <Bullets items={D.CC_RESOLUTION} />
      </Card>
      <Card title={t('charts.cc.hthTitle')} refs="SK4 8.1.8.4" wide>
        <div className="ch-scroll">
          <table className="ch-cct">
            <tbody>
              <tr>
                <th>{t('charts.cc.odds')}</th>
                {cols.map((c) => (
                  <td key={c}>{c.replace(':', '-')}</td>
                ))}
              </tr>
              <tr className="kill">
                <th>{t('charts.cc.kill')}</th>
                {cols.map((c) => (
                  <td key={c}>{SK1_TABLES.ccKillHth(c)}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <Bullets items={fullAsl ? [...D.HTH_RULES, ...D.HTH_GURKHA] : D.HTH_RULES} />
      </Card>
      <Lists lists={D.CC_LISTS} />
    </div>
  );
}

// ------------------------------------------------------------------------------------ Morale & Rally

/** The Leader Creation bands, read off the engine's own table by rolling it at every final dr. */
function leaderBands(): { dr: string; result: string | null }[] {
  const out: { lo: number; hi: number; result: string | null }[] = [];
  for (let dr = -2; dr <= 9; dr++) {
    // Allied Minor at Morale 7 carries no drm, so the dr here is the final dr.
    const id = SK1_TABLES.leaderCreation('al', 7, dr);
    const m = id && /L(\d)(\d)$/.exec(id);
    // The 6+1 leader's modifier is a penalty, so the chart prints it with a plus. No leader: null.
    const result = m ? `${m[1]}${m[1] === '6' ? '+' : '-'}${m[2]}` : null;
    const last = out[out.length - 1];
    if (last && last.result === result) last.hi = dr;
    else out.push({ lo: dr, hi: dr, result });
  }
  return out.map(({ lo, hi, result }, i) => ({
    dr: i === 0 ? `≤${hi}` : i === out.length - 1 ? `≥${lo}` : lo === hi ? `${lo}` : `${lo}–${hi}`,
    result,
  }));
}

function MoraleSection({ fullAsl }: { fullAsl: boolean }) {
  const bands = useMemo(leaderBands, []);
  return (
    <div className="ch-grid">
      <Lists lists={D.MORALE_LISTS} />
      {fullAsl && (
        <Card title={t('charts.morale.commissarTitle')} refs="ASLRB A25.22–A25.224">
          <Bullets items={D.COMMISSAR} />
        </Card>
      )}
      <Card title={t('charts.morale.leaderCreationTitle')} refs="SK1 5.3">
        <table className="ch-mini">
          <thead>
            <tr>
              <th>{t('charts.morale.finalDr')}</th>
              <th>{t('charts.morale.leader')}</th>
            </tr>
          </thead>
          <tbody>
            {bands.map((b) => (
              <tr key={b.dr}>
                <td className="v">{b.dr}</td>
                <td>{b.result ?? t('charts.morale.noLeader')}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <DrmTable rows={D.LEADER_CREATION_DRM} />
      </Card>
      <Card title={t(D.WOUNDS.title)} refs={D.WOUNDS.ref}>
        <DrmTable rows={D.WOUNDS.rows} />
        {D.WOUNDS.foot && <p className="ch-foot">{t(D.WOUNDS.foot)}</p>}
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------------------------ Movement & Rout

function MovementSection({ fullAsl }: { fullAsl: boolean }) {
  return (
    <div className="ch-grid">
      {fullAsl && (
        <Card title={t('charts.move.humanWaveTitle')} refs="ASLRB A25.23–A25.234">
          <Bullets items={D.HUMAN_WAVE} />
        </Card>
      )}
      <Card title={t('charts.move.mfPpTitle')} refs={D.MF_PP.ref}>
        <table className="ch-mini ch-mfpp">
          <thead>
            <tr>
              <th>{t('charts.move.ppCarried')}</th>
              {D.MF_PP.columns.map((c) => (
                <th key={c}>{t(c)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {D.MF_PP.rows.map((r) => (
              <tr key={r.pp}>
                <td className="v">{r.pp}</td>
                {r.mf.map((m, i) => (
                  <td key={i}>{m}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {D.MF_PP.foot && <p className="ch-foot">{t(D.MF_PP.foot)}</p>}
      </Card>
      <Card title={t('charts.move.movingTitle')} refs="SK1 3.3">
        <Bullets items={D.MOVEMENT} />
      </Card>
      <Card title={t('charts.move.routingTitle')} refs="SK1 3.6">
        <Bullets items={D.ROUT} />
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------------------------ Terrain

const LOS_WORD = { hindrance: 'charts.terrain.losHindrance', obstacle: 'charts.terrain.losObstacle' } as const satisfies Record<string, MessageKey>;
const mfText = (mf: number) => (mf === Infinity ? t('charts.common.notAllowed') : mf === 1.5 ? '1½' : String(mf));
const terrainNote = (id: string) => {
  const note = D.TERRAIN_NOTES[id];
  return note ? t(note) : '';
};

function TerrainSection() {
  // Every Starter Kit terrain, the PTO's included (SK4 8.2: jungle, bamboo, palm trees, kunai, huts).
  const rows = Object.values(SK4_TERRAIN).filter((tr) => tr.id !== 'flooded');
  return (
    <div className="ch-grid">
      <Card title={t('charts.terrain.tecTitle')} refs="SK1 1.1.1 · SK4 1.1.1" wide>
        <div className="ch-scroll">
          <table className="ch-tec">
            <thead>
              <tr>
                <th>{t('charts.terrain.terrain')}</th>
                <th>{t('charts.terrain.mf')}</th>
                <th>{t('charts.terrain.tem')}</th>
                <th>{t('charts.terrain.los')}</th>
                <th>{t('charts.common.notes')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((tr) => (
                <tr key={tr.id}>
                  <th>{tr.name}</th>
                  <td className="v">{mfText(tr.mf)}</td>
                  <td className="v">{tr.tem > 0 ? `+${tr.tem}` : '0'}</td>
                  <td>{tr.los === 'none' ? '—' : t(LOS_WORD[tr.los])}</td>
                  <td className="notes">{terrainNote(tr.id)}</td>
                </tr>
              ))}
              {D.TERRAIN_EXTRA.map((tr) => (
                <tr key={tr.name}>
                  <th>{t(tr.name)}</th>
                  <td className="v">{tr.mf}</td>
                  <td className="v">{tr.tem}</td>
                  <td>{tr.losText ? t(tr.losText) : tr.los}</td>
                  <td className="notes">{t(tr.notes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Lists lists={D.TERRAIN_LISTS} />
    </div>
  );
}

// ------------------------------------------------------------------------------------ Guns

const GUN_NATIONS = [...new Set(Object.keys(TO_HIT).map((k) => k.split(':')[0]!))];
const bandLabel = ([a, b]: [number, number]) => (a === b ? `${a}` : `${a}–${b}`);

/** Nationalities whose 7-24 ITT cells the chart prints in red only (their Guns always use the red TH#). */
const RED_ONLY = new Set(['ru', 'it', 'al', 'ax']);

function ThCell({ e, allRed }: { e: ToHitEntry | null | undefined; allRed?: boolean }) {
  if (!e) return <>–</>;
  const red = e.red !== undefined && e.red !== e.black;
  if (allRed && !red)
    return (
      <span className="red">
        {e.black}
        <span className="ch">({e.ch})</span>
      </span>
    );
  return (
    <>
      {e.black}
      {red && <span className="red">/{e.red}</span>}
      <span className="ch">
        ({e.ch}
        {red && e.chRed !== undefined && <span className="red">/{e.chRed}</span>})
      </span>
    </>
  );
}

function GunsSection({ nationalities }: { nationalities?: string[] }) {
  const [nation, setNation] = useState(() => nationalities?.find((n) => GUN_NATIONS.includes(n)) ?? GUN_NATIONS[0]!);
  const rows = Object.entries(TO_HIT).filter(([k]) => k.startsWith(`${nation}:`));
  const fp = (n: number | undefined) => (n === undefined ? '–' : n);
  return (
    <div className="ch-grid">
      <Card title={t('charts.guns.toHitTitle')} refs="SK4 3.2.4" wide>
        <div className="ch-seg" role="tablist" aria-label={t('charts.common.nationality')}>
          {GUN_NATIONS.map((n) => (
            <button key={n} role="tab" aria-selected={n === nation} className={`side-${n} ${n === nation ? 'on' : ''}`} onClick={() => setNation(n)}>
              {NATION[n] ?? n}
            </button>
          ))}
        </div>
        <div className="ch-scroll">
          <table className="ch-th">
            <thead>
              <tr className="band">
                <th rowSpan={2}>{t('charts.common.gun')}</th>
                <th rowSpan={2}>
                  {t('charts.common.fpColumn')}
                  <span className="sub">{t('charts.guns.fpColumnSub')}</span>
                </th>
                <th colSpan={ITT_BANDS.length}>{t('charts.guns.ittBand')}</th>
                <th colSpan={ATT_BANDS.length}>{t('charts.guns.attBand')}</th>
              </tr>
              <tr>
                {ITT_BANDS.map((b) => (
                  <th key={`i${b[0]}`} className="rng">
                    {bandLabel(b)}
                  </th>
                ))}
                {ATT_BANDS.map((b) => (
                  <th key={`a${b[0]}`} className="rng att">
                    {bandLabel(b)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([key, r]) => (
                <tr key={key}>
                  <th className="gun">{key.split(':')[1]}</th>
                  <td className="fp">
                    {fp(r.fp.itt)} / {fp(r.fp.att)} / {fp(r.fp.ch)}
                  </td>
                  {ITT_BANDS.map((_b, i) => (
                    <td key={i} className="th">
                      {r.itt ? <ThCell e={r.itt[i]} allRed={RED_ONLY.has(nation) && ITT_BANDS[i]![0] >= 7} /> : '–'}
                    </td>
                  ))}
                  {ATT_BANDS.map(([a, b], i) => {
                    const na = r.attNa?.filter(([x, y]) => x <= b && y >= a);
                    return (
                      <td key={i} className="th att">
                        {r.att ? (
                          <>
                            <span className="red">{r.att[i] ?? t('charts.common.notAllowed')}</span>
                            {na && na.length > 0 && <span className="na">{t('charts.guns.naRanges', { ranges: na.map(bandLabel).join(', ') })}</span>}
                          </>
                        ) : (
                          '–'
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Bullets items={D.TH_KEY} />
      </Card>
      <LatwCard />
      <Lists lists={D.GUN_LISTS} />
      <Card title={t('charts.guns.firingTitle')} refs="SK4 3.2">
        <Bullets items={D.GUN_PROCESS} />
      </Card>
    </div>
  );
}

/** Every Light Anti-Tank Weapon in the counter data: its To Hit Table is printed on the back of its counter, not on the Gun chart. */
const LATWS = Object.values(COUNTERS)
  .filter((d) => d.kind === 'sw' && !!d.latw)
  .sort((a, b) => a.nationality.localeCompare(b.nationality) || a.id.localeCompare(b.id));
/** The model as printed on the counter: "BAZ 44" (its id "am.BAZ44"), so the three Bazookas read apart. */
const latwName = (id: string) => id.slice(id.indexOf('.') + 1).replace(/(\D)(\d)/, '$1 $2');
const LATW_RANGES = Math.max(...LATWS.map((d) => (d.kind === 'sw' && d.latw ? d.latw.th.length : 0)));

/** The LATW To Hit Tables (SK4 4.4), read from the counters as the cardboard player flips them over. */
function LatwCard() {
  return (
    <Card title={t('charts.latw.title')} refs="SK4 4.4, 4.4.3" wide>
      <div className="ch-scroll">
        <table className="ch-th ch-latw">
          <thead>
            <tr className="band">
              <th rowSpan={2}>{t('charts.latw.latw')}</th>
              <th colSpan={LATW_RANGES}>{t('charts.latw.thByRange')}</th>
              <th rowSpan={2}>
                {t('charts.common.fpColumn')}
                <span className="sub">{t('charts.latw.fpColumnSub')}</span>
              </th>
              <th rowSpan={2}>{t('charts.latw.removal')}</th>
              <th rowSpan={2}>{t('charts.latw.heatTk')}</th>
              <th rowSpan={2}>{t('charts.latw.backblast')}</th>
            </tr>
            <tr>
              {Array.from({ length: LATW_RANGES }, (_, r) => (
                <th key={r} className="rng">
                  {r}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {LATWS.map((d) =>
              d.kind === 'sw' && d.latw ? (
                <tr key={d.id}>
                  <th className="gun">
                    {latwName(d.id)} <span className="muted small">{NATION[d.nationality] ?? d.nationality}</span>
                  </th>
                  {Array.from({ length: LATW_RANGES }, (_, r) => (
                    <td key={r} className="th">
                      {d.latw!.th[r] ?? '–'}
                    </td>
                  ))}
                  <td className="fp">{d.fp}</td>
                  <td>{d.x ? `X${d.x}` : d.b ? `B${d.b}` : d.type === 'PF' ? t('charts.latw.oneShot') : '–'}</td>
                  <td>{d.latw.tk ?? '–'}</td>
                  <td>{d.type === 'PIAT' ? t('charts.latw.backblastNone') : t('charts.latw.backblastEffect')}</td>
                </tr>
              ) : null,
            )}
          </tbody>
        </table>
      </div>
      <Bullets items={D.LATW_KEY} />
    </Card>
  );
}

// ------------------------------------------------------------------------------------ Vehicles

const TK_BANDS: [number, number][] = [[0, 1], [2, 2], [3, 6], [7, 12], [13, 18], [19, 24]];
/** The AP To Kill row label: "76L", "76L (Russian)", "ATR (German)". */
function tkLabel(key: string): string {
  if (key.startsWith('ATR:')) return t('charts.vehicles.tkRow', { gun: 'ATR', nation: NATION[key.slice(4)] ?? (key.slice(4) === 'pl' ? t('charts.vehicles.polish') : key.slice(4)) });
  if (key.startsWith('ru:')) return t('charts.vehicles.tkRow', { gun: key.slice(3), nation: String(NATION.ru) });
  return key;
}

function VehiclesSection({ nationalities }: { nationalities?: string[] }) {
  const vttNations = GUN_NATIONS.filter((n) => Object.entries(TO_HIT).some(([k, r]) => k.startsWith(`${n}:`) && r.vtt));
  const [nation, setNation] = useState(() => nationalities?.find((n) => vttNations.includes(n)) ?? vttNations[0]!);
  const rows = Object.entries(TO_HIT).filter(([k, r]) => k.startsWith(`${nation}:`) && r.vtt);
  return (
    <div className="ch-grid">
      <Card title={t('charts.vehicles.vttTitle')} refs="SK4 3.2.4" wide>
        <div className="ch-seg" role="tablist" aria-label={t('charts.common.nationality')}>
          {vttNations.map((n) => (
            <button key={n} role="tab" aria-selected={n === nation} className={`side-${n} ${n === nation ? 'on' : ''}`} onClick={() => setNation(n)}>
              {NATION[n] ?? n}
            </button>
          ))}
        </div>
        <div className="ch-scroll">
          <table className="ch-th ch-vtt">
            <thead>
              <tr className="band">
                <th rowSpan={2}>{t('charts.common.gun')}</th>
                <th colSpan={VTT_BANDS.length}>{t('charts.vehicles.vttBand')}</th>
              </tr>
              <tr>
                {VTT_BANDS.map((b) => (
                  <th key={b[0]} className="rng">
                    {bandLabel(b)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([key, r]) => (
                <tr key={key}>
                  <th className="gun">{key.split(':')[1]}</th>
                  {VTT_BANDS.map((_b, i) => {
                    const e = r.vtt![i];
                    return (
                      <td key={i} className="th">
                        {e ? (
                          <>
                            {e.black}
                            {e.red !== undefined && e.red !== e.black && <span className="red">/{e.red}</span>}
                          </>
                        ) : (
                          '–'
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title={t('charts.vehicles.tkTitle')} refs="SK4 7.3" wide>
        <div className="ch-scroll">
          <table className="ch-th ch-tk">
            <thead>
              <tr className="band">
                <th rowSpan={2}>{t('charts.common.gun')}</th>
                <th colSpan={TK_BANDS.length}>{t('charts.vehicles.tkBand')}</th>
              </tr>
              <tr>
                {TK_BANDS.map((b) => (
                  <th key={b[0]} className="rng">
                    {bandLabel(b)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Object.entries(TO_KILL_AP).map(([key, cells]) => (
                <tr key={key}>
                  <th className="gun">{tkLabel(key)}</th>
                  {cells.map((c, i) => (
                    <td key={i} className="th">
                      {c.ap === null ? '–' : c.ap}
                      {c.special !== null && <span className="ch">({c.special})</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Bullets items={D.TK_KEY} />
      </Card>
      <Lists lists={D.VEHICLE_LISTS} />
    </div>
  );
}

// ------------------------------------------------------------------------------------ AFV counter

/** A mark as the counter prints it: boxed, circled, red, on a white disc, or an MP background. */
function AfvMark({ m }: { m: D.Mark }) {
  return (
    <span className="afv-mark">
      {m.pre}
      <span className={m.s ? `m-${m.s}` : undefined}>{m.t}</span>
      {m.sup && <sup>{m.sup}</sup>}
    </span>
  );
}

/** The counter's areas, drawn where a 5/8" vehicle counter prints them; each is numbered as its key below. */
function AfvDiagram({ focus, setFocus }: { focus: number | null; setFocus(n: number | null): void }) {
  // [area, outline box x, y, w, h, badge x, y]
  const zones: [number, number, number, number, number, number, number][] = [
    [1, 30, 30, 32, 32, 14, 46],
    [2, 132, 28, 84, 36, 226, 46],
    [3, 186, 70, 30, 60, 226, 100],
    [4, 26, 128, 48, 22, 14, 139],
    [5, 30, 152, 26, 26, 14, 165],
    [6, 26, 180, 112, 40, 14, 206],
    [7, 148, 186, 70, 30, 226, 201],
    [8, 30, 34, 168, 168, 114, 18],
  ];
  const zone = (n: number) => ({
    className: `afv-zone ${focus === n ? 'on' : ''}`,
    onMouseEnter: () => setFocus(n),
    onMouseLeave: () => setFocus(null),
  });
  return (
    <svg className="afv-diagram" viewBox="0 0 240 240" role="img" aria-label={t('charts.afv.diagram')}>
      <rect className="afv-ctr" x="20" y="20" width="200" height="200" rx="9" />
      <g {...zone(8)}>
        <circle className="afv-turret-ring" cx="114" cy="118" r="84" />
        {/* The vehicle depiction: the game's own top-down art of an M4A3, turned as on the counter. */}
        <image className="afv-tank" href={assetUrl('charts/afv-tank.webp')} x="36" y="40" width="156" height="156" transform="rotate(-35 114 118)" />
      </g>
      <g {...zone(1)}>
        <rect className="afv-ink-box" x="34" y="34" width="24" height="24" />
        <text className="afv-ink" x="46" y="53" textAnchor="middle" fontSize="18">A</text>
      </g>
      <g {...zone(2)}>
        <rect className="afv-white" x="136" y="32" width="76" height="28" rx="14" />
        <text className="afv-ink" x="190" y="54" textAnchor="middle" fontSize="24">13</text>
      </g>
      <g {...zone(3)}>
        <text className="afv-red" x="201" y="92" textAnchor="middle" fontSize="18">8</text>
        <rect className="afv-ink-box" x="191" y="102" width="20" height="22" />
        <text className="afv-ink" x="201" y="119" textAnchor="middle" fontSize="17">4</text>
      </g>
      <g {...zone(4)}>
        <text className="afv-ink" x="30" y="146" fontSize="16">B11</text>
      </g>
      <g {...zone(5)}>
        <rect className="afv-ink-box" x="33" y="155" width="20" height="20" />
        <text className="afv-ink" x="43" y="171" textAnchor="middle" fontSize="16">1</text>
      </g>
      <g {...zone(6)}>
        <text className="afv-ink" x="30" y="214" fontSize="38">75</text>
        <text className="afv-ink" x="80" y="212" fontSize="17">(20)</text>
      </g>
      <g {...zone(7)}>
        <text className="afv-ink" x="212" y="208" textAnchor="end" fontSize="18">2/-/4</text>
      </g>
      {zones.map(([n, x, y, w, h, bx, by]) => (
        <g key={n} className={`afv-callout ${focus === n ? 'on' : ''}`} onMouseEnter={() => setFocus(n)} onMouseLeave={() => setFocus(null)}>
          <rect className="afv-outline" x={x} y={y} width={w} height={h} rx="3" />
          <circle cx={bx} cy={by} r="9" />
          <text x={bx} y={by + 4} textAnchor="middle">{n}</text>
        </g>
      ))}
    </svg>
  );
}

const pt = (c: [number, number], deg: number, r: number) => [c[0] + r * Math.cos((deg * Math.PI) / 180), c[1] + r * Math.sin((deg * Math.PI) / 180)] as const;

/** Where each MG points: the bow MGs along the hull, the coaxial MGs and MA along the turret, the AAMG all round. */
function MgArcs() {
  const c: [number, number] = [128, 92];
  const hull = -18;
  const tur = 24;
  const ray = (deg: number, r0: number, r1: number, cls: string, label: string, lr: number, shift = 0) => {
    const off = (p: readonly [number, number] | readonly number[]) => pt([p[0]!, p[1]!], deg + 90, shift);
    const [x0, y0] = off(pt(c, deg, r0));
    const [x1, y1] = off(pt(c, deg, r1));
    const [lx, ly] = off(pt(c, deg, lr));
    return (
      <g className={cls}>
        <line x1={x0} y1={y0} x2={x1} y2={y1} markerEnd={`url(#afv-head-${cls})`} />
        <text x={lx} y={ly + 4} textAnchor="middle">{label}</text>
      </g>
    );
  };
  return (
    <svg className="afv-arcs" viewBox="0 0 260 180" role="img" aria-label={t('charts.afv.mgArcs')}>
      <defs>
        {['mg', 'ma'].map((k) => (
          <marker key={k} id={`afv-head-${k}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M0 0 10 5 0 10z" />
          </marker>
        ))}
      </defs>
      <g className="afv-tank-top" transform={`rotate(${hull} ${c[0]} ${c[1]})`}>
        <rect x={c[0] - 56} y={c[1] - 30} width="112" height="60" rx="5" />
        <rect x={c[0] - 58} y={c[1] - 36} width="116" height="9" rx="2" />
        <rect x={c[0] - 58} y={c[1] + 27} width="116" height="9" rx="2" />
      </g>
      <g className="afv-tank-top" transform={`rotate(${tur} ${c[0]} ${c[1]})`}>
        <circle cx={c[0]} cy={c[1]} r="19" />
        <line x1={c[0] + 19} y1={c[1]} x2={c[0] + 76} y2={c[1]} />
      </g>
      <path className="afv-aa" d={`M ${c[0] - 27} ${c[1] - 6} A 28 28 0 1 1 ${c[0] - 20} ${c[1] + 20}`} markerEnd="url(#afv-head-mg)" />
      <text className="afv-aa-label" x={c[0] - 30} y={c[1] - 34} textAnchor="middle">AAMG</text>
      {ray(hull, 62, 104, 'mg', 'BMG', 116, -14)}
      {ray(hull + 180, 62, 100, 'mg', 'RBMG', 116, 14)}
      {ray(tur, 78, 104, 'ma', 'MA', 116)}
      {ray(tur, 24, 66, 'mg', 'CMG', 82, 11)}
      {ray(tur + 180, 24, 62, 'mg', 'RCMG', 84, -16)}
    </svg>
  );
}

/** The line around the vehicle depiction that gives the turret type. */
function TurretGlyph({ kind }: { kind: 'NT' | 'T' | 'ST' | 'RST' | '1MT' }) {
  return (
    <svg className="afv-tglyph" viewBox="0 0 40 40" aria-hidden>
      <rect className="afv-ctr" x="1" y="1" width="38" height="38" rx="4" />
      {kind === 'T' && <circle className="thin" cx="20" cy="20" r="16" />}
      {kind === 'ST' && <rect className="thin" x="7" y="7" width="26" height="26" />}
      {kind === 'RST' && <rect className="thick" x="8" y="8" width="24" height="24" />}
      {kind === '1MT' && <path className="thick" d="M8 14V8h6M26 8h6v6M32 26v6h-6M14 32H8v-6" />}
      <text x="20" y={kind === 'NT' ? 24 : 24.5} textAnchor="middle">{kind === 'NT' ? '—' : kind}</text>
    </svg>
  );
}

const TURRET_NAME = Object.fromEntries(D.TURRET_TYPES.map((ty) => [ty.kind, ty.name] as const));
const SIZE_NAME = {
  veryLarge: 'charts.afvRead.sizeVeryLarge',
  large: 'charts.afvRead.sizeLarge',
  normal: 'charts.afvRead.sizeNormal',
  small: 'charts.afvRead.sizeSmall',
  verySmall: 'charts.afvRead.sizeVerySmall',
} as const satisfies Record<VehicleDef['targetSize'], MessageKey>;
const AMMO_NAME = {
  HE: 'charts.afvRead.ammoHe',
  AP: 'charts.afvRead.ammoAp',
  HEAT: 'charts.afvRead.ammoHeat',
  APCR: 'charts.afvRead.ammoApcr',
  APDS: 'charts.afvRead.ammoApds',
  SMOKE: 'charts.afvRead.ammoSmoke',
  WP: 'charts.afvRead.ammoWp',
} as const satisfies Record<SpecialAmmoDef['kind'], MessageKey>;
const PRESSURE_NAME = { low: 'charts.afvRead.pressureLow', normal: 'charts.afvRead.pressureNormal', high: 'charts.afvRead.pressureHigh' } as const satisfies Record<VehicleDef['groundPressure'], MessageKey>;
const ammoSteps = (a: SpecialAmmoDef) => {
  const steps = a.steps.map((s) => (s.from ? t('charts.afvRead.ammoFrom', { n: s.n, date: `${s.from.month ? `${s.from.month}/` : ''}${String(s.from.year).slice(2)}` }) : String(s.n))).join(', ');
  return a.theater ? t('charts.afvRead.ammoTheater', { steps, theater: a.theater }) : steps;
};
const mgFp = (n?: number) => (n === undefined ? '–' : String(n));

/** One vehicle read area by area, from the engine's own counter data. Each area's facts are joined with " · ". */
function decode(v: VehicleDef): [number, string, string][] {
  const ma = v.ma;
  const rows: [number, string, string][] = [];
  rows.push([1, t('charts.afvRead.groundPressure'), [t(PRESSURE_NAME[v.groundPressure]), ...(v.unitId ? [t('charts.afvRead.identifier', { id: v.unitId })] : [])].join(' · ')]);
  const move = [t(v.tracked ? 'charts.afvRead.mpTracked' : 'charts.afvRead.mpArmoredCar', { mp: v.mp }), ...(v.redMp ? [t('charts.afvRead.redMp')] : [])].join(' · ');
  rows.push([2, t('charts.afvRead.movement'), v.stallOn11 ? t('charts.afvRead.stalls', { text: move }) : move]);
  const { hull, turret } = v.af;
  const tdiff = v.turret !== 'NT' && (turret.front !== hull.front || turret.side !== hull.side);
  const superior = turret.front > hull.front || turret.side > hull.side;
  rows.push([
    3,
    t('charts.afvRead.armor'),
    [
      t('charts.afvRead.hull', { front: hull.front, side: hull.side }),
      ...(tdiff ? [t(superior ? 'charts.afvRead.turretSuperior' : 'charts.afvRead.turretInferior', { front: turret.front, side: turret.side })] : []),
      t(SIZE_NAME[v.targetSize]),
      ...(v.openTopped ? [t('charts.afvRead.openTopped')] : []),
    ].join(' · '),
  ]);
  if (ma) {
    const b = ma.b === undefined ? t('charts.afvRead.b12NonePrinted') : `B${ma.b}`;
    rows.push([4, t('charts.afvRead.maBreakdown'), ma.lowAmmo ? `${b} · ${t('charts.afvRead.lowAmmo')}` : b]);
    rows.push([5, t('charts.afvRead.maRof'), ma.rof ? String(ma.rof) : v.maMg?.rof ? String(v.maMg.rof) : t('charts.afvRead.rofNone')]);
    const ammo = t(ma.ammo.he && ma.ammo.ap ? 'charts.afvRead.heAndAp' : ma.ammo.he ? 'charts.afvRead.heOnly' : ma.ammo.ap ? 'charts.afvRead.apOnly' : 'charts.afvRead.noHeOrAp');
    const special = ma.specialAmmo?.map((a) => t('charts.afvRead.specialAmmo', { ammo: t(AMMO_NAME[a.kind]), steps: ammoSteps(a) })).join(' · ');
    const gun = `${ma.caliber}${ma.barrel ?? ''} ${ma.type}`;
    const vel = ma.barrel === 'L' ? t('charts.afvRead.highVelocity', { gun }) : ma.barrel === 'LL' ? t('charts.afvRead.veryHighVelocity', { gun }) : ma.barrel === '*' ? t('charts.afvRead.lowVelocity', { gun }) : gun;
    rows.push([
      6,
      t('charts.afvRead.mainArmament'),
      v.maMg
        ? t('charts.afvRead.mgIsMa', { mg: v.maMg.mg.toUpperCase() })
        : [vel, ammo, ...(ma.ife ? [t('charts.afvRead.ife', { ife: ma.ife })] : []), ...(ma.noIntensive ? [t('charts.afvRead.noIntensive')] : []), ...(special ? [special] : [])].join(' · '),
    ]);
  } else rows.push([6, t('charts.afvRead.mainArmament'), t('charts.afvRead.maNone')]);
  const mg = v.mg;
  rows.push([
    7,
    t('charts.afvRead.machineGuns'),
    [
      `${mgFp(mg.bmg)}/${mgFp(mg.cmg)}${mg.aamg !== undefined ? `/${mg.aamg}` : ''}`,
      ...(mg.bmgFixed ? [t('charts.afvRead.bmgFixed')] : []),
      ...(mg.rmg !== undefined ? [mg.rmgClock !== undefined ? t('charts.afvRead.rearMgClock', { fp: mg.rmg, clock: mg.rmgClock }) : t('charts.afvRead.rearMg', { fp: mg.rmg })] : []),
    ].join(' · '),
  ]);
  const turretName = TURRET_NAME[v.turret];
  rows.push([8, t('charts.afvRead.turret'), turretName ? t(turretName) : v.turret]);
  return rows;
}

function AfvSection({ nationalities }: { nationalities?: string[] }) {
  const [focus, setFocus] = useState<number | null>(null);
  const vehicles = useMemo(() => Object.values(COUNTERS).filter((d): d is VehicleDef => d.kind === 'vehicle'), []);
  const nations = useMemo(() => [...new Set(vehicles.map((v) => v.nationality))], [vehicles]);
  const [nation, setNation] = useState(() => nationalities?.find((n) => nations.includes(n)) ?? nations[0]!);
  const list = vehicles.filter((v) => v.nationality === nation);
  const [pick, setPick] = useState<string | null>(null);
  const picked = list.find((v) => v.id === pick) ?? list[0];
  const img = picked && counterImage(picked.id, false);
  const hover = (n: number) => ({ onMouseEnter: () => setFocus(n), onMouseLeave: () => setFocus(null) });
  return (
    <div className="ch-grid">
      <Card title={t('charts.afv.anatomyTitle')} refs="ASLRB D1 · SK4 1.2.7" wide>
        <div className="afv-anatomy">
          <AfvDiagram focus={focus} setFocus={setFocus} />
          <ol className="afv-index">
            {D.AFV_KEYS.map((k) => (
              <li key={k.n} className={focus === k.n ? 'on' : ''} {...hover(k.n)}>
                <span className="afv-n">{k.n}</span>
                <span className="afv-index-title">{t(k.title)}</span>
                <span className="afv-index-ex">
                  {k.example.m.map((m, i) => (
                    <AfvMark key={i} m={m} />
                  ))}
                  <span>{t(k.example.text)}</span>
                </span>
              </li>
            ))}
            <li className={focus === 8 ? 'on' : ''} {...hover(8)}>
              <span className="afv-n">8</span>
              <span className="afv-index-title">{t('charts.afv.turretTraverse')}</span>
              <span className="afv-index-ex">
                <span>{t('charts.afv.turretTraverseExample')}</span>
              </span>
            </li>
          </ol>
        </div>
        <p className="ch-foot">{t('charts.afv.foot')}</p>
      </Card>
      <div className="afv-keys">
        {D.AFV_KEYS.map((k) => (
          <section key={k.n} className={`ch-card afv-key ${focus === k.n ? 'on' : ''}`} {...hover(k.n)}>
            <header>
              <h3>
                <span className="afv-n">{k.n}</span>
                {t(k.title)}
              </h3>
              {k.ref && <span className="ch-ref">{k.ref}</span>}
            </header>
            {k.n === 7 && <MgArcs />}
            <p className="afv-example">
              {k.example.m.map((m, i) => (
                <AfvMark key={i} m={m} />
              ))}
              <span>{t(k.example.text)}</span>
            </p>
            <table className="ch-drm afv-rows">
              <tbody>
                {k.rows.map((r, i) => (
                  <tr key={i}>
                    <td className="v">
                      {r.m.map((m, j) => (
                        <AfvMark key={j} m={m} />
                      ))}
                    </td>
                    <td className="l">{t(r.label)}</td>
                    <td className="r">{r.ref}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {k.notes && <Bullets items={k.notes.map((text) => ({ text }))} />}
          </section>
        ))}
        <section className={`ch-card afv-key ${focus === 8 ? 'on' : ''}`} {...hover(8)}>
          <header>
            <h3>
              <span className="afv-n">8</span>
              {t('charts.afv.turretTraverse')}
            </h3>
            <span className="ch-ref">SK4 7.2</span>
          </header>
          <ul className="afv-turrets">
            {D.TURRET_TYPES.map((ty) => (
              <li key={ty.kind}>
                <TurretGlyph kind={ty.kind} />
                <div>
                  <b>{t(ty.name)}</b>
                  <span className="ch-ref inline">{ty.ref}</span>
                  {ty.text && <span className="note">{t(ty.text)}</span>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <Card title={t('charts.afvRead.title')} refs={t('charts.afvRead.source')} wide>
        <div className="ch-seg" role="tablist" aria-label={t('charts.common.nationality')}>
          {nations.map((n) => (
            <button key={n} role="tab" aria-selected={n === nation} className={`side-${n} ${n === nation ? 'on' : ''}`} onClick={() => { setNation(n); setPick(null); }}>
              {NATION[n] ?? n}
            </button>
          ))}
        </div>
        <div className="afv-read">
          <div className="afv-pick" role="listbox" aria-label={t('charts.afvRead.vehicle')}>
            {list.map((v) => (
              <button key={v.id} role="option" aria-selected={v.id === picked?.id} className={v.id === picked?.id ? 'on' : ''} onClick={() => setPick(v.id)}>
                {v.name}
              </button>
            ))}
          </div>
          {picked && (
            <div className={`afv-decoded side-${picked.nationality}`}>
              {img && <img src={img} alt={picked.name} className="afv-read-img" />}
              <table className="ch-drm">
                <tbody>
                  {decode(picked).map(([n, k, text]) => (
                    <tr key={n} className={focus === n ? 'on' : ''} {...hover(n)}>
                      <td className="v">
                        <span className="afv-n">{n}</span>
                      </td>
                      <td className="l">
                        <b>{k}</b> {text}
                      </td>
                    </tr>
                  ))}
                  {picked.smoke?.length ? (
                    <tr>
                      <td className="v" />
                      <td className="l">
                        <b>{t('charts.afvRead.smokeDispensers')}</b> {picked.smoke.map(smokeDispenserLabel).join(', ')}
                      </td>
                    </tr>
                  ) : null}
                  {picked.note !== undefined && (
                    <tr>
                      <td className="v" />
                      <td className="l">
                        <b>{t('charts.afvRead.vehicleNote')}</b> {picked.note}
                        {picked.cs !== undefined && ` · ${t('charts.afvRead.crewSurvival', { cs: picked.cs })}`}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------------------------ Sequence of Play

function SequenceSection({ fullAsl }: { fullAsl: boolean }) {
  return (
    <>
      <ol className="ch-seq">
        {D.SEQUENCE.map((p) => (
          <li key={p.abbr}>
            <div className="ch-seq-head">
              <span className="abbr">{p.abbrText ? t(p.abbrText) : p.abbr}</span>
              <span className="name">{t(p.name)}</span>
              <span className="who">{t(p.who)}</span>
              {p.ref && <span className="ch-ref">{p.ref}</span>}
            </div>
            <Bullets items={p.steps} />
          </li>
        ))}
      </ol>
      {fullAsl && (
        <div className="ch-grid">
          <Card title={t('charts.victoryPoints.title')} refs="ASLRB A26.21–A26.23">
            <Bullets items={D.VICTORY_POINTS} />
          </Card>
        </div>
      )}
    </>
  );
}
