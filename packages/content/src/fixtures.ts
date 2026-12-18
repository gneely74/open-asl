import type { Action, Decision, Engine, GameEvent, GameState, HexId, PieceId, SideId } from '@asl/engine';
import { CZ_WINDOW, defOf, hexOfLoc, SNIPER_CHOICE_DECISION, SNIPER_PLACE_DECISION, SNIPER_REPOSITION_DECISION, bestGoodOrderLeadership, byId, hwCandidates, moveState, nearestSpine, sideToward, sniperPinned, sniperPlacement, statics, type FortPlacement } from '@asl/rules';

/*
 * DEV FIXTURES: named positions to start a play test from (development builds only).
 *
 * A fixture is a short script of ordinary, legal player actions: the fortified-building designation, both
 * setups with chosen hexes, then moves, advances and phase ends up to the position wanted. `fixtureActions`
 * runs the script on a fresh game (`newGame`, no action yet) and returns the actions; the web app submits
 * them to a hotseat game, which records them like any other (so the match replays, scores and makes its
 * after action report as usual), and a rules test can submit them to an engine. Nothing reaches into the
 * game state from outside: a position the rules do not allow cannot be built, and the script stops with
 * the rule's own message.
 *
 * Where they show up: in a `pnpm dev` build (never production), the scenario's Deploy panel offers
 * "Dev fixture" next to the hotseat card, and `/app/match/<id>?fixture=<fixture id>` loads one into a
 * hotseat match that has no action yet. Drivers can call `window.aslGame.loadFixture('<id>')` instead.
 *
 * Adding a fixture: append a `DevFixture` to `DEV_FIXTURES` and give `build` the steps.
 * - Name units by counter def and number within the side: `f.unit('ru', 'ru.447', 2)` is the side's second
 *   4-4-7 in order of battle order (a SW by its def: `f.sw('ge', 'ge.DC')`).
 * - `f.fortify(['uP2', 'uP2:1'])` answers the `fortified-buildings` designation with Locations (ASLRB B23.911).
 * - `f.fortPlace(counters)` places a side's fortification counters in its setup decision (the `fortifications` rule).
 * - `f.setup(side, { [unit]: hex }, { [sw]: unit })` places the side's at-start units; units left out take
 *   the engine's default placement. SW go with the unit the scenario gives them to unless reassigned.
 * - `f.until(phase, { turn, attacker })` ends every phase (and declines every Defensive Fire, rout or CC
 *   choice) until that phase of that Player Turn has begun.
 * - `f.move(units, [hex, ...])` moves a stack step by step (the other side declines its fire), `f.advance`,
 *   `f.act(action)` for anything else, as the side whose decision it is.
 * - Add a test in `packages/content/test/fixtures.test.ts`: every fixture is built there, so a rules change
 *   that breaks one fails the suite rather than the play test.
 */

export interface DevFixture {
  id: string;
  scenarioId: string;
  title: string;
  description: string;
  build(f: FixtureBuilder): void;
}

/** Whether `type` is among the legal actions of the decision now pending. */
const legalNow = (f: FixtureBuilder, type: string) => f.engine.legalActions(f.state, f.decision.owner).some((a) => a.type === type);

/** Answers that decline or end a decision, in the order the fixture runner tries them. */
// A surrender is taken and a capture choice made with the first answer listed (ASLRB A20.21, A20.22); an escape is not tried.
// Battle Hardening is accepted, as when its owner's time runs out (ASLRB A15.3). A Sniper counter goes in the first hex its
// placement allows (ASLRB A14.2).
const PASSES = ['defPass', 'defRofDecline', 'defMotion.done', 'move.end', 'cc.arranged', 'cc.announced', 'cc.stay', 'blaze.stay', 'rout.volBreakDone', 'hd.choose', 'escape.done', 'surrender.accept', 'capture.choose', 'prisoners.chooseGuard', 'prisoners.rearmAs', 'hob.harden', 'integrity.regain', 'wa.done', 'sniper.place', 'endPhase'];

type Step = Omit<Action, 'side' | 'decisionId'> & Record<string, unknown>;

/** The answer that declines or ends the decision pending in `state` (`FixtureBuilder.pass`, and the look-ahead below). */
function passAction(engine: Engine, state: GameState): Step {
  const d = engine.currentDecision(state);
  if (!d) throw new Error(`Fixture: no decision pending (phase ${state.phase})`);
  // The order of Fire Lanes crossing a Location (full ASL, A9.222) takes what a timeout takes: the first lane by letter.
  if (d.kind === 'fireLaneOrder') return { type: 'fireLane.next', lane: (d.data as { lanes: string[] }).lanes[0]! };
  // A window about a "?" or hidden unit (full ASL, A12.1 footnote 18) takes the engine's own standing order.
  if (d.kind === 'asl.cz.window') return { type: 'cz.window', choice: (d.data as { fallback: unknown }).fallback };
  // A Sniper target choice (full ASL, A14.2, A14.21) takes what a timeout takes: Random Selection when offered, else the first.
  if (d.kind === 'asl.sniperChoice') {
    const choices = (d.data as { choices: string[] }).choices;
    return { type: 'sniper.choose', choice: choices.includes('random') ? 'random' : choices[0]! };
  }
  const legal = engine.legalActions(state, d.owner);
  const cc = legal.find((a) => a.type === 'cc.declare' && Array.isArray(a['attacks']) && (a['attacks'] as unknown[]).length === 0);
  // A unit bound to Withdraw from Melee (ASLRB A11.2, A11.16) goes to the first Location it may.
  // A full ASL berserk stack must charge before anything else of its side moves (ASLRB A15.43): it takes the first
  // route step offered until it may stop. A Sniper counter repositioned after a forfeit (A14.2) goes to the first hex
  // its placement allows.
  const pick =
    PASSES.map((t) => legal.find((a) => a.type === t)).find(Boolean) ?? cc ?? legal.find((a) => a.type === 'cc.withdraw') ?? legal.find((a) => a.type === 'move.start' || a.type === 'move.step') ?? legal.find((a) => a.type === 'rout.designate') ?? legal.find((a) => a.type === 'rout.step') ?? legal.find((a) => a.type === 'tpbf.fire' || a.type === 'setup.offboard') ?? legal.find((a) => a.type === 'cc.chooseHex') ?? legal.find((a) => a.type === 'sniper.reposition');
  if (!pick) throw new Error(`Fixture: no way to pass the ${d.kind} decision of ${d.owner} in ${state.phase} (legal: ${[...new Set(legal.map((a) => a.type))].join(', ')})`);
  const { side: _s, decisionId: _d, ...rest } = pick;
  return rest as Step;
}

/** Builds a fixture by submitting actions to an engine, collecting them in order. */
export class FixtureBuilder {
  readonly actions: Action[] = [];
  /** The events of every action submitted, in order (a fixture that stops on what the dice give reads them). */
  readonly events: GameEvent[] = [];
  constructor(
    readonly engine: Engine,
    public state: GameState,
  ) {}

  get decision(): Decision {
    const d = this.engine.currentDecision(this.state);
    if (!d) throw new Error(`Fixture: no decision pending (phase ${this.state.phase})`);
    return d;
  }

  /** Submit an action as the owner of the current decision. */
  act(a: Omit<Action, 'side' | 'decisionId'> & Record<string, unknown>): void {
    const d = this.decision;
    const full = { ...a, side: d.owner, decisionId: d.id } as Action;
    const err = this.engine.validate(this.state, full);
    if (err) throw new Error(`Fixture: ${a.type} refused in ${this.state.phase} T${this.state.turn}: ${err}`);
    const t = this.engine.submit(this.state, full);
    this.state = t.state;
    this.actions.push(full);
    this.events.push(...t.events);
  }

  /** Decline or end the current decision. */
  pass(): void {
    this.act(passAction(this.engine, this.state));
  }

  /**
   * Pass every decision of the other side on top of the stack (its interrupts during a move, say), and any window about a
   * "?" (full ASL; its owner's own included: a window a moving "?" stack opens takes the standing order, A12.34, A12.14),
   * and any Sniper target choice (A14.2).
   */
  settle(side: SideId): void {
    for (let guard = 0; guard < 200 && !this.state.result; guard++) {
      const d = this.engine.currentDecision(this.state);
      if (!d || (d.owner === side && d.kind !== 'asl.cz.window' && d.kind !== 'asl.sniperChoice')) return;
      this.pass();
    }
  }

  /** Pass everything until `phase` (of that turn and attacker, when given) has begun. */
  until(phase: string, opts: { turn?: number; attacker?: SideId } = {}): void {
    for (let guard = 0; guard < 2000; guard++) {
      if (this.state.result) throw new Error(`Fixture: the game ended before ${phase}`);
      const s = this.state;
      if (s.phase === phase && (opts.turn === undefined || s.turn === opts.turn) && (opts.attacker === undefined || s.attacker === opts.attacker)) return;
      this.pass();
    }
    throw new Error(`Fixture: never reached ${phase}`);
  }

  /** Pass the Voluntary Break steps (full ASL, ASLRB A10.41) pending now: no unit breaks. */
  passVolBreaks(): void {
    while (!this.state.result && this.engine.currentDecision(this.state)?.kind === 'volBreak') this.pass();
  }

  /** The id of the `n`th (1-based) piece of `def` on `side`, in order of battle order. */
  unit(side: SideId, def: string, n = 1): PieceId {
    const ps = Object.values(this.state.pieces)
      .filter((p) => p.side === side && p.defId === def)
      .sort(byId);
    const p = ps[n - 1];
    if (!p) throw new Error(`Fixture: ${side} has no ${def} #${n}`);
    return p.id;
  }

  /** The id of the `n`th SW of `def` on `side`. */
  sw(side: SideId, def: string, n = 1): PieceId {
    return this.unit(side, def, n);
  }

  /** Answer the fortified-building designation with Locations (B23.911). */
  fortify(locations: string[]): void {
    if (this.decision.kind !== 'fortify') throw new Error(`Fixture: expected the fortify decision, not ${this.decision.kind}`);
    this.act({ type: 'fortify.designate', locations });
  }

  /** Place the fortification counters of the side whose setup decision is pending (ASLRB A12.33, B26–B30; the `fortifications` rule). */
  fortPlace(counters: FortPlacement[]): void {
    if (this.decision.kind !== 'setup') throw new Error(`Fixture: expected a setup decision, not ${this.decision.kind}`);
    this.act({ type: 'fort.place', counters });
  }

  /**
   * Answer `side`'s setup decision: the given units in the given hexes, the rest where the engine's default puts them;
   * `extra` adds to the action (`hidden`: the units set up hidden under a HIP special rule).
   */
  setup(side: SideId, placements: Record<PieceId, HexId>, sw: Record<PieceId, PieceId> = {}, extra: Record<string, unknown> = {}): void {
    const d = this.decision;
    if (d.kind !== 'setup' || d.owner !== side) throw new Error(`Fixture: expected the ${side} setup, not ${d.kind} (${d.owner})`);
    const dflt = this.engine.legalActions(this.state, side).find((a) => a.type === 'setup.place');
    if (!dflt) throw new Error(`Fixture: no default setup for ${side}`);
    const { side: _s, decisionId: _d, ...base } = dflt as Action & { placements: Record<PieceId, HexId>; sw?: Record<PieceId, PieceId> };
    // `noCz: 'all'`: every unit of the setup declines the non-OB "?" (ASLRB A12.12 "may"), for a bed that tests other rules.
    const all = { ...base.placements, ...placements };
    const open = extra['noCz'] === 'all' ? { noCz: Object.keys(all).filter((id) => !this.state.pieces[id]?.defId.startsWith('asl.')).sort() } : {};
    this.act({ ...base, placements: all, sw: { ...(base.sw ?? {}), ...sw }, ...extra, ...open });
    if (!this.holdSnipers) this.placeSnipers();
  }

  /**
   * Full ASL: once the last setup is done, each side's Sniper counter goes in the first hex its placement allows (ASLRB
   * A14.2, DEFENDER first), as the engine's default placement puts units, so a fixture starts from the first RPh. Set
   * `holdSnipers` to stop at the placement decisions instead.
   */
  holdSnipers = false;
  placeSnipers(): void {
    for (let guard = 0; guard < 4 && !this.state.result; guard++) {
      const d = this.engine.currentDecision(this.state);
      if (d?.kind !== SNIPER_PLACE_DECISION) return;
      const hex = sniperPlacement(this.engine.env(this.state), d.owner).hexes[0];
      if (!hex) throw new Error(`Fixture: no hex for the ${d.owner} Sniper counter`);
      this.act({ type: 'sniper.place', hex });
    }
  }

  /** Move `units` as one stack through `path` (adjacent hexes), the other side declining all fire, then end the move. */
  move(units: PieceId[], path: HexId[]): void {
    const side = this.state.pieces[units[0]!]!.side;
    this.act({ type: 'move.start', units });
    this.settle(side);
    for (const to of path) {
      this.act({ type: 'move.step', to });
      this.settle(side);
    }
    if (this.engine.legalActions(this.state, side).some((a) => a.type === 'move.end')) this.act({ type: 'move.end' });
    this.settle(side);
  }

  /** Advance `units` into `to` in the APh. */
  advance(units: PieceId[], to: HexId): void {
    this.act({ type: 'advance', units, to });
  }
}

/**
 * Test bed (T1) setups. Russians: the 9-1 with the MMG and HMG squads in the K4-K5 stone building, the
 * 4-5-8s and the LMG in the village, the 7-0 and a Conscript squad on the hill. Germans: in the woods east
 * of hexrow S, the 9-2 with the assault engineers (FT, DC) opposite the P2-P3 stone building.
 */
function testbedSetup(f: FixtureBuilder, fortified: string[]) {
  testbedSetupWith(f, fortified, {});
}

/**
 * The test bed setup with some Russian units elsewhere: `moved` maps "def" or "def#n" to a Location; `hidden` names
 * the defs set up hidden under the HIP special rule.
 */
function testbedSetupWith(
  f: FixtureBuilder,
  fortified: string[],
  moved: Record<string, string>,
  hidden: string[] = [],
  germans: Record<string, string> = {},
  /** The German setup's SW holders (SW piece → holder) and further fields of its setup action (`dm`: weapons set up dismantled). */
  geOpts: { sw?: (f: FixtureBuilder) => Record<PieceId, PieceId>; extra?: (f: FixtureBuilder) => Record<string, unknown> } = {},
  /** Russian units ("def#n") that decline the non-OB "?" (ASLRB A12.12), so the position is the one this fixture is about. */
  ruOpen: string[] = [],
) {
  const ru = (def: string, n = 1) => f.unit('ru', def, n);
  const at = (def: string, n: number, hex: string) => moved[`${def}#${n}`] ?? (n === 1 ? moved[def] : undefined) ?? hex;
  const ge = (def: string, n = 1) => f.unit('ge', def, n);
  const gat = (def: string, n: number, hex: string) => germans[`${def}#${n}`] ?? (n === 1 ? germans[def] : undefined) ?? hex;
  // Germans the test bed does not place (a variant's additions) go where `germans` names them ("def#n").
  const base = new Set(['ge.L92#1', 'ge.838#1', 'ge.548#1', 'ge.467#1', 'ge.467#2', 'ge.467#3', 'ge.L80#1', 'ge.447#1', 'ge.447#2']);
  const extra = Object.fromEntries(Object.entries(germans).filter(([k]) => k.includes('#') && !base.has(k)).map(([k, hex]) => [ge(k.split('#')[0]!, Number(k.split('#')[1])), hex]));
  f.fortify(fortified);
  f.setup('ru', {
    [ru('ru.L91')]: at('ru.L91', 1, 'uK4'),
    [ru('ru.458', 1)]: at('ru.458', 1, 'uK4'),
    [ru('ru.447', 1)]: at('ru.447', 1, 'uK5'),
    [ru('ru.458', 2)]: at('ru.458', 2, 'uI4'),
    [ru('ru.447', 2)]: at('ru.447', 2, 'uM5'),
    [ru('ru.447', 3)]: at('ru.447', 3, 'uN7'),
    [ru('ru.527')]: at('ru.527', 1, 'uP3'),
    [ru('ru.426', 1)]: at('ru.426', 1, 'uP5'),
    [ru('ru.L70')]: at('ru.L70', 1, 'uH5'),
    [ru('ru.426', 2)]: at('ru.426', 2, 'uH5'),
  }, {}, { ...(hidden.length ? { hidden: hidden.map((d) => ru(d)) } : {}), ...(ruOpen.length ? { noCz: ruOpen.map((k) => ru(k.split('#')[0]!, Number(k.split('#')[1] ?? 1))) } : {}) });
  f.setup('ge', {
    [ge('ge.L92')]: gat('ge.L92', 1, 'uT3'),
    [ge('ge.838')]: gat('ge.838', 1, 'uT3'),
    [ge('ge.548')]: gat('ge.548', 1, 'uT3'),
    [ge('ge.467', 1)]: gat('ge.467', 1, 'uU4'),
    [ge('ge.467', 2)]: gat('ge.467', 2, 'uT4'),
    [ge('ge.467', 3)]: gat('ge.467', 3, 'uS5'),
    [ge('ge.L80')]: gat('ge.L80', 1, 'uS5'),
    [ge('ge.447', 1)]: gat('ge.447', 1, 'uS5'),
    [ge('ge.447', 2)]: gat('ge.447', 2, 'uV4'),
    ...extra,
  }, geOpts.sw?.(f) ?? {}, geOpts.extra?.(f) ?? {});
}

/**
 * The movement test bed (T7) setup: the test bed's, with Russian (`ru`) and German (`ge`) units moved ("def" or "def#n"
 * to a hex) and `hidden` Russian defs set up under the HIP rule.
 */
function movementSetup(f: FixtureBuilder, ru: Record<string, string> = {}, ge: Record<string, string> = {}, hidden: string[] = []) {
  testbedSetupWith(f, TESTBED_FORTIFIED, ru, hidden, ge);
}

/**
 * The stacking test bed (T8) setup: the test bed's, with Russian (`ru`) and German (`ge`) units moved ("def" or "def#n" to
 * a hex; the T8 additions by "def#n") and `hidden` Russian defs set up under the HIP rule. Russians set up in O6 or N10
 * begin broken (T8).
 */
function stackingSetup(f: FixtureBuilder, ru: Record<string, string> = {}, ge: Record<string, string> = {}, hidden: string[] = []) {
  testbedSetupWith(f, TESTBED_FORTIFIED, ru, hidden, ge);
}

/** German Turn 1 of the movement test bed: the stack in S8 goes up the road to `to` (R7, Q8, P8, then O8 or O9-O10). */
function roadApproach(f: FixtureBuilder, units: PieceId[], to: 'uO8' | 'uO10') {
  f.until('MPh', { turn: 1, attacker: 'ge' });
  f.move(units, to === 'uO8' ? ['uR7', 'uQ8', 'uP8', 'uO8'] : ['uR7', 'uQ8', 'uP8', 'uO9', 'uO10']);
}

/**
 * The test bed's fortification counters (SSR 3), one of every kind, open and hidden, on the village's eastern edge:
 * a hidden 2S foxhole in O6 and an open 1S one in O10, the two trenches in O7 and P6 (connecting, ASLRB B27.54), Wire
 * hidden in O4 and open in P9, 8 A-P factors with one A-T factor recorded in P10, a Known 6 in N9 and the Dummy in N10,
 * the roadblock on the O9–P8 road hexside (hidden) and the 1+3+5 pillbox in O3 facing east (hidden).
 */
export function testbedForts(f: FixtureBuilder): FortPlacement[] {
  const map = statics(f.engine.env(f.state)).map;
  return [
    { kind: 'foxhole', hex: 'uO6', hidden: true, capacity: 2 },
    { kind: 'trench', hex: 'uO7', hidden: false },
    { kind: 'trench', hex: 'uP6', hidden: false },
    { kind: 'wire', hex: 'uO4', hidden: true },
    { kind: 'wire', hex: 'uP9', hidden: false },
    { kind: 'mines', hex: 'uP10', hidden: true, mines: { ap: 8, at: 1 } },
    { kind: 'mines', hex: 'uN9', hidden: false, mines: { ap: 6, known: true } },
    { kind: 'mines', hex: 'uN10', hidden: false, mines: { known: true, dummy: true } },
    { kind: 'roadblock', hex: 'uO9', hidden: true, hexside: sideToward(map, 'uO9', 'uP8')! },
    { kind: 'pillbox', hex: 'uO3', hidden: true, ca: 0, pillbox: { capacity: 1, ca: 3, nca: 5 } },
    { kind: 'foxhole', hex: 'uO10', hidden: false, capacity: 1 },
  ];
}

/**
 * The test bed setup with the counters of `testbedForts` down and the Russians in them: a 4-5-8 inside the pillbox,
 * a 4-4-7 beneath the O6 foxhole, the Conscripts beneath the O7 trench, the other 4-5-8 beneath the P6 trench, the
 * 5-2-7 on top of the Wire in P9; the Germans as usual, or (`germans`) where given.
 */
function fortsSetup(f: FixtureBuilder, opts: { germans?: boolean | Record<string, string> } = {}) {
  const ru = (def: string, n = 1) => f.unit('ru', def, n);
  f.fortify(TESTBED_FORTIFIED);
  f.fortPlace(testbedForts(f));
  f.setup('ru', {
    [ru('ru.L91')]: 'uK4',
    [ru('ru.458', 1)]: 'uO3:pb',
    [ru('ru.447', 1)]: 'uO6',
    [ru('ru.458', 2)]: 'uP6',
    [ru('ru.447', 2)]: 'uM5',
    [ru('ru.447', 3)]: 'uN7',
    [ru('ru.527')]: 'uP9',
    [ru('ru.426', 1)]: 'uO7',
    [ru('ru.L70')]: 'uH5',
    [ru('ru.426', 2)]: 'uH5',
  }, {}, { beneath: [ru('ru.447', 1), ru('ru.458', 2), ru('ru.426', 1)] });
  if (opts.germans === false) return;
  const ge = (def: string, n = 1) => f.unit('ge', def, n);
  if (typeof opts.germans === 'object') {
    f.setup('ge', Object.fromEntries(Object.entries(opts.germans).map(([k, hex]) => [f.unit('ge', k.split('#')[0]!, Number(k.split('#')[1] ?? 1)), hex])));
    return;
  }
  f.setup('ge', {
    [ge('ge.L92')]: 'uT3',
    [ge('ge.838')]: 'uT3',
    [ge('ge.548')]: 'uT3',
    [ge('ge.467', 1)]: 'uU4',
    [ge('ge.467', 2)]: 'uT4',
    [ge('ge.467', 3)]: 'uS5',
    [ge('ge.L80')]: 'uS5',
    [ge('ge.447', 1)]: 'uS5',
    [ge('ge.447', 2)]: 'uV4',
  });
}

/**
 * Full ASL levels: the test bed setup with the Russians in the P2-P3 stone house on both levels of P3 (a Two
 * Story House, ASLRB B23.22): the 9-1 and a 4-5-8 with the MMG upstairs, the 5-2-7 on the ground below.
 */
function levelsSetup(f: FixtureBuilder) {
  testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.L91': 'uP3:1', 'ru.458#1': 'uP3:1' }, [], {}, {}, ['ru.L91', 'ru.458#1']);
}

/**
 * Full ASL LOS with heights: the Russians upstairs in two Two Story Houses (the 9-1 with a 4-5-8 and the MMG on
 * level 1 of K5, a 4-4-7 on level 1 of M5) and the P2-P3 house left empty for the Germans to take; the 5-2-7 goes to
 * the ground of K4. K4-K5 is the fortified building here, so P2-P3 can be entered freely.
 */
function losHeightsSetup(f: FixtureBuilder) {
  testbedSetupWith(f, ['uK4', 'uK4:1', 'uK5', 'uK5:1'], { 'ru.L91': 'uK5:1', 'ru.458#1': 'uK5:1', 'ru.447#2': 'uM5:1', 'ru.527': 'uK4' });
}

/**
 * Board-u terrain: a Russian 4-4-7 on the paved road at L6 looking up the tree-lined road M6-N5-O5-P4, and
 * another on level 1 of M7 looking west down the K8-J8 Orchard-Road (ASLRB B14.6: in season, the road is open to it).
 */
function orchardRoadSetup(f: FixtureBuilder) {
  testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#3': 'uL6', 'ru.447#2': 'uM7:1' });
}

/** The Locations the test bed fixtures fortify: both levels of P2 and P3, the stone house nearest the German setup area. */
export const TESTBED_FORTIFIED = ['uP2', 'uP2:1', 'uP3', 'uP3:1'];

/**
 * A German Turn 1 that reveals the fortified P3: the 9-2's stack walks T3-S3-R3-Q3 in the MPh and the 5-4-8 tries to
 * advance into P3 (held by the Good Order 5-2-7) in the APh, which is refused (ASLRB B23.922) and shows P3 fortified.
 */
/**
 * The test bed with `fortified` designated and the 9-2, the assault engineers (FT, DC) and the 5-4-8 moved up to Q3 beside
 * P3 in German Turn 1 without trying to enter it: German Turn 2 MPh, nothing of P3 shown. A Breach attempt there is made
 * without knowing whether P3 is fortified (B23.9221).
 */
export function testbedBreachApproach(f: FixtureBuilder, fortified: string[]) {
  testbedSetup(f, fortified);
  f.until('MPh', { turn: 1, attacker: 'ge' });
  f.move([f.unit('ge', 'ge.L92'), f.unit('ge', 'ge.838'), f.unit('ge', 'ge.548')], ['uS3', 'uR3', 'uQ3']);
  f.until('MPh', { turn: 2, attacker: 'ge' });
}

function revealP3(f: FixtureBuilder) {
  f.until('MPh', { turn: 1, attacker: 'ge' });
  f.move([f.unit('ge', 'ge.L92'), f.unit('ge', 'ge.838'), f.unit('ge', 'ge.548')], ['uS3', 'uR3', 'uQ3']);
  f.until('APh', { turn: 1, attacker: 'ge' });
  f.advance([f.unit('ge', 'ge.548')], 'uP3');
}

/**
 * The fire test bed (T2): the test bed setup with the Russian 9-1 and a 4-5-8 (MMG) in L3, the Flame's house, and the 5-2-7
 * in N3 beside the M3 Blaze; K4 is rubble, so the 4-4-7 that would stand there goes to K5.
 */
function fireSetup(f: FixtureBuilder) {
  testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.L91': 'uL3', 'ru.458#1': 'uL3', 'ru.447#1': 'uK5', 'ru.527': 'uN3' });
}

/** The fire test bed setup after the designation (and any fortification counters) is made, with `moved` units elsewhere. */
function fireSetupNoFortify(f: FixtureBuilder, moved: Record<string, string>) {
  const ru = (key: string) => f.unit('ru', key.split('#')[0]!, Number(key.split('#')[1] ?? 1));
  const at: Record<string, string> = { 'ru.L91': 'uL3', 'ru.458#1': 'uL3', 'ru.447#1': 'uK5', 'ru.458#2': 'uI4', 'ru.447#2': 'uM5', 'ru.447#3': 'uN7', 'ru.527': 'uN3', 'ru.426#1': 'uP5', 'ru.L70': 'uH5', 'ru.426#2': 'uH5', ...moved };
  f.setup('ru', Object.fromEntries(Object.entries(at).map(([k, hex]) => [ru(k), hex])));
  const ge = (def: string, n = 1) => f.unit('ge', def, n);
  f.setup('ge', { [ge('ge.L92')]: 'uT3', [ge('ge.838')]: 'uT3', [ge('ge.548')]: 'uT3', [ge('ge.467', 1)]: 'uU4', [ge('ge.467', 2)]: 'uT4', [ge('ge.467', 3)]: 'uS5', [ge('ge.L80')]: 'uS5', [ge('ge.447', 1)]: 'uS5', [ge('ge.447', 2)]: 'uV4' });
}


/**
 * The minefield test beds (T1, T3): the counters of `testbedForts` (and `extra`) down, the Russians away from the eastern
 * minefields (the 4-4-7 #3 where `ru447` says), and the Germans where `germans` says ("def#n": hex), the rest as usual.
 */
function minesSetup(f: FixtureBuilder, germans: Record<string, string>, opts: { ru447?: string; ru447b?: string; ru527?: string; hidden?: string[]; extra?: FortPlacement[]; forts?: (base: FortPlacement[]) => FortPlacement[] } = {}) {
  const ru = (def: string, n = 1) => f.unit('ru', def, n);
  f.fortify(TESTBED_FORTIFIED);
  const base = [...testbedForts(f), ...(opts.extra ?? [])];
  f.fortPlace(opts.forts ? opts.forts(base) : base);
  f.setup('ru', {
    [ru('ru.L91')]: 'uK4',
    [ru('ru.458', 1)]: 'uK4',
    [ru('ru.447', 1)]: 'uK5',
    [ru('ru.458', 2)]: 'uI4',
    [ru('ru.447', 2)]: opts.ru447b ?? 'uM5',
    [ru('ru.447', 3)]: opts.ru447 ?? 'uL7',
    [ru('ru.527')]: opts.ru527 ?? 'uP3',
    [ru('ru.426', 1)]: 'uH5',
    [ru('ru.L70')]: 'uH5',
    [ru('ru.426', 2)]: 'uH6',
  }, {}, { ...(opts.hidden?.length ? { hidden: opts.hidden.map((d) => ru(d)) } : {}), noCz: 'all' });
  // The minefield bed tests B28: its units decline the non-OB "?" (A12.12 "may"), so the positions are those it was made on.
  f.setup('ge', Object.fromEntries(Object.entries(germans).map(([k, hex]) => [f.unit('ge', k.split('#')[0]!, Number(k.split('#')[1] ?? 1)), hex])), {}, { noCz: 'all' });
}
const NINE_TWO = ['ge.L92', 'ge.838', 'ge.548'];

/**
 * The pillbox test bed (T4) counters: the 1+3+5 pillbox in P6 facing east (its Covered Arc through Q6 and Q7 toward the
 * German side), open unless `hidden`, with the trench in O7; `bunker` puts the second trench in P6 itself (a bunker,
 * ASLRB B30.8), else it goes to L4, away from it; `at` moves the pillbox.
 */
function pillboxForts(opts: { hidden?: boolean; bunker?: boolean; at?: string } = {}): FortPlacement[] {
  return [
    { kind: 'pillbox', hex: opts.at ?? 'uP6', hidden: !!opts.hidden, ca: 0, pillbox: { capacity: 1, ca: 3, nca: 5 } },
    { kind: 'trench', hex: 'uO7', hidden: false },
    { kind: 'trench', hex: opts.bunker ? 'uP6' : 'uL4', hidden: false },
  ];
}

/**
 * The pillbox test bed (T4) setup: the counters of `pillboxForts`, the Russians as in the test bed (the 45L AT Gun's crew in
 * L7) with `ru` moving some ("def#n": Location) and `beneath` naming the ones set up beneath their hex's trench; the Germans
 * as in the test bed (the PzKpfw IVF2 in T6, the PSW 234/1 in U7) with `ge` moving some.
 */
function pillboxSetup(f: FixtureBuilder, forts: FortPlacement[], ru: Record<string, string> = {}, ge: Record<string, string> = {}, opts: { beneath?: string[]; guns?: Record<string, number> } = {}) {
  const id = (side: SideId, key: string) => f.unit(side, key.split('#')[0]!, Number(key.split('#')[1] ?? 1));
  f.fortify(TESTBED_FORTIFIED);
  f.fortPlace(forts);
  const ruAt: Record<string, string> = { 'ru.L91': 'uK4', 'ru.458#1': 'uK4', 'ru.447#1': 'uK5', 'ru.458#2': 'uI4', 'ru.447#2': 'uM5', 'ru.447#3': 'uN7', 'ru.527': 'uP3', 'ru.426#1': 'uP5', 'ru.L70': 'uH5', 'ru.426#2': 'uH5', 'ru.228c': 'uL7', ...ru };
  const guns = { 'ru.AT45L': 0, ...(opts.guns ?? {}) };
  f.setup('ru', Object.fromEntries(Object.entries(ruAt).map(([k, hex]) => [id('ru', k), hex])), {}, { ...(opts.beneath?.length ? { beneath: opts.beneath.map((k) => id('ru', k)) } : {}), guns: Object.fromEntries(Object.entries(guns).map(([g, ca]) => [f.sw('ru', g), { ca }])) });
  const geAt: Record<string, string> = { 'ge.L92': 'uT3', 'ge.838': 'uT3', 'ge.548': 'uT3', 'ge.467#1': 'uU4', 'ge.467#2': 'uT4', 'ge.467#3': 'uS5', 'ge.L80': 'uS5', 'ge.447#1': 'uS5', 'ge.447#2': 'uV4', 'ge.pzivf2': 'uT6', 'ge.psw2341': 'uU7', ...ge };
  f.setup('ge', Object.fromEntries(Object.entries(geAt).map(([k, hex]) => [id('ge', k), hex])));
}

/**
 * Drive `vehicle` (of the side moving) along `path` (adjacent hexes) and stop there, the other side declining all fire;
 * the hull turns first, to the first hexspine that lets the next step be taken, wherever a step needs it.
 */
export function drive(f: FixtureBuilder, vehicle: PieceId, path: HexId[], end = true): void {
  const side = f.state.pieces[vehicle]!.side;
  f.act({ type: 'vmove.start', vehicle });
  f.settle(side);
  const ok = (state: GameState, a: Record<string, unknown>) => {
    const d = f.engine.currentDecision(state)!;
    return !f.engine.validate(state, { ...a, side: d.owner, decisionId: d.id } as Action);
  };
  for (const to of path) {
    if (!ok(f.state, { type: 'move.step', to })) {
      const vca = [0, 1, 2, 3, 4, 5].find((v) => {
        if (!ok(f.state, { type: 'vmove.turn', vca: v })) return false;
        const d = f.decision;
        let turned = f.engine.submit(f.state, { type: 'vmove.turn', vca: v, side: d.owner, decisionId: d.id } as Action).state;
        // The other side passes its First Fire chance at the turn, as `settle` will.
        for (let guard = 0; guard < 20 && f.engine.currentDecision(turned) && (f.engine.currentDecision(turned)!.owner !== side || f.engine.currentDecision(turned)!.kind === 'asl.cz.window'); guard++) {
          const od = f.engine.currentDecision(turned)!;
          const pass = od.kind === 'asl.cz.window' ? { type: 'cz.window', choice: (od.data as { fallback: unknown }).fallback } : f.engine.legalActions(turned, od.owner).find((a) => PASSES.includes(a.type));
          if (!pass) break;
          turned = f.engine.submit(turned, { ...pass, side: od.owner, decisionId: od.id } as Action).state;
        }
        return ok(turned, { type: 'move.step', to });
      });
      if (vca === undefined) throw new Error(`Fixture: ${vehicle} cannot turn to enter ${to}`);
      f.act({ type: 'vmove.turn', vca });
      f.settle(side);
    }
    f.act({ type: 'move.step', to });
    f.settle(side);
  }
  // Still moving: the fixture leaves the next step to the player.
  if (!end) return;
  if (f.engine.legalActions(f.state, side).some((a) => a.type === 'vmove.stop')) f.act({ type: 'vmove.stop' });
  f.settle(side);
  if (f.engine.legalActions(f.state, side).some((a) => a.type === 'vmove.end')) f.act({ type: 'vmove.end' });
  f.settle(side);
}

/**
 * The vehicle test bed (T5) counters: an open 1S foxhole in O10, open trenches in P6 and N10 (woods), a second trench
 * hidden instead in L10 (woods) when `hiddenTrench`, Wire in P9 (open), and the roadblock on the O9–P8 hexside (open).
 */
function vehicleForts(f: FixtureBuilder, opts: { hiddenTrench?: boolean; wire?: boolean } = {}): FortPlacement[] {
  const map = statics(f.engine.env(f.state)).map;
  return [
    { kind: 'foxhole', hex: 'uO10', hidden: false, capacity: 1 },
    { kind: 'trench', hex: opts.hiddenTrench ? 'uL10' : 'uP6', hidden: !!opts.hiddenTrench },
    { kind: 'trench', hex: 'uN10', hidden: false },
    ...(opts.wire === false ? [] : [{ kind: 'wire' as const, hex: 'uP9', hidden: false }]),
    { kind: 'roadblock', hex: 'uO9', hidden: false, hexside: sideToward(map, 'uO9', 'uP8')! },
  ];
}

/**
 * The vehicle test bed (T5) setup: the counters of `vehicleForts`, the Russians as in the test bed (the T-34 M41 in M10, the
 * 45L AT Gun's crew in L7) with `ru` moving some ("def#n": Location) and `beneath` naming the ones set up beneath their hex's
 * trench or foxhole; the Germans as in the test bed (the PzKpfw IVF2 in T6, the PSW 234/1 in U7, the 4-6-8 with the
 * Mortar in T4) with `ge` moving some.
 */
function vehicleSetup(f: FixtureBuilder, forts: FortPlacement[], ru: Record<string, string> = {}, ge: Record<string, string> = {}, opts: { beneath?: string[]; gunCa?: number; noCz?: string[] } = {}) {
  const id = (side: SideId, key: string) => f.unit(side, key.split('#')[0]!, Number(key.split('#')[1] ?? 1));
  f.fortify(TESTBED_FORTIFIED);
  f.fortPlace(forts);
  const ruAt: Record<string, string> = { 'ru.L91': 'uK4', 'ru.458#1': 'uK4', 'ru.447#1': 'uK5', 'ru.458#2': 'uI4', 'ru.447#2': 'uM5', 'ru.447#3': 'uN7', 'ru.527': 'uP3', 'ru.426#1': 'uM8', 'ru.L70': 'uH5', 'ru.426#2': 'uH5', 'ru.T34M41': 'uM10', 'ru.228c': 'uL7', ...ru };
  f.setup('ru', Object.fromEntries(Object.entries(ruAt).map(([k, hex]) => [id('ru', k), hex])), {}, { ...(opts.beneath?.length ? { beneath: opts.beneath.map((k) => id('ru', k)) } : {}), ...(opts.noCz?.length ? { noCz: opts.noCz.map((k) => id('ru', k)) } : {}), guns: { [f.sw('ru', 'ru.AT45L')]: { ca: opts.gunCa ?? 0 } } });
  const geAt: Record<string, string> = { 'ge.L92': 'uT3', 'ge.838': 'uT3', 'ge.548': 'uT3', 'ge.467#1': 'uU4', 'ge.467#2': 'uT4', 'ge.467#3': 'uS5', 'ge.L80': 'uS5', 'ge.447#1': 'uS5', 'ge.447#2': 'uV4', 'ge.pzivf2': 'uT6', 'ge.psw2341': 'uU7', 'ge.468': 'uT4', ...ge };
  f.setup('ge', Object.fromEntries(Object.entries(geAt).map(([k, hex]) => [id('ge', k), hex])));
}

/**
 * The Deploy test bed (T6) setup: the test bed's Russians and Germans as usual, the two Russian 2-2-6 HS where `hs` says
 * (with `beneath` naming the ones set up beneath their hex's entrenchment), the 7-0 where `l70` says, and the counters
 * `forts` down first. The German reinforcement group (the 8-1 and three 4-6-7) waits to enter on Turn 2.
 */
function deploySetup(f: FixtureBuilder, opts: { hs?: [string, string]; l70?: string; forts?: FortPlacement[]; beneath?: number[] } = {}) {
  const ru = (def: string, n = 1) => f.unit('ru', def, n);
  f.fortify(TESTBED_FORTIFIED);
  if (opts.forts) f.fortPlace(opts.forts);
  const [h1, h2] = opts.hs ?? ['uH5', 'uH5'];
  f.setup('ru', {
    [ru('ru.L91')]: 'uK4',
    [ru('ru.458', 1)]: 'uK4',
    [ru('ru.447', 1)]: 'uK5',
    [ru('ru.458', 2)]: 'uI4',
    [ru('ru.447', 2)]: 'uM5',
    [ru('ru.447', 3)]: 'uN7',
    [ru('ru.527')]: 'uP3',
    [ru('ru.426', 1)]: 'uP5',
    [ru('ru.L70')]: opts.l70 ?? 'uH5',
    [ru('ru.426', 2)]: 'uH5',
    [ru('ru.226h', 1)]: h1,
    [ru('ru.226h', 2)]: h2,
  }, {}, opts.beneath?.length ? { beneath: opts.beneath.map((n) => ru('ru.226h', n)) } : {});
  const ge = (def: string, n = 1) => f.unit('ge', def, n);
  f.setup('ge', {
    [ge('ge.L92')]: 'uT3',
    [ge('ge.838')]: 'uT3',
    [ge('ge.548')]: 'uT3',
    [ge('ge.467', 1)]: 'uU4',
    [ge('ge.467', 2)]: 'uT4',
    [ge('ge.467', 3)]: 'uS5',
    [ge('ge.L80')]: 'uS5',
    [ge('ge.447', 1)]: 'uS5',
    [ge('ge.447', 2)]: 'uV4',
  });
}

export const DEV_FIXTURES: DevFixture[] = [
  {
    id: 'sniper-place',
    scenarioId: 'asl-testbed',
    title: 'Snipers: placing the counters before play (A14.2)',
    description:
      'Both sides have set up on the test bed (SAN 7 each). The Russian, the DEFENDER, places his Sniper counter first: the green hexes are the unoccupied ones within six hexes of six enemy-occupied hexes (enemy "?" count; a hidden unit does not). Point at one to see its six-hex reach, click it, then press PLACE SNIPER. The German places his next, and the first Rally Phase begins.',
    build(f) {
      f.holdSnipers = true;
      testbedSetup(f, TESTBED_FORTIFIED);
    },
  },
  {
    id: 'kindling',
    scenarioId: 'asl-testbed',
    title: 'Fire: Kindling',
    description:
      'German Turn 1 Prep Fire Phase. The 9-2 with the assault engineers (FT, DC) and the 5-4-8 stand in the T3 woods (Kindle # 9): right-click T3 and choose Kindle… to predesignate the squads\' attempts, the 9-2 directing (his modifier reversed), after his NTC (ASLRB B25.11). Every unit that takes part is marked Prep Fire.',
    build(f) {
      testbedSetup(f, TESTBED_FORTIFIED);
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'blaze-spread',
    scenarioId: 'asl-testbed-fire',
    title: 'Fire: a Blaze spreads',
    description:
      'German Turn 1 Prep Fire Phase on the fire test bed: M3 and the T2 woods are ablaze, L3 holds a Flame (the 9-1 and a 4-5-8 are in it), K4 is rubble; the EC are Very Dry and a Mild Breeze blows north-east. At the end of this AFPh the Blazes roll to spread (B25.6) and the Flame to become a Blaze (B25.151); the 5-2-7 in N3 stands downwind of M3.',
    build(f) {
      fireSetup(f);
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'flame-clearance',
    scenarioId: 'asl-testbed-fire',
    title: 'Fire: fighting a Flame',
    description:
      'Russian Turn 1 Movement Phase on the fire test bed: the 9-1 and the 4-5-8 (MMG) stand in L3 with a Flame. Right-click L3 and choose Fight the fire… before any stack moves: one Clearance DR for the units joining, ≤ 2 puts it out, 3–6 Hampers it; they are TI for the Player Turn (ASLRB B24.72).',
    build(f) {
      fireSetup(f);
      f.until('MPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'start',
    scenarioId: 'asl-testbed',
    title: 'Start',
    description: 'Both sides set up (P2-P3 fortified); German Turn 1 Rally Phase.',
    build(f) {
      testbedSetup(f, TESTBED_FORTIFIED);
      f.until('RPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'melee',
    scenarioId: 'asl-testbed',
    title: 'Close Combat',
    description: 'German Turn 1: the 8-0 and two squads moved to Q5 and advanced into the Russian 4-2-6 in P5; the CCPh is about to be declared.',
    build(f) {
      testbedSetup(f, TESTBED_FORTIFIED);
      f.until('MPh', { turn: 1, attacker: 'ge' });
      const stack = [f.unit('ge', 'ge.L80'), f.unit('ge', 'ge.467', 3), f.unit('ge', 'ge.447', 1)];
      f.move(stack, ['uR5', 'uQ5']);
      f.until('APh', { turn: 1, attacker: 'ge' });
      f.advance(stack, 'uP5');
      f.until('CCPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'building-assault',
    scenarioId: 'asl-testbed',
    title: 'Building assault',
    description: 'German Turn 2 Movement Phase: the 9-2 with the assault engineers (FT, DC) and the 5-4-8 in Q3, adjacent to the fortified P2-P3 stone building held by a 5-2-7.',
    build(f) {
      testbedSetup(f, TESTBED_FORTIFIED);
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.L92'), f.unit('ge', 'ge.838'), f.unit('ge', 'ge.548')], ['uS3', 'uR3', 'uQ3']);
      f.until('MPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'demo-mortar-moved',
    scenarioId: 'demo-gun-line',
    title: 'Mortar after moving',
    description: 'German Turn 1 Advancing Fire Phase: the 2-4-7 with the 50mm Mortar moved Q5-R5 in the MPh, so the Mortar may not fire now (its Fire entry is greyed with the reason).',
    build(f) {
      for (let i = 0; i < 4 && (f.decision.kind === 'setup' || f.decision.kind === 'offboardSetup'); i++) {
        const dflt = f.engine.legalActions(f.state, f.decision.owner).find((x) => x.type === 'setup.place' || x.type === 'setup.offboard');
        if (!dflt) throw new Error('Fixture: no default setup');
        const { side: _s, decisionId: _d, ...rest } = dflt;
        f.act(rest as Omit<Action, 'side' | 'decisionId'> & Record<string, unknown>);
      }
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.247h')], ['yR5']);
      f.until('AFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 's8-exit-q10',
    scenarioId: 'sk-s8',
    title: 'Exit off Q10',
    description: 'German Turn 1 Movement Phase: the 9-1 with two 4-4-7s on Q10, the exit hex. Move the stack one hex south, off the map, to exit it whole.',
    build(f) {
      f.setup('ge', { [f.unit('ge', 'ge.L91')]: 'yQ10', [f.unit('ge', 'ge.447', 1)]: 'yQ10', [f.unit('ge', 'ge.447', 2)]: 'yQ10' });
      for (let i = 0; i < 4 && (f.decision.kind === 'setup' || f.decision.kind === 'offboardSetup'); i++) {
        const dflt = f.engine.legalActions(f.state, f.decision.owner).find((x) => x.type === 'setup.place' || x.type === 'setup.offboard');
        if (!dflt) throw new Error('Fixture: no default American setup');
        const { side: _s, decisionId: _d, ...rest } = dflt;
        f.act(rest as Omit<Action, 'side' | 'decisionId'> & Record<string, unknown>);
      }
      // One American squad enters (reinforcements that never enter are lost, and a side with none left has lost).
      f.until('MPh', { turn: 1, attacker: 'am' });
      const am = f.unit('am', 'am.747', 1);
      const entry = f.engine.legalActions(f.state, 'am').some((x) => x.type === 'move.start') ? null : 'none';
      if (entry) throw new Error('Fixture: no American move');
      f.act({ type: 'move.start', units: [am] });
      const step = f.engine.legalActions(f.state, 'am').find((x) => x.type === 'move.step');
      if (!step) throw new Error('Fixture: no American entry hex');
      f.act({ type: 'move.step', to: step['to'] as string });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 's8-advance-q10',
    scenarioId: 'sk-s8',
    title: 'Advance off Q10',
    description: 'German Turn 1 Advance Phase: the 9-1 with two 4-4-7s on Q10, the exit hex. Advance the stack off the map (the green hex beyond the edge) to exit it (ASLRB A2.6).',
    build(f) {
      const exit = DEV_FIXTURES.find((x) => x.id === 's8-exit-q10')!;
      exit.build(f);
      f.until('APh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 's19-hs-mg-group',
    scenarioId: 'sk-s19',
    title: 'Half-squads with MGs',
    description: 'American Turn 1 Defensive Fire Phase: two German 2-3-8 half-squads with LMGs in adjacent X6 and X7, the American 7-4-7 and 8-0 in Z7 two hexes away: their LMGs form one Fire Group (SK1 4.0).',
    build(f) {
      const a = f.unit('ge', 'ge.238h', 1);
      const b = f.unit('ge', 'ge.238h', 2);
      f.setup('ge', { [a]: 'yX6', [b]: 'yX7' }, { [f.sw('ge', 'ge.LMG', 1)]: a, [f.sw('ge', 'ge.LMG', 2)]: b });
      // The Americans' setups (the entering forces' offboard setup, then Z7), as the engine places them by default.
      for (let i = 0; i < 4 && (f.decision.kind === 'setup' || f.decision.kind === 'offboardSetup'); i++) {
        const dflt = f.engine.legalActions(f.state, f.decision.owner).find((x) => x.type === 'setup.place' || x.type === 'setup.offboard');
        if (!dflt) throw new Error('Fixture: no default American setup');
        const { side: _s, decisionId: _d, ...rest } = dflt;
        f.act(rest as Omit<Action, 'side' | 'decisionId'> & Record<string, unknown>);
      }
      f.until('DFPh', { turn: 1, attacker: 'am' });
    },
  },
  {
    id: 'pacific-banzai',
    scenarioId: 'demo-pacific',
    title: 'Banzai Charge',
    description: 'Japanese Turn 1 Movement Phase on board o: the 9-1 with two 4-4-7s in the jungle at T10, six hexes along the south edge from two Marine squads in N10, in LOS: a Banzai Charge is on (SK4 8.1.8.6).',
    build(f) {
      f.setup('ja', { [f.unit('ja', 'ja.L91')]: 'oT10', [f.unit('ja', 'ja.447', 1)]: 'oT10', [f.unit('ja', 'ja.447', 4)]: 'oT10' });
      f.setup('am', { [f.unit('am', 'am.768', 4)]: 'oN10', [f.unit('am', 'am.768', 5)]: 'oN10' });
      f.until('MPh', { turn: 1, attacker: 'ja' });
    },
  },
  {
    id: 'pacific-marines',
    scenarioId: 'demo-pacific',
    title: 'Marine Rally Phase',
    description: 'American Turn 1 Rally Phase on board o with both sides in their default setup: the 7-6-8 squads may deploy by NTC and two 3-4-8 half-squads with a leader recombine (SK4 8.4).',
    build(f) {
      f.setup('ja', {});
      f.setup('am', { [f.unit('am', 'am.768', 1)]: 'oL5', [f.unit('am', 'am.768', 2)]: 'oL5', [f.unit('am', 'am.L92')]: 'oL5' });
      f.until('RPh', { turn: 1, attacker: 'am' });
    },
  },
  {
    id: 'lma5-speirs-appears',
    scenarioId: 'lma-5',
    title: 'Lt Speirs appears on the X0-CC3 row',
    description:
      'SSR 4: every phase passed until Lt Dike fails his Rally Phase MC; the next American Rally Phase begins with the American setting up Lt Speirs on a hex of the X0-CC3 row (ASLRB A2.51).',
    build(f) {
      for (let i = 0; i < 4 && f.decision.kind === 'setup'; i++) {
        const dflt = f.engine.legalActions(f.state, f.decision.owner).find((x) => x.type === 'setup.place');
        if (!dflt) throw new Error('Fixture: no default setup');
        const { side: _s, decisionId: _d, ...rest } = dflt;
        f.act(rest as Omit<Action, 'side' | 'decisionId'> & Record<string, unknown>);
      }
      const speirs = f.unit('am', 'am.L102');
      for (let guard = 0; guard < 3000 && !f.state.result; guard++) {
        if (f.decision.kind === 'offboardSetup') {
          // Due (relieved the turn before): his placement is on top of the Rally Phase. Item Company sets up as the default puts it.
          if (f.state.pieces[speirs]!.tags['entryTurn'] === f.state.turn) return;
          const dflt = f.engine.legalActions(f.state, f.decision.owner).find((x) => x.type === 'setup.offboard');
          if (!dflt) throw new Error('Fixture: no default offboard setup');
          const { side: _s, decisionId: _d, ...rest } = dflt;
          f.act(rest as Omit<Action, 'side' | 'decisionId'> & Record<string, unknown>);
          continue;
        }
        f.pass();
      }
      throw new Error('Fixture: Lt Dike never failed his Morale Check');
    },
  },
  {
    id: 'two-story-house',
    scenarioId: 'asl-testbed',
    title: 'Two Story House (levels)',
    description:
      'German Turn 2 Prep Fire Phase. Russians on both levels of P3 in the P2-P3 stone house (a Two Story House): the 9-1 with a 4-5-8 and its MMG upstairs, the 5-2-7 on the ground. The 9-2, the assault engineers and the 5-4-8 are in Q3 beside it. Fire at P3 to pick a level; in the MPh enter P2 and take the stairs from the wheel.',
    build(f) {
      levelsSetup(f);
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.L92'), f.unit('ge', 'ge.838'), f.unit('ge', 'ge.548')], ['uS3', 'uR3', 'uQ3']);
      f.until('PFPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'los-heights',
    scenarioId: 'asl-testbed',
    title: 'LOS with heights',
    description:
      'Russian Turn 2 Prep Fire Phase. The Germans hold level 1 of P2 (the 9-2, the assault engineers and the 5-4-8). Russians upstairs: the 9-1, a 4-5-8 and the MMG on level 1 of K5, a 4-4-7 on level 1 of M5; level 1 sees over the Single Story Houses N3 and N4 to level 1 of P2, the ground floors below do not. The 4-5-8 in I4 is behind the L3-M3 Two Story House (1½ levels), the 7-0 and the 4-2-6 on the hill in H5 behind I3-I5. Fire, then click the shot in the log to see its LOS.',
    build(f) {
      losHeightsSetup(f);
      f.until('MPh', { turn: 1, attacker: 'ge' });
      const stack = [f.unit('ge', 'ge.L92'), f.unit('ge', 'ge.838'), f.unit('ge', 'ge.548')];
      f.move(stack, ['uS3', 'uR3', 'uQ3']);
      f.until('MPh', { turn: 2, attacker: 'ge' });
      f.move(stack, ['uP2', 'uP2:1']);
      f.until('PFPh', { turn: 2, attacker: 'ru' });
    },
  },
  {
    id: 'orchard-road',
    scenarioId: 'asl-testbed',
    title: 'Orchard-Road',
    description:
      'German Turn 2 Movement Phase. The 8-0 with a 4-6-7 and a 4-4-7 stand in the Q4 orchard, at the corner of the tree-lined road Q4-P4-O5-N5-M6; a Russian 4-4-7 watches the road from L6, another the K8-J8 road from level 1 of M7. Move the stack into P4 along the road: the wheel asks road (FFMO from L6, whose LOS runs down the road with no orchard Hindrance) or orchard (no FFMO, no road bonus).',
    build(f) {
      orchardRoadSetup(f);
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.L80'), f.unit('ge', 'ge.467', 3), f.unit('ge', 'ge.447', 1)], ['uR4', 'uQ4']);
      f.until('MPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'bypass',
    scenarioId: 'asl-testbed',
    title: 'Bypass',
    description:
      'German Turn 2 Movement Phase. The 8-0 with a 4-6-7 and a 4-4-7 stand in Q4, next to the wooden single-hex building R3; the Russian 4-2-6 in P5 and 5-2-7 in P3 watch. Start the stack moving: the corners of R3 show as targets beside the green hexes. Bypass round R3 (one MF for one or two hexsides, two from the third), then leave at the corner or enter the building. As the Russian, fire at the stack in Bypass and pick the point your LOS is traced to.',
    build(f) {
      orchardRoadSetup(f);
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.L80'), f.unit('ge', 'ge.467', 3), f.unit('ge', 'ge.447', 1)], ['uR4', 'uQ4']);
      f.until('MPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'demo-armor-infantry-with-afv',
    scenarioId: 'demo-armor',
    title: 'Infantry stacked with a tank',
    description:
      'American Turn 2 Prep Fire Phase. The 6-6-7 and the 8-1 stand in L6 with the M4A2(L). Right-click L6: Fire (the stack) is the Infantry, the tank fires from its own entries (MA, MGs, IFE + MGs); tick units in the stack card to put a Fire Group together across them.',
    build(f) {
      f.until('MPh', { turn: 1, attacker: 'am' });
      f.move([f.unit('am', 'am.667'), f.unit('am', 'am.L81')], ['yL6']);
      f.until('PFPh', { turn: 2, attacker: 'am' });
    },
  },
  {
    id: 's35-dc-dug-in',
    scenarioId: 'sk-s35',
    title: 'DC on the dug-in T-34',
    description:
      'German Turn 3 Movement Phase. The 8-3-8 with the DC and the 8-0 stand in the J3 stone building; the dug-in T-34 M41 is in J4 next door. Start the stack moving, pick Place DC… on the wheel and click J4: the DC is predesignated against the T-34 (a PAATC first, SK4 4.3).',
    build(f) {
      f.setup('ru', { [f.unit('ru', 'ru.T34M41')]: 'zJ4' });
      const sq = f.unit('ge', 'ge.838', 2);
      const ld = f.unit('ge', 'ge.L80');
      const dflt = f.engine.legalActions(f.state, 'ge').find((x) => x.type === 'setup.offboard');
      if (!dflt) throw new Error('Fixture: no default German offboard setup');
      const { side: _s, decisionId: _d, ...rest } = dflt as Action & { placements: Record<PieceId, HexId> };
      f.act({ ...rest, placements: { ...rest.placements, [sq]: 'zK0', [ld]: 'zK0' } });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([sq, ld], ['zK1', 'zK2', 'zJ2']);
      f.until('MPh', { turn: 2, attacker: 'ge' });
      f.move([sq, ld], ['zJ3']);
      // The Turn 3 German reinforcements are set up offboard where the engine's default puts them.
      for (let guard = 0; guard < 2000 && !(f.state.phase === 'MPh' && f.state.turn === 3 && f.state.attacker === 'ge'); guard++) {
        const entry = f.decision.kind === 'offboardSetup' ? f.engine.legalActions(f.state, f.decision.owner).find((x) => x.type === 'setup.offboard') : undefined;
        if (!entry) {
          f.pass();
          continue;
        }
        const { side: _s2, decisionId: _d2, ...placed } = entry;
        f.act(placed as Omit<Action, 'side' | 'decisionId'>);
      }
    },
  },
  {
    id: 'fortified-breach',
    scenarioId: 'asl-testbed',
    title: 'Fortified building: Breach',
    description:
      'German Turn 2 Movement Phase. The 9-2 with the assault engineers (FT, DC) and the 5-4-8 stand in Q3 beside P3, a Fortified Building Location they know of (the 5-4-8 tried to advance in last turn and was refused: a Good Order 5-2-7 holds it, ASLRB B23.922). Move the stack, choose Place DC… and click P3: "Breach P3/Q3" places the DC against the hexside for one MF; in the AFPh a NMC or better Breaches it, and in the APh the stack may advance in through the gap.',
    build(f) {
      testbedSetup(f, TESTBED_FORTIFIED);
      revealP3(f);
      f.until('MPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'breach-unknown',
    scenarioId: 'asl-testbed',
    title: 'Breach: a Location not known to be fortified',
    description:
      'German Turn 2 Movement Phase. The 9-2 with the assault engineers (FT, DC) and the 5-4-8 stand in Q3 beside P3, where the Russian 5-2-7 is; the Germans have not been shown whether P3 is fortified (it is). Move the stack, choose Place DC… and click P3: the wheel offers "Breach P3/Q3" all the same (ASLRB B23.9221; official Q&A). In the AFPh the hexside takes the fortified TEM: a NMC or better Breaches it and shows P3 fortified; a lesser result shows nothing. Click R3 behind them instead, a wooden house outside the Russian setup area that cannot be fortified: the Breach entry is greyed, with the reason.',
    build(f) {
      testbedBreachApproach(f, TESTBED_FORTIFIED);
    },
  },
  {
    id: 'fortified-hidden',
    scenarioId: 'asl-testbed',
    title: 'Fortified building: a hidden squad inside',
    description:
      'German Turn 2 Movement Phase. The 8-0 with a 4-6-7 and a 4-4-7 stand in Q4 beside P3, which looks empty: the Russian 5-2-7 set up there hidden (SSR 2), and P3 is fortified. Move the stack into P3: the attempt is refused (ASLRB B23.922), the fortification and the squad come to light, the MF are spent in Q4 and the move is over.',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, {}, ['ru.527']);
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.L80'), f.unit('ge', 'ge.467', 3), f.unit('ge', 'ge.447', 1)], ['uR4', 'uQ4']);
      f.until('MPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'fort-setup',
    scenarioId: 'asl-testbed',
    title: 'Fortifications: the setup tray',
    description:
      'Russian setup, nothing placed yet. The tray holds the units and, under them, the fortification counters SSR 3 gives: 3 squads of foxholes, a trench, two Wire, 12 recorded A-P factors (A-T by exchange), a Known 6 with a Dummy, a roadblock and a 1+3+5 pillbox. Place them openly or hidden (the hex wheel), a roadblock by its road hexside and the pillbox by its Covered Arc; put units beneath or inside them from the wheel.',
    build(f) {
      f.fortify(TESTBED_FORTIFIED);
    },
  },
  {
    id: 'fort-owner',
    scenarioId: 'asl-testbed',
    title: 'Fortifications: the counters down, the units to place',
    description:
      "Russian setup with every counter placed (one of each kind, open and hidden: a hidden 2S foxhole in O6, an open 1S in O10, the connecting trenches in O7 and P6, Wire hidden in O4 and open in P9, recorded mines in P10, a Known 6 in N9 and the Dummy in N10, the roadblock on O9–P8, the pillbox in O3 facing east). The units are still in the tray: drop a squad on O6, O7, P6, O10, P9 or O3 and the wheel offers the foxhole, trench, Wire and pillbox.",
    build(f) {
      f.fortify(TESTBED_FORTIFIED);
      f.fortPlace(testbedForts(f));
    },
  },
  {
    id: 'fort-placed',
    scenarioId: 'asl-testbed',
    title: "Fortifications: the German's view",
    description:
      'German setup. The Russians have set up with their counters (fort-owner) and their units in them: a 4-5-8 in the pillbox (hidden with it, B30.7), a 4-4-7 beneath the O6 foxhole, the Conscripts beneath the O7 trench, a 4-5-8 beneath the P6 trench, the 5-2-7 on the Wire in P9. The German sees the open counters (O7, P6, O10, P9), two blank Known Minefield counters (N9, N10) and nothing of the hidden ones until a Good Order German has a LOS to them (A12.33) when the first Player Turn begins.',
    build(f) {
      fortsSetup(f, { germans: false });
    },
  },
  {
    id: 'entrench',
    scenarioId: 'asl-testbed',
    title: 'Entrenching: the Russian PFPh',
    description:
      'Russian Turn 1 Prep Fire Phase with diggers ready (ASLRB B27.11): the 4-4-7 and the 7-0 in the open at M10 (right-click: Entrench…, the leader directs at -1 and the Russians take -1 more), the Conscripts standing on top of the open 1S foxhole in O10 (an attempt there grows it to 2S). Every participant is TI for the Player Turn; a failure earns Labor -1 for the next try there.',
    build(f) {
      const ru = (def: string, n = 1) => f.unit('ru', def, n);
      f.fortify(TESTBED_FORTIFIED);
      f.fortPlace(testbedForts(f));
      f.setup('ru', {
        [ru('ru.L91')]: 'uK4',
        [ru('ru.458', 1)]: 'uO3:pb',
        [ru('ru.447', 1)]: 'uO6',
        [ru('ru.458', 2)]: 'uP6',
        [ru('ru.447', 2)]: 'uM5',
        [ru('ru.447', 3)]: 'uM10',
        [ru('ru.L70')]: 'uM10',
        [ru('ru.527')]: 'uP9',
        [ru('ru.426', 1)]: 'uO7',
        [ru('ru.426', 2)]: 'uO10',
      }, {}, { beneath: [ru('ru.447', 1), ru('ru.458', 2), ru('ru.426', 1)] });
      f.setup('ge', {});
      f.until('PFPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'foxhole-fight',
    scenarioId: 'asl-testbed',
    title: 'Foxholes: the German Movement Phase',
    description:
      'German Turn 1 Movement Phase with the Germans close in: the 9-2 with the 8-3-8 and the 5-4-8 in S6, the 4-6-7s in S5, S7 and T5. The Russians sit beneath their counters (a 4-4-7 under the O6 foxhole, the Conscripts and a 4-5-8 under the O7 and P6 trenches), the open 1S foxhole in O10 is empty. Move at them: their Defensive First Fire comes from beneath (+2 TEM against your return fire, no FFMO for them); an Assault Moving stack clicking O10 may go straight beneath its foxhole; the stack card shows who is beneath.',
    build(f) {
      fortsSetup(f, { germans: { 'ge.L92': 'uS6', 'ge.838': 'uS6', 'ge.548': 'uS6', 'ge.467#1': 'uS5', 'ge.467#2': 'uS7', 'ge.467#3': 'uT5', 'ge.L80': 'uS4', 'ge.447#1': 'uS4', 'ge.447#2': 'uS4' } });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'trench-move',
    scenarioId: 'asl-testbed',
    title: 'Trenches: moving along the line',
    description:
      'Russian Turn 1 Movement Phase. The 4-5-8 beneath the P6 trench and the Conscripts beneath the O7 trench are in connecting trenches (ASLRB B27.54): a step from one to the other costs one MF, stays beneath, and draws no FFNAM, FFMO or Snap Shot. A stack beneath sees "Out of the trench (1 MF)" on its wheel; the 4-4-7 beneath the O6 foxhole likewise.',
    build(f) {
      fortsSetup(f);
      f.until('MPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'foxhole-hidden',
    scenarioId: 'asl-testbed',
    title: 'Foxholes: a hidden one out of sight',
    description:
      'Russian Turn 1 Prep Fire Phase. A 4-4-7 sits beneath a hidden 1S foxhole in the C2 woods, more than 16 hexes from every German, so no LOS reveals it (ASLRB A12.33). In the MPh it may climb out and go back beneath for no MF, unseen: the German screen shows the squad in C2, no foxhole and no move in or out of one.',
    build(f) {
      const ru = (def: string, n = 1) => f.unit('ru', def, n);
      f.fortify(TESTBED_FORTIFIED);
      f.fortPlace([{ kind: 'foxhole', hex: 'uC2', hidden: true, capacity: 1 }]);
      f.setup('ru', { [ru('ru.447', 3)]: 'uC2' }, {}, { beneath: [ru('ru.447', 3)] });
      f.setup('ge', {});
      f.until('PFPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'snap-shot',
    scenarioId: 'asl-testbed',
    title: 'Snap Shot',
    description:
      'German Turn 2 Movement Phase. The 8-0 with a 4-6-7 and a 4-4-7 stand in R4, next to the wooden building R3. A Russian 4-4-7 in the N3 house sees the whole R3-R4 hexside but not R3 itself; the 5-2-7 in P3 and the 4-2-6 in P5 watch too. Move the stack into R3; as the Russian, declare fire on it and choose "Snap Shot at R3-R4": half FP, no building TEM, no FFNAM or FFMO, traced to both corners of the hexside (ASLRB A8.15).',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#3': 'uN3' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.L80'), f.unit('ge', 'ge.467', 3), f.unit('ge', 'ge.447', 1)], ['uR4']);
      f.until('MPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'mg-vs-afv',
    scenarioId: 'sk-s30',
    title: 'Machine guns at a tank',
    description:
      'German Turn 1 Prep Fire Phase. The 4-6-7 with the MMG stands in E4, the 4-4-7 with the LMG in D4; an M4A3 Sherman entered at E6 and stopped there. Right-click E4: "Fire MMG at a vehicle" aims the MMG at the Sherman as ordnance (SK4 4.1): the All MG To Hit row, then the AP To Kill Table, within its normal range and never with halved FP.',
    build(f) {
      f.setup('ge', { [f.unit('ge', 'ge.467')]: 'vE4', [f.unit('ge', 'ge.447')]: 'vD4' });
      for (let guard = 0; guard < 200 && !(f.state.phase === 'MPh' && f.state.attacker === 'am'); guard++) {
        const entry = f.decision.kind === 'offboardSetup' ? f.engine.legalActions(f.state, f.decision.owner).find((x) => x.type === 'setup.offboard') : undefined;
        if (!entry) {
          f.pass();
          continue;
        }
        const { side: _s, decisionId: _d, ...placed } = entry;
        f.act(placed as Omit<Action, 'side' | 'decisionId'>);
      }
      f.act({ type: 'vmove.start', vehicle: f.unit('am', 'am.M4A3') });
      f.settle('am');
      // The default offboard setup waits below E6.
      f.act({ type: 'move.step', to: 'vE6' });
      f.settle('am');
      f.act({ type: 'vmove.stop' });
      f.settle('am');
      if (f.engine.legalActions(f.state, 'am').some((a) => a.type === 'vmove.end')) f.act({ type: 'vmove.end' });
      f.settle('am');
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'mines-walk',
    scenarioId: 'asl-testbed',
    title: 'Minefields: walking in',
    description:
      'German Turn 2 Movement Phase. A 4-6-7 stands in Q10 beside P10, where the Russians recorded 8 A-P factors and an A-T factor (nothing on the board); the 9-2 with the 8-3-8 and the 5-4-8 stands in P8, two hexes from the Known 6 in N9 and the Dummy in N10. Move the 4-6-7 into P10: the minefield attacks it (one DR, no DRM), the counter appears for both sides, its strength only if the result has to be verified (ASLRB B28.41, B28.1). Move on into O10 (an exit attack in P10) and N10: the Dummy is found and removed. Walk the 9-2 stack O9 → N9: right-click N9 to choose the plain entry or Enter and clear.',
    build(f) {
      minesSetup(f, { 'ge.467#1': 'uS10', 'ge.L92': 'uS8', 'ge.838': 'uS8', 'ge.548': 'uS8' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.467', 1)], ['uR10', 'uQ10']);
      f.move(NINE_TWO.map((d) => f.unit('ge', d)), ['uR8', 'uQ8', 'uP8']);
      f.until('MPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'mines-leave',
    scenarioId: 'asl-testbed',
    title: 'Minefields: leaving one',
    description:
      'Russian Turn 1 Movement Phase. A Russian 4-4-7 set up in its own Known minefield in N9 (setting up there draws no attack). Move it out: the minefield attacks it as it leaves, in N9 (ASLRB B28.41, B28.412); broken or pinned by that attack it stays in N9, its MF spent there. Out into O9 or M10: no other attack.',
    build(f) {
      minesSetup(f, {}, { ru447: 'uN9' });
      f.until('MPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'mines-own',
    scenarioId: 'asl-testbed',
    title: 'Minefields: the owner\'s own',
    description:
      'Russian Turn 1 Movement Phase. A Russian 4-4-7 stands in O10 beside P10, where the Russians recorded their own hidden minefield. Move it into P10: its own mines attack it, and the minefield is put on the board for the Germans to see (ASLRB B28.41; a unit never passes its own hidden minefield unharmed).',
    build(f) {
      minesSetup(f, {}, { ru447: 'uO10' });
      f.until('MPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'mines-advance',
    scenarioId: 'asl-testbed',
    title: 'Minefields: advancing',
    description:
      'German Turn 2 Advance Phase. The 9-2 stack stands in O9 beside the Known minefield in N9. Advance into N9: the minefield attacks the advancing units on entry (ASLRB B28.411); advance out of it next turn and it attacks them on the way out first.',
    build(f) {
      minesSetup(f, { 'ge.L92': 'uS8', 'ge.838': 'uS8', 'ge.548': 'uS8' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move(NINE_TWO.map((d) => f.unit('ge', d)), ['uR8', 'uQ8', 'uP8', 'uO9']);
      f.until('APh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'mines-clear',
    scenarioId: 'asl-testbed',
    title: 'Minefields: Clearance',
    description:
      'Russian Turn 1 Movement Phase. A 4-4-7 stands in the Known minefield in N9, another 4-4-7 beside it in M10. Before any stack moves, right-click N9: Clear the minefield (Trail Break)… — no MF and no First Fire, the squad is TI and you name the TB\'s two hexsides (ASLRB B24.74). Then move the M10 squad: click N9 and choose Enter and clear, picking the TB\'s other hexside: all its MF, no attack, a partial Trail Break, TI. The Clearance DR comes at the end of the CCPh: ≤ 2 places the TB, an Original 12 Reduces the clearers; until then the entering squad leaves free of attack only back into M10.',
    build(f) {
      minesSetup(f, {}, { ru447: 'uN9', ru447b: 'uM10' });
      f.until('MPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'mines-tb',
    scenarioId: 'asl-testbed-mines',
    title: 'Minefields: a Trail Break',
    description:
      'German Turn 2 Movement Phase on the minefield test bed. The Known minefield in N9 has a Trail Break from its O9 hexside to its M10 hexside (drawn on the hex); the 9-2 stack stands in O9. Click N9: Enter along the TB costs twice the MF and draws no attack, with the -1 TB Defensive First Fire DRM (ASLRB B28.61, B13.4212); leaving into M10 along the same TB draws none either. Entering by another hexside, or leaving by one, is attacked.',
    build(f) {
      minesSetup(f, { 'ge.L92': 'uS8', 'ge.838': 'uS8', 'ge.548': 'uS8' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move(NINE_TWO.map((d) => f.unit('ge', d)), ['uR8', 'uQ8', 'uP8', 'uO9']);
      f.until('MPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'mines-armor',
    scenarioId: 'asl-testbed-mines',
    title: 'Minefields: AFV and A-T mines',
    description:
      'German Turn 1 Movement Phase on the minefield test bed. The PzKpfw IVF2 is in S10 and the PSW 234/1 armoured car in S9; P10 holds recorded A-P and A-T mines, and the Russians put 2 open A-T mines on the paved road at P8 (in full view). Drive into P10: the A-P attack first (only a KIA immobilizes an AFV), then the A-T dr and attack on the 36+ column with the Aerial AF (ASLRB B28.42, B28.51, B28.52); a fully tracked AFV that gets through leaves a partial Trail Break, a full one when it drives out by another hexside. In the Russian Movement Phase the 4-4-7 in O9 can step to P8 and spend one more MF to remove the A-T mines at the end of the MPh (B28.53).',
    build(f) {
      minesSetup(f, { 'ge.pzivf2': 'uS10', 'ge.psw2341': 'uS9' }, { ru447: 'uO9', extra: [{ kind: 'mines', hex: 'uP8', hidden: false, mines: { at: 2 } }] });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'mines-belt',
    scenarioId: 'asl-testbed-mines',
    title: 'Minefields: a Known belt',
    description:
      'Russian setup on the minefield test bed, nothing placed yet: 24 Known minefield factors. In the fortification tray press Known belt, click the first hex and then the other end along a Hex Grain (for an Alternate Hex Grain choose the left or right zigzag): every hex between them becomes a Known minefield, listed in the tray with none / 6 / 8 / 12 to record. The Germans see the two arrowed end counters and a blank Known counter in each hex; an unmined hex found by a unit is marked as a Dummy (ASLRB B28.46, B28.47).',
    build(f) {
      f.fortify(TESTBED_FORTIFIED);
    },
  },
  {
    id: 'booby-traps',
    scenarioId: 'asl-testbed-mines',
    title: 'Booby Traps',
    description:
      'German Turn 1 Movement Phase on the minefield test bed: the Russians have Booby Trap capability Level A on board u (SSR 4). Move toward the Russians: every German Task Check on board u (a PTC from Defensive First Fire, a Leader Loss TC) with an Original DR of 11 or 12 sets off a Booby Trap: Casualty Reduction to a unit of its Location by Random Selection, perhaps another than the one that rolled; broken and pinned units roll the PTC for this alone (ASLRB B28.9).',
    build(f) {
      minesSetup(f, { 'ge.L92': 'uS8', 'ge.838': 'uS8', 'ge.548': 'uS8' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'mines-rout',
    scenarioId: 'asl-testbed-mines',
    title: 'Minefields: rout',
    description:
      'German Turn 1 Rout Phase on the minefield test bed: the Russian 4-4-7s set up in P10 (in their own recorded minefield) and O10 began play broken. Select one: the rout ends are drawn, those reached only through the Known minefield in N9 tagged "via minefield (optional)" — a router need not go through a known minefield (ASLRB B28.413, A10.51). The P10 squad takes the exit attack as it leaves; a squad Reduced to a HS by a minefield attack may end its rout there (End rout here).',
    build(f) {
      minesSetup(f, {}, { ru447: 'uP10', ru447b: 'uO10' });
      f.until('RtPh', { turn: 1, attacker: 'ge' });
      f.passVolBreaks();
    },
  },
  {
    id: 'mines-hip',
    scenarioId: 'asl-testbed',
    title: 'Minefields: turned back by a hidden unit',
    description:
      'German Turn 2 Movement Phase. The recorded minefield is in O10 here (not P10), and the Russian 5-2-7 set up hidden in the N10 woods behind it. The 9-2 stack stands in O9: step into O10 (the entry attack), then into N10: the exit attack in O10 comes first, the hidden squad turns the stack back into O10, and the minefield attacks it again as it re-enters (ASLRB B28.412, A12.15).',
    build(f) {
      minesSetup(f, { 'ge.L92': 'uS8', 'ge.838': 'uS8', 'ge.548': 'uS8' }, {
        ru527: 'uN10',
        hidden: ['ru.527'],
        forts: (base) => base.filter((c) => !(c.kind === 'mines' && (c.hex === 'uP10' || c.hex === 'uN10')) && c.hex !== 'uO10').concat([{ kind: 'mines', hex: 'uO10', hidden: true, mines: { ap: 8, at: 1 } }]),
      });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move(NINE_TWO.map((d) => f.unit('ge', d)), ['uR8', 'uQ8', 'uP8', 'uO9']);
      f.until('MPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'pb-enter',
    scenarioId: 'asl-testbed-pillbox',
    title: 'Pillbox: going in',
    description:
      'Russian Turn 1 Movement Phase on the pillbox test bed. The empty 1+3+5 pillbox in P6 faces east (its Covered Arc through Q6 and Q7); the German 4-6-7 with the MMG moved up to R5, in that arc. The Russian 4-4-7 in O6 (broken: T4 sets up O6 broken) cannot move; the 4-4-7 in N7 walks into O7 or P6 (one MF, the German may fire), then right-clicks P6 for Into the pillbox (one MF more, another First Fire chance, the unit already inside when it comes, ASLRB B30.4, B30.33). A pillbox already holding enemy Infantry, or one with an enemy outside it in the hex, is refused with its rule (B30.44, B30.42).',
    build(f) {
      pillboxSetup(f, pillboxForts());
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.467', 2)], ['uS5', 'uR5']);
      f.until('MPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'pb-hidden',
    scenarioId: 'asl-testbed',
    title: 'Pillbox: hidden, with hidden contents',
    description:
      'German Turn 1 Movement Phase on T1. The Russian 1+3+5 pillbox in O3 set up hidden, and the 4-5-8 inside set up hidden with it (ASLRB B30.7): neither is on the German board. No German sees O3 yet (the P2-P3 house screens it). Walk the 4-6-7 in T4 to S4, R4, Q4 and P4: from P4 a Good Order German sees O3, an Open Ground hex, and the pillbox is revealed (A12.33); its contents stay hidden, the counter showing nothing inside.',
    build(f) {
      fortsSetup(f);
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'pb-assault',
    scenarioId: 'asl-testbed-pillbox',
    title: 'Pillbox: the assault',
    description:
      "German Turn 2 Movement Phase on the pillbox test bed. The Russian 4-5-8 holds the P6 pillbox (revealed: the Germans see the Open Ground hex), its contents not inspectable (the counter shows OCCUPIED, B30.7). The 9-2 with the 8-3-8 (FT, DC) and the 5-4-8 stand in R6, in the Covered Arc two hexes off: FT fire from there takes no TEM, Small Arms the +3 CA DM (B30.112, A22.2). The 4-6-7 and 4-4-7 in S7 can walk round to O6 or P7, outside the arc: from there Small Arms are NA (B30.113), a FT takes the +5 NCA DM and a DC Placed takes the NCA DM (B30.31). A German entering P6 across the Q6 or Q7 hexside may be fired on from inside by PBF (B30.2).",
    build(f) {
      pillboxSetup(f, pillboxForts(), { 'ru.458#2': 'uP6:pb' }, { 'ge.467#3': 'uS7', 'ge.447#1': 'uS7', 'ge.L80': 'uS7' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move(NINE_TWO.map((d) => f.unit('ge', d)), ['uS4', 'uR4', 'uR5', 'uR6']);
      f.until('MPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'pb-armor',
    scenarioId: 'asl-testbed-pillbox',
    title: 'Pillbox: armor against it',
    description:
      'German Turn 1 Prep Fire Phase on the pillbox test bed. The Russian 4-5-8 is in the P6 pillbox. The PzKpfw IVF2 in T5 is in its Covered Arc four hexes off: HE on the Infantry Target Type takes the +3 CA DM on the To Hit DR; AP (Basic TK# above 6) ignores it and is resolved by HE-Equivalency (B30.35); a CH reverses the CA DM. The PSW 234/1 in S9 is outside the arc: its shots take the +5 NCA DM, a CH reverses nothing, and its MG may not fire at the pillbox at all (B30.113). An Original IFT KIA numbered at least the TEM that applied eliminates the pillbox and the squad (B30.92).',
    build(f) {
      pillboxSetup(f, pillboxForts(), { 'ru.458#2': 'uP6:pb' }, { 'ge.pzivf2': 'uT5', 'ge.psw2341': 'uS9' });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'pb-rout',
    scenarioId: 'asl-testbed-pillbox',
    title: 'Pillbox: a broken unit inside',
    description:
      'German Turn 1 Rout Phase on the pillbox test bed. The Russian 4-5-8 set up broken inside the O6 pillbox (T4: O6 begins broken); the German 4-6-7 walked to P6, beside it in its Covered Arc. It is never forced to rout (B30.5) and may stay although a Known enemy is ADJACENT (Q&A to A10.5 and B30.5). In the next Russian Rally Phase it rallies at -1 for the pillbox and keeps no DM (A10.61, A10.62).',
    build(f) {
      pillboxSetup(f, pillboxForts({ at: 'uO6' }), { 'ru.458#2': 'uO6:pb' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.467', 3)], ['uR5', 'uQ6', 'uP6']);
      f.until('RtPh', { turn: 1, attacker: 'ge' });
      f.passVolBreaks();
    },
  },
  {
    id: 'pb-cc',
    scenarioId: 'asl-testbed-pillbox',
    title: 'Pillbox: Close Combat across it',
    description:
      'German Turn 1 Advance Phase on the pillbox test bed. The German 4-6-7 (LMG) in Q6 may advance into P6, where the Russian 4-5-8 holds the pillbox and no Russian is outside it. In the CCPh the two fight in the normal manner, but there is no Melee: next turn the German may walk away, the Russian may only advance out (B30.6). Advance the Russian 4-2-6 from P5 into P6 first, and the pillbox is screened: no CC by or against the unit inside.',
    build(f) {
      pillboxSetup(f, pillboxForts(), { 'ru.458#2': 'uP6:pb' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.467', 3)], ['uR5', 'uQ6']);
      f.until('APh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'pb-control',
    scenarioId: 'asl-testbed-pillbox',
    title: 'Pillbox: Control',
    description:
      'German Turn 2 Movement Phase on the pillbox test bed. A German 4-6-7 stands on the ground of P6 beside the empty Russian pillbox: the hex is not German, for the pillbox is still Russian (A26.132; the card reads "Pillbox: Controlled by Russian"). Move it into the pillbox (one MF) and both become German (B30.91).',
    build(f) {
      pillboxSetup(f, pillboxForts());
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.467', 3)], ['uR5', 'uQ6', 'uP6']);
      f.until('MPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'pb-bunker',
    scenarioId: 'asl-testbed-pillbox',
    title: 'Pillbox: a bunker',
    description:
      'Russian Turn 1 Movement Phase on the pillbox test bed. The P6 pillbox shares its hex with a trench, and the O7 trench is next to it: a bunker (B30.8). The 4-5-8 beneath the P6 trench goes into the bunker for one MF and no trench MF; the Conscripts beneath the O7 trench go straight into the bunker for one MF as trench movement, with no FFNAM or FFMO; from the bunker a unit leaves beneath either trench the same way.',
    build(f) {
      pillboxSetup(f, pillboxForts({ bunker: true }), { 'ru.458#2': 'uP6', 'ru.426#1': 'uO7' }, {}, { beneath: ['ru.458#2', 'ru.426#1'] });
      f.until('MPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'pb-gun',
    scenarioId: 'asl-testbed-pillbox',
    title: 'Pillbox: a Gun inside',
    description:
      "German Turn 1 Movement Phase on the pillbox test bed. The Russian 45L AT Gun and its crew set up inside the P6 pillbox, which set up hidden: the Gun took the pillbox's Covered Arc with no choice, and the two are hidden in it (B30.1, B30.7, B30.45, A12.34). The PzKpfw IVF2 in T6 may drive into the arc. The Gun may never turn (its Turn entry is greyed), fires only within the arc, and a shot at it takes no Target Size DRM (B30.32).",
    build(f) {
      pillboxSetup(f, pillboxForts({ hidden: true }), { 'ru.228c': 'uP6:pb' }, {}, { guns: { 'ru.AT45L': 1 } });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'pb-blaze',
    scenarioId: 'asl-testbed-fire',
    title: 'Pillbox: beside a Blaze',
    description:
      'German Turn 1 Prep Fire Phase on the fire test bed. The Russian 1+3+5 pillbox stands in M2, next to the M3 Blaze, with the 4-4-7 inside. A pillbox burns with its hex: should the ground of its hex hold a Blaze, the units inside are fully affected and cannot leave into it, and are caught at the end of the RtPh (Q&A to B25.4). M2 is Open Ground and cannot burn itself, so here the Blaze only hinders LOS with its smoke.',
    build(f) {
      f.fortify(TESTBED_FORTIFIED);
      f.fortPlace([{ kind: 'pillbox', hex: 'uM2', hidden: false, ca: 0, pillbox: { capacity: 1, ca: 3, nca: 5 } }]);
      fireSetupNoFortify(f, { 'ru.447#2': 'uM2:pb' });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'trench-tank',
    scenarioId: 'asl-testbed-vehicles',
    title: 'Vehicles: a tank beneath a trench',
    description:
      'German Turn 1 Prep Fire Phase on the vehicle test bed. The Russian T-34 M41 set up beneath the P6 trench with a 4-5-8 (ASLRB B27.51): it is Hull Down (B27.52). The PzKpfw IVF2 in T6 has it in LOS four hexes off: its shot on the Vehicle Target Type counts only as a turret hit (colored dr less than the white dr); a hull hit has no effect, a CH is a turret hit (D4.2, C3.9). In the Russian turn the T-34 may not start, turn its hull or attempt Motion (B27.52), turns its turret freely, cannot fire its bow MG at a target it is HD to (D4.223), and gives the 4-5-8 no +1 TEM (D9.3).',
    build(f) {
      vehicleSetup(f, vehicleForts(f), { 'ru.T34M41': 'uP6', 'ru.458#2': 'uP6' }, {}, { beneath: ['ru.T34M41', 'ru.458#2'] });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'trench-tank-woods',
    scenarioId: 'asl-testbed-vehicles',
    title: 'Vehicles: Hull Down or the woods TEM',
    description:
      'German Turn 1 Prep Fire Phase on the vehicle test bed. The T-34 M41 set up beneath the trench in the N10 woods. Fire the PzKpfw IVF2 in T7 at it on the Vehicle Target Type: before the To Hit DR the Russian player is asked to take Hull Down (only a turret hit counts) or the woods TEM (+1 To Hit, every hit counts), with the To Hit numbers of both (ASLRB B9.36, D4.2). Hull Down is the answer when time runs out.',
    build(f) {
      vehicleSetup(f, vehicleForts(f), { 'ru.T34M41': 'uN10' }, { 'ge.pzivf2': 'uT7' }, { beneath: ['ru.T34M41'] });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'trench-tank-hidden',
    scenarioId: 'asl-testbed-vehicles',
    title: 'Vehicles: a tank beneath a hidden trench',
    description:
      'German Turn 1 Movement Phase on the vehicle test bed. The T-34 M41 set up beneath a hidden trench in the L10 woods, declining the "?" it could take out of every German LOS (ASLRB A12.12 "may"): the German seat sees the tank in L10 and no trench, no position, no Hull Down (ASLRB A12.33). Walk the 4-6-7 and the 8-0 in U4 through U5 and U6 to U7: within 16 hexes of the woods with a LOS to them (past the roadblock), they reveal the trench (A12.33), and from then on German shots see the HD status. (A first Direct Fire ordnance shot at the tank from beyond 16 hexes would reveal it too.)',
    build(f) {
      vehicleSetup(f, vehicleForts(f, { hiddenTrench: true }), { 'ru.T34M41': 'uL10' }, { 'ge.pzivf2': 'uT3', 'ge.psw2341': 'uU3', 'ge.467#3': 'uU4', 'ge.L80': 'uU4', 'ge.447#1': 'uV4' }, { beneath: ['ru.T34M41'], noCz: ['ru.T34M41'] });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'foxhole-car',
    scenarioId: 'asl-testbed-vehicles',
    title: 'Vehicles: an Armored Car and a foxhole',
    description:
      'German Turn 2 Movement Phase on the vehicle test bed. The PSW 234/1 drove to P10 in Turn 1, beside the open 1S foxhole in O10. Start it and enter O10: an Armored Car pays 2 MP + COT into a foxhole hex, with no Bog Check (ASLRB B27.43); the PzKpfw IVF2 would pay the COT alone. An enemy foxhole it could not have known of would be found by the attempt: revealed, the step refused with nothing spent.',
    build(f) {
      vehicleSetup(f, vehicleForts(f), {}, { 'ge.psw2341': 'uS9' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      drive(f, f.unit('ge', 'ge.psw2341'), ['uR9', 'uQ10', 'uP10']);
      f.until('MPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'roadblock-armor',
    scenarioId: 'asl-testbed-vehicles',
    title: 'Vehicles: armor behind the roadblock',
    description:
      'German Turn 2 Prep Fire Phase on the vehicle test bed. The Russian T-34 M41 stands in O9 behind the roadblock on the O9–P8 hexside: with no in-hex TEM it claims Wall Advantage (mandatory, ASLRB B9.323). The PzKpfw IVF2 drove to R7 in Turn 1: its shot at the T-34 crosses the roadblock, so the T-34 is Hull Down to it (B9.36, D4.21), only a turret hit counting, with no Case Q TEM; it is not HD to a shot from beside the wall. A vehicle in a hex with in-hex TEM of +1 or more has no WA (B9.32) but is HD to a firer without WA across the wall, its owner choosing that or the in-hex TEM (B9.36). A unit holding WA over the hexside denies it to an enemy vehicle across it, and the vehicle is then not HD to that unit (B9.321, B9.31).',
    build(f) {
      vehicleSetup(f, vehicleForts(f, { wire: false }), { 'ru.T34M41': 'uO9' }, { 'ge.pzivf2': 'uT6' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      drive(f, f.unit('ge', 'ge.pzivf2'), ['uS7', 'uR7']);
      f.until('PFPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'roadblock-ce',
    scenarioId: 'asl-testbed-vehicles',
    title: 'Vehicles: a Crew Exposed tank behind the roadblock',
    description:
      'German Turn 2 Prep Fire Phase on the vehicle test bed. The Russian T-34 M41 stands in O9 behind the roadblock on the O9–P8 hexside with Wall Advantage, its crew Exposed since the Russian Turn 1 MPh. Infantry fire on it across the roadblock is no ordnance: its crew takes the wall TEM, +2, and not the CE DRM on top (ASLRB B9.36, D5.31: "not cumulative with any positive TEM"); fire from beside the wall meets the CE DRM. A Direct Fire ordnance shot across the wall still finds it Hull Down (B9.36).',
    build(f) {
      vehicleSetup(f, vehicleForts(f, { wire: false }), { 'ru.T34M41': 'uO9' });
      f.until('MPh', { turn: 1, attacker: 'ru' });
      f.act({ type: 'vmove.ce', vehicle: f.unit('ru', 'ru.T34M41'), ce: true });
      f.until('PFPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'gun-push',
    scenarioId: 'asl-testbed-vehicles',
    title: 'Vehicles: pushing the Gun',
    description:
      'Russian Turn 1 Movement Phase on the vehicle test bed. The 45L AT Gun and its crew stand in P8 with a 4-4-7 to help (-2). Start the crew and the 4-4-7 pushing the Gun: into O9, across the roadblock hexside, the Manhandling DR takes the roadblock\'s +2 (ASLRB C10.3 "+X"); into the Open Ground of P9 it does not. A Final DR above the M# leaves them where they are under a Labor -1 counter, the Gun too, for their next attempt (B24.8); whatever the outcome the crew, the helper and the Gun are TI for the rest of the Player Turn (C10.3, A4.8). Under Double Time the CX pushers add +1 (A4.51).',
    build(f) {
      vehicleSetup(f, vehicleForts(f, { wire: false }), { 'ru.228c': 'uP8', 'ru.447#3': 'uP8' });
      f.until('MPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'wire-armor',
    scenarioId: 'asl-testbed-vehicles',
    title: 'Vehicles: armor into Wire',
    description:
      'German Turn 2 Movement Phase on the vehicle test bed. The PzKpfw IVF2 drove to Q9 in Turn 1, beside the Wire in P9. Start it and enter P9: a fully-tracked vehicle pays 2 MP + COT and makes a Bog Check at +2 (ASLRB B26.43, D8.21); if it passes with a colored dr of 1 the Wire is removed (B26.53). Vehicles are never beneath Wire.',
    build(f) {
      vehicleSetup(f, vehicleForts(f), {}, { 'ge.pzivf2': 'uS10' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      drive(f, f.unit('ge', 'ge.pzivf2'), ['uR10', 'uQ10', 'uQ9']);
      f.until('MPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'mortar-armor',
    scenarioId: 'asl-testbed-vehicles',
    title: 'Vehicles: Mortar and HE at a Crew Exposed tank',
    description:
      "German Turn 2 Prep Fire Phase on the vehicle test bed. The Russian T-34 M41 stands stopped in the open in O6 with a 4-4-7, and went Crew Exposed in its Turn 1 MPh. The German 4-6-8 with the 50mm Mortar in S7 has both in its sights: a hit on the Area Target Type (the Mortar's only one) attacks the squad and the T-34 itself with one effects DR on half the 50mm column (SK4 7.11, ASLRB C3.33; no armor DRM: the T-34's Armor Factors are neither all 4 or less nor all 8 or more). A KIA destroys the tank, a K or one more Shocks it (turret hit) or immobilizes it (hull hit), and its CE crew takes any other result (no CE DRM on the ATT). The PzKpfw IVF2 in T6 may fire HE on the Infantry Target Type at O6: a hit attacks the 4-4-7 and the T-34's CE crew (+2 CE DRM), never the tank (SK4 3.2.4, 7.12; ASLRB C3.32). Buttoned Up, the T-34 would be immune to that hit.",
    build(f) {
      vehicleSetup(f, vehicleForts(f), { 'ru.T34M41': 'uO6', 'ru.447#3': 'uO6' }, { 'ge.468': 'uS7' });
      f.until('MPh', { turn: 1, attacker: 'ru' });
      f.act({ type: 'vmove.ce', vehicle: f.unit('ru', 'ru.T34M41'), ce: true });
      f.until('PFPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'deploy-setup',
    scenarioId: 'asl-testbed',
    title: 'Deploy: squads split at setup (A2.9)',
    description:
      'German setup; the Russians have set up. Seven German squads set up on board, so one of them (10%, rounded up) may be Deployed into two half-squads before it is placed, free, without leader or Task Check (ASLRB A2.9): the setup panel offers it, then disables the other squads with the count. The Russians could not have: Russian squads may not Deploy (A25.2).',
    build(f) {
      f.fortify(TESTBED_FORTIFIED);
      const ru = (def: string, n = 1) => f.unit('ru', def, n);
      f.setup('ru', { [ru('ru.L91')]: 'uK4', [ru('ru.458', 1)]: 'uK4', [ru('ru.447', 1)]: 'uK5', [ru('ru.458', 2)]: 'uI4', [ru('ru.447', 2)]: 'uM5', [ru('ru.447', 3)]: 'uN7', [ru('ru.527')]: 'uP3', [ru('ru.426', 1)]: 'uP5', [ru('ru.L70')]: 'uH5', [ru('ru.426', 2)]: 'uH5' });
    },
  },
  {
    id: 'deploy-rph',
    scenarioId: 'asl-testbed',
    title: 'Deploy: a leader-directed NTC in the Rally Phase (A1.31)',
    description:
      'German Turn 1 Rally Phase. The 9-2 is with the 8-3-8 (FT, DC) and the 5-4-8 in T3; the 8-0 with a 4-6-7 and a 4-4-7 in S5. Deploy the 8-3-8 under the 9-2 (a NTC at -2): choose which half-squad takes the FT and which the DC. Pass or fail, neither the squad nor the 9-2 may do anything else this RPh: try to have the 9-2 rally or recover afterwards (A1.31, A10.7). The 8-0 may direct one squad of his own.',
    build(f) {
      testbedSetup(f, TESTBED_FORTIFIED);
      f.until('RPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'deploy-ru',
    scenarioId: 'asl-testbed',
    title: 'Deploy: Russian squads may not (A25.2)',
    description: 'Russian Turn 1 Rally Phase. The 9-1 is with a 4-5-8 (MMG) and a 4-4-7 in K4-K5: the hex wheel shows Deploy disabled, with the reason "Russian squads may not Deploy (A25.2)".',
    build(f) {
      testbedSetup(f, TESTBED_FORTIFIED);
      f.until('RPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'recombine-ru',
    scenarioId: 'asl-testbed-deploy',
    title: 'Recombine: the Russian HS in the German Rally Phase (A1.32)',
    description:
      'German Turn 1 Rally Phase, the Russians to act (the German has ended his part). The two Russian 2-2-6 are with the 7-0 and a 4-2-6 in H5: Recombine them into a 4-2-6 (A1.32; Russians may, A25.2), in either player\'s RPh (ASOP 1.13B). The 7-0 may then do nothing but permit other Recombinations.',
    build(f) {
      deploySetup(f);
      f.until('RPh', { turn: 1, attacker: 'ge' });
      f.pass();
    },
  },
  {
    id: 'recombine-foxhole',
    scenarioId: 'asl-testbed-deploy',
    title: 'Recombine: not across the foxhole rim (A1.32, A2.8)',
    description:
      'German Turn 1 Rally Phase, the Russians to act. In O10 one Russian 2-2-6 is beneath the 1S foxhole and the other on top of it, with the 7-0 on top: the Recombine entry is disabled with the reason (A2.8 EX: "the same Location" is not enough; A1.32 asks for the same terrain).',
    build(f) {
      deploySetup(f, { hs: ['uO10', 'uO10'], l70: 'uO10', forts: [{ kind: 'foxhole', hex: 'uO10', hidden: false, capacity: 1 }], beneath: [1] });
      f.until('RPh', { turn: 1, attacker: 'ge' });
      f.pass();
    },
  },
  {
    id: 'deploy-offboard',
    scenarioId: 'asl-testbed-deploy',
    title: 'Deploy: the entering group (A2.9, A2.52)',
    description:
      'German Turn 2 Rally Phase: the reinforcements (an 8-1 and three 4-6-7) are to be set up offboard along the east edge. One of the three may be Deployed first, free (A2.9: 10% of the turn\'s entering squads, rounded up). Set them up together in one offboard hex: then the 8-1 may direct a NTC Deploy of another (A2.52), and the half-squads enter in the MPh.',
    build(f) {
      deploySetup(f);
      f.until('RPh', { turn: 2, attacker: 'ge' });
    },
  },

  {
    id: 'afph-recover',
    scenarioId: 'asl-testbed',
    title: 'AFPh: a MMG Recovered where it lay (A4.41)',
    description:
      'German Turn 1 Movement Phase. The 4-6-7 in T4 has dropped its MMG there; the 4-4-7 with the 8-0 in S5 is next to it. Move the 4-4-7 into T4 and Recover the MMG with its last MF: in the AFPh it may fire it (halved, one shot), as the MMG "remained stationary" (ASLRB A4.41). A unit that carries it a hex, or holds it while attempting SMOKE, may not.',
    build(f) {
      testbedSetup(f, TESTBED_FORTIFIED);
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.act({ type: 'move.drop', sw: f.sw('ge', 'ge.MMG') });
    },
  },
  {
    id: 'min-move',
    scenarioId: 'asl-testbed-movement',
    title: 'Movement: Minimum Move (A4.134)',
    description:
      'German Turn 1 Movement Phase. The 4-6-7 in S4 carries a HMG and two LMG (6 PP): it has one MF. Start it and enter the woods of S3 (2 MF): the step reads Minimum Move, it spends the 2 MF, stays there for the Russian First Fire and is then pinned and CX (ASLRB A4.134). After any other MF first, or into terrain it cannot enter, there is no Minimum Move.',
    build(f) {
      movementSetup(f, {}, { 'ge.467#4': 'uS4' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'double-time-late',
    scenarioId: 'asl-testbed-movement',
    title: 'Movement: Double Time during the move (A4.5)',
    description:
      'German Turn 1 Movement Phase. A 4-4-7 has moved S6-R6-Q6 and spent two MF: "Double Time now" gives it one MF more and a CX counter at once (ASLRB A4.5 EXC). Then start the 8-0\'s stack in S5 with Assault Movement: the entry is disabled, "Assault Movement cannot be voluntarily voided (A4.61)".',
    build(f) {
      movementSetup(f, {}, { 'ge.447#2': 'uS6' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      const sq = f.unit('ge', 'ge.447', 2);
      f.act({ type: 'move.start', units: [sq] });
      f.act({ type: 'move.step', to: 'uR6' });
      f.settle('ge');
      f.act({ type: 'move.step', to: 'uQ6' });
      f.settle('ge');
    },
  },
  {
    id: 'dash',
    scenarioId: 'asl-testbed-movement',
    title: 'Movement: Dash across the road at N8 (A4.63)',
    description:
      'German Turn 2 Movement Phase. The 8-0 and a 4-4-7 came up the road to the O8 stone building. Start them and choose "Dash…": the end hexes beyond the N8 road hex light up with their two-hex cost; M9 (a building) is a Dash for every Russian, N9 (Open Ground) only against units that cannot see it. The Russian 4-4-7 in the N10 woods looks up the road: its First Fire at the Dashing stack in N8 is Area Fire (×½), with FFNAM and FFMO (ASLRB A4.63, A10.531). The next step can only be the declared hex.',
    build(f) {
      movementSetup(f, { 'ru.447#3': 'uN10' }, { 'ge.L80': 'uS8', 'ge.447#1': 'uS8' });
      roadApproach(f, [f.unit('ge', 'ge.L80'), f.unit('ge', 'ge.447', 1)], 'uO8');
      f.until('MPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'dash-hidden',
    scenarioId: 'asl-testbed-movement',
    title: 'Movement: a Dash into a hidden unit (A4.63, A12.15)',
    description:
      'As the Dash fixture, but a Russian 4-2-6 is hidden in the M9 building. Dash across N8 to M9: the hidden squad is revealed, the stack stays in the road hex N8, its MPh over, and the Russian First Fire at it there is no longer halved (ASLRB A4.63: "this time without the applicable Dash penalties to the firer").',
    build(f) {
      movementSetup(f, { 'ru.447#3': 'uN10', 'ru.426#1': 'uM9' }, { 'ge.L80': 'uS8', 'ge.447#1': 'uS8' }, ['ru.426']);
      roadApproach(f, [f.unit('ge', 'ge.L80'), f.unit('ge', 'ge.447', 1)], 'uO8');
      f.until('MPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'ovr-leader',
    scenarioId: 'asl-testbed-movement',
    title: 'Movement: Infantry OVR of a lone leader (A4.15, A4.151)',
    description:
      'German Turn 2 Movement Phase. The 9-2 with the 8-3-8 and the 5-4-8 stands in O10; the Russian 7-0 is alone in the N10 woods. Start the stack and step into N10: "Leader takes the NTC" (one roll for all, +1 for the woods) or "Each squad its own NTC" (the 9-2\'s -2 helping each). On a pass they enter at double cost (4 MF); the Russian chooses to stay or slip away, and you pick where he goes (ASLRB A4.151: not Open Ground while another hex is left). If he stays, CC follows at once (A4.152).',
    build(f) {
      movementSetup(f, { 'ru.L70': 'uN10' }, { 'ge.L92': 'uS8', 'ge.838': 'uS8', 'ge.548': 'uS8' });
      roadApproach(f, [f.unit('ge', 'ge.L92'), f.unit('ge', 'ge.838'), f.unit('ge', 'ge.548')], 'uO10');
      f.until('MPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'ovr-armed',
    scenarioId: 'asl-testbed-movement',
    title: 'Movement: OVR of an armed leader, mandatory TPBF (A4.15, A8.312)',
    description:
      'German Turn 2 Movement Phase. The 8-0 with a 4-6-7 and a 4-4-7 stands in O10; the Russian 9-1 is alone in the N10 woods with the LMG, a 4-4-7 next to him in N9. Overrun the 9-1: if he stays he must attack at once with the LMG (no Pass), before the 4-4-7 in N9 may fire (ASLRB A8.312); then CC in the MPh.',
    build(f) {
      movementSetup(f, { 'ru.L91': 'uN10', 'ru.447#3': 'uN9' }, { 'ge.L80': 'uS8', 'ge.467#3': 'uS8', 'ge.447#1': 'uS8' });
      roadApproach(f, [f.unit('ge', 'ge.L80'), f.unit('ge', 'ge.467', 3), f.unit('ge', 'ge.447', 1)], 'uO10');
      f.until('MPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'ovr-melee',
    scenarioId: 'asl-testbed-movement',
    title: 'Movement: OVR of a leader held in Melee (A4.152)',
    description:
      'German Turn 2 Movement Phase. The 8-3-8 advanced into the N10 woods in Turn 1 and is in Melee with the Russian 7-0; the 9-2 and the 5-4-8 are in O10. Overrun N10 with them: the 7-0 cannot slip away (held in Melee), nobody fires into the Melee, and in the CC only the newcomers attack; only they may move on if he dies (ASLRB A4.152).',
    build(f) {
      movementSetup(f, { 'ru.L70': 'uN10' }, { 'ge.L92': 'uS8', 'ge.838': 'uS8', 'ge.548': 'uS8' });
      roadApproach(f, [f.unit('ge', 'ge.L92'), f.unit('ge', 'ge.838'), f.unit('ge', 'ge.548')], 'uO10');
      f.until('APh', { turn: 1, attacker: 'ge' });
      f.advance([f.unit('ge', 'ge.838')], 'uN10');
      f.until('MPh', { turn: 2, attacker: 'ge' });
    },
  },

  {
    id: 'overstack-move',
    scenarioId: 'asl-testbed-stacking',
    title: 'Stacking: moving into an overstacked building (A5.11, A5.12, A5.131)',
    description:
      'German Turn 1 Movement Phase. Three 4-6-7 hold the V8 wooden building; the 9-2 with a 4-4-7 stands beside it in V9. Move the 4-4-7 (or the stack) into V8: the step costs 3 MF, the building\'s 2 and one for the fourth squad (ASLRB A5.11; the Starter Kit would refuse it), and V8 shows OVERSTACKED +1. From there every German attack is +1 (A5.12) and every attack on the Germans in V8 -1 (A5.131); in this MPh only the moving stack suffers the -1 (A5.13).',
    build(f) {
      stackingSetup(f, {}, { 'ge.467#1': 'uV8', 'ge.467#2': 'uV8', 'ge.467#3': 'uV8', 'ge.L92': 'uV9', 'ge.447#1': 'uV9' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'overstack-five-smc',
    scenarioId: 'asl-testbed-stacking',
    title: 'Stacking: five SMC equal a HS (A5.5)',
    description:
      'German Turn 1 Movement Phase. Three 4-6-7 and four leaders (9-2, two 8-0, 7-0) hold the V8 wooden building: four SMC count nothing, so it is not overstacked. Move the 9-1 in from V9: the fifth SMC makes a HS (ASLRB A5.5), 3½ squad-equivalents, overstacked by one (FRU): the step costs 3 MF.',
    build(f) {
      stackingSetup(f, {}, { 'ge.467#1': 'uV8', 'ge.467#2': 'uV8', 'ge.467#3': 'uV8', 'ge.L92': 'uV8', 'ge.L80#1': 'uV8', 'ge.L80#2': 'uV8', 'ge.L70#1': 'uV8', 'ge.L91#1': 'uV9' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'overstack-advance',
    scenarioId: 'asl-testbed-stacking',
    title: 'Stacking: the A5.11 example, an advance at four MF (A5.11, A4.72)',
    description:
      'German Turn 1 Advance Phase. Two 4-6-7 and the 2-2-8 crew held the V8 wooden building; a third 4-6-7 moved in from V9 at 3 MF (2 + 1 overstacked). Advance the 4-4-7 from U8 into V8: the Location now costs four MF (overstacked by 1½, FRU two), so it becomes CX (ASLRB A5.11 EX, A4.72); a CX unit may not advance there at all. The 2-4-7 HS in W8 pays four MF too after it.',
    build(f) {
      stackingSetup(f, {}, { 'ge.467#1': 'uV8', 'ge.467#2': 'uV8', 'ge.228c#1': 'uV8', 'ge.467#3': 'uV9', 'ge.447#1': 'uU8', 'ge.247h#1': 'uW8' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.467', 3)], ['uV8']);
      f.until('APh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'overstack-rout',
    scenarioId: 'asl-testbed-stacking',
    title: 'Stacking: a rout into an overstacked building (A10.51, A5.11)',
    description:
      'German Turn 1 Rout Phase. The Russian 4-4-7 set up broken in O6 (T8); a German 4-4-7 walked to P6, beside it. It must rout: the N6 building holds three Russian squads, yet it is a shelter "even if overstacked" (ASLRB A10.51), reckoned at 3 MF with the overstacking MF (Q&A to A5.11 and A10.51), as near as N7 and O8. Routing into N6 costs 3 MF and the rout may end there.',
    build(f) {
      stackingSetup(f, { 'ru.447#3': 'uO6', 'ru.458#2': 'uN6', 'ru.447#2': 'uN6', 'ru.426#2': 'uN6' }, { 'ge.447#1': 'uS5' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.447', 1)], ['uR5', 'uQ6', 'uP6']);
      f.until('RtPh', { turn: 1, attacker: 'ge' });
      f.passVolBreaks();
    },
  },
  {
    id: 'overstack-dm',
    scenarioId: 'asl-testbed-stacking',
    title: 'Stacking: keeping DM in an overstacked woods (A10.62)',
    description:
      'Russian Turn 1 Rally Phase. The Russian 4-4-7 set up broken in O10 (T8) and kept its DM in the open; a German 4-4-7 walked to P10 beside it, and it routed into the N10 woods, which three Russian squads already held ("even if overstacked", ASLRB A10.51). In woods a broken unit\'s DM comes off at the end of the RPh, but an overstacked one "may also opt to retain its DM status" (A10.62): the 4-4-7 offers Keep DM (overstacked). A squad in woods that is not overstacked has no such choice.',
    build(f) {
      stackingSetup(f, { 'ru.447#3': 'uO10', 'ru.447#2': 'uN10', 'ru.426#1': 'uN10', 'ru.426#2': 'uN10' }, { 'ge.447#1': 'uS9' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.447', 1)], ['uR9', 'uQ10', 'uP10']);
      f.until('RtPh', { turn: 1, attacker: 'ge' });
      f.passVolBreaks();
      f.settle('ru');
      const b = f.unit('ru', 'ru.447', 3);
      // Its destination first, where it has a choice (ASLRB A10.51).
      if (f.engine.legalActions(f.state, 'ru').some((a) => a.type === 'rout.designate' && a['to'] === 'uN10')) f.act({ type: 'rout.designate', unit: b, to: 'uN10' });
      f.act({ type: 'rout.step', unit: b, to: 'uN10' });
      if (f.engine.legalActions(f.state, 'ru').some((a) => a.type === 'rout.stop')) f.act({ type: 'rout.stop', unit: b });
      f.until('RPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'overstack-hidden',
    scenarioId: 'asl-testbed',
    title: 'Stacking: a hidden squad overstacked in German view (A12.14, A12.3)',
    description:
      'Russian Turn 1 Movement Phase. The hidden 4-4-7 (SSR 2) is in the P5 building with a 4-5-8 and a 4-2-6; the 4-4-7 in P6 is beside them. Move it into P5: the Location is overstacked while the Germans in S5 see it, so the hidden squad is revealed at once (ASLRB A12.14, A12.3), and the step costs 3 MF (A5.11). Its twin fixture has the hidden squad in K4, out of German sight: it stays hidden.',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#1': 'uP5', 'ru.458#2': 'uP5', 'ru.447#3': 'uP6' }, ['ru.447']);
      f.until('MPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'overstack-hidden-unseen',
    scenarioId: 'asl-testbed',
    title: 'Stacking: a hidden squad overstacked out of German view (A12.14, A12.3)',
    description:
      'Russian Turn 1 Movement Phase. The hidden 4-4-7 (SSR 2) is in the K4 building with the 4-5-8 and a 4-4-7 (and the 9-1); the 4-4-7 in K5 is beside them. Move it into K4: no Good Order German sees K4 (the 4-6-7 that would, from T4, set up in U4 instead), so the hidden squad stays hidden (ASLRB A12.14), while the step costs the mover 3 MF (A5.11 counts every unit of its side). It loses its HIP when a German comes to see K4 while it is overstacked.',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#1': 'uK4', 'ru.447#2': 'uK4', 'ru.447#3': 'uK5' }, ['ru.447'], { 'ge.467#2': 'uU4' });
      f.until('MPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'overstack-vehicles',
    scenarioId: 'asl-testbed-vehicles',
    title: 'Stacking: two vehicles in one hex (A5.2, A5.132)',
    description:
      'German Turn 1 Defensive Fire Phase on the vehicle test bed. The PSW 234/1 drove into U6 beside the PzKpfw IVF2 and ended its MPh there: full ASL allows it, with +1 to every German attack from U6 (ASLRB A5.2, A5.12); the Starter Kit would make one a wreck. The Russian 45L AT Gun in O6 fires on the Vehicle Target Type at either (the fire panel names each): a miss by less than two may still hit the other on a dr < 2 (A5.132).',
    build(f) {
      vehicleSetup(f, vehicleForts(f), { 'ru.228c': 'uO6' }, { 'ge.pzivf2': 'uU6', 'ge.psw2341': 'uV6' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      drive(f, f.unit('ge', 'ge.psw2341'), ['uU6']);
      f.until('DFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'opp-fire',
    scenarioId: 'asl-testbed',
    title: 'Opportunity Fire: a 4-6-7 and MMG designated in the PFPh (A7.25)',
    description:
      'German Turn 1 Prep Fire Phase. The 4-6-7 with the MMG and the 9-2 stand in the T4 woods; the Russians in P5 and N7 are in sight. Choose "Opportunity Fire" on the 4-6-7: it and its MMG go under the Bounding Fire counter (ASLRB A7.25). It may not Prep Fire nor move in the MPh (the entries say why). In the AFPh it fires at full FP, the MMG keeping its ROF (A7.24, A9.2), and is then marked Prep Fire; every counter comes off at the end of the AFPh (A3.5).',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, {}, [], { 'ge.L92': 'uT4' });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'opp-fire-ft',
    scenarioId: 'asl-testbed',
    title: 'Opportunity Fire: the 8-3-8 with its FT beside the Russians (A7.25)',
    description:
      'German Turn 2 Prep Fire Phase. The 8-3-8 with the FT and DC came up to Q5, beside the Russian 4-2-6 in P5. Designate it for Opportunity Fire: in the AFPh its FT attacks at full FP (a FT is never halved). If the Russian Final Fire pins it, the FT entry is disabled ("A pinned unit cannot fire a FT", ASLRB A7.25 "unpinned, in the case of FT") and its own FP is halved for the pin only.',
    build(f) {
      testbedSetup(f, TESTBED_FORTIFIED);
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.838')], ['uS4', 'uR4', 'uQ5']);
      f.until('PFPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'opp-fire-fg',
    scenarioId: 'asl-testbed',
    title: 'Opportunity Fire: a Fire Group with a unit that moved (A7.24, A7.25)',
    description:
      'German Turn 1 Advancing Fire Phase. The 4-6-7 with the MMG in T4 was designated for Opportunity Fire; the 4-4-7 moved from S5 to S4 beside it. Fire both at the Russian 4-2-6 in P5 as one Fire Group: the 4-6-7 at full FP, the 4-4-7 halved (ASLRB A7.24 judges each unit); afterwards the 4-6-7 is marked Prep Fire, the 4-4-7 Advancing Fire.',
    build(f) {
      testbedSetup(f, TESTBED_FORTIFIED);
      f.until('PFPh', { turn: 1, attacker: 'ge' });
      f.act({ type: 'fire.opportunity', units: [f.unit('ge', 'ge.467', 2)] });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.447', 1)], ['uS4']);
      f.until('AFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'opp-fire-hidden',
    scenarioId: 'asl-testbed',
    title: 'Opportunity Fire: a hidden squad designated in German view (A7.25, A12.14)',
    description:
      'Russian Turn 1 Prep Fire Phase. The hidden 4-4-7 (SSR 2) is in the P5 building, in sight of the Germans in S5 and T4. Designate it for Opportunity Fire: placement "removes any concealment status" in the LOS of a Good Order enemy ground unit within 16 hexes (ASLRB A7.25, A12.14; hidden status is concealment\'s equal, A12.3), so it is revealed with its counter. Its twin fixture has it out of German sight: it stays hidden.',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#1': 'uP5' }, ['ru.447']);
      f.until('PFPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'opp-fire-hidden-unseen',
    scenarioId: 'asl-testbed',
    title: 'Opportunity Fire: a hidden squad designated out of German view (A7.25, A12.14)',
    description:
      'Russian Turn 1 Prep Fire Phase. The hidden 4-4-7 (SSR 2) is in the K4 building, out of German sight (the 4-6-7 that would see it from T4 set up in U4). Designate it for Opportunity Fire: it stays hidden, and only the Russian seat sees its counter and the log line; it keeps its HIP until it fires (Q&A to A7.25 & A12.14: "till it actually attacks").',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#1': 'uK4' }, ['ru.447'], { 'ge.467#2': 'uU4' });
      f.until('PFPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'opp-fire-gun',
    scenarioId: 'asl-testbed-vehicles',
    title: 'Opportunity Fire: the 45L AT Gun (A7.25, C5.2, C5.6)',
    description:
      'Russian Turn 1 Prep Fire Phase on the vehicle test bed. The 45L AT Gun and its crew are in O6, the Gun pointing away from the PzKpfw IVF2 in U6. Designate the crew for Opportunity Fire: the Gun\'s CA may not be changed now ("the CA turns only with the AFPh shot", ASLRB A7.25). In the AFPh its shot turns the CA (Case A), takes no Case B (C5.2), keeps its ROF, and may then use Intensive Fire (C5.6).',
    build(f) {
      vehicleSetup(f, vehicleForts(f), { 'ru.228c': 'uO6' }, { 'ge.pzivf2': 'uU6' }, { gunCa: 3 });
      f.until('PFPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'follow-up-left',
    scenarioId: 'asl-testbed',
    title: 'First Fire follow-up: a squad left broken behind its stack (A7.83, A8.14)',
    description:
      'German Turn 1 Movement Phase. Both 4-4-7 stand in S6, in sight of the Russians in P3, P5 and N7. Move them together through the Open Ground toward Q6: if Russian First Fire breaks one, it may be fired on again where it is while its stackmate is there, with FFNAM and FFMO (ASLRB A8.14); once the other moves on, the broken squad\'s MPh is over and it is no longer a target ("a broken unit\'s MPh ends as soon as another unit moves", A7.83).',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, {}, [], { 'ge.447#1': 'uS6', 'ge.447#2': 'uS6' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'follow-up-assault',
    scenarioId: 'asl-testbed',
    title: 'First Fire follow-up: broken while Assault Moving (A4.61, A8.14)',
    description:
      'German Turn 1 Movement Phase. Both 4-4-7 stand in S6. Start them with Assault Movement into R6: a squad that breaks "is no longer using Assault Movement" (ASLRB A4.61, A8.14), so a further Russian attack there gives it -1 FFNAM on its own, while its unbroken stackmate takes none.',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, {}, [], { 'ge.447#1': 'uS6', 'ge.447#2': 'uS6' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'follow-up-lapse',
    scenarioId: 'asl-testbed',
    title: 'First Fire follow-up: shots not taken lapse (A8.3, A8.14)',
    description:
      'German Turn 1 Movement Phase. The 4-6-7 in T4 has dropped its MMG in the woods; the Russian 4-5-8 with the MMG and the 9-1 stand in P5, in sight of T4. Move the 4-4-7 from S5 into T4 (2 MF) and let the Russian pass; then Recover the MMG (1 MF): the Russian MMG may now fire once at it, even if it keeps its ROF ("1 time (based on single MP expended in the last action)", Q&A to A8.1, A8.14 & C6.17; ASLRB A8.3). The chances at the 2-MF entry are gone.',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.458#1': 'uP5', 'ru.L91': 'uP5' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.act({ type: 'move.drop', sw: f.sw('ge', 'ge.MMG') });
    },
  },
  {
    id: 'spray-prep',
    scenarioId: 'asl-testbed',
    title: 'Spraying Fire: one DR, two Locations (A9.5)',
    description:
      'German Turn 1 Prep Fire Phase. The 4-6-7 with the LMG in S5 sees the Russian 4-2-6 in the P5 wooden building and the 4-4-7 in P6, Open Ground: two Locations sharing a hexside, three hexes off. Pick P5 as the target, then "Spraying Fire (A9.5)" and P6: the group fires at each with half its FP (always Area Fire), P5 with its building TEM, P6 without, one Original DR for both; the LMG breaks down or keeps its ROF once (ASLRB A9.5, A7.34: the 4-6-7\'s Range is underlined). The 8-1 may direct it: his DRM counts in both.',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#3': 'uP6' });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'spray-long',
    scenarioId: 'asl-testbed',
    title: 'Spraying Fire: a squad at Long Range (A7.34)',
    description:
      'Russian Turn 1 Prep Fire Phase. The 5-2-7 in P3 sprays the 8-3-8 in the R3 wooden building (two hexes, its Normal Range) and the 5-4-8 in the S3 woods (three hexes, beyond Normal Range): ½ for Spraying Fire at both, ½ again at S3 as Long Range Fire, each with its own TEM (ASLRB A7.34 and its EX). Squad Spraying Fire reaches three hexes at most.',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, {}, [], { 'ge.548': 'uS3' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.838')], ['uS3', 'uR3']);
      f.until('PFPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'spray-afph',
    scenarioId: 'asl-testbed',
    title: 'Spraying Fire in the AFPh: Assault Fire (A7.36)',
    description:
      'German Turn 1 Advancing Fire Phase. The 5-4-8 moved into the R3 wooden building; the Russian 5-2-7 holds P3 and a 4-4-7 the P4 orchard, both two hexes off. Its spray at both is halved for the AFPh and again for Spraying Fire, then +1 Assault Fire at each (within Normal Range only): 5 × ½ × ½ + 1 = 2¼, FRU 3 FP per Location (ASLRB A7.36; Q&A to A7.34 & A7.36).',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#3': 'uP4' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.548')], ['uS3', 'uR3']);
      f.until('AFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'spray-dff',
    scenarioId: 'asl-testbed',
    title: 'Spraying Fire in the MPh: Residual FP in both Locations (A9.52, A8.24)',
    description:
      'Russian Turn 1 Movement Phase. The Russian 4-4-7 in O6 walks into P6, Open Ground beside the P5 wooden building, where the 4-2-6 sits still. The German 4-6-7 with the LMG, the 4-4-7 and the 8-1 in S5 may spray P6 and P5: only the mover is attacked (FFNAM, FFMO); P5 is attacked at half the FP again and its only effect is Residual FP (ASLRB A9.52). Each Location gets its own Residual FP counter, gone when the MPh ends (A8.24, A8.2). Spraying two Locations without the moving unit is refused.',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#3': 'uO6' });
      f.until('MPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'spray-mixed',
    scenarioId: 'asl-testbed',
    title: 'Spraying Fire: the LMG alone, the squad left out (A7.55, A9.52)',
    description:
      'Russian Turn 1 Prep Fire Phase. The Russian 4-4-7 with the LMG stands in P5; the Germans hold S5 and S6, three hexes off. The 4-4-7 cannot spray (no underlined Range, ASLRB A7.34): its LMG sprays S5 and S6 alone. The squad\'s own FP may then not attack either Location this phase: units of one Location attacking the same target form one Fire Group (A7.55; Q&A to A7.55 & A9.52).',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#2': 'uP5' }, [], { 'ge.447#2': 'uS6' });
      f.until('PFPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'spray-final',
    scenarioId: 'asl-testbed',
    title: 'Spraying Fire in Final Fire: both hexes adjacent (A9.52)',
    description:
      'Russian Turn 1 Defensive Fire Phase. In the MPh the German 4-6-7 in S5, directed by the 8-1, fired at the 4-2-6 entering R5 and is marked First Fire; the 5-2-7 came to R4 and the 4-4-7 to Q5. In Final Fire a unit marked First Fire may spray only if both hexes are adjacent to it (ASLRB A9.52): R5 and R4, yes; R5 and Q5, no (the entry says why).',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#3': 'uP5' });
      f.until('MPh', { turn: 1, attacker: 'ru' });
      f.act({ type: 'move.start', units: [f.unit('ru', 'ru.426')] });
      f.act({ type: 'move.step', to: 'uQ5' });
      f.settle('ru');
      f.act({ type: 'move.step', to: 'uR5' });
      f.act({ type: 'defFire', decl: { units: [f.unit('ge', 'ge.467', 3)], sw: [], target: 'uR5', directors: [f.unit('ge', 'ge.L80')] } });
      f.settle('ru');
      if (f.engine.legalActions(f.state, 'ru').some((a) => a.type === 'move.end')) f.act({ type: 'move.end' });
      f.settle('ru');
      f.move([f.unit('ru', 'ru.527')], ['uQ4', 'uR4']);
      f.move([f.unit('ru', 'ru.447', 3)], ['uQ5']);
      f.until('DFPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'spray-levels',
    scenarioId: 'asl-testbed',
    title: 'Spraying Fire at two levels of one house (A9.5)',
    description:
      'German Turn 1 Prep Fire Phase. The Russian 4-4-7 holds the ground level of the N7 stone house and the 4-2-6 its level 1. The German MMG in T4 may spray both: two Locations of one building hex within one level of each other (ASLRB A9.5), each with its own TEM. A level 1 Location and the ground of the hex next door share a hexside and may be sprayed together too.',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.426#2': 'uN7:1' });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'spray-pillbox',
    scenarioId: 'asl-testbed-pillbox',
    title: 'Spraying Fire at a pillbox and its hex (B30.34)',
    description:
      'German Turn 1 Prep Fire Phase on the pillbox test bed. The Russian 4-5-8 is in the P6 pillbox and a 4-4-7 outside it in P6. The German MMG in T5, in the pillbox\'s Covered Arc, may spray the pillbox and the rest of its hex: an attack on a pillbox "cannot affect another Location in that hex [EXC: Spraying Fire]" (ASLRB B30.34). Each Location takes its own TEM: the pillbox its CA DM, the Open Ground none. In the MPh such a spray would leave Residual FP outside the pillbox only (A8.22).',
    build(f) {
      pillboxSetup(f, pillboxForts(), { 'ru.458#2': 'uP6:pb', 'ru.447#3': 'uP6' }, { 'ge.467#2': 'uT5' });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'spray-ife',
    scenarioId: 'asl-testbed-vehicles',
    title: 'Spraying Fire by IFE at a Crew Exposed tank (A9.51, C2.29)',
    description:
      'German Turn 2 Prep Fire Phase on the vehicle test bed. The Russian T-34 M41 stands Crew Exposed in O6, a 4-4-7 in O7. The PSW 234/1 in U7 may spray both with its 20mm IFE (ASLRB C2.29: IFE may use Spraying Fire, alone): no effect on the AFV itself, but its CE crew is attacked as by Small Arms with the +2 CE DRM (A9.51); the 4-4-7 takes the other attack.',
    build(f) {
      vehicleSetup(f, vehicleForts(f), { 'ru.T34M41': 'uO6', 'ru.447#3': 'uO7' });
      f.until('MPh', { turn: 1, attacker: 'ru' });
      f.act({ type: 'vmove.ce', vehicle: f.unit('ru', 'ru.T34M41'), ce: true });
      f.until('PFPh', { turn: 2, attacker: 'ge' });
    },
  },
  // ---------------------------------------------------------------- MG rules (ASLRB A9.12, A9.21, A9.22-A9.223, A9.4, A9.61, A9.73, A9.8)
  {
    id: 'fire-lane',
    scenarioId: 'asl-testbed',
    title: 'Fire Lane: declare and place (A9.22)',
    description:
      'German Turn 1 Movement Phase. The Russian 4-4-7 with the HMG holds the P7 building; the German 4-4-7s stand in S6 and T6. Move the S6 squad to R6: Q7, R6, S6 and T5 are one Hex Grain from P7 across Open Ground. The Russian marks the P7 stack to fire, picks "Fire + Fire Lane (HMG)" on the wheel of the moving stack, and after the dice places the lane on the map on that grain in or beyond R6 (the T5 counter puts 4 FP in R6, S6 and T5 and 8 FP in the ADJACENT Q7: one IFT column left of the HMG\'s 6 FP, ASLRB A9.22, A7.371 EX). The HMG is marked First Fire whatever its ROF dr. Then move the T6 squad into the lane: it is attacked there as by Residual FP, before any First Fire.',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#1': 'uP7' }, [], { 'ge.447#1': 'uS6', 'ge.447#2': 'uT6' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'fire-lane-alt',
    scenarioId: 'asl-testbed',
    title: 'Fire Lane: an Alternate Hex Grain and its Snap Shot (A9.221)',
    description:
      'German Turn 1 Movement Phase. The Russian HMG in P7 looks up the Alternate Hex Grain P6, Q6, Q5, R4, R3, S3 (a hexspine line). Move one German 4-4-7 from S4 to R4 and lay the lane from it, naming the left side and placing the counter in S3 (a hex whose hexspine points back to the MG). Then move the other S4 squad into R3: it crosses the S4-R3 hexside along the lane\'s line of fire, so the Russian First Fire prompt offers "Snap Shot" (the lane\'s FP, not halved, no TEM, FFNAM or FFMO) or "In-hex attack" (with R3\'s building TEM); passing takes the in-hex attack (ASLRB A9.221).',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#1': 'uP7' }, [], { 'ge.447#1': 'uS4', 'ge.447#2': 'uS4' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'fire-lane-two-mg',
    scenarioId: 'asl-testbed',
    title: 'Fire Lane: one MG may lay one, the other may not (A9.22)',
    description:
      'German Turn 1 Movement Phase. Two Russian 4-4-7s hold the P7 building, one with the HMG, one with the LMG; a German 4-4-7 stands in X7. Move it to W7, seven hexes off along an Alternate Hex Grain from P7 across open ground. Mark the P7 stack to fire and open the wheel on W7: beside "Fire at this hex", "Fire + Fire Lane (HMG)" is offered (W7 is within its Normal Range of 12) and "Fire + Fire Lane (LMG)" is greyed: W7 is beyond the LMG\'s Normal Range of 6, and a Fire Lane is declared only with fire within it (ASLRB A9.22).',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#1': 'uP7', 'ru.447#2': 'uP7' }, [], { 'ge.447#1': 'uX7' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'fire-lane-cancel',
    scenarioId: 'asl-testbed',
    title: 'Fire Lane: in place, then cancelled (A9.223)',
    description:
      'German Turn 1 Movement Phase with Fire Lane A already laid from the Russian HMG in P7 along Q7, R6, S6 to T5 (4 FP, 8 FP in Q7), after its First Fire at the 4-4-7 that moved to R6. The HMG fires no more this MPh and its squad may not use Subsequent First Fire, though it may still First Fire its own FP (ASLRB A9.22; Q&A to A9.223). Move the T6 4-4-7 through S6: the lane attacks it there; an Original DR of 12 malfunctions the HMG and the lane fades with a log line. Ending the MPh removes it as well.',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#1': 'uP7' }, [], { 'ge.447#1': 'uS6', 'ge.447#2': 'uT6' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      const g = f.unit('ge', 'ge.447', 1);
      f.act({ type: 'move.start', units: [g] });
      f.act({ type: 'move.step', to: 'uR6' });
      f.act({ type: 'defFire', decl: { units: [], sw: [f.sw('ru', 'ru.HMG')], target: 'uR6', fireLane: [f.sw('ru', 'ru.HMG')] } });
      f.act({ type: 'fireLane.place', mg: f.sw('ru', 'ru.HMG'), grain: 'hex', to: 'uT5' });
      f.settle('ge');
      if (legalNow(f, 'move.end')) f.act({ type: 'move.end' });
      f.settle('ge');
    },
  },
  {
    id: 'spray-lane',
    scenarioId: 'asl-testbed',
    title: 'Fire Lane: laid by a spraying MG (A9.22, A9.5)',
    description:
      'German Turn 1 Movement Phase. The Russian 4-4-7 with the HMG holds the P7 building; the German 4-4-7s stand in S6 and T6. Move the S6 squad to R6. Mark the HMG alone to fire and open the wheel on R6: under Spraying Fire, "Spray R6 and R5 + Fire Lane (HMG)" sprays both Locations with one DR (each at half FP, Area Fire; R5, which holds no moving unit, only takes Residual FP: ASLRB A9.5, A9.52) and declares a lane. After the dice the lane is placed on the map along the Hex Grain through R6, the Location of the moving unit: the placement hex must contain a target unit, so no grain through R5 alone is offered (Q&A to A8.15, A9.22 & A9.5). Its FP is the full HMG\'s (4 FP, 8 in the ADJACENT Q7), not the spray\'s halves. Then move the T6 squad into the lane; end the MPh and the lane goes; next Player Turn the HMG fires and moves as usual.',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#1': 'uP7' }, [], { 'ge.447#1': 'uS6', 'ge.447#2': 'uT6' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'lanes-crossing',
    scenarioId: 'asl-testbed',
    title: 'Fire Lanes crossing: the firer orders their attacks (A9.222)',
    description:
      'German Turn 1 Movement Phase with two Fire Lanes in place, each laid with a leader directing (no Cowering): A from the Russian HMG in P7 along Q7, R6, S6 to T5, after its First Fire at the 4-4-7 that moved to R6; B from the MMG in N3 along O4, P4, Q5, R5, S6 to T6, after its First Fire at the 4-4-7 that moved from S5 to R5. They cross in S6. Move the S5 stack into S6: neither lane attacks yet; the Russian is asked to order them, the two lanes lit on the map with a lettered handle on S6 pointing back along each; he clicks the lane to attack first and the other follows (ASLRB A9.222: "in an order chosen by the firer, unless the first eliminates all targets"). The German seat sees "Fire Lanes: Russian choosing the order". Entering T5 or T6 instead, one lane attacks at once with no question. (An Original DR of 12, or 11 for the MMG, malfunctions the MG instead of laying its lane: then lay it again with the other.)',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#1': 'uP7', 'ru.L91': 'uP7', 'ru.458#1': 'uN3', 'ru.L70': 'uN3' }, [], { 'ge.447#1': 'uS6', 'ge.447#2': 'uS5' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      const lay = (mover: PieceId, to: string, mg: PieceId, leader: PieceId, end: string) => {
        f.act({ type: 'move.start', units: [mover] });
        f.act({ type: 'move.step', to });
        f.act({ type: 'defFire', decl: { units: [], sw: [mg], target: to, fireLane: [mg], directors: [leader] } });
        // The placement waits on whatever the shot's dice set off first (a Morale Check, a ROF answer).
        for (let guard = 0; guard < 50 && !f.state.result; guard++) {
          const d = f.engine.currentDecision(f.state);
          if (!d || (d.owner === 'ge' && d.kind !== 'asl.cz.window')) break;
          if (d.kind === 'fireLane') {
            const places = f.engine.legalActions(f.state, 'ru').filter((x) => x.type === 'fireLane.place');
            const pick = places.find((x) => x['to'] === end) ?? places[0]!;
            f.act({ type: 'fireLane.place', mg: pick['mg'], grain: pick['grain'], to: pick['to'] });
          } else f.pass();
        }
        if (legalNow(f, 'move.end')) f.act({ type: 'move.end' });
        f.settle('ge');
      };
      // The ids first: the first shot may eliminate its target.
      const [a, b] = [f.unit('ge', 'ge.447', 1), f.unit('ge', 'ge.447', 2)];
      const [hmg, mmg, l91, l70] = [f.sw('ru', 'ru.HMG'), f.sw('ru', 'ru.MMG'), f.unit('ru', 'ru.L91'), f.unit('ru', 'ru.L70')];
      lay(a, 'uR6', hmg, l91, 'uT5');
      lay(b, 'uR5', mmg, l70, 'uT6');
    },
  },
  {
    id: 'field-of-fire',
    scenarioId: 'asl-testbed',
    title: 'Field of Fire: a MMG in a building keeps to its arc (A9.21)',
    description:
      'Russian Turn 1 Prep Fire Phase. The Russian 4-5-8 with the MMG is in the P7 building; German 4-4-7s stand in S6 and S8. Fire the MMG at S6: if it keeps its ROF it may fire again this phase, but only inside the Covered Arc of that shot (its own Location always counts); the S8 entry on the wheel is greyed "outside the MMG\'s Covered Arc (A9.21)". The arc goes when the phase ends, unless its squad is pinned, when it lasts to the end of the DFPh.',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.458#1': 'uP7' }, [], { 'ge.447#1': 'uS6', 'ge.447#2': 'uS8' });
      f.until('PFPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'mg-long-range',
    scenarioId: 'asl-testbed',
    title: 'MG fire beyond 16 hexes needs a leader (A9.4)',
    description:
      'German Turn 1 Prep Fire Phase. The 4-6-7 with the HMG and the 9-2 stand in Y9; a Russian 4-4-7 is in H9, 17 hexes off. Undirected, the HMG may not fire at it ("beyond 16 hexes: a leader must direct it", ASLRB A9.4; SK1 4.1). Directed by the 9-2 it fires 7 × ½ Long Range, and against the unbroken Infantry ×½ again as Area Fire ("treated as concealed").',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#3': 'uH9' }, [], { 'ge.467#1': 'uY9', 'ge.L92': 'uY9' }, {}, ['ru.447#3']);
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'two-smc-mg',
    scenarioId: 'asl-testbed',
    title: 'Two SMC fire one MG at full FP (A9.12)',
    description:
      'German Turn 1 Prep Fire Phase. The 9-2 holds the MMG with the 8-0 beside him in S6; a Russian 4-4-7 is in the P7 building. Alone the 9-2 fires it as Area Fire (½ FP). With the 8-0 named to fire it with him (the wheel entry "Fire the MMG with 9-2 and 8-0 (full FP)" on the target) it fires at full FP, and the 8-0 has used his SW for the phase: he directs nothing else in it (ASLRB A9.12; SK1 4.0, 4.1). Next Player Turn both lead again.',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#3': 'uP7' }, [], { 'ge.L92': 'uS6', 'ge.L80': 'uS6', 'ge.467#2': 'uS6' }, { sw: (b) => ({ [b.sw('ge', 'ge.MMG')]: b.unit('ge', 'ge.L92') }) });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'mg-to-kill',
    scenarioId: 'asl-testbed-vehicles',
    title: 'A MG To Kill shot at a T-34 (A9.61)',
    description:
      'German Turn 2 Prep Fire Phase on the vehicle test bed. The T-34 M41 stands Crew Exposed in O6; the 4-6-7 with the MMG is in S6, four hexes off. "Fire MMG at a vehicle": a To Hit DR on the Vehicle Target Type with the black numbers, then the AP To Kill Table; a kill below half the Final Kill Number leaves a burning wreck, an equal DR Stuns it, and a hit that does neither attacks the CE crew Collaterally (ASLRB A9.61, A9.611).',
    build(f) {
      vehicleSetup(f, vehicleForts(f), { 'ru.T34M41': 'uO6' }, { 'ge.467#2': 'uS6' });
      f.until('MPh', { turn: 1, attacker: 'ru' });
      f.act({ type: 'vmove.ce', vehicle: f.unit('ru', 'ru.T34M41'), ce: true });
      f.until('PFPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'dm-mmg',
    scenarioId: 'asl-testbed',
    title: 'A dismantled German MMG fires as a LMG (A9.8)',
    description:
      'German Turn 1 Prep Fire Phase. The 4-6-7 in S6 set up with its MMG dismantled (the setup option, ASLRB A9.8): 2 PP instead of 3, it cannot fire as a MMG but a German dm MMG fires as a German LMG (3-8), also in the AFPh after moving (A4.41 EXC). "Assemble MMG (A9.8)" puts it back together as a use of the SW with all its ROF (no fire with it this phase; the squad has used a SW).',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, {}, [], { 'ge.467#2': 'uS6' }, { extra: (b) => ({ dm: [b.sw('ge', 'ge.MMG')] }) });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'dm-mortar',
    scenarioId: 'asl-testbed-vehicles',
    title: 'The 81mm mortar dismantled and carried (A9.8, C9.2, B27.1)',
    description:
      'German Turn 1 Prep Fire Phase on the vehicle test bed. The 2-2-8 crew mans the 81mm mortar in T5. "Dismantle 81mm MTR (A9.8)" makes it a five PP SW the crew carries (no Gun movement, no manhandling, C9.2); dismantled it may not fire, and only dismantled may it be carried into or out of a foxhole (ASLRB B27.1). The conversion is a SW use: the crew may not move this Player Turn.',
    build(f) {
      vehicleSetup(f, vehicleForts(f), {}, { 'ge.228c': 'uT5' });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'sw-malfunction',
    scenarioId: 'asl-testbed',
    title: 'Deliberate malfunction and destruction (A9.73)',
    description:
      'German Turn 1 Defensive Fire Phase. The Russian 4-4-7 with the LMG in P7 fired First Fire at the German 4-4-7 now in Q7 beside it. In the DFPh a unit marked First Fire could still fire at an adjacent unit, so it may "Malfunction LMG (A9.73)" or destroy it; were no enemy unit adjacent it could do neither (ASLRB A8.4; official Q&A to A9.73). A deliberate malfunction is no SW use: the squad keeps its own FP.',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#2': 'uP7' }, [], { 'ge.447#1': 'uS7' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      const g = f.unit('ge', 'ge.447', 1);
      f.act({ type: 'move.start', units: [g] });
      f.act({ type: 'move.step', to: 'uR7' });
      f.settle('ge');
      f.act({ type: 'move.step', to: 'uQ7' });
      f.act({ type: 'defFire', decl: { units: [f.unit('ru', 'ru.447', 2)], sw: [f.sw('ru', 'ru.LMG')], target: 'uQ7' } });
      f.settle('ge');
      if (legalNow(f, 'move.end')) f.act({ type: 'move.end' });
      f.settle('ge');
      f.until('DFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'encircle-fire',
    scenarioId: 'asl-testbed',
    title: 'Encirclement: two attacks through opposite hexsides (A7.7)',
    description:
      'German Turn 2 Prep Fire Phase. A Russian 4-5-8 and the 9-1 hold the P5 wooden building; German 4-4-7s stand in P4 (its top hexside) and P6 (its bottom hexside), the 5-4-8 in Q5 (its upper right hexside). Fire P4 at P5, then P6 at P5: the second attack enters through the opposite hexside and, able to inflict at least a NMC, seals the Encirclement before its results apply: the Encircled counter goes on P5 with a log line naming the hexsides, and the 4-5-8 and 9-1 check one Morale lower (ASLRB A7.7). Fire at another hex between the two and the chain ends ("consecutively").',
    build(f) {
      encircleSetup(f);
      f.until('PFPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'encircle-vertex',
    scenarioId: 'asl-testbed',
    title: 'Encirclement: a hexspine and the hexsides beside the opposite vertex (the A7.7 EX)',
    description:
      'German Turn 2 Prep Fire Phase. A Russian 4-4-7 in P6; German 4-4-7s in O5 (its LOS enters along the O6-P5 hexspine), Q7 (the 5-4-8: the lower right hexside) and P7 (the bottom hexside). Fire O5 at P6, then Q7: not yet (one hexside beside the opposite vertex is not enough); then P7: Encircled (ASLRB A7.7 EX: "through both the S4-T3 and T4-T3 hexsides").',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#3': 'uP6', 'ru.426#1': 'uL6' }, [], { 'ge.447#1': 'uS4', 'ge.447#2': 'uS7', 'ge.548': 'uS6' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.447', 1)], ['uR4', 'uQ4', 'uP4', 'uO5']);
      f.move([f.unit('ge', 'ge.447', 2)], ['uR7', 'uQ7', 'uP7']);
      f.move([f.unit('ge', 'ge.548')], ['uR6', 'uQ7']);
      f.until('PFPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'encircle-move',
    scenarioId: 'asl-testbed',
    title: 'Encirclement: the Encircled unit\'s next Player Turn (A7.7)',
    description:
      'Russian Turn 2 Prep Fire Phase, after the German Prep Fire Encircled the 4-5-8 and 9-1 in P5 from P4 and P6 (unless the dice broke them first). Their Prep Fire at P4 or P6 takes "+1 Encircled firer"; in the MPh the first hex it enters costs double (an open hex: 2 MF); once it has left, the counter comes off with a log line, and it fires and moves normally again. Staying, it keeps the counter into the German Player Turn.',
    build(f) {
      encircleSetup(f);
      f.until('PFPh', { turn: 2, attacker: 'ge' });
      const target = f.unit('ru', 'ru.458', 2);
      for (const g of [1, 2]) if (f.state.pieces[target]?.loc.kind === 'hex') f.act({ type: 'fire', decl: { units: [f.unit('ge', 'ge.447', g)], sw: [], target: 'uP5' } });
      f.until('PFPh', { turn: 2, attacker: 'ru' });
    },
  },
  {
    id: 'encircle-upper',
    scenarioId: 'asl-testbed',
    title: 'Encirclement: an upper level with no way down (A7.72)',
    description:
      'German Turn 1 Movement Phase. The Russian 5-2-7 holds level 1 of P3 in the P2-P3 Two Story House; a German 4-4-7 has taken the ground of P2. Move the 4-4-7 in S4 to P3 (R4, Q4, P3): as it enters, no path down the stairs is free of an armed, unbroken, unconcealed German, so the 5-2-7 is Encircled at once, in the MPh (ASLRB A7.72; Q&A [K33]): the Upper Level Encirc counter and a log line. Break or move one of the Germans away and the counter comes off the instant a path opens.',
    build(f) {
      testbedSetupWith(f, ['uK4', 'uK4:1', 'uK5', 'uK5:1'], { 'ru.527': 'uP3:1' }, [], { 'ge.447#1': 'uS2', 'ge.447#2': 'uS4' }, {}, ['ru.527']);
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.447', 1)], ['uR2', 'uQ2', 'uP2']);
    },
  },
  {
    id: 'cower-select',
    scenarioId: 'asl-testbed',
    title: 'Cowering: Random Selection of the unit marked (A7.9)',
    description:
      'German Turn 1 Prep Fire Phase. Two German 4-6-7s in S5, one with the MMG and one with the LMG, three hexes from the Russian 4-2-6 in P5. Fire both squads and the MMG at P5. On Original doubles the attack cowers one column (the Conscript is the target; no German is immune): Random Selection picks the squad marked, with all its SW (ties both); the other squad\'s MMG keeps its ROF by the colored dr and may fire again (ASLRB A7.9). The Starter Kit would mark every firer.',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, {}, [], { 'ge.467#1': 'uT5', 'ge.467#2': 'uS5', 'ge.467#3': 'uS5', 'ge.447#1': 'uT6' });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'fpf-two-mg',
    scenarioId: 'asl-testbed',
    title: 'FPF: a squad with two MG fires both and not its own FP (A8.31, A7.353)',
    description:
      'Russian Turn 1 Movement Phase. The German 4-6-7 that walked to Q7 holds the MMG and the LMG. It fired First Fire and Subsequent First Fire at Russians that entered P8 and P6 (as the dice allowed) until the squad and both MG wear Final Fire. Move the 4-4-7 in P9 through Q9 into Q8, beside Q7 (P8 may hold Residual FP): FPF must fire both MG and leaves the squad\'s own FP out (full SW capability negates it, ASLRB A7.353); a declaration that leaves a usable MG out is greyed on the wheel with the reason (A8.31).',
    build(f) {
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#2': 'uO8', 'ru.458#2': 'uP7', 'ru.527': 'uP7', 'ru.447#3': 'uP9' }, [], { 'ge.467#2': 'uS7' }, { sw: (b) => ({ [b.sw('ge', 'ge.LMG')]: b.unit('ge', 'ge.467', 2) }) });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.467', 2)], ['uR7', 'uQ7']);
      f.until('MPh', { turn: 1, attacker: 'ru' });
      const g = f.unit('ge', 'ge.467', 2);
      const [mmg, lmg] = [f.sw('ge', 'ge.MMG'), f.sw('ge', 'ge.LMG')];
      const final = () => [g, mmg, lmg].every((id) => f.state.pieces[id]?.tags['fire'] === 'final');
      // Fired on until the squad and both MG wear Final Fire, by whatever the dice leave possible.
      const tries: [PieceId, HexId][] = [[f.unit('ru', 'ru.447', 2), 'uP8'], [f.unit('ru', 'ru.458', 2), 'uP6'], [f.unit('ru', 'ru.527'), 'uP6']];
      for (const [r, to] of tries) {
        if (final()) break;
        defendOnce(f, r, to, [{ units: [], sw: [mmg, lmg] }, { units: [g], sw: [mmg] }, { units: [g], sw: [lmg] }, { units: [g], sw: [] }, { units: [], sw: [mmg] }, { units: [], sw: [lmg] }]);
      }
    },
  },
  {
    id: 'cower-british',
    scenarioId: 'asl-testbed-british',
    title: 'Cowering: British Elite and 1st Line units are immune (A25.45)',
    description:
      'British Turn 1 Prep Fire Phase. The British 4-5-8 (Elite) and 4-4-7 (2nd Line) in the P5 building and the 2-2-8 crew with its Gun and the Green 4-3-6 in the P4 orchard stand three hexes from the German 4-4-7 in S5. Fire the three together: on Original doubles the Fire Group cowers because of the 4-4-7 alone, and only the 4-4-7 is marked (ASLRB A7.9, A25.45, A1.123); fire the 4-5-8 and the crew without it and doubles do nothing. Add the Green 4-3-6 and a cower shifts two columns (A19.33).',
    build(f) {
      britishSetup(f, { 'br.458': 'uP5', 'br.447#1': 'uP5', 'br.228c': 'uP4', 'br.436': 'uP4' }, { 'ge.447#1': 'uS5', 'ge.467#3': 'uT6', 'ge.L80': 'uT6' });
      f.until('PFPh', { turn: 1, attacker: 'br' });
    },
  },
  {
    id: 'fpf-hs',
    scenarioId: 'asl-testbed-british',
    title: 'FPF: a half-squad fires its LMG alone (A8.31, A7.353)',
    description:
      'British Turn 1 Movement Phase. The German 2-4-7 in S6 fired its LMG at the British units that walked up to R6 and R5 (First Fire, then Subsequent First Fire, as the dice allowed) until the HS and the LMG wear Final Fire. Move the British 4-5-7 in P7 through Q7 and R7 into S7, beside S6: FPF must fire the LMG, and the HS adds no FP of its own (official Q&A to A7.353 and A8.31: "it must use its LMG and cannot use its inherent FP"); the NMC is taken on the Original DR.',
    build(f) {
      britishSetup(f, { 'br.457#1': 'uP6', 'br.447#2': 'uP5', 'br.447#1': 'uP6', 'br.436': 'uP4', 'br.457#2': 'uP7' }, { 'ge.247h': 'uS6' });
      f.until('MPh', { turn: 1, attacker: 'br' });
      const hs = f.unit('ge', 'ge.247h');
      const lmg = Object.values(f.state.pieces).find((p) => p.loc.kind === 'held' && p.loc.by === hs)!.id;
      const final = () => f.state.pieces[hs]?.tags['fire'] === 'final' && f.state.pieces[lmg]?.tags['fire'] === 'final';
      // Fired on until the HS and its LMG wear Final Fire (a LMG that keeps ROF stays unmarked: another mover is needed).
      const tries: [PieceId, HexId[]][] = [[f.unit('br', 'br.457', 1), ['uQ6', 'uR6']], [f.unit('br', 'br.447', 2), ['uQ5', 'uR5']], [f.unit('br', 'br.447', 1), ['uQ6', 'uR6']], [f.unit('br', 'br.436'), ['uQ5', 'uR5']]];
      for (const [b, path] of tries) {
        if (final()) break;
        if (f.state.pieces[b]?.loc.kind !== 'hex') continue;
        defendOnce(f, b, path, [{ units: [], sw: [lmg] }, { units: [hs], sw: [] }]);
      }
    },
  },
  {
    id: 'vol-break',
    scenarioId: 'asl-testbed-morale',
    title: 'Voluntary Break: the step at the start of the RtPh (A10.41)',
    description:
      "Russian Turn 1 Rout Phase, the Voluntary Break step. The Russian 4-4-7 in the P5 wooden building has the German 4-6-7 in S5 three hexes off in its LOS: its wheel offers 'Break voluntarily' (it breaks, DM, and may rout to the nearest woods or building). The 4-2-6 in C2 is out of every German's Normal Range: its entry is greyed with the reason. End the step from the HUD to go on to the routs.",
    build(f) {
      moraleSetup(f, { 'ru.447#3': 'uP5', 'ru.426#1': 'uC2' }, { 'ge.467#3': 'uS5' });
      f.until('RtPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'disrupted',
    scenarioId: 'asl-testbed-morale',
    title: 'Disruption: no Self-Rally, a leader rallies it (A19.12)',
    description:
      'Russian Turn 1 Rally Phase. In the German Prep Fire Phase the Germans in S4, S5 and S6 fired at the two Russian 4-2-6 and the 6+1 in the P5 wooden building, stack by stack, until a Russian unit was Disrupted (ELR 1; the 4-2-6 and the 6+1 end their Replacement chains) or the Germans had all fired: the dice decide. A Disrupted unit wears VASL\'s Disrupt counter; its Self-Rally entry is greyed with the reason, and a Good Order leader in its Location may rally it, which ends the Disruption.',
    build(f) {
      moraleSetup(f, { 'ru.426#1': 'uP5', 'ru.426#2': 'uP5', 'ru.L61': 'uP5' }, { 'ge.838': 'uS4', 'ge.L92': 'uS5', 'ge.467#1': 'uS5', 'ge.467#2': 'uS5', 'ge.548': 'uS6', 'ge.467#3': 'uS6' });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
      const disrupted = () => Object.values(f.state.pieces).some((p) => p.side === 'ru' && p.loc.kind === 'hex' && p.tags['disrupted'] === true);
      const shots: { units: PieceId[]; sw: PieceId[]; directors?: PieceId[] }[] = [
        { units: [f.unit('ge', 'ge.467', 1), f.unit('ge', 'ge.467', 2)], sw: [], directors: [f.unit('ge', 'ge.L92')] },
        { units: [f.unit('ge', 'ge.838')], sw: [] },
        { units: [f.unit('ge', 'ge.548'), f.unit('ge', 'ge.467', 3)], sw: [] },
      ];
      for (const decl of shots) {
        if (disrupted() || !Object.values(f.state.pieces).some((p) => p.side === 'ru' && p.loc.kind === 'hex' && (p.loc as { hex: string }).hex === 'uP5')) break;
        const full = { ...decl, target: 'uP5' };
        if (f.engine.validate(f.state, { type: 'fire', decl: full, side: 'ge', decisionId: f.decision.id } as Action)) continue;
        f.act({ type: 'fire', decl: full });
        f.settle('ge');
      }
      f.until('RPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'underscored',
    scenarioId: 'asl-testbed-morale',
    title: 'Underscored Morale: ELR 5 and two broken HS (A1.23, A19.13)',
    description:
      'Russian Turn 1 Prep Fire Phase. The German 8-3-8 (underscored Morale: ELR 5, though the side has ELR 1) stands in the Open Ground of S6, three hexes from the Russian 9-1 with the 4-5-8 and its MMG and the 4-4-7 and its HMG in the P5 wooden building. Fire at it: a MC failed by more than 5 Replaces it by its two broken 3-3-8 HS; failed by less, it is only broken. The dice decide.',
    build(f) {
      moraleSetup(f, { 'ru.L91': 'uP5', 'ru.458#1': 'uP5', 'ru.447#1': 'uP5' }, { 'ge.838': 'uS6' });
      f.until('PFPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'fanatic',
    scenarioId: 'asl-testbed-morale',
    title: 'Fanatic: Morale +1, no Cowering (A10.8)',
    description:
      'Russian Turn 1 Prep Fire Phase. The two Fanatic Russian 4-5-8 (VASL\'s Fanatic counter; Morale 9 in the stack card) and a 4-4-7 that is not stand in the P5 wooden building, three hexes from the German 4-4-7 in S5. Fire them together: on Original doubles the Fire Group cowers because of the 4-4-7 alone, and only it is marked (A7.9); fire the 4-5-8s alone and doubles do nothing.',
    build(f) {
      moraleSetup(f, { 'ru.458#1': 'uP5', 'ru.458#2': 'uP5', 'ru.447#3': 'uP5' }, { 'ge.447#1': 'uS5' });
      f.until('PFPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'ammo-shortage',
    scenarioId: 'asl-testbed-morale',
    title: 'Ammunition Shortage: B# one lower, an Original 12 Replaces a firer (A19.131)',
    description:
      "German Turn 1 Prep Fire Phase. The Germans suffer Ammunition Shortage (the HUD says so). The 4-6-7 with the LMG and the 4-6-7 with the MMG in S5 face the Russian 4-4-7 in the P5 wooden building: the fire panel gives both MG a B# of 11 (12, one lower). An Original 12 removes a MG that malfunctions at its printed B# (A.11), then Replaces one of the firing squads (Random Selection) by a 4-4-7.",
    build(f) {
      moraleSetup(f, { 'ru.447#3': 'uP5' }, { 'ge.467#2': 'uS5', 'ge.467#3': 'uS5' });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'ammo-lane',
    scenarioId: 'asl-testbed-morale',
    title: 'Ammunition Shortage: no Fire Lane (A19.131)',
    description:
      "Russian Turn 1 Movement Phase. The German 4-6-7 with the MMG in S5 is under Ammunition Shortage. Move the Russian 4-4-7 from P6 into Q6: the German First Fire's wheel greys 'Fire + Fire Lane' with the reason.",
    build(f) {
      moraleSetup(f, { 'ru.447#3': 'uP6' }, { 'ge.467#2': 'uS5' });
      f.until('MPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'plus-one-leader',
    scenarioId: 'asl-testbed-morale',
    title: 'Mandatory leadership: a 6+1 worsens the checks of the units with him (A10.72)',
    description:
      'German Turn 1 Prep Fire Phase. The Russian 6+1 and a 4-4-7 hold the P5 wooden building, three hexes from the German 4-6-7s in S5. Fire them at P5: the 6+1 checks first, and if he passes his +1 must be added to the 4-4-7\'s check ("A player cannot decline use of a non-zero (whether positive or negative) leadership modifier", ASLRB A10.72): the log line reads "+1 leader". Were the 7-0 (set up in D5) with them, his 0 would be used instead.',
    build(f) {
      moraleSetup(f, { 'ru.L61': 'uP5', 'ru.447#3': 'uP5' }, { 'ge.467#1': 'uS5', 'ge.467#2': 'uS5' });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'rout-levels',
    scenarioId: 'asl-testbed',
    title: 'Rout by Location: up the stairs out of ADJACENCY (A10.51 EX)',
    description:
      "German Turn 1 Rout Phase, the Russian rout step. A German 4-6-7 moved into the Q3 orchard, ADJACENT to the ground of the P2-P3 Two Story House; the Russian 4-4-7 there and the one on level 1 of P2 broke voluntarily. The ground 4-4-7 must rout: its legal destinations are lit faintly with their MF, level 1 by the handle on its hex. Point at one for the way there, click (or the handle) to designate it, then walk it: up the stairs it is no longer ADJACENT to Q3 (A.8) and may end there. The 4-4-7 on level 1 of P2 need not rout; it may go along its floor.",
    build(f) {
      routSetup(f, { 'ru.447#3': 'uP3', 'ru.447#2': 'uP2:1' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.467', 3)], ['uR2', 'uQ3']);
      routVolBreak(f, [f.unit('ru', 'ru.447', 3), f.unit('ru', 'ru.447', 2)]);
    },
  },
  {
    id: 'rout-designate',
    scenarioId: 'asl-testbed',
    title: 'Rout destination: two at 2 MF, the rest farther (A10.51)',
    description:
      "German Turn 1 Rout Phase, the Russian rout step. The Russian 4-4-7 in the open at O3 broke voluntarily in the LOS of the German 4-6-7 in R6; the orchards hinder that LOS, so O3 is no Open Ground to it (A10.531 EX) and the unit need not rout, but under DM it may. The N3 building and the P2 house are both 2 MF away and lit with their MF; the 3 MF ones beyond are legal too, the nearer ones being no farther from R6 than O3 (A10.51: ignorable); every other shelter is greyed on its wheel with the reason. Point at each to see the way and where Interdiction could fall; click one (a level by its handle) to designate it.",
    build(f) {
      routSetup(f, { 'ru.447#3': 'uO3' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.467', 3)], ['uR2', 'uQ3']);
      f.move([f.unit('ge', 'ge.467', 2)], ['uS6', 'uR6']);
      routVolBreak(f, [f.unit('ru', 'ru.447', 3)]);
    },
  },
  {
    id: 'rout-refigure',
    scenarioId: 'asl-testbed',
    title: 'Rout destination re-figured: ADJACENT to an enemy it could not see (A10.5 EX, A10.51)',
    description:
      "German Turn 1 Rout Phase, the Russian rout step. The broken Russian 4-4-7 from O3 designated the P2 house and routed into it, where it found the German 4-6-7 in Q3 ADJACENT (the house had hidden it): it may not stop there, and its destination is re-figured from P2 (the log names the German). The new destinations are lit again: up the stairs to level 1 is one.",
    build(f) {
      routSetup(f, { 'ru.447#3': 'uO3' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.467', 3)], ['uR2', 'uQ3']);
      f.move([f.unit('ge', 'ge.467', 2)], ['uS6', 'uR6']);
      routVolBreak(f, [f.unit('ru', 'ru.447', 3)]);
      const r = f.unit('ru', 'ru.447', 3);
      if (f.engine.legalActions(f.state, 'ru').some((a) => a.type === 'rout.designate' && a['to'] === 'uP2')) f.act({ type: 'rout.designate', unit: r, to: 'uP2' });
      f.act({ type: 'rout.step', unit: r, to: 'uP2' });
    },
  },
  {
    id: 'rout-trigger',
    scenarioId: 'asl-testbed',
    title: 'Rout from Open Ground: a lone 8-0 with a LMG forces it, but cannot Interdict (A10.5, A10.532)',
    description:
      "German Turn 1 Rout Phase, the Russian rout step. The German 8-0 carrying the LMG stands alone in R5, three hexes from the Russian 4-4-7 in the open at O6, which broke voluntarily: it must rout, being in Open Ground in the LOS and Normal Range of a Known enemy that could apply FFMO there (A10.5, A10.531); the panel says why. A lone SMC firing a MG has its FP halved, so the 8-0 cannot Interdict it (A10.532): the hover over each hex of the way says no Interdiction.",
    build(f) {
      routSetup(f, { 'ru.447#3': 'uO6' }, { 'ge.L80': 'uS5' }, { sw: (b) => ({ [b.sw('ge', 'ge.LMG')]: b.unit('ge', 'ge.L80') }) });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.L80')], ['uR5']);
      routVolBreak(f, [f.unit('ru', 'ru.447', 3)]);
    },
  },
  {
    id: 'cc-withdraw',
    scenarioId: 'asl-testbed-cc',
    title: 'Withdrawal from Melee: the K4 example (A11.2)',
    description:
      "German Turn 2 Close Combat Phase. The German 4-6-7 and 8-1 advanced into the P5 wooden building in Turn 1 and have been in Melee with the Russian 4-4-7 and 5-2-7 since (nobody attacked). The CC overlay opens on the announcement, the ATTACKER first: drag the 8-1 into the Withdraw zone (the 4-6-7 covers him: -2 against him, +1 per covering unit, A11.2); the 4-4-7 that advanced in this Player Turn is greyed there with the reason (not yet in the Melee), as a pinned or Disrupted unit would be. Then the Russian announces, both declare (a withdrawing unit makes no attack), and once every attack is resolved his destination is chosen on the map: the Accessible Locations are lit, hover one to see it, click it.",
    build(f) {
      ccSetup(f, { 'ru.447#1': 'uP5', 'ru.527': 'uP5' }, { 'ge.467#1': 'uQ5', 'ge.L81': 'uQ5', 'ge.447#1': 'uQ5' });
      f.until('APh', { turn: 1, attacker: 'ge' });
      f.advance([f.unit('ge', 'ge.467', 1), f.unit('ge', 'ge.L81')], 'uP5');
      f.until('APh', { turn: 2, attacker: 'ge' });
      f.advance([f.unit('ge', 'ge.447', 1)], 'uP5');
      f.until('CCPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'cc-broken-melee',
    scenarioId: 'asl-testbed-cc',
    title: 'A broken unit in Melee must Withdraw (A11.16, A11.21)',
    description:
      "Russian Turn 1 Close Combat Phase. The Russian 4-4-7 set up broken in the P3 stone building (SSR 3). Two German squads set up hidden beside it (SSR 4): unseen, they forced no rout; the 4-6-7 in Q3 advanced in (revealed) and the Melee held (A11.15: broken units too). The broken 4-4-7 may not rout in Melee: the overlay shows it locked in the Withdraw zone, 'must Withdraw (A11.16)'. After the CC its destination is chosen on the map. The German 4-4-7 still hidden in Q4 is no Known enemy, so Q4 is lit like the rest (and the upper level of P3, up the stairs, by its handle): a withdrawal there is eliminated and the hidden squad placed on the map (A11.21). With nowhere to go it would be eliminated at the end of the CCPh for Failure to Rout.",
    build(f) {
      ccSetup(f, { 'ru.447#1': 'uP3' }, { 'ge.467#3': 'uQ3', 'ge.447#1': 'uQ4' }, { hidden: ['ge.467#3', 'ge.447#1'] });
      f.until('APh', { turn: 1, attacker: 'ge' });
      f.advance([f.unit('ge', 'ge.467', 3)], 'uP3');
      f.until('CCPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'cc-ambush',
    scenarioId: 'asl-testbed-cc',
    title: 'Ambush: a Stealthy 8-3-8 against Lax Russians (A11.4, A11.17, A11.18, A11.41)',
    description:
      "German Turn 1 Advance Phase. The Stealthy German 8-3-8 (SSR 1) stands in Q5 beside the P5 wooden building held by a Lax Russian 4-5-8 (SSR 2). Advance it in: the Ambush drs follow at once, -1 Stealthy for the German, +1 Lax for the Russian, each part named. If the German ambushes he may decline the CC by withdrawing at once, or withdraw after the CC before Melee (A11.41): both offered in the overlay, the Location chosen on the map.",
    build(f) {
      ccSetup(f, { 'ru.458#1': 'uP5' }, { 'ge.838': 'uQ5' });
      f.until('APh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'street-fight',
    scenarioId: 'asl-testbed-vehicles',
    title: 'Street Fighting: into the road from the building (A11.8)',
    description:
      'German Turn 1 Advance Phase on the vehicle test bed. The Russian T-34 M41 stands in the P4 orchard road, the P3 and P5 buildings on either side of the road: a Street Fighting hex (A11.8). The German 4-6-7 walked into the ground level of the P5 wooden building. Advance it onto the T-34 (PAATC first): in the CC its attack is at -1 Street Fighting Ambush, the T-34\'s on it at +1; after every attack it may go back to P5 (its Location is lit on the map) or stay, never when pinned or on Wire.',
    build(f) {
      vehicleSetup(f, vehicleForts(f), { 'ru.T34M41': 'uP4' }, { 'ge.467#3': 'uS5' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.467', 3)], ['uR5', 'uQ5', 'uP5']);
      f.until('APh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'street-reaction',
    scenarioId: 'asl-testbed-vehicles',
    title: 'Street Fighting CC Reaction Fire (A11.8, D7.211)',
    description:
      "German Turn 1 Movement Phase on the vehicle test bed. The Russian 4-4-7 holds the ground level of the P5 wooden building, beside the P4 orchard road. The PzKpfw IVF2 has driven from S4 through R4 to Q4 and is still moving: step it into P4. As it enters, the Russian's First Fire offers 'Street Fight' on the 4-4-7's wheel: PAATC, then a CC attack on the tank at -1 Street Fighting Ambush and +2 Non-Stopped, the tank attacking nothing back; the squad stays in its building.",
    build(f) {
      vehicleSetup(f, vehicleForts(f), { 'ru.447#3': 'uP5' }, { 'ge.pzivf2': 'uS4' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      drive(f, f.unit('ge', 'ge.pzivf2'), ['uR4', 'uQ4'], false);
    },
  },
  {
    id: 'reaction-pair',
    scenarioId: 'asl-testbed-vehicles',
    title: 'CC Reaction Fire by a squad and its leader together (SK4 3.3.4, 3.8; A11.5, D7.21)',
    description:
      "German Turn 1 Movement Phase on the vehicle test bed. A Russian 4-4-7 and the 9-1 hold the P4 orchard road. The PzKpfw IVF2 has driven from S4 through R4 to Q4 and is still moving: step it into P4. As it enters, the Russian's First Fire offers on P4's wheel 'CC Reaction Fire' for each unit alone and '4-4-7 with 9-1': one attack, the squad's PAATC first, CCV 6 with the leader's -1 and +2 Non-Stopped; both are marked First Fire.",
    build(f) {
      vehicleSetup(f, vehicleForts(f), { 'ru.447#3': 'uP4', 'ru.L91': 'uP4' }, { 'ge.pzivf2': 'uS4' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      drive(f, f.unit('ge', 'ge.pzivf2'), ['uR4', 'uQ4'], false);
    },
  },
];

/**
 * The Close Combat test bed (T11) setup: every unit placed away from the front (the Russians in hexrows C and D, the
 * Germans in FF and GG), but those `ru` and `ge` name ("def" or "def#n" to a hex); `hidden` names German "def#n" set up
 * under SSR 4.
 */
function ccSetup(f: FixtureBuilder, ru: Record<string, string> = {}, ge: Record<string, string> = {}, opts: { hidden?: string[] } = {}) {
  const id = (side: SideId, key: string) => f.unit(side, key.split('#')[0]!, Number(key.split('#')[1] ?? 1));
  const place = (side: SideId, moved: Record<string, string>, dflt: Record<string, string>) => Object.fromEntries(Object.entries({ ...dflt, ...moved }).map(([k, hex]) => [id(side, k), hex]));
  // The Gun sets up in the open, not hidden (A12.34 would want Concealment Terrain).
  const dflt = f.engine.legalActions(f.state, 'ru').find((a) => a.type === 'setup.place') as { guns?: Record<PieceId, { ca: number; hip?: boolean }> } | undefined;
  const guns = Object.fromEntries(Object.entries(dflt?.guns ?? {}).map(([k, v]) => [k, { ...v, hip: false }]));
  f.setup('ru', place('ru', ru, { 'ru.L91': 'uC3', 'ru.458#1': 'uC3', 'ru.458#2': 'uC4', 'ru.447#1': 'uC4', 'ru.447#2': 'uC5', 'ru.447#3': 'uC5', 'ru.527': 'uD3', 'ru.426#1': 'uD4', 'ru.426#2': 'uD4', 'ru.L70': 'uD5' }));
  f.setup('ge', place('ge', ge, { 'ge.L92': 'uFF3', 'ge.838': 'uFF4', 'ge.548': 'uFF5', 'ge.467#1': 'uFF3', 'ge.467#2': 'uFF4', 'ge.467#3': 'uFF5', 'ge.L80': 'uGG3', 'ge.447#1': 'uGG4', 'ge.447#2': 'uGG5', 'ge.L81': 'uGG3' }), {}, opts.hidden?.length ? { hidden: opts.hidden.map((k) => id('ge', k)) } : {});
}

/**
 * Rout test bed setups (T1): the test bed's, with the Germans not named in `ge` far to the east (out of LOS and Normal
 * Range of the village) and the K4-K5 house fortified instead of P2-P3, so that the Russian units routing round the P2-P3
 * house meet no fortification.
 */
function routSetup(f: FixtureBuilder, ru: Record<string, string>, ge: Record<string, string> = {}, geOpts: Parameters<typeof testbedSetupWith>[5] = {}) {
  const far = { 'ge.L92': 'uGG2', 'ge.838': 'uGG3', 'ge.548': 'uGG4', 'ge.467#1': 'uGG5', 'ge.467#2': 'uS7', 'ge.467#3': 'uS2', 'ge.L80': 'uGG6', 'ge.447#1': 'uGG7', 'ge.447#2': 'uGG8' };
  testbedSetupWith(f, ['uK4', 'uK4:1', 'uK5', 'uK5:1'], ru, [], { ...far, ...ge }, geOpts);
}

/** To the German Turn 1 RtPh, past the German Voluntary Break step and routs, and break `units` voluntarily in the Russian step (A10.41). */
function routVolBreak(f: FixtureBuilder, units: PieceId[]) {
  f.until('RtPh', { turn: 1, attacker: 'ge' });
  for (let guard = 0; guard < 20 && f.decision.owner === 'ge'; guard++) f.pass();
  for (const u of units) f.act({ type: 'rout.volBreak', unit: u });
  f.act({ type: 'rout.volBreakDone' });
}

/**
 * One stack moves along `path` (a hex or several) as the ATTACKER; the DEFENDER fires at it in the last hex (when asked) the
 * first of `decls` the engine accepts, and declines everything else; the stack's move ends.
 */
function defendOnce(f: FixtureBuilder, unit: PieceId, path: HexId | HexId[], decls: { units: PieceId[]; sw: PieceId[] }[]) {
  const steps = Array.isArray(path) ? path : [path];
  const side = f.state.pieces[unit]!.side;
  f.act({ type: 'move.start', units: [unit] });
  steps.forEach((to, i) => {
    if (!legalNow(f, 'move.step')) return;
    f.act({ type: 'move.step', to });
    if (i === steps.length - 1 && f.decision.kind === 'firstFire') {
      // The first of the declarations the engine accepts now (what is left depends on the earlier shots' dice: ROF kept,
      // a cowering shot already marking Final Fire).
      const d = f.decision;
      const ok = decls.map((x) => ({ ...x, target: to })).find((decl) => !f.engine.validate(f.state, { type: 'defFire', decl, side: d.owner, decisionId: d.id } as Action));
      if (ok) f.act({ type: 'defFire', decl: ok });
    }
    f.settle(side);
  });
  if (legalNow(f, 'move.end')) f.act({ type: 'move.end' });
  f.settle(side);
}

/** The T1 positions for the Encirclement fixtures: the Russian 4-5-8 and 9-1 in the P5 building, German squads walked to P4, P6 and Q5. */
function encircleSetup(f: FixtureBuilder) {
  testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.458#2': 'uP5', 'ru.L91': 'uP5', 'ru.426#1': 'uL6' }, [], { 'ge.447#1': 'uS4', 'ge.447#2': 'uS6', 'ge.548': 'uS5' });
  f.until('MPh', { turn: 1, attacker: 'ge' });
  f.move([f.unit('ge', 'ge.447', 1)], ['uR4', 'uQ4', 'uP4']);
  f.move([f.unit('ge', 'ge.447', 2)], ['uR6', 'uQ6', 'uP6']);
  f.move([f.unit('ge', 'ge.548')], ['uR5', 'uQ5']);
}

/**
 * The British test bed (T9) setup: the British in the village, the Germans east of hexrow S; `br` and `ge` move units
 * ("def" or "def#n" to a hex).
 */
function britishSetup(f: FixtureBuilder, br: Record<string, string> = {}, ge: Record<string, string> = {}) {
  const place = (side: SideId, moved: Record<string, string>, dflt: Record<string, string>) => {
    const out: Record<PieceId, HexId> = {};
    for (const [k, hex] of Object.entries({ ...dflt, ...moved })) {
      const [def, n] = k.split('#');
      out[f.unit(side, def!, Number(n ?? 1))] = hex;
    }
    return out;
  };
  // The Gun sets up in the open, not hidden (A12.34 would want Concealment Terrain).
  const dflt = f.engine.legalActions(f.state, 'br').find((a) => a.type === 'setup.place') as { guns?: Record<PieceId, { ca: number; hip?: boolean }> } | undefined;
  const guns = Object.fromEntries(Object.entries(dflt?.guns ?? {}).map(([k, v]) => [k, { ...v, hip: false }]));
  f.setup('br', place('br', br, { 'br.L91': 'uK4', 'br.458': 'uK4', 'br.457#1': 'uK5', 'br.457#2': 'uM5', 'br.447#1': 'uN7', 'br.447#2': 'uP3', 'br.436': 'uI4', 'br.L80': 'uH5', 'br.228c': 'uN5' }), {}, { guns });
  f.setup('ge', place('ge', ge, { 'ge.L92': 'uT3', 'ge.467#1': 'uU4', 'ge.467#2': 'uT4', 'ge.467#3': 'uS5', 'ge.247h': 'uV4', 'ge.447#1': 'uV5', 'ge.447#2': 'uW5', 'ge.L80': 'uS5' }));
}

/**
 * The Morale test bed (T10) setup: the Russians in hexrows C and D, the Germans in hexrows EE-GG (each out of the other's
 * Normal Range); `ru` and `ge` move units ("def" or "def#n" to a hex).
 */
function moraleSetup(f: FixtureBuilder, ru: Record<string, string> = {}, ge: Record<string, string> = {}) {
  const place = (side: SideId, moved: Record<string, string>, dflt: Record<string, string>) => {
    const out: Record<PieceId, HexId> = {};
    for (const [k, hex] of Object.entries({ ...dflt, ...moved })) {
      const [def, n] = k.split('#');
      out[f.unit(side, def!, Number(n ?? 1))] = hex;
    }
    return out;
  };
  // The Gun sets up in the open, not hidden (A12.34 would want Concealment Terrain).
  const dflt = f.engine.legalActions(f.state, 'ru').find((a) => a.type === 'setup.place') as { guns?: Record<PieceId, { ca: number; hip?: boolean }> } | undefined;
  const guns = Object.fromEntries(Object.entries(dflt?.guns ?? {}).map(([k, v]) => [k, { ...v, hip: false }]));
  f.setup('ru', place('ru', ru, { 'ru.L91': 'uC3', 'ru.458#1': 'uC3', 'ru.458#2': 'uC4', 'ru.447#1': 'uC4', 'ru.447#2': 'uC5', 'ru.447#3': 'uC5', 'ru.527': 'uD3', 'ru.426#1': 'uD4', 'ru.426#2': 'uD4', 'ru.L70': 'uD5', 'ru.L61': 'uD5' }));
  f.setup('ge', place('ge', ge, { 'ge.L92': 'uEE3', 'ge.838': 'uEE4', 'ge.548': 'uEE5', 'ge.467#1': 'uFF3', 'ge.467#2': 'uFF4', 'ge.467#3': 'uFF5', 'ge.L80': 'uGG3', 'ge.447#1': 'uGG4', 'ge.447#2': 'uGG5' }));
}

/** The dev fixtures of a scenario. */
/**
 * T12 (Prisoners) setups: every unit placed, the defaults far apart (Russians on hexrows C–E, Germans on FF–GG), the ones
 * named in `ru`/`ge` ("def#n") where named.
 */
function pwSetup(f: FixtureBuilder, ru: Record<string, string> = {}, ge: Record<string, string> = {}) {
  const id = (side: SideId, key: string) => f.unit(side, key.split('#')[0]!, Number(key.split('#')[1] ?? 1));
  const place = (side: SideId, moved: Record<string, string>, dflt: Record<string, string>) => Object.fromEntries(Object.entries({ ...dflt, ...moved }).map(([k, hex]) => [id(side, k), hex]));
  // The Gun sets up in the open, not hidden (A12.34 would want Concealment Terrain).
  const dflt = f.engine.legalActions(f.state, 'ru').find((a) => a.type === 'setup.place') as { guns?: Record<PieceId, { ca: number; hip?: boolean }> } | undefined;
  const guns = Object.fromEntries(Object.entries(dflt?.guns ?? {}).map(([k, v]) => [k, { ...v, hip: false }]));
  f.setup('ru', place('ru', ru, { 'ru.L91': 'uC3', 'ru.458#1': 'uC3', 'ru.458#2': 'uC4', 'ru.447#1': 'uC4', 'ru.447#2': 'uC5', 'ru.447#3': 'uC5', 'ru.527': 'uD3', 'ru.426#1': 'uD4', 'ru.426#2': 'uD4', 'ru.426#3': 'uE3', 'ru.426#4': 'uE4', 'ru.L70': 'uD5' }));
  f.setup('ge', place('ge', ge, { 'ge.L92': 'uFF3', 'ge.838': 'uFF4', 'ge.548': 'uFF5', 'ge.467#1': 'uFF3', 'ge.467#2': 'uFF4', 'ge.467#3': 'uFF5', 'ge.467#4': 'uFF6', 'ge.L80': 'uGG3', 'ge.447#1': 'uGG4', 'ge.447#2': 'uGG5', 'ge.436': 'uGG6', 'ge.658.s': 'uGG7' }));
}

DEV_FIXTURES.push(
  {
    id: 'pw-rout-surrender',
    scenarioId: 'asl-testbed-prisoners',
    title: 'Surrender in the RtPh, and No Quarter (A20.21, A20.3)',
    description:
      'German Turn 1 Rout Phase, the Russian step. The Russian 4-4-7s in P9 and P10 began broken (SSR 1), in the open beside the German 4-6-7s in Q9 and Q10: they cannot rout away without Interdiction, so each surrenders instead (A20.21). The German answers on the map: the units that may receive it are lit, click one to take the prisoner (it goes above that unit as an Unarmed squad); or refuse on the wheel of the surrendering stack ("Refuse: No Quarter"): it is eliminated, and every Russian unit facing the Germans will risk Interdiction rather than surrender from then on (A20.3) — the second Russian then routs.',
    build(f) {
      pwSetup(f, { 'ru.447#2': 'uP10', 'ru.447#3': 'uP9' }, { 'ge.467#1': 'uQ9', 'ge.467#2': 'uQ10' });
      f.until('RtPh', { turn: 1, attacker: 'ge' });
      for (let guard = 0; guard < 20 && f.decision.kind !== 'asl.surrender'; guard++) f.pass();
    },
  },
  {
    id: 'pw-disrupted',
    scenarioId: 'asl-testbed-prisoners',
    title: 'A Disrupted unit surrenders despite a legal rout path (A19.12, A20.21: the Comprehensive Rout Example\'s Q2)',
    description:
      'German Turn 1 Rout Phase, the Russian step. The Russian 4-2-6 in the P5 wooden building began broken and Disrupted (SSR 2), beside the German 4-6-7 in Q5. It could rout through the building, but a Disrupted unit "will instead rout to that enemy unit as its prisoner": the German takes it on the map (it is replaced by an Unarmed squad above the 4-6-7) or refuses it (No Quarter).',
    build(f) {
      pwSetup(f, { 'ru.426#1': 'uP5' }, { 'ge.467#3': 'uQ5' });
      f.until('RtPh', { turn: 1, attacker: 'ge' });
      for (let guard = 0; guard < 20 && f.decision.kind !== 'asl.surrender'; guard++) f.pass();
    },
  },
  {
    id: 'pw-cc-capture',
    scenarioId: 'asl-testbed-prisoners',
    title: 'A capture attempt in CC (A20.22, A19.35: the CC Comprehensive Example\'s G3)',
    description:
      'German Turn 1 Advance Phase. The German 4-6-7 in Q7 stands beside the P7 wooden building held by a Russian 4-2-6. Advance it in; in the CCPh declare its attack with the Capture chip on: -1 against the Inexperienced Conscript (A19.35) instead of +1. On the Kill Number one HS is taken; below it the squad. The Guard may then Deploy from its wheel (A20.5); the survivors are in Melee.',
    build(f) {
      pwSetup(f, { 'ru.426#2': 'uP7' }, { 'ge.467#3': 'uQ7' });
      f.until('APh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'pw-escape',
    scenarioId: 'asl-testbed-prisoners',
    title: 'Escape: the NTC and the attack on a broken Guard (A20.55)',
    description:
      'German Turn 1 Close Combat Phase. The Russian 4-4-7 set up in P1 is the prisoner of the broken German 4-4-7 in R3 (SSR 3, 4); a second German 4-4-7 stands in R2. The Guard is broken, so the prisoner may try: in the CC overlay drop it in the Escape zone (its NTC is rolled at once), then drag it into an attack on the Guard (A20.55: the Guard first, or in the same attack). Its attack comes before any other (A11.33). If no German is left in R3 it is free; else the units are in Melee, and next CCPh it may attack again with no NTC, or withdraw.',
    build(f) {
      pwSetup(f, { 'ru.447#3': 'uP1' }, { 'ge.447#1': 'uR3', 'ge.447#2': 'uR2' });
      f.until('CCPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'pw-massacre',
    scenarioId: 'asl-testbed-prisoners',
    title: 'Massacre (A20.4)',
    description:
      'Russian Turn 1 Prep Fire Phase. The German 4-6-7 set up in Q1 is the prisoner of the Russian 4-4-7 in the P2 stone building (SSR 5). A Russian unit not in Melee may eliminate Unarmed units in its Location in its fire phase, as its SW use: the wheel on the 4-4-7 offers "Massacre", greyed with the reason where not allowed; the in-app confirmation lists the consequences (every German unit\'s ELR +1, No Quarter against the Russians). The "No Quarter Declared" counter then shows beside the Russian ELR.',
    build(f) {
      pwSetup(f, { 'ru.447#1': 'uP2', 'ru.458#2': 'uP2' }, { 'ge.467#4': 'uQ1' });
      f.until('PFPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'pw-unarmed',
    scenarioId: 'asl-testbed-prisoners',
    title: 'An abandoned Unarmed squad: movement and Scrounging (A20.53, A20.54, A20.552)',
    description:
      'German Turn 1 Movement Phase. The German 4-4-7 set up in Q6 began as an Unarmed squad abandoned by the Russians (SSR 6): "(1)" in CC only, Inexperienced (3 MF), never broken. It may not enter a Known enemy\'s Location. Move it its full 3 MF: as the MPh ends it makes its Scrounging DR, a 2 rearming it as a German 4-3-6 Conscript squad (A20.551).',
    build(f) {
      pwSetup(f, {}, { 'ge.447#1': 'uQ6' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'pw-guard',
    scenarioId: 'asl-testbed-prisoners',
    title: 'The Guard: transfer, abandon, split, Deploy (A20.5, A20.51)',
    description:
      'Russian Turn 1 Rally Phase. The German 4-6-7 set up in Q1 is the prisoner of a Russian squad in P2 (SSR 5), a 4-5-8 with the 4-4-7 there. The wheel on the prisoner offers the Guard actions: transfer to the other squad, abandon it, split it into two prisoner HS (and combine them again), and on the Guard "Deploy": each greyed with its reason where not allowed (in Melee with the Guard, over capacity). None costs either unit its RPh action.',
    build(f) {
      pwSetup(f, { 'ru.447#1': 'uP2', 'ru.458#2': 'uP2' }, { 'ge.467#4': 'uQ1' });
      f.until('RPh', { turn: 1, attacker: 'ru' });
    },
  },
);

/**
 * T13 (Heat of Battle) setups: P2 and P3 fortified (SSR 1), every unit placed, the defaults far apart (Russians on hexrows
 * C–E, Germans on FF–GG), the ones named in `ru`/`ge` ("def#n") where named; `sw` gives a SW ("def#n") to another holder.
 */
function hobSetup(f: FixtureBuilder, ru: Record<string, string> = {}, ge: Record<string, string> = {}, sw: Record<string, string> = {}) {
  const id = (side: SideId, key: string) => f.unit(side, key.split('#')[0]!, Number(key.split('#')[1] ?? 1));
  const place = (side: SideId, moved: Record<string, string>, dflt: Record<string, string>) => Object.fromEntries(Object.entries({ ...dflt, ...moved }).map(([k, hex]) => [id(side, k), hex]));
  f.fortify(['uP2', 'uP3']);
  f.setup('ru', place('ru', ru, { 'ru.L91#1': 'uC3', 'ru.458#1': 'uC3', 'ru.458#2': 'uC4', 'ru.447#1': 'uC4', 'ru.447#2': 'uC5', 'ru.447#3': 'uC5', 'ru.527': 'uD3', 'ru.426#1': 'uD4', 'ru.426#2': 'uD4', 'ru.426#3': 'uE3', 'ru.L70': 'uD5', 'ru.L91#2': 'uE4' }));
  const swTo = Object.fromEntries(Object.entries(sw).map(([w, holder]) => [id('ge', w), id('ge', holder)]));
  f.setup('ge', place('ge', ge, { 'ge.L92': 'uFF3', 'ge.838': 'uFF4', 'ge.548': 'uFF5', 'ge.467#1': 'uFF3', 'ge.467#2': 'uFF4', 'ge.467#3': 'uFF5', 'ge.L80': 'uGG3', 'ge.L81': 'uGG3', 'ge.447#1': 'uGG4', 'ge.447#2': 'uGG5', 'ge.436': 'uGG6', 'ge.658.s': 'uGG7', 'ge.hero': 'uGG6' }), swTo);
}

/**
 * The T13 firing line: Russian stacks in the open on P6, P8, P9 and P10 (the Fanatic 4-5-8s with a 9-1 in P8, the three
 * Conscripts without a leader in P9), each beside German stacks on hexrow Q, with more Germans on hexrow R.
 */
function hobLineSetup(f: FixtureBuilder) {
  hobSetup(
    f,
    { 'ru.447#1': 'uP6', 'ru.447#2': 'uP6', 'ru.L70': 'uP6', 'ru.458#1': 'uP8', 'ru.458#2': 'uP8', 'ru.L91#1': 'uP8', 'ru.426#1': 'uP9', 'ru.426#2': 'uP9', 'ru.426#3': 'uP9', 'ru.527': 'uP10', 'ru.447#3': 'uP10', 'ru.L91#2': 'uP10' },
    { 'ge.467#1': 'uQ6', 'ge.467#2': 'uQ7', 'ge.L92': 'uQ7', 'ge.838': 'uQ8', 'ge.548': 'uQ8', 'ge.467#3': 'uQ9', 'ge.447#1': 'uQ9', 'ge.447#2': 'uQ10', 'ge.436': 'uQ10', 'ge.658.s': 'uR9', 'ge.L80': 'uR8', 'ge.L81': 'uR8', 'ge.hero': 'uR8' },
  );
}

/**
 * German Turn 1 PFPh of the firing line: every German unit and SW fires alone, at the nearest Russian stack it may, one
 * attack after another. Stops (true) as soon as `stop` holds for the events so far of an attack, or a decision of a kind
 * in `stopAt` is pending; any other decision the attack brings is passed (Battle Hardening accepted, a surrender taken).
 * False when every German has fired without either: the dice decide.
 */
function hobPrepFire(f: FixtureBuilder, stop: (events: GameEvent[]) => boolean, stopAt: string[] = []): boolean {
  f.until('PFPh', { turn: 1, attacker: 'ge' });
  const map = statics(f.engine.env(f.state)).map;
  const onMap = (side: SideId) => Object.values(f.state.pieces).filter((p) => p.side === side && p.loc.kind === 'hex').sort(byId);
  const hexOf = (id: PieceId): HexId | null => {
    const p = f.state.pieces[id];
    if (!p) return null;
    if (p.loc.kind === 'hex') return p.loc.hex;
    return p.loc.kind === 'held' ? hexOf(p.loc.by) : null;
  };
  const geUnits = onMap('ge').map((p) => p.id);
  const geSw = Object.values(f.state.pieces).filter((p) => p.side === 'ge' && p.loc.kind === 'held').sort(byId).map((p) => p.id);
  const decls = [...geUnits.map((u) => ({ units: [u], sw: [] as PieceId[] })), ...geSw.map((w) => ({ units: [] as PieceId[], sw: [w] }))];
  for (const decl of decls) {
    const from = hexOf(decl.units[0] ?? decl.sw[0]!);
    if (!from || f.state.result) continue;
    const targets = [...new Set(onMap('ru').map((p) => (p.loc as { hex: HexId }).hex))].sort((a, b) => map.distance(from, a) - map.distance(from, b) || (a < b ? -1 : 1));
    const target = targets.find((t) => !f.engine.validate(f.state, { type: 'fire', decl: { ...decl, target: t }, side: 'ge', decisionId: f.decision.id } as Action));
    if (!target) continue;
    const before = f.events.length;
    f.act({ type: 'fire', decl: { ...decl, target } });
    for (let guard = 0; guard < 50; guard++) {
      if (stop(f.events.slice(before))) return true;
      const d = f.engine.currentDecision(f.state);
      if (!d || f.state.result || (d.kind === 'phase' && d.owner === 'ge')) break;
      if (stopAt.includes(d.kind)) return true;
      f.pass();
    }
  }
  return false;
}

DEV_FIXTURES.push(
  {
    id: 'hob-fire',
    scenarioId: 'asl-testbed-hob',
    title: 'The Heat of Battle DR after an Original 2 (A15.1)',
    description:
      'German Turn 1 Prep Fire Phase. Russian stacks stand in the open on P6, P8, P9 and P10, each beside German stacks on hexrow Q. The Germans fire at them one unit or SW at a time until a Russian Morale Check has an Original DR of 2 (or every German has fired: the dice decide). The 2 is followed by a Heat of Battle DR (ASLRB A15.1): the log shows the DR, its DRM (+2 Russian; -1 Elite for a leader; +1 broken, +1 Inexperienced for the Conscripts) and its result: ≤ 6 a hero (a leader becomes heroic), 5–8 Battle Hardening, 9–11 berserk, ≥ 12 Surrender (a Fanatic 4-5-8 goes berserk instead). Fire on from there.',
    build(f) {
      hobLineSetup(f);
      hobPrepFire(f, (evs) => evs.some((e) => e.type === 'asl.hob'));
    },
  },
  {
    id: 'hob-harden',
    scenarioId: 'asl-testbed-hob',
    title: 'Battle Hardening: accept or refuse (A15.3)',
    description:
      'German Turn 1 Prep Fire Phase, stopped at the first Battle Hardening result of the German fire at the Russian stacks on P6–P10 (the dice decide whether one comes; if none does, every German has fired). The Russian owner is asked at once and the rest of the attack waits: the unit is ringed on the map, and its wheel accepts (the counter is exchanged for the next higher quality of the same size, rallied and unpinned, e.g. a 4-2-6 to a 5-2-7, A25.2; a leader one grade up; an elite unit becomes Fanatic) or refuses ("Battle Hardening can be refused", ASLRB A15.3).',
    build(f) {
      hobLineSetup(f);
      hobPrepFire(f, () => false, ['asl.hobHarden']);
    },
  },
  {
    id: 'hob-berserk-charge',
    scenarioId: 'asl-testbed-hob',
    title: 'The berserk charge (A15.43, A15.432)',
    description:
      'Russian Turn 1 Movement Phase. The Russian 4-4-7 and 7-0 set up in O7 began berserk (SSR 4): Morale 10, no leadership, no Prep Fire. Two Known Germans are in their LOS three hexes off: the 4-6-7 with the LMG in R5 and the 8-1 in R6. At the start of the MPh they must charge the nearest Known enemy; equidistant, the Russian player picks which (ASLRB A15.43). Follow the lit steps (the shortest route in MF; "End move" stays greyed while a step can be paid), take the mandatory Defensive Fire and FPF on entering (A15.432, A8.312), attack with TPBF halved in the AFPh, then CC (Lax, no leadership, A15.432, A11.4).',
    build(f) {
      hobSetup(f, { 'ru.447#3': 'uO7', 'ru.L70': 'uO7' }, { 'ge.467#3': 'uR5', 'ge.L81': 'uR6' });
      f.until('MPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'hob-berserk-ovr',
    scenarioId: 'asl-testbed-hob',
    title: 'A berserk squad overruns a lone leader (A15.432, A4.15)',
    description:
      'Russian Turn 1 Movement Phase. The Russian 4-4-7 set up in O10 began berserk (SSR 4); its nearest Known enemy is the lone German 8-0 in Q10, two hexes off. It must charge him, and "If the only Known enemy unit is a lone SMC, a berserk MMC will immediately conduct an Infantry OVR (4.15) with neither the NTC nor increased MF normally required and without the option of the SMC entering a new hex" (ASLRB A15.432).',
    build(f) {
      hobSetup(f, { 'ru.447#2': 'uO10' }, { 'ge.L80': 'uQ10' });
      f.until('MPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'hob-berserk-fortified',
    scenarioId: 'asl-testbed-hob',
    title: 'A berserk charge at a Fortified Building (B23.922)',
    description:
      'German Turn 1 Movement Phase. The German 4-4-7 set up in Q4 began berserk (SSR 5); its nearest Known enemy is the Fanatic Russian 4-5-8 in P3, a Fortified Building Location (SSR 1). Infantry may not enter a fortified Location held by Good Order enemy Infantry: "A berserk unit must remain in the adjacent hex attacking it in its AFPh/DFPh until the occupants have been pinned, broken, or Reduced sufficiently to allow it to enter" (ASLRB B23.922, A15.43). It stays in Q4.',
    build(f) {
      hobSetup(f, { 'ru.458#2': 'uP3' }, { 'ge.447#1': 'uQ4' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'encircled-berserk',
    scenarioId: 'asl-testbed-hob',
    title: 'Encirclement spares a berserk unit (A7.7)',
    description:
      'Russian Turn 1 Prep Fire Phase. The German 4-4-7 set up in the Q4 orchard began berserk (SSR 5) and stays beside the Fanatic 4-5-8 in the fortified P3 (B23.922); a second, Good Order 4-4-7 joined it in the German MPh. Russian 4-4-7s stand in P1 and P7, three and four hexes off: their LOS enter Q4 through its top and bottom hexsides. Fire P1 at Q4, then P7: if the first attack left the Good Order squad standing, the second seals the Encirclement and the counter goes on Q4, but only the Good Order squad is Encircled (Morale one lower, +1 to its fire); the berserk squad takes none of it, "every non-berserk, non-heroic enemy/Melee Personnel unit" (ASLRB A7.7). Should the Good Order squad leave or fall, the counter comes off though the berserk squad stays.',
    build(f) {
      hobSetup(f, { 'ru.458#2': 'uP3', 'ru.447#1': 'uP1', 'ru.447#2': 'uP7' }, { 'ge.447#1': 'uQ4', 'ge.447#2': 'uR4' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      // The berserk squad charges first (A15.43); its attempt to enter the fortified P3 fails and it stays in Q4 (B23.922).
      f.move([f.unit('ge', 'ge.447', 1)], ['uP3']);
      f.move([f.unit('ge', 'ge.447', 2)], ['uQ4']);
      f.until('PFPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'hob-hero',
    scenarioId: 'asl-testbed-hob',
    title: 'A hero: his -1 DRM, the MG at full FP, Stealth (A15.23, A15.24)',
    description:
      'German Turn 1 Prep Fire Phase. The German hero (1-4-9) with an LMG in Q6 is beside the 4-6-7 and the 8-1 in R6; a Russian 4-4-7 stands in the open in P6. A FG he is part of takes his -1 on its IFT DR wherever he is, cumulative with leadership; but the 8-1 may not direct a FG with the ADJACENT hero in it (official Q&A to A7.531 & A15.24). Alone he fires the LMG at full FP with +1, negated by his -1 (SW Chart note D). Advance him into P6 in the APh: in the CCPh he is Stealthy (-1 on the Ambush dr, A11.17) and gives his -1 to the CC DR (A15.24).',
    build(f) {
      hobSetup(f, { 'ru.447#3': 'uP6' }, { 'ge.hero': 'uQ6', 'ge.467#1': 'uR6', 'ge.L81': 'uR6' }, { 'ge.LMG': 'ge.hero' });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'hob-heroic',
    scenarioId: 'asl-testbed-hob',
    title: 'A heroic leader: leadership or the heroic DRM, not both (A15.21)',
    description:
      'German Turn 1 Prep Fire Phase. The German 9-2 is heroic (SSR 3: the Hero counter above him, Morale 9, never broken). He stands with a 4-6-7 in R7, two hexes from the Russian 4-4-7 in P6. "A heroic leader may not combine his heroic DRM with his leadership DRM" (ASLRB A15.21): the fire wheel offers his leadership direction (-2) and the heroic DRM (-1, his own FP joining the FG) as two entries, each greyed with its reason where it may not be used.',
    build(f) {
      hobSetup(f, { 'ru.447#3': 'uP6' }, { 'ge.L92': 'uR7', 'ge.467#2': 'uR7' });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'hob-carry',
    scenarioId: 'asl-testbed-hob',
    title: 'Carrying a wounded man (A17.2)',
    description:
      'German Turn 1 Movement Phase. The German 8-1 set up in U4 began wounded (SSR 6: Morale 7, leadership 0, 3 MF, IPC 0), with a 4-6-7 and a 4-4-7. "A Good Order wounded man who is not portaging a SW may be carried by any Good Order MMC at a cost of five PP" (ASLRB A17.2): his wheel offers "Be carried by …" for each squad before the stack moves. The carrier\'s MF drop for the extra portage; the pair moves together on the carrier\'s MF, and the carry ends with the MPh.',
    build(f) {
      hobSetup(f, {}, { 'ge.L81': 'uU4', 'ge.467#1': 'uU4', 'ge.447#1': 'uU4' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'hob-surrender',
    scenarioId: 'asl-testbed-hob',
    title: 'Heat of Battle Surrender (A15.5)',
    description:
      'German Turn 1 Prep Fire Phase, stopped where a Russian unit\'s Heat of Battle DR is ≥ 12 in the German fire at the Russian stacks on P6–P10 (the dice decide whether one comes; if none does, every German has fired). The unit is broken and Disrupted and surrenders at once to an ADJACENT Known Good Order German (ASLRB A15.5, A20.21): the German answers on the map, taking it as a prisoner on a lit receiving unit, or refusing it ("Refuse: No Quarter", A20.3). The Fanatic 4-5-8s never surrender: they go berserk instead.',
    build(f) {
      hobLineSetup(f);
      hobPrepFire(f, () => false, ['asl.surrender']);
    },
  },
);

/**
 * T14 (Battlefield Integrity) setups: every unit placed, the defaults far apart, the ones named in `ru`/`ge` ("def#n")
 * where named. The firing line: Russian stacks in the open on P6, P8, P9 and P10, German stacks three hexes off on S6–S10.
 */
function biSetup(f: FixtureBuilder, ru: Record<string, string> = {}, ge: Record<string, string> = {}, t34Known = false) {
  const id = (side: SideId, key: string) => f.unit(side, key.split('#')[0]!, Number(key.split('#')[1] ?? 1));
  const place = (side: SideId, moved: Record<string, string>, dflt: Record<string, string>) => Object.fromEntries(Object.entries({ ...dflt, ...moved }).map(([k, hex]) => [id(side, k), hex]));
  // The Gun sets up in the open, not hidden (A12.34 would want Concealment Terrain). `t34Known`: the T-34 declines the non-OB
  // "?" it could take out of every German LOS (A12.12 "may"; a vehicle may be concealed, A12.2), so it is Known.
  const dflt = f.engine.legalActions(f.state, 'ru').find((a) => a.type === 'setup.place') as { guns?: Record<PieceId, { ca: number; hip?: boolean }> } | undefined;
  const guns = Object.fromEntries(Object.entries(dflt?.guns ?? {}).map(([k, v]) => [k, { ...v, hip: false }]));
  f.setup('ru', place('ru', ru, { 'ru.L91': 'uC3', 'ru.L70': 'uC4', 'ru.L61': 'uD3', 'ru.447#1': 'uP6', 'ru.447#2': 'uP6', 'ru.458#1': 'uP8', 'ru.458#2': 'uP8', 'ru.426#1': 'uP9', 'ru.426#2': 'uP9', 'ru.426#3': 'uP9', 'ru.527#1': 'uP10', 'ru.447#3': 'uP10', 'ru.527#2': 'uC5', 'ru.447#4': 'uD4', 'ru.228c': 'uD6', 'ru.T34M41': 'uC6' }), {}, { guns, ...(t34Known ? { noCz: [id('ru', 'ru.T34M41')] } : {}) });
  f.setup('ge', place('ge', ge, { 'ge.467#1': 'uS6', 'ge.467#2': 'uS7', 'ge.L92': 'uS7', 'ge.838': 'uS8', 'ge.548': 'uS8', 'ge.467#3': 'uS9', 'ge.447#1': 'uS9', 'ge.447#2': 'uS10', 'ge.447#3': 'uS10', 'ge.467#4': 'uGG5', 'ge.447#4': 'uGG6', 'ge.L80': 'uGG3', 'ge.psw2341': 'uGG8' }));
}

/**
 * A Prep Fire Phase of `side` in T14: every unit and SW of the side fires alone, at the nearest enemy stack it may, one
 * attack after another. Stops (true) as soon as `stop` holds for the events so far of an attack, or a decision of a kind
 * in `stopAt` is pending; other decisions are passed (Battle Hardening accepted, a regain attempted). False when every
 * unit has fired without either: the dice decide.
 */
type StopAt = string[] | ((d: Decision) => boolean);
const stopsAt = (stopAt: StopAt, d: Decision) => (typeof stopAt === 'function' ? stopAt(d) : stopAt.includes(d.kind));
function biPrepFire(f: FixtureBuilder, side: SideId, stop: (events: GameEvent[]) => boolean, stopAt: StopAt = [], groups = false, leadersFirst = false): boolean {
  const enemy: SideId = side === 'ge' ? 'ru' : 'ge';
  const map = statics(f.engine.env(f.state)).map;
  const onMap = (s: SideId) => Object.values(f.state.pieces).filter((p) => p.side === s && p.loc.kind === 'hex').sort(byId);
  const hexOf = (pid: PieceId): HexId | null => {
    const p = f.state.pieces[pid];
    if (!p) return null;
    if (p.loc.kind === 'hex') return p.loc.hex;
    return p.loc.kind === 'held' ? hexOf(p.loc.by) : null;
  };
  const units = onMap(side).map((p) => p.id);
  const sws = Object.values(f.state.pieces).filter((p) => p.side === side && p.loc.kind === 'held' && f.state.pieces[(p.loc as { by: PieceId }).by]?.loc.kind === 'hex').sort(byId).map((p) => p.id);
  // With `groups`, each hex's units and their SW fire as one Fire Group (A7.5), so one attack may cost several units.
  const byHex = new Map<HexId, PieceId[]>();
  for (const u of units) byHex.set(hexOf(u)!, [...(byHex.get(hexOf(u)!) ?? []), u]);
  const decls = groups
    ? [...byHex.values()].map((us) => ({ units: us.filter((u) => f.state.pieces[u]!.defId.includes('.L') === false), sw: sws.filter((w) => us.includes((f.state.pieces[w]!.loc as { by: PieceId }).by)) }))
    : [...units.map((u) => ({ units: [u], sw: [] as PieceId[] })), ...sws.map((w) => ({ units: [] as PieceId[], sw: [w] }))];
  for (const decl of decls) {
    if (!decl.units.length && !decl.sw.length) continue;
    const from = hexOf(decl.units[0] ?? decl.sw[0]!);
    if (!from || f.state.result || f.decision.kind !== 'phase' || f.decision.owner !== side) continue;
    // `leadersFirst`: hexes holding an enemy leader before the others (their Morale Checks are what a leader's Heat of Battle needs).
    const led = (h: HexId) => (leadersFirst && onMap(enemy).some((p) => (p.loc as { hex: HexId }).hex === h && p.defId.includes('.L')) ? 0 : 1);
    const targets = [...new Set(onMap(enemy).map((p) => (p.loc as { hex: HexId }).hex))].sort((a, b) => led(a) - led(b) || map.distance(from, a) - map.distance(from, b) || (a < b ? -1 : 1));
    const target = targets.find((t) => !f.engine.validate(f.state, { type: 'fire', decl: { ...decl, target: t }, side, decisionId: f.decision.id } as Action));
    if (!target) continue;
    const before = f.events.length;
    f.act({ type: 'fire', decl: { ...decl, target } });
    for (let guard = 0; guard < 50; guard++) {
      if (stop(f.events.slice(before))) return true;
      const d = f.engine.currentDecision(f.state);
      if (!d || f.state.result || (d.kind === 'phase' && d.owner === side)) break;
      if (stopsAt(stopAt, d)) return true;
      f.pass();
    }
  }
  return false;
}

const checks = (evs: GameEvent[]) => evs.filter((e) => e.type === 'asl.integrity.check');

/**
 * T14 fire from the first PFPh to the end of Game Turn `lastTurn`: in every Prep, Defensive and Advancing Fire Phase the
 * firing side's stacks fire as Fire Groups (`biPrepFire`); everything else is passed. Stops (true) where `stop` or `stopAt`
 * does; false at the end: the dice decide.
 */
function biFireUntil(f: FixtureBuilder, stop: (events: GameEvent[]) => boolean, stopAt: StopAt = [], lastTurn = 3, leadersFirst = false): boolean {
  const fired = new Set<string>();
  for (let guard = 0; guard < 5000 && !f.state.result && f.state.turn <= lastTurn; guard++) {
    const d = f.engine.currentDecision(f.state);
    if (!d) return false;
    if (stopsAt(stopAt, d) || stop([])) return true;
    const key = `${f.state.turn}${f.state.attacker}${f.state.phase}`;
    if (d.kind === 'phase' && ['PFPh', 'DFPh', 'AFPh'].includes(f.state.phase) && !fired.has(key)) {
      fired.add(key);
      if (biPrepFire(f, d.owner, stop, stopAt, true, leadersFirst)) return true;
      continue;
    }
    f.pass();
  }
  return false;
}

DEV_FIXTURES.push(
  {
    id: 'bi-check',
    scenarioId: 'asl-testbed-integrity',
    title: 'The Integrity Check (A16.1, A16.2)',
    description:
      'German Turn 1 Prep Fire Phase. Russian stacks stand in the open on P6, P8, P9 and P10, German stacks three hexes off on hexrow S. The Germans fire one unit or SW at a time until a Russian loss brings the Casualty Tally to the Integrity Base (9 of the bracket [82]: A16.1) and the Russians must check at once (the dice decide when). The log gives the tally and the check: +1 per Integrity Base Loss (A), -1 for the 9-1 (C), -1 for the Unopposed T-34 (D: the PSW\'s 20L cannot hurt it), so the ELR (3, in the HUD) drops only on a Final DR ≥ 12 (A16.2). The HUD\'s BI cell shows the tally against the base.',
    build(f) {
      biSetup(f, {}, {}, true);
      f.until('PFPh', { turn: 1, attacker: 'ge' });
      biPrepFire(f, 'ge', (evs) => checks(evs).length > 0);
    },
  },
  {
    id: 'bi-multi',
    scenarioId: 'asl-testbed-integrity',
    title: 'Two Integrity Checks from one loss (A16.2)',
    description:
      'From the German Turn 1 Prep Fire Phase on, the two lines of bi-check fire stack by stack in every fire phase until one attack makes two Integrity Checks of one side (or Turn 3 ends: the dice decide). Each time the tally is still at or above the base after one is subtracted the Russians check again, the second with +1 more for Case A (A16.2 "Whenever ... Casualty Tally is ≥ his Integrity Base").',
    build(f) {
      biSetup(f);
      f.until('PFPh', { turn: 1, attacker: 'ge' });
      biFireUntil(f, (evs) => checks(evs).length > 1);
    },
  },
  {
    id: 'bi-elr-drop',
    scenarioId: 'asl-testbed-integrity',
    title: 'The ELR drops (A16.2, A16.21)',
    description:
      'From the German Turn 1 Prep Fire Phase on, the two lines (Russians in the open on P6–P10, Germans on hexrow S with both their leaders, the 9-2 in S7 and the 8-0 in S9) fire stack by stack in every fire phase until a German Integrity Check has a Final DR ≥ 12 (or every Russian stack has fired: the dice decide). The German checks take +1 per Integrity Base Loss (A), +1 for the Russian Unopposed T-34 (B: no German AFV/Gun on the map can hurt it) and the best Good Order leader\'s modifier (C), or +1 once both leaders are broken or dead (E). The current ELR of every German unit is one less at once, before the next unit of the same attack checks (A16.21): the HUD shows the printed 3 struck through and the new ELR beside it.',
    build(f) {
      biSetup(f, {}, { 'ge.L80': 'uS9' });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
      biFireUntil(f, (evs) => checks(evs).some((e) => (e.payload as { side: string; lowered: boolean }).side === 'ge' && (e.payload as { lowered: boolean }).lowered));
    },
  },
  {
    id: 'bi-regain-reinf',
    scenarioId: 'asl-testbed-integrity',
    title: 'Regaining ELR on receiving reinforcements (A16.12, A16.3)',
    description:
      'German Turn 2 Rally Phase. The Germans stood in the open on hexrow S against the Russian line through Turn 1 and lost at least one Integrity Base (the dice decide; otherwise there is nothing to regain and no question). The 8-1, three 4-6-7 and the PzKpfw IVF2 are due: their 30 MMC BPV raise the German Integrity Base by 3 (A16.12), and the Germans may attempt at once to regain ELR: the in-app question lists the negative DRM only (-2 for the 9-2, -3 for 3 of the base 13: A16.3 read by the A16.12 EX); a Final DR ≤ 2 regains a lost level and clears the Integrity Base Losses.',
    build(f) {
      biSetup(f, {}, { 'ge.467#4': 'uS6', 'ge.447#4': 'uS8' });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
      biPrepFire(f, 'ge', () => false);
      f.until('PFPh', { turn: 1, attacker: 'ru' });
      biPrepFire(f, 'ru', () => false);
      for (let guard = 0; guard < 2000 && !f.state.result; guard++) {
        const d = f.engine.currentDecision(f.state);
        if (d?.kind === 'asl.integrityRegain' && f.state.turn === 2) return;
        if (f.state.turn === 2 && f.state.phase !== 'RPh') return;
        f.pass();
      }
    },
  },
  {
    id: 'bi-regain-bh',
    scenarioId: 'asl-testbed-integrity',
    title: 'Regaining ELR after a leader\'s Battle Hardening (A15.3, A16.3)',
    description:
      'From the German Turn 1 Prep Fire Phase on, the two lines (every leader of both sides on them) fire stack by stack in every fire phase until a leader\'s Morale Check has an Original 2 whose Heat of Battle DR Battle Hardens him while his side has an Integrity Base Loss to void (the stacks with leaders are fired at first; the dice decide whether it comes, by the end of Turn 5). Accept the Battle Hardening; his side is then asked at once whether to attempt to regain ELR (A16.3 "once per Battle Hardening of a friendly leader immediately after that event"), the rest of the attack waiting.',
    build(f) {
      biSetup(f, { 'ru.L91': 'uP8', 'ru.L70': 'uP6', 'ru.L61': 'uP9' }, { 'ge.L80': 'uS9' });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
      biFireUntil(f, () => false, (d) => d.kind === 'asl.integrityRegain' && (d.data as { trigger?: string }).trigger === 'hardening', 5, true);
    },
  },
  {
    id: 'bi-no-leader',
    scenarioId: 'asl-testbed-integrity',
    title: 'An Integrity Check with no Good Order leader (A16.2 Case E)',
    description:
      'From the German Turn 1 Prep Fire Phase on, the two lines (every leader of both sides on them) fire stack by stack in every fire phase, the stacks with leaders first, until a side has no Good Order leader on the map: every one broken, berserk, in Melee or dead (the dice decide whether it comes, by the end of Turn 5). Its next Integrity Check takes +1 for Case E instead of the best leader\'s modifier (Case C); the HUD\'s BI tooltip shows it.',
    build(f) {
      biSetup(f, { 'ru.L91': 'uP8', 'ru.L70': 'uP6', 'ru.L61': 'uP9' }, { 'ge.L80': 'uS9' });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
      biFireUntil(f, () => f.state.sides.some((side) => bestGoodOrderLeadership(f.engine.env(f.state), side) === null), [], 5, true);
    },
  },
  {
    id: 'bi-unopposed',
    scenarioId: 'asl-testbed-integrity',
    title: 'Unopposed Armor (A16.2 **)',
    description:
      'German Turn 1 Prep Fire Phase. The Russian T-34 M41 in C6 is Known, Mobile and functioning, and the best German AFV/Gun on the map, the PSW 234/1\'s 20L (AP TK# 6 at 12 hexes), leaves a Final TK# of 0 against its side AF 6: it is Unopposed Armor, -1 to every Russian Integrity Check (D) and +1 to every German one (B); the HUD\'s BI cell tooltip lists the cases. From Turn 2 the PzKpfw IVF2\'s 75L (17 - 6 = 11) opposes it once it is on the map.',
    build(f) {
      biSetup(f, {}, {}, true);
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
);

export const fixturesFor = (scenarioId: string): DevFixture[] => DEV_FIXTURES.filter((x) => x.scenarioId === scenarioId);

/** The actions that build `fixtureId` from `state`, a game with no action yet. */
/**
 * T15 concealment setups (ASLRB A12.12): the Russians put a 4-4-7 beneath a "?" with two Dummies over it in the P4
 * orchard (three "?" over one squad), a Dummy stack of two "?" in the P5 building, and the 9-1 with a 4-5-8 under a
 * "?" in the P3 building; the Germans set up a 4-6-7 in the S3 woods and the rest where the engine puts them.
 */
function czSetup(f: FixtureBuilder) {
  const r447 = f.unit('ru', 'ru.447', 3);
  const r91 = f.unit('ru', 'ru.L91');
  const r458 = f.unit('ru', 'ru.458', 2);
  f.setup('ru', { [r447]: 'uP4', [r91]: 'uP3', [r458]: 'uP3' }, {}, { concealed: [r447, r91, r458], dummies: { uP4: 2, uP5: 2 } });
  f.setup('ge', { [f.unit('ge', 'ge.467', 3)]: 'uS3' });
}

DEV_FIXTURES.push(
  {
    id: 'cz-setup',
    scenarioId: 'asl-testbed-concealment',
    title: 'Setting up "?" counters (A12.12)',
    description: 'The Russian setup, before anything is placed: the tray holds 8 OB "?". A stack placed in red terrain takes one over it; more "?" go on a hex as Dummies (a Dummy stack needs two, A12.1 footnote 18). The Germans set up with nothing shown of it (A12.12 "out of vision").',
    build() {},
  },
  {
    id: 'cz-detect',
    scenarioId: 'asl-testbed-concealment',
    title: 'Detection: a German squad beside "?" stacks (A12.15)',
    description: 'German Turn 2 MPh. The 4-6-7 that moved up to Q4 stands beside the Russian "?" stack in the P4 orchard (three "?" over one 4-4-7: two are Dummies) and the Dummy stack of two "?" in the P5 building. Moving it into P4 makes the Russians reveal a unit by Random Selection among the counters beneath the top "?" (A.9), and it is forced back without its own "?"; into P5, the Dummies are removed and it goes on.',
    build(f) {
      czSetup(f);
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.467', 3)], ['uR3', 'uQ4']);
      f.until('MPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'cz-vehicle',
    scenarioId: 'asl-testbed-concealment',
    title: 'A vehicle enters a "?" Location (A12.41)',
    description: 'German Turn 1 MPh. The PSW 234/1 has driven to Q4, beside the Russian "?" stack in the P4 orchard (three "?" over one 4-4-7: two are Dummies). Driving it into P4 opens the PAATC window: the Russians reveal the stack, or it takes one combined PAATC (the lowest Morale; a Dummy stack at Morale Level 7), pinned and revealed if it fails.',
    build(f) {
      const ru = f.unit('ru', 'ru.447', 3);
      f.setup('ru', { [ru]: 'uP4', [f.unit('ru', 'ru.L91')]: 'uP3', [f.unit('ru', 'ru.458', 2)]: 'uP3' }, {}, { concealed: [ru, f.unit('ru', 'ru.L91'), f.unit('ru', 'ru.458', 2)], dummies: { uP4: 2, uP5: 2 } });
      f.setup('ge', { [f.unit('ge', 'ge.psw2341')]: 'uS4' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      drive(f, f.unit('ge', 'ge.psw2341'), ['uR4', 'uQ4'], false);
    },
  },
  {
    id: 'cz-cc',
    scenarioId: 'asl-testbed-concealment',
    title: 'Close Combat with a "?" (A11.19)',
    description: 'German Turn 1 CCPh. The 4-6-7 advanced from Q4 into the P4 orchard, onto the Russian "?" stack (one 4-4-7 and two Dummies): the Dummies are removed before designation, the 4-4-7 shows its Strength Factor and stays concealed, and CC against it is at half FP (A11.19). It loses its "?" only by attacking (EXC a successful Ambush) or a Casualty Reduction.',
    build(f) {
      czSetup(f);
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.467', 3)], ['uR3', 'uQ4']);
      f.until('APh', { turn: 1, attacker: 'ge' });
      f.advance([f.unit('ge', 'ge.467', 3)], 'uP4');
      f.until('CCPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'cz-checks',
    scenarioId: 'asl-testbed-concealment',
    title: 'Fire at a "?" no unconcealed German sees: the Checks window (A12.14)',
    description: 'German Turn 1 PFPh. A German 4-6-7 under its OB "?" in the T4 woods has the Russian "?" stacks in the P4 orchard (one 4-4-7, two Dummies) and the P5 building (two Dummies) in its LOS; every other German waits on hexrow GG and every other Russian on hexrow C, 17 or more hexes from the enemy and concealed there. No Good Order unit of either side outside a "?" sees the other side\'s "?", so the 4-6-7 keeps its "?" when it fires (A12.14): an attack calling for a check opens the Checks window ("the owner declares how many DRs"), the same over a Dummy stack and a real one; a concealed watcher\'s Strip window may come first.',
    build(f) {
      const r447 = f.unit('ru', 'ru.447', 3);
      const r91 = f.unit('ru', 'ru.L91');
      const r458 = f.unit('ru', 'ru.458', 2);
      // The rest of the Russians on hexrow C, 17 or more hexes from every German: concealed by the non-OB "?" (A12.12).
      const west: [string, number][] = [['ru.L80', 1], ['ru.458', 1], ['ru.447', 1], ['ru.447', 2], ['ru.447', 4], ['ru.426', 1], ['ru.426', 2], ['ru.228c', 1]];
      f.setup('ru', { [r447]: 'uP4', [r91]: 'uP3', [r458]: 'uP3', ...Object.fromEntries(west.map(([def, n], k) => [f.unit('ru', def, n), `uC${k + 1}`])) }, {}, { concealed: [r447, r91, r458], dummies: { uP4: 2, uP5: 2 } });
      const g = f.unit('ge', 'ge.467', 3);
      const far: [string, number][] = [['ge.L92', 1], ['ge.L81', 1], ['ge.838', 1], ['ge.467', 1], ['ge.467', 2], ['ge.447', 1], ['ge.447', 2], ['ge.447', 3], ['ge.psw2341', 1]];
      f.setup('ge', { [g]: 'uT4', ...Object.fromEntries(far.map(([def, n], k) => [f.unit('ge', def, n), `uGG${k + 1}`])) }, {}, { concealed: [g] });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'cz-wa',
    scenarioId: 'asl-testbed-concealment',
    title: 'Wall Advantage across the roadblock with a "?" (B9.323, B9.324)',
    description: 'German Turn 2 MPh. The Russian roadblock stands on the P4-Q4 road hexside; the Russian "?" stack in the P4 orchard (one 4-4-7, two Dummies) has no in-hex TEM, so its 4-4-7 holds Wall Advantage (mandatory, B9.323). The 4-6-7 moved to the R3 building beside Q4 in Turn 1. Entering Q4 (no in-hex TEM: its WA is mandatory too), or claiming WA there, opens the WA window: the Russians show a non-Dummy unit to keep WA or forfeit it (B9.324), the same window over a Dummy stack.',
    build(f) {
      const map = statics(f.engine.env(f.state)).map;
      f.fortPlace([{ kind: 'roadblock', hex: 'uP4', hidden: false, hexside: sideToward(map, 'uP4', 'uQ4')! }]);
      czSetup(f);
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.467', 3)], ['uR3']);
      f.until('MPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'cz-dummy-move',
    scenarioId: 'asl-testbed-concealment',
    title: 'A Dummy stack moves (A12.11, A12.14)',
    description: 'Russian Turn 1 MPh. The Dummy stack of two "?" in P5 moves as if it held a real unit: Assault Movement out of Open Ground keeps it; Non-Assault Movement or Open Ground in the LOS of a Good Order German within 16 hexes removes it.',
    build(f) {
      czSetup(f);
      f.until('MPh', { turn: 1, attacker: 'ru' });
    },
  },
);

/**
 * T16 setups (ASLRB A12.152-A12.154): every unit placed by name, so nothing stands where a fixture does not want it. The
 * Russians not named wait on hexrow C, the Germans not named on hexrow GG (17 or more hexes from the Russians named); the
 * Fortified Location is `fortified` (one, exactly); `forts` are the Russian fortification counters (none by default).
 */
interface SearchSetup {
  fortified?: string;
  forts?: FortPlacement[];
  ru?: Record<string, string>;
  ge?: Record<string, string>;
  /** Russian units ("def#n") beneath a "?", and Dummy stacks. */
  concealed?: string[];
  dummies?: Record<string, number>;
  /** Russian units ("def#n") set up hidden. */
  hidden?: string[];
}
const RU_T16: [string, number][] = [['ru.L91', 1], ['ru.L80', 1], ['ru.458', 1], ['ru.458', 2], ['ru.447', 1], ['ru.447', 2], ['ru.447', 3], ['ru.447', 4], ['ru.426', 1], ['ru.426', 2], ['ru.228c', 1]];
const GE_T16: [string, number][] = [['ge.L92', 1], ['ge.L81', 1], ['ge.838', 1], ['ge.467', 1], ['ge.467', 2], ['ge.467', 3], ['ge.447', 1], ['ge.447', 2], ['ge.447', 3], ['ge.psw2341', 1]];
const key = (def: string, n: number) => `${def}#${n}`;
const byKey = (f: FixtureBuilder, side: SideId, k: string) => f.unit(side, k.split('#')[0]!, Number(k.split('#')[1] ?? 1));
function searchSetup(f: FixtureBuilder, o: SearchSetup) {
  f.fortify([o.fortified ?? 'uG2']);
  f.fortPlace(o.forts ?? []);
  const ru = o.ru ?? {};
  let c = 1;
  const ruAt: Record<PieceId, HexId> = {};
  for (const [def, n] of RU_T16) {
    ruAt[f.unit('ru', def, n)] = ru[key(def, n)] ?? (c <= 10 ? `uC${c}` : `uD${c - 10}`);
    if (!ru[key(def, n)]) c++;
  }
  const concealed = (o.concealed ?? []).map((k) => byKey(f, 'ru', k));
  const hidden = (o.hidden ?? []).map((k) => byKey(f, 'ru', k));
  // The rest decline the non-OB "?" unless named (A12.12 "may"): what a Search finds is what the fixture says.
  const open = Object.keys(ruAt).filter((id) => !concealed.includes(id) && !hidden.includes(id)).sort();
  f.setup('ru', ruAt, {}, { concealed, dummies: o.dummies ?? {}, ...(hidden.length ? { hidden } : {}), noCz: open });
  const ge = o.ge ?? {};
  let g = 1;
  const geAt: Record<PieceId, HexId> = {};
  for (const [def, n] of GE_T16) {
    geAt[f.unit('ge', def, n)] = ge[key(def, n)] ?? `uGG${g}`;
    if (!ge[key(def, n)]) g++;
  }
  f.setup('ge', geAt, {}, { concealed: [], dummies: {}, noCz: Object.keys(geAt).sort() });
}

/** T16: the German 4-6-7 goes S3-R3-Q4 (and on to `on`) in Turn 1 and the fixture stops at the German Turn 2 MPh. */
function toQ4(f: FixtureBuilder, on: string[] = []) {
  f.until('MPh', { turn: 1, attacker: 'ge' });
  f.move([f.unit('ge', 'ge.467', 3)], ['uR3', 'uQ4', ...on]);
  f.until('MPh', { turn: 2, attacker: 'ge' });
}

/**
 * T16: Germans walk from S3 along the road into the I3-I5 building: Turn 1 to O2, Turn 2 to K3, Turn 3 by J3 into `into`
 * (one stack per entry), and the fixture stops at the German Turn 4 PFPh.
 */
function intoI(f: FixtureBuilder, into: [PieceId[], string | string[]][], after?: () => void) {
  const all = into.flatMap(([u]) => u);
  f.until('MPh', { turn: 1, attacker: 'ge' });
  f.move(all, ['uR2', 'uQ2', 'uP1', 'uO2']);
  f.until('MPh', { turn: 2, attacker: 'ge' });
  f.move(all, ['uN2', 'uM2', 'uL2', 'uK3']);
  f.until('MPh', { turn: 3, attacker: 'ge' });
  for (const [units, to] of into) f.move(units, Array.isArray(to) ? to : ['uJ3', to]);
  after?.();
  f.until('PFPh', { turn: 4, attacker: 'ge' });
}

DEV_FIXTURES.push(
  {
    id: 'search-basic',
    scenarioId: 'asl-testbed-search',
    title: 'Searching from Q4 (A12.152)',
    description: 'German Turn 2 MPh. The 4-6-7 in Q4 has P3 (a "?" over the 9-1 and a 4-5-8), P4 (three "?" over a 4-4-7: two are Dummies) and the Q3 Orchard-Road among its six Accessible hexes. "Search… · 1 MF" on its wheel spends a MF and rolls the Search dr: the Final dr is how many hexes other than Q4 it leaves out, chosen on the map; every Location of the rest is revealed, and the stack is TI.',
    build(f) {
      searchSetup(f, { ru: { 'ru.447#3': 'uP4', 'ru.L91#1': 'uP3', 'ru.458#2': 'uP3' }, ge: { 'ge.467#3': 'uS3' }, concealed: ['ru.447#3', 'ru.L91#1', 'ru.458#2'], dummies: { uP4: 2, uP5: 2 } });
      toQ4(f);
    },
  },
  {
    id: 'search-hidden',
    scenarioId: 'asl-testbed-search',
    title: 'Searching finds a hidden squad (A12.152, A12.31)',
    description: 'German Turn 2 MPh. The 4-6-7 in the P4 Orchard-Road: a Russian 4-4-7 set up HIP in the P3 building. Searched, the 4-4-7 is placed beneath a "?" and loses it at once (Case A/F). The Wire set up hidden in O4 was revealed as the 4-6-7 came into its LOS (A12.33): no Search is needed for a Fortification an enemy can see.',
    build(f) {
      searchSetup(f, { ru: { 'ru.447#2': 'uP3' }, ge: { 'ge.467#3': 'uS3' }, hidden: ['ru.447#2'], forts: [{ kind: 'wire', hex: 'uO4', hidden: true }] });
      toQ4(f, ['uP4']);
    },
  },
  {
    id: 'search-mines',
    scenarioId: 'asl-testbed-search',
    title: 'Searching finds a minefield and a Dummy minefield (A12.152, B28.47, B28.48)',
    description: 'German Turn 2 MPh. The 4-6-7 in the P4 Orchard-Road: a hidden 12-factor A-P minefield in O4 and the Dummy Minefield counter in the P5 building. Searched, O4 gets a Known Minefield counter, strength down (presence only), and the Dummy in P5 is announced and removed.',
    build(f) {
      searchSetup(f, { ge: { 'ge.467#3': 'uS3' }, forts: [{ kind: 'mines', hex: 'uO4', hidden: true, mines: { ap: 12 } }, { kind: 'mines', hex: 'uP5', hidden: false, mines: { known: true, dummy: true } }] });
      toQ4(f, ['uP4']);
    },
  },
  {
    id: 'search-fortified',
    scenarioId: 'asl-testbed-search',
    title: 'Searching reveals a Fortified Location (A12.152, B23.911)',
    description: 'German Turn 2 MPh. The 4-6-7 in Q4: the ground level of P3 is the Fortified Location. Searched, it is revealed, and the other Locations of P3 are shown not to be.',
    build(f) {
      searchSetup(f, { fortified: 'uP3', ge: { 'ge.467#3': 'uS3' } });
      toQ4(f);
    },
  },
  {
    id: 'mopup',
    scenarioId: 'asl-testbed-search',
    title: 'Mopping Up I3-I5 (A12.153)',
    description: 'German Turn 4 PFPh. The 4-6-7 in I3, within two hexes of every ground Location of the I3-I5 Two Story House; a Russian Dummy stack in I5 and a broken 4-4-7 on level 1 of I4. "Mop Up I3-I5" on its wheel makes it TI: the Dummies are removed, the building is secured (Control of every Location), and the 4-4-7 surrenders to it.',
    build(f) {
      searchSetup(f, { fortified: 'uI4', ru: { 'ru.447#4': 'uI4:1' }, ge: { 'ge.467#3': 'uS3' }, dummies: { uI5: 2 } });
      intoI(f, [[[f.unit('ge', 'ge.467', 3)], 'uI3']]);
    },
  },
  {
    id: 'mopup-hidden',
    scenarioId: 'asl-testbed-search',
    title: 'Mopping Up finds a hidden squad and leader (A12.153 EX)',
    description: 'German Turn 4 PFPh, the A12.153 example on I3-I5: German 4-6-7s on the ground of I3 and I4, a broken Russian 4-4-7 on level 1 (set up broken in I4, it has routed upstairs to I3), and a 4-4-7 and the 9-1 set up HIP in I5. The I3 squad Mops Up: the hidden units are placed beneath a "?" in I5, so nothing is secured and the broken unit does not surrender; the Russians may make a Search Casualty dr at -2 (leader, extra HS).',
    build(f) {
      searchSetup(f, { ru: { 'ru.447#4': 'uI4:1', 'ru.447#2': 'uI5', 'ru.L91#1': 'uI5' }, ge: { 'ge.467#3': 'uS3', 'ge.467#2': 'uS3' }, hidden: ['ru.447#2', 'ru.L91#1'] });
      intoI(f, [
        [[f.unit('ge', 'ge.467', 3)], 'uI3'],
        [[f.unit('ge', 'ge.467', 2)], 'uI4'],
      ]);
    },
  },
  {
    id: 'mopup-guards',
    scenarioId: 'asl-testbed-search',
    title: 'Mopping Up: the Guard chosen (A12.153, A20.23)',
    description: 'German Turn 4 PFPh. German 4-6-7s in I3 and I5, a broken Russian 4-4-7 on level 1 of I4. Mopping Up secures the building and the 4-4-7 surrenders "to units of the ATTACKER\'s choice inside that building regardless of their proximity": a Guard handle on each German.',
    build(f) {
      searchSetup(f, { ru: { 'ru.447#4': 'uI4:1' }, ge: { 'ge.467#3': 'uS3', 'ge.467#2': 'uS3' } });
      intoI(f, [
        [[f.unit('ge', 'ge.467', 3)], 'uI3'],
        [[f.unit('ge', 'ge.467', 2)], ['uJ3', 'uJ4', 'uI5']],
      ]);
    },
  },
  {
    id: 'mopup-barred',
    scenarioId: 'asl-testbed-search',
    title: 'Mopping Up refused: a Known unbroken enemy in the building (A12.153)',
    description: 'German Turn 4 PFPh. The 4-6-7 in I3 and a 4-4-7 in J4; a Russian 4-4-7 holds level 1 of I5, its "?" dropped in the German Turn 3 DFPh and not regained in the J4 squad\'s LOS. Mop Up is greyed: "a Known unbroken enemy unit is in the building".',
    build(f) {
      searchSetup(f, { ru: { 'ru.447#2': 'uI5:1' }, ge: { 'ge.467#3': 'uS3', 'ge.447#1': 'uS3' } });
      const r = f.unit('ru', 'ru.447', 2);
      intoI(
        f,
        [
          [[f.unit('ge', 'ge.467', 3)], 'uI3'],
          [[f.unit('ge', 'ge.447', 1)], 'uJ4'],
        ],
        () => {
          f.until('DFPh', { turn: 3, attacker: 'ge' });
          if (f.state.pieces[r]?.tags['concealed']) f.act({ type: 'conceal.drop', units: [r] });
        },
      );
    },
  },
);

/**
 * T17 setups (ASLRB A12.2, A12.11, A12.3, A12.34): every unit placed by name, the Russians not named on hexrow C (then D),
 * the Germans not named on hexrow GG (then FF), 17 or more hexes from the Russians named and out of their LOS where a
 * fixture says so. Units decline the non-OB "?" unless `concealed` names them; `vca` faces vehicles; `guns` gives each Gun
 * (by "def#n") its Covered Arc and HIP.
 */
export interface T17Setup {
  ru?: Record<string, string>;
  ge?: Record<string, string>;
  /** Russian units ("def#n") beneath an OB "?"; `big`: their Locations whose "?" is 5/8". */
  concealed?: string[];
  big?: string[];
  dummies58?: Record<string, { n: number; claim: 'vehicle' | 'gun'; ca: number }>;
  hidden?: string[];
  vca?: Record<string, number>;
  guns?: Record<string, { ca: number; hip?: boolean }>;
  /** German units ("def#n") beneath an OB "?". */
  geConcealed?: string[];
}
const RU_T17: [string, number][] = [['ru.L91', 1], ['ru.L80', 1], ['ru.458', 1], ['ru.458', 2], ['ru.447', 1], ['ru.447', 2], ['ru.447', 3], ['ru.447', 4], ['ru.426', 1], ['ru.426', 2], ['ru.228c', 1], ['ru.228c', 2], ['ru.T34M41', 1]];
const GE_T17: [string, number][] = [['ge.L92', 1], ['ge.L81', 1], ['ge.838', 1], ['ge.467', 1], ['ge.467', 2], ['ge.467', 3], ['ge.447', 1], ['ge.447', 2], ['ge.447', 3], ['ge.psw2341', 1], ['ge.pzivf2', 1], ['ge.228c', 1]];
export function t17Setup(f: FixtureBuilder, o: T17Setup = {}) {
  const ru = o.ru ?? {};
  let c = 1;
  const ruAt: Record<PieceId, HexId> = {};
  for (const [def, n] of RU_T17) {
    ruAt[f.unit('ru', def, n)] = ru[key(def, n)] ?? (c <= 10 ? `uC${c}` : `uD${c - 10}`);
    if (!ru[key(def, n)]) c++;
  }
  const concealed = (o.concealed ?? []).map((k) => byKey(f, 'ru', k));
  const hidden = (o.hidden ?? []).map((k) => byKey(f, 'ru', k));
  const open = Object.keys(ruAt).filter((id) => !concealed.includes(id) && !hidden.includes(id)).sort();
  const guns = (side: SideId, spec: Record<string, { ca: number; hip?: boolean }>, defs: string[]) =>
    Object.fromEntries(defs.map((d) => { const s = spec[d] ?? { ca: 0 }; return [byKey(f, side, d), { ca: s.ca, ...(s.hip ? { hip: true } : {}) }]; }));
  const vehicles = (side: SideId, defs: string[]) => Object.fromEntries(defs.map((d) => [byKey(f, side, d), { vca: o.vca?.[d] ?? 0 }]));
  f.setup('ru', ruAt, {}, {
    concealed,
    dummies: {},
    ...(o.big?.length ? { big: o.big } : {}),
    ...(o.dummies58 ? { dummies58: o.dummies58 } : {}),
    ...(hidden.length ? { hidden } : {}),
    noCz: open,
    guns: guns('ru', o.guns ?? {}, ['ru.AT45L#1', 'ru.AT45L#2']),
    vehicles: vehicles('ru', ['ru.T34M41#1']),
  });
  const ge = o.ge ?? {};
  let g = 1;
  const geAt: Record<PieceId, HexId> = {};
  for (const [def, n] of GE_T17) {
    geAt[f.unit('ge', def, n)] = ge[key(def, n)] ?? (g <= 10 ? `uGG${g}` : `uFF${g - 10}`);
    if (!ge[key(def, n)]) g++;
  }
  const geConcealed = (o.geConcealed ?? []).map((k) => byKey(f, 'ge', k));
  f.setup('ge', geAt, {}, { concealed: geConcealed, dummies: {}, noCz: Object.keys(geAt).filter((id) => !geConcealed.includes(id)).sort(), guns: guns('ge', o.guns ?? {}, ['ge.AT50L#1']), vehicles: vehicles('ge', ['ge.pzivf2#1', 'ge.psw2341#1']) });
}

DEV_FIXTURES.push(
  {
    id: 'cz58-setup',
    scenarioId: 'asl-testbed-concealment-vehicles',
    title: 'Setting up 5/8" "?" and a T-34 beneath one (A12.2, A12.11)',
    description: 'The Russian setup, before anything is placed: the tray holds 8 OB "?". Any of them may be 5/8": "Make this \'?\' 5/8"" over a stack, "Add a 5/8" Dummy stack" as a vehicle or an Emplaced Gun, faced on the map. The T-34 may take an OB "?" in red terrain, an orchard-road hex (J5-J8, K8, M6, N5, O5, P4) counting for it (A12.2), or set up HIP there with one squad (SSR 1); either Gun may hide by A12.34.',
    build() {},
  },
  {
    id: 'cz58-move',
    scenarioId: 'asl-testbed-concealment-vehicles',
    title: 'A concealed T-34 and the vehicle row (A12.2, A12.121)',
    description: 'Russian Turn 1 MPh. The T-34 waits beneath its 5/8" "?" in the L10 woods; the German 4-6-7 in X5 sees L10 at 12 hexes, the one in CC10 sees the K8 orchard-road at 18. In the woods a LOS alone costs nothing; starting it (1 MP) costs the "?" in that Good Order LOS at any range (Case B), a TCA change only within 16 hexes (Case D); on the K8 orchard-road it would be in Open Ground to a LOS along the road (Case H).',
    build(f) {
      t17Setup(f, { ru: { 'ru.T34M41#1': 'uL10' }, concealed: ['ru.T34M41#1'], ge: { 'ge.467#1': 'uX5', 'ge.467#2': 'uCC10' }, vca: { 'ru.T34M41#1': 4 } });
      f.until('MPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'cz58-dummy',
    scenarioId: 'asl-testbed-concealment-vehicles',
    title: 'A 5/8" Dummy stack claiming a vehicle beside the road (A12.11)',
    description: 'Russian Turn 1 MPh. A 5/8" Dummy stack of two "?" claiming a vehicle stands in the N4 building beside the road; the German seat sees a 5/8" "?" with a Covered Arc, as it would a concealed vehicle. Its wheel offers "Moves as a T-34 M41": it drives with that type\'s MP, costs and VCA, the German reading only the MP spent, and is removed wherever a T-34 would lose its "?" (A12.11). The PzKpfw IVF2 waits beneath its "?" in the T4 woods, seeing N4 and the road: a concealed watcher costs no "?" (A12.14), so it may fire Defensive First Fire at the stack as it starts (a moving vehicle, Case J); the Known 4-6-7 in S2 sees O5 and N5 but not N4 or O4, so spending MP there removes the stack (Case B). It faces O4, which the PzKpfw sees and the 4-6-7 does not: there the PzKpfw\'s Defensive First Fire reads the moving target (Case J). With the PzKpfw\'s "Unmask to strip" order On (the default), its "?" unmasks as the stack starts and the stack is removed at once (A12.14): set it Off, or answer No in "Ask each time", to see the shot.',
    build(f) {
      const map = statics(f.engine.env(f.state)).map;
      t17Setup(f, { dummies58: { uN4: { n: 2, claim: 'vehicle', ca: nearestSpine(map.hex('uN4')!.cube, 0, map.hex('uO4')!.cube) ?? 3 } }, ge: { 'ge.pzivf2#1': 'uT4', 'ge.467#1': 'uS2' }, geConcealed: ['ge.pzivf2#1'], vca: { 'ge.pzivf2#1': nearestSpine(map.hex('uT4')!.cube, 0, map.hex('uN4')!.cube) ?? 4 } });
      f.until('MPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'cz58-fire',
    scenarioId: 'asl-testbed-concealment-vehicles',
    title: 'Fire at a concealed Gun of Small Target Size (A12.2)',
    description: 'German Turn 1 PFPh. A Known Russian 4-4-7 and, beneath a 5/8" "?", the 2-2-8 crew with its 45L AT Gun (Small Target Size) share the K7 building; the PzKpfw IVF2 in S4, 8 hexes off with a LOS, may fire at them. The Target Size and Emplacement DRM of the concealed Gun are secret: shown only if they turn a miss into a hit or back (A12.2, A12.11), and a Small Target turning a hit into a miss keeps the "?".',
    build(f) {
      const map = statics(f.engine.env(f.state)).map;
      t17Setup(f, { ru: { 'ru.447#1': 'uK7', 'ru.228c#1': 'uK7' }, concealed: ['ru.228c#1'], ge: { 'ge.pzivf2#1': 'uS4' }, vca: { 'ge.pzivf2#1': nearestSpine(map.hex('uS4')!.cube, 0, map.hex('uK7')!.cube) ?? 3 }, guns: { 'ru.AT45L#1': { ca: 0 } } });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'hip-vehicle-entry',
    scenarioId: 'asl-testbed-concealment-vehicles',
    title: 'A vehicle beside a hidden squad\'s Location (A12.41)',
    description: 'German Turn 1 MPh. The Russian 4-5-8 is hidden in the orchard of P4 (Concealment Terrain in August); the PzKpfw IVF2 has driven from S5 to Q5 and may go on. Entering P4 (an orchard-road, not a woods-road) opens the PAATC window to the Russians whether or not a hidden unit is there, as the card lets them hide in P4: a hidden squad reveals itself or takes the PAATC; passed, it stays hidden (A12.41, A12.3; Q&A [K33-ML] to A12.41).',
    build(f) {
      t17Setup(f, { ru: { 'ru.458#2': 'uP4' }, hidden: ['ru.458#2'], ge: { 'ge.pzivf2#1': 'uS5' }, vca: { 'ge.pzivf2#1': 4 } });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      drive(f, f.unit('ge', 'ge.pzivf2'), ['uR5', 'uQ5'], false);
    },
  },
  {
    id: 'hip-gun-open',
    scenarioId: 'asl-testbed-concealment-vehicles',
    title: 'A Gun hidden out of Concealment Terrain (A12.34)',
    description: 'German Turn 1 MPh. The second 45L AT Gun and its crew set up hidden in the Open Ground of E3, out of every German LOS (A12.34 allows it there only so). The German 4-6-7 in W2 steps to V1: 17 hexes off with a LOS, the Gun and crew go beneath a 5/8" "?" at once, at any range.',
    build(f) {
      t17Setup(f, { ru: { 'ru.228c#2': 'uE3' }, ge: { 'ge.467#1': 'uW2' }, guns: { 'ru.AT45L#2': { ca: 0, hip: true } } });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'hip-acts',
    scenarioId: 'asl-testbed-concealment-vehicles',
    title: 'A hidden squad fires at 18 hexes (A12.31, A12.14)',
    description: 'Russian Turn 1 PFPh. The Russian 4-5-8 with its MMG and the 9-1 are hidden in the J0 woods; a German 4-6-7 stands in AA10, 18 hexes off with a LOS. The 9-1 directing the MMG beyond 16 hexes (A9.4), firing places both beneath a "?" first (A12.31), and at 18 hexes the Concealment Table lets them keep it (A12.14: an activity costs it within 16 hexes only).',
    build(f) {
      t17Setup(f, { ru: { 'ru.458#1': 'uJ0', 'ru.L91#1': 'uJ0' }, hidden: ['ru.458#1', 'ru.L91#1'], ge: { 'ge.467#1': 'uAA10' } });
      f.until('PFPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'street-hidden',
    scenarioId: 'asl-testbed-concealment-vehicles',
    title: 'Street Fighting from a hidden squad\'s building (A11.8, A12.3)',
    description: 'German Turn 1 MPh. A Russian 4-4-7 is hidden in the M7 building beside the M8 road; the PzKpfw IVF2 drives along the road from S8 to P8. Entering N8 or M8 opens the Street Fighting offer to the Russians whether or not a hidden unit is there (A12.1 footnote 18): the card lets them hide in M7.',
    build(f) {
      t17Setup(f, { ru: { 'ru.447#2': 'uM7' }, hidden: ['ru.447#2'], ge: { 'ge.pzivf2#1': 'uS8' }, vca: { 'ge.pzivf2#1': 3 } });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      drive(f, f.unit('ge', 'ge.pzivf2'), ['uR7', 'uQ8', 'uP8'], false);
    },
  },
  {
    id: 'cz58-force',
    scenarioId: 'asl-testbed-concealment-vehicles',
    title: 'Forcing out a hidden T-34 on a road and a hidden Gun in the open (A12.14, A12.2, A12.34)',
    description:
      'Both sides set up; the first Rally Phase begins. The T-34 hides on the P4 orchard-road and the second 45L AT Gun with its crew in the Open Ground of O6, out of the LOS of every German Good Order unit in the open. Two German 4-6-7s wait beneath their "?" in the V10 and T3 woods: V10 sees O6, T3 sees P4 along the road. The force-out window opens to the Germans at the start of the first RPh (A12.34 "e.g., at the start of the first RPh"), as their "?" stacks see Locations where the card lets the Russians hide a vehicle on a road or a Gun out of Concealment Terrain, whether one is there or not: unmasked, a real unit seeing the hidden unit is shown momentarily and forces it out (the T-34 revealed, on the road in Open Ground to a LOS along it, A12.2; the Gun beneath a "?", A12.34).',
    build(f) {
      t17Setup(f, { ru: { 'ru.T34M41#1': 'uP4', 'ru.228c#2': 'uO6' }, hidden: ['ru.T34M41#1'], vca: { 'ru.T34M41#1': 1 }, guns: { 'ru.AT45L#2': { ca: 1, hip: true } }, ge: { 'ge.467#1': 'uV10', 'ge.467#2': 'uT3' }, geConcealed: ['ge.467#1', 'ge.467#2'] });
    },
  },
  {
    id: 'cz58-hinder',
    scenarioId: 'asl-testbed-concealment-vehicles',
    title: 'Fire through a 5/8" "?" that may be an AFV (D9.4)',
    description:
      'German Turn 1 PFPh. A 5/8" Dummy stack claiming a vehicle stands in the P3 orchard, between the German 4-6-7s and 4-4-7 in S5 and the Known Russian 4-4-7 in N3, all at ground level. An AFV there would be a +1 Hindrance to the shot (D9.4): the German is told nothing of it unless it would change the result, and then a real AFV is shown, while a Dummy stack, which cannot show, is removed and the attack resolved without it (A12.11).',
    build(f) {
      t17Setup(f, { ru: { 'ru.447#1': 'uN3' }, dummies58: { uP3: { n: 2, claim: 'vehicle', ca: 1 } }, ge: { 'ge.467#1': 'uS5', 'ge.467#2': 'uS5', 'ge.447#1': 'uS5' } });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'hip-rout',
    scenarioId: 'asl-testbed-concealment-vehicles',
    title: 'A broken unit beside a hidden squad in the RtPh (A10.533, A12.32)',
    description:
      'German Turn 1 Rout Phase, the German rout step. The German 4-6-7 walked to Q5, beside the P4 orchard where the Russian 4-5-8 hides, and broke voluntarily in the LOS and Normal Range of the Known Russian 4-4-7 in N4 (A10.41). The Interdict window is open to the Russians, as the card lets them hide in P4 whether a unit is there or not: unmasked now, the 4-5-8 comes out beneath a "?" and forfeits it (A12.32, A10.533), Known and ADJACENT to the 4-6-7, which must rout away, subject to its Interdiction; kept hidden, it may wait for the rout to end in its LOS, when the window opens again, and the German must then rout on if it can, or Surrender or be eliminated for Failure to Rout (Q&A to A10.5 & A12.3).',
    build(f) {
      t17Setup(f, { ru: { 'ru.458#2': 'uP4', 'ru.447#1': 'uN4' }, hidden: ['ru.458#2'], ge: { 'ge.467#1': 'uS5' } });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      const g = f.unit('ge', 'ge.467', 1);
      f.move([g], ['uR5', 'uQ5']);
      f.until('RtPh', { turn: 1, attacker: 'ge' });
      f.act({ type: 'rout.volBreak', unit: g });
      // The step ends by itself once no unit is left to break.
      if (legalNow(f, 'rout.volBreakDone')) f.act({ type: 'rout.volBreakDone' });
    },
  },
);

/* ----------------------------------------------------------------------------- Snipers (full ASL A14) */

/** A decision of a Sniper sequence (ASLRB A14.2-A14.4): its windows, the target choices and the repositioning. */
const isSniperDecision = (d: Decision | undefined): boolean =>
  !!d && (d.kind === SNIPER_CHOICE_DECISION || d.kind === SNIPER_REPOSITION_DECISION || (d.kind === CZ_WINDOW && String(d.data?.['window'] ?? '').startsWith('sniper')));
const windowOf = (d: Decision | undefined): string | undefined => (d?.kind === CZ_WINDOW ? String(d.data?.['window'] ?? '') : undefined);

/** What the look-ahead stops at: a position after an action (`events`: that action's). */
type SniperWant = (engine: Engine, state: GameState, events: GameEvent[]) => boolean;

/**
 * The answers looked at for a decision of a Sniper sequence: both to the forfeit window (attacking first), every target
 * choice, no Check or the Check by every eligible unit, the reveal window's standing order, the first hex to reposition to.
 */
function sniperAnswers(engine: Engine, state: GameState, d: Decision): Step[] {
  if (d.kind === SNIPER_CHOICE_DECISION) return ((d.data?.['choices'] as string[] | undefined) ?? []).slice(0, 4).map((choice) => ({ type: 'sniper.choose', choice }));
  if (d.kind === SNIPER_REPOSITION_DECISION) return [passAction(engine, state)];
  const w = windowOf(d);
  if (w === 'sniperForfeit') return [{ type: 'cz.window', choice: { yes: false } }, { type: 'cz.window', choice: { yes: true } }];
  if (w === 'sniperCheck') {
    // No Check, every eligible unit, then each other set of them (the set decides the DRM, A14.4).
    const units = (d.data?.['units'] as string[] | undefined) ?? [];
    const subsets = engine.legalActions(state, d.owner).map((a) => ((a as unknown as { choice: { units: string[] } }).choice.units ?? []));
    const key = (u: string[]) => [...u].sort().join(',');
    const rest = subsets.filter((u) => u.length && key(u) !== key(units));
    return [{ type: 'cz.window', choice: { units: [] } }, ...(units.length ? [{ type: 'cz.window', choice: { units } }] : []), ...rest.map((u) => ({ type: 'cz.window', choice: { units: u } }))];
  }
  return [passAction(engine, state)];
}

/** The decisions a fire's aftermath is followed through: anything but the next order of a side (a phase or a First Fire call). */
const quiet = (d: Decision | undefined) => !d || d.kind === 'phase' || d.kind === 'firstFire';

/**
 * Look ahead from `state` along `first` and the Sniper sequence it may call for, trying each answer `sniperAnswers` lists, and
 * passing any other decision of the aftermath, until `want` holds after an action: the actions to there, or null. Nothing
 * is submitted for real; the dice are the game's own (the state carries them), so a position the rules reach is reached.
 */
function sniperLookAhead(engine: Engine, state: GameState, first: Step, want: SniperWant, budget: { n: number }): Step[] | null {
  const go = (s: GameState, step: Step, path: Step[], depth: number): Step[] | null => {
    if (budget.n-- <= 0 || depth > 16) return null;
    const d = engine.currentDecision(s);
    if (!d) return null;
    const full = { ...step, side: d.owner, decisionId: d.id } as Action;
    if (engine.validate(s, full)) return null;
    const t = engine.submit(s, full);
    const p = [...path, step];
    if (want(engine, t.state, t.events)) return p;
    if (t.state.result) return null;
    const nd = engine.currentDecision(t.state);
    // Only an attack whose Sniper dr is effective (or a sequence already under way) is worth following further.
    if (isSniperDecision(nd)) {
      for (const a of sniperAnswers(engine, t.state, nd!)) {
        const r = go(t.state, a, p, depth + 1);
        if (r) return r;
      }
      return null;
    }
    if (quiet(nd)) return null;
    return go(t.state, passAction(engine, t.state), p, depth + 1);
  };
  return go(state, first, [], 0);
}

/** Where every unit of `side` on the map stands (a held SW: its holder's hex). */
function hexOfPiece(state: GameState, id: PieceId): HexId | null {
  const p = state.pieces[id];
  if (!p) return null;
  if (p.loc.kind === 'hex') return p.loc.hex;
  return p.loc.kind === 'held' ? hexOfPiece(state, p.loc.by) : null;
}

/**
 * The fire orders open to the side whose decision is pending, one per unit or SW alone, at the nearest enemy-occupied hex it
 * may fire at: a fire phase's `fire`, or Defensive First Fire (`defFire`) at the moving stack. At most `max`.
 */
function fireOrders(f: { engine: Engine; state: GameState }, max: number): Step[] {
  const d = f.engine.currentDecision(f.state);
  if (!d || f.state.result) return [];
  const ms = moveState(f.engine.env(f.state));
  const type = d.kind === 'firstFire' ? 'defFire' : d.kind === 'phase' && ['PFPh', 'DFPh', 'AFPh'].includes(f.state.phase) ? 'fire' : null;
  if (!type) return [];
  const map = statics(f.engine.env(f.state)).map;
  const side = d.owner;
  const mine = Object.values(f.state.pieces).filter((p) => p.side === side && (p.loc.kind === 'hex' || p.loc.kind === 'held')).sort(byId);
  const enemyHexes = [...new Set(Object.values(f.state.pieces).filter((p) => p.side !== side && p.loc.kind === 'hex').map((p) => (p.loc as { hex: HexId }).hex))];
  const out: Step[] = [];
  for (const p of mine) {
    const decl = p.loc.kind === 'hex' ? { units: [p.id], sw: [] as PieceId[] } : { units: [] as PieceId[], sw: [p.id] };
    const from = hexOfPiece(f.state, p.id);
    if (!from) continue;
    const targets = type === 'defFire' ? (ms?.hex ? [ms.hex] : []) : enemyHexes.sort((a, b) => map.distance(from, a) - map.distance(from, b) || (a < b ? -1 : 1));
    const target = targets.find((t) => !f.engine.validate(f.state, { type, decl: { ...decl, target: t }, side, decisionId: d.id } as Action));
    if (!target) continue;
    out.push({ type, decl: { ...decl, target } });
    if (out.length >= max) break;
  }
  return out;
}

/** In the MPh, the mover's next step: start the next stack of `side` that may move, step toward the enemy, or end the move. */
function moveOrder(f: FixtureBuilder): Step | null {
  const d = f.engine.currentDecision(f.state);
  if (!d || d.kind !== 'phase' || f.state.phase !== 'MPh') return null;
  const legal = f.engine.legalActions(f.state, d.owner);
  const ms = moveState(f.engine.env(f.state));
  if (!ms?.hex) {
    const start = legal.find((a) => a.type === 'move.start' && (a['units'] as string[] | undefined)?.length);
    if (!start) return null;
    const { side: _s, decisionId: _d, ...rest } = start;
    return rest as Step;
  }
  const map = statics(f.engine.env(f.state)).map;
  const enemy = Object.values(f.state.pieces).filter((p) => p.side !== d.owner && p.loc.kind === 'hex').map((p) => (p.loc as { hex: HexId }).hex);
  const near = (h: HexId) => Math.min(...enemy.map((e) => map.distance(hexOfLoc(h), e)));
  const here = near(ms.hex as HexId);
  const step = legal.filter((a) => a.type === 'move.step' && typeof a['to'] === 'string' && near(a['to'] as HexId) < here && near(a['to'] as HexId) > 0).sort((a, b) => near(a['to'] as HexId) - near(b['to'] as HexId))[0];
  if (step) return { type: 'move.step', to: step['to'] };
  return legal.some((a) => a.type === 'move.end') ? { type: 'move.end' } : null;
}

/**
 * Play the game on with ordinary orders until a Sniper sequence `want` accepts comes up, and stop there (ASLRB A14.1-A14.4):
 * each side fires in its fire phases, one unit or SW at a time at the nearest enemy, and in the MPh (`moves`) the mover's
 * stacks step toward the enemy while the DEFENDER's units fire at them. Before each order the rules are run ahead on the
 * game's own dice for each order open and each answer of the Sniper sequence it calls for; the first that reaches `want` is
 * played. Otherwise one order is played (attacking with an effective dr, no Sniper Check) and the search goes on, for at most
 * `turns` Game Turns. False when the dice never gave it.
 */
/**
 * The orders (and Sniper answers) from `state` to a position `want` accepts: each order looked ahead at, and with `deep`
 * each order played first (its Sniper sequence answered by default) and every order after it looked ahead at too, which
 * meets the same dice at other rolls. Null when none does.
 */
function seekFrom(engine: Engine, state: GameState, orders: Step[], want: SniperWant, budget: { n: number }, deep: boolean): Step[] | null {
  for (const order of orders) {
    const path = sniperLookAhead(engine, state, order, want, budget);
    if (path) return path;
  }
  if (!deep) return null;
  for (const first of orders) {
    // The first order played to its end, a Sniper sequence it calls for answered as `seekSniper` answers one.
    const steps: Step[] = [];
    let s = state;
    let step: Step | null = first;
    for (let guard = 0; step && guard < 30 && budget.n-- > 0; guard++) {
      const d = engine.currentDecision(s)!;
      const full = { ...step, side: d.owner, decisionId: d.id } as Action;
      if (engine.validate(s, full)) break;
      const t = engine.submit(s, full);
      s = t.state;
      steps.push(step);
      if (want(engine, s, t.events)) return steps;
      const nd = engine.currentDecision(s);
      if (s.result || !nd || quiet(nd)) break;
      step = windowOf(nd) === 'sniperForfeit' ? { type: 'cz.window', choice: { yes: false } } : passAction(engine, s);
    }
    if (!steps.length || s.result) continue;
    for (const order of fireOrders({ engine, state: s }, 6)) {
      const path = sniperLookAhead(engine, s, order, want, budget);
      if (path) return [...steps, ...path];
    }
  }
  return null;
}

function seekSniper(f: FixtureBuilder, want: SniperWant, o: { turns?: number; moves?: boolean; firePhases?: boolean; deep?: boolean } = {}): boolean {
  const lastTurn = f.state.turn + (o.turns ?? 3);
  const budget = { n: o.deep ? 60000 : 20000 };
  for (let guard = 0; guard < 4000 && !f.state.result && f.state.turn <= lastTurn; guard++) {
    const d = f.engine.currentDecision(f.state);
    if (!d) return false;
    if (isSniperDecision(d)) {
      // A sequence a played order called for and `want` did not ask for: its default answers.
      const w = windowOf(d);
      f.act(w === 'sniperForfeit' ? { type: 'cz.window', choice: { yes: false } } : passAction(f.engine, f.state));
      continue;
    }
    const firing = d.kind === 'firstFire' ? o.moves : o.firePhases !== false;
    const orders = firing ? fireOrders(f, 6) : [];
    const path = seekFrom(f.engine, f.state, orders, want, budget, o.deep ?? false);
    if (path) {
      for (const step of path) f.act(step);
      return true;
    }
    if (orders.length) {
      // The order played is the last listed (a SW alone, when there is one): the fewer casualties, the longer the game lasts.
      f.act(orders[orders.length - 1]!);
      continue;
    }
    const move = o.moves ? moveOrder(f) : null;
    if (move) {
      f.act(move);
      continue;
    }
    f.pass();
  }
  return false;
}

/** A Sniper Check has just been made with `result` (ASLRB A14.4). */
const checkGives = (result: 'pinned' | 'eliminated'): SniperWant => (_engine, _state, events) => events.some((e) => e.type === 'asl.sniper.check' && (e.payload as { result: string }).result === result);

/**
 * Seek a Sniper Check with `result`, and stop at its window when the Check by every eligible unit gives it (the player makes
 * it there), else just after the Check the look-ahead found (a set of the units: its result is shown).
 */
function seekCheck(f: FixtureBuilder, result: 'pinned' | 'eliminated'): boolean {
  const want = checkGives(result);
  const allUnits: SniperWant = (engine, state) => {
    const d = engine.currentDecision(state);
    const units = windowOf(d) === 'sniperCheck' ? ((d!.data?.['units'] as string[] | undefined) ?? []) : [];
    if (!units.length) return false;
    const t = engine.submit(state, { type: 'cz.window', choice: { units }, side: d!.owner, decisionId: d!.id } as Action);
    return want(engine, t.state, t.events);
  };
  return seekSniper(f, (engine, state, events) => allUnits(engine, state, events) || want(engine, state, events), { turns: 5, deep: true });
}
/** The pending decision is the Sniper player's target choice of this step (ASLRB A14.2, A14.21). */
const choiceStep = (step: 'hex' | 'location' | 'pick' | 'tie'): SniperWant => (engine, state) => {
  const d = engine.currentDecision(state);
  return d?.kind === SNIPER_CHOICE_DECISION && d.data?.['step'] === step;
};
/** The pending decision is an effective Sniper dr's forfeit window (ASLRB A14.2), in `phase` when given. */
const forfeitOpen = (phase?: string): SniperWant => (engine, state) => windowOf(engine.currentDecision(state)) === 'sniperForfeit' && (!phase || state.phase === phase);

/** A Sniper fixture starts from the test bed as set up, the German Turn 1 PFPh (the Snipers placed, A14.2). */
function sniperStart(f: FixtureBuilder) {
  testbedSetup(f, TESTBED_FORTIFIED);
  f.until('PFPh', { turn: 1, attacker: 'ge' });
}
/**
 * The T13 firing line (Russian stacks in the open on hexrow P, German stacks beside them on Q), the German Turn 1 PFPh: the
 * German fire brings many Russian MCs, whose DR of 7 calls for the German Sniper against Russians that have neither fired
 * nor moved, so a Sniper Check is often theirs to make (A14.1, A14.4).
 */
function sniperLineStart(f: FixtureBuilder) {
  hobLineSetup(f);
  f.until('PFPh', { turn: 1, attacker: 'ge' });
}
/** The DEFENDER's Sniper in the first hex its placement allows, the German's in the one closest to `hex` (A14.2). */
function placeSniperNear(f: FixtureBuilder, hex: HexId) {
  for (let guard = 0; guard < 4; guard++) {
    const d = f.engine.currentDecision(f.state);
    if (d?.kind !== SNIPER_PLACE_DECISION) return;
    const env = f.engine.env(f.state);
    const map = statics(env).map;
    const hexes = sniperPlacement(env, d.owner).hexes;
    const to = d.owner === 'ge' ? [...hexes].sort((a, b) => map.distance(a, hex) - map.distance(b, hex) || (a < b ? -1 : 1))[0] : hexes[0];
    if (!to) throw new Error(`Fixture: no hex for the ${d.owner} Sniper counter`);
    f.act({ type: 'sniper.place', hex: to });
  }
}
const SNIPER_DICE = 'The dice are the game\'s own: the script plays ordinary orders, running the rules ahead on those dice for each order open and each answer of the Sniper sequence it calls for, until they give this. If they never do within the turns searched, the fixture says so: load it into a new match (other dice).';
const sought = (f: FixtureBuilder, ok: boolean, what: string) => {
  if (!ok) throw new Error(`Fixture: the dice gave no ${what} within the turns searched (stopped in ${f.state.phase} of Turn ${f.state.turn}${f.state.result ? ', the game over' : ''})`);
};

DEV_FIXTURES.push(
  {
    id: 'sniper-forfeit-ask',
    scenarioId: 'asl-testbed',
    title: 'Snipers: the forfeit window, asked (A14.2)',
    description:
      `Set the windows to "Ask each time" (Settings) before loading. Fire goes on until a DR of 7 calls for a Sniper and its dr is effective (1 or 2): the Sniper's owner sees the dr on the Sniper card, then the ATTACK and FORFEIT · MOVE THE SNIPER handles at the counter. FORFEIT puts the green hexes of its placement on the map to reposition it; ATTACK goes on to the Random Location DR. ${SNIPER_DICE}`,
    build(f) {
      sniperStart(f);
      sought(f, seekSniper(f, forfeitOpen()), 'effective Sniper dr');
    },
  },
  {
    id: 'sniper-check-pin',
    scenarioId: 'asl-testbed-hob',
    title: 'Snipers: a Sniper Check that pins the Sniper (A14.4, A14.31)',
    description:
      `The T13 firing line (Russians in the open on hexrow P, Germans beside them on Q): the fire goes on until a Sniper Check will roll a Final DR of 3. When every eligible unit making it does, the fixture stops at the Check window: JOIN CHECK on every unit, then SNIPER CHECK · DRM. Otherwise it stops just after the Check the units that roll the 3 made. Either way the Sniper is pinned (its counter turns to its red-on-white face, the HUD marks it PINNED, the card and the log say SNIPER PINNED) and the units become TI. ${SNIPER_DICE}`,
    build(f) {
      sniperLineStart(f);
      sought(f, seekCheck(f, 'pinned'), 'Sniper Check that pins');
    },
  },
  {
    id: 'sniper-check-kill',
    scenarioId: 'asl-testbed-hob',
    title: 'Snipers: a Sniper Check that eliminates the Sniper (A14.4)',
    description:
      `As sniper-check-pin (the same firing line), for a Final DR of 2 or less: stopped at the window when every eligible unit making the Check rolls it (JOIN CHECK on every unit, then SNIPER CHECK · DRM), else just after the Check that did. The Sniper is eliminated and its side's SAN goes down by one (the HUD shows it). ${SNIPER_DICE}`,
    build(f) {
      sniperLineStart(f);
      sought(f, seekCheck(f, 'eliminated'), 'Sniper Check that eliminates');
    },
  },
  {
    id: 'sniper-pinned',
    scenarioId: 'asl-testbed-hob',
    title: 'Snipers: a pinned Sniper may not forfeit (A14.31)',
    description:
      `On the firing line of sniper-check-pin, fire goes on until a side's Sniper is pinned in that side's own Player Turn, with the decision back to that side. Right-click its Sniper counter: "Sniper orders…" shows "Forfeit an effective dr to reposition" greyed, with the reason (a pinned Sniper forfeits every further attack and repositioning that Player Turn). The HUD marks it PINNED; it is unpinned as the next Player Turn begins. ${SNIPER_DICE}`,
    build(f) {
      sniperLineStart(f);
      const pinnedOwn: SniperWant = (engine, state) => {
        const d = engine.currentDecision(state);
        return !!d && d.kind === 'phase' && d.owner === state.attacker && sniperPinned(engine.env(state), state.attacker);
      };
      sought(f, seekSniper(f, pinnedOwn, { turns: 5, deep: true }), 'Sniper pinned in its own Player Turn');
    },
  },
  {
    id: 'sniper-step-location',
    scenarioId: 'asl-testbed',
    title: 'Snipers: the Sniper player chooses the Location (A14.2)',
    description: `Russian squads stand on both levels of the K4 and K5 buildings. Fire goes on until a Sniper's target hex holds eligible targets in more than one Location (a building's ground level and an upper level): its owner chooses the Location, a handle on each. ${SNIPER_DICE}`,
    build(f) {
      // The 9-1's building holds a squad upstairs too (K4 ground and level 1): a Sniper attack there asks which Location.
      f.holdSnipers = true;
      testbedSetupWith(f, TESTBED_FORTIFIED, { 'ru.447#1': 'uK4:1', 'ru.447#2': 'uK5', 'ru.426#1': 'uK5:1' });
      placeSniperNear(f, 'uK4');
      f.until('PFPh', { turn: 1, attacker: 'ge' });
      sought(f, seekSniper(f, choiceStep('location'), { turns: 5, deep: true }), 'choice of Location');
    },
  },
  {
    id: 'sniper-step-hex',
    scenarioId: 'asl-testbed',
    title: 'Snipers: the Sniper player chooses among equidistant hexes (A14.21)',
    description: `Fire goes on until a Sniper's target hex holds no target and two or more hexes closest to it tie at the lowest TEM: its owner chooses one, lit green on the map. ${SNIPER_DICE}`,
    build(f) {
      sniperStart(f);
      sought(f, seekSniper(f, choiceStep('hex'), { turns: 5, deep: true }), 'choice among equidistant hexes');
    },
  },
  {
    id: 'sniper-step-pick',
    scenarioId: 'asl-testbed',
    title: 'Snipers: the Sniper may choose the enemy Sniper counter (A14.2, A14.31)',
    description: `The Russian Sniper counter is placed beside a Russian squad, which moves into its hex in the Russian Turn 1 MPh. Fire goes on until a German Sniper attack comes to that hex: the German may choose the enemy Sniper (A14.31: its counter is part of every Location in its hex), or Random Selection among the units. ${SNIPER_DICE}`,
    build(f) {
      // The Russian Sniper counter beside a Russian unit, which moves into its hex in the Russian Turn 1 MPh: the counter is
      // "part of every Location in the hex it occupies" (A14.31), so a German Sniper attack there may choose it or the unit.
      f.holdSnipers = true;
      testbedSetup(f, TESTBED_FORTIFIED);
      const env = f.engine.env(f.state);
      const map = statics(env).map;
      const ru = Object.values(f.state.pieces).filter((p) => p.side === 'ru' && p.loc.kind === 'hex' && defOf(env, p).kind === 'squad').sort(byId);
      const hexes = sniperPlacement(env, 'ru').hexes;
      const pair = ru.flatMap((p) => hexes.filter((h) => map.distance(h, (p.loc as { hex: HexId }).hex) === 1).map((h) => ({ p, h })))[0];
      if (!pair) throw new Error('Fixture: no Russian Sniper hex beside a Russian squad');
      f.act({ type: 'sniper.place', hex: pair.h });
      placeSniperNear(f, pair.h);
      f.until('MPh', { turn: 1, attacker: 'ru' });
      f.move([pair.p.id], [pair.h]);
      sought(f, seekSniper(f, choiceStep('pick'), { turns: 5, deep: true }), 'choice of the enemy Sniper');
    },
  },
  {
    id: 'sniper-mph',
    scenarioId: 'asl-testbed',
    title: 'Snipers: a Sniper attack called for in the MPh (A14.1)',
    description: `The Germans move toward the Russians, stack by stack, and the Russians fire at them as they move, until a DR of 7 in the MPh (a Defensive First Fire DR, or a check it causes) calls for a Sniper whose dr is effective. The forfeit window is open; the attack that follows may hit the moving stack, which then moves no further if broken or pinned. ${SNIPER_DICE}`,
    build(f) {
      testbedSetup(f, TESTBED_FORTIFIED);
      f.until('MPh', { turn: 1, attacker: 'ge' });
      sought(f, seekSniper(f, forfeitOpen('MPh'), { turns: 5, moves: true, firePhases: false }), 'effective Sniper dr in the MPh');
    },
  },
);

export function fixtureActions(engine: Engine, state: GameState, fixtureId: string): Action[] {
  const fx = DEV_FIXTURES.find((x) => x.id === fixtureId);
  if (!fx) throw new Error(`No dev fixture "${fixtureId}"`);
  if (state.scenarioId !== fx.scenarioId) throw new Error(`Dev fixture "${fixtureId}" is for ${fx.scenarioId}, not ${state.scenarioId}`);
  const b = new FixtureBuilder(engine, state);
  fx.build(b);
  return b.actions;
}

/**
 * T18 setups (ASLRB A22): the vehicle test bed's counters and positions (`vehicleSetup`), the Russian 2-2-6 in O2 unless
 * `ru` names it, with `ru` and `ge` moving units ("def#n": Location) and `vca`/`ce` facing the AFVs and putting their
 * crews Exposed.
 */
function flameSetup(f: FixtureBuilder, ru: Record<string, string> = {}, ge: Record<string, string> = {}, o: { vca?: Record<string, number>; ce?: string[]; hidden?: string[] } = {}) {
  const id = (side: SideId, key: string) => f.unit(side, key.split('#')[0]!, Number(key.split('#')[1] ?? 1));
  const vehicles = (side: SideId, keys: string[]) => Object.fromEntries(keys.map((k) => [id(side, k), { vca: o.vca?.[k] ?? 0, ...(o.ce?.includes(k) ? { ce: true } : {}) }]));
  f.fortify(TESTBED_FORTIFIED);
  f.fortPlace(vehicleForts(f));
  const ruAt: Record<string, string> = { 'ru.L91': 'uK4', 'ru.458#1': 'uK4', 'ru.447#1': 'uK5', 'ru.458#2': 'uI4', 'ru.447#2': 'uM5', 'ru.447#3': 'uN7', 'ru.527': 'uP2', 'ru.426#1': 'uM8', 'ru.L70': 'uH5', 'ru.426#2': 'uH5', 'ru.T34M41': 'uM10', 'ru.228c': 'uL7', 'ru.226h': 'uO2', ...ru };
  const open = Object.keys(ruAt).map((k) => id('ru', k));
  f.setup('ru', Object.fromEntries(Object.entries(ruAt).map(([k, hex]) => [id('ru', k), hex])), {}, { noCz: open, ...(o.hidden?.length ? { hidden: o.hidden.map((k) => id('ru', k)) } : {}), guns: { [f.sw('ru', 'ru.AT45L')]: { ca: 0 } }, vehicles: vehicles('ru', ['ru.T34M41']) });
  const geAt: Record<string, string> = { 'ge.L92': 'uT3', 'ge.838': 'uT3', 'ge.548': 'uT3', 'ge.467#1': 'uU4', 'ge.467#2': 'uT4', 'ge.467#3': 'uS5', 'ge.L80': 'uS5', 'ge.447#1': 'uS5', 'ge.447#2': 'uV4', 'ge.pzivf2': 'uT6', 'ge.psw2341': 'uU7', 'ge.468': 'uT4', ...ge };
  f.setup('ge', Object.fromEntries(Object.entries(geAt).map(([k, hex]) => [id('ge', k), hex])), {}, { vehicles: vehicles('ge', ['ge.pzivf2', 'ge.psw2341']) });
}

/** Turn `vehicle`, still in its move, to face hexspine `vca`, then stop and end its move (the other side declining all fire). */
function faceAndStop(f: FixtureBuilder, vehicle: PieceId, vca: number): void {
  const side = f.state.pieces[vehicle]!.side;
  if (f.state.pieces[vehicle]!.tags['vca'] !== vca) {
    f.act({ type: 'vmove.turn', vca });
    f.settle(side);
  }
  if (f.engine.legalActions(f.state, side).some((a) => a.type === 'vmove.stop')) f.act({ type: 'vmove.stop' });
  f.settle(side);
  if (f.engine.legalActions(f.state, side).some((a) => a.type === 'vmove.end')) f.act({ type: 'vmove.end' });
  f.settle(side);
}

DEV_FIXTURES.push(
  {
    id: 'mol-pbf',
    scenarioId: 'asl-testbed-flame',
    title: 'Molotov Cocktails: a MOL in a PBF attack (A22.611, A22.6111)',
    description:
      'Russian Turn 1 Prep Fire Phase. The 4-4-7, the 2-2-6 and the 9-1 are in the fortified P3 stone building; a German 4-6-7 has walked into the Q3 orchard beside them. Pick the 4-4-7 and the 2-2-6, right-click Q3: "Fire with a MOL" puts a handle on each Russian unit in P3 with its MOL Check need (the 4-4-7 dr ≤ 2, the 2-2-6 dr ≤ 1, +1 vs a non-AFV); the 9-1\'s is greyed, he cannot pass (+2 SMC). A passed check adds 4 FP after all modification; the attack\'s coloured dr 1 sets a Flame in the burnable orchard, a 6 breaks the thrower and tries a Flame in P3 (-1 Fortified, B23.94). On board u every orchard–orchard and woods–woods hexside a MOL could cross is a road hexside, so its EXC always allows it (A22.611).',
    build(f) {
      flameSetup(f, { 'ru.447#3': 'uP3', 'ru.L91': 'uP3', 'ru.226h': 'uP3', 'ru.458#1': 'uK5' }, { 'ge.467#1': 'uS2' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.467', 1)], ['uR2', 'uQ3']);
      f.until('PFPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'mol-dff',
    scenarioId: 'asl-testbed-flame',
    title: 'Molotov Cocktails: a MOL in Defensive First Fire (A22.611, A8.1)',
    description:
      'German Turn 1 Movement Phase. A Russian 4-4-7 waits in the P5 wooden building and the 7-0 alone in the P7 one. Walk the 4-6-7 in S6 to Q6 (R5, Q6): beside P5, the 4-4-7 may Defensive First Fire with a MOL (dr ≤ 2). Drive the PSW 234/1 in S7 to Q7 (R6, Q7): beside P7, the lone 7-0 may throw a MOL at it (dr ≤ 1, no "+1 vs non-AFV"), so a Defensive First Fire chance is offered for him though his own FP is nil. A unit that made a MOL Check in Defensive First Fire makes none in the DFPh (A22.611).',
    build(f) {
      flameSetup(f, { 'ru.447#2': 'uP5', 'ru.L70': 'uP7', 'ru.426#2': 'uH4' }, { 'ge.467#2': 'uS6', 'ge.psw2341': 'uS7' }, { vca: { 'ge.psw2341': 4 } });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'mol-afv',
    scenarioId: 'asl-testbed-flame',
    title: 'Molotov Cocktails: a MOL at an AFV (A22.612)',
    description:
      'Russian Turn 1 Prep Fire Phase. The PzKpfw IVF2 stopped in the P4 orchard-road facing north: the 4-4-7 in the P5 wooden building sees its rear (+1 Case A), the one in P3 its front. The Open-Topped PSW 234/1 stopped in Q6 beside P5 with a German 4-6-8. Right-click P4 or Q6 with a 4-4-7 picked: "MOL at <AFV>" shows the Final TK# (MOL 6, +2 Open-Topped or +1 CE, +1 rear); the MOL Check needs dr ≤ 3 against an AFV. The attack\'s DR is the To Kill DR: below the Final TK# a burning wreck, equal eliminated; otherwise the Vulnerable crew takes the Small Arms FP + 4 and the 4-6-8 the Small Arms FP, on the same DR.',
    build(f) {
      flameSetup(f, { 'ru.447#1': 'uP5', 'ru.447#2': 'uP3', 'ru.527': 'uO2' }, { 'ge.pzivf2': 'uS5', 'ge.psw2341': 'uS6', 'ge.468': 'uS7', 'ge.467#3': 'uT5' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      const pz = f.unit('ge', 'ge.pzivf2');
      drive(f, pz, ['uR4', 'uQ4', 'uP4'], false);
      faceAndStop(f, pz, 0);
      drive(f, f.unit('ge', 'ge.psw2341'), ['uR5', 'uQ6']);
      f.move([f.unit('ge', 'ge.468')], ['uR6', 'uQ6']);
      f.until('PFPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'mol-kindle',
    scenarioId: 'asl-testbed-flame',
    title: 'Molotov Cocktails: a MOL in a Kindling attempt (A22.613, B25.11)',
    description:
      'Russian Turn 1 Prep Fire Phase. The 4-4-7, the 2-2-6 and the 7-0 are in the P7 wooden building. Right-click it for "Kindle a Fire…": each row of the composer has a "with a MOL" tick, with its MOL Check need (the 4-4-7 dr ≤ 2, the 2-2-6 dr ≤ 1; the 7-0 cannot pass, so his is greyed). A passed check adds +2 to that unit\'s Kindling DR; a failed one leaves the attempt as it was. No coloured dr: a Kindling MOL never breaks its thrower.',
    build(f) {
      flameSetup(f, { 'ru.447#3': 'uP7', 'ru.226h': 'uP7', 'ru.L70': 'uP7', 'ru.426#2': 'uH4' });
      f.until('PFPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'ft-long',
    scenarioId: 'asl-testbed-flame',
    title: 'Flamethrowers: Long Range through a Hindrance (A22.32)',
    description:
      'German Turn 2 Prep Fire Phase. The 8-3-8 with its FT walked to R4 in Turn 1: P3, P4 and P5 are two hexes off, the FT\'s Long Range (12 FP). Its LOS to P3 crosses the Q3 and Q4 orchards, a Hindrance between them: "Long Range fire is not allowed through an obstructed LOS" (A22.32), so the FT is declared, its LOS traced, and it attacks nothing (the DR still made, for its X#). Its LOS to P5 is clear. A FT used this Player Turn is the unit\'s one FT or DC use (A22.3).',
    build(f) {
      flameSetup(f, { 'ru.447#3': 'uP3', 'ru.447#2': 'uP5' }, { 'ge.838': 'uS4' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.838')], ['uR4']);
      f.until('PFPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'ft-afv',
    scenarioId: 'asl-testbed-flame',
    title: 'Flamethrowers: a FT at a Crew Exposed T-34 (A22.34, C7.344, D.8A)',
    description:
      'German Turn 2 Prep Fire Phase. The CE T-34 M41 waits in O7 facing west; the 8-3-8 with its FT walked into the P7 wooden building beside it in Turn 1, at its rear. Pick the FT alone and right-click O7: "Flamethrower at T-34 M41" with its hint (TK 8, +1 CE, +1 vs its rear Target Facing; the hit location and facing from the DR). At or below the Final TK# the T-34 is destroyed; otherwise its Exposed crew takes a Collateral Attack with the FT\'s 24 FP on the same DR (A22.34, D.8A). The 8-3-8 may not Place its DC in this Player Turn (A22.3).',
    build(f) {
      flameSetup(f, { 'ru.T34M41': 'uO7' }, { 'ge.838': 'uS8' }, { vca: { 'ru.T34M41': 4 }, ce: ['ru.T34M41'] });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.838')], ['uR7', 'uQ7', 'uP7']);
      f.until('PFPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'ft-hidden-afv',
    scenarioId: 'asl-testbed-flame',
    title: 'Flamethrowers: a FT at a hidden vehicle that may be there (Q&A to A22.34)',
    description:
      'German Turn 2 Prep Fire Phase. The 8-3-8 with its FT walked to O10 in Turn 1, beside the N10 woods, where the card lets the Russians hide a unit (SSR 2: not in Open Ground). The FT may attack "a hidden vehicle (if any)" in any hex within its range where one may be: offered whether or not one is, the To Kill DR (+2 Case K) made either way, a vehicle revealed only if affected (Q&A to A22.34). Here the T-34 is hidden in N10.',
    build(f) {
      flameSetup(f, { 'ru.T34M41': 'uN10' }, { 'ge.838': 'uS10' }, { hidden: ['ru.T34M41'] });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.838')], ['uR10', 'uQ10', 'uP10', 'uO10']);
      f.until('PFPh', { turn: 2, attacker: 'ge' });
    },
  },
);

/**
 * T19 setups (ASLRB A23.6, A23.7): the vehicle test bed's counters and positions as T18's, the added DC holders (the Russian
 * 4-4-7 and the 8-1 in O3, the 2-2-6s in O2 and O4, the German 4-6-7 in U3 and the 2-4-7 in U5) unless `ru`/`ge` move them, `sw`
 * giving a weapon to another unit, and `setDc` the Russians' Set DC by special rule (A23.7), placed before their units.
 */
function demolitionSetup(
  f: FixtureBuilder,
  ru: Record<string, string> = {},
  ge: Record<string, string> = {},
  o: { vca?: Record<string, number>; sw?: Record<string, string>; setDc?: { dc: number; loc: string; detonator: string; hidden?: boolean }[] } = {},
) {
  const id = (side: SideId, key: string) => f.unit(side, key.split('#')[0]!, Number(key.split('#')[1] ?? 1));
  const vehicles = (side: SideId, keys: string[]) => Object.fromEntries(keys.map((k) => [id(side, k), { vca: o.vca?.[k] ?? 0 }]));
  f.fortify(TESTBED_FORTIFIED);
  f.fortPlace(vehicleForts(f));
  if (o.setDc?.length) f.act({ type: 'dcSet.place', placements: o.setDc.map((x) => ({ dc: f.sw('ru', 'ru.DC', x.dc), loc: x.loc, detonator: id('ru', x.detonator), ...(x.hidden ? { hidden: true } : {}) })) });
  const ruAt: Record<string, string> = { 'ru.L91': 'uK4', 'ru.458#1': 'uK4', 'ru.447#1': 'uK5', 'ru.458#2': 'uI4', 'ru.447#2': 'uM5', 'ru.447#3': 'uN7', 'ru.527': 'uP2', 'ru.426#1': 'uM8', 'ru.L70': 'uH5', 'ru.426#2': 'uH5', 'ru.T34M41': 'uM10', 'ru.228c': 'uL7', 'ru.447#4': 'uO3', 'ru.226h#1': 'uO2', 'ru.226h#2': 'uO4', 'ru.L81': 'uO3', ...ru };
  const open = Object.keys(ruAt).map((k) => id('ru', k));
  const sw = Object.fromEntries(Object.entries(o.sw ?? {}).map(([w, holder]) => [f.sw('ru', w.split('#')[0]!, Number(w.split('#')[1] ?? 1)), id('ru', holder)]));
  f.setup('ru', Object.fromEntries(Object.entries(ruAt).map(([k, hex]) => [id('ru', k), hex])), sw, { noCz: open, guns: { [f.sw('ru', 'ru.AT45L')]: { ca: 0 } }, vehicles: vehicles('ru', ['ru.T34M41']) });
  const geAt: Record<string, string> = { 'ge.L92': 'uT3', 'ge.838': 'uT3', 'ge.548': 'uT3', 'ge.467#1': 'uU4', 'ge.467#2': 'uT4', 'ge.467#3': 'uS5', 'ge.L80': 'uS5', 'ge.447#1': 'uS5', 'ge.447#2': 'uV4', 'ge.pzivf2': 'uT6', 'ge.psw2341': 'uU7', 'ge.468': 'uT4', 'ge.467#4': 'uU3', 'ge.247h': 'uU5', ...ge };
  f.setup('ge', Object.fromEntries(Object.entries(geAt).map(([k, hex]) => [id('ge', k), hex])), {}, { vehicles: vehicles('ge', ['ge.pzivf2', 'ge.psw2341']) });
}

DEV_FIXTURES.push(
  {
    id: 'dc-throw',
    scenarioId: 'asl-testbed-demolition',
    title: 'Thrown DC: two throwers beside a stone building (A23.6)',
    description:
      'German Turn 2 Prep Fire Phase. The 4-6-7 and the 2-4-7 with their DC and a 4-4-7 walked into the Q3 orchard in Turn 1, beside a Russian 4-4-7 in the fortified P3 stone building. Right-click P3: "Throw DC" puts a handle on each German unit with a DC within a hex, with its X# (10 for both: non-elite, A23.2); the hint gives the +2 there and the +3 on the thrower\'s own Location (Q3, where the 4-4-7 is attacked too). "Throw DC · P3 level 1" is greyed: a full level up (A23.6). The thrower is marked as having used its SW and its one FT/DC this Player Turn (A22.3); a squad may still fire its own FP (A23.2).',
    build(f) {
      demolitionSetup(f, { 'ru.447#3': 'uP3' }, { 'ge.467#4': 'uS2', 'ge.247h': 'uS2', 'ge.447#1': 'uS2' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([f.unit('ge', 'ge.467', 4), f.unit('ge', 'ge.247h'), f.unit('ge', 'ge.447', 1)], ['uR2', 'uQ3']);
      f.until('PFPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'dc-throw-dff',
    scenarioId: 'asl-testbed-demolition',
    title: 'Thrown DC in Defensive First Fire, a leader whose only weapon is a DC (A23.6, A23.63, A8.1)',
    description:
      'German Turn 1 Movement Phase. The Russian 4-4-7 with its DC waits in the P5 wooden building, and the 8-1 alone in P7 holds a DC. Walk the 4-6-7 in S6 to Q6 (R5, Q6): beside P5, the 4-4-7 may Throw its DC at the moving stack in Defensive First Fire ("Throw DC" on the Q6 wheel, +2 there and +3 on P5). Drive the PSW 234/1 in S7 to Q7 (R6, Q7): beside P7, the lone 8-1 is offered Defensive First Fire for his DC alone ("Throw DC" and "Throw DC at PSW 234/1", a Position DR +2). A unit marked First Fire may not Throw a DC afterwards (A23.63); an unmarked one may in Final Fire.',
    build(f) {
      demolitionSetup(f, { 'ru.447#4': 'uP5', 'ru.L81': 'uP7' }, { 'ge.467#2': 'uS6', 'ge.psw2341': 'uS7' }, { vca: { 'ge.psw2341': 4 } });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'dc-throw-afv',
    scenarioId: 'asl-testbed-demolition',
    title: 'Thrown DC at an AFV: the Position DR (A23.5, C7.346)',
    description:
      'Russian Turn 1 Prep Fire Phase. The PzKpfw IVF2 stopped in the P4 orchard-road facing north: the Russian 4-4-7 with its DC in the P5 wooden building sees its rear. The Open-Topped PSW 234/1 stopped in Q6 beside P5 with a German 4-6-8. Right-click P4: "Throw DC at PzKpfw IVF2" (Position DR +2 Thrown, -1 rear: 5 or less its Aerial AF, 6-8 its AF, then a To Kill DR on TK 17; 9-11 its crew; 12 or more Area Fire on the others); plain "Throw DC" attacks only the units there that are not armored. At Q6: "Throw DC at PSW 234/1" (Position -2 OT). In the AFPh the Position DR takes +1 more (A23.62).',
    build(f) {
      demolitionSetup(f, { 'ru.447#4': 'uP5', 'ru.527': 'uO2', 'ru.226h#1': 'uO1' }, { 'ge.pzivf2': 'uS5', 'ge.psw2341': 'uS6', 'ge.468': 'uS7', 'ge.467#3': 'uT5' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      const pz = f.unit('ge', 'ge.pzivf2');
      drive(f, pz, ['uR4', 'uQ4', 'uP4'], false);
      faceAndStop(f, pz, 0);
      drive(f, f.unit('ge', 'ge.psw2341'), ['uR5', 'uQ6']);
      f.move([f.unit('ge', 'ge.468')], ['uR6', 'uQ6']);
      f.until('PFPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'dc-set',
    scenarioId: 'asl-testbed-demolition',
    title: 'Setting a DC during play, a leader assisting (A23.7, A4.62)',
    description:
      'Russian Turn 1 Movement Phase, before any stack moves. The Russian 4-4-7 with its DC and the 9-1 are in the P3 stone building; a German 4-6-7 with its HMG in the S3 woods sees it. Right-click P3: "Set DC (all MF, Hazardous Movement)" puts handles on the setters (the 4-4-7 dr ≤ 3, its US#), then on the 9-1 ("assists (-1): dr ≤ 4") and "no leader". The units spend all their MF in P3 as Hazardous Movement (-2 to attacks on them, no FFMO/FFNAM): the German may Defensive First Fire; then the dr. Set, the DC shows its back ("Set: 36 FP") and may be detonated from the next Player Turn by the 4-4-7 alone, 2-6 hexes away in LOS.',
    build(f) {
      demolitionSetup(f, { 'ru.447#4': 'uP3', 'ru.L91': 'uP3', 'ru.527': 'uO2' }, { 'ge.467#1': 'uS3' });
      f.until('MPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'dc-set-detonate',
    scenarioId: 'asl-testbed-demolition',
    title: 'Set DC detonated in Defensive First Fire; one in the roadblock\'s Location (A23.7, A23.71, B29.5)',
    description:
      'German Turn 1 Movement Phase. The Russians Set two DC before play (SSR 4), in plain view: one in P6 (its detonator the 4-5-8 in the M6 orchard, 3 hexes away in LOS) and one in O9, the roadblock\'s hex (its detonator the 4-2-6 in M8, 2 hexes away). Walk the 4-6-7 in S6 to P6 (R5, Q6, P6): in Defensive First Fire, the P6 wheel offers "Detonate Set DC · ▸ 4-5-8: NTC 8". Passed, 36 FP at -3 with no TEM attacks the moving units, leaving 12 Residual FP. In the Russian Turn 1 Prep Fire Phase the O9 one may be detonated: a Final KIA removes the roadblock (B29.5). Select a Set DC\'s hex as the Russian: a line to its detonator.',
    build(f) {
      demolitionSetup(f, { 'ru.458#2': 'uM6', 'ru.426#1': 'uM8' }, { 'ge.467#2': 'uS6' }, { setDc: [{ dc: 2, loc: 'uP6', detonator: 'ru.458#2' }, { dc: 3, loc: 'uO9', detonator: 'ru.426#1' }] });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'dc-set-hidden',
    scenarioId: 'asl-testbed-demolition',
    title: 'Hidden Set DC: Searching reveals one, Clearance removes it, a mortar may destroy the other (A23.72, A12.152, B24.75, A9.74)',
    description:
      'German Turn 1 Movement Phase. The Russians Set two DC before play, hidden (SSR 4): one in O6 (its detonator the 4-5-8 in M6), one in O7 (the 4-2-6 in L6); the German sees neither. Walk the 4-6-7 in S6 to P6 (R5, Q6, P6) and Search (its wheel): O6 and O7 are beside it, among the hexes searched, and a Set DC found is revealed (open from then on, its detonator still the Russian\'s record). In German Turn 2, a German unit that has not moved, in the Set DC\'s Location, may declare "Clear the Set DC…" before any stack moves: a Final DR ≤ 2 at the end of the CCPh removes it (B24.75). The German 50mm mortar in T4 may fire at O7 ("no enemy seen"): an Indirect Fire Final KIA there destroys the hidden Set DC on a dr (A9.74), the dr seen by the Russian alone.',
    build(f) {
      demolitionSetup(f, { 'ru.458#2': 'uM6', 'ru.426#2': 'uL6' }, { 'ge.467#2': 'uS6' }, { setDc: [{ dc: 2, loc: 'uO6', detonator: 'ru.458#2', hidden: true }, { dc: 3, loc: 'uO7', detonator: 'ru.426#2', hidden: true }] });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
);

/*
 * T21 Full ASL Test Bed: Russians (ASLRB A25.11, A25.2-A25.234). The Germans set up first on/between hexrows C and Q, the
 * Russians on/between R and GG, and the Russians move first. Units not named go where the helper puts them: the Germans down
 * hexrow C (far from the fighting), the Russians down hexrows GG and FF. No "?" unless named.
 */
const GE_T21: [string, number][] = [['ge.L91', 1], ['ge.L80', 1], ['ge.658.s', 1], ['ge.658.s', 2], ['ge.348h.s', 1], ['ge.467', 1], ['ge.467', 2], ['ge.838', 1]];
const RU_T21: [string, number][] = [
  ['ru.L91', 1], ['ru.L81', 1], ['ru.L80', 1], ['ru.L80', 2], ['ru.L8p1c', 1],
  ['ru.447', 1], ['ru.447', 2], ['ru.447', 3], ['ru.447', 4], ['ru.447', 5], ['ru.447', 6], ['ru.447', 7],
  ['ru.426', 1], ['ru.426', 2], ['ru.426', 3], ['ru.226h', 1], ['ru.226h', 2], ['ru.228c', 1], ['ru.T34M41', 1],
];
interface RussiansSetup {
  ru?: Record<string, string>;
  ge?: Record<string, string>;
  /** German units under OB "?" (A12.11) and Dummy stacks by hex. */
  concealed?: string[];
  dummies?: Record<string, number>;
  /** The 8-0 / 8-1 leaders made Commissars at setup (A25.22), "def#n". */
  commissars?: string[];
  /** Stop before the Russian setup (the German setup made). */
  geOnly?: boolean;
}
function russiansSetup(f: FixtureBuilder, o: RussiansSetup = {}) {
  const geAt: Record<PieceId, HexId> = {};
  GE_T21.forEach(([def, n], i) => (geAt[byKey(f, 'ge', key(def, n))] = o.ge?.[key(def, n)] ?? `uC${i + 1}`));
  const concealed = (o.concealed ?? []).map((k) => byKey(f, 'ge', k));
  f.setup('ge', geAt, {}, { concealed, dummies: o.dummies ?? {}, noCz: Object.keys(geAt).filter((u) => !concealed.includes(u)).sort() });
  if (o.geOnly) return;
  const ruAt: Record<PieceId, HexId> = {};
  RU_T21.forEach(([def, n], i) => (ruAt[byKey(f, 'ru', key(def, n))] = o.ru?.[key(def, n)] ?? (i < 10 ? `uGG${i + 1}` : `uFF${i - 9}`)));
  f.setup('ru', ruAt, {}, { noCz: 'all', commissars: (o.commissars ?? []).map((k) => byKey(f, 'ru', k)) });
}
/** The Human Wave chain of the T21 fixtures: four hexes of `col` (rows 6-9), two MMC each, the 9-1 and the 8-1 in its middle. */
const hwChain = (col: string): Record<string, string> => ({
  'ru.447#6': `u${col}6`, 'ru.447#2': `u${col}6`,
  'ru.447#3': `u${col}7`, 'ru.447#4': `u${col}7`, 'ru.L91#1': `u${col}7`,
  'ru.447#5': `u${col}8`, 'ru.426#1': `u${col}8`, 'ru.L81#1': `u${col}8`,
  'ru.426#2': `u${col}9`, 'ru.426#3': `u${col}9`,
  'ru.T34M41#1': 'uX3',
});

DEV_FIXTURES.push(
  {
    id: 'commissar-substitution',
    scenarioId: 'asl-testbed-russians',
    title: 'Commissars at setup: an 8-0 for a 9-0 Commissar or an 8-1 for a 10-0 Commissar (A25.22, A25.224)',
    description:
      'The Russian setup, September 1942. Place the two 8-0s and the 8-1 on the map and right-click one: "Make 9-0 Commissar" (an 8-0) or "Make 10-0 Commissar" (the 8-1) is offered. Take one: the badge says the leader becomes a Commissar on Confirm, and "Make 8-0 again" undoes it. Then the other entries are greyed with the reason: the second 8-0 because one 8-0 is made already, the 8-1 because the scenario may not begin with more Commissars than other leaders (the 8+1 is a Commissar from the start: three Commissars against two leaders, A25.22). The 8+1 Commissar has no such entry (A25.224).',
    build(f) {
      russiansSetup(f, { geOnly: true });
    },
  },
  {
    id: 'commissar-rally',
    scenarioId: 'asl-testbed-russians',
    title: 'The Commissar must rally his Location: no DM, Replacement or elimination on a failure; a broken Commissar must Self-Rally (A25.221, A25.222)',
    description:
      'Russian Turn 1 Rally Phase. In the DD4 woods a 9-0 Commissar (an 8-0 exchanged at setup) and a 9-1 stand with a broken 4-4-7 (DM), a broken 4-2-6, a broken 2-2-6 HS, a broken 2-2-8 crew and a broken 8-0. Right-click DD4: "Rally all (Commissar)" comes first, with a "must" hint; the 9-1\'s rally entries are refused (the Commissar must rally them and no other leader\'s DRM applies), and the Commissar\'s other entries are greyed. Take it: no DM DRM; each unit rallies at Morale +1, or fails and is Replaced (the 4-4-7 becomes a 4-2-6), Reduced (the 4-2-6 becomes a 2-2-6) or eliminated (the HS, the crew), with a "Commissar" float and a toast (A25.222). In EE4 the 8+1 Commissar is broken: his only entry is "Self-Rally (must)" (A25.221). Untaken, both are rolled for as the Russian side ends its RPh.',
    build(f) {
      russiansSetup(f, {
        commissars: ['ru.L80#1'],
        ru: { 'ru.L80#1': 'uDD4', 'ru.L91#1': 'uDD4', 'ru.447#7': 'uDD4', 'ru.426#1': 'uDD4', 'ru.226h#1': 'uDD4', 'ru.228c#1': 'uDD4', 'ru.L80#2': 'uDD4', 'ru.L8p1c#1': 'uEE4' },
      });
      f.until('RPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'commissar-mc',
    scenarioId: 'asl-testbed-russians',
    title: 'A Commissar takes the MC first, raises his Location\'s Morale and lends no DRM; his loss is a LLMC for every unit there (A25.221)',
    description:
      'German Turn 1 Prep Fire Phase. In the open at T7 the 8+1 Commissar stands with the 9-1 and two 4-4-7; the German 4-6-7 with the MMG is in the P7 building, four hexes away. Hover T7: each 4-4-7 shows Morale 8 and the 9-1 Morale 10 (+1 Commissar). Fire the MMG and the 4-6-7 at T7: the Commissar takes his MC first; the 9-1 lends no DRM to anyone there (the Commissar bars it); a broken 9-1 causes no LLTC for the Commissar; a broken or eliminated Commissar makes every unit of T7, the 9-1 included, take a LLMC (A25.221, A10.2).',
    build(f) {
      russiansSetup(f, { ru: { 'ru.L8p1c#1': 'uT7', 'ru.L91#1': 'uT7', 'ru.447#3': 'uT7', 'ru.447#4': 'uT7' }, ge: { 'ge.467#1': 'uP7' } });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'hw-declare',
    scenarioId: 'asl-testbed-russians',
    title: 'Declaring a Human Wave: a chain of four hexes, two leaders, a "?" target six hexes away (A25.23, A25.231)',
    description:
      'Russian Turn 1 Movement Phase. Down hexrow U (U6-U9) stand eight MMC, two a hex (the 4-4-7 in U6 carries the LMG; the MMG would put a squad over its IPC, A25.232), with the 9-1 in U7 and the 8-1 in U8; in the O8 building, six hexes west, the German 4-6-7 with the MMG and the 9-1 are under a "?". Right-click the 9-1: "Human Wave…" opens the draft: the chain\'s hexes light violet; click each to tick its units, then click O8 as the target (in LOS within eight hexes): the candidate Hex Grains are drawn with HW Direction counters; click one, then "Declare Human Wave (8 MMC, 4 hexes)" on the wheel. Untick a hex down to two hexes and the entry is greyed: a chain needs three hexes (A25.23). The units lose any "?" and have 8 MF, +1 Morale and are Lax for the Player Turn.',
    build(f) {
      russiansSetup(f, { ru: hwChain('U'), ge: { 'ge.467#1': 'uO8', 'ge.L91#1': 'uO8' }, concealed: ['ge.467#1', 'ge.L91#1'] });
      f.until('MPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'hw-impulses',
    scenarioId: 'asl-testbed-russians',
    title: 'A Human Wave under way: Forward and Side Locations, forced entry, mandatory TPBF and First Fire at each Impulse\'s end (A25.2311-A25.234, A8.312)',
    description:
      'Russian Turn 1 Movement Phase, a Human Wave just declared: eight MMC, two leaders, down hexrow T (T6-T9), toward the German 4-6-7 with the MMG and the 9-1 in the open at Q7; the German 8-0 stands alone at Q9. Click a HW unit: its Forward Locations light green, a Side Location with an enemy amber; a unit with one option moves by itself. At the end of each Impulse the German gets one First Fire window per HW Location ("Fire at this Human Wave Location now" on its wheel). Two Impulses later the units beside Q7 must enter it (the red ring, A25.233); every MMC that entered it that Impulse takes the 4-6-7\'s mandatory TPBF at once (A8.312), and the 8-0 at Q9 is overrun automatically if a HW unit enters his hex (A25.232). Then the CC counters; the wave ends when no HW unit can enter a new Location (A25.234).',
    build(f) {
      russiansSetup(f, { ru: hwChain('T'), ge: { 'ge.467#1': 'uQ7', 'ge.L91#1': 'uQ7', 'ge.L80#1': 'uQ9' } });
      f.until('MPh', { turn: 1, attacker: 'ru' });
      const decl = hwCandidates(f.engine.env(f.state), 'ru').find((c) => c.target === 'uQ7');
      if (!decl) throw new Error('Fixture: no Human Wave toward Q7');
      f.act({ type: 'hw.declare', ...decl });
    },
  },
  {
    id: 'ewd-afv',
    scenarioId: 'asl-testbed-russians',
    title: 'Early War Doctrine: the T-34 moves before any Russian Infantry, or not at all (A25.212)',
    description:
      'Russian Turn 1 Movement Phase, Early War Doctrine in effect. The T-34 M41 stands in the open at W7, unmoved; a 4-4-7 with the 9-1 is at W6. Right-click the 4-4-7: its Move entry carries the hint that the T-34 must move first. Move the 4-4-7 one hex anyway: the T-34\'s Move is now greyed, "Early War Doctrine: an AFV moves before any Infantry, and Infantry has moved this MPh (ASLRB A25.212)". In the next Russian MPh it may move first again.',
    build(f) {
      russiansSetup(f, { ru: { 'ru.T34M41#1': 'uW7', 'ru.447#1': 'uW6', 'ru.L91#1': 'uW6' } });
      f.until('MPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'ss-vs-russians',
    scenarioId: 'asl-testbed-russians',
    title: 'SS facing Russians: only broken, never Disrupted; no RtPh surrender; no Assault Fire in 1942 (A25.11, A19.12)',
    description:
      'Russian Turn 1 Prep Fire Phase. A SS 6-5-8 and a SS 3-4-8 HS stand in the open at Q8; the Russian 4-4-7s with the MMG and the LMG and the 9-1 are at T8, three hexes east. Fire at Q8: a SS unit failing its MC by more than its ELR is never Disrupted (the log names the rule); hover Q8: "SS facing Russians: only broken, never Disrupted; never surrenders (ASLRB A25.11)". A broken SS unit next to a Russian in the RtPh routs or is eliminated, but never surrenders (A20.21). In 1942 the 6-5-8 has no Assault Fire (A25.11: 1944-45).',
    build(f) {
      russiansSetup(f, { ru: { 'ru.447#1': 'uT8', 'ru.447#2': 'uT8', 'ru.L91#1': 'uT8' }, ge: { 'ge.658.s#1': 'uQ8', 'ge.348h.s#1': 'uQ8' } });
      f.until('PFPh', { turn: 1, attacker: 'ru' });
    },
  },
);

/*
 * T22 Full ASL Test Bed: British and Italians (ASLRB A25.43, A25.44, A25.6-A25.64, A25.9). The Italians set up first on/between
 * hexrows Q and GG, the British and Greeks on/between C and P, and the British move first. Units not named: the Italians down
 * hexrow GG, the British down hexrow C. No "?".
 */
const IT_T22: [string, number][] = [['it.L91', 1], ['it.L80', 1], ['it.447', 1], ['it.347', 1], ['it.347', 2], ['it.346', 1], ['it.346', 2], ['it.336', 1], ['it.336', 2]];
const BR_T22: [string, number][] = [['br.L91', 1], ['br.L81', 1], ['br.457', 1], ['br.457', 2], ['br.447', 1], ['br.447', 2], ['br.436', 1], ['al.L81', 1], ['al.458', 1], ['al.457', 1]];
function commonwealthSetup(f: FixtureBuilder, br: Record<string, string> = {}, it: Record<string, string> = {}) {
  const itAt: Record<PieceId, HexId> = {};
  IT_T22.forEach(([def, n], i) => (itAt[byKey(f, 'it', key(def, n))] = it[key(def, n)] ?? `uGG${i + 1}`));
  f.setup('it', itAt, {}, { noCz: 'all' });
  const brAt: Record<PieceId, HexId> = {};
  BR_T22.forEach(([def, n], i) => (brAt[byKey(f, 'br', key(def, n))] = br[key(def, n)] ?? `uC${i + 1}`));
  f.setup('br', brAt, {}, { noCz: 'all' });
}
/** The British Turn 1 to its APh, `units` ("def#n") advancing into `to`, then on to the CCPh. */
function advanceToCc(f: FixtureBuilder, units: string[], to: HexId) {
  f.until('APh', { turn: 1, attacker: 'br' });
  f.advance(units.map((k) => byKey(f, 'br', k)), to);
  f.until('CCPh', { turn: 1, attacker: 'br' });
}

DEV_FIXTURES.push(
  {
    id: 'gurkha-hth',
    scenarioId: 'asl-testbed-commonwealth',
    title: 'Gurkha Hand-to-Hand CC: at the Gurkha player\'s option, with -1 to their attacks (A25.43, J2.31)',
    description:
      'British Turn 1 Close Combat Phase. Two Gurkha 4-5-7s (one with the LMG) have advanced from P4 into the Q4 orchard, onto an Italian 3-4-7. After the Ambush dr, right-click Q4 (or use the CC panel\'s footer): "Hand-to-Hand (Gurkha)" makes this CC Hand-to-Hand: the H-t-H CC counter replaces the CC counter, the preview shows the Hand-to-Hand Kill Numbers and -1 Gurkha Hand-to-Hand (A25.43). It is refused if every Gurkha was Ambushed or is pinned, and never by or vs a vehicle or pillbox occupant. A Melee stays Hand-to-Hand into the next Player Turn, for both sides; the counter goes with the Melee.',
    build(f) {
      commonwealthSetup(f, { 'br.457#1': 'uP4', 'br.457#2': 'uP4' }, { 'it.347#1': 'uQ4' });
      advanceToCc(f, ['br.457#1', 'br.457#2'], 'uQ4');
    },
  },
  {
    id: 'italian-lax',
    scenarioId: 'asl-testbed-commonwealth',
    title: 'Non-elite Italians are Lax: +1 to their Ambush dr; the elite 4-4-7 is not (A25.64, A11.18, A11.4)',
    description:
      'British Turn 1 Advance Phase. The Green 4-3-6 is in P4 with no leader, so it is Inexperienced: never Stealthy and itself Lax (A19.2, A19.3, A19.36); it is next to an Italian 3-4-6 in the Q4 orchard. The British 8-1 with a 4-4-7 (ANZAC) is in P5 next to the elite Italian 4-4-7 in the open at Q5. Advance the 4-3-6 into Q4: in the CCPh the Ambush dr shows "+1 Lax" for both sides (A25.64, A11.18). Hover Q4: "Non-elite Italian: always Lax; …". The elite 4-4-7 is never Lax. Lax also adds 1 to the Italians\' Concealment Growth dr and to a Search\'s dr against them (A11.18).',
    build(f) {
      commonwealthSetup(f, { 'br.436#1': 'uP4', 'br.447#1': 'uP5', 'br.L81#1': 'uP5' }, { 'it.346#1': 'uQ4', 'it.447#1': 'uQ5' });
      f.until('APh', { turn: 1, attacker: 'br' });
    },
  },
  {
    id: 'italian-capture',
    scenarioId: 'asl-testbed-commonwealth',
    title: 'Capturing Italians: no +1 against non-elite Italians; captured Italians never escape (A25.63, A20.22, A20.55)',
    description:
      'British Turn 1 Close Combat Phase. A Gurkha 4-5-7 and the 9-1 have advanced into the Q4 orchard onto an Italian 3-4-7 and the elite Italian 4-4-7. Declare the CC as a capture attempt: against the 3-4-7 there is no +1 for the capture (A25.63), against the elite 4-4-7 the usual +1 (A20.22). A captured Italian never attempts escape (A25.63).',
    build(f) {
      commonwealthSetup(f, { 'br.457#1': 'uP4', 'br.L91#1': 'uP4' }, { 'it.347#1': 'uQ4', 'it.447#1': 'uQ4' });
      advanceToCc(f, ['br.457#1', 'br.L91#1'], 'uQ4');
    },
  },
  {
    id: 'anzac-stealth',
    scenarioId: 'asl-testbed-commonwealth',
    title: 'ANZAC are Stealthy unless Green: -1 to their Ambush dr (A25.44, A11.17)',
    description:
      'British Turn 1 Close Combat Phase. The two ANZAC 4-4-7s have advanced from P4 into the Q4 orchard onto an Italian 3-3-6 (Lax: +1, A25.64). The Ambush dr shows -1 Stealthy for the ANZAC and +1 Lax for the Italians. Hover the 4-4-7s: "ANZAC: Stealthy while in Good Order (ASLRB A25.44)". The Green 4-3-6 is not ANZAC and never Stealthy.',
    build(f) {
      commonwealthSetup(f, { 'br.447#1': 'uP4', 'br.447#2': 'uP4' }, { 'it.336#1': 'uQ4' });
      advanceToCc(f, ['br.447#1', 'br.447#2'], 'uQ4');
    },
  },
  {
    id: 'greek-morale',
    scenarioId: 'asl-testbed-commonwealth',
    title: 'Greeks against an all-Italian OB: broken Morale one higher (A25.9)',
    description:
      'British Turn 1 Rally Phase. The Greek 4-5-8 and 4-5-7 began play broken in E3 (by special rule). Hover them: broken Morale 8 and 7, one above the printed 7 and 6, because the Greeks face an all-Italian OB (A25.9). The Greek 8-1 is next to them in F3, so he cannot rally them (A10.6); one of them may try to Self-Rally against those Morale Levels, at +1 and +4 DM (A10.6, A10.62, A10.63).',
    build(f) {
      commonwealthSetup(f, { 'al.458#1': 'uE3', 'al.457#1': 'uE3', 'al.L81#1': 'uF3' });
      f.until('RPh', { turn: 1, attacker: 'br' });
    },
  },
);

/*
 * T23 Full ASL Test Bed: Late War (ASLRB A25.01, A25.1-A25.13, A25.31, A25.9). The Germans set up first on/between hexrows C and
 * P, the Americans on/between Q and GG, and the Americans move first. Units not named: the Germans down hexrow C, the Americans
 * down hexrow GG. No "?".
 */
const GE_T23: [string, number][] = [['ge.L91', 1], ['ge.L81', 1], ['ge.658.s', 1], ['ge.548.s', 1], ['ge.468.s', 1], ['ge.447.s', 1], ['ge.838.sae', 1], ['ge.537', 1], ['ge.537', 2], ['ge.838', 1], ['ge.pzivj', 1]];
const AM_T23: [string, number][] = [['am.L91', 1], ['am.L81', 1], ['am.747', 1], ['am.747', 2], ['am.747.ae', 1], ['am.666', 1], ['am.666', 2], ['al.458.po', 1]];
function lateWarSetup(f: FixtureBuilder, ge: Record<string, string> = {}, am: Record<string, string> = {}) {
  const geAt: Record<PieceId, HexId> = {};
  GE_T23.forEach(([def, n], i) => (geAt[byKey(f, 'ge', key(def, n))] = ge[key(def, n)] ?? (i < 10 ? `uC${i + 1}` : `uD${i - 9}`)));
  f.setup('ge', geAt, {}, { noCz: 'all' });
  const amAt: Record<PieceId, HexId> = {};
  AM_T23.forEach(([def, n], i) => (amAt[byKey(f, 'am', key(def, n))] = am[key(def, n)] ?? `uGG${i + 1}`));
  f.setup('am', amAt, {}, { noCz: 'all' });
}

DEV_FIXTURES.push(
  {
    id: 'lw-ss-elr',
    scenarioId: 'asl-testbed-late-war',
    title: 'Late War SS and Volksgrenadiers under fire at ELR 1: the SS progression, no split, a SS Conscript no longer SS (A25.111, A25.13)',
    description:
      'U.S. Turn 1 Prep Fire Phase. In the open at O7 stand the SS 6-5-8, 5-4-8 and 4-4-7; at P8 the two Volksgrenadier 5-3-7; the Americans (both 7-4-7 with the MMG, the 9-1) are at R7 and R8. German ELR 1. A SS squad failing its MC by more than 1 is Replaced down the Late War progression: 6-5-8 to 5-4-8 to 4-4-7 to 4-3-6, never split into HS (Late War SS are never underscored, A25.111); a SS 4-3-6 is a Conscript, no longer SS. A Volksgrenadier is Replaced by a 4-3-6 (A25.13). On an Original 2 MC, Heat of Battle may Battle Harden them: SS up the same chain (a 4-4-7 to a 4-6-8), a Volksgrenadier to Fanatic, keeping its counter.',
    build(f) {
      lateWarSetup(f, { 'ge.658.s#1': 'uO7', 'ge.548.s#1': 'uO7', 'ge.447.s#1': 'uO7', 'ge.537#1': 'uP8', 'ge.537#2': 'uP8' }, { 'am.747#1': 'uR7', 'am.L91#1': 'uR7', 'am.747#2': 'uR8' });
      f.until('PFPh', { turn: 1, attacker: 'am' });
    },
  },
  {
    id: 'ss-assault-fire',
    scenarioId: 'asl-testbed-late-war',
    title: 'SS Assault Fire in 1945: the 6-5-8, 4-6-8 and 4-4-7 SS squads (A25.11, A7.36)',
    description:
      'German Turn 1 Advancing Fire Phase. The SS 6-5-8, 4-6-8 and 4-4-7 are in the open at O9, the 8-3-8 at O10; the U.S. 6-6-6s moved into the open at Q9, two hexes away. Fire them in the AFPh: each SS squad adds Assault Fire\'s +1 FP after halving (A7.36), which A25.11 gives the 6-5-8, 4-6-8 and 4-4-7 SS in 1944-45; the 8-3-8 beside them prints its own.',
    build(f) {
      lateWarSetup(f, { 'ge.658.s#1': 'uO9', 'ge.468.s#1': 'uO9', 'ge.447.s#1': 'uO9', 'ge.838#1': 'uO10' }, { 'am.666#1': 'uR9', 'am.666#2': 'uR9' });
      f.until('MPh', { turn: 1, attacker: 'am' });
      f.move([f.unit('am', 'am.666', 1), f.unit('am', 'am.666', 2)], ['uQ9']);
      f.until('AFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'ae-smoke',
    scenarioId: 'asl-testbed-late-war',
    title: 'Assault Engineer SMOKE: the printed 5 is not raised; the plain 7-4-7 is (A25.01, A24.1)',
    description:
      'U.S. Turn 1 Movement Phase. The 7-4-7 Assault Engineer and a plain 7-4-7 stand at T5; by special rule every American squad\'s SMOKE exponent is one higher. Move each and pick Smoke…: the plain 7-4-7 places at exponent 4 (its 3 raised), the Assault Engineer at its printed 5, never raised (A25.01).',
    build(f) {
      lateWarSetup(f, {}, { 'am.747.ae#1': 'uT5', 'am.747#1': 'uT5' });
      f.until('MPh', { turn: 1, attacker: 'am' });
    },
  },
  {
    id: 'para-elr',
    scenarioId: 'asl-testbed-late-war',
    title: 'American Paratroops: a 7-4-7 has ELR 5 beside a 6-6-6 at the side\'s ELR 2 (A25.31, A1.23)',
    description:
      'German Turn 1 Prep Fire Phase. A U.S. 7-4-7 and a 6-6-6 moved into the open at P9; the German SS 4-6-8 with the LMG and the 9-1 are in the M9 building, three hexes west. Fire at P9: the 6-6-6 failing its MC by more than 2 is Replaced by a 5-4-6, the 7-4-7 only by more than 5 (its underscored Morale), and then it splits into two HS (A1.23). The Polish 4-5-8 prints its broken Morale 8 and Assault Fire (A25.9).',
    build(f) {
      lateWarSetup(f, { 'ge.468.s#1': 'uM9', 'ge.L91#1': 'uM9' }, { 'am.747#1': 'uR9', 'am.666#1': 'uR9' });
      f.until('MPh', { turn: 1, attacker: 'am' });
      f.move([f.unit('am', 'am.747', 1), f.unit('am', 'am.666', 1)], ['uQ9', 'uP9']);
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
);

/*
 * T24 Full ASL Test Bed: Victory and capture (ASLRB A26.211-A26.222, A20.5). The Russians set up first on/between hexrows C
 * and P, the Germans on/between S and GG, and the Germans move first. Units not named: the Russians on the hill's open
 * hexes of hexrows C to E, the Germans down hexrows GG and FF. No "?" and no HIP unless a fixture asks (SSR 3). Russian
 * units set up in P1 begin as prisoners of a German unit set up in S1 (SSR 1), those in P10 of one in GG10 (SSR 2).
 */
const RU_T24: [string, number][] = [
  ['ru.L91', 1], ['ru.L70', 1], ['ru.458', 1], ['ru.458', 2], ['ru.447', 1], ['ru.447', 2], ['ru.447', 3], ['ru.527', 1], ['ru.426', 1], ['ru.426', 2],
  ['ru.L81', 1], ['ru.228c', 1], ['ru.228c', 2], ['ru.T34M41', 1],
];
const GE_T24: [string, number][] = [
  ['ge.L92', 1], ['ge.L80', 1], ['ge.L80', 2], ['ge.838', 1], ['ge.548', 1], ['ge.467', 1], ['ge.467', 2], ['ge.467', 3], ['ge.447', 1], ['ge.447', 2],
  ['ge.228c', 1], ['ge.228c', 2], ['ge.pzivf2', 1], ['ge.228c', 3],
];
const RU_T24_AT = ['uC4', 'uC5', 'uC6', 'uC8', 'uC9', 'uC10', 'uD3', 'uD4', 'uD5', 'uD6', 'uD8', 'uD9', 'uD10', 'uE3'];
const GE_T24_AT = ['uGG1', 'uGG2', 'uGG3', 'uGG5', 'uGG6', 'uGG8', 'uGG9', 'uGG10', 'uFF1', 'uFF2', 'uFF3', 'uFF4', 'uFF5', 'uFF6'];
/** The default setup's Guns, set up in view (no HIP), so each position is the one its fixture is about. */
function gunsInView(f: FixtureBuilder, side: SideId): Record<string, unknown> {
  const dflt = f.engine.legalActions(f.state, side).find((a) => a.type === 'setup.place') as { guns?: Record<PieceId, Record<string, unknown>> } | undefined;
  return Object.fromEntries(Object.entries(dflt?.guns ?? {}).map(([id, g]) => [id, { ...g, hip: false }]));
}
/** The crew possessing the weapon of `def` on `side` (the crews' order of battle does not follow their weapons'). */
const crewOf = (f: FixtureBuilder, side: SideId, def: string): PieceId => (f.state.pieces[f.sw(side, def)]!.loc as { by: PieceId }).by;
/**
 * The T24 setup: `ru` and `ge` map "def#n" to a hex, `crews` a crew's weapon def ("ge.AT50L") to the hex of the crew
 * possessing it.
 */
function victorySetup(f: FixtureBuilder, ru: Record<string, string> = {}, ge: Record<string, string> = {}, crews: Record<string, string> = {}, cz: { hidden?: string[]; concealed?: string[]; dummies?: Record<HexId, number> } = {}) {
  for (const [side, list, at, moved] of [['ru', RU_T24, RU_T24_AT, ru], ['ge', GE_T24, GE_T24_AT, ge]] as const) {
    const placed: Record<PieceId, HexId> = {};
    list.forEach(([def, n], i) => (placed[byKey(f, side, key(def, n))] = moved[key(def, n)] ?? at[i]!));
    for (const [w, hex] of Object.entries(crews)) if (w.startsWith(`${side}.`)) placed[crewOf(f, side, w)] = hex;
    // The Russian OB "?" and HIP squad (SSR 3) are used only where a fixture asks for them (`cz`, "def#n" keys).
    const ids = (keys: string[] = []) => keys.map((k) => byKey(f, side, k));
    const hidden = side === 'ru' ? ids(cz.hidden) : [];
    const concealed = side === 'ru' ? ids(cz.concealed) : [];
    const open = Object.keys(placed).filter((id) => !concealed.includes(id) && !hidden.includes(id)).sort();
    f.setup(side, placed, {}, { noCz: open, guns: gunsInView(f, side), ...(side === 'ru' ? { concealed, dummies: cz.dummies ?? {}, ...(hidden.length ? { hidden } : {}) } : {}) });
  }
}

DEV_FIXTURES.push(
  {
    id: 'gun-capture',
    scenarioId: 'asl-testbed-victory',
    title: 'A Gun Recovered by the enemy is captured: its CVP to the captor at once, lost if its owner Recovers it back (A26.222)',
    description:
      'Russian Turn 2 Rally Phase. The German crew dropped its 50L AT Gun in the open at S6 and left it; the Russian 4-4-7 walked in and stands alone with it. Recover it: the Gun is the Russians\' and captured from the Germans, and the ledger shows the capture, 2 CVP to the Russians at once. Fired by the Russians it takes the captured penalties (A21.11). If the German 4-6-7 at U7 Recovers it back in a later Rally Phase, the capture\'s 2 CVP are lost again; if the German 81mm Mortar crew at W6 destroys it while the Russians hold it, its 2 CVP stay the Russians\' as an elimination (A26.222). Still held when the scenario ends, it counts double.',
    build(f) {
      victorySetup(f, { 'ru.447#3': 'uP6' }, { 'ge.467#3': 'uU7' }, { 'ge.AT50L': 'uS6', 'ge.MTR81s': 'uW6' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      const crew = crewOf(f, 'ge', 'ge.AT50L');
      f.act({ type: 'move.drop', sw: f.sw('ge', 'ge.AT50L') });
      f.move([crew], ['uT6', 'uU6']);
      f.until('MPh', { turn: 1, attacker: 'ru' });
      f.move([f.unit('ru', 'ru.447', 3)], ['uQ6', 'uR6', 'uS6']);
      f.until('RPh', { turn: 2, attacker: 'ru' });
    },
  },
  {
    id: 'smc-gun',
    scenarioId: 'asl-testbed-victory',
    title: 'SMC and crew-served weapons: a SMC Recovers a Gun; two SMC fire it as a non-qualified MMC; a lone SMC fires a small mortar as a light mortar (A4.43, A21.13, C9.2)',
    description:
      'Russian Prep Fire Phase. The German crew dropped its 50L AT Gun in the open at S6 and left it; the Russian 9-1 and 8-1 walked in, and the 9-1 Recovered it (a SMC may possess a Gun, A4.43; the fixture retries the Recovery dr each Russian Rally Phase until it succeeds): it is captured from the Germans. Right-click the Gun: "Fire (9-1 + 8-1, Non-Qualified)" fires it with both leaders as a non-qualified MMC (A21.13): the captured and non-qualified penalties apply doubled (A21.11, A21.12), no leader directs it, and both are marked as having used a SW. The lone 9-1 may not fire it alone: a lone SMC fires a crew-served weapon only if heroic. At O6 the Russian 7-0 was handed the 82mm Mortar by its crew in the first Rally Phase, the crew then moved off: alone with it he fires it as a light mortar (C9.2), no Covered Arc and no Multiple ROF; the 7-0 with the Mortar takes leadership from no one, but another leader with him would direct it as normal.',
    build(f) {
      victorySetup(f, { 'ru.L91#1': 'uP6', 'ru.L81#1': 'uP6', 'ru.L70#1': 'uO6' }, { 'ge.467#3': 'uU7' }, { 'ge.AT50L': 'uS6', 'ru.MTR82s': 'uO6' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      const crew = crewOf(f, 'ge', 'ge.AT50L');
      f.act({ type: 'move.drop', sw: f.sw('ge', 'ge.AT50L') });
      f.move([crew], ['uT6', 'uU6']);
      f.until('RPh', { turn: 1, attacker: 'ru' });
      const mortarCrew = crewOf(f, 'ru', 'ru.MTR82s');
      f.act({ type: 'rally.transfer', sw: f.sw('ru', 'ru.MTR82s'), to: f.unit('ru', 'ru.L70') });
      f.until('MPh', { turn: 1, attacker: 'ru' });
      f.move([mortarCrew], ['uN6']);
      const l9 = f.unit('ru', 'ru.L91');
      f.move([l9, f.unit('ru', 'ru.L81')], ['uQ6', 'uR6', 'uS6']);
      const gun = f.sw('ge', 'ge.AT50L');
      let turn = 2;
      for (; turn <= 5; turn++) {
        f.until('RPh', { turn, attacker: 'ru' });
        f.act({ type: 'rally.recover', unit: l9, sw: gun });
        if (f.state.pieces[gun]!.loc.kind === 'held') break;
      }
      if (f.state.pieces[gun]!.loc.kind !== 'held') throw new Error('Fixture: the Russian 9-1 never Recovered the Gun');
      f.until('PFPh', { turn, attacker: 'ru' });
    },
  },
  {
    id: 'hero-mortar',
    scenarioId: 'asl-testbed-victory',
    title: 'A heroic leader with a mortar of 82mm or less: fire it as a light mortar, or as a hero (A15.23, A21.13, C9.2)',
    description:
      'German Turn 2 Prep Fire Phase. The German 9-2 set up in V6 is heroic (SSR 4). His 81mm Mortar crew handed him the Mortar in the first Rally Phase and moved off to W6. Right-click the Mortar: "Fire (as a light mortar: no Multiple ROF)" fires it as a light mortar (no Non-Qualified Use penalty, no Covered Arc, a leader may direct it, C9.2), and "Fire (as a hero: Non-Qualified, ROF less one)" fires it as a hero, as if captured and fired by an enemy crew (red TH#, +2 To Hit, B# -2, its Covered Arc; A15.23, A21.11). The Russian 4-4-7 in P6 is in range.',
    build(f) {
      victorySetup(f, { 'ru.447#3': 'uP6' }, { 'ge.L92#1': 'uV6' }, { 'ge.MTR81s': 'uV6' });
      f.until('RPh', { turn: 1, attacker: 'ge' });
      const crew = crewOf(f, 'ge', 'ge.MTR81s');
      const hero = f.unit('ge', 'ge.L92');
      if (f.state.pieces[hero]!.tags['heroic'] !== true) throw new Error('Fixture: the German 9-2 in V6 is not heroic (SSR 4)');
      f.settle('ge');
      f.act({ type: 'rally.transfer', sw: f.sw('ge', 'ge.MTR81s'), to: hero });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([crew], ['uW6']);
      f.until('PFPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'smc-ife',
    scenarioId: 'asl-testbed-victory',
    title: 'Two SMC fire a crew-served Gun\'s IFE as a non-qualified MMC (A21.13, C2.29)',
    description:
      'German Turn 2 Prep Fire Phase. The German 8-0 at U7 was handed the 20L AA Gun (IFE 4) by its crew in the first Rally Phase, and the crew moved off; the second 8-0 stands with him. Right-click the Gun: "Fire (8-0 + 8-0, Non-Qualified)" lists its IFE beside the To Hit shots. Fired on the IFT by the two SMC as a non-qualified MMC, it takes B# -2 and its Multiple ROF one less on top of the IFE\'s own one; there is no To Hit DR, so no +2; no leader directs it, and no other unit joins it (C2.29). Both 8-0s have used a SW this phase. The Russian 4-4-7 in P6 is in range.',
    build(f) {
      victorySetup(f, { 'ru.447#3': 'uP6' }, { 'ge.L80#1': 'uU7', 'ge.L80#2': 'uU7' }, { 'ge.AA20L4': 'uU7' });
      f.until('RPh', { turn: 1, attacker: 'ge' });
      const crew = crewOf(f, 'ge', 'ge.AA20L4');
      f.settle('ge');
      f.act({ type: 'rally.transfer', sw: f.sw('ge', 'ge.AA20L4'), to: f.unit('ge', 'ge.L80', 1) });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      f.move([crew], ['uV7']);
      f.until('PFPh', { turn: 2, attacker: 'ge' });
    },
  },
  {
    id: 'smc-gun-again',
    scenarioId: 'asl-testbed-victory',
    title: 'Two SMC fire their Mortar again after keeping its ROF: the "again" entry and Intensive Fire (A21.13, A9.2)',
    description:
      'Russian Prep Fire Phase. The Russian 9-1 and 8-1 stand in O6 with their own 82mm Mortar, handed to the 9-1 by its crew in the first Rally Phase (the crew moved off to N6). They have just fired it as a non-qualified MMC at the German 4-6-7 in U7 and kept its ROF (the fixture fires each Russian Prep Fire Phase until a shot keeps it). Right-click the Mortar: the same pair may fire it again ("Fire again (9-1 + 8-1, Non-Qualified)"), each SMC having used only that SW; Intensive Fire is offered beside it once the ROF is lost.',
    build(f) {
      victorySetup(f, { 'ru.L91#1': 'uO6', 'ru.L81#1': 'uO6' }, { 'ge.467#3': 'uU7' }, { 'ru.MTR82s': 'uO6' });
      f.until('RPh', { turn: 1, attacker: 'ru' });
      const mortar = f.sw('ru', 'ru.MTR82s');
      const crew = crewOf(f, 'ru', 'ru.MTR82s');
      const l9 = f.unit('ru', 'ru.L91');
      const l8 = f.unit('ru', 'ru.L81');
      f.act({ type: 'rally.transfer', sw: mortar, to: l9 });
      f.until('MPh', { turn: 1, attacker: 'ru' });
      f.move([crew], ['uN6']);
      // The pair's shot at U7, turned to it if need be (a Covered Arc of its own, C9.2: not a light mortar's shot).
      const shoot = (): boolean => {
        const d = f.decision;
        const ok = (shot: Record<string, unknown>) => !f.engine.validate(f.state, { type: 'fire.ordnance', shot, side: d.owner, decisionId: d.id } as Action);
        const base = { weapon: mortar, target: 'uU7', targetType: 'ATT', helper: l8 };
        const shot = ok(base) ? base : [0, 1, 2, 3, 4, 5].map((ca) => ({ ...base, ca })).find(ok);
        if (!shot) throw new Error('Fixture: the 9-1 and 8-1 may not fire the Mortar at U7');
        const before = f.events.length;
        f.act({ type: 'fire.ordnance', shot });
        return f.events.slice(before).some((e) => e.type === 'sk2.ordnance.rof' && (e.payload as { kept: boolean }).kept);
      };
      for (let turn = 2; turn <= 5; turn++) {
        f.until('PFPh', { turn, attacker: 'ru' });
        if (f.state.pieces[mortar]!.tags['malf'] === true) throw new Error('Fixture: the Mortar malfunctioned');
        if (shoot()) return;
      }
      throw new Error('Fixture: no shot kept the Mortar\'s ROF');
    },
  },
  {
    id: 'vehicle-cvp',
    scenarioId: 'asl-testbed-victory',
    title: 'A vehicle\'s VP: one, plus one for a working MA, plus one per five AF, plus two for its crew (A26.212, A26.213)',
    description:
      'Russian Turn 1 Prep Fire Phase. The PzKpfw IVF2 drove to R6, three hexes from the Russian 45L AT Gun and its crew in the open at O6. Fire the Gun at it: a kill books 6 CVP to the Russians (1, +1 for its working MA, +2 for its strongest AF of 6, +2 for its crew); had its MA malfunctioned first, 5. The T-34 M41 is worth 7 (its 11 AF: +3); Recalled it still scores when destroyed on the map (A26.221), but exits for none (A26.23).',
    build(f) {
      victorySetup(f, {}, { 'ge.pzivf2#1': 'uT6' }, { 'ru.AT45L': 'uO6' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      drive(f, f.unit('ge', 'ge.pzivf2'), ['uS6', 'uR6']);
      f.until('PFPh', { turn: 1, attacker: 'ru' });
    },
  },
  {
    id: 'crew-cvp',
    scenarioId: 'asl-testbed-victory',
    title: 'A crew is worth two VP; captured, two by side record; freed and still Unarmed, one (A26.211, A20.5)',
    description:
      'German Turn 1 Prep Fire Phase. The Russian 82mm Mortar crew and a 4-4-7 set up in P1 began as prisoners of the German 4-6-7 in S1 (SSR 1): the crew is an Unarmed HS now, and the ledger books it 2 CVP to the Germans (a captured crew by side record), the squad 2. The other Russian crew, with its 45L AT Gun, stands in the open at P6, three hexes from the German 4-6-7 with the MMG at S6: eliminated it books 2. Should the captured crew escape and stay Unarmed, the capture\'s 2 are lost and it is worth 1, as the Unarmed HS it now is.',
    build(f) {
      victorySetup(f, { 'ru.447#3': 'uP1' }, { 'ge.467#1': 'uS1', 'ge.467#2': 'uS6' }, { 'ru.MTR82s': 'uP1', 'ru.AT45L': 'uP6' });
      f.until('PFPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'prisoner-exit',
    scenarioId: 'asl-testbed-victory',
    title: 'Prisoners leaving the map with their Guard are the captor\'s Exit VP: normal now, double at the end (A26.23)',
    description:
      'German Turn 5 Movement Phase. The German 4-6-7 holding the two Russian prisoners set up in P1 (SSR 1: a 4-4-7, now an Unarmed squad, and the 82mm Mortar crew, now an Unarmed HS) has walked along the north edge with the 8-0 to A1 on the west edge, the German exit area. Move the 4-6-7 off the map: its own 2 Exit VP, and 2 more for each prisoner, credited to the Germans (a captured crew counts two, A20.5), 6 in all; the prisoners stay its prisoners off the map. Play on to the end of the scenario: the two prisoners\' rows count again (A26.23, A26.222), and so does their capture (A20.1). The German units exited (the 4-6-7 alone) are what a count of exited units sees: the prisoners are not Russian exits.',
    build(f) {
      victorySetup(f, { 'ru.447#3': 'uP1' }, { 'ge.467#1': 'uS1', 'ge.L80#1': 'uS1' }, { 'ru.MTR82s': 'uP1' });
      const stack = [f.unit('ge', 'ge.467', 1), f.unit('ge', 'ge.L80', 1)];
      const legs: [number, HexId[]][] = [
        [1, ['uR0', 'uQ1', 'uP1', 'uO2', 'uN2', 'uM2']],
        [2, ['uL2', 'uK3', 'uJ2', 'uI2', 'uH2']],
        [3, ['uG2', 'uF1', 'uE1', 'uD0']],
        [4, ['uC1', 'uB1', 'uA1']],
      ];
      for (const [turn, path] of legs) {
        f.until('MPh', { turn, attacker: 'ge' });
        f.move(stack, path);
      }
      f.until('MPh', { turn: 5, attacker: 'ge' });
    },
  },
  {
    id: 'game-end',
    scenarioId: 'asl-testbed-victory',
    title: 'The end of the scenario: what counts double, what counts once, what is judged on the truth (A20.1, A26.222, A26.15)',
    description:
      'Russian Turn 5 Advance Phase: with no Close Combat to come, ending it ends the scenario. The German 4-6-7 at S1 still guards the Russian 4-4-7 and 82mm Mortar crew of P1 (SSR 1); the German 4-6-7 at GG10 still guards the Russian 4-4-7 of P10, but abandoned the 4-2-6 there in its first Advance Phase and stayed: with an enemy in its Location the 4-2-6 is still a prisoner, its capture\'s CVP still the Germans\' (A20.5, A20.53), but under no guard, so it does not count double (A20.1). The German 50L AT Gun, dropped at S6, was Recovered by the Russian 4-5-8 (captured, A26.222; the fixture retries the Recovery dr each Russian Rally Phase until it succeeds). A Russian 4-2-6 is hidden in the K4-K5 building (SSR 3) and a two-counter Dummy stack sits in the N1 woods. End the phase: the prisoners still under guard count double as German Casualty VP (A20.1) and the captured Gun double for the Russians (A26.222), the abandoned 4-2-6 once only; the hidden squad and the Dummy stack change nothing (the Germans had no Exit VP to win with); the result is the Russians\'.',
    build(f) {
      const abandoned = f.unit('ru', 'ru.426', 1);
      victorySetup(
        f,
        { 'ru.447#3': 'uP1', 'ru.447#2': 'uP10', 'ru.426#1': 'uP10', 'ru.458#2': 'uP6', 'ru.426#2': 'uK4' },
        { 'ge.467#1': 'uS1', 'ge.467#2': 'uGG10', 'ge.467#3': 'uGG9' },
        { 'ru.MTR82s': 'uP1', 'ge.AT50L': 'uS6' },
        { hidden: ['ru.426#2'], dummies: { uN1: 2 } },
      );
      f.until('MPh', { turn: 1, attacker: 'ge' });
      const crew = crewOf(f, 'ge', 'ge.AT50L');
      f.act({ type: 'move.drop', sw: f.sw('ge', 'ge.AT50L') });
      f.move([crew], ['uT6', 'uU6']);
      f.until('APh', { turn: 1, attacker: 'ge' });
      f.act({ type: 'prisoners.abandon', units: [abandoned] });
      f.until('MPh', { turn: 1, attacker: 'ru' });
      const sq = f.unit('ru', 'ru.458', 2);
      f.move([sq], ['uQ6', 'uR6', 'uS6']);
      const gun = f.sw('ge', 'ge.AT50L');
      for (let turn = 2; turn <= 5 && f.state.pieces[gun]!.loc.kind !== 'held'; turn++) {
        f.until('RPh', { turn, attacker: 'ru' });
        f.act({ type: 'rally.recover', unit: sq, sw: gun });
      }
      if (f.state.pieces[gun]!.loc.kind !== 'held') throw new Error('Fixture: the Russian 4-5-8 never Recovered the Gun');
      f.until('APh', { turn: 5, attacker: 'ru' });
    },
  },
  {
    id: 'escort-off',
    scenarioId: 'asl-testbed-victory',
    title: 'A Guard escorts its prisoners off its Friendly Board Edge: not eliminated, the prisoners still captured (A20.53)',
    description:
      'German Turn 1 Movement Phase. The German 4-6-7 at GG10 holds the Russian 4-4-7 and 2-2-6 set up in P10 (SSR 2) as prisoners, on the east edge: the German Friendly Board Edge (their setup area alone reaches it). Right-click it: "Escort prisoners off (east edge)" once it is moving, or step it into the offboard hex beyond the edge, lit while it moves. It leaves the map without counting as eliminated (no Russian CVP for it), and its prisoners stay captured: 4 CVP to the Germans, double at the end of the scenario (A20.1, A26.222). The 4-6-7 at S1 with the prisoners of P1 stands on the north edge, which is no Friendly Board Edge (the Russians set up along it too): its entry is greyed with the reason. The 4-4-7 at GG7 has no prisoners, so its wheel has no such entry: only a Guard with prisoners is offered one.',
    build(f) {
      victorySetup(f, { 'ru.447#2': 'uP10', 'ru.426#1': 'uP10', 'ru.447#3': 'uP1' }, { 'ge.467#2': 'uGG10', 'ge.467#3': 'uGG9', 'ge.447#1': 'uGG7', 'ge.467#1': 'uS1' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
    },
  },
  {
    id: 'control-armed',
    scenarioId: 'asl-testbed-victory',
    title: 'Control by armed units: a freed Unarmed squad takes nothing; an armed AFV keeps Infantry from its hex (A26.11, A26.12)',
    description:
      'Russian Turn 1 Advance Phase. The German 4-6-7 at GG10 abandoned the Russian 4-4-7 it held there (SSR 2) in its Advance Phase and advanced to GG9 with the 2-2-6 it still guards: with no enemy left in GG10 the 4-4-7 was freed, an Unarmed squad (A20.54). It is alone in GG10 and Good Order, yet the hex stays German: an Unarmed unit neither gains nor denies Control (A26.11, Index "Armed"). The PzKpfw IVF2 drove to Q7, beside the Russian 4-4-7 in the P7 building; alone there it holds Q7 for the Germans (A26.12). Advance the 4-4-7 into Q7 (a PAATC first, A11.6): while the armed AFV is there the squad takes nothing, and the AFV, blocked by an armed enemy unit, holds Q7 no more: the hex is back to whatever it was (A26.11, A26.12). The 4-4-7 takes Q7 once the AFV has gone.',
    build(f) {
      const freed = f.unit('ru', 'ru.447', 2);
      victorySetup(f, { 'ru.447#2': 'uP10', 'ru.426#1': 'uP10', 'ru.447#1': 'uP7' }, { 'ge.467#2': 'uGG10', 'ge.467#3': 'uFF7', 'ge.pzivf2#1': 'uT7' });
      f.until('MPh', { turn: 1, attacker: 'ge' });
      drive(f, f.unit('ge', 'ge.pzivf2', 1), ['uS7', 'uR7', 'uQ7']);
      f.until('APh', { turn: 1, attacker: 'ge' });
      f.act({ type: 'prisoners.abandon', units: [freed] });
      f.advance([f.unit('ge', 'ge.467', 2)], 'uGG9');
      f.until('APh', { turn: 1, attacker: 'ru' });
    },
  },
);
