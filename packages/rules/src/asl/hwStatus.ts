import type { Piece } from '@asl/engine';

/**
 * The Human Wave's piece tags (ASLRB A25.23–A25.2321), read by the rules a HW Unit is exempt from or changes (Heat of
 * Battle, Lax, the DR a PTC needs). `asl/humanWave.ts` sets and clears them.
 * - `humanWave`: 'active' while the unit is a HW Unit (A25.234), 'ended' once it is not; gone at the end of the Player Turn
 *   (its +1 Morale and Lax status last that long, A25.23).
 * - `hwRange`: the Range counter (A25.2321), gone when the unit decreases its range to the HW Hex Grain or the MPh ends.
 */
export const HW_TAG = 'humanWave';
export const HW_RANGE_TAG = 'hwRange';

/** A HW Unit now: part of the Human Wave (exempt from Heat of Battle, PAATC and pin results, A25.23). */
export const isHwActive = (p: Piece | undefined): boolean => p?.tags[HW_TAG] === 'active';
/** Part of a Human Wave this Player Turn: +1 Morale unless broken, and Lax (A25.23). */
export const isHwUnit = (p: Piece | undefined): boolean => !!p && p.tags[HW_TAG] !== undefined;
