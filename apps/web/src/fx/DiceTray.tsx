import { useEffect, useRef } from 'react';
import { type DiceToast, type ToastUnit } from './useGameFx';
import type { SniperCard } from './sniperBeats';
import { StunCase } from '../game/StunCase';
import { t } from '../i18n';

const PIPS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

/**
 * The dice of a roll in display order. The engine keeps a DR as [white, colored]; the ASL
 * convention is to read the colored die first, so it is shown on the left.
 */
export const displayDice = (dice: number[]): { value: number; colored: boolean }[] =>
  dice.length > 1 ? [{ value: dice[1]!, colored: true }, { value: dice[0]!, colored: false }, ...dice.slice(2).map((value) => ({ value, colored: false }))] : dice.map((value) => ({ value, colored: false }));

/** `ring`: why the die is ringed (its title); `ringTone`: the ring's colour, flame orange by default, green for a kept ROF. */
export function Die({ value, colored, mini, ring, ringTone }: { value: number; colored?: boolean; mini?: boolean; ring?: string; ringTone?: 'rof' }) {
  const on = new Set(PIPS[value] ?? []);
  return (
    <div className={`die ${colored ? 'colored' : ''} ${mini ? 'mini' : ''} ${ring ? `ringed${ringTone ? ` ${ringTone}` : ''}` : ''}`} aria-label={ring ? t('fx.diceTray.ringedDie', { value, reason: ring }) : String(value)} {...(ring ? { title: ring } : {})}>
      {Array.from({ length: 9 }, (_, i) => (
        <span key={i} className={`pip ${on.has(i) ? '' : 'off'}`} />
      ))}
    </div>
  );
}

/**
 * Recent dice rolls, newest at the bottom, each tumbling in and fading out on its own. `dock`: the side of the board pane it
 * stands on (it moves aside from a Sniper sequence playing under it, `chooseTrayDock`).
 */
export function DiceTray({ toasts, dock = 'left', trayRef }: { toasts: DiceToast[]; dock?: 'left' | 'right'; trayRef?: { current: HTMLDivElement | null } }) {
  if (toasts.length === 0) return null;
  return (
    <div className={`dice-tray${dock === 'right' ? ' dock-right' : ''}`} ref={(el) => { if (trayRef) trayRef.current = el; }}>
      {toasts.map((t) => (
        <ToastCard key={t.id} toast={t} />
      ))}
    </div>
  );
}

/**
 * The dice log: the last rolls pulled back up to read through, oldest at the top, opened
 * scrolled to the newest. The cards are the toasts as they were shown, held still.
 */
