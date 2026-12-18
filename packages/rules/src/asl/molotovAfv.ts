import type { Ctx, PieceId, QueryEnv, RuleModule } from '@asl/engine';
import { defOf, hexOf, isPersonnelDef, isVehicleDef, otherSide, statics } from '../common/pieces';
import { locOf, type LocId } from '../common/location';
import type { IftResult } from '../common/statics';
import { FP, attackFp, buildAttack, firerLos, iftColumn, partLoc, type ApplyResultFn, type FireAttackCtx, type FireDeclaration, type FireMode, type FireOutcome, type FireVoidedFn, type ResolveFireFn } from '../sk1/fire';
import { pieceOf, sw } from '../sk1/status';
import { heightOf } from '../sk2/elevation';
import { isHidden } from '../sk2/status';
import { aspectHit } from '../sk3/toKill';
import type { Facing } from '../sk3/facing';
import { inMotion, isCe, isImmobile, isMovingTarget, isWreck, vehicle } from '../sk3/status';
import { otExposedParts } from '../sk3/vehicleFire';
import { applyVehicleEffect, crewTakesResult } from '../sk3/vehicleStatus';
import { isConcealed } from '../sk4/status';
import { dropConcealment } from '../sk4/concealment';
import { FT_HIDDEN_VEHICLE, unseenTarget } from './flamethrower';
import { isCz } from './concealment';
import type { FtUnseenTarget } from '../sk3/infantryVsAfv';

/*
 * A Molotov Cocktail against an AFV (ASLRB A22.612; C7.34, C7.344, C7.21, C7.22, C7.5, C7.6, C3.9, D3.2, D.8, D.8A, D.8B):
 * - "The AFV must be predesignated as the specific target" (A22.612): `FireDeclaration.vsVehicle` with `mol`, the declared Fire
 *   Group with it (its other members any Small Arms or MG, Q&A [K33] to A22.612 Q7). An AFV the firer sees, or the 5/8" "?" it
 *   may be (Q&A [K33] to A22.34; A12.2), never a possible hidden vehicle (that Q&A is a FT's). An unarmored vehicle is no
 *   armored target. In Defensive First Fire only a moving AFV (A8.1). The MOL Check takes no "+1 vs non-AFV".
 * - "If the MOL Check dr is successful, the ensuing Small Arms—MOL attack is resolved vs the AFV by means of a To Kill DR on
 *   the MOL column of the C7.34 HE & Flame To Kill Table. This same DR also serves as a Specific Collateral Attack (using both
 *   the Small Arms FP and the MOL's 4 FP) vs the AFV's Vulnerable PRC, and as a normal IFT attack (using only the Small Arms FP)
 *   vs all other non-armored units in the AFV's Location" (A22.612): the IFT attack is the declaration's (`FireAttackCtx.
 *   molVsAfv`: no 4 FP, the AFV not a target; in the MPh only the moving units, Q&A [K33] to A22.612 Q6), its DR the To Kill DR.
 * - "If the MOL Check dr is not successful, the IFT attack (minus the MOL 4 FP bonus) is carried out against all non-armored
 *   units in that Location per 7.4": the declaration without the AFV, whose Vulnerable PRC take it as any General Collateral
 *   Attack (D.8B; the A22.612 EX: the halftrack's CE crew and the 4-6-8; Q&A [K33] to A22.612, D5.3 & D7).
 * - The To Kill: Basic TK# 6; "+2 for an OT AFV or by +1 for a CE AFV", one only (A22.612, C7.344; C7.34 "+1 if CE CT or +2 if
 *   OT"); "reduced by two vs a moving vehicle (C.8)", a reduction of the TK# and not a DRM (Q&A [K33] to A22.612, C.8 & C6.1;
 *   one Immobilized is no longer moving); "When attacking from the same hex, a MOL is assumed to have scored a rear hit;
 *   otherwise the Target Facing determines the facing hit", read from the TK DR as from a To Hit DR (Q&A [K33] to A22.34,
 *   A22.612 & C3.9), with the hull or turret (C3.9); Case A +1 vs the rear Target Facing (C7.21) and Case B +1 (+2 vs OT) from
 *   at least a one level elevation advantage (C7.22). No AF (C7.344), no DRM: no "?", CX, SMOKE, Hindrance, TEM or AFPh (Q&A
 *   [An95w; An96] to A22.34 & A22.612), no leadership (A22.62), no Cowering (Q&A [Crowe] to A22).
 * - "The AFV is turned into a burning wreck by a To Kill DR < the AFV Final TK#, and eliminated (with PRC Survival
 *   possibilities) by a To Kill DR equal to the Final TK#" (A22.612; C7.5: a MOL never Immobilizes; C7.6). The burning wreck's
 *   Blaze (B25.14) and Crew Survival (D5.6) are not in this ruleset: either way a wreck, its crew lost.
 * - The Specific Collateral Attack (D.8A): the same Original DR, only the CE DRM, no Cowering (by the reading of the Q&A to A7.9
 *   & A22.34 for a FT's), no new Sniper DR (Q&A to A14.1 & D.8), none once the AFV is destroyed (D.8). Vulnerable PRC: a CE crew,
 *   or a BU Open-Topped one attacked from its own hex (A7.211).
 * - "Is a MOL TK attempt negated if the Original colored dr of the TK DR is a "6"? Yes – and the A22.611 effects of the "6" dr
 *   apply too" (Q&A [An93a; An95w; An96] to A22.612): no To Kill, no Collateral; the thrower breaks and the rest of the FG
 *   attacks the others (`FP.voided`). A coloured 1 places a Flame in the AFV's Location as against any target (Q&A [K33] to
 *   A22.612 Q5).
 * - "The original Small Arms attack leaves RFP, not the Specific Collateral attack ... If no non-armored unit was subject to
 *   the Small Arms attack, the RFP would be halved" (Q&A [K33] to A22.612, questions 3 and 4); that DR may activate a Sniper (question 2).
 * - With no other non-armored unit in the AFV's Location there is no "normal IFT attack" to make (A22.612): the DR is the To Kill
 *   DR alone, nothing cowers (A7.9 is an IFT attack's; the To Kill DR never cowers, Q&A [Crowe] to A22), and the log tells no IFT
 *   column (`asl.mol.noIft`). The DR is still the attack's for the rest: the FG has fired for all purposes (A22.611 via A22.612;
 *   A6.11), its weapons' breakdown, the Sniper (Q&A Q2; A14.1) and the halved Residual FP in Defensive First Fire (Q&A Q4; A8.2).
 *   Judged on what every seat sees (`molAfvAlone`): a "?" there counts as a unit, a hidden one does not (A12.1 footnote 18).
 * - A hidden unit in that Location is one of the "other non-armored units" all the same: the normal IFT attack is made on it
 *   (A22.612), at the attack's full FP and cowering on doubles as any IFT attack (A7.9). The owner works that out apart, "as
 *   with all concealed/HIP units ... mentally" (A12.13 EX): what every seat sees stays as for a lone AFV (no IFT column, no
 *   Cowering marks or ROF lost to it, the halved Residual FP), and only the hidden unit's own result reads the attack
 *   unhalved and cowered (`UNSEEN_RESOLUTION`).
 */

