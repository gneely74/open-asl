import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { playSfx } from '../audio/engine';
import { useAudioSettings, useSampleStatus } from '../audio/useAudio';
import type { FxLevel } from '../fx/settings';
import { setTurretArtwork, useTurretArtwork } from './turretArtwork';
import { setStackCardHold, useStackCardHold } from './stackCardHold';
import { HEX_ROOM_MAX, HEX_ROOM_STEP, setHexRoom, useHexRoom } from './hexRoom';
import { t, type MessageKey } from '../i18n';

const TAB_LABEL = { General: 'settings.tab.general', Visuals: 'settings.tab.visuals' } as const satisfies Record<string, MessageKey>;
const FX_LABEL = { full: 'settings.motion.full', fast: 'settings.motion.fast', off: 'settings.motion.off' } as const satisfies Record<FxLevel, MessageKey>;

interface Props {
  fx: FxLevel;
  onFx(l: FxLevel): void;
  /** Weather drawn over the map (snow, rain, fog). */
  weatherFx: boolean;
  onWeatherFx(on: boolean): void;
  /** The "your call" strip over the board while a decision waits on this player. */
  callStrip: boolean;
  onCallStrip(on: boolean): void;
  /** The stack card that opens beside the pointer when it lingers over a hex. */
  stackCard: boolean;
  onStackCard(on: boolean): void;
  /** The map pans to the other side's moves and fire. */
  followAction: boolean;
  onFollowAction(on: boolean): void;
  /** Settings of this screen alone, shown last (a commentator's switch for the match). */
  extra?: ReactNode;
  onClose(): void;
}

