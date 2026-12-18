import type { QueryEnv } from '@asl/engine';
import { withoutSecrets, type FireAttackCtx } from '@asl/rules';
import { pieceLabel } from './describe';
import { t } from '../i18n';

/**
 * Each target's own DRM, as lines for the shot preview: "4-4-7: -1 vs FT possessor (DRM +1 vs it)". A unit's own
 * modifier (-1 vs a FT possessor, SK1 4.2, ASLRB A22.4: "any attack ... against it") applies to that unit's result alone,
 * so it is not in the attack's DRM; without these lines the DRM shown reads as missing it. `shared` is the attack's DRM
 * as shown. Concealed targets are never named, and secret contributions are left out as for the attack's DRM.
 */
export function targetOwnDrms(env: QueryEnv, attack: FireAttackCtx, shared: number): string[] {
  return attack.targets.flatMap((u) => {
    const p = env.state.pieces[u];
    if (!p || p.loc.kind !== 'hex' || p.tags['concealed']) return [];
    const own = withoutSecrets(env.explain('fire.unitDrm', { attack, unit: u }, 0));
    const labels = own.trace.filter((t) => !t.suppressedBy && t.label && t.after !== t.before).map((t) => t.label!);
    if (!own.value || !labels.length) return [];
    const total = shared + own.value;
    return [t('game.targetDrm.ownDrm', { unit: pieceLabel(env, p), modifiers: labels.join(', '), drm: `${total >= 0 ? '+' : ''}${total}` })];
  });
}

/**
 * The DRM the attack will apply, from its lowest to its highest across the targets: the shared DRM plus each target's own
 * (-1 vs every unit in an overstacked Location, ASLRB A5.131; -1 vs a FT possessor, A22.4). The headline of the shot
 * preview shows this, so a modifier every target takes is in it rather than only in the per-unit lines. A concealed
 * target's own DRM is never asked for (nothing about it is disclosed): it counts at the shared DRM alone.
 */
export function targetDrmRange(env: QueryEnv, attack: FireAttackCtx, shared: number): { lo: number; hi: number } {
  const totals = attack.targets.map((u) => {
    const p = env.state.pieces[u];
    if (!p || p.loc.kind !== 'hex' || p.tags['concealed']) return shared;
    return shared + withoutSecrets(env.explain('fire.unitDrm', { attack, unit: u }, 0)).value;
  });
  if (!totals.length) return { lo: shared, hi: shared };
  return { lo: Math.min(...totals), hi: Math.max(...totals) };
}

/** A DRM as the preview writes it: "+1", "+0", "-1". */
export const signedDrm = (n: number) => `${n >= 0 ? '+' : ''}${n}`;

/** The headline's DRM: one value when every target takes the same, else "-1 to +0" (see `targetDrmRange`). */
export const drmHeadline = (r: { lo: number; hi: number }) => (r.lo === r.hi ? signedDrm(r.lo) : t('game.targetDrm.range', { lo: signedDrm(r.lo), hi: signedDrm(r.hi) }));