/**
 * The attack contexts resolved for the hidden units beside an AFV that every seat sees alone (A22.612, A7.9, A12.13 EX):
 * neither halved for a lone AFV nor spared Cowering. Each is a copy made for that resolution only.
 */
const UNSEEN_RESOLUTION = new WeakSet<FireAttackCtx>();
/** The Original IFT DR of the MOL attack at an AFV being resolved, for its hidden units' own resolution. */
const ORIGINAL_DR = new WeakMap<Ctx, [number, number]>();

/** A MOL attack at an AFV with no other non-armored unit in its Location: the To Kill DR alone, no IFT attack (A22.612). */
export const MOL_NO_IFT_EVENT = 'asl.mol.noIft';

/**
 * Whether a MOL attack predesignating an AFV has nothing to make its IFT attack on (A22.612: "a normal IFT attack ... vs all
 * other non-armored units in the AFV's Location"; none there, no such attack), judged on what every seat sees so that no
 * secret shows through it (A12.1 footnote 18): in Defensive First Fire no other moving unit (the moving stack is in plain
 * view, Q&A [K33] to A22.612 Q6); otherwise no other enemy unit there that is not armored and not hidden, a "?" counting as one.
 */
export function molAfvAlone(env: QueryEnv, attack: Pick<FireAttackCtx, 'molVsAfv' | 'target' | 'side' | 'targets' | 'moving'>): boolean {
  if (attack.molVsAfv === undefined) return false;
  if (attack.moving) return attack.targets.length === 0;
  const enemy = otherSide(env.state, attack.side);
  return !Object.values(env.state.pieces).some((p) => {
    if (p.side !== enemy || p.id === attack.molVsAfv || p.loc.kind !== 'hex' || locOf(env.state, p) !== attack.target || isHidden(p) || isWreck(p)) return false;
    const d = defOf(env, p);
    return isCz(p) || isPersonnelDef(d) || (isVehicleDef(d) && !!vehicle(env, p)?.unarmored);
  });
}

