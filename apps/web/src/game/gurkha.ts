import type { Action, Decision, HexId, Piece, QueryEnv, SideId } from '@asl/engine';
import { GURKHA_HTH, HTH_MARKER, ccStateOf, gurkhaHthIllegal, isAnzac, isGreen, isGurkha, isItalianNonElite, minorVsItalians, mmc, statics } from '@asl/rules';

/*
 * British, Italian and Allied Minor Nationality Distinctions on the CC Location and the hover card (ASLRB A25.43, A25.44,
 * A25.64, A25.9, J2.31).
 * - Gurkha Hand-to-Hand (A25.43): at the Gurkha player's CC declaration, after the Ambush dr, an entry "Hand-to-Hand (Gurkha)"
 *   for the CC Location, greyed with the engine's reason when it may not be taken. Taken, the Location shows the H-t-H CC
 *   counter (the H-t-H Melee counter once the Melee continues) and the CC preview reads the red Kill Numbers and the -1.
 * - The hover card names what the counter does not show: a Gurkha (Commando unless Green, Stealthy, no Disruption or RtPh
 *   surrender), an ANZAC (Stealthy unless Green), a Lax Italian, a Greek or Yugoslav broken side +1 vs an all-Italian OB.
 */

export const GURKHA_HTH_LABEL = 'Hand-to-Hand (Gurkha)';
const HTH_HINT = 'Make this Close Combat Hand-to-Hand for as long as its Melee lasts: the red Kill Numbers for both sides, -1 to each attack by an armed, unpinned Gurkha vs Infantry; never by or vs a vehicle or pillbox occupant (ASLRB A25.43, J2.31)';

export interface HthEntry {
  label: string;
  hint: string;
  action: Action | null;
  disabled: string | null;
}

/**
 * The Hand-to-Hand entry for `hex` at `side`'s CC declaration (full ASL only), or null when the declaring side has no Gurkha
 * unit there. `legal` is the side's legal actions; `check` the engine's reason for an action.
 */
export function gurkhaHthEntry(env: QueryEnv, decision: Decision | undefined, hex: HexId, legal: Action[]): HthEntry | null {
  if (statics(env).scenario.ruleset !== 'full-asl' || decision?.kind !== 'ccDeclare') return null;
  const st = ccStateOf(env);
  if (!st || st.hex !== hex) return null;
  const side: SideId = decision.owner;
  const here = Object.values(env.state.pieces).some((p) => p.side === side && isGurkha(p) && p.loc.kind === 'hex' && p.loc.hex === hex);
  if (!here) return null;
  const action = legal.find((a) => a.type === 'cc.handToHand' && a['hex'] === hex) ?? null;
  const why = action ? null : gurkhaHthIllegal(env, side, hex);
  return { label: GURKHA_HTH_LABEL, hint: why ?? HTH_HINT, action, disabled: why };
}

/** Whether a Gurkha Hand-to-Hand CC is in force in a Location's markers: the H-t-H counters stand for CC and Melee. */
export const gurkhaHthMarkers = (markers: Record<string, unknown> | undefined): boolean => markers?.[HTH_MARKER] === GURKHA_HTH;

/** The VASL H-t-H counter a Location's Hand-to-Hand CC shows (the Melee one once the Melee goes on), or null (J2.31). */
export const hthCounter = (markers: Record<string, unknown> | undefined): 'H2H' | 'H2HCC' | null =>
  gurkhaHthMarkers(markers) ? (markers?.['melee'] ? 'H2H' : 'H2HCC') : null;

/** Hover-card lines for the British, Italian and Allied Minor distinctions of `p` (full ASL only). */
export function alliedCardLines(env: QueryEnv, p: Piece): { label: string }[] {
  if (statics(env).scenario.ruleset !== 'full-asl') return [];
  const out: { label: string }[] = [];
  if (isGurkha(p))
    out.push({ label: `Gurkha: ${isGreen(env, p) ? '' : 'Commando (ELR 5), '}Stealthy unless Lax; Hand-to-Hand CC at his option; never Disrupted or surrenders in the RtPh (ASLRB A25.43)` });
  if (isAnzac(p)) out.push({ label: isGreen(env, p) ? 'ANZAC: Green, so not Stealthy (ASLRB A25.44)' : 'ANZAC: Stealthy while in Good Order (ASLRB A25.44)' });
  if (isItalianNonElite(env, p)) out.push({ label: 'Non-elite Italian: always Lax; capturing it has no +1, and as a prisoner it never escapes (ASLRB A25.63, A25.64)' });
  if (minorVsItalians(env, p)) {
    const printed = mmc(env, p)?.brokenMorale;
    out.push({ label: printed === undefined ? 'Facing an all-Italian OB: broken Morale +1 (ASLRB A25.9)' : `Facing an all-Italian OB: broken Morale ${printed + 1}, one above the printed ${printed} (ASLRB A25.9)` });
  }
  return out;
}
