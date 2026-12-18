import { describe, expect, it } from 'vitest';
import { orderUnits } from '../src/game/orderUnits';

describe('the units a wheel order applies to (ASLRB A12.11)', () => {
  const cz = (id: string) => id.startsWith('q');
  const stack = ['ldr', 'sq', 'q1'];

  it('some of a concealed stack\'s units ticked: those units alone, never its "?"', () => {
    // The stack card ticks the "?" with the units and the player cannot untick it.
    expect(orderUnits(stack, ['sq', 'q1'], cz)).toEqual(['sq']);
    expect(orderUnits(stack, ['ldr', 'q1'], cz)).toEqual(['ldr']);
  });

  it('every unit ticked, the "?" alone, or nothing ticked: the whole stack with its "?"', () => {
    expect(orderUnits(stack, ['ldr', 'sq', 'q1'], cz)).toEqual(stack);
    expect(orderUnits(stack, ['ldr', 'sq'], cz)).toEqual(stack);
    expect(orderUnits(stack, ['q1'], cz)).toEqual(stack);
    expect(orderUnits(stack, [], cz)).toEqual(stack);
  });

  it('a Dummy stack moves whole; a stack with no "?" takes the ticked units as they are', () => {
    expect(orderUnits(['q1', 'q2'], ['q1'], cz)).toEqual(['q1', 'q2']);
    expect(orderUnits(['ldr', 'sq'], ['sq', 'elsewhere'], cz)).toEqual(['sq']);
  });
});
