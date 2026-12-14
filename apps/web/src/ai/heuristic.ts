import type { Action, Decision, Engine, GameState, HexId, Piece, QueryEnv } from '@asl/engine';
import {
  defaultPlacement,
  defaultSwAssignment,
  defaultVca,
  defOf,
  hexOfLoc,
  isWeaponDef,
  pieceLabel,
  statics,
} from '@asl/rules';

export interface ScoredAction {
  action: Omit<Action, 'side' | 'decisionId'>;
  score: number;
  label: string;
  hex?: HexId;
}

const stripMeta = (a: Action): Omit<Action, 'side' | 'decisionId'> => {
  const { side: _s, decisionId: _d, ...rest } = a;
  return rest;
};

const hLabel = (hex: string): string => hexOfLoc(hex).replace(/^[a-z]/, '');

/** Build a valid `setup.place` action for the AI side using the engine's own default placement helpers. */
export function buildSetupAction(env: QueryEnv, side: string): Omit<Action, 'side' | 'decisionId'> | null {
  const pieces = Object.values(env.state.pieces).filter((p) => p.side === side && p.loc.kind === 'offboard');
  const todo = pieces.filter((p) => !isWeaponDef(defOf(env, p)));
  const swTodo = pieces.filter((p) => {
    const d = defOf(env, p);
    return d.kind === 'sw' || d.kind === 'gun';
  });
  const assign = defaultSwAssignment(env, todo, {});
  const placements = defaultPlacement(env, side, todo, {}, assign);
  if (!placements) return null;

  const ca: Record<string, number> = {};
  for (const p of todo) {
    if (defOf(env, p).kind === 'vehicle' && placements[p.id]) {
      ca[p.id] = defaultVca(env, placements[p.id]!);
    }
  }
  for (const w of swTodo) {
    if (defOf(env, w).kind === 'gun') {
      const carrier = assign[w.id];
      const at = carrier ? placements[carrier] : undefined;
      if (at) ca[w.id] = defaultVca(env, at);
    }
  }

  return {
    type: 'setup.place',
    placements,
    ...(Object.keys(assign).length ? { sw: assign } : {}),
    ...(Object.keys(ca).length ? { ca } : {}),
  };
}

