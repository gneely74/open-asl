import type { HexId, Piece, QueryEnv, SideId } from '@asl/engine';
import { capturedFrom, controlState, defOf, heldCvp, isGuarded, isPrisoner, isWreck, otherSide, sideNameOf, statics, vehicleVpParts, type VehicleDef } from '@asl/rules';

/*
 * The hover card's victory lines in full ASL (ASLRB A26.212, A26.213, A26.222, A20.1): what a vehicle or Gun is worth,
 * a captured Gun's CVP to its captor, a prisoner's CVP and whether it doubles at the end. All of it is public: the
 * ledger is kept in the open (A26.22) and the piece is on the card only when the viewer sees it.
 */

/** "the German side": one form for a side whatever its card name ("Allied", "German"), singular with every verb. */
const theSide = (env: QueryEnv, side: SideId) => `the ${sideNameOf(env, side)} side`;

export function victoryLines(env: QueryEnv, p: Piece): string[] {
  if (statics(env).scenario.ruleset !== 'full-asl') return [];
  const d = defOf(env, p);
  const out: string[] = [];
  if (d.kind === 'vehicle' && !isWreck(p)) {
    const v = vehicleVpParts(env, p, d as VehicleDef);
    const total = v.base + v.ma + v.af + v.crew;
    const parts = [`${v.base}`, `MA ${v.ma}${v.ma ? '' : ' (none working)'}`, ...((d as VehicleDef).unarmored ? [] : [`AF ${v.af}`]), ...(v.crew ? [`crew ${v.crew}`] : [])];
    out.push(`worth ${total} VP: ${parts.join(' + ')} (A26.212, A26.213)`);
  }
  if (d.kind === 'gun') {
    const from = capturedFrom(p);
    if (from) {
      const held = heldCvp(env, p.id);
      out.push(`captured from ${theSide(env, from)}: ${held} CVP to ${theSide(env, p.side)} while held, double at the end; lost if ${theSide(env, from)} Recovers it (A26.222)`);
    } else out.push('worth 2 CVP (A26.212)');
  }
  if (isPrisoner(p)) {
    const held = heldCvp(env, p.id);
    const captor = theSide(env, otherSide(env.state, p.side)!);
    if (held > 0)
      out.push(
        isGuarded(p)
          ? `prisoner: ${held} CVP to ${captor}, double at the end if still guarded (A26.222, A20.1)`
          : `prisoner, abandoned: ${held} CVP to ${captor}, not doubled at the end: no longer under guard (A20.1, A20.53)`,
      );
  }
  return out;
}

/**
 * Who Controls a hex, for the hex hover in full ASL (ASLRB A26.1, A26.11-A26.14): its own Control, else its building's.
 * Read from the state in hand, which is the seat's own view (A26.15: Control by a hidden or concealed unit is not
 * declared), never the truth: "Controlled by: German", "Controlled by: nobody". Null off the map or outside full ASL.
 */
export function controlLine(env: QueryEnv, hex: HexId): string | null {
  if (statics(env).scenario.ruleset !== 'full-asl') return null;
  const h = statics(env).map.hex(hex);
  if (!h) return null;
  const ctl = controlState(env);
  const side = ctl.hexes[h.id] ?? (h.buildingId ? ctl.buildings[h.buildingId] : undefined);
  return `Controlled by: ${side ? sideNameOf(env, side) : 'nobody'} (A26.1)`;
}
