import type { Decision, HexId, Piece, PieceId, QueryEnv, SideId } from '@asl/engine';
import { HARDEN_DECISION, actionIllegal, carriedBy, carrierOf, defLabel, defOf, directorIllegal, hexNamer, isHeroDef, isHeroic, locOf, statics, type FireMode, type HardenQuestion } from '@asl/rules';

/*
 * Full ASL Heat of Battle in the app (ASLRB A15.1–A15.5, A17.2): the Battle Hardening question on the unit's wheel, a
 * heroic leader's two ways into a fire attack, carrying a wounded man, the markers drawn over heroes, heroic leaders and
 * berserk units, and their StackPeek lines. Pure functions of the game state; every greyed entry carries the engine's
 * reason. The Starter Kit never sets any of these tags, so none of this shows there.
 */

/** A wheel entry with the action it runs; `why` greys it with the engine's reason. */
export interface HobEntry {
  label: string;
  icon: string;
  action: Record<string, unknown> & { type: string };
  hint: string;
  why: string | null;
}

/** A counter as the wheel names it, without its nationality: "4-4-7", "8-1", "hero 1-4-9". */
export function counterShort(env: QueryEnv, defId: string): string {
  const d = statics(env).counters[defId];
  if (!d) return defId;
  if (d.kind === 'leader' && (d as { hero?: { fp: number; range: number } }).hero) {
    const h = (d as { hero: { fp: number; range: number } }).hero;
    return `hero ${h.fp}-${h.range}-${d.morale}`;
  }
  return defLabel(d).replace(/ leader$/, '');
}
/** A piece as the wheel names it: its counter, a wounded hero by his back (1-3-8, ASLRB A17.1). */
export function unitShort(env: QueryEnv, p: Piece | undefined): string {
  if (!p) return '?';
  if (woundedHeroFace(p) && isHeroDef(env, p)) {
    const d = defOf(env, p) as { hero: { fp: number; range: number }; morale: number };
    return `wounded hero ${d.hero.fp}-${d.hero.range - 1}-${d.morale - 1}`;
  }
  return counterShort(env, p.defId);
}

// ------------------------------------------------------------------ Battle Hardening (A15.3)

/** The Battle Hardening question `owner` is asked now (ASLRB A15.3 "can be refused"), with the unit's hex; else null. */
export function hardenQuestion(env: QueryEnv, d: Decision | null | undefined, owner: SideId | null | undefined): (HardenQuestion & { hex: HexId }) | null {
  if (!d || d.kind !== HARDEN_DECISION || !owner || d.owner !== owner) return null;
  const q = d.data as unknown as HardenQuestion;
  const p = env.state.pieces[q.unit];
  if (!p || p.loc.kind !== 'hex') return null;
  return { unit: q.unit, from: q.from, to: q.to, ...(q.cause ? { cause: q.cause } : {}), hex: p.loc.hex as HexId };
}

/**
 * Why the unit is asked (ASLRB A15.1, A15.3), for the panel and the wheel: the resolution that asks waits for the answer,
 * so the attack, the Original 2 and the Heat of Battle DR are not in the log yet. "4-6-7 in M4 rolled an Original 2 on
 * its MC (IFT 1MC): Heat of Battle DR 5 +2 = 7, Battle Hardening."
 */
export function hardenCauseText(env: QueryEnv, q: HardenQuestion & { hex: HexId }): string {
  const who = `${unitShort(env, env.state.pieces[q.unit])} in ${hexNamer(env)(q.hex)}`;
  const c = q.cause;
  if (!c) return `${who}: Battle Hardening (A15.3).`;
  if (c.kind === 'other') return `${who}: ${c.why}.`;
  const by = c.source.startsWith('rally') ? `its Rally DR (${c.source})` : `its MC (${c.source})`;
  const dr = c.drm ? `${c.dr} ${c.drm > 0 ? '+' : '−'}${Math.abs(c.drm)} = ${c.final}` : `${c.final}`;
  return `${who} rolled an Original 2 on ${by}: Heat of Battle DR ${dr}, Battle Hardening (A15.1, A15.3).`;
}

/** The label of the Battle Hardening a unit is offered: "4-4-7 → 4-5-8", "8-1 → 9-1" or "Fanatic" (A15.3, A10.8). */
export function hardenLabel(env: QueryEnv, q: HardenQuestion): string {
  return q.to === 'fanatic' ? 'Battle Harden: Fanatic (A15.3, A10.8)' : `Battle Harden: ${counterShort(env, q.from)} → ${counterShort(env, q.to)} (A15.3)`;
}

