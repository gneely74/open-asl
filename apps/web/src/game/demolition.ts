import type { HexId, Piece, PieceId, QueryEnv, SideId } from '@asl/engine';
import {
  DC_TK,
  dcSetChoices,
  dcThrowerChoices,
  dcThrownAfph,
  defOf,
  drmNotes,
  facingOf,
  hexName,
  hexOfLoc,
  humanize,
  inMotion,
  isCe,
  isCx,
  isImmobile,
  isMovingTarget,
  isSetDc,
  isVehicleDef,
  isVisibleTo,
  isWreck,
  levelOfLoc,
  locOf,
  pieceLabel as fullLabel,
  setDcDetonations,
  setDcNeed,
  setDcRecordOf,
  statics,
  throwerSpared,
  vcaOf,
  vehicle,
  type DcThrowerChoice,
  type FireDeclaration,
  type FireMode,
  type LocId,
  type SetDcDetonation,
} from '@asl/rules';
import { t } from '../i18n';

/*
 * The Thrown and Set Demolition Charge on the wheel and the map (full ASL, ASLRB A23.6, A23.7): "Throw DC" and "Throw DC at
 * <AFV>" on the target hex's wheel, the thrower used at once when only one unit can throw and otherwise chosen by handles on
 * the map, each with its X#; "Set DC" on the stack's wheel at the start of its move, the setter and an assisting leader by
 * handles; "Detonate Set DC" on the wheel of the Set DC's hex, in a friendly fire phase and in Defensive First Fire. Every
 * entry and handle is greyed with the engine's reason when it may not be made.
 */

/** One possible thrower as the player is offered it: the engine's choice, the screen's refusal, and its hex. */
export interface DcThrower extends DcThrowerChoice {
  hex: HexId;
  /** At a predesignated AFV: this thrower's own Position DRM, which hangs on his hexside (A23.5, C7.346). */
  position?: { drm: number; notes: string[] };
}

/** A Throw DC wheel entry: its target Location, the AFV it predesignates (if any), the throwers, and whether it throws, asks, or is greyed. */
export interface DcThrowEntry {
  label: string;
  target: LocId;
  vsVehicle?: PieceId;
  throwers: DcThrower[];
  /** The throwers that may throw: one throws at once, several put handles on the map. */
  live: DcThrower[];
  disabled: boolean;
  hint: string;
}

const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);

/** The AFVs at `target` a DC may be Thrown at by predesignating them (A23.5): enemy, seen, armored, not a wreck. */
export function dcAfvTargets(env: QueryEnv, target: LocId, side: SideId): Piece[] {
  return Object.values(env.state.pieces)
    .filter((p) => p.side !== side && p.loc.kind === 'hex' && locOf(env.state, p) === target && isVehicleDef(defOf(env, p)) && !isWreck(p) && !vehicle(env, p)?.unarmored && isVisibleTo(env, p, side))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

/**
 * The Position DRM a DC Thrown by `thrower` at the AFV `v` takes (A23.5, C7.346): +2 Thrown, +1 in the AFPh not as
 * Opportunity Fire, +2 Motion, +1 CX thrower, +1 CE, +1 through the hull front, -1 the hull rear (rear from its own hex),
 * -2 Immobile, and the full ASL terms the engine adds (Non-Stopped or concealed +2, OT -2, Case B). As the engine sums it.
 */
export function dcThrowPositionDrm(env: QueryEnv, dc: PieceId, thrower: PieceId, v: PieceId, mode: FireMode, moving = false): { drm: number; notes: string[] } {
  const tp = env.state.pieces[thrower];
  const p = env.state.pieces[v];
  const d = p ? vehicle(env, p) : null;
  const from = tp ? locOf(env.state, tp) : null;
  const at = p ? locOf(env.state, p) : null;
  if (!tp || !p || !d || !from || !at) return { drm: 0, notes: [] };
  const map = statics(env).map;
  const same = hexOfLoc(from) === hexOfLoc(at);
  const facing = same ? 'rear' : facingOf(map.hex(hexOfLoc(at))!.cube, vcaOf(p), map.hex(hexOfLoc(from))!.cube, d.af.hull);
  const notes: string[] = [];
  let drm = 0;
  const add = (n: number, label: string) => {
    drm += n;
    notes.push(label);
  };
  if (inMotion(p)) add(2, t('game.demolition.drmMotion'));
  if (isCx(tp)) add(1, t('game.demolition.drmCx'));
  if (isCe(p)) add(1, t('game.demolition.drmCe'));
  if (facing === 'front') add(1, t('game.demolition.drmHullFront'));
  if (facing === 'rear') add(-1, same ? t('game.demolition.drmRearOwnHex') : t('game.demolition.drmHullRear'));
  if (isImmobile(p)) add(-2, t('game.demolition.drmImmobile'));
  const afph = dcThrownAfph(env, mode, thrower, dc);
  const more = env.explain('dc.position.drm', { dc, vehicle: v, from, facing, moving: moving || isMovingTarget(p), sameHexBypass: false, thrown: true, afph }, 0);
  drm += more.value;
  for (const x of drmNotes(more)) if (x.label) notes.push(x.label.replace(/ \(ASLRB [^)]*\)$/, ''));
  return { drm, notes };
}

