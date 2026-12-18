import { describe, expect, it } from 'vitest';
import type { Action, Ctx, Engine, GameState, LoggedEvent, RuleModule } from '@asl/engine';
import { askPhaseOwner } from '../../src/common/turn';
import { CZ_DEF, CZ_DEF_ID, ESCORT_EVENT, aslConcealmentModules, aslCoreModules, capture, controlState, piecesModule, redactState, turnModule, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { act, makeEngine, type PieceSpec } from '../fixtures';

/*
 * Non-interference twins for exit, escort and the end of the scenario (A12.1 footnote 18; A26.15): positions that differ
 * only in a secret one seat may not know, played alike. For that seat the snapshots, the events of each step, its legal
 * list and its refusals are the same in both twins until an event the rules make public (an escort off the map, a "?"
 * lost, the result).
 */
const ASL: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules, ...aslConcealmentModules];
const captureModule: RuleModule = {
  id: 'test.victoryTwins',
  install(r) {
    r.action<Action & { unit: string; guard: string }>({
      type: 'test.capture',
      decisionKinds: ['phase'],
      resolve: (ctx: Ctx, a, d) => {
        capture(ctx, a.unit, a.guard, 'cc');
        ctx.popDecision(d.id);
        askPhaseOwner(ctx, d.owner);
      },
    });
  },
};

/** `viewer`'s snapshot as the server's views hold it (decision ids and a moving stack's number are the view layer's own). */
const view = (engine: Engine, s: GameState, viewer: string) => {
  const v = redactState(engine, s, viewer);
  const pieces = Object.fromEntries(Object.keys(v.pieces).sort().map((k) => [k, v.pieces[k]]));
  const move = v.ext['sk1.move'] as Record<string, unknown> | undefined;
  const ext = move ? { ...v.ext, 'sk1.move': { ...move, stack: 'm' } } : v.ext;
  return JSON.stringify({ ...v, seq: 0, pieces, ext }, (k, x) => (k === 'id' && typeof x === 'string' && /^d\d+$/.test(x) ? 'd' : x));
};
const legalOf = (engine: Engine, s: GameState, viewer: string) => JSON.stringify(engine.currentDecision(s)?.owner === viewer ? engine.legalActions(s, viewer).map(({ decisionId: _d, ...a }) => a) : []);
const stream = (e: Engine, s: GameState, events: LoggedEvent[], viewer: string) =>
  e.redactTransition(viewer, (x) => redactState(e, x, viewer), s, events).map((ev) => ({ type: ev.type, payload: ev.type === 'view.patch' ? '…' : ev.payload }));
const norm = (x: unknown) => JSON.stringify(x, (k, v) => ((k === 'id' && typeof v === 'string' && /^d\d+$/.test(v)) || k === 'stack' ? 'd' : v));

/**
 * Plays the same script in both twins and compares `viewer`'s view, stream and legal list at each step until the first
 * event in `pub`; returns the two streams' first public event types and the final states.
 */
