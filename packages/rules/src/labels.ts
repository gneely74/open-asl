import type { GameState, Piece } from '@asl/engine';
import { defOf } from './common/pieces';
import type { CounterDef, ScenarioDef } from './common/statics';
import { gunIdents } from './sk2/status';
import { forcePieceIds } from './sk1/scenario';

/*
 * Names for people: counters, pieces, sides, phases and hexes as the log, the ledger and the
 * after action report write them. Shared by the web app and the Cloud Functions.
 */

const SUPERSCRIPT: Record<number, string> = { 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵' };

export const NATION: Record<string, string> = { ge: 'German', ru: 'Russian', am: 'American', br: 'British', al: 'Allied Minor', it: 'Italian', ax: 'Axis Minor', ja: 'Japanese' };
const NAT_RE = Object.keys(NATION).join('|');

/** The name of a counter nationality the way the scenario card uses it (its Allied Minor counters may be "Greek"). */
export function nationName(env: { statics: unknown }, nationality: string): string {
  const sc = (env.statics as { scenario?: ScenarioDef } | undefined)?.scenario;
  return sc?.nationalityNames?.[nationality] ?? NATION[nationality] ?? nationality;
}

/** A side's name: the card's ("Allied"), else its nationality's. */
export function sideNameOf(env: { statics: unknown }, side: string): string {
  const sc = (env.statics as { scenario?: ScenarioDef } | undefined)?.scenario;
  return sc?.sides.find((s) => s.side === side)?.name ?? NATION[side] ?? side;
}

export const PHASE_NAME: Record<string, string> = {
  setup: 'Setup',
  RPh: 'Rally Phase',
  PFPh: 'Prep Fire Phase',
  MPh: 'Movement Phase',
  DFPh: 'Defensive Fire Phase',
  AFPh: 'Advancing Fire Phase',
  RtPh: 'Rout Phase',
  APh: 'Advance Phase',
  CCPh: 'Close Combat Phase',
};

export function defLabel(d: CounterDef): string {
  switch (d.kind) {
    case 'squad':
    case 'hs':
    case 'crew':
      // Full ASL: the white Unarmed counter, printed "(1)-0-6" (ASLRB A20.5).
      if (d.unarmed) return d.kind === 'hs' ? 'Unarmed HS' : 'Unarmed squad';
      return `${d.fp}${d.smoke ? SUPERSCRIPT[d.smoke] ?? `^${d.smoke}` : ''}-${d.range}-${d.morale}${d.kind === 'hs' ? ' HS' : d.kind === 'crew' ? ' crew' : ''}`;
    case 'leader':
      if (d.hero) return `${d.hero.fp}-${d.hero.range}-${d.morale} hero`;
      // The Commissar counters (ASLRB A25.22): "9-0 Commissar".
      return `${d.morale}${d.leadership > 0 ? '+' : '-'}${Math.abs(d.leadership)} ${d.commissar ? 'Commissar' : 'leader'}`;
    case 'sw':
      // A Light Mortar by its caliber, as the chart names it: "50* MTR".
      return d.type === 'MTR' && d.ordnance ? `${d.ordnance.caliber}${d.ordnance.barrel ?? ''} MTR` : d.type;
    case 'gun':
      return `${d.caliber}${d.barrel ?? ''} ${d.type} Gun`;
    case 'vehicle':
      return d.name;
    case 'unknown':
      return d.big ? 'concealed stack (5/8")' : 'concealed stack';
  }
}

/**
 * Curated recognition names, fixed to the original OB slot, never player-editable.
 * Use the scenario rather than surviving pieces so casualties, ELR and battle hardening
 * cannot move the name to another leader. This also works for saved games and replays.
 */
export function leaderName(env: { statics: unknown }, p: Piece | undefined): string | undefined {
  if (!p || defOf(env, p).kind !== 'leader') return undefined;
  const sc = (env.statics as { scenario?: ScenarioDef }).scenario;
  if (!sc) return undefined;
  return scenarioLeaderName(sc, p.id);
}

const LEADER_NAMES = [
  ['am.L80', 'Franklund'],
  ['am.L81', 'Sgt Ulen'],
  ['am.L91', 'Stewart'],
  ['br.L80', 'Ambrose'],
  ['ge.L70', 'Wily'],
  ['ge.L91', 'Marell'],
  ['ru.L80', 'Owlx'],
  ['ru.L81', 'Kluykov'],
] as const;

/** The same recognition name before a game exists, for a counter in the briefing's OB. */
export function scenarioLeaderName(sc: ScenarioDef, pieceId: string): string | undefined {
  for (const [defId, name] of LEADER_NAMES) {
    for (const [fi, force] of sc.forces.entries()) {
      const ui = force.units.findIndex((u) => u.def === defId && u.count > 0);
      if (ui < 0) continue;
      if (pieceId === forcePieceIds(force.side, fi, ui, defId, 1)[0]) return name;
      break; // Only the first original slot for each recognition name.
    }
  }
  return undefined;
}

export function pieceLabel(env: { statics: unknown; state: GameState }, p: Piece | undefined): string {
  if (!p) return '?';
  const d = defOf(env, p);
  // An Unarmed counter has no nationality of its own (ASLRB A20.5): it is named for its side's.
  const nat = d.nationality === 'x' ? ((env.statics as { scenario?: { sides: { side: string; nationality: string }[] } }).scenario?.sides.find((s) => s.side === p.side)?.nationality ?? d.nationality) : d.nationality;
  const base = `${nationName(env, nat)} ${defLabel(d)}`;
  const name = leaderName(env, p);
  if (name) return `${base} (${name})`;
  // Guns (and vehicles) of one type on a side are told apart by their letter (as on the board), once there are two.
  if ((d.kind === 'gun' || d.kind === 'vehicle') && Object.values(env.state.pieces).filter((q) => q.side === p.side && q.defId === p.defId).length > 1) return `${base} ${gunIdents(env.state, env).get(p.id) ?? ''}`.trim();
  return base;
}

/**
 * A hex as players name it: on a map of one board without its board letter (yN5 → N5), on a map of several boards with it
 * (yN5), since another board has an N5 too (two hexes may share a name, so a hex keeps its board letter wherever a player
 * reads it, as the cards write it). A full ASL Location id names its level, e.g. uK4:1 → K4 level 1.
 */
export function hexName(env: { statics: unknown }, hex: string): string {
  return scenarioHexName((env.statics as { scenario?: ScenarioDef } | undefined)?.scenario, hex);
}

/** `hexName` for a scenario not yet in play (the briefing): by the card's boards. */
export function scenarioHexName(scenario: Pick<ScenarioDef, 'boards'> | undefined, hex: string): string {
  const keep = (scenario?.boards.length ?? 1) > 1;
  const name = (h: string) => (keep ? h : h.replace(/^[a-z]/, ''));
  const i = hex.indexOf(':');
  if (i < 0) return name(hex);
  const rest = hex.slice(i + 1);
  return `${name(hex.slice(0, i))} ${/^\d+$/.test(rest) ? `level ${rest}` : rest === 'cave' ? 'Cave' : rest}`;
}

/** `hexName` bound to a scenario, for `hexes.map(hexLabel)` and the like. */
export const hexNamer =
  (env: { statics: unknown }) =>
  (hex: string): string =>
    hexName(env, hex);

/** Where a piece is, for messages: its hex (a held SW: its holder's hex). */
function whereIs(env: { statics: unknown; state: GameState }, p: Piece): string | null {
  if (p.loc.kind === 'hex' || p.loc.kind === 'offboard') return p.loc.hex ? hexName(env, p.loc.hex) : null;
  if (p.loc.kind === 'held') {
    const by = env.state.pieces[p.loc.by];
    return by ? whereIs(env, by) : null;
  }
  return null;
}

/** Any dotted token that might be a piece id, e.g. "ge.1.0.ge.467.1" or "ge.1.0.ge.467.1.sw1". */
const ID_RE = /\b[a-z]{2}\.[A-Za-z0-9.]+/g;
/** A hex id ("yN5"), or a full ASL Location id ("uK4:1", "uK4:pb"). */
const HEX_RE = /\b[a-z][A-Z]{1,2}\d{1,2}(?::(?:\d+|pb|cave|roof|bridge)\b)?(?!\w)/g;
/**
 * A scenario piece's id spells its counter ("am.0.2.am.747.1": side, force, unit, counter, number). One the view in hand
 * does not hold is a piece out of the reader's sight: it is named "?", never by its id (ASLRB A12.1 footnote 18).
 */
const SCENARIO_ID_RE = /^[a-z]{2}\.\d+\.\d+\.[a-z]{2}\./;
const unseen = (tok: string) => (SCENARIO_ID_RE.test(tok) ? '?' : tok);

/**
 * Engine messages name pieces by id ("ge.1.0.ge.467.1") and hexes with their board letter
 * ("yN5", a Location "uK4:1"). Rewrite them for people: "German 4-6-7 in N5", "N5" (on a map of several boards "yN5", as
 * hexName), "K4 level 1", nation names for side codes.
 */
export function humanize(env: { statics: unknown; state: GameState }, text: string): string {
  return text
    .replace(ID_RE, (tok) => {
      // A sentence's own full stop may trail the id.
      const id = tok.replace(/\.+$/, '');
      const rest = tok.slice(id.length);
      const p = env.state.pieces[id];
      if (!p) return tok;
      const at = whereIs(env, p);
      return (at ? `${pieceLabel(env, p)} in ${at}` : pieceLabel(env, p)) + rest;
    })
    .replace(HEX_RE, (id: string) => hexName(env, id))
    .replace(new RegExp(`\\((${NAT_RE})\\)`, 'g'), (_, s: string) => `(${sideNameOf(env, s)})`)
    .replace(new RegExp(`\\bCC (${NAT_RE})\\b`, 'g'), (_, s: string) => `CC: ${sideNameOf(env, s)}`);
}


/** Replace every piece id in a text with the counter's name (no location, unlike humanize). */
export function nameIds(env: { statics: unknown; state: GameState }, text: string): string {
  return text.replace(ID_RE, (tok) => {
    const id = tok.replace(/\.+$/, '');
    const p = env.state.pieces[id];
    return p ? pieceLabel(env, p) + tok.slice(id.length) : tok;
  });
}
