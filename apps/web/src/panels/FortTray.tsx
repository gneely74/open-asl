import type { ReactElement } from 'react';
import type { QueryEnv, SideId } from '@asl/engine';
import { fortKindName, fortPools, type FortPlacement, type FortificationsParams, type MineFactors, type PillboxFactors } from '@asl/rules';
import { markerImage } from '../game/assets';
import { hexNamer } from '../game/describe';
import { t } from '../i18n';

/** What a tray tile puts down when a hex is clicked: the kind and, where the tile chooses it, the size or strength. */
export type FortSpec = Pick<FortPlacement, 'kind' | 'capacity' | 'pillbox' | 'mines'>;

/** The marker key of a counter's art (`assets.json`), as the board and the tray draw it. */
export function fortMarker(c: Pick<FortPlacement, 'kind' | 'capacity' | 'pillbox' | 'mines'>, revealedStrength = true): string {
  switch (c.kind) {
    case 'foxhole':
      return `Foxhole${c.capacity ?? 1}S`;
    case 'trench':
      return 'Trench';
    case 'ditch':
      return 'ATditch';
    case 'wire':
      return 'Wire';
    case 'roadblock':
      return 'Roadblock';
    case 'pillbox':
      return `Pillbox${c.pillbox?.capacity ?? 1}${c.pillbox?.ca ?? 3}${c.pillbox?.nca ?? 5}`;
    case 'mines': {
      const m = c.mines ?? {};
      if (!revealedStrength || (!m.ap && !m.at && !m.dummy)) return 'Mine';
      if (m.dummy) return 'MineD';
      if (m.ap) return `MineAP${String(m.ap).padStart(2, '0')}`;
      return `MineAT${m.at ?? 1}`;
    }
  }
}

interface Props {
  env: QueryEnv;
  side: SideId;
  params: FortificationsParams;
  /** The counters placed in this draft, in order. */
  placed: FortPlacement[];
  /** Counters already sent to the engine (a setup resumed): shown placed, nothing to take back. */
  locked: boolean;
  picked: FortSpec | null;
  onPick(spec: FortSpec | null): void;
  onUnplace(index: number): void;
  /** Change a placed foxhole's size or a minefield's factors. */
  onChange(index: number, patch: Partial<FortPlacement>): void;
  /** The Known belt tool (ASLRB B28.46): null when off; its first hex, then its second when a zigzag is to be chosen. */
  belt?: { from?: string; to?: string } | null;
  onBelt?(): void;
  onGrain?(grain: 'alt-left' | 'alt-right'): void;
}

const AP: MineFactors['ap'][] = [6, 8, 12];
const AT: NonNullable<MineFactors['at']>[] = [1, 2, 3, 4, 5];
const pillKey = (p: PillboxFactors) => `${p.capacity}+${p.ca}+${p.nca}`;

/**
 * The fortification counters a special rule gives the side, as tiles under the unit tray (full ASL A12.33, B26–B30):
 * click a tile then a hex. Each tile shows what its pool has left; a foxhole tile chooses its size, the mine tiles
 * their strength (A-P 6/8/12, or A-T factors by exchange). Placed counters are listed with their hex, hidden or open,
 * and can be taken back. Hidden or open, a roadblock's hexside and a pillbox's arc are set on the map (the hex wheel).
 */