/** Human-readable short summary of a legal action for captions and LLM prompts. */
export function describeAction(env: QueryEnv, a: Omit<Action, 'side' | 'decisionId'>): { label: string; hex?: HexId } {
  const uName = (id: unknown): string => {
    if (typeof id !== 'string') return '';
    const p = env.state.pieces[id];
    return p ? pieceLabel(env, p).replace(/^\S+ /, '') : id;
  };
  const h = (v: unknown): HexId | undefined => (typeof v === 'string' && v.length > 0 ? hexOfLoc(v) : undefined);

  switch (a.type) {
    case 'phase.end':
      return { label: `End ${env.state.phase}` };
    case 'defPass':
      return { label: 'Pass Defensive First Fire' };
    case 'rally.self':
    case 'rally.leader':
      return { label: `Rally ${uName(a['unit'])}`, hex: h(a['hex']) };
    case 'rally.repair':
      return { label: `Repair ${uName(a['sw'])}` };
    case 'fire':
    case 'defFire': {
      const decl = a['decl'] as { units?: string[]; sw?: string[]; target?: string } | undefined;
      const firers = [...(decl?.units ?? []), ...(decl?.sw ?? [])].map(uName).filter(Boolean).join('+');
      const tgt = decl?.target ? hLabel(decl.target) : '?';
      return { label: `${a.type === 'defFire' ? 'First Fire' : 'Fire'} ${firers || 'units'} → ${tgt}`, hex: h(decl?.target) };
    }
    case 'fire.ordnance':
    case 'defFire.ordnance': {
      const shot = a['shot'] as { weapon?: string; target?: string; targetType?: string } | undefined;
      const tgt = shot?.target ? hLabel(shot.target) : '?';
      return { label: `Ordnance ${uName(shot?.weapon)} (${shot?.targetType ?? 'ITT'}) → ${tgt}`, hex: h(shot?.target) };
    }
    case 'move.begin': {
      const units = (a['units'] as string[] | undefined)?.map(uName).join('+') ?? 'unit';
      return { label: `Begin moving ${units}`, hex: h(a['hex']) };
    }
    case 'move.step':
      return { label: `Move → ${a['to'] ? hLabel(String(a['to'])) : '?'}`, hex: h(a['to']) };
    case 'move.end':
      return { label: 'End unit move' };
    case 'vmove.start':
      return { label: `Start vehicle ${uName(a['vehicle'])}` };
    case 'vmove.stop':
      return { label: 'Stop vehicle' };
    case 'vmove.end':
      return { label: 'End vehicle move' };
    case 'vmove.vbm':
      return { label: `VBM → ${a['to'] ? hLabel(String(a['to'])) : '?'}`, hex: h(a['to']) };
    case 'vmove.ovr':
      return { label: `Overrun → ${a['to'] ? hLabel(String(a['to'])) : '?'}`, hex: h(a['to']) };
    case 'advance':
      return { label: `Advance → ${a['to'] ? hLabel(String(a['to'])) : '?'}`, hex: h(a['to']) };
    case 'rout.step':
      return { label: `Rout → ${a['to'] ? hLabel(String(a['to'])) : '?'}`, hex: h(a['to']) };
    case 'rout.end':
      return { label: 'End rout' };
    case 'cc.begin':
      return { label: `Begin Close Combat in ${a['hex'] ? hLabel(String(a['hex'])) : '?'}`, hex: h(a['hex']) };
    case 'cc.chooseHex':
      return { label: `Select Close Combat hex ${a['hex'] ? hLabel(String(a['hex'])) : '?'}`, hex: h(a['hex']) };
    case 'cc.arranged':
      return { label: 'Confirm Close Combat arrangement' };
    case 'cc.announce': {
      const mode = String(a['as'] ?? '');
      const who = uName(a['unit']);
      if (mode === 'withdraw') return { label: `Announce ${who} withdraws from Close Combat` };
      if (mode === 'solo') return { label: `Set ${who} to Attacks Alone (A11.14)` };
      return { label: `Return ${who} to normal Close Combat (stand)` };
    }
    case 'cc.announced':
      return { label: 'Done announcing Withdrawals (proceed to Close Combat attacks)' };
    case 'cc.declare': {
      const attacks = (a['attacks'] as unknown[] | undefined) ?? [];
      return { label: attacks.length > 0 ? `Declare ${attacks.length} Close Combat attack${attacks.length === 1 ? '' : 's'}` : 'Declare no Close Combat attacks' };
    }
    case 'cc.withdraw':
      return { label: `Withdraw ${uName(a['unit'])} → ${a['to'] ? hLabel(String(a['to'])) : '?'}`, hex: h(a['to']) };
    case 'cc.stay':
      return { label: 'Stay in Close Combat (no withdrawal)' };
    case 'setup.place':
      return { label: 'Place forces on map' };
    default: {
      const targetHex = h(a['to'] ?? a['hex'] ?? a['targetHex']);
      return { label: `${a.type}${targetHex ? ` (${hLabel(targetHex)})` : ''}`, hex: targetHex };
    }
  }
}

/** Distance in hexes between two hex IDs, or Infinity if unavailable. */
function hexDist(env: QueryEnv, a: HexId, b: HexId): number {
  try {
    return statics(env).map.distance(hexOfLoc(a), hexOfLoc(b));
  } catch {
    return 99;
  }
}

/** Find the closest enemy hex to a given hex. */
function nearestEnemyDist(env: QueryEnv, side: string, hex: HexId): number {
  let best = 99;
  for (const p of Object.values(env.state.pieces)) {
    if (p.side !== side && p.loc.kind === 'hex' && !p.tags['wreck'] && !p.tags['hip']) {
      const d = hexDist(env, hex, p.loc.hex);
      if (d < best) best = d;
    }
  }
  return best;
}

