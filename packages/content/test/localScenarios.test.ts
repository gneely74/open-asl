import { describe, expect, it } from 'vitest';
import { SK4_TERRAIN, entryHexesOf, type VictoryCondition } from '@asl/rules';
import { COMMERCIAL_SCENARIOS, applyBalance, newGame, scenarioCatalogEntry, staticsFor } from '../src';

declare global {
  interface ImportMeta {
    glob(pattern: string, opts: { query: '?raw'; import: 'default'; eager: true }): Record<string, string>;
  }
}

const LOCAL_SCENARIO_SOURCES = import.meta.glob('../../../scenarios-local/asl*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const LEGACY_LOCAL_IDS = new Set([
  'asl-a', 'asl-b', 'asl-c', 'asl-d', 'asl-e', 'asl-f', 'asl-g', 'asl-h', 'asl-i', 'asl-j',
  'asl-t', 'asl-t1', 'asl-t2', 'asl-t3', 'asl-t4', 'asl-t5', 'asl-t6',
  'asl-1', 'asl-2', 'asl-3', 'asl-4', 'asl-5', 'asl-6', 'asl-7', 'asl-8', 'asl-9', 'asl-10',
  'asl-21', 'asl-a22', 'asl-ic11', 'asl-wcw4',
]);

const NEW_LOCAL_SCENARIOS = COMMERCIAL_SCENARIOS.filter((s) => !LEGACY_LOCAL_IDS.has(s.id));

const VALID_TERRAIN_IDS = new Set([
  ...Object.keys(SK4_TERRAIN),
  'crag',
  'graveyard',
  'gully',
  'marsh',
  'stream',
  'stream-dry',
  'stream-shallow',
  'stream-deep',
  'water',
]);

function flattenVictory(vcs: VictoryCondition[]): VictoryCondition[] {
  const out: VictoryCondition[] = [];
  for (const vc of vcs) {
    out.push(vc);
    if (vc.kind === 'all' || vc.kind === 'any') out.push(...flattenVictory(vc.of));
  }
  return out;
}