/** "uL5" or "uK5 level 1" or "the pillbox in uK5": a Location as the wheel names it. */
export function locWords(env: QueryEnv, loc: LocId): string {
  const hex = hexName(env, hexOfLoc(loc));
  if (loc.endsWith(':pb')) return t('game.demolition.pillboxIn', { hex });
  const lv = levelOfLoc(loc);
  return lv ? t('game.demolition.hexLevel', { hex, level: lv }) : hex;
}

/** What a Throw risks and does, said once in each enabled hint (A23.6, A23.62, A23.4). */
function throwWords(env: QueryEnv, th: DcThrower, mode: FireMode, name: string): string {
  const from = locOf(env.state, env.state.pieces[th.unit]!)!;
  const afph = dcThrownAfph(env, mode, th.unit, th.dc);
  const spared = throwerSpared(env, from, th.decl.target);
  const own = spared ? t('game.demolition.ownSpared') : t(afph ? 'game.demolition.ownAttackedAfph' : 'game.demolition.ownAttacked', { location: locWords(env, from) });
  return t('game.demolition.throws', { name, x: th.x, own });
}

/**
 * The Throw DC entries for `side` at the Location `target` (A23.6, A23.5): "Throw DC" and "Throw DC at <AFV>" for each AFV
 * there it sees. `refusal` is the screen's verdict on a declaration (the Defensive First Fire limits included); `name` a
 * unit's short name; `env` the side's view. None when no unit of the side holds a DC within a hex of the target.
 */
export function dcThrowEntries(
  env: QueryEnv,
  target: LocId,
  mode: FireMode,
  side: SideId,
  refusal: (d: FireDeclaration) => string | null,
  name: (id: PieceId) => string,
  opts: { moving?: PieceId[] } = {},
): DcThrowEntry[] {
  const throwersFor = (vehicleId?: PieceId): DcThrower[] =>
    dcThrowerChoices(env, target, mode, side, { ...(vehicleId ? { vehicle: vehicleId } : {}), ...(opts.moving ? { moving: opts.moving } : {}) }).map((c) => ({
      ...c,
      why: refusal(c.decl),
      hex: hexOfLoc(locOf(env.state, env.state.pieces[c.unit]!)!),
      ...(vehicleId ? { position: dcThrowPositionDrm(env, c.dc, c.unit, vehicleId, mode, !!opts.moving?.includes(vehicleId)) } : {}),
    }));
  const entry = (label: string, vehicleId: PieceId | undefined, lead: (th: DcThrower | null) => string): DcThrowEntry | null => {
    const throwers = throwersFor(vehicleId);
    if (!throwers.length) return null;
    const live = throwers.filter((th) => !th.why);
    let hint: string;
    if (!live.length) {
      const reasons = [...new Set(throwers.map((th) => th.why!))];
      hint = reasons.length === 1 ? reasons[0]! : throwers.map((th) => t('game.demolition.unitWhy', { unit: name(th.unit), why: th.why! })).join(' · ');
    } else if (live.length === 1) hint = `${lead(live[0]!)} ${throwWords(env, live[0]!, mode, name(live[0]!.unit))}`;
    else {
      const list = live
        .map((th) => (th.position ? t('game.demolition.throwerXPosition', { unit: name(th.unit), x: th.x, position: positionWords(th.position) }) : t('game.demolition.throwerX', { unit: name(th.unit), x: th.x })))
        .join('; ');
      const afph = live.some((th) => dcThrownAfph(env, mode, th.unit, th.dc));
      hint = `${lead(null)} ${t('game.demolition.chooseThrower', { throwers: list })} ${t(afph ? 'game.demolition.thenOwnAfph' : 'game.demolition.thenOwn')}`;
    }
    return { label, target, ...(vehicleId ? { vsVehicle: vehicleId } : {}), throwers, live, disabled: live.length === 0, hint };
  };
  const out: DcThrowEntry[] = [];
  const plain = entry(t('game.demolition.throw'), undefined, (th) => {
    const afph = th ? dcThrownAfph(env, mode, th.unit, th.dc) : false;
    const location = locWords(env, target);
    if (mode === 'first') return t(afph ? 'game.demolition.plainLeadAfphMoving' : 'game.demolition.plainLeadMoving', { location });
    return t(afph ? 'game.demolition.plainLeadAfph' : 'game.demolition.plainLead', { location });
  });
  if (!plain) return [];
  out.push(plain);
  for (const v of dcAfvTargets(env, target, side)) {
    const e = entry(t('game.demolition.throwAt', { vehicle: name(v.id) }), v.id, (th) =>
      // Each thrower's Position DRM is his own (his hexside decides hull front or rear): one thrower's in the hint, several on their handles.
      th?.position ? t('game.demolition.afvLead', { position: positionWords(th.position), tk: DC_TK }) : t('game.demolition.afvLeadEach', { tk: DC_TK }),
    );
    if (e) out.push(e);
  }
  return out;
}

