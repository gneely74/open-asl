import { useEffect, useRef } from 'react';
import { SS_WIDTHS } from '@asl/platform';
import { Icon, SPEEDS, Timeline } from '../match/ReplayBoard';
import { nextTurnStep, prevTurnStep } from '../match/replayTimeline';
import type { SsCommand, SsControlsState, SsTool } from './bridge';
import { SHOT_MODES } from './checks';
import { t, type MessageKey } from '../i18n';

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

const TOOLS = [
  { tool: 'look', label: 'superSpectator.ssControls.toolLook', key: '1', hint: 'superSpectator.ssControls.hintLook' },
  { tool: 'ping', label: 'superSpectator.ssControls.toolPing', key: '2', hint: 'superSpectator.ssControls.hintPing' },
  { tool: 'draw', label: 'superSpectator.ssControls.toolDraw', key: '3', hint: 'superSpectator.ssControls.hintDraw' },
  { tool: 'los', label: 'superSpectator.ssControls.toolLos', key: '4', hint: 'superSpectator.ssControls.hintLos' },
  { tool: 'shot', label: 'superSpectator.ssControls.toolShot', key: '5', hint: 'superSpectator.ssControls.hintShot' },
  { tool: 'move', label: 'superSpectator.ssControls.toolMove', key: '6', hint: 'superSpectator.ssControls.hintMove' },
] as const satisfies readonly { tool: SsTool; label: MessageKey; key: string; hint: MessageKey }[];

const hexName = (h: string) => h.replace(/^[a-z]+/, '');

/**
 * A commentator's controls, in large type: the position (live, or any step of the recording), whose hidden information
 * is shown, the map tools and the ink. The same panel is docked beside the board or popped out into its own window,
 * so the stream can show the board alone.
 */