export function DiceLog({ toasts, limit, onClose }: { toasts: DiceToast[]; limit: number; onClose(): void }) {
  const list = useRef<HTMLDivElement>(null);
  const count = toasts.length;
  const newest = toasts[toasts.length - 1]?.id;
  /** Whether the list is scrolled to its end: new rolls then keep it there (a player reading back is left alone). */
  const atEnd = useRef(true);
  // Follow the newest roll, also once the log is full and its length no longer changes.
  useEffect(() => {
    const el = list.current;
    if (el && atEnd.current) el.scrollTop = el.scrollHeight;
  }, [newest]);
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
  return (
    <div className="dice-log" role="dialog" aria-label={t('fx.diceTray.diceLog')}>
      <div className="dl-head">
        <span className="kicker">{t('fx.diceTray.diceLog')}</span>
        <span className="dl-sub">{count === 0 ? t('fx.diceTray.noRolls') : count < limit ? t('fx.diceTray.rolls', { count }) : t('fx.diceTray.lastRolls', { limit })}</span>
        <button className="ghost" onClick={onClose} aria-label={t('fx.diceTray.closeLog')} title={t('fx.diceTray.closeLogTitle')}>
          ✕
        </button>
      </div>
      <div
        className="dl-list"
        ref={list}
        onScroll={(e) => {
          const el = e.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        {count === 0 ? (
          <div className="dl-empty">{t('fx.diceTray.empty')}</div>
        ) : (
          toasts.map((t) => <ToastCard key={t.id} toast={t} still />)
        )}
      </div>
    </div>
  );
}

/** One roll: the dice, what was rolled for, who was involved and how it came out. `still`: no entrance or fade. */
function ToastCard({ toast, still }: { toast: DiceToast; still?: boolean }) {
  const total = toast.dice.reduce((a, b) => a + b, 0);
  const sn = toast.sniper;
  const style = { ...(still ? {} : { ['--hold' as string]: `${toast.hold}ms` }), ...(sn ? { ['--sniper' as string]: sn.color } : {}) };
  return (
    <div className={`dice-toast ${toast.tone} ${still ? 'still' : ''} ${sn ? 'san' : ''} ${toast.held && !still ? 'held' : ''}`} style={style}>
      {sn && (
        <div className="san-strip" title={t('fx.diceTray.sanTitle')}>
          ◎ {t('fx.diceTray.sanStrip', { san: sn.san, title: sn.title })}
        </div>
      )}
      <div className={`dice ${sn ? 'san-dice' : ''}`}>
        {/* Full ASL: a MOL's coloured dr 1 or 6 is ringed (ASLRB A22.6111); a coloured dr within the ROF, in green (A9.2). */}
        {displayDice(toast.dice).map((d, i) => (
          <Die key={i} value={d.value} colored={d.colored} {...(d.colored && toast.ringColored ? { ring: toast.ringColored, ...(toast.ringTone ? { ringTone: toast.ringTone } : {}) } : {})} />
        ))}
        {/* ASLRB A14.1: the crosshair on the dice that called the Sniper, pulsing twice as they land and as the Sniper acts. */}
        {sn && <span key={sn.live ? 'live' : 'idle'} className="reticle" aria-hidden="true" />}
      </div>
      <div>
        <div className="dt-label">{toast.label}</div>
        <div className="dt-total">
          {toast.dice.length || !sn ? total : t('fx.diceTray.san', { san: sn.san })}
          {toast.detail && <small>{toast.detail}</small>}
        </div>
        {(toast.firers.length > 0 || toast.units.length > 0) && (
          <div className="dt-units">
            {toast.firers.map((u) => (
              <Chip key={u.id} unit={u} />
            ))}
            {toast.firers.length > 0 && <span className="dt-arrow">→{toast.units.length === 0 && toast.target ? ` ${toast.target}` : ''}</span>}
            {toast.units.map((u) => (
              <Chip key={u.id} unit={u} />
            ))}
          </div>
        )}
        {toast.results.map((r, i) => (
          <div key={i} className="dt-result">
            <StunCase text={r} />
          </div>
        ))}
      </div>
      {sn && sn.lines.length > 0 && <SniperCardView card={sn} />}
    </div>
  );
}

/**
 * The Sniper card (ASLRB A14.2–A14.4): one line per beat of the sequence the roll called for, in the rule's order (the dr,
 * a forfeit, the direction and distance, the target, the result, the Check). The dice log keeps it.
 */
export function SniperCardView({ card }: { card: SniperCard }) {
  return (
    <div className={`sniper-card ${card.done ? 'done' : ''}`} role="group" aria-label={t('fx.diceTray.cardLabel', { title: card.title, san: card.san })}>
      <div className="sc-head">
        <span>◎ {card.title}</span>
        <span>{t('fx.diceTray.san', { san: card.san })}</span>
      </div>
      {card.lines.map((l, i) => (
        <div key={i} className={`sc-line ${l.tone}`}>
          <span className="sc-label">{l.label}</span>
          <span className="sc-dice">
            {(l.dice ?? []).map((d, k) => (
              <Die key={k} value={d.value} colored={d.colored} mini />
            ))}
          </span>
          <span className="sc-text">{l.text}</span>
        </div>
      ))}
    </div>
  );
}

/** A unit on a toast: its counter as it now stands, with what the roll did to it underneath. */
function Chip({ unit }: { unit: ToastUnit }) {
  return (
    <span className={`chip ${unit.tone ?? ''} ${unit.dead ? 'dead' : ''}`} title={unit.label}>
      {unit.img ? <img src={unit.img} alt={unit.label} /> : <i>{unit.label}</i>}
      {unit.outcome && <small>{unit.outcome}</small>}
    </span>
  );
}