/** "+1 (-1 hull rear, +2 Thrown DC)": a thrower's Position DRM and its terms. */
const positionWords = (p: { drm: number; notes: string[] }) => `${sign(p.drm)}${p.notes.length ? ` (${p.notes.join(', ')})` : ''}`;

/** A thrower's, setter's or leader's handle on the map: at its counter, its need on the tag, greyed with the reason. */
export interface DcHandle {
  id: string;
  unit: PieceId;
  hex: HexId;
  angle: number;
  tag: string;
  disabled: boolean;
  hint: string;
}

/** Fan several handles of one hex across its lower half (as the MOL thrower's) so they do not cover each other. */
function fan<T extends { hex: HexId }>(xs: T[]): number[] {
  const perHex = new Map<HexId, number>();
  const counts = new Map<HexId, number>();
  for (const x of xs) counts.set(x.hex, (counts.get(x.hex) ?? 0) + 1);
  return xs.map((x) => {
    const k = perHex.get(x.hex) ?? 0;
    perHex.set(x.hex, k + 1);
    const n = counts.get(x.hex)!;
    return n > 1 ? 120 + (120 * k) / (n - 1) : 180;
  });
}

/** The handles of a Throw entry's throwers, each with its X#, or greyed with the engine's reason. */
export function dcThrowHandles(env: QueryEnv, entry: DcThrowEntry, mode: FireMode, name: (id: PieceId) => string): (DcHandle & { decl: FireDeclaration })[] {
  const angles = fan(entry.throwers);
  return entry.throwers.map((th, i) => ({
    id: `dct-${th.unit}-${th.dc}`,
    unit: th.unit,
    hex: th.hex,
    angle: angles[i]!,
    tag: th.why
      ? t('game.demolition.tagNoThrow', { unit: name(th.unit) })
      : th.position
        ? t('game.demolition.tagXPosition', { unit: name(th.unit), x: th.x, drm: sign(th.position.drm) })
        : t('game.demolition.tagX', { unit: name(th.unit), x: th.x }),
    disabled: !!th.why,
    hint: th.why ?? (th.position ? `${t('game.demolition.positionDr', { position: positionWords(th.position) })} ${throwWords(env, th, mode, name(th.unit))}` : throwWords(env, th, mode, name(th.unit))),
    decl: th.decl,
  }));
}

// ---------------------------------------------------------------- Setting a DC (A23.7)

