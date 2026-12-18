import { Layer, type Action, type Ctx, type Piece, type PieceId, type QueryEnv, type RuleModule, type SideId } from '@asl/engine';
import { hasLeftMap, byId, defOf, isMmcDef, isVehicleDef, otherSide, statics } from '../common/pieces';
import type { ScenarioDef } from '../common/statics';
import { isKnownTo } from '../sk1/known';
import type { Casualty } from '../sk1/scenario';
import { isGoodOrder, mmc, sideSetup, smc } from '../sk1/status';
import { gunManner, gunsOf, ordnanceOf } from '../sk2/status';
import { isMobile, isRecalled, isWreck, T3, vehicle, vehicleMgs } from '../sk3/status';
import { CAPTURE_VOID_EVENT } from './capture';
import { underlined, withMassacre, massacreBonus } from './disruption';
import { HOB_HARDENED, isLeaderUnit, type HardenedFn } from './heatOfBattle';
import { CAPTURED_EVENT, prisonersState, type CapturedEvent } from './prisoners';
import { SURRENDER_REFUSED_EVENT } from './surrender';

/**
 * Battlefield Integrity (ASLRB A16), an optional rule (A16 preamble, A.4) of full ASL. The Starter Kit has none.
 *
 * - A16 preamble: in play for a side only when the card prints the bracketed MMC BPV of its starting OB (the
 *   `battlefield-integrity` SSR's `bpv`); never where either side begins with fewer than ten squad-equivalents
 *   (`battlefieldIntegrityIllegal`, checked when the scenario is built).
 * - A16.1: the Integrity Base is 10% (FRU) of the bracket; the Casualty Tally is the BPV of the side's eliminated and
 *   captured MMC [EXC: Rejected Prisoners, A20.3]. When the tally reaches the base, the base is subtracted, the side's
 *   Previous Integrity Base Loss count goes up by one and the side checks at once; a loss that leaves the tally at or above
 *   the base again makes another check (A16.2 "Whenever ... Casualty Tally is ≥ his Integrity Base").
 * - A16.11: Deployment and Unit Substitution (no ledger row), and rejected or massacred prisoners, add nothing; a squad
 *   Reduced to a HS adds the BPV difference; a prisoner counts once, at capture, never again for its elimination nor
 *   restored on escape; units not present at the start count. A capture in CC counts when its Location's CC is settled,
 *   unless A20.221 voids it.
 * - A16.12: on receiving reinforcements a side adds 10% (FRU) of their MMC BPV to its base.
 * - A16.2: the Integrity Check DR with Cases A–E; a Final DR ≥ 12 lowers the current ELR of all its forces by one at once
 *   (A16.21: "prior to the next MC resolution"), to a minimum of 0 (per ELR group, A19.1).
 * - A16.3: one attempt per Player Turn on receiving MMC or armor reinforcements and one after each Battle Hardening of a
 *   friendly leader: only the negative DRM; a Final DR ≤ 2 regains one lost level and clears the Integrity Base Losses.
 *   Air Support and OBA FFE are not in play, so neither Cases B/D's Air Support nor that trigger exists.
 */

export const BATTLEFIELD_INTEGRITY_MODULE = 'battlefield-integrity';
export interface BattlefieldIntegrityParams {
  /** The bracketed MMC BPV of each side's starting OB printed on the card; a side without one has no Battlefield Integrity. */
  bpv: Partial<Record<SideId, number>>;
}

export const INTEGRITY_EXT = 'asl.integrity';
export const INTEGRITY_STATE_EVENT = 'asl.integrity.state';
export const INTEGRITY_LOSS_EVENT = 'asl.integrity.loss';
export const INTEGRITY_CHECK_EVENT = 'asl.integrity.check';
export const INTEGRITY_BASE_EVENT = 'asl.integrity.base';
export const INTEGRITY_REGAIN_EVENT = 'asl.integrity.regain';
export const INTEGRITY_REGAIN_DECISION = 'asl.integrityRegain';

/** The ELR groups a side's units fall into (A19.1 "for that group of units"): the side's, a nationality's own, or A1.23's underlined 5. */
export type ElrGroup = string;
export const SIDE_GROUP = 'side';
export const UNDERLINED_GROUP = 'underlined';

