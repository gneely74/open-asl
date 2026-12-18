import type { Ctx, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { byId, otherSide, personnelAt, swHeldBy, vehiclesAt } from '../common/pieces';
import { locOf, type LocId } from '../common/location';
import { CCP, ccStateOf, ccUnits, type CcRollOut, type ResolveCcAttackFn } from '../sk1/closeCombat';
import { isBroken, isCx, isPinned, mmc, pieceOf, smc } from '../sk1/status';
import { isCe, isStunned, isWreck, vehicle } from '../sk3/status';
import { nonStopped } from '../sk3/vehicleCc';
import { pieceLabel } from '../labels';
import { inPillbox } from './pillboxes';
import { isLax, isStealthy } from './stealth';
import { isNonCombatantPrisoner } from './escape';

/**
 * Full ASL Close Combat on top of the shared CC module (`sk1/closeCombat.ts`), which stays the Starter Kit's:
 *
 * - A11.11, A11.16, A4.51: the -2 against a broken unit and the -1 against a CX unit apply per target, each target of a
 *   group attack resolved on its own Final DR (Q&A to A11.11: "The -1 applies only to the CX unit"; "some units have worse
 *   DRM than other units"); the Starter Kit's whole-attack DRM are switched off.
 * - A11.15: a Melee holds while Infantry of both sides remain in the Location, broken or not (Q&A to A11.15 & A11.16: an
 *   all-broken Melee waits for the CCPh's Withdrawal), or while Infantry share it with an enemy non-Abandoned, Stopped,
 *   crewed vehicle (A11.7).
 * - A11.13: a unit eliminated in CC on an Original colored dr of 1 loses each Gun/SW it possessed on a further dr ≤ the black
 *   Kill Number of that attack; the others stay in the Location unpossessed.
 * - A11.4: the Ambush drm in full: +2 vehicle or in a pillbox, +1 BU AFV, +1 Stunned AFV, +1 CX, +1 Lax (A11.18, A19.36:
 *   Inexperienced is Lax), +1 broken, +1 pinned, -1 Stealthy (A11.17), and the leadership of the best unpinned Good Order
 *   leader "unless alone", a +1 leader's too (A10.7 "occasionally even +1").
 * - A11.14, A11.141: any number of SMC combine and defend together; a leader with another SMC is not alone, so he directs
 *   their joint attack (his negative DRM: directing is a choice); a SMC attacking alone where friendly MMC share the Location
 *   must have announced it before the opponent designates (`asl/withdrawal.ts` holds the announcements), and then defends
 *   alone.
 * - A11.2: a withdrawing unit makes no CC attack; every attack on it is at -2, +1 per friendly unit in the Melee covering it
 *   (not withdrawing); a SMC withdrawing (or standing) without his MMC is a target of his own.
 * - A11.51: +1 to a CC attack on a vehicle per unbroken, unpinned enemy HS/crew in the Location (+2 per squad), not
 *   withdrawing.
 */

declare module '@asl/engine' {
  interface QueryCatalog {
    /** Full ASL: whether `unit` is announced (or bound, A11.16) to Withdraw from Melee in this CCPh (ASLRB A11.2). */
    'cc.withdrawing': { ctx: { unit: PieceId }; value: boolean };
    /** Full ASL: whether a SMC is announced to attack alone in this CCPh (ASLRB A11.14). */
    'cc.solo': { ctx: { unit: PieceId }; value: boolean };
    /** Full ASL: whether `unit` was engaged in the Melee of its Location as the CCPh began (ASLRB A11.2, A11.15, A11.16). */
    'cc.engaged': { ctx: { unit: PieceId }; value: boolean };
    /** Full ASL: the Location a Street Fighter advanced from, if `unit` is one (ASLRB A11.8). */
    'cc.streetFrom': { ctx: { unit: PieceId }; value: LocId | null };
  }
}

const isPersonnel = (env: QueryEnv, p: Piece) => !!(mmc(env, p) || smc(env, p));
const vehicleOf = (env: QueryEnv, id: PieceId): Piece | null => {
  const p = env.state.pieces[id];
  return p && vehicle(env, p) && !isWreck(p) ? p : null;
};
const withdrawing = (env: QueryEnv, id: PieceId) => env.query('cc.withdrawing', { unit: id }, false);
const solo = (env: QueryEnv, id: PieceId) => env.query('cc.solo', { unit: id }, false);
const engaged = (env: QueryEnv, id: PieceId) => env.query('cc.engaged', { unit: id }, false);

/**
 * The friendly units covering a withdrawing unit (ASLRB A11.2: "+1 DRM for every friendly unit in the Melee which is not
 * attempting to withdraw"): its side's Personnel engaged in that Melee since the CCPh began (SMC and broken units too; a
 * newcomer is not yet in the Melee, Q&A to A11.15; a vehicle is never a Melee unit), not withdrawing themselves.
 */
export function coveringUnits(env: QueryEnv, unit: PieceId): Piece[] {
  const p = pieceOf(env, unit);
  const loc = locOf(env.state, p);
  if (!loc) return [];
  return personnelAt(env, loc, p.side).filter((x) => x.id !== unit && engaged(env, x.id) && !withdrawing(env, x.id)).sort(byId);
}

/** The DRM of every CC attack on a withdrawing unit (ASLRB A11.2): -2, +1 per covering unit. */
export const withdrawalDrm = (env: QueryEnv, unit: PieceId) => -2 + coveringUnits(env, unit).length;

/**
 * Whether a SMC must have announced his solo attack status to attack without any MMC now (ASLRB A11.14: "if occupying a
 * Location with other friendly Personnel it must announce its solo attack status ... before the opponent designates his
 * attacks"): when a friendly MMC shares his Location (two SMC alone with no MMC have nothing to announce against), and he
 * is the DEFENDER's, or the ATTACKER's in a CC where the DEFENDER may designate first (an Ambush dr is to be made, or a
 * vehicle makes it sequential: the H3 Comprehensive Example's Hero "must announce if defending alone before any attacks
 * are designated"). `ambushDue`: whether the Location's Ambush drs are still to come or were made.
 */
export function soloMustAnnounce(env: QueryEnv, unit: PieceId, loc: LocId, ambushOrSequential: boolean): boolean {
  const p = pieceOf(env, unit);
  if (!smc(env, p)) return false;
  const mmcThere = personnelAt(env, loc, p.side).some((x) => x.id !== unit && mmc(env, x));
  if (!mmcThere) return false;
  return p.side !== env.state.attacker || ambushOrSequential;
}

/** The SW and Guns `unit` possessed, for A11.13 (before an attack that may eliminate it). */
const holdings = (env: QueryEnv, units: PieceId[]) => new Map(units.map((u) => [u, swHeldBy(env.state, u).map((w) => w.id).sort()] as const));

/**
 * A11.13: "Each Gun/SW counter possessed by a unit eliminated in CC may also be eliminated if the Original colored dr of
 * that CC DR is a 1. The attacker makes a subsequent dr for each Gun/SW possessed by the eliminated unit and if this dr is
 * ≤ the black Kill Number of that CC attack, the Gun/SW of the unit is eliminated also." The others "remain in the
 * Location unpossessed" (the elimination already dropped them there). `before`: each target's weapons before the attack.
 */
export function ccSwLoss(ctx: Ctx, side: SideId, before: Map<PieceId, PieceId[]>, out: CcRollOut | void) {
  if (!out || out.kill === undefined) return;
  const colored = out.dice[1];
  for (const [unit, ws] of [...before].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!ws.length || ctx.state.pieces[unit]?.loc.kind !== 'eliminated') continue;
    for (const w of ws) {
      if (colored !== 1) {
        ctx.emit('asl.cc.swLoss', { unit, sw: w, colored, kill: out.kill, side, lost: false });
        continue;
      }
      const dr = ctx.roll(`A11.13 dr for ${w} (Kill Number ${out.kill})`, 1).total;
      const lost = dr <= out.kill;
      ctx.emit('asl.cc.swLoss', { unit, sw: w, colored, dr, kill: out.kill, side, lost });
      if (lost && ctx.state.pieces[w] && ctx.state.pieces[w]!.loc.kind !== 'eliminated') ctx.emit('piece.eliminated', { id: w, reason: `eliminated with ${unit} in Close Combat (colored dr 1, dr ${dr} ≤ Kill ${out.kill}; ASLRB A11.13)` });
    }
  }
}
/** The A11.13 check after a colored dr other than 1 is not worth a log line of its own: only the ones that rolled. */
export interface CcSwLossEvent {
  unit: PieceId;
  sw: PieceId;
  colored: number;
  dr?: number;
  kill: number;
  side: SideId;
  lost: boolean;
}

