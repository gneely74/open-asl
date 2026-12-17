import { describe, expect, it } from 'vitest';
import { DEMO_VEHICLES_SCENARIO, newGame } from '@asl/content';
import type { Piece } from '@asl/engine';
import { hiddenMalfunctions } from '../src/board/BoardView';
import { statusOf } from '../src/board/StackPeek';

const piece = (id: string, defId: string, side: string, tags: Piece['tags'] = {}): Piece => ({ id, defId, side, loc: { kind: 'hex', hex: 'yR4' }, tags });
const held = (id: string, defId: string, side: string, by: string, tags: Piece['tags'] = {}): Piece => ({ id, defId, side, loc: { kind: 'held', by }, tags });

function envWith(pieces: Piece[]) {
  const { engine, state } = newGame(DEMO_VEHICLES_SCENARIO, 'hidden-malf', { los: 'grid' });
  return engine.env({ ...state, pieces: Object.fromEntries(pieces.map((p) => [p.id, p])) });
}

describe('the amber chip counts the malfunctioned weapons a stack does not show', () => {
  it("counts a vehicle's malfunctioned MG", () => {
    const tank = piece('tank', 'ge.pzvie', 'ge');
    const env = envWith([tank, held('cmg', 'ge.pzvie.cmg', 'ge', 'tank', { malf: true }), held('bmg', 'ge.pzvie.bmg', 'ge', 'tank')]);
    expect(hiddenMalfunctions(env, [tank])).toBe(1);
  });

  it("never counts a wreck's weapons: they were eliminated with the vehicle (SK4 7.4)", () => {
    const wreck = piece('tank', 'ge.pzvie', 'ge', { wreck: true, malf: true });
    const squad = piece('squad', 'am.747', 'am');
    const env = envWith([wreck, held('cmg', 'ge.pzvie.cmg', 'ge', 'tank', { malf: true }), squad]);
    expect(hiddenMalfunctions(env, [wreck, squad])).toBe(0);
  });

  it('counts a malfunctioned SW under another counter, not one on top', () => {
    const lmg = piece('lmg', 'ge.LMG', 'ge', { malf: true });
    const squad = piece('squad', 'ge.467', 'ge');
    const env = envWith([lmg, squad]);
    expect(hiddenMalfunctions(env, [lmg, squad])).toBe(1);
    expect(hiddenMalfunctions(env, [squad, lmg])).toBe(0);
  });

  it('the hover card gives a wreck no MG states either, only "wreck"', () => {
    const tank = piece('tank', 'ge.pzvie', 'ge', { vca: 0, ca: 1 });
    const live = envWith([tank, held('cmg', 'ge.pzvie.cmg', 'ge', 'tank', { malf: true })]);
    expect(statusOf(live, tank).map((x) => x.label)).toContain('CMG malfunctioned');
    const wreck = { ...tank, tags: { ...tank.tags, wreck: true } };
    const dead = envWith([wreck, held('cmg', 'ge.pzvie.cmg', 'ge', 'tank', { malf: true })]);
    expect(statusOf(dead, wreck).map((x) => x.label)).toEqual(['wreck']);
  });
});
