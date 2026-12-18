import { smoke58Counters } from '@asl/rules';
import { t } from '../i18n';

/**
 * The ⅝" Ordnance Smoke/WP counters in a hex (SK4 1.2.5), oldest first, as the VASL markers that show them:
 * full Smoke +3, Dispersed Smoke +2, WP +2, Dispersed WP +1.
 */
export function smoke58Chits(m: Record<string, unknown> | undefined): { marker: string; label: string }[] {
  return smoke58Counters(m).map(({ kind, dispersed, side }) => {
    // Drifting WP on the gray +1 counter (ASLRB A24.61; the A24 Smoke Summary's gray Dispersed WP, no NMC).
    if (kind === 'wp' && side.startsWith('drift~')) return { marker: 'WP1gr', label: t('game.smoke.driftingWp') };
    if (kind === 'wp') return dispersed ? { marker: 'WP1', label: t('game.smoke.dispersedWp') } : { marker: 'WP2', label: t('game.smoke.wp') };
    // Full ASL: Dispersed SMOKE drifting from a Blaze or an original SMOKE counter in a Mild Breeze, on gray counters so
    // it is told apart from original SMOKE (ASLRB A24.61).
    if (side.startsWith('drift~')) return { marker: 'Smk2gr', label: side.includes('#') ? t('game.smoke.driftingFromCounter') : t('game.smoke.driftingFromBlaze') };
    return dispersed ? { marker: 'Smk2', label: t('game.smoke.dispersedSmoke') } : { marker: 'Smk3', label: t('game.smoke.smoke') };
  });
}
