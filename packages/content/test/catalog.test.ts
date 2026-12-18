import { describe, expect, it } from 'vitest';
import { ALL_SCENARIOS, COMMERCIAL_SCENARIOS, PRODUCTS, compareNumbers, newGame, productById, scenarioName, scenarioNumber, searchScenarios, staticsFor } from '../src';

describe('scenario catalogue', () => {
  it('gives every scenario a known product and a unique id and number within it', () => {
    const seen = new Set<string>();
    for (const s of ALL_SCENARIOS) {
      expect(productById(s.product), `${s.id} product`).toBeDefined();
      const key = `${s.product}/${scenarioNumber(s)}`;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
    }
    expect(new Set(ALL_SCENARIOS.map((s) => s.id)).size).toBe(ALL_SCENARIOS.length);
    expect(new Set(PRODUCTS.map((p) => p.id)).size).toBe(PRODUCTS.length);
  });

  it('orders card numbers naturally', () => {
    expect(['S10', 'S2', 'A1', 'S1', 'J45'].sort(compareNumbers)).toEqual(['A1', 'J45', 'S1', 'S2', 'S10']);
  });

  it('strips the card number from the title', () => {
    const s7 = ALL_SCENARIOS.find((s) => s.id === 'sk-s7')!;
    expect(scenarioNumber(s7)).toBe('S7');
    expect(scenarioName(s7)).toBe('Prelude to Festung Brest');
  });

  it('searches by number, place, designer, product and nation', () => {
    const ids = (q: Parameters<typeof searchScenarios>[0]) => searchScenarios(q).map((s) => s.id);
    const commercial = new Set(COMMERCIAL_SCENARIOS.map((s) => s.id));
    const free = (q: Parameters<typeof searchScenarios>[0]) => ids(q).filter((id) => !commercial.has(id));
    expect(ids({ text: 's7' })).toContain('sk-s7');
    expect(ids({ text: 'plouzane 1944' })).toEqual(['sk-s7']);
    expect(free({ text: 'closier' })).toEqual(['sk-s7']);
    expect(ids({ text: 'starter kit' })).toContain('sk-s7');
    expect(ids({ text: 'starter kit' })).not.toContain('demo-crossroads');
    expect(ids({ text: 'brest' })).toContain('sk-s7');
    expect(ids({ text: 'stalingrad' })).toContain('sk-s18');
    expect(ids({ text: 'stalingrad' }).length).toBeGreaterThan(1);
    expect(free({ text: 'stalingrad', playableOnly: true })).toEqual(['sk-s18', 'sk-s35']);
    expect(ids({ text: 'german' })).toEqual(ALL_SCENARIOS.filter((s) => s.sides.some((x) => x.name === 'German')).map((s) => s.id));
    expect(ids({ text: 'german', product: 'demo' })).toEqual(['demo-crossroads', 'demo-gun-line', 'demo-armor', 'asl-testbed', 'asl-testbed-fire', 'asl-testbed-mines', 'asl-testbed-pillbox', 'asl-testbed-vehicles', 'asl-testbed-deploy', 'asl-testbed-movement', 'asl-testbed-stacking', 'asl-testbed-british', 'asl-testbed-morale', 'asl-testbed-cc', 'asl-testbed-prisoners', 'asl-testbed-hob', 'asl-testbed-integrity', 'asl-testbed-concealment', 'asl-testbed-search', 'asl-testbed-concealment-vehicles', 'asl-testbed-flame', 'asl-testbed-demolition', 'asl-testbed-chapters-bc', 'asl-testbed-chapter-d', 'asl-testbed-chapters-ad', 'asl-testbed-chapters-efg', 'asl-testbed-russians', 'asl-testbed-late-war', 'asl-testbed-victory']);
    expect(ids({ text: 'nothing matches this' })).toEqual([]);
  });

  it('initializes every loaded local/commercial scenario cleanly', () => {
    for (const s of COMMERCIAL_SCENARIOS) {
      const st = staticsFor(s);
      expect([...st.map.hexes()].length, `${s.id} map hexes`).toBeGreaterThan(0);
      const engine = newGame(s, 'test-seed');
      expect(Object.keys(engine.state.pieces).length, `${s.id} pieces`).toBeGreaterThan(0);
    }
  });
});