export function FortTray({ env, side, params, placed, locked, picked, onPick, onUnplace, onChange, belt, onBelt, onGrain }: Props) {
  const hexLabel = hexNamer(env);
  const left = fortPools(env, side, placed);
  const pick = (spec: FortSpec) => onPick(picked && JSON.stringify(picked) === JSON.stringify(spec) ? null : spec);
  const same = (spec: FortSpec) => !!picked && JSON.stringify(picked) === JSON.stringify(spec);
  const tile = (spec: FortSpec, count: string, title: string, disabled: boolean, key: string) => (
    <button key={key} className={`tray-counter fort-tile ${same(spec) ? 'picked' : ''} ${disabled ? 'spent' : ''}`} title={title} disabled={disabled || locked} onClick={() => pick(spec)}>
      <img src={markerImage(fortMarker(spec)) ?? ''} alt={fortKindName(spec)} draggable={false} />
      <span className="tray-hex static">{count}</span>
    </button>
  );
  const tiles: ReactElement[] = [];
  if (params.foxholes) {
    const cap = Math.min(3, Math.max(1, left.foxholes)) as 1 | 2 | 3;
    const chosen = (picked?.kind === 'foxhole' ? picked.capacity : undefined) ?? cap;
    tiles.push(tile({ kind: 'foxhole', capacity: Math.min(chosen, Math.max(1, left.foxholes)) as 1 | 2 | 3 }, t('panels.fortTray.squads', { n: left.foxholes }), t('panels.fortTray.foxholes', { left: left.foxholes, total: params.foxholes }), left.foxholes <= 0, 'fox'));
  }
  if (params.trenches) tiles.push(tile({ kind: 'trench' }, `${left.trenches}`, t('panels.fortTray.trenches', { left: left.trenches, total: params.trenches }), left.trenches <= 0, 'trench'));
  if (params.ditch) tiles.push(tile({ kind: 'ditch' }, `${left.ditch}`, t('panels.fortTray.ditch', { left: left.ditch, total: params.ditch }), left.ditch <= 0, 'ditch'));
  if (params.wire) tiles.push(tile({ kind: 'wire' }, `${left.wire}`, t('panels.fortTray.wire', { left: left.wire, total: params.wire }), left.wire <= 0, 'wire'));
  if (params.mines?.factors) {
    const ap = [...AP].reverse().find((a) => a! <= left.factors) ?? 6;
    tiles.push(tile({ kind: 'mines', mines: { ap: (picked?.kind === 'mines' && !picked.mines?.known && picked.mines?.ap && picked.mines.ap <= left.factors ? picked.mines.ap : ap) as 6 | 8 | 12 } }, t('panels.fortTray.factors', { n: left.factors }), t(left.at ? 'panels.fortTray.apMinesOrAt' : 'panels.fortTray.apMines', { left: left.factors, total: params.mines.factors }), left.factors < (left.at ? 3 : 6), 'ap'));
  }
  if (params.mines?.known) tiles.push(tile({ kind: 'mines', mines: { ap: ([...AP].reverse().find((a) => a! <= left.known) ?? 6) as 6 | 8 | 12, known: true } }, t('panels.fortTray.knownCount', { n: left.known }), t('panels.fortTray.known', { left: left.known, total: params.mines.known }), left.known < 6, 'known'));
  // B28.47: with no Dummy allotted, one free Dummy for every 24 Known minefield factors set up.
  const freeDummies = !params.mines?.dummies && !!params.mines?.known;
  if (left.dummies > 0 || params.mines?.dummies || freeDummies)
    tiles.push(tile({ kind: 'mines', mines: { known: true, dummy: true } }, `${left.dummies}`, t(freeDummies ? 'panels.fortTray.dummiesFree' : 'panels.fortTray.dummies', { left: left.dummies }), left.dummies <= 0, 'dummy'));
  if (params.roadblocks) tiles.push(tile({ kind: 'roadblock' }, `${left.roadblocks}`, t('panels.fortTray.roadblocks', { left: left.roadblocks, total: params.roadblocks }), left.roadblocks <= 0, 'rb'));
  for (const pb of [...new Map((params.pillboxes ?? []).map((p) => [pillKey(p), p])).values()]) {
    const n = left.pillboxes.filter((x) => pillKey(x) === pillKey(pb)).length;
    tiles.push(tile({ kind: 'pillbox', pillbox: pb }, `${n}`, t('panels.fortTray.pillbox', { pillbox: pillKey(pb), left: n }), n <= 0, `pb-${pillKey(pb)}`));
  }
  return (
    <div className="tray fort-tray">
      <h4>
        {t('panels.fortTray.title')} <span className="muted">{t('panels.fortTray.placedCount', { rule: params.rule ?? t('panels.fortTray.ssr'), placed: placed.length })}</span>
      </h4>
      <p className="muted small">
        {t('panels.fortTray.help')}
      </p>
      <div className="tray-grid">{tiles}</div>
      {params.mines?.known && onBelt && !locked && (
        <div className="belt-tool">
          <button className={belt ? 'on' : ''} onClick={onBelt} title={t('panels.fortTray.beltTitle')}>
            {t('panels.fortTray.belt')}
          </button>
          {belt && !belt.from && <span className="muted small"> {t('panels.fortTray.beltFirst')}</span>}
          {belt?.from && !belt.to && <span className="muted small"> {t('panels.fortTray.beltFrom', { hex: hexLabel(belt.from) })}</span>}
          {belt?.from && belt.to && (
            <span className="small">
              {' '}
              {t('panels.fortTray.zigzag', { from: hexLabel(belt.from), to: hexLabel(belt.to) })}{' '}
              <button onClick={() => onGrain?.('alt-left')}>{t('panels.fortTray.left')}</button> <button onClick={() => onGrain?.('alt-right')}>{t('panels.fortTray.right')}</button>
            </span>
          )}
        </div>
      )}
      {placed.length > 0 && (
        <>
          <div className="small muted">{t('panels.fortTray.placed')}</div>
          <ul className="fort-placed">
            {placed.map((c, i) => (
              <li key={i} className={`fort-row ${c.hidden ? 'hidden' : ''}`}>
                <img src={markerImage(fortMarker(c)) ?? ''} alt="" width={28} height={28} draggable={false} />
                <span className="fort-row-what">
                  {hexLabel(c.hex)} {fortKindName(c)}
                  {c.belt && <span className="muted"> · {t('panels.fortTray.inBelt')}</span>}
                  {c.kind === 'roadblock' && c.hexside === undefined && <span className="amber"> · {t('panels.fortTray.hexsideMissing')}</span>}
                  {c.kind === 'pillbox' && c.ca === undefined && <span className="amber"> · {t('panels.fortTray.arcMissing')}</span>}
                </span>
                {c.kind === 'foxhole' && !locked && (
                  <span className="chooser">
                    {([1, 2, 3] as const).map((cap) => (
                      <button key={cap} className={c.capacity === cap ? 'on' : ''} disabled={left.foxholes + (c.capacity ?? 1) < cap} onClick={() => onChange(i, { capacity: cap })} title={t('panels.fortTray.foxholeSize', { count: cap })}>
                        {cap}S
                      </button>
                    ))}
                  </span>
                )}
                {c.kind === 'mines' && c.belt && !locked && (
                  <span className="chooser" title={t('panels.fortTray.beltMinesTitle', { belt: c.belt })}>
                    <button className={c.mines?.dummy ? 'on' : ''} onClick={() => onChange(i, { mines: { known: true, dummy: true } })} title={t('panels.fortTray.noMinesTitle')}>
                      {t('panels.fortTray.noMines')}
                    </button>
                    {AP.map((ap) => (
                      <button key={ap} className={c.mines?.ap === ap ? 'on' : ''} disabled={left.known + (c.mines?.ap ?? 0) < ap!} onClick={() => onChange(i, { mines: { known: true, ap } })} title={t('panels.fortTray.knownApTitle', { n: ap! })}>
                        {ap}
                      </button>
                    ))}
                  </span>
                )}
                {c.kind === 'mines' && !c.mines?.dummy && !c.belt && !locked && (
                  <span className="chooser">
                    {AP.map((ap) => {
                      const pool = c.mines?.known ? left.known : left.factors;
                      const cost = (c.mines?.known ? 0 : 3 * (c.mines?.at ?? 0)) + ap!;
                      const spent = (c.mines?.ap ?? 0) + (c.mines?.known ? 0 : 3 * (c.mines?.at ?? 0));
                      return (
                        <button key={ap} className={c.mines?.ap === ap ? 'on' : ''} disabled={pool + spent < cost} onClick={() => onChange(i, { mines: { ...c.mines, ap: c.mines?.ap === ap && c.mines?.at ? undefined : ap } })} title={t('panels.fortTray.apTitle', { n: ap! })}>
                          {ap}
                        </button>
                      );
                    })}
                    {left.at && !c.mines?.known &&
                      AT.map((at) => {
                        const spent = (c.mines?.ap ?? 0) + 3 * (c.mines?.at ?? 0);
                        return (
                          <button key={`at${at}`} className={c.mines?.at === at ? 'on' : ''} disabled={left.factors + spent < (c.mines?.ap ?? 0) + 3 * at} onClick={() => onChange(i, { mines: { ...c.mines, at: c.mines?.at === at && c.mines?.ap ? undefined : at } })} title={t('panels.fortTray.atTitle', { count: at })}>
                            {t('panels.fortTray.atButton', { n: at })}
                          </button>
                        );
                      })}
                  </span>
                )}
                <span className={`pill ${c.hidden ? 'on' : ''}`} title={t(c.kind === 'mines' && !c.mines?.known ? 'panels.fortTray.recordedTitle' : c.mines?.known ? 'panels.fortTray.knownTitle' : 'panels.fortTray.hiddenTitle')}>
                  {t(c.hidden ? (c.kind === 'mines' ? 'panels.fortTray.recorded' : 'panels.fortTray.hidden') : 'panels.fortTray.open')}
                </span>
                {!locked && (
                  <span className="tray-hex" role="button" title={t('panels.fortTray.takeBack')} onClick={() => onUnplace(i)}>
                    ×
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
