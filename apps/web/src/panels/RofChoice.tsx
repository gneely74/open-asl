import type { HexId, PieceId } from '@asl/engine';
import { t, tx } from '../i18n';

export interface RofChoiceItem {
  sw: PieceId;
  label: string;
  /** The weapon's hex (to line it up for another shot). */
  at: HexId;
  /** The attack's target hex, where the Residual FP would go. */
  target: HexId;
  /** The target hex as players name it (`hexName`: with its board letter on a map of several boards). */
  targetName: string;
  /** Residual FP giving the ROF up would leave there. */
  residual: number;
  /** The weapon can fire again at the stack from here (an infantry SW; Guns use their own menu). */
  canFire: boolean;
  /** Full ASL Spraying Fire: the Residual FP the same choice leaves in the second Location (ASLRB A8.24). */
  also?: { name: string; residual: number };
}

/** Where a spray leaves Residual FP (ASLRB A8.24): in both Locations, in the second only, or (none) as a single attack. */
const sprayCase = (c: RofChoiceItem) => (c.also && c.also.residual > 0 ? (c.residual > 0 ? 'both' : 'second') : 'none');

/** The decline button: "Leave 2 Residual FP instead", or for a spray "Leave 2 Residual FP in K5 and 1 in K6 instead". */
const leaveText = (c: RofChoiceItem) => {
  const also = c.also;
  switch (sprayCase(c)) {
    case 'both':
      return t('panels.rofChoice.leaveBoth', { residual: c.residual, hex: c.targetName, alsoResidual: also!.residual, alsoHex: also!.name });
    case 'second':
      return t('panels.rofChoice.leaveIn', { residual: also!.residual, hex: also!.name });
    default:
      return t('panels.rofChoice.leave', { residual: c.residual });
  }
};

/** The decline button's tooltip: what giving up the ROF leaves, and where. */
const declineTitle = (c: RofChoiceItem) => {
  const also = c.also;
  if (!also) return t('panels.rofChoice.declineTitle', { weapon: c.label, residual: c.residual, hex: c.targetName });
  switch (sprayCase(c)) {
    case 'both':
      return t('panels.rofChoice.declineTitleBoth', { weapon: c.label, residual: c.residual, hex: c.targetName, alsoResidual: also.residual, alsoHex: also.name });
    case 'second':
      return t('panels.rofChoice.declineTitleIn', { weapon: c.label, residual: also.residual, hex: also.name });
    default:
      return t('panels.rofChoice.declineTitleSpray', { weapon: c.label, residual: c.residual });
  }
};

/**
 * A weapon that kept its Rate of Fire in Defensive First Fire may give it up and leave the attack's
 * Residual FP instead (SK1 3.3.1: "a SW that ... chooses to retain ROF leaves no Residual FP"). Shown
 * on the map while the defender is still deciding, beside the dice: firing the weapon again or passing
 * keeps the ROF, so the choice costs nothing unless it is taken.
 */
export function RofChoice({ choices, onDecline, onFire, onKeep }: { choices: RofChoiceItem[]; onDecline(sw: PieceId): void; onFire(c: RofChoiceItem): void; onKeep: (() => void) | null }) {
  return (
    <div className="rof-choice" role="group" aria-label={t('panels.rofChoice.group')}>
      {choices.map((c) => (
        <div key={c.sw} className="rof-choice-row">
          <span className="rof-choice-text">
            {tx('panels.rofChoice.kept', { weapon: <b>{c.label}</b> })}
          </span>
          {c.canFire && (
            <button onClick={() => onFire(c)} title={t('panels.rofChoice.fireAgainTitle', { weapon: c.label, hex: c.targetName })}>
              {t('panels.rofChoice.fireAgain')}
            </button>
          )}
          <button
            className="rof-choice-decline"
            onClick={() => onDecline(c.sw)}
            title={declineTitle(c)}
          >
            {leaveText(c)}
          </button>
        </div>
      ))}
      {onKeep && (
        <button className="rof-choice-keep" onClick={onKeep} title={t('panels.rofChoice.keepTitle')}>
          {t('panels.rofChoice.keep')} <span aria-hidden="true">—</span>
        </button>
      )}
    </div>
  );
}