/** Score and rank all legal actions for a decision using ASL tactical heuristics. */
export function rankLegalActions(engine: Engine, state: GameState, decision: Decision): ScoredAction[] {
  const env = engine.env(state);
  const side = decision.owner;
  const raw = engine.legalActions(state, side);

  if (decision.kind === 'setup') {
    const setupAct = buildSetupAction(env, side);
    if (setupAct && engine.validate(state, { ...setupAct, side, decisionId: decision.id } as Action) === null) {
      return [{ action: setupAct, score: 1000, label: 'Auto-place forces' }];
    }
  }

  const scored: ScoredAction[] = [];
  for (const full of raw) {
    const a = stripMeta(full);
    const desc = describeAction(env, a);
    let score = 0;

    switch (a.type) {
      case 'rally.leader':
        score = 95;
        break;
      case 'rally.self':
        score = 88;
        break;
      case 'rally.repair':
        score = 85;
        break;
      case 'fire':
      case 'defFire':
        score = 78;
        break;
      case 'fire.ordnance':
      case 'defFire.ordnance':
        score = 82;
        break;
      case 'vmove.ovr':
        score = 84;
        break;
      case 'move.step':
      case 'advance': {
        const to = typeof a['to'] === 'string' ? hexOfLoc(a['to']) : null;
        const d = to ? nearestEnemyDist(env, side, to) : 10;
        score = 65 - Math.min(d, 20);
        break;
      }
      case 'move.begin':
      case 'vmove.start':
        score = 55;
        break;
      case 'rout.step': {
        const to = typeof a['to'] === 'string' ? hexOfLoc(a['to']) : null;
        const d = to ? nearestEnemyDist(env, side, to) : 0;
        score = 50 + Math.min(d, 15);
        break;
      }
      case 'move.end':
      case 'vmove.end':
      case 'rout.end':
        score = 25;
        break;
      case 'cc.arranged':
        score = 90;
        break;
      case 'cc.declare': {
        const attacks = (a['attacks'] as unknown[] | undefined) ?? [];
        score = attacks.length > 0 ? 85 : 20;
        break;
      }
      case 'cc.announced':
        score = 80;
        break;
      case 'cc.chooseHex':
      case 'cc.begin':
        score = 75;
        break;
      case 'cc.withdraw':
        score = 60;
        break;
      case 'cc.stay':
        score = 55;
        break;
      case 'cc.announce':
        score = a['as'] === 'withdraw' ? 28 : 12;
        break;
      case 'defPass':
        score = 40;
        break;
      case 'phase.end':
        score = 10;
        break;
      default:
        score = 35;
        break;
    }

    scored.push({ action: a, score, label: desc.label, hex: desc.hex });
  }

  scored.sort((x, y) => y.score - x.score);
  return scored;
}

/** Whether a decision is trivial/mandatory and should run instantly locally without calling `agy`. */
export function isTrivialDecision(decision: Decision, ranked: ScoredAction[]): boolean {
  if (ranked.length <= 1) return true;
  if (decision.kind === 'setup' || decision.kind === 'sniperPlace' || decision.kind === 'czWindow') return true;
  if (ranked.every((r) => r.action.type === 'cc.announced' || r.action.type === 'cc.announce')) {
    return true;
  }
  const phase = decision.kind === 'phase';
  if (phase && ranked.every((r) => r.action.type === 'rally.leader' || r.action.type === 'rally.self' || r.action.type === 'rally.repair' || r.action.type === 'phase.end')) {
    return true;
  }
  return false;
}

export function pickPieceSummary(env: QueryEnv, p: Piece): string {
  const loc = p.loc.kind === 'hex' ? hLabel(p.loc.hex) : p.loc.kind;
  const flags: string[] = [];
  if (p.tags['broken']) flags.push('broken');
  if (p.tags['pinned']) flags.push('pinned');
  if (p.tags['fire']) flags.push(String(p.tags['fire']));
  if (p.tags['moved']) flags.push('moved');
  if (p.tags['wreck']) flags.push('wreck');
  return `${pieceLabel(env, p)}@${loc}${flags.length ? `[${flags.join(',')}]` : ''}`;
}
