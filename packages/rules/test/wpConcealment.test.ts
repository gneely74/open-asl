import { describe, expect, it } from 'vitest';
import type { Engine, GameState } from '@asl/engine';
import { CZ_DEF, CZ_DEF_ID, concealmentModule, hiddenUnitsModule, inCoveredArc, nearestSpine, redactState, sk2CoreModules, statics } from '../src';
import { act, makeEngine, type PieceSpec } from './fixtures';

/*
 * A WP hit is a NMC for every unit in the Location (SK4 6.2). Like the IFT's NMC (SK4 8.3, Example 2), it takes the "?"
 * off a concealed unit there in the LOS of a Good Order enemy before it checks (ASLRB A24.31), so the concealed unit's
 * check is as public as its unconcealed neighbour's.
 */
const spineFor = (engine: Engine, state: GameState, from: string, to: string) => {
  const map = statics(engine.env(state)).map;
  return inCoveredArc(map.hex(from)!.cube, 0, map.hex(to)!.cube) ? 0 : nearestSpine(map.hex(from)!.cube, 0, map.hex(to)!.cube)!;
};

const HIDDEN = { module: 'hidden-units', params: { side: 'ge', notOpenGround: true, rule: 'SSR 1' }, text: 'SSR 1' };
const CONCEALMENT = { module: 'concealment', params: {}, text: 'SK4 8.3' };

function wpGame(dice: number[], hidden = false) {
  const pieces = (ca: number): PieceSpec[] => [
    { id: 'c1', def: 'am.228c', side: 'am', hex: 'yK5' },
    { id: 'm', def: 'am.MTR81s', side: 'am', heldBy: 'c1', tags: { ca } },
    { id: 'e1', def: 'ge.467', side: 'ge', hex: 'yO5' },
    ...(hidden
      ? [{ id: 'e2', def: 'ge.467', side: 'ge', hex: 'yO5', tags: { hip: true } }, { id: 'lmg', def: 'ge.LMG', side: 'ge', heldBy: 'e2', tags: { hip: true } }]
      : [{ id: 'e2', def: 'ge.467', side: 'ge', hex: 'yO5', tags: { concealed: true } }]),
  ];
  const base = {
    scenario: { ssr: hidden ? [HIDDEN] : [CONCEALMENT] } as never,
    extra: [...sk2CoreModules, hidden ? hiddenUnitsModule : concealmentModule],
    terrain: { yO5: { terrain: 'woods' } },
    counters: { [CZ_DEF_ID]: CZ_DEF },
  };
  const probe = makeEngine({ ...base, pieces: pieces(0) });
  return makeEngine({ ...base, dice, pieces: pieces(spineFor(probe.engine, probe.state, 'yK5', 'yO5')) });
}

describe('a WP hit on a concealed unit (SK4 6.2, 8.3; ASLRB A24.31)', () => {
  it('takes its "?" off in a Good Order enemy\'s LOS before its NMC, so the other side sees both units check', () => {
    // 2+3 = 5 hits the ATT; both NMCs 3+3 +1 (Air Burst) = 7 pass on morale 7.
    const { engine, state } = wpGame([2, 3, 3, 3, 3, 3, 3, 3]);
    const t = act(engine, state, { type: 'fire.ordnance', shot: { weapon: 'm', target: 'yO5', targetType: 'ATT', ammo: 'WP' } });
    const checks = t.events.filter((e) => e.type === 'sk1.check').map((e) => (e.payload as { unit: string }).unit);
    expect(checks.sort()).toEqual(['e1', 'e2']);
    expect(t.state.pieces['e2']!.tags['concealed']).toBeUndefined();
    const lost = t.events.findIndex((e) => e.type === 'sk4.concealment.lost');
    expect(lost).toBeGreaterThanOrEqual(0);
    expect(lost).toBeLessThan(t.events.findIndex((e) => e.type === 'sk1.check'));
    expect(redactState(engine, t.state, 'am').pieces['e2']).toBeDefined();
  });

  it('a hidden unit in the Location is placed on the map, with the SW it holds, before its NMC (ASLRB A24.31, A12.3)', () => {
    const { engine, state } = wpGame([2, 3, 3, 3, 3, 3, 3, 3], true);
    const t = act(engine, state, { type: 'fire.ordnance', shot: { weapon: 'm', target: 'yO5', targetType: 'ATT', ammo: 'WP' } });
    expect(t.state.pieces['e2']!.tags['hip']).toBeUndefined();
    expect(t.state.pieces['lmg']!.tags['hip']).toBeUndefined();
    expect(redactState(engine, t.state, 'am').pieces['lmg']).toBeDefined();
  });
});
