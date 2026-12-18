import type { Decision, LoggedEvent, Piece, PieceId, QueryEnv, SideId } from '@asl/engine';
import {
  accessibleHexes,
  buildingHexes,
  hexOfLoc,
  locKey,
  moveState,
  mopUpBuildingOf,
  mopUpGuardData,
  mopUpLocs,
  mopUpUncovered,
  mopUpUnitIllegal,
  searchDrm,
  searchers,
  searchHexesData,
  statics,
  uncontrolledHexes,
} from '@asl/rules';
import { t } from '../i18n';

/*
 * The wheel entries and map handles of Searching and Mopping Up (ASLRB A12.152, A12.153, A12.154, A20.23): the Search
 * entry of a moving stack, the hexes it leaves out after the dr, the Mop Up entry of a MMC in a building and the units added
 * to it, the Guard of each unit that surrenders, and the hexes searched this phase. Pure functions of the engine's view,
 * so the app and its tests read the same answers.
 */

const hexName = (h: string) => hexOfLoc(h).replace(/^[a-z]+(?=[A-Z])/, '');
const sgn = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/** The "Search… · 1 MF" entry of the moving stack: its hint gives the drm and what the dr means; `refusal` greys it. */
export function searchEntry(env: QueryEnv, refusal: string | null): { label: string; disabled: string | null; hint: string } | null {
  const ms = moveState(env);
  if (!ms?.hex || ms.vehicle || !statics(env).map.hex(hexOfLoc(ms.hex))) return null;
  const units = searchers(env, ms);
  if (!units.length) return null;
  const { drm, parts } = searchDrm(env, units);
  const own = hexName(ms.hex);
  const n = accessibleHexes(env, ms.hex).length;
  return {
    label: t('game.searchEntries.search'),
    disabled: refusal,
    hint: refusal ?? (drm ? t('game.searchEntries.searchHint', { drm: sgn(drm), parts: parts.join(', '), n, own }) : t('game.searchEntries.searchHintNoDrm', { n, own })),
  };
}

/** One ringed hex of the leave-out step. */
export interface LeaveOutRing {
  hex: string;
  state: 'own' | 'searched' | 'left';
}
/**
 * The leave-out step after the Search dr (A12.152): every Accessible hex ringed, the own hex locked in, a click toggles a
 * hex between searched and left out; the handle at the stack confirms when exactly the Final dr are left out.
 */
export function leaveOutStep(d: Decision, left: readonly string[]): { rings: LeaveOutRing[]; confirm: { enabled: boolean; label: string; leaveOut: string[] }; title: string } {
  const data = searchHexesData(d);
  const chosen = left.filter((h) => data.hexes.includes(h));
  const own = hexOfLoc(data.loc);
  const rings: LeaveOutRing[] = [{ hex: own, state: 'own' }, ...data.hexes.map((h) => ({ hex: h, state: chosen.includes(h) ? ('left' as const) : ('searched' as const) }))];
  const searched = rings.filter((r) => r.state !== 'left').map((r) => hexName(r.hex));
  return {
    rings,
    confirm: { enabled: chosen.length === data.leaveOut, label: t('game.searchEntries.confirm', { count: searched.length }), leaveOut: [...chosen].sort() },
    title: t('game.searchEntries.leaveOutTitle', { dr: data.dr, leaveOut: data.leaveOut, chosen: chosen.length }),
  };
}
/** The next leave-out set after a click on `hex` (the own hex never toggles; a full set takes no more). */
export function toggleLeaveOut(d: Decision, left: readonly string[], hex: string): string[] {
  const data = searchHexesData(d);
  if (!data.hexes.includes(hex)) return [...left];
  if (left.includes(hex)) return left.filter((h) => h !== hex);
  return left.length >= data.leaveOut ? [...left] : [...left, hex];
}

/** A building's name for the wheel: its first and last hexes ("I3–I5"). */
export function buildingName(env: QueryEnv, building: string): string {
  const hs = buildingHexes(env, building);
  return hs.length > 1 ? `${hexName(hs[0]!)}–${hexName(hs[hs.length - 1]!)}` : hexName(hs[0] ?? building);
}

/** The Mop Up entry of a MMC (A12.153): "Mop Up I3–I5 · TI", "Mop Up with…" when one unit cannot reach, or greyed. */
export function mopUpEntry(env: QueryEnv, unit: Piece, side: SideId, check: (units: PieceId[]) => string | null): { label: string; disabled: string | null; hint: string; withMore: boolean } | null {
  if (env.state.phase !== 'PFPh' || env.state.attacker !== side || unit.side !== side) return null;
  const b = mopUpBuildingOf(env, unit);
  if (!b) return null;
  const name = buildingName(env, b);
  const why = check([unit.id]);
  const map = statics(env).map;
  const open = uncontrolledHexes(env, b, side);
  const ranges = open.map((h) => `${hexName(h)} ${unit.loc.kind === 'hex' ? map.distance(unit.loc.hex, h) : '?'}`).join(', ');
  const base = open.length ? t('game.searchEntries.mopUpHintOpen', { ranges }) : t('game.searchEntries.mopUpHintControlled');
  const withMore = !!why && /Mop Up with another unit/.test(why) && !mopUpUnitIllegal(env, unit);
  if (withMore) return { label: t('game.searchEntries.mopUpWith'), disabled: null, hint: t('game.searchEntries.mopUpWithHint', { why, base }), withMore: true };
  return { label: t('game.searchEntries.mopUp', { building: name }), disabled: why, hint: why ?? base, withMore: false };
}

