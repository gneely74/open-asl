import type { RuleModule } from '@asl/engine';
import { locOf } from '../common/location';
import { P as MP, applyElr, elrReplacement, type FailMcFn, type UnitFn } from '../sk1/morale';
import { activeRout } from '../sk1/rout';
import { inMelee, pieceOf, smc } from '../sk1/status';

/**
 * Leader Loss in full ASL (ASLRB A10.2, A10.21, A10.22, A7.8), over the Starter Kit's checks (SK1 3.2.1):
 * - "higher Morale Level leaders checking before lower" (A10.2): by current Morale, the better leader first on a tie. A
 *   leader lends only to a leader of lower Morale (A10.22, shared with SK1 3.2.1's "lower morale leaders").
 * - Units "in CC (11.141)" neither take nor cause a LLMC/LLTC: in the CCPh, and units locked in Melee in any phase (a unit
 *   merely under a CC counter is not).
 * - A leader lost while routing: only the routing stack takes the check (A10.2 "in the same moving stack"; the Defensive
 *   First Fire case is the shared `movingWith`).
 * - The LLTC of a leader broken and Replaced uses his Morale and DRM after the Replacement: the Replacement comes first.
 * - A LLMC is not an IFT MC: passing it by exactly its Morale does not pin (A7.8 "an IFT MC that is passed by rolling the
 *   highest DR possible").
 * Mandatory leadership (A10.72): "A player cannot decline use of a non-zero (whether positive or negative) leadership
 * modifier in the same Location or moving stack when performing a MC/TC ... unless there is another leader present ... whose
 * leadership modifier he can substitute": a +1 leader who passed his own check lends his +1 to the MC/TC of the units with
 * him, unless a better leader lends too (`mc.leadershipMandatory`, read by `lentLeadership`: the group MC, the shot odds, the
 * Infantry OVR NTC, the berserk TC). Applying it costs a concealed leader his "?" as a negative DRM does (A12.141).
 * A Commissar is exempt from the checks and causes them to every unit of his Location, whatever its Morale (A25.221:
 * `asl/commissar.ts`, through `leaderLoss.exempt` and `leaderLoss.anyMorale`).
 * Not in play: Riders, Passengers, Climbers, Allied Troops' leadership (A10.7).
 */
export const aslLeaderLossModule: RuleModule = {
  id: 'asl.leaderLoss',
  ref: 'ASLRB A10.2, A10.21, A10.22, A10.72, A7.8',
  summary: 'Leader Loss: leaders check by Morale, Melee units immune, only the routing stack, LLTC after Replacement, no pin on a LLMC; a +1 leadership DRM applies to a MC/TC too.',
  requires: ['sk1.morale', 'sk1.rout'],
  install(r) {
    r.contribute({ id: 'asl.leaderLoss.byMorale', query: 'mc.leadersByMorale', ref: 'ASLRB A10.2', apply: () => true });
    r.contribute({ id: 'asl.leadership.mandatory', query: 'mc.leadershipMandatory', ref: 'ASLRB A10.72', apply: () => true });
    r.contribute({
      id: 'asl.leaderLoss.melee',
      query: 'leaderLoss.inCc',
      ref: 'ASLRB A10.2, A11.141',
      apply: (v, { unit }, env) => v || inMelee(env, locOf(env.state, pieceOf(env, unit))),
    });
    r.contribute({
      id: 'asl.leaderLoss.routing',
      query: 'leaderLoss.only',
      ref: 'ASLRB A10.2',
      apply(v, { unit }, env) {
        if (env.state.phase !== 'RtPh') return v;
        const act = activeRout(env);
        if (!act) return v;
        const stack = [act.unit, ...act.escort];
        return stack.includes(unit) ? [...new Set([...stack, ...act.leaders])].sort() : v;
      },
    });
    r.contribute({ id: 'asl.leaderLoss.noPin', query: 'mc.pinsOnExact', ref: 'ASLRB A7.8', apply: (v, { reason }) => v && reason !== 'LLMC' });
    // A leader failing a MC by more than his ELR is Replaced, then broken: the LLTC he causes uses the Replaced leader's
    // Morale and DRM (official Q&A to A10.2; A10.31 "after any unit Replacement").
    r.procedure<FailMcFn>(MP.failMc, (next) => (ctx, unit, failedBy, reason) => {
      if (smc(ctx, pieceOf(ctx, unit)) && elrReplacement(ctx, unit, failedBy)) {
        applyElr(ctx, unit, failedBy);
        ctx.proc<UnitFn>(MP.breakUnit)(ctx, unit);
        return;
      }
      next!(ctx, unit, failedBy, reason);
    });
  },
};