export interface SetDcSetter {
  unit: PieceId;
  dc: PieceId;
  hex: HexId;
  need: number;
  why: string | null;
}
/** The "Set DC" entry of one Location: who may Set, who may assist, and whether it Sets at once, asks, or is greyed. */
export interface SetDcEntry {
  label: string;
  loc: LocId;
  setters: SetDcSetter[];
  live: SetDcSetter[];
  /** Leaders there who could assist the first live setter, each with his drm or the reason he may not. */
  leaders: { unit: PieceId; drm: number; why: string | null }[];
  disabled: boolean;
  hint: string;
}

/** What Setting a DC costs and gives, said once in each enabled hint (A23.7), after the sentence it follows. */
const setWords = (first: string) => `${first} ${t('game.demolition.setWords1')} ${t('game.demolition.setWords2')}`;

/** The Set DC entry for `side`'s units in `loc` (A23.7), or null when none of them holds a DC. `env` is the side's view. */
export function setDcEntry(env: QueryEnv, loc: LocId, side: SideId, name: (id: PieceId) => string): SetDcEntry | null {
  const c = dcSetChoices(env, loc, side);
  if (!c.setters.length) return null;
  const hex = hexOfLoc(loc);
  const setters = c.setters.map((s) => ({ unit: s.unit, dc: s.dc, hex, need: s.need, why: s.why ? humanize(env, s.why) : null }));
  const live = setters.filter((s) => !s.why);
  const leaders = c.leaders.filter((l) => !l.why || live.length);
  let hint: string;
  if (!live.length) {
    const reasons = [...new Set(setters.map((s) => s.why!))];
    hint = reasons.length === 1 ? reasons[0]! : setters.map((s) => t('game.demolition.unitWhy', { unit: name(s.unit), why: s.why! })).join(' · ');
  } else if (live.length === 1 && !leaders.some((l) => !l.why)) hint = setWords(t('game.demolition.setsDc', { unit: name(live[0]!.unit), need: live[0]!.need }));
  else if (live.length > 1) {
    const setters = live.map((s) => t('game.demolition.setterNeed', { unit: name(s.unit), need: s.need })).join(', ');
    hint = setWords(t(leaders.some((l) => !l.why) ? 'game.demolition.chooseSettersLeader' : 'game.demolition.chooseSetters', { setters }));
  } else hint = setWords(t('game.demolition.chooseSetterLeader', { unit: name(live[0]!.unit), need: live[0]!.need }));
  return { label: t('game.demolition.set'), loc, setters, live, leaders, disabled: !live.length, hint };
}

/** The setter handles of a Set DC entry, each with its dr need, greyed with the engine's reason. */
export function setDcSetterHandles(entry: SetDcEntry, name: (id: PieceId) => string): DcHandle[] {
  const angles = fan(entry.setters);
  return entry.setters.map((s, i) => ({
    id: `dcs-${s.unit}-${s.dc}`,
    unit: s.unit,
    hex: s.hex,
    angle: angles[i]!,
    tag: s.why ? t('game.demolition.tagNo', { unit: name(s.unit) }) : t('game.demolition.tagNeed', { unit: name(s.unit), need: s.need }),
    disabled: !!s.why,
    hint: s.why ?? setWords(t('game.demolition.setterHint', { unit: name(s.unit), need: s.need })),
  }));
}

/**
 * The leader handles once the setter is chosen (A23.7): each leader there with the need his drm gives, greyed with the engine's
 * reason (`check` validates the Setting with him), and a "no leader" handle.
 */
export function setDcLeaderHandles(env: QueryEnv, entry: SetDcEntry, setter: SetDcSetter, name: (id: PieceId) => string, check: (leader: PieceId) => string | null): DcHandle[] {
  const hs = entry.leaders.map((l) => {
    const why = check(l.unit);
    const n = setDcNeed(env, setter.unit, l.unit);
    return {
      id: `dcl-${l.unit}`,
      unit: l.unit,
      hex: setter.hex,
      angle: 0,
      tag: why ? t('game.demolition.tagNo', { unit: name(l.unit) }) : t('game.demolition.tagAssists', { unit: name(l.unit), drm: sign(n.drm), need: n.need }),
      disabled: !!why,
      hint: why ?? t('game.demolition.assistHint', { leader: name(l.unit), drm: sign(n.drm), setter: name(setter.unit), need: n.need }),
    };
  });
  const angles = fan([...hs, { hex: setter.hex }]);
  const out = hs.map((h, i) => ({ ...h, angle: angles[i]! }));
  out.push({ id: 'dcl-none', unit: setter.unit, hex: setter.hex, angle: angles[hs.length]!, tag: t('game.demolition.tagNoLeader', { need: setter.need }), disabled: false, hint: t('game.demolition.setsAlone', { unit: name(setter.unit), need: setter.need }) });
  return out;
}

