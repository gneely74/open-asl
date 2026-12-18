import type { Action, Ctx, Decision, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { byId, defOf, statics, swHeldBy } from '../common/pieces';
import type { GunDef, SwDef } from '../common/statics';
import { PHASE_DECISION, askPhaseOwner } from '../common/turn';
import { leaderSwBar } from '../sk1/fire';
import { phaseOwner, swUsedThisPhase } from '../sk1/firePhases';
import { SETUP_DECISION, SETUP_PLACED, type SetupAction, type SetupPlacedFn } from '../sk1/scenario';
import { T, actionIllegal, firedMarker, fireMarker, isBroken, isDismantled, isGoodOrder, mmc, pieceOf, setTags, smc } from '../sk1/status';
import { acqClearOf } from '../sk2/status';
import { weaponsHandled } from './swSelfDestruction';

/*
 * Dismantled (dm) SW (ASLRB A9.8 and its footnote 14; C9.2; B27.1). Full ASL only: no Starter Kit rulebook has dm weapons.
 * - Which: "Any light mortar of ≥ four PP, 76-82mm mortar, or non-Russian HMG/MMG [EXC: Russian .50 Cal. MG]". In the counter
 *   set: every light mortar (4 or 5 PP), the 76mm, 81mm and 82mm mortars (Guns), every MMG/HMG but the Russian MMG and HMG.
 * - PP "halved (FRU)"; a 76-82mm mortar "portaged by Infantry in the dm state at a cost of five PP apiece" (C9.2: then "a 1/2"
 *   counter ... portaged as a five PP SW rather than being subject to normal Gun Movement rules"); the Japanese HMG is 3 PP
 *   dm (Q&A [K33] to A9.8: an exception to the halving).
 * - Conversion: by the possessing unit (a SMC too, official Q&A [An95w; An96] to A9.8) in its own PFPh/DFPh "in which the weapon
 *   has not fired", as a use of that SW "including the use of all ROF": the weapon is marked as having fired that phase (Prep
 *   Fire in the PFPh, so no AFPh fire, Q&A [VFTT]; Final Fire in the DFPh) and its possessor has used a SW (SK1 4.0: so it is
 *   marked Prep Fire after the PFPh and may not move, Q&A [VFTT 2 Feb 1998]). "A unit may assemble/disassemble only as many
 *   weapons as it could fire". A malfunctioned weapon may be dismantled, and repaired while dm "using its normal, assembled R#".
 *   The captor converts a captured weapon "as if it were his own".
 * - "A dm SW may not be fired until reassembled [EXC: a German dm HMG/MMG may be fired as a German LMG]": as the German LMG
 *   (3-8, ROF 1, inherent B12) in every respect, so also in the AFPh after moving (A4.41 EXC); one that malfunctions as a LMG
 *   stays malfunctioned until repaired or removed, or reassembled (then its MMG/HMG is malfunctioned).
 * - A dm 76-82mm mortar is portaged as a ½" SW (`gunHeldBy`, movement): Gun rules apply again once it is reassembled; its
 *   Acquired Target counter is lost on dismantling. B27.1: "The only 5/8" counter which may be ... Placed beneath a foxhole
 *   counter is a mortar (and even it may not enter/exit unless dm)": dm it goes beneath with its possessor, and out again.
 * - "A weapon may start a scenario dm at the owner's option": a setup choice (`SetupAction.dm`).
 * - A dm 81mm mortar keeps its Gun CVP (Q&A [K33] to A9.8 & A26.212): its counter is unchanged.
 * Not here: weapons Removed or Scrounged from vehicles (no Scrounging), Passengers (Q&A [K33]: they may not convert; no
 * Passengers yet), a card listing a weapon dm (no card in the set does).
 */

export const DM_TAG = T.dismantled;
export const DM_EVENT = 'asl.dm.converted';
export type DmAction = Action & { type: 'dm.dismantle' | 'dm.assemble'; sw: PieceId };

/** Whether weapon `p` may be dismantled (A9.8). */
export function dmCapable(env: QueryEnv, p: Piece): boolean {
  const d = defOf(env, p);
  if (d.kind === 'gun') return (d as GunDef).type === 'MTR' && (d as GunDef).caliber >= 76 && (d as GunDef).caliber <= 82;
  if (d.kind !== 'sw') return false;
  const s = d as SwDef;
  if (s.fixed) return false;
  if (s.type === 'MTR') return s.pp >= 4;
  if (s.type === 'MMG' || s.type === 'HMG') return s.nationality !== 'ru' || s.id.endsWith('HMG50');
  return false;
}

/** The PP of a dm weapon (A9.8, C9.2; Q&A [K33]: the Japanese HMG 3). */
export function dmPp(env: QueryEnv, p: Piece): number {
  const d = defOf(env, p);
  if (d.kind === 'gun') return 5;
  if (d.id === 'ja.HMG') return 3;
  return Math.ceil((d as SwDef).pp / 2);
}

/** The German LMG a German dm MMG/HMG fires as (A9.8 and footnote 14), or null. */
function germanLmg(env: QueryEnv, p: Piece): SwDef | null {
  const d = defOf(env, p);
  if (d.kind !== 'sw' || d.nationality !== 'ge' || ((d as SwDef).type !== 'MMG' && (d as SwDef).type !== 'HMG')) return null;
  const lmg = statics(env).counters['ge.LMG'];
  return lmg && lmg.kind === 'sw' ? (lmg as SwDef) : null;
}

/** Why the phase owner's unit may not dismantle (`to` true) or reassemble (`to` false) weapon `swId` now, or null (A9.8). */
export function dmConvertIllegal(env: QueryEnv, swId: PieceId, side: SideId, to: boolean): string | null {
  const w = env.state.pieces[swId];
  if (!w || !dmCapable(env, w)) return 'Not a weapon that may be dismantled (ASLRB A9.8: light mortars of four PP or more, 76-82mm mortars, non-Russian MMG/HMG and the Russian .50-cal)';
  if (isDismantled(w) === to) return to ? 'It is already dismantled' : 'It is not dismantled';
  if (env.state.phase !== 'PFPh' && env.state.phase !== 'DFPh') return 'A weapon is dismantled or reassembled only in the PFPh or DFPh (ASLRB A9.8)';
  if (w.loc.kind !== 'held') return 'Only the unit possessing it may do that (ASLRB A9.8)';
  const holder = pieceOf(env, w.loc.by);
  if (holder.side !== side || phaseOwner(env) !== side) return 'Not your weapon';
  if (!mmc(env, holder) && !smc(env, holder)) return 'Only Infantry may do that';
  if (isBroken(holder) || !isGoodOrder(env, holder)) return 'Only a Good Order unit may do that';
  const halted = actionIllegal(env, [holder.id]);
  if (halted) return halted;
  if (firedMarker(w) || w.tags[T.rofFired] !== undefined) return 'It has fired this phase (ASLRB A9.8)';
  if (env.state.phase === 'PFPh' && fireMarker(holder) === 'opp') return 'Designated for Opportunity Fire: its weapons wait for the AFPh (ASLRB A7.25)';
  // A use of a SW (A9.8): what bars a SW use bars it (SK1 4.0; ASLRB A9.12).
  const bar = leaderSwBar(env, holder, env.state.phase === 'PFPh' ? 'prep' : 'final');
  if (bar) return bar;
  if (env.state.phase === 'PFPh' && fireMarker(holder)) return 'It has already fired this phase';
  const limit = mmc(env, holder)?.kind === 'squad' ? 2 : 1;
  if (weaponsHandled(env, holder) + 1 > limit) return `${holder.id} may ${to ? 'dismantle' : 'reassemble'} only as many weapons as it could fire: ${limit} this phase (ASLRB A9.8)`;
  return null;
}

/** The conversions `side` may make now, for `legal()`. */
export function dmCandidates(env: QueryEnv, side: SideId): { type: 'dm.dismantle' | 'dm.assemble'; sw: PieceId }[] {
  if (env.state.phase !== 'PFPh' && env.state.phase !== 'DFPh') return [];
  const out: { type: 'dm.dismantle' | 'dm.assemble'; sw: PieceId }[] = [];
  for (const u of Object.values(env.state.pieces).filter((p) => p.side === side && p.loc.kind === 'hex').sort(byId)) {
    for (const w of swHeldBy(env.state, u.id).sort(byId)) {
      const to = !isDismantled(w);
      if (!dmConvertIllegal(env, w.id, side, to)) out.push({ type: to ? 'dm.dismantle' : 'dm.assemble', sw: w.id });
    }
  }
  return out;
}

function convert(ctx: Ctx, swId: PieceId, to: boolean) {
  const w = pieceOf(ctx, swId);
  const holder = pieceOf(ctx, (w.loc as { by: PieceId }).by);
  const used = swUsedThisPhase(ctx, holder) + 1;
  const marker = ctx.state.phase === 'PFPh' ? 'prep' : 'final';
  // The weapon has used its ROF (A9.8): it has "fired" this phase.
  setTags(ctx, w.id, { [T.dismantled]: to ? true : null, [T.fire]: marker, ...(to && defOf(ctx, w).kind === 'gun' ? acqClearOf(w) : {}) });
  const m = mmc(ctx, holder);
  setTags(ctx, holder.id, {
    [T.firedSw]: true,
    [T.firedSwAs]: ctx.state.phase === 'PFPh' ? 'prep' : 'first',
    [T.swDestroyed]: ((holder.tags[T.swDestroyed] as number | undefined) ?? 0) + 1,
    ...((m?.kind === 'hs' && used >= 1) || (m?.kind === 'squad' && used >= 2) ? { [T.ownFpForfeit]: true } : {}),
  });
  ctx.emit(DM_EVENT, { sw: w.id, by: holder.id, dismantled: to });
}

export const aslDismantledModule: RuleModule = {
  id: 'asl.dismantled',
  ref: 'ASLRB A9.8, C9.2, B27.1, A4.41',
  summary: 'Dismantled MMG/HMG and mortars: half PP (a 76-82mm mortar a 5 PP SW), converted as a SW use, no fire but a German MG as LMG.',
  requires: ['sk1.firePhases', 'sk1.scenario'],
  install(r) {
    r.contribute({ id: 'asl.dm.firesAs', query: 'sw.dmFiresAs', ref: 'ASLRB A9.8', apply: (v, { sw }, env) => germanLmg(env, pieceOf(env, sw)) ?? v });
    r.contribute({
      id: 'asl.dm.pp',
      query: 'sw.pp',
      layer: 20,
      ref: 'ASLRB A9.8, C9.2',
      apply: (v, { sw }, env) => {
        const p = env.state.pieces[sw];
        return p && isDismantled(p) && dmCapable(env, p) ? dmPp(env, p) : v;
      },
    });
    r.contribute({
      id: 'asl.dm.noFire',
      query: 'fire.illegal',
      layer: 50,
      ref: 'ASLRB A9.8',
      apply: (v, { decl }, env) => {
        if (v) return v;
        const dm = decl.sw.find((id) => {
          const p = env.state.pieces[id];
          return !!p && isDismantled(p) && !germanLmg(env, p);
        });
        return dm ? `${dm} is dismantled: it may not fire until reassembled (ASLRB A9.8)` : null;
      },
    });
    r.contribute({
      id: 'asl.dm.noOrdnance',
      query: 'ordnance.illegal',
      ref: 'ASLRB A9.8',
      apply: (v, { shot }, env) => (env.state.pieces[shot.weapon] && isDismantled(env.state.pieces[shot.weapon]!) ? 'It is dismantled: it may not fire until reassembled (ASLRB A9.8)' : v),
    });
    r.event<{ sw: PieceId; by: PieceId; dismantled: boolean }>({ type: DM_EVENT, apply() {} });
    for (const type of ['dm.dismantle', 'dm.assemble'] as const) {
      r.action<DmAction>({
        type,
        decisionKinds: [PHASE_DECISION],
        legal: (env, d) => dmCandidates(env, d.owner).filter((a) => a.type === type),
        validate: (env, a) => dmConvertIllegal(env, a.sw, a.side, type === 'dm.dismantle'),
        resolve(ctx, a) {
          convert(ctx, a.sw, type === 'dm.dismantle');
          ctx.popDecision();
          askPhaseOwner(ctx, phaseOwner(ctx));
        },
      });
    }
    // "A weapon may start a scenario dm at the owner's option" (A9.8, A2.52): named in the side's setup.
    r.contribute({
      id: 'asl.dm.setup',
      query: 'setup.illegal',
      ref: 'ASLRB A9.8',
      apply: (v, { side, action }, env) => {
        if (v) return v;
        for (const id of (action as SetupAction).dm ?? []) {
          const p = env.state.pieces[id];
          if (!p || p.side !== side || !dmCapable(env, p)) return `${id} may not start dismantled (ASLRB A9.8)`;
        }
        return null;
      },
    });
    r.procedure<SetupPlacedFn>(SETUP_PLACED, (next) => (ctx, action, decision: Decision) => {
      next?.(ctx, action, decision);
      for (const id of [...(action.dm ?? [])].sort()) if (ctx.state.pieces[id] && !isDismantled(ctx.state.pieces[id]!)) setTags(ctx, id, { [T.dismantled]: true });
    });
    void SETUP_DECISION;
  },
};