/** The MOL's Basic TK# on the C7.34 HE & Flame To Kill Table. */
export const MOL_TK = 6;
/** A MOL To Kill attempt negated by an Original coloured dr 6 (Q&A to A22.612). */
export const MOL_TK_NEGATED_EVENT = 'asl.mol.tkNegated';

const isFt = (env: QueryEnv, id: PieceId) => !!env.state.pieces[id] && sw(env, pieceOf(env, id))?.type === 'FT';
const loneFt = (env: QueryEnv, decl: FireDeclaration) => decl.units.length === 0 && decl.sw.length === 1 && isFt(env, decl.sw[0]!);

/** The MOL To Kill number against `v` (C7.34, C7.344, C7.21, C7.22, A22.612), with its explanation. */
export function molTk(env: QueryEnv, v: PieceId, from: LocId, location: 'hull' | 'turret', facing: Facing, moving: boolean): { tk: number; explain: { id: string; label: string }[] } {
  const p = pieceOf(env, v);
  const d = vehicle(env, p)!;
  const explain: { id: string; label: string }[] = [{ id: 'asl.mol.tk', label: `MOL To Kill ${MOL_TK}` }];
  let tk = MOL_TK;
  if (d.openTopped) {
    tk += 2;
    explain.push({ id: 'asl.mol.ot', label: '+2 Open-Topped (ASLRB A22.612)' });
  } else if (isCe(p)) {
    tk += 1;
    explain.push({ id: 'asl.mol.ce', label: '+1 Crew Exposed (ASLRB A22.612)' });
  }
  if (moving && !isImmobile(p)) {
    tk -= 2;
    explain.push({ id: 'asl.mol.moving', label: '-2 moving vehicle (ASLRB A22.612, C.8)' });
  }
  if (facing === 'rear') {
    tk += 1;
    explain.push({ id: 'asl.mol.caseA', label: '+1 rear Target Facing (ASLRB C7.21)' });
  }
  const vLoc = locOf(env.state, p);
  if (vLoc && heightOf(env, from) - heightOf(env, vLoc) >= 1) {
    const n = d.openTopped ? 2 : 1;
    tk += n;
    explain.push({ id: 'asl.mol.caseB', label: `+${n} elevation advantage (ASLRB C7.22)` });
  }
  void location;
  return { tk, explain };
}

/** Whether the AFV is a moving target for the MOL's -2 (C.8): moving in this MPh, in Motion, or marked moving; never once immobile. */
const isMoving = (env: QueryEnv, v: PieceId, moving?: PieceId[]) => {
  const p = pieceOf(env, v);
  return !isImmobile(p) && (!!moving?.includes(v) || inMotion(p) || isMovingTarget(p));
};

/**
 * The To Kill DR and the Specific Collateral Attack of a MOL attack predesignating an AFV, on the attack's Original DR `dice`
 * (A22.612). `pre`: the attack as built before its DR (its FP before the firers' markers); `unseen`: what a predesignated "?" holds.
 */