// ---------------------------------------------------------------- Detonation (A23.7, A23.71)

/** A "Detonate Set DC" entry on the wheel of the Set DC's hex: its detonator and NTC need, or greyed with the reason. */
export interface DetonateEntry {
  dc: PieceId;
  label: string;
  disabled: boolean;
  hint: string;
}

/** The detonation entries for the Set DC of `side` in `hex` (A23.7, A23.71). `env` is the owner's view. */
export function detonateEntries(env: QueryEnv, side: SideId, hex: HexId, name: (id: PieceId) => string): DetonateEntry[] {
  const here = setDcDetonations(env, side).filter((d) => hexOfLoc(d.loc) === hex);
  return here.map((d) => {
    const where = here.length > 1 || levelOfLoc(d.loc) || d.loc.endsWith(':pb') ? ` (${locWords(env, d.loc)})` : '';
    const who = d.detonator ? ` · ▸ ${d.need !== null ? t('game.demolition.detonatorNtc', { unit: name(d.detonator), need: d.need }) : name(d.detonator)}` : '';
    return { dc: d.dc, label: `${t('game.demolition.detonate')}${where}${who}`, disabled: !!d.why, hint: d.why ? humanize(env, d.why) : detonateHint(env, d, name) };
  });
}

function detonateHint(env: QueryEnv, d: SetDcDetonation, name: (id: PieceId) => string): string {
  const x = setDcRecordOf(env, d.dc)?.x ?? 12;
  const ntc =
    d.morale === null
      ? t('game.demolition.ntc')
      : d.drm
        ? t('game.demolition.ntcMoraleLeader', { need: String(d.need), morale: d.morale, drm: sign(d.drm) })
        : t('game.demolition.ntcMorale', { need: String(d.need), morale: d.morale });
  const who = d.detonator ? name(d.detonator) : t('game.demolition.itsDetonator');
  return `${t('game.demolition.detonatorTakes', { who, ntc })} ${t('game.demolition.detonatePassed', { location: locWords(env, d.loc), x })}`;
}

// ---------------------------------------------------------------- the stack card

/**
 * The stack card's line for a Set DC (A23.7, A23.72): its detonator and need for its owner, what it is for the enemy. `env` is
 * the viewer's: only the owner's record carries its X# (and detonator), so a view without them is the enemy's.
 */
export function setDcCardLine(env: QueryEnv, p: Piece): string | null {
  if (!isSetDc(p)) return null;
  const r = setDcRecordOf(env, p.id);
  // The line is made of clauses joined by "; ": what the Set DC is, then what it does, then (if so) that it is hidden.
  const base = t('game.demolition.cardBase');
  if (!r || (r.x === undefined && r.detonator === undefined && !r.choose)) return [t('game.demolition.cardEnemy'), base].join('; ');
  const hidden = r.hidden && !r.revealed ? [t('game.demolition.cardHidden')] : [];
  if (r.choose) return [t('game.demolition.cardChoose'), base, ...hidden].join('; ');
  const det = r.detonator ? env.state.pieces[r.detonator] : undefined;
  if (!r.detonator || !det || det.loc.kind !== 'hex') return [t('game.demolition.cardGone'), base, ...hidden].join('; ');
  const d = setDcDetonations(env, r.side).find((x) => x.dc === p.id);
  const range = statics(env).map.distance(det.loc.hex, hexOfLoc(r.loc));
  const where = { unit: fullLabel(env, det).replace(/^\S+ /, ''), hex: hexName(env, det.loc.hex), count: range };
  const detonator = d?.need !== null && d?.need !== undefined ? t('game.demolition.cardDetonatorNtc', { ...where, need: d.need }) : t('game.demolition.cardDetonator', where);
  const malfunctions = r.setIn ? t('game.demolition.cardMalfunctionsTurn', { x: r.x ?? 12, turn: r.setIn.turn }) : t('game.demolition.cardMalfunctionsBefore', { x: r.x ?? 12 });
  return [detonator, malfunctions, base, ...hidden].join('; ');
}