export function SsControls({ state, send, onPopOut, docked }: { state: SsControlsState; send(c: SsCommand): void; onPopOut?(): void; docked: boolean }) {
  const { step, last, marks } = state;
  const seek = (to: number) => send({ type: 'seek', step: Math.max(0, Math.min(last, to)) });
  // The timeline waits while the board is virtual.
  const held = !!state.virtual;
  // A hex clicked with the Move tool lists its counters at the foot of the controls: bring the list into view.
  const moveList = useRef<HTMLElement>(null);
  const pickedHex = state.tool === 'move' ? (state.picked?.hex ?? null) : null;
  const toolHint = TOOLS.find((tl) => tl.tool === state.tool)?.hint;
  useEffect(() => {
    if (pickedHex) moveList.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [pickedHex]);
  return (
    <div className={`ss-controls${docked ? ' docked' : ''}`} aria-label={t('superSpectator.ssControls.label')}>
      <header className="ss-head">
        <span className="ss-kicker">{t('superSpectator.ssControls.kicker')}</span>
        <b className="ss-title">{state.title}</b>
        <div className="ss-members">
          {state.members.map((m) => (
            <span key={m.uid} className="ss-member" style={{ ['--c' as string]: hex(m.color) }}>{m.name}</span>
          ))}
        </div>
        {onPopOut && <button className="ss-btn ghost" onClick={onPopOut} title={t('superSpectator.ssControls.popOutTitle')}>{t('superSpectator.ssControls.popOut')}</button>}
      </header>
      {state.error && <p className="ss-error">{state.error}</p>}

      <section className={`ss-section${state.virtual ? ' ss-virtual' : ''}`}>
        <h3>{t('superSpectator.ssControls.board')}</h3>
        {state.virtual ? (
          <>
            <p className="ss-alert">
              {t('superSpectator.ssControls.virtual', { count: state.virtual.changes, base: state.virtual.base })}
              {state.virtual.behind > 0 ? ` · ${t('superSpectator.ssControls.gameOn', { count: state.virtual.behind })}` : ''}
            </p>
            <button className="ss-btn ss-snap" onClick={() => send({ type: 'snapBack' })}>
              {state.live ? t('superSpectator.ssControls.snapBackLive') : t('superSpectator.ssControls.snapBackGame')}
            </button>
          </>
        ) : (
          <p className="ss-hint">{state.delay ? t('superSpectator.ssControls.realGameHeld') : state.following && state.live ? t('superSpectator.ssControls.realGameLive') : t('superSpectator.ssControls.realGame')}</p>
        )}
      </section>

      <section className="ss-section">
        <h3>{t('superSpectator.ssControls.position')}</h3>
        <div className="ss-where">
          <b>{state.where}</b>
          <span>{t('superSpectator.ssControls.stepOf', { step, last })}</span>
        </div>
        {state.delay && <p className="ss-hint ss-delay-hint">{state.delay}</p>}
        <div className="ss-row">
          <button className="ss-btn" onClick={() => seek(0)} disabled={held || step === 0} aria-label={t('superSpectator.ssControls.start')}><Icon d="M6 5v14M19 5 9 12l10 7z" /></button>
          <button className="ss-btn" onClick={() => seek(prevTurnStep(marks, step))} disabled={held || step === 0} aria-label={t('superSpectator.ssControls.prevTurn')}>«</button>
          <button className="ss-btn" onClick={() => seek(step - 1)} disabled={held || step === 0} aria-label={t('superSpectator.ssControls.stepBack')}>‹</button>
          <button className="ss-btn" onClick={() => seek(step + 1)} disabled={held || step >= last} aria-label={t('superSpectator.ssControls.stepForward')}>›</button>
          <button className="ss-btn" onClick={() => seek(nextTurnStep(marks, step, last))} disabled={held || step >= last} aria-label={t('superSpectator.ssControls.nextTurn')}>»</button>
          <button className={`ss-btn ss-live${state.following ? ' on' : ''}`} onClick={() => send({ type: 'follow' })} disabled={held || state.following} title={state.delay ? t('superSpectator.ssControls.followLatestTitle') : state.live ? t('superSpectator.ssControls.followLiveTitle') : t('superSpectator.ssControls.followEndTitle')}>
            {state.delay ? t('superSpectator.ssControls.followLatest') : state.live ? t('superSpectator.ssControls.backToLive') : t('superSpectator.ssControls.toTheEnd')}
          </button>
        </div>
        <div className="ss-row" role="group" aria-label={t('superSpectator.ssControls.autoplay')}>
          <button
            className={`ss-btn ss-play${state.playing ? ' on' : ''}`}
            onClick={() => send({ type: 'play' })}
            disabled={!state.playing && (held || (state.following && state.live))}
            aria-label={state.playing ? t('superSpectator.ssControls.pause') : t('superSpectator.ssControls.play')}
            title={held ? t('superSpectator.ssControls.playHeldTitle') : state.following && state.live ? t('superSpectator.ssControls.playLiveTitle') : t('superSpectator.ssControls.playTitle')}
          >
            {state.playing ? (
              <>
                <Icon d="M8 5v14M16 5v14" /> {t('superSpectator.ssControls.pause')}
              </>
            ) : (
              <>
                <Icon d="M7 5l12 7-12 7z" /> {t('superSpectator.ssControls.play')}
              </>
            )}
          </button>
          {SPEEDS.map((sp, i) => (
            <button key={sp.label} className={`ss-btn small${state.speed === i ? ' on' : ''}`} aria-pressed={state.speed === i} onClick={() => send({ type: 'speed', speed: i })}>
              {sp.label}
            </button>
          ))}
          {state.playing && <span className="ss-hint">{state.driver === 'you' ? t('superSpectator.ssControls.playedByYou') : state.driver === 'gone' ? t('superSpectator.ssControls.playedByGone') : t('superSpectator.ssControls.playedBy', { name: state.driver?.name ?? '' })}</span>}
        </div>
        {held ? <p className="ss-hint">{t('superSpectator.ssControls.snapBackToMove')}</p> : <Timeline step={step} last={last} marks={marks} onJump={seek} sideName={(s) => state.sides.find((x) => x.side === s)?.name ?? s} />}
      </section>

      <section className="ss-section">
        <h3>{t('superSpectator.ssControls.hiddenInfo')}</h3>
        {state.sides.map(({ side, name }) => (
          <label key={side} className="ss-toggle">
            <input type="checkbox" checked={!!state.show[side]} onChange={(e) => send({ type: 'show', side, on: e.target.checked })} />
            <span>{t('superSpectator.ssControls.showHidden', { side: name })}</span>
          </label>
        ))}
      </section>

      <section className="ss-section">
        <h3>{t('superSpectator.ssControls.tools')}</h3>
        <div className="ss-row" role="group" aria-label={t('superSpectator.ssControls.mapTool')}>
          {TOOLS.map((tl) => (
            <button key={tl.tool} className={`ss-btn${state.tool === tl.tool ? ' on' : ''}`} aria-pressed={state.tool === tl.tool} onClick={() => send({ type: 'tool', tool: tl.tool })} title={`${t(tl.hint)} (${tl.key})`}>
              {t(tl.label)}
            </button>
          ))}
        </div>
        <p className="ss-hint">{toolHint && t(toolHint)}</p>
        <div className="ss-row" role="group" aria-label={t('superSpectator.ssControls.lineWidth')}>
          {SS_WIDTHS.map((w, i) => (
            <button key={w} className={`ss-btn ss-width${state.width === i ? ' on' : ''}`} aria-pressed={state.width === i} aria-label={t('superSpectator.ssControls.lineWidthOf', { width: w })} onClick={() => send({ type: 'width', width: i })}>
              <span style={{ width: w + 4, height: w + 4, background: hex(state.color) }} />
            </button>
          ))}
          <button className="ss-btn danger" onClick={() => send({ type: 'erase' })}>{t('superSpectator.ssControls.eraseAll')}</button>
        </div>
      </section>

      {state.tool === 'move' && (
        <section className="ss-section" ref={moveList}>
          <h3>{t('superSpectator.ssControls.move')}</h3>
          {state.carrying.length > 0 ? (
            <div className="ss-row">
              <p className="ss-alert">{t('superSpectator.ssControls.putDown', { count: state.carrying.length })}</p>
              <button className="ss-btn ghost" onClick={() => send({ type: 'carry', ids: [] })}>{t('superSpectator.ssControls.cancel')}</button>
            </div>
          ) : !state.picked ? (
            <p className="ss-hint">{t('superSpectator.ssControls.listCounters')}</p>
          ) : state.picked.pieces.length === 0 ? (
            <p className="ss-hint">{t('superSpectator.ssControls.nothingIn', { hex: hexName(state.picked.hex) })}</p>
          ) : (
            <>
              <div className="ss-row">
                <b className="ss-where">{hexName(state.picked.hex)}</b>
                <button className="ss-btn small" onClick={() => send({ type: 'carry', ids: state.picked!.pieces.filter((p) => !p.held).map((p) => p.id) })}>{t('superSpectator.ssControls.moveStack')}</button>
                <button className="ss-btn small danger" onClick={() => send({ type: 'remove', ids: state.picked!.pieces.filter((p) => !p.held).map((p) => p.id) })}>{t('superSpectator.ssControls.removeStack')}</button>
              </div>
              <div className="ss-firers">
                {state.picked.pieces.map((p) => (
                  <div key={p.id} className="ss-row ss-piece">
                    <span>{p.held ? `↳ ${p.label}` : p.label}</span>
                    <button className="ss-btn small" onClick={() => send({ type: 'carry', ids: [p.id] })}>{t('superSpectator.ssControls.movePiece')}</button>
                    <button className="ss-btn small danger" onClick={() => send({ type: 'remove', ids: [p.id] })}>{t('superSpectator.ssControls.removePiece')}</button>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      )}
      {state.check?.kind === 'shot' && <ShotPanel state={state} send={send} />}
      {state.check?.kind === 'los' && (
        <section className="ss-section">
          <h3>{t('superSpectator.ssControls.lineOfSight')}</h3>
          <div className="ss-row">
            <span className="ss-where">
              <b>{state.check.to ? `${hexName(state.check.from)} → ${hexName(state.check.to)}` : t('superSpectator.ssControls.losFrom', { hex: hexName(state.check.from) })}</b>
            </span>
            <button className="ss-btn ghost" onClick={() => send({ type: 'clearCheck' })}>{t('superSpectator.ssControls.clear')}</button>
          </div>
        </section>
      )}

      <section className="ss-section">
        <h3>{t('superSpectator.ssControls.dangerMap')}</h3>
        <div className="ss-row" role="group" aria-label={t('superSpectator.ssControls.dangerMap')}>
          {state.sides.map(({ side, name }) => (
            <button key={side} className={`ss-btn${state.heat?.side === side ? ' on' : ''}`} aria-pressed={state.heat?.side === side} onClick={() => send({ type: 'heat', side })}>
              {t('superSpectator.ssControls.dangerTo', { side: name })}
            </button>
          ))}
        </div>
        {state.heat ? (
          <>
            <div className="ss-row" role="group" aria-label={t('superSpectator.ssControls.dangerFire')}>
              {(
                [
                  ['prep', t('superSpectator.ssControls.prepDefensive')],
                  ['advancing', t('superSpectator.ssControls.advancing')],
                ] as const
              ).map(([m, label]) => (
                <button key={m} className={`ss-btn small${(state.heat!.mode === 'first' ? 'prep' : state.heat!.mode) === m ? ' on' : ''}`} onClick={() => send({ type: 'heat', mode: m })}>
                  {label}
                </button>
              ))}
            </div>
            <div className="ss-row" role="group" aria-label={t('superSpectator.ssControls.dangerShows')}>
              {(
                [
                  ['break', t('superSpectator.ssControls.breakChance')],
                  ['fp', t('superSpectator.ssControls.rawFp')],
                ] as const
              ).map(([m, label]) => (
                <button key={m} className={`ss-btn small${(state.heat!.measure ?? 'break') === m ? ' on' : ''}`} aria-pressed={(state.heat!.measure ?? 'break') === m} onClick={() => send({ type: 'heat', measure: m })}>
                  {label}
                </button>
              ))}
            </div>
            <label className="ss-toggle">
              <input type="checkbox" checked={state.heat.sw} onChange={(e) => send({ type: 'heat', sw: e.target.checked })} />
              <span>{t('superSpectator.ssControls.includeSw')}</span>
            </label>
            {state.heatProgress < 1 && <p className="ss-hint">{t('superSpectator.ssControls.workingOut', { percent: Math.round(state.heatProgress * 100) })}</p>}
          </>
        ) : (
          <p className="ss-hint">{t('superSpectator.ssControls.dangerHint')}</p>
        )}
      </section>

      <section className="ss-section">
        <h3>{t('superSpectator.ssControls.view')}</h3>
        <label className="ss-toggle">
          <input type="checkbox" checked={state.hideUnits} onChange={(e) => send({ type: 'hideUnits', on: e.target.checked })} />
          <span>{t('superSpectator.ssControls.hideUnits')}</span>
        </label>
        <label className="ss-toggle">
          <input type="checkbox" checked={state.hideMarkers} onChange={(e) => send({ type: 'hideMarkers', on: e.target.checked })} />
          <span>{t('superSpectator.ssControls.hideMarkers')}</span>
        </label>
      </section>
    </div>
  );
}

/** The shot being checked: its fire mode, how the target is taken, and which pieces in the firing hexes take part. */
function ShotPanel({ state, send }: { state: SsControlsState; send(c: SsCommand): void }) {
  const check = state.check;
  if (check?.kind !== 'shot') return null;
  return (
    <section className="ss-section">
      <h3>{t('superSpectator.ssControls.shot')}</h3>
      <div className="ss-row">
        <span className="ss-where">
          <b>
            {check.target ? `${check.firers.map(hexName).join(' + ')} → ${hexName(check.target)}` : t('superSpectator.ssControls.pickTarget', { firers: check.firers.map(hexName).join(' + ') })}
          </b>
        </span>
        <button className="ss-btn ghost" onClick={() => send({ type: 'clearCheck' })}>{t('superSpectator.ssControls.clear')}</button>
      </div>
      <div className="ss-row" role="group" aria-label={t('superSpectator.ssControls.fireMode')}>
        {SHOT_MODES.map((m) => (
          <button key={m.mode} className={`ss-btn small${check.mode === m.mode ? ' on' : ''}`} aria-pressed={check.mode === m.mode} onClick={() => send({ type: 'shot', mode: m.mode })}>
            {t(m.label)}
          </button>
        ))}
      </div>
      <label className="ss-toggle">
        <input type="checkbox" checked={check.areaFire} onChange={(e) => send({ type: 'shot', areaFire: e.target.checked })} />
        <span>{t('superSpectator.ssControls.areaFire')}</span>
      </label>
      <div className="ss-row" role="group" aria-label={t('superSpectator.ssControls.targetMoving')}>
        {(
          [
            ['none', t('superSpectator.ssControls.targetStill')],
            ['moving', t('superSpectator.ssControls.targetMoving')],
            ['assault', t('superSpectator.ssControls.assault')],
          ] as const
        ).map(([m, label]) => (
          <button key={m} className={`ss-btn small${check.moving === m ? ' on' : ''}`} aria-pressed={check.moving === m} onClick={() => send({ type: 'shot', moving: m })}>
            {label}
          </button>
        ))}
      </div>
      {state.firers.some((f) => f.role === 'ordnance' && !f.out) && (
        <div className="ss-row" role="group" aria-label={t('superSpectator.ssControls.toHitCheck')}>
          <button className={`ss-btn small${!check.weapon ? ' on' : ''}`} aria-pressed={!check.weapon} onClick={() => send({ type: 'shot', weapon: null })}>
            {t('superSpectator.ssControls.iftAttack')}
          </button>
          {state.firers
            .filter((f) => f.role === 'ordnance' && !f.out)
            .map((f) => (
              <button key={f.id} className={`ss-btn small${check.weapon === f.id ? ' on' : ''}`} aria-pressed={check.weapon === f.id} onClick={() => send({ type: 'shot', weapon: f.id })}>
                {t('superSpectator.ssControls.toHit', { weapon: f.label })}
              </button>
            ))}
        </div>
      )}
      {state.firers.length > 0 && !check.weapon && (
        <div className="ss-firers">
          {state.firers.filter((f) => f.role !== 'ordnance').map((f) => (
            <label key={f.id} className={`ss-toggle${f.out ? ' out' : ''}`} title={f.out}>
              <input type="checkbox" disabled={!!f.out} checked={!f.out && !check.exclude.includes(f.id)} onChange={(e) => send({ type: 'shotExclude', id: f.id, out: !e.target.checked })} />
              <span>
                {f.role === 'leader' ? t('superSpectator.ssControls.directs', { unit: f.label }) : f.role === 'sw' ? `↳ ${f.label}` : f.label}
                {f.out ? ` (${f.out})` : ''}
              </span>
            </label>
          ))}
        </div>
      )}
    </section>
  );
}
