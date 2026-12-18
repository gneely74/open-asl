import { describe, expect, it } from 'vitest';
import { GE_VS_BR, makeEngine, type PieceSpec } from '../../../packages/rules/test/fixtures';
import { mgAfvInReach } from '../src/game/mgAfv';

/*
 * "Fire LMG at a vehicle" is offered only with an AFV to fire at: an Infantry MG attacks an AFV as ordnance at Normal Range
 * only (SK4 4.1), so an enemy AFV beyond the MG's range, out of its LOS, or a wreck gives it no entry.
 */
describe('an Infantry MG has an AFV to fire at as ordnance', () => {
  const bed = (tank: Partial<PieceSpec> | null, terrain: Record<string, { terrain: string }> = {}) => {
    const { engine, state } = makeEngine({
      scenario: GE_VS_BR,
      terrain,
      pieces: [
        { id: 'b1', def: 'br.457', side: 'br', hex: 'yK5' },
        { id: 'lmg', def: 'br.LMG', side: 'br', heldBy: 'b1' },
        ...(tank ? [{ id: 't', def: 'ge.pzivf2', side: 'ge', hex: 'yK8', tags: { vca: 0, ca: 0 }, ...tank } as PieceSpec] : []),
      ],
    });
    return mgAfvInReach(engine.env(state), 'br', 'yK5', state.pieces['lmg']!);
  };
  it('an AFV within range and in LOS', () => expect(bed({})).toBe(true));
  it('no AFV on the map', () => expect(bed(null)).toBe(false));
  it('an AFV beyond the LMG\'s range (7)', () => expect(bed({ hex: 'yT5' })).toBe(false));
  it('an AFV behind woods', () => expect(bed({}, { yK6: { terrain: 'woods' }, yK7: { terrain: 'woods' } })).toBe(false));
  it('a wreck', () => expect(bed({ tags: { wreck: true } })).toBe(false));
});