/** The wheel entries on the unit asked about Battle Hardening: accept or refuse (ASLRB A15.3). */
export function hardenEntries(env: QueryEnv, d: Decision | null | undefined, owner: SideId | null | undefined, hex: HexId, check: (a: HobEntry['action']) => string | null): HobEntry[] {
  const q = hardenQuestion(env, d, owner);
  if (!q || q.hex !== hex) return [];
  const accept = { type: 'hob.harden', accept: true };
  const refuse = { type: 'hob.harden', accept: false };
  const what =
    q.to === 'fanatic'
      ? `It becomes Fanatic (Morale +1, ASLRB A10.8) and, if broken or pinned, rallies; no loftier status by another Battle Hardening (A15.3)`
      : `It is exchanged for an unbroken, unpinned ${counterShort(env, q.to)}${statics(env).counters[q.to]?.kind === 'leader' ? '' : ' of the same size'}, keeping its fire and move status (A15.3)`;
  return [
    { label: hardenLabel(env, q), icon: '▲', action: accept, hint: `${hardenCauseText(env, q)} ${what}`, why: check(accept) },
    { label: 'Refuse Battle Hardening (A15.3)', icon: '✖', action: refuse, hint: 'Battle Hardening can be refused: the unit stays as it is (ASLRB A15.3)', why: check(refuse) },
  ];
}

/** The map mark of the Battle Hardening question: the unit's hex, ringed, with what the wheel offers. */
export function hardenMark(env: QueryEnv, d: Decision | null | undefined, owner: SideId | null | undefined): { hex: HexId; text: string } | null {
  const q = hardenQuestion(env, d, owner);
  return q ? { hex: q.hex, text: 'Battle Harden? · wheel' } : null;
}

// ------------------------------------------------------------------ the heroic DRM in fire (A15.21, A15.24, A7.531)

export interface FireWay {
  label: string;
  why: string | null;
  hint: string;
}

/**
 * The two ways a heroic leader takes part in a fire attack (ASLRB A15.21: "A heroic leader may not combine his heroic
 * DRM with his leadership DRM"): he directs the FG with his leadership (A7.531), or he fires his inherent FP in it and
 * gives it his heroic -1 (A15.24). Each is greyed with the engine's reason: `directorIllegal` for the direction, and for
 * his own fire the unit's action check and `probe` (the fire rules on a group with him among the firers, null when legal).
 * Null for a leader who is not heroic; a hero counter is no leader and never directs (A15.2).
 */
export function heroicFireWays(
  env: QueryEnv,
  leader: Piece,
  firers: PieceId[],
  opts: { mode: FireMode; rofShot: boolean; probe: (units: PieceId[]) => string | null; parts?: PieceId[] },
): { direct: FireWay; heroic: FireWay } | null {
  if (!isHeroic(leader) || isHeroDef(env, leader)) return null;
  const short = counterShort(env, leader.defId);
  const ldrm = env.query('unit.leadership', { unit: leader.id }, (defOf(env, leader) as { leadership?: number }).leadership ?? 0);
  const drmText = (n: number) => (n > 0 ? `+${n}` : n === 0 ? '±0' : String(n));
  return {
    direct: {
      label: `Directed by the heroic ${short}: ${drmText(ldrm)} (A7.531)`,
      why: directorIllegal(env, leader.id, opts.mode, opts.parts ?? firers, opts.rofShot),
      hint: 'His leadership DRM directs the Fire Group in his Location; then his heroic -1 does not apply (ASLRB A15.21, A7.531)',
    },
    heroic: {
      label: `Heroic ${short}: -1 (A15.24)`,
      why: actionIllegal(env, [leader.id]) ?? opts.probe([...firers.filter((f) => f !== leader.id), leader.id]),
      hint: 'He fires his inherent FP in the attack and gives it -1 for the hero, wherever the Fire Group is; no leadership DRM then (ASLRB A15.21, A15.24)',
    },
  };
}

/** Whether `p` may direct fire at all: a hero counter is not a leader (ASLRB A15.2; Q&A to A7.531 & A15.24). */
export const mayDirect = (env: QueryEnv, p: Piece) => !isHeroDef(env, p);

// ------------------------------------------------------------------ carrying a wounded man (A17.2)

/**
 * The "Be carried by …" entries of the wheel on `hex` for `owner` (ASLRB A17.2: "A Good Order wounded man who is not
 * portaging a SW may be carried by any Good Order MMC at a cost of five PP"): one per wounded SMC of his and each MMC of his
 * Location, in his side's MPh before either moves, greyed with the engine's reason (`check` validates `wound.carry`).
 */
export function carryEntries(env: QueryEnv, d: Decision | null | undefined, owner: SideId | null | undefined, hex: HexId, check: (a: HobEntry['action']) => string | null): HobEntry[] {
  if (!d || d.kind !== 'phase' || !owner || d.owner !== owner || env.state.phase !== 'MPh' || env.state.attacker !== owner) return [];
  const here = Object.values(env.state.pieces)
    .filter((p) => p.side === owner && p.loc.kind === 'hex' && p.loc.hex === hex)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const kindOf = (p: Piece) => statics(env).counters[p.defId]?.kind ?? '';
  const wounded = here.filter((p) => kindOf(p) === 'leader' && Number(p.tags['wounds'] ?? 0) > 0 && !carrierOf(env, p.id) && !p.tags['moved']);
  const out: HobEntry[] = [];
  for (const w of wounded) {
    const loc = locOf(env.state, w);
    for (const c of here.filter((x) => ['squad', 'hs', 'crew'].includes(kindOf(x)) && locOf(env.state, x) === loc)) {
      const action = { type: 'wound.carry', unit: w.id, by: c.id };
      const who = wounded.length > 1 ? `${unitShort(env, w)}: be` : 'Be';
      out.push({
        label: `${who} carried by the ${unitShort(env, c)} (5 PP, A17.2)`,
        icon: '⇡',
        action,
        hint: `The ${unitShort(env, c)} carries him for five PP: they move as one stack on its MF, its portage five PP more (a MF less for each PP over its IPC); his 2 MF leader bonus still applies (ASLRB A17.2, A4.42)`,
        why: check(action),
      });
    }
  }
  return out;
}