function compare(A: { engine: Engine; state: GameState }, B: { engine: Engine; state: GameState }, viewer: string, step: (engine: Engine, s: GameState) => Omit<Action, 'side' | 'decisionId'> | null, pub: (type: string) => boolean, max = 400) {
  let sa = A.state;
  let sb = B.state;
  expect(view(A.engine, sa, viewer)).toBe(view(B.engine, sb, viewer));
  for (let i = 0; i < max; i++) {
    const pa = step(A.engine, sa);
    const pb = step(B.engine, sb);
    if (!pa || !pb) return { sa, sb, public: null as string | null };
    // The viewer's own moves are the same in both twins; the other seat's may differ only in what the viewer cannot see.
    if (A.engine.currentDecision(sa)!.owner === viewer) expect(norm(pa)).toBe(norm(pb));
    const ta = A.engine.submit(sa, { ...pa, side: A.engine.currentDecision(sa)!.owner, decisionId: A.engine.currentDecision(sa)!.id } as Action);
    const tb = B.engine.submit(sb, { ...pb, side: B.engine.currentDecision(sb)!.owner, decisionId: B.engine.currentDecision(sb)!.id } as Action);
    const ea = stream(A.engine, sa, ta.events as never, viewer);
    const eb = stream(B.engine, sb, tb.events as never, viewer);
    const at = (es: { type: string }[]) => es.findIndex((e) => pub(e.type));
    const cut = Math.min(...[at(ea), at(eb)].map((k) => (k < 0 ? Infinity : k)));
    const head = (es: unknown[]) => norm(Number.isFinite(cut) ? es.slice(0, cut) : es);
    expect(head(ea), `step ${i} ${pa.type}`).toBe(head(eb));
    sa = ta.state;
    sb = tb.state;
    if (Number.isFinite(cut)) return { sa, sb, public: (ea[cut] ?? eb[cut])!.type };
    expect(view(A.engine, sa, viewer), `after step ${i} ${pa.type}`).toBe(view(B.engine, sb, viewer));
    expect(legalOf(A.engine, sa, viewer), `legal after step ${i}`).toBe(legalOf(B.engine, sb, viewer));
  }
  return { sa, sb, public: null };
}

/** Ends every phase and declines every choice, as a player passing through. */
const passOn = (engine: Engine, s: GameState) => {
  if (s.result) return null;
  const d = engine.currentDecision(s)!;
  const legal = engine.legalActions(s, d.owner);
  const a = legal.find((x) => x.type === 'defPass') ?? legal.find((x) => x.type === 'move.end') ?? legal.find((x) => x.type === 'endPhase') ?? legal.find((x) => x.type === 'rally.done') ?? legal.find((x) => x.type === 'cc.declare' && !(x['attacks'] as unknown[] | undefined)?.length) ?? legal.find((x) => x.type !== 'escort.off')!;
  const { side: _s, decisionId: _d, ...rest } = a;
  return rest;
};