function molToKill(ctx: Ctx, decl: FireDeclaration, pre: FireAttackCtx, dice: [number, number], unseen: FtUnseenTarget | null, moving?: PieceId[]) {
  const thrower = decl.mol!;
  const t = ctx.state.pieces[thrower];
  const from = t ? locOf(ctx.state, t) : null;
  if (!t || !from) return;
  // The thrower must see the AFV's Location (A6.11, SK1 3.2): through a blocked LOS its MOL attacks nothing.
  if (!firerLos(ctx, from, decl).clear) return;
  if (dice[1] === 6) {
    // Negated (Q&A to A22.612): no To Kill, no Collateral; a "?" is not hit and keeps its secret.
    ctx.emit(MOL_TK_NEGATED_EVENT, { thrower, target: decl.target });
    return;
  }
  const vid = unseen ? unseen.vehicle : decl.vsVehicle!;
  const v = vid ? ctx.state.pieces[vid] : undefined;
  if (!v || !vehicle(ctx, v) || isWreck(v) || locOf(ctx.state, v) !== decl.target) {
    unseen?.none(ctx);
    return;
  }
  // A "?" is lost as to a hit (Concealment Table Case A): the TK DR is this attack's hit.
  if (unseen) unseen.shown(ctx, v.id);
  else if (isConcealed(v) && !isHidden(v)) dropConcealment(ctx, [v.id], 'vehicleHit', [decl.target]);
  const d = vehicle(ctx, v)!;
  const fromHex = hexOf(ctx.state, t)!;
  const sameHex = hexOf(ctx.state, v) === fromHex;
  const hit = aspectHit(ctx, v.id, fromHex, dice);
  const facing: Facing = sameHex ? 'rear' : hit.facing;
  const { tk, explain } = molTk(ctx, v.id, from, hit.location, facing, isMoving(ctx, v.id, moving));
  const dr = dice[0] + dice[1];
  const result = dr <= tk ? 'kill' : 'none';
  ctx.emit('sk3.toKill', { weapon: thrower, target: v.id, ammo: 'MOL', ch: false, location: hit.location, facing, af: 0, tk: MOL_TK, modifiedTk: tk, finalTk: tk, dr: dice, result, explain });
  if (result === 'kill') {
    applyVehicleEffect(ctx, v.id, 'wreck', `MOL (TK ${tk}, DR ${dr}${dr === tk ? ': eliminated, ASLRB C7.5' : ': a burning wreck, ASLRB C7.6'})`);
    return;
  }
  // The Specific Collateral Attack on the Vulnerable PRC (D.8A): the Small Arms FP and the MOL's 4, the same DR, the CE DRM only.
  const sighted = { ...pre, parts: pre.parts.filter((p) => firerLos(ctx, partLoc(ctx, p), decl).clear) };
  const vulnerable = isCe(v) || (!!d.openTopped && otExposedParts(ctx, sighted, v.id).length === sighted.parts.length && sighted.parts.length > 0);
  if (!vulnerable) return;
  const { molVsAfv: _m, ...plain } = sighted;
  const fp = attackFp(ctx, plain);
  const column = iftColumn(ctx, fp);
  if (column === null) return;
  const res: IftResult = statics(ctx).tables.ift(column, dr + d.ceDrm);
  ctx.emit('sk3.collateral', { weapon: thrower, target: v.id, column, dr: dice, drm: d.ceDrm, result: res });
  crewTakesResult(ctx, v.id, res, 'Collateral Attack (MOL, ASLRB A22.612)');
}