/** Settings: sound volumes and mute, how much motion the interface plays, and the weather on the map. */
export function SettingsPanel({ fx, onFx, weatherFx, onWeatherFx, callStrip, onCallStrip, stackCard, onStackCard, followAction, onFollowAction, extra, onClose }: Props) {
  const [audio, setAudio] = useAudioSettings();
  const samples = useSampleStatus();
  const [tab, setTab] = useState<'General' | 'Visuals'>('General');
  const turretArtwork = useTurretArtwork();
  const stackCardHold = useStackCardHold();
  const hexRoom = useHexRoom();
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  const slider = (label: string, key: 'master' | 'sfx', test?: () => void) => (
    <label className="set-row">
      <span className="set-label">{label}</span>
      <input
        type="range"
        min={0}
        max={100}
        value={Math.round(audio[key] * 100)}
        disabled={audio.muted}
        onChange={(e) => setAudio({ [key]: Number(e.target.value) / 100 })}
        onPointerUp={test}
        aria-label={t('settings.sound.volume', { label })}
      />
      <span className="set-val">{Math.round(audio[key] * 100)}</span>
    </label>
  );

  return createPortal(
    <div className="set-backdrop" onClick={onClose}>
      <div className="set-panel" role="dialog" aria-label={t('settings.title')} onClick={(e) => e.stopPropagation()}>
        <div className="set-head">
          <span className="kicker">{t('settings.title')}</span>
          <button className="ghost" onClick={onClose} aria-label={t('settings.close')}>
            ✕
          </button>
        </div>

        <div className="seg" role="tablist" aria-label={t('settings.categories')}>
          {(['General', 'Visuals'] as const).map(name => (
            <button key={name} id={`settings-tab-${name}`} role="tab" aria-selected={tab === name}
              aria-controls={`settings-panel-${name}`} tabIndex={tab === name ? 0 : -1}
              className={tab === name ? 'on' : ''} onClick={() => setTab(name)}
              onKeyDown={e => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
                e.preventDefault();
                const next = e.key === 'Home' ? 'General' : e.key === 'End' ? 'Visuals' : tab === 'General' ? 'Visuals' : 'General';
                setTab(next);
                document.getElementById(`settings-tab-${next}`)?.focus();
              }}>{t(TAB_LABEL[name])}</button>
          ))}
        </div>
        <div role="tabpanel" id="settings-panel-General" aria-labelledby="settings-tab-General" hidden={tab !== 'General'}>
          <section>
            <h3>{t('settings.sound.title')}</h3>
            <div className="set-row toggle">
              <span className="set-label">{t('settings.sound.mute')}</span>
              <label className="switch">
                <input type="checkbox" checked={audio.muted} onChange={(e) => setAudio({ muted: e.target.checked })} />
                <span className="knob" />
              </label>
            </div>
            {slider(t('settings.sound.master'), 'master', () => playSfx('ui.select'))}
            {slider(t('settings.sound.effects'), 'sfx', () => playSfx('fire.rifle', 0, { nation: 'am' }))}
            <div className="set-tests">
              <span className="muted small">{t('settings.sound.try')}</span>
              <button onClick={() => playSfx('fire.rifle', 0, { nation: 'am' })}>{t('settings.sound.rifles')}</button>
              <button onClick={() => playSfx('fire.lmg', 0, { nation: 'ge' })}>{t('settings.sound.lightMg')}</button>
              <button onClick={() => playSfx('fire.hmg', 0, { nation: 'am' })}>{t('settings.sound.heavyMg')}</button>
              <button onClick={() => playSfx('fire.explosion')}>{t('settings.sound.explosion')}</button>
              <button onClick={() => playSfx('dice.roll')}>{t('settings.sound.dice')}</button>
              <button onClick={() => playSfx('phase.turn')}>{t('settings.sound.phaseWheel')}</button>
            </div>
            <p className="muted small">
              {t(samples.manifest ? 'settings.sound.recordedWithManifest' : 'settings.sound.recorded', { effects: samples.effects, loaded: samples.loaded, total: samples.total })}
            </p>
          </section>


          <section>
            <h3>{t('settings.prompts.title')}</h3>
            <div className="set-row toggle">
              <span className="set-label">{t('settings.prompts.callStrip')}</span>
              <label className="switch">
                <input type="checkbox" checked={callStrip} onChange={(e) => onCallStrip(e.target.checked)} />
                <span className="knob" />
              </label>
            </div>
            <p className="muted small">{t('settings.prompts.callStripHelp')}</p>
            <div className="set-row toggle">
              <span className="set-label">{t('settings.prompts.followAction')}</span>
              <label className="switch">
                <input type="checkbox" checked={followAction} onChange={(e) => onFollowAction(e.target.checked)} aria-label={t('settings.prompts.followAction')} />
                <span className="knob" />
              </label>
            </div>
            <p className="muted small">{t('settings.prompts.followActionHelp')}</p>
          </section>
          {extra}
        </div>
        <div role="tabpanel" id="settings-panel-Visuals" aria-labelledby="settings-tab-Visuals" hidden={tab !== 'Visuals'}>
          <section>
            <h3>{t('settings.motion.title')}</h3>
            <div className="set-row">
              <span className="set-label">{t('settings.motion.cinematics')}</span>
              <span className="seg">
                {(['full', 'fast', 'off'] as FxLevel[]).map((l) => (
                  <button key={l} className={fx === l ? 'on' : ''} onClick={() => onFx(l)}>
                    {t(FX_LABEL[l])}
                  </button>
                ))}
              </span>
            </div>
            <p className="muted small">{t('settings.motion.cinematicsHelp')}</p>
            <div className="set-row toggle">
              <span className="set-label">{t('settings.motion.weather')}</span>
              <label className="switch">
                <input type="checkbox" checked={weatherFx} onChange={(e) => onWeatherFx(e.target.checked)} />
                <span className="knob" />
              </label>
            </div>
            <p className="muted small">{t('settings.motion.weatherHelp')}</p>
          </section>
          <section>
            <h3>{t('settings.board.title')}</h3>
            <label className="set-row">
              <span className="set-label">{t('settings.board.hexSize')}</span>
              <input
                type="range"
                min={100}
                max={Math.round(HEX_ROOM_MAX * 100)}
                step={Math.round(HEX_ROOM_STEP * 100)}
                value={Math.round(hexRoom * 100)}
                onChange={(e) => setHexRoom(Number(e.target.value) / 100)}
                aria-label={t('settings.board.hexSize')}
              />
              <span className="set-val">{Math.round(hexRoom * 100)}%</span>
            </label>
            <p className="muted small">{t('settings.board.hexSizeHelp')}</p>
            <div className="set-row toggle">
              <label className="set-label" htmlFor="rotating-turret-art">{t('settings.board.turretArtwork')}</label>
              <label className="switch">
                <input id="rotating-turret-art" type="checkbox" checked={turretArtwork} onChange={e => setTurretArtwork(e.target.checked)} />
                <span className="knob" />
              </label>
            </div>
            <p className="muted small">{t('settings.board.turretArtworkHelp')}</p>
            <div className="set-row toggle">
              <span className="set-label">{t('settings.board.stackCard')}</span>
              <label className="switch">
                <input type="checkbox" checked={stackCard} onChange={(e) => onStackCard(e.target.checked)} aria-label={t('settings.board.stackCard')} />
                <span className="knob" />
              </label>
            </div>
            <p className="muted small">{t('settings.board.stackCardHelp')}</p>
            <div className="set-row toggle">
              <label className="set-label" htmlFor="stack-card-hold">{t('settings.board.stackCardHold')}</label>
              <label className="switch">
                <input id="stack-card-hold" type="checkbox" checked={stackCardHold} disabled={!stackCard} onChange={(e) => setStackCardHold(e.target.checked)} />
                <span className="knob" />
              </label>
            </div>
            <p className="muted small">{t('settings.board.stackCardHoldHelp')}</p>
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
}