export interface IntegritySide {
  base: number;
  tally: number;
  /** The Previous Integrity Base Loss count (Case A). */
  losses: number;
  /** ELR levels lost to Integrity Checks, per group (A16.21), never below what the group had. */
  elrLost: Record<ElrGroup, number>;
  /** Units counted at their capture (A16.11: never again). */
  counted: PieceId[];
  /** Units whose surrender was refused (A20.3: never counted). */
  rejected: PieceId[];
  /** Captures in CC awaiting the end of their Location's CC (A20.221), with the BPV each will add. */
  pending: { unit: PieceId; defId: string; bpv: number }[];
  /** Reinforcement units already received (A16.12: each group adds once). */
  received: PieceId[];
}
export type IntegrityState = Partial<Record<SideId, IntegritySide>>;

export interface IntegrityCase {
  /** A–E of the A16.2 table; R the reinforcements' A16.3 DRM. */
  id: 'A' | 'B' | 'C' | 'D' | 'E' | 'R';
  drm: number;
  label: string;
}
export interface IntegrityLossEvent {
  side: SideId;
  unit: PieceId;
  defId: string;
  kind: 'eliminated' | 'reduced' | 'captured';
  bpv: number;
  /** The tally after this loss, before any check, and the base it is measured against. */
  tally: number;
  base: number;
}
export interface IntegrityElrChange {
  group: ElrGroup;
  from: number;
  to: number;
}
export interface IntegrityCheckEvent {
  side: SideId;
  dice: number[];
  cases: IntegrityCase[];
  drm: number;
  final: number;
  /** The Integrity Base Loss this check was for (Case A), and the base subtracted. */
  losses: number;
  base: number;
  /** Final DR ≥ 12 (A16.2). */
  lowered: boolean;
  elr: IntegrityElrChange[];
}
export interface IntegrityBaseEvent {
  side: SideId;
  bpv: number;
  added: number;
  base: number;
  armor: boolean;
}
export interface IntegrityRegainEvent {
  side: SideId;
  trigger: RegainTrigger;
  attempt: boolean;
  dice: number[];
  cases: IntegrityCase[];
  drm: number;
  final: number | null;
  success: boolean;
  /** The Integrity Base Losses cleared by a success. */
  cleared: number;
  elr: IntegrityElrChange[];
}
export type RegainTrigger = 'reinforcements' | 'hardening';
export interface RegainQuestion {
  side: SideId;
  trigger: RegainTrigger;
  /** The reinforcements' addition to the base and the base it now is (Q5: the A16.12 EX's -2 for 5 of 45). */
  added?: number;
  base?: number;
  /** The DRM the attempt would take, as asked (the state shown while the question waits may be the one before it). */
  cases?: IntegrityCase[];
}
export type RegainAction = Action & { type: 'integrity.regain'; attempt: boolean };

// ---------------------------------------------------------------------------------------------------- the switch

const paramsOf = (sc: ScenarioDef): BattlefieldIntegrityParams | null => {
  const r = sc.ssr.find((s) => s.module === BATTLEFIELD_INTEGRITY_MODULE);
  return r ? ((r.params ?? { bpv: {} }) as unknown as BattlefieldIntegrityParams) : null;
};
/** The bracketed MMC BPV of `side`'s starting OB, when Battlefield Integrity applies to it (A16 preamble), else null. */
export const integrityBracket = (env: QueryEnv, side: SideId): number | null => paramsOf(statics(env).scenario)?.bpv[side] ?? null;
export const hasIntegrity = (env: QueryEnv, side: SideId): boolean => integrityBracket(env, side) !== null;

/** 10% (FRU) of a BPV (A16.1, A16.12). */
export const tenPercent = (bpv: number) => Math.ceil(bpv / 10);

/** The squad-equivalents of a starting OB (A16 preamble, A5.5): a squad 1, a HS or crew ½; SMC none. */
export function startingSquadEquivalents(sc: ScenarioDef, side: SideId, counters: Record<string, { kind: string }>): number {
  let n = 0;
  for (const f of sc.forces.filter((x) => x.side === side && x.setup.kind !== 'enter'))
    for (const u of f.units) {
      const k = counters[u.def]?.kind;
      n += k === 'squad' ? u.count : k === 'hs' || k === 'crew' ? u.count / 2 : 0;
    }
  return n;
}

