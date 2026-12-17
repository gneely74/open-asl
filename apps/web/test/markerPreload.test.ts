import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PRELOADED_MARKERS } from '../src/board/BoardView';

/*
 * The board draws a counter from a loaded texture only: an image named in the drawing code but never loaded is skipped,
 * counter and ring alike. Every marker the board draws by a literal name is in the preload list (the HW Direction counter
 * of A25.231 was not).
 */
describe('marker art loaded before the board draws it', () => {
  it('every texture(markerImage(\'…\')) literal in BoardView is preloaded', () => {
    const src = readFileSync(new URL('../src/board/BoardView.tsx', import.meta.url), 'utf8');
    const named = [...src.matchAll(/texture\(markerImage\('([^']+)'\)\)/g)].map((m) => m[1]!);
    expect(named).toContain('HumanDir');
    for (const m of named) expect(PRELOADED_MARKERS as readonly string[], m).toContain(m);
  });

  it('the Human Wave, Range, H-t-H CC and Melee counters are preloaded (A25.23, A25.2321, A25.43)', () => {
    for (const m of ['HumanDir', 'HumanWave', 'HumanWaveB', 'Hexgrain', 'H2HCC', 'H2H', 'CC', 'Melee']) expect(PRELOADED_MARKERS as readonly string[]).toContain(m);
  });
});