/** "Mop Up with…" on the map: the other MMC of the building that may join, the reach of those chosen, and the confirm. */
export function mopUpWith(env: QueryEnv, side: SideId, chosen: readonly PieceId[], check: (units: PieceId[]) => string | null): { candidates: Piece[]; reach: string[]; uncovered: string[]; ok: string | null } {
  const first = env.state.pieces[chosen[0]!];
  const b = first ? mopUpBuildingOf(env, first) : null;
  if (!b) return { candidates: [], reach: [], uncovered: [], ok: t('game.searchEntries.noUnit') };
  const candidates = Object.values(env.state.pieces)
    .filter((p) => p.side === side && p.loc.kind === 'hex' && mopUpBuildingOf(env, p) === b && !mopUpUnitIllegal(env, p) && !chosen.includes(p.id))
    .sort((x, y) => (x.id < y.id ? -1 : 1));
  const ps = chosen.map((u) => env.state.pieces[u]!).filter(Boolean);
  const map = statics(env).map;
  const reach = [...new Set(mopUpLocs(env, b).map(hexOfLoc))].filter((h) => ps.some((p) => p.loc.kind === 'hex' && map.distance(p.loc.hex, h) <= 2));
  return { candidates, reach, uncovered: mopUpUncovered(env, b, side, ps), ok: check([...chosen]) };
}

/** The Guard handles of the `mopUpGuard` decision: each eligible unit, the most room first (A12.153, A20.51). */
export function guardHandles(env: QueryEnv, d: Decision): { unit: PieceId; hex: string; surrendering: PieceId; hint: string }[] {
  const data = mopUpGuardData(d);
  const who = data.queue[0]!;
  const p = env.state.pieces[who];
  return data.guards.map((g, k) => {
    const gp = env.state.pieces[g]!;
    const hint = p ? t(k === 0 ? 'game.searchEntries.guardFirst' : 'game.searchEntries.guard', { unit: p.defId }) : t(k === 0 ? 'game.searchEntries.guardFirstUnknown' : 'game.searchEntries.guardUnknown');
    return { unit: g, hex: gp.loc.kind === 'hex' ? gp.loc.hex : '', surrendering: who, hint };
  });
}

/**
 * The hexes searched or Mopped Up this phase and what each showed, for the dashed outline and its chip (A12.152, A12.153),
 * from the phase's own events. `hexesOf` names a building's hexes.
 */
export function searchedThisPhase(log: readonly LoggedEvent[], name: (def: string) => string, hexesOf: (building: string) => string[] = () => []): { hex: string; chip: string }[] {
  let start = 0;
  for (let i = log.length - 1; i >= 0; i--)
    if (log[i]!.type === 'turn.phaseStarted') {
      start = i;
      break;
    }
  const out = new Map<string, string>();
  for (const e of log.slice(start)) {
    const p = e.payload as Record<string, unknown>;
    if (e.type === 'asl.search.hexes') for (const h of p['searched'] as string[]) if (!out.has(h)) out.set(h, t('game.searchEntries.nothingFound'));
    if (e.type === 'asl.search.found') {
      const bits: string[] = [];
      const shown = [...(p['units'] as { def: string }[]), ...(p['hidden'] as { def: string }[])].map((u) => name(u.def));
      if (shown.length) bits.push(t('game.searchEntries.shown', { units: shown.join(', ') }));
      if (p['dummies']) bits.push(t('game.searchEntries.dummiesRemoved'));
      if (p['mines'] === 'presence') bits.push(t('game.searchEntries.minefield'));
      if (p['mines'] === 'dummy') bits.push(t('game.searchEntries.dummyMinefield'));
      if ((p['fortified'] as unknown[]).length) bits.push(t('game.searchEntries.fortified'));
      for (const k of p['forts'] as string[]) bits.push(k.toUpperCase());
      out.set(p['hex'] as string, bits.length ? bits.join(' · ') : t('game.searchEntries.nothingFound'));
    }
    if (e.type === 'asl.mopUp.result') {
      const hs = hexesOf(p['building'] as string);
      hs.forEach((h, k) => out.set(h, k === 0 ? (p['secured'] ? t('game.searchEntries.secured') : t('game.searchEntries.notSecured')) : ''));
      for (const l of p['placed'] as string[]) out.set(hexOfLoc(l), t('game.searchEntries.hiddenPlaced'));
    }
  }
  return [...out].map(([hex, chip]) => ({ hex, chip }));
}

export { locKey };
