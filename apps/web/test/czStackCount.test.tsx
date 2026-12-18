// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { act as reactAct, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { GameState, Piece } from '@asl/engine';
import { ASL_TESTBED_VICTORY_SCENARIO, newGame } from '@asl/content';
import { UNKNOWN_DEF_ID } from '@asl/rules';
import { GE_VS_BR, makeEngine } from '../../../packages/rules/test/fixtures';
import { StackPeek } from '../src/board/StackPeek';
import { blanksBeneath } from '../src/game/lastSeen';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/*
 * The stack card's header counts a concealed enemy stack as high as its body says. In full ASL the stand-in's count is
 * the stack's whole height, "?" included (ASLRB A12.11); in the Starter Kit it is the counters beneath one "?" (SK4 8.3.2).
 */
const standIn = (hex: string, counters: number): Piece => ({ id: `?:ge:${hex}`, defId: UNKNOWN_DEF_ID, side: 'ge', loc: { kind: 'hex', hex }, tags: { concealed: true, counters } });
function card(env: Parameters<typeof StackPeek>[0]['env'], hex: string): { head: string; body: string } {
  const host = document.createElement('div');
  const root = createRoot(host);
  reactAct(() => root.render(createElement(StackPeek, { env, hex, at: { x: 10, y: 10 }, bounds: { w: 800, h: 600 } })));
  const out = { head: host.querySelector('.peek-head .muted')?.textContent ?? '', body: host.textContent ?? '' };
  reactAct(() => root.unmount());
  return out;
}

describe('the header of a concealed enemy stack\'s card', () => {
  const full = (counters: number) => {
    const g = newGame(ASL_TESTBED_VICTORY_SCENARIO, 'cz-count');
    const s: GameState = { ...g.state, pieces: { a: standIn('uS3', counters) } };
    return card(g.engine.env(s), 'uS3');
  };

  it('full ASL: a "?" over two units reads "3 counters", as its row says "3 counters high, "?" included" (A12.11)', () => {
    const c = full(3);
    expect(c.head).toBe('3 counters');
    expect(c.body).toContain('3 counters high, "?" included');
  });

  it('full ASL: two Dummy "?" read "2 counters" (A12.11)', () => {
    const c = full(2);
    expect(c.head).toBe('2 counters');
    expect(c.body).toContain('2 counters high, "?" included');
  });

  it('full ASL: a stack this seat may not inspect reads its top counter plus the counters beneath it (A12.16)', () => {
    const g = newGame(ASL_TESTBED_VICTORY_SCENARIO, 'cz-count');
    const top: Piece = { id: 'l', defId: 'ge.L80', side: 'ge', loc: { kind: 'hex', hex: 'uS3' }, tags: {} };
    const under: Piece = { id: '?u:ge:uS3', defId: UNKNOWN_DEF_ID, side: 'ge', loc: { kind: 'hex', hex: 'uS3' }, tags: { uninspected: true, known: true, counters: 5 } };
    const s: GameState = { ...g.state, pieces: { l: top, u: under } };
    const c = card(g.engine.env(s), 'uS3');
    expect(c.body).toContain('5 counters beneath the top one');
    expect(c.head).toBe('6 counters');
  });

  it('Starter Kit: one "?" over two counters reads "3 counters" (SK4 8.3.2)', () => {
    const { engine, state } = makeEngine({ scenario: GE_VS_BR, pieces: [] });
    const s: GameState = { ...state, pieces: { a: standIn('yK5', 2) } };
    const c = card(engine.env(s), 'yK5');
    expect(c.head).toBe('3 counters');
    expect(c.body).toContain('one "?" over 2 counters');
  });
});

describe('the blank counters the board\'s pile draws beneath a stand-in, as many as the card counts', () => {
  const uninspected = (counters: number): Piece => ({ id: '?u:ge:uS3', defId: UNKNOWN_DEF_ID, side: 'ge', loc: { kind: 'hex', hex: 'uS3' }, tags: { uninspected: true, known: true, counters } });
  it('full ASL: a "?" over two units sits on two blanks, its count of 3 taking the "?" in (A12.11)', () => {
    expect(blanksBeneath(standIn('uS3', 3), true)).toBe(2);
    expect(blanksBeneath(standIn('uS3', 1), true)).toBe(0);
  });
  it('full ASL: an uninspected stack\'s stand-in is only the counters beneath its top one (A12.16)', () => {
    expect(blanksBeneath(uninspected(2), true)).toBe(2);
  });
  it('Starter Kit: one "?" over two counters sits on two blanks (SK4 8.3.2)', () => {
    expect(blanksBeneath(standIn('yK5', 2), false)).toBe(2);
  });
});
