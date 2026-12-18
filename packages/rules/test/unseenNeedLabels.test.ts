import { describe, expect, it } from 'vitest';
import type { GameEvent } from '@asl/engine';
import { GE_VS_BR, makeEngine } from './fixtures';

/*
 * A roll by a unit shown to the viewer as "?" keeps no need in its label: a Smoke exponent, a MOL Check drm or a mover's MP
 * would tell what lies under the "?" (ASLRB A12.1 footnote 18, A12.16, A22.611, A24.1). A roll by a unit he sees keeps it.
 */
describe('roll labels of a unit shown as "?" name no need', () => {
  const { engine, state } = makeEngine({ scenario: GE_VS_BR, pieces: [] });
  const r = engine.ruleset.redactors.find((x) => x.events?.includes('dice.rolled'))!;
  const label = (l: string) => (r.redactEvent!({ type: 'dice.rolled', payload: { label: l, dice: [3] } } as GameEvent, 'ge', engine.env(state))!.payload as { label: string }).label;
  it('a MOL Check, a Kindling MOL Check, a Motion attempt and a grenade attempt by "?"', () => {
    expect(label('MOL Check ?: dr ≤ 2')).toBe('MOL Check ?');
    expect(label('MOL Check ? (Kindling): dr ≤ 1')).toBe('MOL Check ? (Kindling)');
    expect(label('Motion attempt by ? (needs ≤ 4)')).toBe('Motion attempt by ?');
    expect(label('WP grenades by ? into yK5 (dr ≤ 2)')).toBe('WP grenades by ? into yK5');
  });
  it('the same rolls by a unit the viewer sees keep their need', () => {
    expect(label('MOL Check ru.1.0.ru.447.1: dr ≤ 2')).toBe('MOL Check ru.1.0.ru.447.1: dr ≤ 2');
    expect(label('Motion attempt by ge.1.0.ge.pzivf2.1 (needs ≤ 4)')).toBe('Motion attempt by ge.1.0.ge.pzivf2.1 (needs ≤ 4)');
  });
});