/** The weapons the targets of an attack hold now (the A11.13 snapshot). */
export const ccHoldings = (env: QueryEnv, targets: PieceId[]) => holdings(env, targets);

/** The best leadership a leader among `leaders` gives the rest of `units` (the most negative; a +1 only when no other). */
function bestLeadership(env: QueryEnv, leaders: Piece[], units: Piece[]): number | null {
  let best: number | null = null;
  for (const l of leaders) {
    const other = units.find((u) => u.id !== l.id);
    if (!other) continue;
    const v = env.query('unit.leadership', { unit: l.id, for: other.id }, smc(env, l)!.leadership);
    if (best === null || v < best) best = v;
  }
  return best;
}

/** The Ambush leadership drm of a force (ASLRB A11.4): the best unpinned Good Order leader's, unless he is alone. */
export function ambushLeadership(env: QueryEnv, units: PieceId[]): number {
  const ps = units.map((u) => pieceOf(env, u));
  if (ps.length < 2) return 0;
  // A11.4: no leadership drm "if any of the force is berserk" (A15.42).
  if (ps.some((p) => p.tags['berserk'] === true)) return 0;
  const leaders = ps.filter((p) => smc(env, p) && !isBroken(p) && !isPinned(p));
  return bestLeadership(env, leaders, ps) ?? 0;
}

