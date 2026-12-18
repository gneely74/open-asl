import { useState } from 'react';
import type { FireDeclaration, MgCa } from '@asl/rules';
import { Modal } from '../ui/Modal';
import { t } from '../i18n';
import type { FieldOfFireChoice } from './mgRules';

/** The declaration stays unsubmitted until every ambiguous MG arc is explicitly selected. */
export function FieldOfFireDialog({ decl, choices, name, hexName, onFire, onCancel }: {
  decl: FireDeclaration;
  choices: FieldOfFireChoice[];
  name: (id: string) => string;
  hexName: (hex: string) => string;
  onFire: (decl: FireDeclaration) => void;
  onCancel: () => void;
}) {
  const [selected, setSelected] = useState<Record<string, MgCa>>({});
  const ready = choices.every((c) => c.arcs.some((a) => a.value === selected[c.weapon]));
  return <Modal title={t('game.fieldOfFireDialog.title')} kicker={t('game.fieldOfFireDialog.kicker')} onClose={onCancel}>
    <p>{t('game.fieldOfFireDialog.intro')}</p>
    {choices.map((c) => <fieldset className="field-of-fire-options" key={c.weapon}>
      <legend>{t('game.fieldOfFireDialog.weaponIn', { weapon: name(c.weapon), hex: hexName(c.from) })}</legend>
      {c.arcs.map((a) => <label className="check" key={a.value}>
        <input type="radio" name={`mg-ca-${c.weapon}`} checked={selected[c.weapon] === a.value}
          onChange={() => setSelected({ ...selected, [c.weapon]: a.value })} />
        {t('game.fieldOfFireDialog.arc', { hexes: a.hexes.map(hexName).join(' and ') })}
      </label>)}
    </fieldset>)}
    <div className="row">
      <button className="primary" disabled={!ready} onClick={() => onFire({ ...decl, mgCa: { ...decl.mgCa, ...selected } })}>{t('game.fieldOfFireDialog.fire')}</button>
      <button className="ghost" onClick={onCancel}>{t('game.fieldOfFireDialog.cancel')}</button>
    </div>
  </Modal>;
}
