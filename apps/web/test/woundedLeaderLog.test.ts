import { describe, expect, it } from 'vitest';
import { DEMO_SCENARIO, newGame } from '@asl/content';
import { checkOutcomeText, describeEvents } from '../src/game/describe';

/*
 * Casualty Reduction "wounds a SMC" (SK1 3.2): the engine records a morale check's casualty-reduction result as 'reduced'
 * for every unit, but a leader is wounded, not reduced, and a second wound leaves his counter as it was (its only penalty is
 * +1 on a later wound severity dr). The log and the result float say "wounded", so the player is not left looking for a
 * reduced counter.
 */
describe('a leader’s Casualty Reduction reads as a wound', () => {
  const g = newGame(DEMO_SCENARIO, 'wound-test');
  const env = g.engine.env(g.state);
  const leader = Object.values(g.state.pieces).find((p) => /\.L\d+$/.test(p.defId))!;
  const squad = Object.values(g.state.pieces).find((p) => /\.\d{3}$/.test(p.defId))!;

  it('says "wounded" for a leader, "reduced" for a squad', () => {
    expect(checkOutcomeText(env, leader.id, 'reduced')).toBe('wounded');
    expect(checkOutcomeText(env, squad.id, 'reduced')).toBe('reduced');
    expect(checkOutcomeText(env, leader.id, 'broken')).toBe('broken');
    expect(checkOutcomeText(env, squad.id, 'stepReduced')).toBe('Step Reduced');
  });

  it('the log line of a broken wounded leader failing a 1MC ends "wounded"', () => {
    const payload = { unit: leader.id, kind: 'MC', dr: 7, final: 8, target: 7, outcome: 'reduced', reason: 'IFT 1MC', drm: 1, explain: [{ id: 'mc.mod', label: '+1 MC' }] };
    const [line] = describeEvents(env, [{ seq: 1, type: 'sk1.check', payload }] as never, null);
    expect(line!.text).toMatch(/— wounded$/);
    expect(line!.rows?.[0]?.out).toBe('wounded');
  });
});
