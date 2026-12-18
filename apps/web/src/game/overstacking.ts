import type { PieceId, QueryEnv, SideId } from '@asl/engine';
import { advanceTerms, defOf, hexOfLoc, isKnownTo, levelOfLoc, locOf, otherSide, overstackBy, overstackEntryMf, pieceLabel, type MoveState } from '@asl/rules';
import { t } from '../i18n';

/*
 * What a player sees of full ASL overstacking (ASLRB A5.1, A5.11, A5.12, A5.131, A5.132, A4.72, A10.62). No step asks for a
 * confirmation: the board marks every overstacked Location, a step or advance into one names its extra MF and what it
 * brings, and the fire and CC panels list the DRM. Pure functions of the engine's view, so the app and its tests read the
 * same answers. Full ASL only: the Starter Kit has a hard cap (its steps are refused instead).
 */

const hexName = (h: string) => hexOfLoc(h).replace(/^[a-z]/, '');
/** The Location's name: its hex, and its level when above the ground. */
const locName = (loc: string) => (levelOfLoc(loc) > 0 ? t('game.overstacking.hexLevel', { hex: hexName(loc), level: levelOfLoc(loc) }) : hexName(loc));

/** A board badge on an overstacked Location. */
export interface OverstackBadge {
  hex: string;
  loc: string;
  side: SideId;
  text: string;
  hint: string;
}

/**
 * Each Location a side has overstacked, as `viewer` knows it (null: every unit the view holds): "OVERSTACKED +1", the A5.12
 * attack penalty (Personnel and vehicles beyond the limits). Hidden units of the other side never count for a viewer.
 */
export function overstackBadges(env: QueryEnv, viewer: SideId | null): OverstackBadge[] {
  const seen = new Set<string>();
  const out: OverstackBadge[] = [];
  const pieces = Object.values(env.state.pieces)
    .filter((p) => p.loc.kind === 'hex' && (viewer === null || p.side === viewer || isKnownTo(env, p, viewer)))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const p of pieces) {
    const loc = locOf(env.state, p);
    if (!loc || seen.has(`${loc}|${p.side}`)) continue;
    seen.add(`${loc}|${p.side}`);
    const o = overstackBy(env, loc, p.side, viewer ?? undefined);
    if (o.personnel + o.vehicles === 0) continue;
    const n = o.personnel + o.vehicles;
    const params = {
      where: locName(loc),
      n,
      drm: o.personnel,
      personnel: t('game.overstacking.squadEquivalents', { count: o.personnel }),
      vehicles: t('game.overstacking.vehicles', { count: o.vehicles }),
    };
    out.push({
      hex: hexOfLoc(loc),
      loc,
      side: p.side,
      text: levelOfLoc(loc) > 0 ? t('game.overstacking.badgeLevel', { n, level: levelOfLoc(loc) }) : t('game.overstacking.badge', { n }),
      hint: o.personnel && o.vehicles ? t('game.overstacking.hintBoth', params) : o.personnel ? t('game.overstacking.hintPersonnel', params) : t('game.overstacking.hintVehicles', params),
    });
  }
  return out;
}

/** The A5.11 note on a step of the moving stack into `to`: its extra MF and what overstacking brings, or null. */
export function overstackStepNote(env: QueryEnv, ms: MoveState, to: string): { badge: string; warning: string } | null {
  const side = env.state.attacker;
  const mf = overstackEntryMf(env, to, ms.vehicle ? [] : ms.units, side);
  if (mf <= 0) return null;
  const cost = env.query('move.stepCost', { ms, to }, 1);
  const after = ms.vehicle ? null : overstackAfter(env, to, ms.units, side);
  return {
    badge: t(ms.vehicle ? 'game.overstacking.stepMp' : 'game.overstacking.stepMf', { cost, mf }),
    warning: after
      ? t('game.overstacking.overstacks', { hex: hexName(to), n: after })
      : t(ms.vehicle ? 'game.overstacking.enterMp' : 'game.overstacking.enterMf', { hex: hexName(to), mf }),
  };
}

/** By how much `side` would overstack `loc` once `movers` are in it (FRU): the A5.11 MF less the Known enemy's own excess. */
function overstackAfter(env: QueryEnv, loc: string, movers: PieceId[], side: SideId): number {
  return Math.max(0, overstackEntryMf(env, loc, movers, side) - overstackBy(env, loc, otherSide(env.state, side), side).personnel);
}

/**
 * The note on an advance of `units` into `to` (A5.11, A4.72): its cost when overstacking adds to it, and who becomes CX
 * ("4 MF: the 4-4-7 becomes CX (A4.72)"); null when neither applies.
 */
export function advanceNote(env: QueryEnv, units: PieceId[], to: string): string | null {
  const terms = advanceTerms(env, units, to).filter((a) => Number.isFinite(a.cost));
  if (!terms.length) return null;
  const extra = overstackEntryMf(env, to, units, env.state.attacker);
  const cx = terms.filter((a) => a.cx && !env.state.pieces[a.unit]?.tags['cx']);
  if (!extra && !cx.length) return null;
  const cost = Math.max(...terms.map((a) => a.cost));
  const who = cx.map((a) => shortName(env, a.unit)).join(', ');
  if (!cx.length) return t('game.overstacking.advance', { cost, extra });
  return extra ? t('game.overstacking.advanceCxExtra', { cost, extra, who, count: cx.length }) : t('game.overstacking.advanceCx', { cost, who, count: cx.length });
}

/** A counter's short name: "4-6-7", "PzKpfw IVF2". */
function shortName(env: QueryEnv, id: PieceId): string {
  const p = env.state.pieces[id];
  if (!p) return id;
  const d = defOf(env, p) as { kind: string; fp?: number; range?: number; morale?: number };
  if ((d.kind === 'squad' || d.kind === 'hs' || d.kind === 'crew') && d.fp !== undefined) return `${d.fp}-${d.range}-${d.morale}`;
  return pieceLabel(env, p).replace(/^\S+ /, '').replace(/ leader$/, '');
}

/**
 * The enemy vehicles a Vehicle Target Type shot (or a PF) at `loc` must name one of (A5.2): each with its label; empty when
 * the Location holds at most one (the shot takes it).
 */
export function vehicleTargets(env: QueryEnv, loc: string, side: SideId): { id: PieceId; label: string }[] {
  const ids = env.query('ordnance.vttTargets', { target: loc, side }, [] as PieceId[]);
  return ids.map((id) => ({ id, label: shortName(env, id) }));
}

/** The log line of an A5.132 dr after a Vehicle Target Type miss. */
export function strayHitText(p: { target: string; by: number; vehicles: number; dr: number; hit: string | null }, name: (id: string) => string): string {
  const params = { target: name(p.target).replace(/^\S+ /, ''), by: p.by, vehicles: p.vehicles, dr: p.dr };
  return p.hit ? `  ↯ ${t('game.overstacking.strayHit', { ...params, hit: name(p.hit).replace(/^\S+ /, '') })}` : `  ↯ ${t('game.overstacking.strayMiss', params)}`;
}
