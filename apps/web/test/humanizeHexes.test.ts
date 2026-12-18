import { describe, expect, it } from 'vitest';
import { humanize } from '@asl/rules';
import { GE_VS_BR, makeEngine } from '../../../packages/rules/test/fixtures';

/*
 * A wheel's greyed entries pass the engine's reason on through `humanize`: no raw hex or Location id reaches the player
 * ("uN5 is a paved road hex" reads "N5 is a paved road hex"; a building's upper level reads "K4 level 1").
 */
describe('engine reasons name hexes and Locations as players do', () => {
  const { engine, state } = makeEngine({ scenario: GE_VS_BR, pieces: [] });
  const env = engine.env(state);
  it('a hex id on a map of one board loses its board letter', () => {
    expect(humanize(env, 'yN5 is a paved road hex: no foxhole (ASLRB B27.1, B3.5)')).toBe('N5 is a paved road hex: no foxhole (ASLRB B27.1, B3.5)');
  });
  it('a Location id names its level; a colon after a hex is punctuation', () => {
    expect(humanize(env, 'yK4:1 is not ADJACENT')).toBe('K4 level 1 is not ADJACENT');
    expect(humanize(env, 'Into yK4: no Bypass')).toBe('Into K4: no Bypass');
  });
  it('rule numbers and plain words are left alone', () => {
    expect(humanize(env, 'Units in K5 attacked (ASLRB A7.55, A9.52)')).toBe('Units in K5 attacked (ASLRB A7.55, A9.52)');
  });
});
