import { Modal } from '../ui/Modal';
import { t, type MessageKey } from '../i18n';

interface Props {
  onClose(): void;
}

/** The controls card's messages: none takes a value. */
type ShortcutKey = Extract<MessageKey, `panels.shortcuts.${string}`>;

/** A key cap: the key's letter or symbol as printed on it, or the message that names it (Esc, Shift, Click…). */
type Cap = string | { name: ShortcutKey };

type Row = [keys: Cap[], what: ShortcutKey];

const KEYS: Row[] = [
  [['?'], 'panels.shortcuts.help'],
  [['P'], 'panels.shortcuts.pass'],
  [['T'], 'panels.shortcuts.terrain'],
  [['M'], 'panels.shortcuts.markers'],
  [['L'], 'panels.shortcuts.diceLog'],
  [['B'], 'panels.shortcuts.briefing'],
  [['C'], 'panels.shortcuts.charts'],
  [['['], 'panels.shortcuts.turnLeft'],
  [[']'], 'panels.shortcuts.turnRight'],
  [['Q', 'E'], 'panels.shortcuts.hull'],
  [['A', 'D'], 'panels.shortcuts.turret'],
  [['S'], 'panels.shortcuts.delay'],
  [[{ name: 'panels.shortcuts.keyEsc' }], 'panels.shortcuts.back'],
];

const MOUSE: Row[] = [
  [[{ name: 'panels.shortcuts.rightClick' }], 'panels.shortcuts.wheel'],
  [[{ name: 'panels.shortcuts.pressHold' }], 'panels.shortcuts.wheelHold'],
  [[{ name: 'panels.shortcuts.click' }], 'panels.shortcuts.select'],
  [[{ name: 'panels.shortcuts.keyShift' }, { name: 'panels.shortcuts.click' }], 'panels.shortcuts.addStack'],
  [[{ name: 'panels.shortcuts.keyCtrl' }, { name: 'panels.shortcuts.click' }], 'panels.shortcuts.ping'],
  [[{ name: 'panels.shortcuts.drag' }], 'panels.shortcuts.pan'],
  [[{ name: 'panels.shortcuts.scroll' }], 'panels.shortcuts.zoom'],
];

const TOUCH: Row[] = [
  [[{ name: 'panels.shortcuts.pressHold' }], 'panels.shortcuts.wheelHoldTouch'],
  [[{ name: 'panels.shortcuts.tap' }], 'panels.shortcuts.selectTouch'],
  [[{ name: 'panels.shortcuts.drag' }], 'panels.shortcuts.pan'],
  [[{ name: 'panels.shortcuts.pinch' }], 'panels.shortcuts.zoomTouch'],
];

/** The keyboard, mouse and touch controls, on one card. Opened with ? or the top-bar button. */
export function ShortcutsDialog({ onClose }: Props) {
  const table = (rows: Row[]) => (
    <table className="keys">
      <tbody>
        {rows.map(([keys, what]) => (
          <tr key={what}>
            <th scope="row">
              {keys.map((k, i) => (
                <span key={typeof k === 'string' ? k : k.name}>
                  {i > 0 && <span className="plus">+</span>}
                  <kbd>{typeof k === 'string' ? k : t(k.name)}</kbd>
                </span>
              ))}
            </th>
            <td>{t(what)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <Modal title={t('panels.shortcuts.title')} kicker={t('panels.shortcuts.kicker')} onClose={onClose}>
      <section>
        <h3>{t('panels.shortcuts.keyboard')}</h3>
        {table(KEYS)}
      </section>
      <section>
        <h3>{t('panels.shortcuts.mouse')}</h3>
        {table(MOUSE)}
      </section>
      <section>
        <h3>{t('panels.shortcuts.touch')}</h3>
        {table(TOUCH)}
      </section>
      <p className="hint">{t('panels.shortcuts.hint')}</p>
    </Modal>
  );
}
