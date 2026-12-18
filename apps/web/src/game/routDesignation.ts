import type { HexId, PieceId, QueryEnv } from '@asl/engine';
import { hexNamer, hexOfLoc, levelOfLoc, refusedDestinations, routDesignations, routPreview } from '@asl/rules';
import { t } from '../i18n';

/*
 * Full ASL: a routing unit designates its destination at the start of its rout, and again after a re-figure (ASLRB
 * A10.51). The board lights each legal destination faintly with its MF (a building level by a handle on its hex), the
 * pointer over one previews the way there and where Interdiction could fall, and a click designates it; the unit's
 * wheel lists the same choices with the shelters it may not choose, greyed with the engine's reason. In the Starter Kit
 * there is nothing to designate (SK1 3.6) and all of these are empty.
 */

/** The legal destinations in one hex: its ground (or other ground-level Location) and its building levels. */
export interface DestinationMark {
  hex: HexId;
  ground: { to: string; mf: number } | null;
  levels: { to: string; mf: number; level: number }[];
  /** The badge on the hex. */
  text: string;
}

/** The legal destinations of `unit` now, by hex (empty when it has nothing to designate). */
export function destinationMarks(env: QueryEnv, unit: PieceId): Map<HexId, DestinationMark> {
  const marks = new Map<HexId, DestinationMark>();
  for (const d of routDesignations(env, unit)) {
    const hex = hexOfLoc(d.to);
    const m = marks.get(hex) ?? { hex, ground: null, levels: [], text: '' };
    const level = levelOfLoc(d.to);
    if (level > 0) m.levels.push({ to: d.to, mf: d.mf, level });
    else m.ground = { to: d.to, mf: d.mf };
    marks.set(hex, m);
  }
  for (const m of marks.values()) {
    const parts = [...(m.ground ? [t('game.routDesignation.groundMf', { mf: m.ground.mf })] : []), ...m.levels.map((l) => t('game.routDesignation.levelMf', { level: l.level, mf: l.mf }))];
    m.text = t('game.routDesignation.badge', { parts: parts.join(' / ') });
  }
  return marks;
}

/** What a click on `hex` designates: its ground destination, else its lowest level (the handle picks a level). */
export function clickDestination(marks: Map<HexId, DestinationMark>, hex: HexId): string | null {
  const m = marks.get(hex);
  return m ? (m.ground?.to ?? m.levels[0]?.to ?? null) : null;
}

/** A wheel entry for a destination: legal ("Rout toward ...") or greyed with why. */
export interface DestinationEntry {
  to: string;
  label: string;
  disabled: boolean;
  hint: string;
}

/** The unit's wheel entries: each legal destination with its MF, then up to `limit` shelters it may not choose, with why. */
export function destinationEntries(env: QueryEnv, unit: PieceId, limit = 4): DestinationEntry[] {
  const name = hexNamer(env);
  const legal = routDesignations(env, unit).map((d) => ({
    to: d.to,
    label: t('game.routDesignation.toward', { to: name(d.to), mf: d.mf }),
    disabled: false,
    hint: t('game.routDesignation.towardHint', { to: name(d.to) }),
  }));
  if (!legal.length) return [];
  const refused = refusedDestinations(env, unit, limit).map((r) => ({ to: r.to, label: t('game.routDesignation.towardRefused', { to: name(r.to) }), disabled: true, hint: r.why }));
  return [...legal, ...refused];
}

/** The pointer over a legal destination: the way there (as hex-to-hex arrows), its MF, and where Interdiction could fall. */
export function destinationPreview(env: QueryEnv, unit: PieceId, to: string): { arrows: { from: HexId; to: HexId }[]; interdiction: HexId[]; text: string } | null {
  const p = routPreview(env, unit, to);
  if (!p) return null;
  const name = hexNamer(env);
  const arrows: { from: HexId; to: HexId }[] = [];
  for (let i = 1; i < p.path.length; i++) {
    const a = hexOfLoc(p.path[i - 1]!);
    const b = hexOfLoc(p.path[i]!);
    if (a !== b) arrows.push({ from: a, to: b });
  }
  const interdiction = [...new Set(p.interdiction.map((l) => hexOfLoc(l)))];
  const via = p.path.slice(1, -1).map(name);
  const params = { to: name(to), mf: p.mf, via: via.join(', '), hexes: interdiction.map(name).join(', ') };
  const text = via.length
    ? interdiction.length ? t('game.routDesignation.previewViaInterdiction', params) : t('game.routDesignation.previewVia', params)
    : interdiction.length ? t('game.routDesignation.previewInterdiction', params) : t('game.routDesignation.preview', params);
  return { arrows, interdiction, text };
}