/** Why a scenario may not use Battlefield Integrity as it stands (A16 preamble), or null. */
export function battlefieldIntegrityIllegal(sc: ScenarioDef, counters: Record<string, { kind: string }>): string | null {
  const p = paramsOf(sc);
  if (!p) return null;
  if (!Object.keys(p.bpv).length) return 'No side has a bracketed MMC BPV (ASLRB A16)';
  for (const s of sc.sides) {
    const se = startingSquadEquivalents(sc, s.side, counters);
    if (se < 10) return `${s.name} begins play with ${se} squad-equivalents: Battlefield Integrity is never used with fewer than ten (ASLRB A16)`;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------- state

const stateOf = (env: QueryEnv): IntegrityState => (env.state.ext[INTEGRITY_EXT] as IntegrityState | undefined) ?? {};
/** A side's Battlefield Integrity record (the base set from the bracket until play changes it), or null without it. */
export function integrityOf(env: QueryEnv, side: SideId): IntegritySide | null {
  const bracket = integrityBracket(env, side);
  if (bracket === null) return null;
  return stateOf(env)[side] ?? { base: tenPercent(bracket), tally: 0, losses: 0, elrLost: {}, counted: [], rejected: [], pending: [], received: [] };
}
const put = (ctx: Ctx, side: SideId, s: IntegritySide) => ctx.emit(INTEGRITY_STATE_EVENT, { side, state: s });

/** The BPV of a counter (A1.4), 0 for anything that is not a MMC (A16.11: "Only the BPV of eliminated/captured MMC"). */
export function bpvOf(env: QueryEnv, defId: string): number {
  const d = statics(env).counters[defId];
  return d && isMmcDef(d) ? (d.bpv ?? 0) : 0;
}

/** A ledger row as the Casualty Tally counted it (A16.11): the BPV each loss added, a CC capture awaiting A20.221 marked. */
export interface TallyRow {
  casualty: Casualty;
  bpv: number;
  pending?: true;
}
/** The rows of `side`'s casualty ledger the Casualty Tally counted, with their BPV (the record's own rules, for display). */
export function tallyRows(env: QueryEnv, side: SideId): TallyRow[] {
  const s = integrityOf(env, side);
  if (!s) return [];
  const list = ((env.state.ext['sk1.casualties'] as Casualty[] | undefined) ?? []).filter((c) => c.side === side);
  const out: TallyRow[] = [];
  const captured = new Set<PieceId>();
  for (const c of list) {
    if (s.rejected.includes(c.unit)) continue;
    if (c.kind === 'captured') {
      if (captured.has(c.unit) || !s.counted.includes(c.unit)) continue;
      captured.add(c.unit);
      out.push({ casualty: c, bpv: bpvOf(env, c.defId), ...(s.pending.some((x) => x.unit === c.unit) ? { pending: true as const } : {}) });
    } else if (c.kind === 'eliminated' && !s.counted.includes(c.unit)) {
      const bpv = bpvOf(env, c.defId);
      if (bpv) out.push({ casualty: c, bpv });
    } else if (c.kind === 'reduced' && !s.counted.includes(c.unit)) {
      const d = statics(env).counters[c.defId];
      const hs = d && isMmcDef(d) ? d.reducesTo : undefined;
      if (hs) out.push({ casualty: c, bpv: bpvOf(env, c.defId) - bpvOf(env, hs) });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------- current ELR

/** The ELR group of a unit: A1.23's underlined units, a nationality with its own ELR on the card, else the side's. */
export function elrGroupOf(env: QueryEnv, p: Piece): ElrGroup {
  if (underlined(env, p)) return UNDERLINED_GROUP;
  return natGroup(env, p.side, defOf(env, p).nationality);
}
const natGroup = (env: QueryEnv, side: SideId, nationality: string): ElrGroup => (sideSetup(env, side).elrs?.[nationality] !== undefined ? nationality : SIDE_GROUP);
/** Every ELR group of a side. */
export const elrGroups = (env: QueryEnv, side: SideId): ElrGroup[] => [SIDE_GROUP, ...Object.keys(sideSetup(env, side).elrs ?? {}).sort(), UNDERLINED_GROUP];

/** A group's ELR now: the card's (A1.23's 5 for the underlined), A20.4's +1, less what A16.2 took (never below 0). */
export function groupElr(env: QueryEnv, side: SideId, group: ElrGroup, lost = integrityOf(env, side)?.elrLost[group] ?? 0): number {
  const setup = sideSetup(env, side);
  const printed = group === UNDERLINED_GROUP ? 5 : group === SIDE_GROUP ? setup.elr : (setup.elrs?.[group] ?? setup.elr);
  return Math.max(0, withMassacre(printed, massacreBonus(env, side)) - lost);
}

// ---------------------------------------------------------------------------------------------------- Unopposed Armor

/** Whether an AFV can still fight (the ** note's "functioning"): its MA or one of its MGs neither malfunctioned nor disabled. */
function functioning(env: QueryEnv, v: Piece): boolean {
  const d = vehicle(env, v)!;
  if (d.ma && !v.tags['malf'] && !v.tags[T3.maDisabled]) return true;
  return Object.values(vehicleMgs(env, v.id)).some((m) => !!m && !m.tags['malf'] && !m.tags[T3.mgDisabled]);
}

/** The best Basic TK# at 12 hexes the AFVs and Guns of `side` on the map could fire with normal AP or HE (null: none). */
export function bestOpposingTk(env: QueryEnv, side: SideId): number | null {
  const tables = statics(env).tables;
  let best: number | null = null;
  const consider = (w: Piece) => {
    const def = ordnanceOf(env, w);
    if (!def || w.tags['malf'] || w.tags[T3.maDisabled]) return;
    for (const ammo of ['AP', 'HE'] as const) {
      if (!(ammo === 'AP' ? def.ammo.ap : def.ammo.he)) continue;
      const tk = tables.toKill(def, ammo, 12);
      if (tk !== null && (best === null || tk > best)) best = tk;
    }
  };
  for (const v of Object.values(env.state.pieces).sort(byId)) {
    if (v.loc.kind !== 'hex') continue;
    const d = defOf(env, v);
    if (isVehicleDef(d) && v.side === side && !isWreck(v)) consider(v);
  }
  // A Gun opposes while it is manned on the map (a Gun with no crew cannot fire), by whoever mans it.
  for (const g of gunsOf(env)) {
    const m = gunManner(env, g);
    if (m && m.loc.kind === 'hex' && m.side === side) consider(g);
  }
  return best;
}

/**
 * The Unopposed Armor of `side` (A16.2 **): its Known (to the enemy), Mobile, functioning AFV on the map, not under Recall,
 * whose weakest side Target Facing AF leaves the best opposing AFV/Gun on the map a Final TK# < 5 at 12 hexes (same level,
 * no CH, normal AP or HE). With no opposing AFV or Gun on the map every such AFV is Unopposed.
 */
export function unopposedArmor(env: QueryEnv, side: SideId): Piece[] {
  const enemy = otherSide(env.state, side);
  const best = bestOpposingTk(env, enemy);
  return Object.values(env.state.pieces)
    .filter((v) => {
      if (v.side !== side || v.loc.kind !== 'hex') return false;
      const d = vehicle(env, v);
      if (!d || d.unarmored || isWreck(v) || !isMobile(v) || isRecalled(v) || !functioning(env, v)) return false;
      if (!isKnownTo(env, v, enemy)) return false;
      const weakest = Math.min(d.af.hull.side, d.af.turret.side);
      return best === null || best - weakest < 5;
    })
    .sort(byId);
}

// ---------------------------------------------------------------------------------------------------- the DRM

/** The best (lowest) leadership modifier among `side`'s Good Order leaders on the map, or null with none (Cases C, E). */
export function bestGoodOrderLeadership(env: QueryEnv, side: SideId): number | null {
  let best: number | null = null;
  for (const p of Object.values(env.state.pieces)) {
    if (p.side !== side || p.loc.kind !== 'hex') continue;
    const l = smc(env, p);
    if (!l || !isLeaderUnit(env, p) || !isGoodOrder(env, p)) continue;
    // A17.3: a wounded leader's leadership is one worse; a heroic leader keeps his.
    const v = env.query('unit.leadership', { unit: p.id }, l.leadership);
    if (best === null || v < best) best = v;
  }
  return best;
}

const sideName = (env: QueryEnv, side: SideId) => statics(env).scenario.sides.find((s) => s.side === side)?.name ?? side;
const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/** The Integrity Check DRM of `side` for its `losses`-th Integrity Base Loss (A16.2's Cases A–E). */
export function checkCases(env: QueryEnv, side: SideId, losses: number): IntegrityCase[] {
  const out: IntegrityCase[] = [{ id: 'A', drm: losses, label: `+${losses} Integrity Base Loss${losses === 1 ? '' : 'es'}` }];
  const enemy = otherSide(env.state, side);
  if (unopposedArmor(env, enemy).length) out.push({ id: 'B', drm: 1, label: `+1 ${sideName(env, enemy)} Unopposed Armor` });
  const lead = bestGoodOrderLeadership(env, side);
  // A10.72: a non-zero leadership modifier cannot be declined, even a +1.
  if (lead !== null && lead !== 0) out.push({ id: 'C', drm: lead, label: `${signed(lead)} best Good Order leader` });
  if (unopposedArmor(env, side).length) out.push({ id: 'D', drm: -1, label: `-1 ${sideName(env, side)} Unopposed Armor` });
  if (lead === null) out.push({ id: 'E', drm: 1, label: '+1 no Good Order leader' });
  return out;
}

/**
 * The reinforcements' regain DRM (A16.3 "-1 DRM for each 10% (FRU) increment of the current Integrity Base that his
 * reinforcements amount to"), read by the A16.12 EX: their addition to the base as a share of the current base, in 10%
 * steps FRU (5 of 45: two steps, -2).
 */
export const reinforcementDrm = (added: number, base: number): number => (added > 0 && base > 0 ? -Math.ceil((added * 10) / base) : 0);

/** The regain attempt's DRM (A16.3: "he may ignore all positive DRM and apply all negative DRM he qualifies for"). */
export function regainCases(env: QueryEnv, q: RegainQuestion): IntegrityCase[] {
  const out: IntegrityCase[] = [];
  const lead = bestGoodOrderLeadership(env, q.side);
  if (lead !== null && lead < 0) out.push({ id: 'C', drm: lead, label: `${lead} best Good Order leader` });
  if (unopposedArmor(env, q.side).length) out.push({ id: 'D', drm: -1, label: `-1 ${sideName(env, q.side)} Unopposed Armor` });
  if (q.trigger === 'reinforcements' && q.added && q.base) {
    const r = reinforcementDrm(q.added, q.base);
    if (r) out.push({ id: 'R', drm: r, label: `${r} reinforcements (${q.added} of the Integrity Base ${q.base})` });
  }
  return out;
}

const sum = (cs: IntegrityCase[]) => cs.reduce((n, c) => n + c.drm, 0);

// ---------------------------------------------------------------------------------------------------- the check

function integrityCheck(ctx: Ctx, side: SideId, s: IntegritySide): IntegritySide {
  const cases = checkCases(ctx, side, s.losses);
  const drm = sum(cases);
  const roll = ctx.roll(`${sideName(ctx, side)} Integrity Check (A16.2)`);
  const final = roll.total + drm;
  const lowered = final >= 12;
  const elrLost = { ...s.elrLost };
  const elr: IntegrityElrChange[] = [];
  for (const g of elrGroups(ctx, side)) {
    const from = groupElr(ctx, side, g, elrLost[g] ?? 0);
    // A16.21: "to a minimum of 0".
    if (lowered && from > 0) elrLost[g] = (elrLost[g] ?? 0) + 1;
    elr.push({ group: g, from, to: groupElr(ctx, side, g, elrLost[g] ?? 0) });
  }
  ctx.emit(INTEGRITY_CHECK_EVENT, { side, dice: roll.dice, cases, drm, final, losses: s.losses, base: s.base, lowered, elr } satisfies IntegrityCheckEvent);
  return { ...s, elrLost };
}

/** Add a loss to `side`'s tally and make every check it calls for (A16.1, A16.2), each before the next MC (A16.21). */
function addLoss(ctx: Ctx, side: SideId, unit: PieceId, defId: string, kind: IntegrityLossEvent['kind'], bpv: number, patch: (s: IntegritySide) => IntegritySide = (s) => s) {
  let s = patch(integrityOf(ctx, side)!);
  if (bpv <= 0) return put(ctx, side, s);
  s = { ...s, tally: s.tally + bpv };
  ctx.emit(INTEGRITY_LOSS_EVENT, { side, unit, defId, kind, bpv, tally: s.tally, base: s.base } satisfies IntegrityLossEvent);
  while (s.base > 0 && s.tally >= s.base) {
    s = { ...s, tally: s.tally - s.base, losses: s.losses + 1 };
    // Recorded before the DR, so that the ELR the check lowers is already the record's when the next unit checks.
    put(ctx, side, s);
    s = integrityCheck(ctx, side, s);
  }
  put(ctx, side, s);
}

// ---------------------------------------------------------------------------------------------------- regaining ELR

/** Whether an attempt could change anything (A16.3: a lost level to regain, or Integrity Base Losses to void). */
const regainUseful = (env: QueryEnv, side: SideId) => {
  const s = integrityOf(env, side);
  return !!s && (s.losses > 0 || Object.values(s.elrLost).some((n) => n > 0));
};

function regain(ctx: Ctx, q: RegainQuestion, attempt: boolean) {
  const s = integrityOf(ctx, q.side)!;
  const cases = regainCases(ctx, q);
  const drm = sum(cases);
  if (!attempt) {
    ctx.emit(INTEGRITY_REGAIN_EVENT, { side: q.side, trigger: q.trigger, attempt: false, dice: [], cases, drm, final: null, success: false, cleared: 0, elr: [] } satisfies IntegrityRegainEvent);
    return;
  }
  const roll = ctx.roll(`${sideName(ctx, q.side)} attempt to regain ELR (A16.3)`);
  const final = roll.total + drm;
  const success = final <= 2;
  const elrLost = { ...s.elrLost };
  const elr: IntegrityElrChange[] = [];
  if (success)
    for (const g of elrGroups(ctx, q.side)) {
      if (!(elrLost[g] ?? 0)) continue;
      const from = groupElr(ctx, q.side, g, elrLost[g]);
      // "one level at a time"; A20.4's +1 is no loss and is never touched.
      elrLost[g] = elrLost[g]! - 1;
      if (!elrLost[g]) delete elrLost[g];
      elr.push({ group: g, from, to: groupElr(ctx, q.side, g, elrLost[g] ?? 0) });
    }
  ctx.emit(INTEGRITY_REGAIN_EVENT, { side: q.side, trigger: q.trigger, attempt: true, dice: roll.dice, cases, drm, final, success, cleared: success ? s.losses : 0, elr } satisfies IntegrityRegainEvent);
  if (success) put(ctx, q.side, { ...s, losses: 0, elrLost });
}

/** The reinforcements `side` receives this Player Turn (A16.12): due now and not yet received. */
function arriving(env: QueryEnv, side: SideId, s: IntegritySide): Piece[] {
  return Object.values(env.state.pieces)
    .filter((p) => p.side === side && p.loc.kind === 'offboard' && !p.loc.hex && p.tags['entryTurn'] === env.state.turn && p.loc.edge !== 'setup' && !hasLeftMap(p) && !s.received.includes(p.id))
    .sort(byId);
}

// ---------------------------------------------------------------------------------------------------- the module

export const aslIntegrityModule: RuleModule = {
  id: 'asl.integrity',
  ref: 'ASLRB A16, A16.1, A16.11, A16.12, A16.2, A16.21, A16.3',
  summary: 'Battlefield Integrity: the Integrity Base and Casualty Tally, the Integrity Check that lowers the ELR, and regaining ELR.',
  requires: ['asl.disruption', 'asl.prisoners', 'asl.surrender', 'asl.capture', 'asl.heatOfBattle'],
  install(r) {
    r.event<{ side: SideId; state: IntegritySide }>({
      type: INTEGRITY_STATE_EVENT,
      apply(d, p) {
        d.ext[INTEGRITY_EXT] = { ...((d.ext[INTEGRITY_EXT] as IntegrityState | undefined) ?? {}), [p.side]: p.state };
      },
    });
    r.event<IntegrityLossEvent>({ type: INTEGRITY_LOSS_EVENT, apply() {} });
    r.event<IntegrityCheckEvent>({ type: INTEGRITY_CHECK_EVENT, apply() {} });
    r.event<IntegrityBaseEvent>({ type: INTEGRITY_BASE_EVENT, apply() {} });
    r.event<IntegrityRegainEvent>({ type: INTEGRITY_REGAIN_EVENT, apply() {} });

    // The current ELR (A16.2 "the current ELR of all his forces is immediately lessened by one"; A16.21 minimum 0).
    r.contribute({
      id: 'asl.integrity.elr',
      query: 'unit.elr',
      ref: 'ASLRB A16.2, A16.21',
      layer: Layer.Add + 50,
      apply(v, { unit }, env) {
        const p = env.state.pieces[unit];
        const s = p && integrityOf(env, p.side);
        if (!p || !s) return v;
        return Math.max(0, v - (s.elrLost[elrGroupOf(env, p)] ?? 0));
      },
    });
    r.contribute({
      id: 'asl.integrity.elr.side',
      query: 'side.elr',
      ref: 'ASLRB A16.2, A16.21',
      layer: Layer.Add + 50,
      apply(v, { side, nationality }, env) {
        const s = integrityOf(env, side);
        return s ? Math.max(0, v - (s.elrLost[natGroup(env, side, nationality)] ?? 0)) : v;
      },
    });

    // A16.1, A16.11: the Casualty Tally from the casualty ledger's rows.
    r.on<Casualty>({
      id: 'asl.integrity.tally',
      event: 'sk1.casualty',
      handler(ctx, ev) {
        const c = ev.payload;
        const s = integrityOf(ctx, c.side);
        if (!s || s.counted.includes(c.unit) || s.rejected.includes(c.unit)) return;
        if (c.kind === 'eliminated') addLoss(ctx, c.side, c.unit, c.defId, 'eliminated', bpvOf(ctx, c.defId));
        else if (c.kind === 'reduced') {
          // "When a squad is Reduced to a HS, the difference in BPV of the squad and HS is added".
          const d = statics(ctx).counters[c.defId];
          const hs = d && isMmcDef(d) ? d.reducesTo : undefined;
          if (hs) addLoss(ctx, c.side, c.unit, c.defId, 'reduced', bpvOf(ctx, c.defId) - bpvOf(ctx, hs));
        }
        // 'captured' rows are tallied from the capture itself (below); 'released' rows restore nothing (A16.11).
      },
    });
    // A capture counts once (A16.11); one made in CC waits for its Location's end, where A20.221 may void it.
    r.on<CapturedEvent>({
      id: 'asl.integrity.captured',
      event: CAPTURED_EVENT,
      handler(ctx, ev) {
        const { unit, from, how } = ev.payload;
        const side = ctx.state.pieces[unit]?.side;
        const s = side && integrityOf(ctx, side);
        if (!side || !s || s.counted.includes(unit) || s.rejected.includes(unit)) return;
        const bpv = bpvOf(ctx, from);
        if (how === 'cc' || how === 'mph') put(ctx, side, { ...s, counted: [...s.counted, unit], pending: [...s.pending, { unit, defId: from, bpv }] });
        else addLoss(ctx, side, unit, from, 'captured', bpv, (x) => ({ ...x, counted: [...x.counted, unit] }));
      },
    });
    r.on<{ unit: PieceId }>({
      id: 'asl.integrity.captureVoid',
      event: CAPTURE_VOID_EVENT,
      handler(ctx, ev) {
        for (const side of ctx.state.sides) {
          const s = integrityOf(ctx, side);
          if (!s || !s.pending.some((x) => x.unit === ev.payload.unit)) continue;
          // A20.221 "treated as ineffectual": not a capture at all.
          put(ctx, side, { ...s, pending: s.pending.filter((x) => x.unit !== ev.payload.unit), counted: s.counted.filter((u) => u !== ev.payload.unit) });
        }
      },
    });
    r.on({
      id: 'asl.integrity.captureSettled',
      event: 'asl.prisoners.state',
      handler(ctx) {
        const open = new Set((prisonersState(ctx).cc ?? []).map((c) => c.prisoner));
        for (const side of ctx.state.sides) {
          const s = integrityOf(ctx, side);
          const done = s?.pending.filter((x) => !open.has(x.unit)) ?? [];
          for (const x of done) addLoss(ctx, side, x.unit, x.defId, 'captured', x.bpv, (y) => ({ ...y, pending: y.pending.filter((z) => z.unit !== x.unit) }));
        }
      },
    });
    // A20.3: "A rejected surrendering unit does not count toward the Battlefield Integrity Casualty Tally".
    r.on<{ side: SideId; units: PieceId[] }>({
      id: 'asl.integrity.rejected',
      event: SURRENDER_REFUSED_EVENT,
      handler(ctx, ev) {
        const units = ev.payload.units.filter((u) => ctx.state.pieces[u]);
        const side = units.length ? ctx.state.pieces[units[0]!]!.side : null;
        const s = side && integrityOf(ctx, side);
        if (side && s) put(ctx, side, { ...s, rejected: [...new Set([...s.rejected, ...units])].sort() });
      },
    });

    // A16.12, A16.3: reinforcements received in the RPh raise the base and open one regain attempt.
    r.on<{ phase: string }>({
      id: 'asl.integrity.reinforcements',
      event: 'turn.phaseStarted',
      handler(ctx, ev) {
        if (ev.payload.phase !== 'RPh') return;
        const side = ctx.state.attacker;
        const s = integrityOf(ctx, side);
        if (!s) return;
        const units = arriving(ctx, side, s);
        if (!units.length) return;
        const bpv = units.reduce((n, p) => n + (mmc(ctx, p) ? bpvOf(ctx, p.defId) : 0), 0);
        const armor = units.some((p) => {
          const d = vehicle(ctx, p);
          return !!d && !d.unarmored;
        });
        const added = tenPercent(bpv);
        const base = s.base + added;
        put(ctx, side, { ...s, base, received: [...s.received, ...units.map((p) => p.id)].sort() });
        ctx.emit(INTEGRITY_BASE_EVENT, { side, bpv, added, base, armor } satisfies IntegrityBaseEvent);
        // "once per Player Turn as a result of receiving MMC or armor reinforcements during that Player Turn".
        if ((bpv > 0 || armor) && regainUseful(ctx, side)) {
          const q: RegainQuestion = { side, trigger: 'reinforcements', added, base };
          ctx.pushDecision({ kind: INTEGRITY_REGAIN_DECISION, owner: side, deadlineClass: 'interrupt', data: { ...q, cases: regainCases(ctx, q) } as unknown as Record<string, unknown> });
        }
      },
    });
    // A16.3: "once per Battle Hardening of a friendly leader immediately after that event": the rest of the resolution waits.
    r.procedure<HardenedFn>(HOB_HARDENED, (next) => (ctx, unit, to) => {
      next?.(ctx, unit, to);
      const p = ctx.state.pieces[unit];
      if (!p || !isLeaderUnit(ctx, p) || !integrityOf(ctx, p.side) || !regainUseful(ctx, p.side)) return;
      const q: RegainQuestion = { side: p.side, trigger: 'hardening' };
      const asked: RegainQuestion = { ...q, cases: regainCases(ctx, q) };
      const answer = (ctx.answer() ?? ctx.suspend({ kind: INTEGRITY_REGAIN_DECISION, owner: p.side, deadlineClass: 'interrupt', data: asked as unknown as Record<string, unknown> })) as RegainAction;
      regain(ctx, q, answer.attempt !== false);
    });
    r.action<RegainAction>({
      type: 'integrity.regain',
      decisionKinds: [INTEGRITY_REGAIN_DECISION],
      legal: () => [{ type: 'integrity.regain', attempt: true }, { type: 'integrity.regain', attempt: false }] as RegainAction[],
      validate: (_env, a) => (typeof a.attempt === 'boolean' ? null : 'Attempt or decline'),
      resolve(ctx, a, d) {
        ctx.popDecision();
        regain(ctx, d.data as unknown as RegainQuestion, a.attempt);
      },
    });
    // The chance cannot be kept (A16.3) and an attempt can only help: the timeout attempts.
    r.autoResolver({ id: 'asl.integrity.regain.timeout', decisionKind: INTEGRITY_REGAIN_DECISION, resolve: (_env, _d, reason) => (reason === 'timeout' ? { type: 'integrity.regain', attempt: true } : null) });
  },
};