// ------------------------------------------------------------------ markers and faces (A15.2, A15.21, A15.4, A17.1)

/** A hero counter's id (`<nation>.hero`), the VASL "Hero" counter (ASLRB A15.2). */
export const isHeroCounterId = (defId: string) => /\.hero$/.test(defId);
/** A wounded hero shows his counter's back, 1-3-8 (ASLRB A17.1), instead of wearing a Wound counter. */
export const woundedHeroFace = (p: Piece) => isHeroCounterId(p.defId) && Number(p.tags['wounds'] ?? 0) > 0;

/**
 * The marker a wound puts on `p`: VASL's Wound counter, the "Wnd Heroic" counter (HeroicB) for a heroic leader, none for a
 * hero (his back is his wounded side).
 */
export function woundMarker(p: Piece): string | null {
  if (!p.tags['wounds']) return null;
  if (isHeroCounterId(p.defId)) return null;
  return p.tags['heroic'] === true ? 'HeroicB' : 'Wound';
}
/** VASL's Heroic counter above a heroic leader who is not wounded (ASLRB A15.21; wounded, `woundMarker` gives HeroicB). */
export const heroicMarker = (p: Piece): string | null => (p.tags['heroic'] === true && !p.tags['wounds'] ? 'Heroic' : null);
/** VASL's Berserk counter above each berserk unit (ASLRB A15.4). */
export const berserkMarker = (p: Piece): string | null => (p.tags['berserk'] === true ? 'Berserk' : null);

/** The StackPeek lines of a hero, a heroic leader, a berserk unit, a carried man and his carrier, each with its marker. */
export function hobLines(env: QueryEnv, p: Piece): { label: string; marker?: string }[] {
  const out: { label: string; marker?: string }[] = [];
  if (p.tags['berserk'] === true) out.push({ label: 'Berserk: Morale 10, 8 MF; charges at the start of its MPh (A15.4)', marker: 'Berserk' });
  if (isHeroDef(env, p)) out.push({ label: 'Hero: -1 to any attack he is part of (A15.24)' });
  else if (isHeroic(p))
    out.push({ label: 'Hero: -1 to any attack he is part of (A15.24); he directs with his leadership or fires with his heroic DRM, never both (A15.21)', ...(p.tags['wounds'] ? {} : { marker: 'Heroic' }) });
  const by = carrierOf(env, p.id);
  if (by) out.push({ label: `carried by the ${unitShort(env, env.state.pieces[by])} (A17.2)` });
  const carried = carriedBy(env, p.id);
  if (carried.length) out.push({ label: `carrying the wounded ${carried.map((c) => unitShort(env, env.state.pieces[c])).join(', ')}: 5 PP (A17.2)` });
  return out;
}


// ------------------------------------------------------------------ the heroic DRM in Close Combat (A15.21, A15.24)

/** A heroic leader's chip in a CC attack: his leadership DRM, or his heroic -1 named on the attack (`heroic`). */
export interface CcHeroicChip {
  unit: PieceId;
  on: boolean;
  label: string;
  hint: string;
}

/** The heroic-DRM chips of a CC attack being declared: one per heroic leader among its attackers (ASLRB A15.21). */
export function ccHeroicChips(env: QueryEnv, at: { attackers: PieceId[]; heroic?: PieceId[] }): CcHeroicChip[] {
  return at.attackers
    .map((id) => env.state.pieces[id])
    .filter((p): p is Piece => !!p && isHeroic(p) && !isHeroDef(env, p))
    .map((p) => {
      const on = !!at.heroic?.includes(p.id);
      const short = counterShort(env, p.defId);
      return {
        unit: p.id,
        on,
        label: on ? `Heroic ${short}: -1 (A15.24)` : `Leadership ${short} (A15.21)`,
        hint: on
          ? 'His heroic -1 applies to this attack instead of his leadership DRM (ASLRB A15.21, A15.24). Click for his leadership instead'
          : 'His leadership DRM applies to this attack. Click to use his heroic -1 instead: a heroic leader may not combine the two (ASLRB A15.21, A15.24)',
      };
    });
}

/** The attack with `unit` named as using his heroic DRM, or no longer (ASLRB A15.21). */
export function toggleHeroicIn<A extends { attackers: PieceId[]; targets: PieceId[]; heroic?: PieceId[] }>(at: A, unit: PieceId): A {
  const cur = at.heroic ?? [];
  const next = cur.includes(unit) ? cur.filter((x) => x !== unit) : [...cur, unit].sort();
  const { heroic: _was, ...rest } = at;
  return (next.length ? { ...rest, heroic: next } : rest) as A;
}
