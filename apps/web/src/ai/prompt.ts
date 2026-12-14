import type { Decision, GameState, QueryEnv } from '@asl/engine';
import { pickPieceSummary, type ScoredAction } from './heuristic';

/**
 * Build a compact, concealment-safe tactical prompt for Antigravity (`agy --print --output-format json`).
 * Only enemy units that are not HIP are included; concealed stacks are summarized without revealing hidden contents.
 */
export function buildTacticalPrompt(
  env: QueryEnv,
  state: GameState,
  decision: Decision,
  candidates: ScoredAction[],
): string {
  const side = decision.owner;
  const scenario = (env.statics as { scenario?: { title?: string; victoryText?: string; turns?: number } }).scenario;
  const ownUnits: string[] = [];
  const enemyUnits: string[] = [];

  for (const p of Object.values(state.pieces)) {
    if (p.loc.kind !== 'hex') continue;
    if (p.side === side) {
      ownUnits.push(pickPieceSummary(env, p));
    } else if (!p.tags['hip']) {
      if (p.tags['concealed']) {
        enemyUnits.push(`Concealed?@${p.loc.hex.replace(/^[a-z]/, '')}`);
      } else {
        enemyUnits.push(pickPieceSummary(env, p));
      }
    }
  }

  const actionLines = candidates.map((c, i) => `  [${i}] ${c.label}`).join('\n');

  return [
    `You are playing Advanced Squad Leader (ASL) as side "${side}".`,
    `Scenario: ${scenario?.title ?? 'ASL'} | Turn ${state.turn}/${scenario?.turns ?? '?'} | Phase: ${state.phase} | Decision: ${decision.kind}`,
    scenario?.victoryText ? `Victory: ${scenario.victoryText}` : '',
    `Your units (${ownUnits.length}): ${ownUnits.slice(0, 24).join(', ')}`,
    `Visible enemy units (${enemyUnits.length}): ${enemyUnits.slice(0, 24).join(', ')}`,
    `Choose the strongest tactical action index from the numbered legal actions below:`,
    actionLines,
    `Return ONLY valid JSON matching {"actionIndex": <int 0..${candidates.length - 1}>, "reasoning": "<short 5-12 word tactical caption>"}.`,
  ]
    .filter(Boolean)
    .join('\n');
}
