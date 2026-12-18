import { describe, expect, it } from 'vitest';
import { action } from '../src/board/ActionWheel';
import { SMOKE_DISPENSER_MPH_ONLY, turnAndFireHint, turnEntries, turnWithoutFiringLabel } from '../src/game/vehicleEntries';
import { t } from '../src/i18n';

describe('fire-phase entries that carry their rule in the label', () => {
  it('a Covered Arc turn at the end of a fire phase says it is instead of firing (SK4 3.2.4, 3.3.2)', () => {
    expect(turnWithoutFiringLabel('turn turret')).toBe('turn turret without firing (ends its fire)…');
    expect(turnWithoutFiringLabel('Turn 57mm ATG')).toBe('Turn 57mm ATG without firing (ends its fire)…');
  });

  it('points to the Fire entry for turning and firing, only when the weapon may still fire', () => {
    expect(turnAndFireHint('Fire 75L')).toMatch(/choose "Fire 75L" and click the target outside the arc/);
    expect(turnAndFireHint(null)).toBe('');
  });

  it('the smoke dispenser in a fire phase is refused for the Movement Phase only (SK4 7.5)', () => {
    expect(t(SMOKE_DISPENSER_MPH_ONLY)).toMatch(/Only in the Movement Phase \(SK4 7\.5\)/);
    expect(t(SMOKE_DISPENSER_MPH_ONLY)).toMatch(/fired/);
  });

  it('a turreted vehicle\'s turns are one entry that opens onto hull, turret, and both, each still ending its fire (SK4 3.3.2)', () => {
    let chosen = '';
    const turns = [
      { part: 'hull', item: action(turnWithoutFiringLabel('Turn hull'), () => (chosen = 'hull'), { icon: '◠', hint: 'h' }) },
      { part: 'turret', item: action(turnWithoutFiringLabel('turn turret'), () => (chosen = 'turret'), { icon: '◎', disabled: true, hint: 'Not now' }) },
      { part: 'hull and turret', item: action(turnWithoutFiringLabel('turn hull and turret'), () => (chosen = 'both'), { icon: '◎' }) },
    ];
    const [entry, ...rest] = turnEntries(turns, 'Turn without firing', 'it fires no more this phase');
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({ kind: 'group', label: 'Turn without firing' });
    if (entry?.kind !== 'group') throw new Error('not a group');
    expect(entry.hint).toMatch(/instead of firing \(SK4 3\.3\.2\); it fires no more this phase/);
    expect(entry.children.map((c) => c.label)).toEqual(['Hull (ends its fire)…', 'Turret (ends its fire)…', 'Hull and turret (ends its fire)…']);
    // A greyed turn keeps its reason inside the group; the others still act.
    expect(entry.children[1]).toMatchObject({ disabled: true, hint: 'Not now' });
    const both = entry.children[2]!;
    if (both.kind === 'action') both.onSelect();
    expect(chosen).toBe('both');
  });

  it('a lone hull turn (no turret) stays a single entry with the full wording', () => {
    const only = action(turnWithoutFiringLabel('Turn hull'), () => {});
    expect(turnEntries([{ part: 'hull', item: only }], 'Turn without firing', 'x')).toEqual([only]);
  });
});

