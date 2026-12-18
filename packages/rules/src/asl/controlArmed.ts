import type { Piece, QueryEnv, RuleModule } from '@asl/engine';
import { defOf, isVehicleDef } from '../common/pieces';
import { locationsOf } from '../common/location';
import type { VehicleDef } from '../common/statics';
import { isArmedPersonnel } from './prisoners';
import { rubbleAt } from './rubble';
import { hasInherentCrew } from './victory';

/**
 * Control by armed units (ASLRB A26.11-A26.14; the full ASL answers of `'control.gains'` and `'control.denies'`, which
 * `nextControl` asks of every unit).
 *
 * - A26.11: "a side gains Control ... by occupying it with an armed Good Order Infantry MMC without the presence of an armed
 *   enemy ground unit". Index "Armed": "any Personnel unit is Armed unless currently represented by an Unarmed counter
 *   (A20.54) not possessing a functioning Gun/SW, as is any non-Abandoned vehicle with an Inherent Crew". So a freed Unarmed
 *   squad gains nothing and denies nothing, a prisoner neither (A20.5), and broken and berserk units deny but never gain.
 * - A26.11: "A non-bypassing armed vehicle ... prevents the opponent from gaining Control of the Location/hex/building it
 *   occupies" (the Starter Kit says the same: `controlDenies`' default). Abandonment (D5.42) is not built, so every vehicle
 *   with an inherent crew is armed. Vehicle Bypass is Chapter D: "An armed vehicle in bypass of a building prevents the
 *   opponent from gaining Control of the Location/hex, but not ... of the building" waits for it.
 * - A26.12: an armed vehicle "temporarily gains Control of the Location it presently occupies if that Location is devoid of
 *   armed enemy units" (the SK4 Definitions say Good Order ones), and "A vehicle which Controls the only Location in a hex
 *   also Controls that hex": in a hex with upper Locations (a Two Story House, a pillbox) it Controls its ground Location
 *   only, which no Victory Condition here reads, so the hex is left as it was.
 * - Q&A [Perry Cocke] to A26.14 & B24.1: "If a single hex of a multi-hex building is rubbled, is that rubble hex still part of
 *   the building for purposes of building control ...? No." A unit in a hex rubbled from the ground neither gains nor denies
 *   the building (`asl/rubble.ts` takes a building rubbled whole off the record).
 * - Verified, as built: Control taken on entering, before Defensive First Fire, so a mover broken or eliminated by a Snap
 *   Shot keeps it (A26.11 "need not ... survive Defensive First Fire"; Q&A [K33] to A8.15 & A26.11: broken, "Yes"; KIA, "No"
 *   difference). Ambush or Infiltration eliminating every enemy, then Withdrawal, takes the CC Location (Q&A [K33] to A11.2 &
 *   A26.11): `asl/withdrawal.ts` hands it over as the units withdraw, since the CC counter holds Control until the CC ends.
 */

/** Index "Armed": a non-Abandoned vehicle with an inherent crew (no Abandonment is built, D5.42). */
export function isArmedVehicle(env: QueryEnv, p: Piece): boolean {
  const d = defOf(env, p);
  return isVehicleDef(d) && p.tags['wreck'] !== true && hasInherentCrew(d as VehicleDef);
}

/** Whether a unit is armed for Control (A26.11, Index "Armed"). */
export const isArmedForControl = (env: QueryEnv, p: Piece): boolean => isArmedPersonnel(env, p) || isArmedVehicle(env, p);

/** A hex rubbled from the ground is no longer part of its building (Q&A to A26.14 & B24.1). */
const outOfBuilding = (env: QueryEnv, p: Piece): boolean => p.loc.kind === 'hex' && rubbleAt(env, p.loc.hex)?.from === 0;

export const aslControlArmedModule: RuleModule = {
  id: 'asl.controlArmed',
  ref: 'ASLRB A26.11, A26.12, A26.13, A26.14',
  summary: 'Control by armed units: Unarmed units and prisoners neither gain nor deny it; an armed vehicle denies Infantry Control; an AFV is blocked by any armed enemy and holds the hex only where its Location is the only one; a rubbled hex is out of its building.',
  requires: ['asl.prisoners', 'asl.rubble'],
  install(r) {
    r.contribute({
      id: 'asl.controlArmed.gains',
      query: 'control.gains',
      ref: 'ASLRB A26.11, A26.14; Q&A to A26.14 & B24.1',
      apply(v, { unit, scope }, env) {
        const p = env.state.pieces[unit];
        if (!v || !p) return v;
        return isArmedPersonnel(env, p) && !(scope === 'building' && outOfBuilding(env, p));
      },
    });
    r.contribute({
      id: 'asl.controlArmed.denies',
      query: 'control.denies',
      ref: 'ASLRB A26.11, A26.12; Q&A to A26.14 & B24.1',
      apply(_v, { unit, scope }, env) {
        const p = env.state.pieces[unit];
        if (!p || p.loc.kind !== 'hex') return false;
        return isArmedForControl(env, p) && !(scope === 'building' && outOfBuilding(env, p));
      },
    });
    r.contribute({
      id: 'asl.controlArmed.afvHex',
      query: 'control.afvHex',
      ref: 'ASLRB A26.12, A26.13',
      apply: (v, { hex }, env) => v && locationsOf(env, hex).length === 1,
    });
  },
};