/** The vehicles a side has in a CC Location (ASLRB A11.4's "+2 ... Vehicle"; A11.34). */
const forceVehicles = (env: QueryEnv, hex: LocId, side: SideId) => vehiclesAt(env, hex, side, true);
const armored = (env: QueryEnv, v: Piece) => !(vehicle(env, v) as { unarmored?: boolean } | undefined)?.unarmored;

/** The escort DRM of a CC attack on a vehicle (ASLRB A11.51): +1 per unbroken, unpinned enemy HS/crew there, +2 per squad. */
export function escortDrm(env: QueryEnv, hex: LocId, vehicleId: PieceId): number {
  const v = pieceOf(env, vehicleId);
  return personnelAt(env, hex, v.side)
    .filter((p) => !!mmc(env, p) && !isBroken(p) && !isPinned(p) && !withdrawing(env, p.id))
    .reduce((n, p) => n + (mmc(env, p)!.kind === 'squad' ? 2 : 1), 0);
}

export const aslCloseCombatModule: RuleModule = {
  id: 'asl.cc',
  ref: 'ASLRB A11.11, A11.13, A11.14, A11.141, A11.15, A11.16, A11.2, A11.4, A11.51',
  summary: 'Full ASL CC: per-target broken/CX/Withdrawal DRM, Melee of broken units, SW lost in CC, the Ambush drm in full, SMC together, the escort DRM.',
  requires: ['sk1.cc', 'asl.pillboxes', 'asl.disruption', 'asl.stealth'],
  install(r) {
    r.event<CcSwLossEvent>({ type: 'asl.cc.swLoss', apply() {} });

    // ---------------------------------------------------------------- per-target DRM (A11.11, A11.16, A4.51)
    r.suppress<'cc.drm'>({ id: 'asl.cc.no-vs-broken', query: 'cc.drm', target: 'sk1.cc.vs-broken', ref: 'ASLRB A11.16' });
    r.suppress<'cc.drm'>({ id: 'asl.cc.no-cx-target', query: 'cc.drm', target: 'sk1.cc.cx-target', ref: 'ASLRB A4.51' });
    r.contribute({
      id: 'asl.cc.vsBroken',
      query: 'cc.targetDrm',
      ref: 'ASLRB A11.16',
      label: '-2 vs broken',
      when: ({ target }, env) => isPersonnel(env, pieceOf(env, target)) && isBroken(pieceOf(env, target)),
      apply: (v) => v - 2,
    });
    r.contribute({
      id: 'asl.cc.vsCx',
      query: 'cc.targetDrm',
      ref: 'ASLRB A4.51',
      label: '-1 vs CX',
      when: ({ target }, env) => isPersonnel(env, pieceOf(env, target)) && isCx(pieceOf(env, target)),
      apply: (v) => v - 1,
    });
    // A11.2: "-2 DRM to all CC attacks made against them ... further modified by adding a +1 DRM for every friendly unit in
    // the Melee which is not attempting to withdraw", touching "only the withdrawing unit" of a mixed attack.
    r.contribute({
      id: 'asl.cc.vsWithdrawing',
      query: 'cc.targetDrm',
      ref: 'ASLRB A11.2',
      label: ({ target }, env) => {
        const n = coveringUnits(env, target).length;
        return `-2 vs Withdrawing${n ? `, +${n} covering` : ''} (A11.2)`;
      },
      when: ({ target }, env) => withdrawing(env, target),
      apply: (v, { target }, env) => v + withdrawalDrm(env, target),
    });

    // ---------------------------------------------------------------- A11.15: Melee of broken units too
    // A prisoner is no combatant (A20.5: an abandoned one stays a prisoner while an enemy is in its Location) and holds no
    // one in Melee, nor is it held, unless in the act of escape (A20.55: escapers attack and may then be in Melee).
    r.contribute({
      id: 'asl.cc.meleeHolds',
      query: 'cc.meleeHolds',
      layer: 500,
      ref: 'ASLRB A11.15, A11.7, A20.5, A20.55',
      apply(_v, { hex }, env) {
        const sides = env.state.sides;
        const inf = (side: SideId) => personnelAt(env, hex, side).filter((p) => !isNonCombatantPrisoner(env, p));
        // "non-Abandoned, Stopped, 'unbroken' (12.1) vehicles": any vehicle that is no wreck, not in Motion or moving (a
        // Shocked or Stunned crew still holds, official Q&A to A11.7).
        const holdingVehicle = (side: SideId) => forceVehicles(env, hex, side).some((x) => !nonStopped(env, x));
        return sides.some((s) => inf(s).length > 0 && (inf(otherSide(env.state, s)).length > 0 || holdingVehicle(otherSide(env.state, s))));
      },
    });

    // ---------------------------------------------------------------- A11.13: SW lost with its possessor
    r.procedure<ResolveCcAttackFn>(CCP.resolveAttack, (next) => (ctx, side, at, plan) => {
      const before = holdings(ctx, at.targets);
      const out = next?.(ctx, side, at, plan);
      if (ctx.state.phase === 'CCPh' || ccStateOf(ctx)?.mph) ccSwLoss(ctx, side, before, out);
      return out;
    });

    // ---------------------------------------------------------------- A11.4: the Ambush drm in full
    r.suppress<'cc.ambushDrm'>({ id: 'asl.cc.ambush.noLeadership', query: 'cc.ambushDrm', target: 'sk1.cc.ambush-drm.leadership', ref: 'ASLRB A11.4' });
    r.suppress<'cc.ambushDrm'>({ id: 'asl.cc.ambush.noInexperienced', query: 'cc.ambushDrm', target: 'sk1.cc.ambush-drm.inexperienced', ref: 'ASLRB A11.18' });
    const part = (id: string, label: string | ((c: { hex: HexId; side: SideId; units: PieceId[] }, env: QueryEnv) => string), ref: string, drm: (c: { hex: HexId; side: SideId; units: PieceId[] }, env: QueryEnv) => number) =>
      r.contribute({
        id: `asl.cc.ambush.${id}`,
        query: 'cc.ambushDrm',
        layer: 0,
        ref,
        label,
        when: (c, env) => drm(c, env) !== 0,
        apply: (v, c, env) => v + drm(c, env),
      });
    // "+2 Cavalry, Vehicle, or in Pillbox" (the H3 example's "+2 vehicle"): the side's force there, its CC units across a
    // pillbox included (B30.6).
    part('vehicle', ({ hex, side }, env) => (forceVehicles(env, hex, side).length ? '+2 Vehicle' : '+2 in Pillbox'), 'ASLRB A11.4', ({ hex, side }, env) =>
      forceVehicles(env, hex, side).length || ccUnits(env, hex, side).some((p) => isPersonnel(env, p) && inPillbox(env, p)) ? 2 : 0,
    );
    // "+1 BU or Stunned AFV (each)": each condition once (as "each" is read for CX and pinned).
    part('bu', '+1 BU AFV', 'ASLRB A11.4', ({ hex, side }, env) => (forceVehicles(env, hex, side).some((v) => armored(env, v) && !isCe(v)) ? 1 : 0));
    part('stunned', '+1 Stunned AFV', 'ASLRB A11.4', ({ hex, side }, env) => (forceVehicles(env, hex, side).some((v) => armored(env, v) && isStunned(v)) ? 1 : 0));
    part(
      'lax',
      ({ units }, env) => (units.some((u) => pieceOf(env, u).tags['lax'] === true) ? '+1 Lax' : units.some((u) => pieceOf(env, u).tags['berserk'] === true) ? '+1 Lax (berserk)' : '+1 Lax (Inexperienced)'),
      'ASLRB A11.18, A19.36, A15.432',
      ({ units }, env) => (units.some((u) => isLax(env, pieceOf(env, u))) ? 1 : 0),
    );
    // "+1 CX, Lax, broken, pinned, or berserk (each)" (A11.4): berserk counts again beside its Lax (A15.432).
    part('berserk', '+1 berserk', 'ASLRB A11.4, A15.432', ({ units }, env) => (units.some((u) => pieceOf(env, u).tags['berserk'] === true) ? 1 : 0));
    part('broken', '+1 broken', 'ASLRB A11.4', ({ units }, env) => (units.some((u) => isBroken(pieceOf(env, u))) ? 1 : 0));
    part('stealthy', '-1 Stealthy', 'ASLRB A11.17', ({ units }, env) => (units.some((u) => isStealthy(env, pieceOf(env, u))) ? -1 : 0));
    // "Leadership modifier of best unpinned Good Order leader unless alone (10.7)": a +1 leader's +1 too; with another SMC
    // he is not alone (A11.14).
    part('leadership', ({ units }, env) => `${signed(ambushLeadership(env, units))} leadership`, 'ASLRB A11.4, A10.7', ({ units }, env) => ambushLeadership(env, units));

    // ---------------------------------------------------------------- A11.14, A11.141: SMC together; solo attacks; withdrawers
    // A leader with another SMC is not alone: he may direct their joint attack (A11.141 "if he attacks alone"); directing is
    // a choice, so only a negative DRM.
    r.contribute({
      id: 'asl.cc.smcLeadership',
      query: 'cc.drm',
      ref: 'ASLRB A11.14, A11.141',
      label: 'leadership',
      when: ({ attackers }, env) => attackers.length > 1 && attackers.every((a) => !!smc(env, pieceOf(env, a)) && !mmc(env, pieceOf(env, a))),
      apply(v, { attackers }, env) {
        const ps = attackers.map((a) => pieceOf(env, a));
        const best = bestLeadership(env, ps.filter((p) => !isPinned(p)), ps);
        return v + Math.min(0, best ?? 0);
      },
    });
    r.contribute({ id: 'asl.cc.mayAttack', query: 'cc.mayAttack', ref: 'ASLRB A11.2', apply: (v, { unit }, env) => v && !withdrawing(env, unit) });
    r.contribute({ id: 'asl.cc.attacksAlone', query: 'cc.attacksAlone', ref: 'ASLRB A11.14', apply: (v, { unit }, env) => v || solo(env, unit) });
    r.contribute({
      id: 'asl.cc.attackIllegal',
      query: 'cc.attackIllegal',
      ref: 'ASLRB A11.2, A11.14',
      apply(v, { hex, attack }, env) {
        if (v) return v;
        for (const a of attack.attackers) {
          const p = pieceOf(env, a);
          if (withdrawing(env, a)) return `${pieceLabel(env, p)} is withdrawing: a withdrawing unit makes no CC attack (ASLRB A11.2)`;
          if (!smc(env, p)) continue;
          const withMmc = attack.attackers.some((x) => !!mmc(env, pieceOf(env, x)));
          if (solo(env, a) && withMmc) return `${pieceLabel(env, p)} announced his solo attack status: he attacks (and defends) without any MMC (ASLRB A11.14)`;
          const st = ccStateOf(env);
          const ambushOrSequential = !!st?.ambusher || st?.step === 'sequential' || st?.step === 'ambusher' || st?.step === 'other';
          if (!withMmc && !solo(env, a) && attack.targets.some((t) => !vehicleOf(env, t)) && soloMustAnnounce(env, a, hex, ambushOrSequential))
            return `${pieceLabel(env, p)} did not announce his solo attack status before the opponent designated: he attacks only with the MMC he is stacked on (ASLRB A11.14)`;
        }
        return null;
      },
    });
    // A11.14, A11.2: "A CC attack cannot single out one or more SMC to attack unless the SMC(s) attack(s) without an MMC, or
    // they are attempting to withdraw (or conversely, to stand) without an accompanying MMC."
    r.contribute({
      id: 'asl.cc.defensiveGroup',
      query: 'cc.defensiveGroup',
      ref: 'ASLRB A11.14, A11.2',
      apply(v, { unit }, env) {
        const p = pieceOf(env, unit);
        if (smc(env, p) && solo(env, unit)) return [unit];
        if (!v.some((x) => !!mmc(env, pieceOf(env, x)))) return v;
        const w = withdrawing(env, unit);
        const anchor = v.find((x) => !!mmc(env, pieceOf(env, x)))!;
        // A SMC whose status differs from his MMC's is a target of his own (each, A11.2 "a separate target").
        if (smc(env, p) && withdrawing(env, anchor) !== w) return [unit];
        return v.filter((x) => x === anchor || (!solo(env, x) && withdrawing(env, x) === withdrawing(env, anchor)));
      },
    });

    // ---------------------------------------------------------------- A11.51: the escort DRM
    r.contribute({
      id: 'asl.cc.escort',
      query: 'cc.drm',
      ref: 'ASLRB A11.51',
      label: ({ hex, targets }, env) => `+${escortDrm(env, hex, targets[0]!)} escort (A11.51)`,
      when: ({ hex, targets, attackers }, env) => targets.length === 1 && !!vehicleOf(env, targets[0]!) && attackers.every((a) => !vehicleOf(env, a)) && escortDrm(env, hex, targets[0]!) > 0,
      apply: (v, { hex, targets }, env) => v + escortDrm(env, hex, targets[0]!),
    });
  },
};

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
