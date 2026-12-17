import { describe, expect, it } from 'vitest';
import { leaderName, pieceLabel, type ScenarioDef } from '@asl/rules';
import { ALL_SCENARIOS, DEMO_SCENARIO, applyBalance, newGame } from '../src';

describe('curated leader names', () => {
  it('names only the first leader of each listed nationality and rating across every scenario and balance option', () => {
    for (const base of ALL_SCENARIOS) {
      for (const scenario of [base, ...(base.balance ?? []).filter((b) => !b.unavailable).map((b) => applyBalance(base, [b.side]))]) {
        if (!scenario.forces.length) continue;
        const { engine, state } = newGame(scenario, 'leader-names', { los: 'grid' });
        const env = engine.env(state);
        const pieces = Object.values(state.pieces);
        const expected = [
          ['am.L80', `${scenario.nationalityNames?.am ?? 'American'} 8-0 leader (Franklund)`],
          ['am.L81', `${scenario.nationalityNames?.am ?? 'American'} 8-1 leader (Sgt Ulen)`],
          ['am.L91', `${scenario.nationalityNames?.am ?? 'American'} 9-1 leader (Stewart)`],
          ['br.L80', `${scenario.nationalityNames?.br ?? 'British'} 8-0 leader (Ambrose)`],
          ['ge.L70', `${scenario.nationalityNames?.ge ?? 'German'} 7-0 leader (Wily)`],
          ['ge.L91', `${scenario.nationalityNames?.ge ?? 'German'} 9-1 leader (Marell)`],
          ['ru.L80', `${scenario.nationalityNames?.ru ?? 'Russian'} 8-0 leader (Owlx)`],
          ['ru.L81', `${scenario.nationalityNames?.ru ?? 'Russian'} 8-1 leader (Kluykov)`],
        ].flatMap(([defId, label]) => {
          const first = pieces.find((p) => p.defId === defId);
          if (!first) return [];
          expect(pieceLabel(env, first), scenario.id).toBe(label);
          return [first.id];
        });
        expect(pieces.filter((p) => leaderName(env, p)).map((p) => p.id).sort(), scenario.id).toEqual(expected.sort());
      }
    }
  });

  it.each([
    { defId: 'am.L81', name: 'Sgt Ulen', changedDef: 'am.L91', changedRating: '9-1' },
    { defId: 'am.L91', name: 'Stewart', changedDef: 'am.L81', changedRating: '8-1' },
  ])('keeps $name on its original leader through rating changes, breaking and elimination', ({ defId, name, changedDef, changedRating }) => {
    const scenario: ScenarioDef = { ...DEMO_SCENARIO, forces: [
      { side: 'am', units: [{ def: defId, count: 2 }], setup: { kind: 'enter', turn: 2, edge: 'S' } },
      { side: 'am', units: [{ def: defId, count: 1 }], setup: { kind: 'enter', turn: 3, edge: 'S' } },
    ] };
    const { engine, state: initial } = newGame(scenario, 'leader-names', { los: 'grid' });
    const state = JSON.parse(JSON.stringify(initial)) as typeof initial;
    const env = engine.env(state);
    const [first, ...others] = Object.values(state.pieces);
    expect(leaderName(env, first)).toBe(name);
    first!.tags['broken'] = true;
    first!.defId = 'am.L80';
    expect(pieceLabel(env, first)).toBe(`American 8-0 leader (${name})`);
    first!.defId = changedDef;
    expect(pieceLabel(env, first)).toBe(`American ${changedRating} leader (${name})`);
    first!.loc = { kind: 'eliminated' };
    expect(leaderName(env, first)).toBe(name);
    expect(others.every((p) => !leaderName(env, p))).toBe(true);
    delete state.pieces[first!.id];
    expect(others.every((p) => !leaderName(env, p))).toBe(true);
    // A redacted stand-in must never disclose the original counter's name.
    const hiddenEnv = { statics: { scenario, counters: { hidden: { kind: 'unknown' } } } };
    expect(leaderName(hiddenEnv, { ...first!, defId: 'hidden' })).toBeUndefined();
  });
});
