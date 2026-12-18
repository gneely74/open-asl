import type { HexId, Piece, QueryEnv, SideId } from '@asl/engine';
import { hasLos, locKey, mgAsOrdnance, vehicle, type Statics } from '@asl/rules';

/**
 * Whether a MG in `hex` has an AFV to fire at as ordnance (SK4 4.1, at Normal Range only; ASLRB D3.54 for a vehicle's MA
 * MG): an enemy AFV `side` sees, not a wreck, within the MG's range and in LOS of the Location of the unit holding it (an
 * upper building level sees over what blocks the ground). With none, no "Fire MG at a vehicle" entry is offered.
 */
export function mgAfvInReach(env: QueryEnv, side: SideId, hex: HexId, w: Piece): boolean {
  const range = mgAsOrdnance(env, w)?.maxRange ?? 0;
  const map = (env.statics as Statics).map;
  const holder = w.loc.kind === 'held' ? env.state.pieces[w.loc.by] : undefined;
  const from = holder?.loc.kind === 'hex' ? locKey(holder.loc) : hex;
  return Object.values(env.state.pieces).some(
    (p) =>
      p.side !== side &&
      p.loc.kind === 'hex' &&
      !!vehicle(env, p) &&
      p.tags['wreck'] !== true &&
      env.query('piece.visibleTo', { piece: p.id, viewer: side }, true) &&
      map.distance(hex, p.loc.hex) <= range &&
      hasLos(env, from, locKey(p.loc)),
  );
}