describe('a German "?" Guard stack with prisoners on its Friendly Board Edge, beside a Dummy stack or a real one (A20.53, A12.1)', () => {
  // Board u: the Germans set up on/between hexrows S and GG, so the east edge is their Friendly Board Edge. The Guard's
  // stack is a "?" over a 4-6-7 holding a Russian 4-4-7 (the Russian sees his prisoner under that "?": a prisoner shares its
  // Guard's "?", Q&A to A12.121 & A20.5). The secret is the other "?" stack on the edge: a Dummy or a 4-4-7 without prisoners.
  const cols = (from: string, to: string) => {
    const all = ['C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z', 'AA', 'BB', 'CC', 'DD', 'EE', 'FF', 'GG'];
    return all.slice(all.indexOf(from), all.indexOf(to) + 1).flatMap((c) => Array.from({ length: 11 }, (_, i) => `u${c}${i}`));
  };
  const scenario: Partial<ScenarioDef> = {
    firstSide: 'ge',
    turns: 2,
    sides: [
      { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
      { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
    ],
    forces: [
      { id: 'ru', side: 'ru', units: [], setup: { kind: 'area', description: 'C-P', hexes: cols('C', 'P') } },
      { id: 'ge', side: 'ge', units: [], setup: { kind: 'area', description: 'S-GG', hexes: cols('S', 'GG') } },
    ],
  };
  const cz = (id: string, hex: string): PieceSpec => ({ id, def: CZ_DEF_ID, side: 'ge', hex });
  const bed = (other: PieceSpec[]) => {
    const g = makeEngine({
      board: 'u',
      scenario,
      modules: ASL,
      extra: [captureModule],
      startPhase: 'MPh',
      counters: { [CZ_DEF_ID]: CZ_DEF },
      pieces: [
        cz('a', 'uGG5'),
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uGG5', tags: { concealed: true } },
        { id: 'p', def: 'ru.447', side: 'ru', hex: 'uGG5' },
        ...other,
        { id: 'x', def: 'ge.467', side: 'ge', hex: 'uS2' },
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'uC5' },
      ],
      seed: 'twins',
    });
    return { engine: g.engine, state: act(g.engine, g.state, { type: 'test.capture', unit: 'p', guard: 'g' }).state };
  };
  const twins = () => [bed([cz('b', 'uGG8'), cz('c', 'uGG8')]), bed([cz('b', 'uGG8'), { id: 'h', def: 'ge.447', side: 'ge', hex: 'uGG8', tags: { concealed: true } }])] as const;

  it('the Russian seat: the same view, stream and legal list through the German move until the escort, which is public', () => {
    const [A, B] = twins();
    expect(A.state.pieces['p']!.loc).toEqual({ kind: 'guarded', by: 'g' });
    // The German starts the Guard's move and escorts it off; every other choice passes.
    const german = (engine: Engine, s: GameState) => {
      if (engine.currentDecision(s)!.owner !== 'ge' || s.pieces['g']!.loc.kind !== 'hex') return passOn(engine, s);
      return s.ext['sk1.move'] ? { type: 'escort.off', unit: 'g' } : { type: 'move.start', units: ['g'] };
    };
    const r = compare(A, B, 'ru', german, (t) => t === ESCORT_EVENT || t === 'sk4.concealment.lost' || t === 'asl.cz.dummyRemoved' || t === 'game.ended' || t === 'dice.rolled');
    // The escort is the first public event: the "?" left behind with no unit beneath it is removed; the Guard is off the map.
    expect(r.public).toBe('asl.cz.dummyRemoved');
    expect(r.sa.pieces['g']!.loc).toEqual({ kind: 'offboard', edge: 'escorted' });
    // The escort itself is public: the Guard leaves the map in both twins alike.
    expect(r.sa.pieces['g']?.loc ?? null).toEqual(r.sb.pieces['g']?.loc ?? null);
  });

  it('the Russian seat: probes the Russian might make are refused alike, and the German legal list differs only by what is real', () => {
    const [A, B] = twins();
    // Nothing the Russian is offered or refused turns on the edge stack's secret.
    expect(legalOf(A.engine, A.state, 'ru')).toBe(legalOf(B.engine, B.state, 'ru'));
    const probe = { type: 'escort.off', unit: 'g' };
    const d = A.engine.currentDecision(A.state)!;
    const e = B.engine.currentDecision(B.state)!;
    expect(A.engine.validate(A.state, { ...probe, side: 'ru', decisionId: d.id } as Action)).toBe(B.engine.validate(B.state, { ...probe, side: 'ru', decisionId: e.id } as Action));
  });
});

describe('the last Player Turn ending with a hidden Russian squad Controlling a building, or the building empty (A26.15)', () => {
  // A three-hex stone building K5 (zK5, zK6, zK7); the Russians win if they Control it at the end. In one twin a hidden
  // Russian 4-4-7 is in zK7 (not ADJACENT to zK5, so nothing else turns on it); in the other nothing is. A German 4-6-7
  // enters zK5 in the last German MPh.
  const bed = (hidden: boolean) =>
    makeEngine({
      board: 'z',
      scenario: {
        firstSide: 'ru',
        turns: 1,
        sides: [
          { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
          { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
        ],
        victory: [{ kind: 'controlBuildings', side: 'ru', buildings: ['K5'], atLeast: 1 }],
      },
      modules: ASL,
      startPhase: 'RPh',
      terrain: { zK5: { terrain: 'building-stone', buildingId: 'K5' }, zK6: { terrain: 'building-stone', buildingId: 'K5' }, zK7: { terrain: 'building-stone', buildingId: 'K5' } },
      pieces: [...(hidden ? [{ id: 'r1', def: 'ru.447', side: 'ru', hex: 'zK7', tags: { hip: true } }] : []), { id: 'r2', def: 'ru.447', side: 'ru', hex: 'zA1' }, { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zJ4' }],
      seed: 'twins',
    });

  it('the German seat: the same views, streams and legal lists to the end; the result is judged on the truth', () => {
    const A = bed(true);
    const B = bed(false);
    // Through the Russian Player Turn to the German MPh, then the German enters zK5 and passes on to the end.
    const step = (engine: Engine, s: GameState) => {
      if (s.result) return null;
      const d = engine.currentDecision(s)!;
      const g1 = s.pieces['g1']!.loc;
      if (d.owner === 'ge' && s.attacker === 'ge' && s.phase === 'MPh' && d.kind === 'phase' && g1.kind === 'hex' && g1.hex === 'zJ4')
        return s.ext['sk1.move'] ? { type: 'move.step', to: 'zK5' } : { type: 'move.start', units: ['g1'] };
      return passOn(engine, s);
    };
    const r = compare(A, B, 'ge', step, (t) => t === 'game.ended' || t === 'sk2.hip.unitRevealed', 600);
    expect(r.sa.pieces['g1']!.loc).toMatchObject({ kind: 'hex', hex: 'zK5' });
    // Played to the end, the result is the truth: the hidden squad denies the building to the German, so the Russian wins.
    const end = (g: { engine: Engine; state: GameState }, s0: GameState) => {
      let s = s0;
      for (let i = 0; i < 400 && !s.result; i++) s = act(g.engine, s, passOn(g.engine, s)!).state;
      return s;
    };
    const fa = end(A, r.sa);
    const fb = end(B, r.sb);
    expect(fa.result?.winner).toBe('ru');
    expect(fb.result?.winner).toBe('ge');
  });
});

describe('Control by armed units in secret: a German squad entering a building beside a hidden or concealed Russian (A26.11, A26.12, A26.15)', () => {
  // A three-hex stone building K5 (zK5, zK6, zK7); the Germans win if they Control it at the end. A German 4-6-7 enters zK5
  // in the last German MPh. The secret is in zK7, not ADJACENT to zK5, so nothing else turns on it.
  const bed = (secret: PieceSpec[]) =>
    makeEngine({
      board: 'z',
      scenario: {
        firstSide: 'ru',
        turns: 1,
        sides: [
          { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
          { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
        ],
        victory: [{ kind: 'controlBuildings', side: 'ge', buildings: ['K5'], atLeast: 1 }],
      },
      modules: ASL,
      startPhase: 'RPh',
      counters: { [CZ_DEF_ID]: CZ_DEF },
      terrain: { zK5: { terrain: 'building-stone', buildingId: 'K5' }, zK6: { terrain: 'building-stone', buildingId: 'K5' }, zK7: { terrain: 'building-stone', buildingId: 'K5' } },
      pieces: [...secret, { id: 'r2', def: 'ru.447', side: 'ru', hex: 'zA1' }, { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zJ4' }],
      seed: 'twins',
    });
  const step = (engine: Engine, s: GameState) => {
    if (s.result) return null;
    const d = engine.currentDecision(s)!;
    const g1 = s.pieces['g1']!.loc;
    if (d.owner === 'ge' && s.attacker === 'ge' && s.phase === 'MPh' && d.kind === 'phase' && g1.kind === 'hex' && g1.hex === 'zJ4')
      return s.ext['sk1.move'] ? { type: 'move.step', to: 'zK5' } : { type: 'move.start', units: ['g1'] };
    return passOn(engine, s);
  };
  const end = (g: { engine: Engine; state: GameState }, s0: GameState) => {
    let s = s0;
    for (let i = 0; i < 400 && !s.result; i++) s = act(g.engine, s, passOn(g.engine, s)!).state;
    return s;
  };
  const pub = (t: string) => t === 'game.ended' || t === 'sk2.hip.unitRevealed' || t === 'sk4.concealment.lost' || t === 'asl.cz.dummyRemoved';
  const germanControl = (g: { engine: Engine; state: GameState }, s: GameState) => controlState(g.engine.env(s)).buildings['K5'];

  it('a hidden Russian T-34 in the building, or none: the German views identical; the truth differs, the AFV denying the building', () => {
    const A = bed([{ id: 't', def: 'ru.T34M41', side: 'ru', hex: 'zK7', tags: { hip: true, vca: 0, ca: 0 } }]);
    const B = bed([]);
    const r = compare(A, B, 'ge', step, pub, 600);
    expect(r.sa.pieces['g1']!.loc).toMatchObject({ kind: 'hex', hex: 'zK5' });
    expect(germanControl(A, r.sa)).toBeUndefined();
    expect(germanControl(B, r.sb)).toBe('ge');
    expect(end(A, r.sa).result?.winner).toBe('ru');
    expect(end(B, r.sb).result?.winner).toBe('ge');
  });

  it('a "?" over an Unarmed squad, a Dummy stack, or a "?" over an armed 4-4-7: the German views identical in all three; only the armed squad denies', () => {
    const cz = (id: string): PieceSpec => ({ id, def: CZ_DEF_ID, side: 'ru', hex: 'zK7' });
    const unarmed = bed([cz('c1'), { id: 'x', def: 'x.unarmed', side: 'ru', hex: 'zK7', tags: { concealed: true } }]);
    const dummy = bed([cz('c1'), cz('c2')]);
    const armed = bed([cz('c1'), { id: 'x', def: 'ru.447', side: 'ru', hex: 'zK7', tags: { concealed: true } }]);
    const r1 = compare(unarmed, dummy, 'ge', step, pub, 600);
    const r2 = compare(unarmed, armed, 'ge', step, pub, 600);
    expect(germanControl(unarmed, r1.sa)).toBe('ge');
    expect(germanControl(dummy, r1.sb)).toBe('ge');
    expect(germanControl(armed, r2.sb)).toBe('ru');
    expect(end(unarmed, r1.sa).result?.winner).toBe('ge');
    expect(end(dummy, r1.sb).result?.winner).toBe('ge');
    expect(end(armed, r2.sb).result?.winner).toBe('ru');
  });
});

describe('a hidden Russian Gun whose crew is gone, or no Gun, where German units stand (A12.34, A4.43, A26.222)', () => {
  // Board u, the German Rally Phase. A German 8-0 and a 4-6-7 stand in the woods of uJ5 (ruled woods here). In one twin a
  // hidden Russian 45L AT Gun lies unpossessed in uJ5, its crew gone; in the other nothing does. Neither German unit may
  // Recover what its side cannot see (A12.1: a hidden unit "need not be revealed"), so no Recovery is offered or accepted.
  const bed = (gun: boolean) =>
    makeEngine({
      board: 'u',
      scenario: { firstSide: 'ge', turns: 2, sides: [{ side: 'ge', name: 'German', nationality: 'ge', elr: 3 }, { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }] },
      modules: ASL,
      startPhase: 'RPh',
      terrain: { uJ5: { terrain: 'woods' } },
      pieces: [
        { id: 'l', def: 'ge.L80', side: 'ge', hex: 'uJ5' },
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ5' },
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'uC1' },
        ...(gun ? [{ id: 'rgun', def: 'ge.AT75L', side: 'ru', hex: 'uJ5', tags: { hip: true, ca: 0 } }] : []),
      ],
      seed: 'twins',
    });

  it('the German seat: the same view and legal list; a Recovery of the hidden Gun is refused as one of nothing', () => {
    const A = bed(true);
    const B = bed(false);
    expect(view(A.engine, A.state, 'ge')).toBe(view(B.engine, B.state, 'ge'));
    expect(legalOf(A.engine, A.state, 'ge')).toBe(legalOf(B.engine, B.state, 'ge'));
    for (const unit of ['l', 'g']) {
      const probe = { type: 'rally.recover', unit, sw: 'rgun' };
      const da = A.engine.currentDecision(A.state)!;
      const db = B.engine.currentDecision(B.state)!;
      expect(A.engine.validate(A.state, { ...probe, side: 'ge', decisionId: da.id } as Action), unit).toBe(B.engine.validate(B.state, { ...probe, side: 'ge', decisionId: db.id } as Action));
    }
    // Through the rest of the game (two turns, no Victory Conditions) to its end, which is public.
    const r = compare(A, B, 'ge', passOn, (t) => t === 'sk2.hip.unitRevealed' || t === 'game.ended', 400);
    expect(r.public).toBe('game.ended');
  });
});