export const aslMolotovAfvModule: RuleModule = {
  id: 'asl.molotovAfv',
  ref: 'ASLRB A22.612, C7.34, C7.344, C7.21, C7.22, C7.5, C7.6, D.8A',
  summary: 'A MOL attack predesignating an AFV: one DR as its To Kill DR, the Collateral Attack on its PRC and the IFT attack on the rest of the Location.',
  requires: ['sk1.fire', 'asl.flamethrower'],
  install(r) {
    r.event<{ thrower: PieceId; target: LocId }>({ type: MOL_TK_NEGATED_EVENT, apply() {} });
    r.event<{ thrower: PieceId; target: LocId; vehicle: PieceId }>({ type: MOL_NO_IFT_EVENT, apply() {} });
    // With no IFT attack there is nothing to cower: the To Kill DR never cowers (Q&A [Crowe] to A22; A7.9).
    r.contribute({
      id: 'asl.mol.afvAloneNoCower',
      query: 'fire.cowerShift',
      layer: 900,
      ref: 'ASLRB A22.612, A7.9',
      label: 'no IFT attack: the MOL To Kill DR alone',
      apply: (v, { attack }, env) => (v > 0 && !UNSEEN_RESOLUTION.has(attack) && molAfvAlone(env, attack) ? 0 : v),
    });

    // "The AFV must be predesignated as the specific target" (A22.612): a MOL attack may predesignate one, with its FG.
    r.contribute({ id: 'asl.mol.predesignates', query: 'fire.predesignates', ref: 'ASLRB A22.612', apply: (v, { decl }) => v || decl.mol !== undefined });
    r.contribute({
      id: 'asl.mol.vsAfvIllegal',
      query: 'fire.illegal',
      ref: 'ASLRB A22.612, A7.308, A8.1',
      layer: 40,
      apply(v, { decl, moving }, env) {
        if (v || decl.mol === undefined || !decl.vsVehicle) return v;
        if (decl.vsVehicle === FT_HIDDEN_VEHICLE) return 'Only a FT attack may name a possible hidden vehicle (Q&A to A22.34)';
        const p = env.state.pieces[decl.vsVehicle];
        if (p && vehicle(env, p)?.unarmored) return 'A MOL predesignates an armored target: an unarmored vehicle is attacked on the IFT (ASLRB A22.612, A7.308)';
        if (p && moving && !moving.includes(p.id)) return 'Defensive First Fire may attack only the moving unit: that vehicle is not moving (ASLRB A8.1)';
        return null;
      },
    });
    // "If no non-armored unit was subject to the Small Arms attack, the RFP would be halved" (Q&A [K33] to A22.612 Q4).
    r.contribute({
      id: 'asl.mol.afvNoOthers',
      query: 'fire.partFp',
      ref: 'Q&A to A22.612',
      label: '½ no non-armored unit attacked beside the AFV (Q&A to A22.612)',
      when: ({ attack }, env) => !attack.residual && !UNSEEN_RESOLUTION.has(attack) && molAfvAlone(env, attack),
      apply: (v) => v / 2,
    });
    // A hidden unit beside an AFV every seat sees alone takes the normal IFT attack (A22.612): its full FP, cowering on doubles
    // (A7.9), on the attack's Original DR, resolved for it alone so that nothing any seat sees changes (A12.13 EX).
    r.procedure<FireVoidedFn>(FP.voided, (next) => (ctx, attack, dice) => {
      if (attack.molVsAfv !== undefined) ORIGINAL_DR.set(ctx, dice);
      return next!(ctx, attack, dice);
    });
    r.procedure<ApplyResultFn>(FP.applyResult, (next) => (ctx, attack, column, finalDr, out) => {
      if (attack.residual || attack.molVsAfv === undefined || UNSEEN_RESOLUTION.has(attack) || !attack.targets.length || !molAfvAlone(ctx, attack)) return next!(ctx, attack, column, finalDr, out);
      const own: FireAttackCtx = { ...attack };
      UNSEEN_RESOLUTION.add(own);
      const dice = ORIGINAL_DR.get(ctx);
      const shift = dice && dice[0] === dice[1] ? ctx.query('fire.cowerShift', { attack: own }, 0) : 0;
      const col = iftColumn(ctx, attackFp(ctx, own), shift);
      if (col !== null) next!(ctx, own, col, finalDr, out);
    });

    r.procedure<ResolveFireFn>(FP.resolve, (next) => (ctx, decl, mode: FireMode, opts) => {
      if (!decl.vsVehicle || loneFt(ctx, decl)) return next!(ctx, decl, mode, opts);
      // A failed MOL Check (the check has dropped `mol`): "the IFT attack (minus the MOL 4 FP bonus) is carried out against all
      // non-armored units in that Location per 7.4" (A22.612): no predesignation any more.
      if (decl.mol === undefined) {
        const { vsVehicle: _v, ...rest } = decl;
        return next!(ctx, rest, mode, opts);
      }
      const thrower = pieceOf(ctx, decl.mol);
      const side = thrower.side;
      const enemy = otherSide(ctx.state, side);
      // A "?" names no piece: the AFV beneath (if any) is left out of the IFT attack, silently, as the AFV the firer named.
      const unseen = ctx.state.pieces[decl.vsVehicle] || !enemy ? null : unseenTarget(ctx, decl, side, decl.mol);
      const beneath = unseen ? unseen.vehicle : decl.vsVehicle;
      const inner: FireDeclaration = beneath ? { ...decl, vsVehicle: beneath } : decl;
      const pre = buildAttack(ctx, inner, mode, side, opts?.moving, opts?.movingInfo);
      // No other non-armored unit there: the DR is made as the To Kill DR, with no IFT attack (A22.612). It still counts for a
      // Sniper (Q&A [K33] to A22.612 Q2) and for the FG's breakdown, and leaves the halved Residual FP (Q&A to A22.612): the resolution below.
      if (!unseen && beneath && molAfvAlone(ctx, pre)) ctx.emit(MOL_NO_IFT_EVENT, { thrower: decl.mol, target: decl.target, vehicle: beneath });
      const out: FireOutcome = next!(ctx, inner, mode, opts);
      if (out.dr) molToKill(ctx, decl, pre, out.dr, unseen, opts?.moving);
      return out;
    });
  },
};