describe('new local scenarios regression suite (312 scenarios)', () => {
  it('covers exactly 312 newly authored scenarios (343 total minus 31 legacy)', () => {
    expect(COMMERCIAL_SCENARIOS.length).toBe(343);
    expect(NEW_LOCAL_SCENARIOS.length).toBe(312);
  });

  it('has no scenarios-local file importing from the @asl/content barrel (avoids circular imports)', () => {
    const entries = Object.entries(LOCAL_SCENARIO_SOURCES).sort(([a], [b]) => a.localeCompare(b));
    expect(entries.length).toBe(343);
    const offenders = entries
      .filter(([, src]) => /from\s+['"]@asl\/content['"]/.test(src))
      .map(([file]) => file.split('/').pop()!);
    expect(offenders).toEqual([]);
  });

  it('applies every available balance option and initializes cleanly', () => {
    for (const s of NEW_LOCAL_SCENARIOS) {
      for (const b of s.balance ?? []) {
        if (b.unavailable) continue;
        const balanced = applyBalance(s, [b.side]);
        expect(() => newGame(balanced, 'bal-seed', { los: 'grid' }), `${s.id} balance ${b.side}`).not.toThrow();
      }
    }
  });

  it('gives every enter force non-empty entryHexesOf or non-empty appearHexes', () => {
    for (const s of NEW_LOCAL_SCENARIOS) {
      const st = staticsFor(s, { los: 'grid' });
      const { engine, state } = newGame(s, 'entry-seed', { los: 'grid' });
      const env = engine.env(state);
      const pieces = Object.values(state.pieces);

      s.forces.forEach((force, fi) => {
        if (force.setup.kind !== 'enter') return;
        const piece = pieces.find((p) => p.tags['force'] === fi);
        expect(piece, `${s.id} force[${fi}] has at least one piece`).toBeDefined();
        if (!piece) return;

        if (force.setup.appear) {
          const appear = String(piece.tags['appearHexes'] ?? '')
            .split(',')
            .filter(Boolean);
          expect(appear.length, `${s.id} force[${fi}] appearHexes`).toBeGreaterThan(0);
          for (const h of appear) expect(st.map.hex(h), `${s.id} force[${fi}] appear hex ${h}`).toBeDefined();
        } else {
          const entry = entryHexesOf(env, piece);
          expect(entry.length, `${s.id} force[${fi}] entryHexesOf`).toBeGreaterThan(0);
          for (const h of entry) expect(st.map.hex(h), `${s.id} force[${fi}] entry hex ${h}`).toBeDefined();
        }
      });
    }
  });

  it('gives every exits entry non-empty valid edge hexes on the map', () => {
    const bad: string[] = [];
    for (const s of NEW_LOCAL_SCENARIOS) {
      if (!s.exits?.length) continue;
      const st = staticsFor(s, { los: 'grid' });
      for (const [i, ex] of s.exits.entries()) {
        const hexes = ex.hexes?.length ? ex.hexes : ex.edge ? st.map.edge(ex.edge) : [];
        if (hexes.length === 0) {
          bad.push(`${s.id} exits[${i}]: empty hexes`);
          continue;
        }
        const invalid = hexes.filter((h) => !st.map.hex(h));
        if (invalid.length) bad.push(`${s.id} exits[${i}] invalid hexes: ${invalid.slice(0, 5).join(',')}`);
        const interior = hexes.filter((h) => st.map.hex(h) && st.map.neighbors(h).length >= 6);
        if (interior.length) bad.push(`${s.id} exits[${i}] interior hexes: ${interior.slice(0, 5).join(',')}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('uses valid fortifications SSR schema (pillboxes array with numeric ca/nca, boolean mines.at, numeric mines.factors)', () => {
    for (const s of NEW_LOCAL_SCENARIOS) {
      for (const [i, r] of s.ssr.entries()) {
        if (r.module !== 'fortifications') continue;
        const p = (r.params ?? {}) as Record<string, unknown>;
        if (p.pillboxes !== undefined) {
          expect(Array.isArray(p.pillboxes), `${s.id} ssr[${i}] pillboxes is array`).toBe(true);
          for (const pb of p.pillboxes as Record<string, unknown>[]) {
            expect(typeof pb.ca, `${s.id} ssr[${i}] pillbox.ca`).toBe('number');
            expect(typeof pb.nca, `${s.id} ssr[${i}] pillbox.nca`).toBe('number');
            expect(typeof pb.capacity, `${s.id} ssr[${i}] pillbox.capacity`).toBe('number');
            expect('caTem' in pb, `${s.id} ssr[${i}] no caTem`).toBe(false);
            expect('ncaTem' in pb, `${s.id} ssr[${i}] no ncaTem`).toBe(false);
          }
        }
        if (p.mines !== undefined) {
          const m = p.mines as Record<string, unknown>;
          if (m.at !== undefined) expect(typeof m.at, `${s.id} ssr[${i}] mines.at boolean`).toBe('boolean');
          if (m.factors !== undefined) expect(typeof m.factors, `${s.id} ssr[${i}] mines.factors number`).toBe('number');
          if (m.known !== undefined) expect(typeof m.known, `${s.id} ssr[${i}] mines.known number`).toBe('number');
          if (m.dummies !== undefined) expect(typeof m.dummies, `${s.id} ssr[${i}] mines.dummies number`).toBe('number');
        }
      }
    }
  });

  it('names only valid terrain IDs in redraw-terrain SSRs', () => {
    for (const s of NEW_LOCAL_SCENARIOS) {
      for (const [i, r] of s.ssr.entries()) {
        if (r.module !== 'redraw-terrain') continue;
        const terrain = (r.params as { terrain?: Record<string, string> } | undefined)?.terrain;
        if (!terrain) continue;
        for (const [from, to] of Object.entries(terrain)) {
          expect(VALID_TERRAIN_IDS.has(from), `${s.id} ssr[${i}] valid source terrain "${from}"`).toBe(true);
          expect(VALID_TERRAIN_IDS.has(to), `${s.id} ssr[${i}] valid target terrain "${to}"`).toBe(true);
        }
      }
    }
  });

  it('gives controlBuildings unique building IDs and all victory areas non-empty hexes/buildings', () => {
    for (const s of NEW_LOCAL_SCENARIOS) {
      const st = staticsFor(s, { los: 'grid' });
      const leaves = flattenVictory(s.victory);
      for (const [i, vc] of leaves.entries()) {
        if (vc.kind === 'controlBuildings') {
          expect(vc.buildings.length, `${s.id} vc[${i}] controlBuildings non-empty`).toBeGreaterThan(0);
          expect(new Set(vc.buildings).size, `${s.id} vc[${i}] controlBuildings unique`).toBe(vc.buildings.length);
        } else if (
          vc.kind === 'controlHexes' ||
          vc.kind === 'noGoodOrderEnemyIn' ||
          vc.kind === 'squadEquivalentsIn' ||
          vc.kind === 'losFirepower' ||
          vc.kind === 'goodOrderVp'
        ) {
          expect(vc.hexes.length, `${s.id} vc[${i}] ${vc.kind} hexes non-empty`).toBeGreaterThan(0);
          for (const h of vc.hexes) expect(st.map.hex(h), `${s.id} vc[${i}] valid hex ${h}`).toBeDefined();
        } else if (vc.kind === 'clearAreas') {
          expect(vc.areas.length, `${s.id} vc[${i}] clearAreas non-empty`).toBeGreaterThan(0);
          for (const a of vc.areas) {
            expect(a.hexes.length, `${s.id} vc[${i}] clearAreas[${a.label}] hexes non-empty`).toBeGreaterThan(0);
            for (const h of a.hexes) expect(st.map.hex(h), `${s.id} vc[${i}] valid hex ${h}`).toBeDefined();
          }
        } else if (vc.kind === 'vpTally') {
          for (const src of vc.sources) {
            if (src.kind === 'controlledHexes') {
              expect(src.hexes.length, `${s.id} vc[${i}] vpTally controlledHexes non-empty`).toBeGreaterThan(0);
              for (const h of src.hexes) expect(st.map.hex(h), `${s.id} vc[${i}] valid hex ${h}`).toBeDefined();
            }
          }
        }
      }
    }
  });

  it('aligns service.theatre with scenarioCatalogEntry(s).theater', () => {
    for (const s of NEW_LOCAL_SCENARIOS) {
      if (s.devOnly) continue;
      const entry = scenarioCatalogEntry(s);
      expect(entry, `${s.id} catalog entry`).not.toBeNull();
      if (!entry) continue;
      const theatre = s.service?.theatre;
      expect(theatre, `${s.id} service.theatre`).toBeDefined();
      if (theatre === 'nw-europe' || theatre === 'eastern-front') {
        expect(entry.theater, `${s.id} (${theatre})`).toBe('eto');
      } else if (theatre === 'pacific') {
        expect(entry.theater, `${s.id} (${theatre})`).toBe('pto');
      } else if (theatre === 'mediterranean') {
        expect(['eto', 'dto'], `${s.id} (${theatre})`).toContain(entry.theater);
      }
    }
  });
});
