import type { GameEvent, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { statics } from '../common/pieces';
import { RP, type FieldPromotionFn } from '../sk1/rally';
import { pieceOf, setTags } from '../sk1/status';

/**
 * Fanaticism (ASLRB A10.8, A.18, A1.32, A7.9, A11.6, A15.3, A19.12).
 *
 * "Fanaticism is evoked only by SSR or Battle Hardening" (A10.8): here by the scenario's `fanatic` SSR (units by side and
 * counter type); Battle Hardening (A15.3) is not in play yet and will set the same tag. A Fanatic unit:
 * - has "both its normal and broken Morale Levels increased by one", never above 10 (A.18: "even if the unit is Fanatic";
 *   the ceiling is applied last, so an Encircled Fanatic 10-2 has 10);
 * - is "not subject to Cowering" (A7.9) "or PAATC" (A11.6), nor to Disruption, "although they can be Reduced/broken normally
 *   for all purposes of Unit Substitution" (A19.12, A19.13): it stays Fanatic when Replaced or Reduced (A15.3 "for the
 *   remainder of the game even if subsequently Replaced or Reduced"), its HS too, and so does a SMC it creates (A10.8, A18.2);
 * - recombining with a HS that is not Fanatic makes a squad that is not (A1.32).
 * The RtPh surrender exemption (A10.8, A20.21) is `asl/surrender.ts`'s. Not here: Heat of Battle (A15.4 "Treat as Berserk
 * if ... Fanatics").
 */

export const FANATIC = 'fanatic';
export const FANATIC_MODULE = 'fanatic';
export interface FanaticParams {
  side: SideId;
  /** The counter types that are Fanatic; every Personnel unit of the side when absent. */
  defs?: string[];
  rule?: string;
}

export const isFanatic = (p: Piece) => p.tags[FANATIC] === true;

const paramsOf = (env: QueryEnv): FanaticParams[] =>
  statics(env)
    .scenario.ssr.filter((s) => s.module === FANATIC_MODULE && s.params)
    .map((s) => s.params as unknown as FanaticParams);

/** Whether the scenario makes a unit of this side and counter type Fanatic. */
export const fanaticBySsr = (env: QueryEnv, side: SideId, defId: string): boolean => paramsOf(env).some((q) => q.side === side && (!q.defs || q.defs.includes(defId)));

export const aslFanaticModule: RuleModule = {
  id: 'asl.fanatic',
  ref: 'ASLRB A10.8, A.18, A1.32, A7.9, A11.6, A19.12',
  summary: 'Fanaticism by SSR: Morale +1 (both sides), no Cowering, PAATC or Disruption; kept through Replacement; a created leader is Fanatic.',
  requires: ['sk1.status', 'sk1.rally'],
  install(r) {
    r.contribute({ id: 'asl.fanatic.morale', query: 'unit.morale', ref: 'ASLRB A10.8', label: '+1 Fanatic', when: ({ unit }, env) => isFanatic(pieceOf(env, unit)), apply: (v) => v + 1 });
    r.contribute({ id: 'asl.fanatic.paatc', query: 'paatc.exempt', ref: 'ASLRB A11.6', apply: (v, { unit }, env) => v || isFanatic(pieceOf(env, unit)) });
    // The SSR's units are Fanatic as they come on the map (set up, or entering).
    r.replace<{ piece: Piece }>({
      id: 'asl.fanatic.ssr',
      event: 'piece.created',
      when: (env, ev) => !isFanatic(ev.payload.piece) && paramsOf(env).length > 0 && fanaticBySsr(env, ev.payload.piece.side, ev.payload.piece.defId),
      replace: (_env, ev) => [{ ...ev, payload: { ...ev.payload, piece: { ...ev.payload.piece, tags: { ...ev.payload.piece.tags, [FANATIC]: true } } } } as GameEvent],
    });
    // A SMC created from a Fanatic MMC is also Fanatic (A10.8).
    r.procedure<FieldPromotionFn>(RP.fieldPromotion, (next) => (ctx, unit, morale, opts) => {
      const fanatic = ctx.state.pieces[unit] ? isFanatic(pieceOf(ctx, unit)) : false;
      const created = next!(ctx, unit, morale, opts);
      if (created && fanatic && ctx.state.pieces[created]) setTags(ctx, created, { [FANATIC]: true });
      return created;
    });
    // A Fanatic HS and a non-Fanatic HS may Recombine, "but the resulting Squad is not Fanatic" (A1.32).
    r.replace<{ squad: PieceId; removed: PieceId }>({
      id: 'asl.fanatic.recombine',
      event: 'asl.recombined',
      when: (env, ev) => {
        const keep = env.state.pieces[ev.payload.squad];
        const gone = env.state.pieces[ev.payload.removed];
        return !!keep && !!gone && isFanatic(keep) !== isFanatic(gone);
      },
      replace: (_env, ev) => [{ type: 'piece.tagged', payload: { id: ev.payload.squad, tags: { [FANATIC]: null } } } as GameEvent, ev],
    });
  },
};
