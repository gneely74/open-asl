import type { ScenarioDef } from '@asl/rules';
import { hexesWhere, multiHexBuildingsWhere } from './areas';

/** The multi-hex stone buildings of board u's village (hexrows I-P): I3-I5, K4-K5, L3-M3, L5-M5, L8-M9, M7-N7, P2-P3. */
export const TESTBED_VC_BUILDINGS = multiHexBuildingsWhere('u', { rows: ['I', 'P'], terrain: 'building-stone' });
/** Board u's Level 1 hill hexes (hexrows C-H). */
export const TESTBED_HILL_HEXES = hexesWhere('u', { elevation: 1 });

/**
 * Open ASL's own development scenario for the Full ASL ruleset (not an MMP scenario and no real
 * battle): it is only offered in the Full ASL lobby, which is itself behind the development gate.
 * Board u has every terrain the Chapter A work starts with (stone and wooden buildings with upper
 * levels, a level-1 hill, woods, brush, orchards, roads).
 *
 * The Russians hold the hill and the stone village west of hexrow Q; the Germans set up in the woods
 * and brush east of hexrow R and attack across the open ground, so the fighting reaches the
 * multi-level buildings, the orchards and the hill that the later Chapter A steps (levels, Bypass,
 * LOS heights, fortified buildings) are tested on. Every force and rule here is test-bed data, written
 * for the purpose; nothing is taken from a scenario card. Dev fixtures that jump to set positions in
 * this scenario are in `packages/content/src/fixtures.ts`. Both sides have ELR 1 and SAN 7 so that ELR failures
 * and sniper activations come up often in play tests.
 */
export const ASL_TESTBED_SCENARIO: ScenarioDef = {
  id: 'asl-testbed',
  ruleset: 'full-asl',
  product: 'demo',
  number: 'T1',
  title: 'T1 Full ASL Test Bed',
  place: 'Training ground, Eastern Front',
  boards: [{ board: 'u', position: '0,0' }],
  turns: 5,
  halfFinalTurn: false,
  month: 8,
  firstSide: 'ge',
  sides: [
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 1, san: 7, setupFirst: true },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 1, san: 7 },
  ],
  notes: [
    'Development test bed for the Full ASL rules: not a historical scenario, and not balanced. Its forces and rules change as the Chapter A work lands.',
    'Each side has a SAN of 7 and places its Sniper counter before play, the DEFENDER first (A14.2). A TH, MC, TC, IFT or Entrenching DR of 7 made in a fire phase or the MPh calls for the other side\'s Sniper dr, whose 1 or 2 its owner may forfeit to reposition the counter (A14.1, A14.2), else a Random Location DR from the counter finds the target (A14.2, A14.21) and the dr resolves the attack: a 1 eliminates a SMC or the enemy Sniper, breaks a MMC or STUNs a CE crew; a 2 wounds a SMC, pins a MMC or the enemy Sniper, or Stuns a CE crew; every broken unit there is DM (A14.3, A14.31, A10.62). Then the side attacked may make a Sniper Check with its unpinned Good Order units there that have not fired or moved: they become TI, and a Final DR of 2 or less eliminates the Sniper (its SAN one lower), a 3 pins it (A14.4).',
  ],
  forces: [
    {
      id: 'ru',
      side: 'ru',
      units: [
        { def: 'ru.L91', count: 1 },
        { def: 'ru.L70', count: 1 },
        { def: 'ru.458', count: 1, withSw: ['ru.MMG'] },
        { def: 'ru.458', count: 1 },
        { def: 'ru.447', count: 1, withSw: ['ru.HMG'] },
        { def: 'ru.447', count: 1, withSw: ['ru.LMG'] },
        { def: 'ru.447', count: 1 },
        { def: 'ru.527', count: 1 },
        { def: 'ru.426', count: 2 },
      ],
      setup: { kind: 'area', description: 'set up on/between hexrows C and P', hexes: hexesWhere('u', { rows: ['C', 'P'] }) },
    },
    {
      id: 'ge',
      side: 'ge',
      units: [
        { def: 'ge.L92', count: 1 },
        { def: 'ge.L80', count: 1 },
        { def: 'ge.838', count: 1, withSw: ['ge.FT', 'ge.DC'] },
        { def: 'ge.548', count: 1 },
        { def: 'ge.467', count: 1, withSw: ['ge.HMG'] },
        { def: 'ge.467', count: 1, withSw: ['ge.MMG'] },
        { def: 'ge.467', count: 1, withSw: ['ge.LMG'] },
        { def: 'ge.447', count: 2 },
      ],
      setup: { kind: 'area', description: 'set up on/between hexrows S and GG', hexes: hexesWhere('u', { rows: ['S', 'GG'] }) },
    },
  ],
  victoryText:
    'Test bed victory: the Germans win at game end if they Control at least four of the seven multi-hex stone buildings on/between hexrows I and P, and at least two Level 1 hill hexes.',
  victory: [
    {
      kind: 'all',
      side: 'ge',
      of: [
        { kind: 'controlBuildings', side: 'ge', buildings: TESTBED_VC_BUILDINGS, atLeast: 4 },
        { kind: 'controlHexes', side: 'ge', hexes: TESTBED_HILL_HEXES, atLeast: 2, hexesLabel: 'Level 1 hill hexes' },
      ],
    },
  ],
  ssr: [
    {
      module: 'fortified-buildings',
      params: { side: 'ru', count: 4, unit: 'location', exact: true, within: 'setup' },
      text: 'Before setting up, the Russian player secretly designates exactly four building Locations in hexes of the Russian setup area as Fortified Building Locations (B23.911); an upper level may be fortified only above a fortified ground level (B23.912).',
    },
    {
      module: 'hidden-units',
      params: { side: 'ru', quota: 1, notOpenGround: true, rule: 'SSR 2' },
      text: 'One Russian squad (or its equivalent) may set up using HIP (A12.3) in a hex that is not Open Ground.',
    },
    {
      module: 'fortifications',
      params: { side: 'ru', foxholes: 3, trenches: 2, wire: 2, roadblocks: 1, pillboxes: [{ capacity: 1, ca: 3, nca: 5 }], mines: { factors: 12, known: 6, dummies: 1, at: true }, within: 'setup', rule: 'SSR 3' },
      text: 'The Russians receive 3 squads of foxhole capacity, two trenches, two Wire counters, 12 A-P minefield factors (which may be exchanged for A-T mines, B28.5), 6 Known minefield factors with one Dummy Minefield counter, one roadblock and one 1+3+5 pillbox. They are set up in the Russian setup area with the Russian units, hidden or open per A12.33; minefields are recorded (B28.1).',
    },
  ],
};

/**
 * The test bed with fires already burning (full ASL B25) and the conditions a fire needs: EC Very Dry, a Mild Breeze
 * blowing north-east (hexside 5 of the hex grid), a Blaze in M3 (stone, ground), a Flame in L3 and burning woods at T2,
 * and K4 already stone rubble. Everything else is the test bed. Dev fixtures for spreading fire, collapse and Flame
 * clearance start here, where no die is needed to get a fire going.
 */
export const ASL_TESTBED_FIRE_SCENARIO: ScenarioDef = {
  ...ASL_TESTBED_SCENARIO,
  id: 'asl-testbed-fire',
  number: 'T2',
  title: 'T2 Full ASL Test Bed: Fire',
  ec: 'veryDry',
  weather: { wind: { from: 'SW', force: 'breeze', dir: 5 } },
  notes: [...ASL_TESTBED_SCENARIO.notes!, 'Fires burn at the start: a Blaze in M3 and the T2 woods, a Flame in L3, rubble in K4; the EC are Very Dry and a Mild Breeze blows north-east, so that Fire spreads fast.'],
  ssr: [
    ...ASL_TESTBED_SCENARIO.ssr,
    {
      module: 'fires',
      params: { blazes: ['uM3', 'uT2'], flames: ['uL3'], rubble: [{ hex: 'uK4', kind: 'stone' }] },
      text: 'M3 and the T2 woods are ablaze and L3 holds a Flame at the start; K4 is stone rubble. Environmental Conditions are Very Dry and a Mild Breeze blows toward the north-east.',
    },
  ],
};

/**
 * The test bed for minefields (full ASL B28): the Germans add a PzKpfw IVF2 and a PSW 234/1; the Russians have more
 * minefield factors (18 recorded, 24 Known: room for a Known belt, B28.46) and Booby Trap capability Level A on board u
 * (B28.9), Russians set up in P10 or O10 begin broken (for rout through and round minefields); the Known minefield the Russians put in N9 has a Trail Break from its O9 hexside to its M10 one, as if cleared.
 */
export const ASL_TESTBED_MINES_SCENARIO: ScenarioDef = {
  ...ASL_TESTBED_SCENARIO,
  id: 'asl-testbed-mines',
  number: 'T3',
  title: 'T3 Full ASL Test Bed: Minefields',
  forces: ASL_TESTBED_SCENARIO.forces.map((f) => (f.side === 'ge' ? { ...f, units: [...f.units, { def: 'ge.pzivf2', count: 1 }, { def: 'ge.psw2341', count: 1 }] } : f)),
  notes: [...ASL_TESTBED_SCENARIO.notes!, 'Minefields: the Germans add two AFV; the Russians have more mines, Booby Traps on board u and a Trail Break through N9.'],
  ssr: [
    ...ASL_TESTBED_SCENARIO.ssr.map((r) =>
      r.module === 'fortifications'
        ? {
            ...r,
            params: { ...r.params, mines: { factors: 18, known: 24, dummies: 1, at: true } },
            text: 'The Russians receive 3 squads of foxhole capacity, two trenches, two Wire counters, 18 A-P minefield factors (which may be exchanged for A-T mines, B28.5), 24 Known minefield factors with one Dummy Minefield counter, one roadblock and one 1+3+5 pillbox. They are set up in the Russian setup area with the Russian units, hidden or open per A12.33; minefields are recorded (B28.1).',
          }
        : r,
    ),
    {
      module: 'booby-traps',
      params: { side: 'ru', boards: ['u'], level: 'A', rule: 'SSR 4' },
      text: 'The Russians have Booby Trap capability Level A on board u (B28.9): a German Task Check of an Original 11 or 12 on board u causes Casualty Reduction to a unit of its Location.',
    },
    {
      module: 'trail-breaks',
      params: { tbs: [{ hex: 'uN9', sides: [2, 5] }] },
      text: 'N9 holds a Trail Break across its O9 and M10 hexsides (B24.74, B28.61).',
    },
    {
      module: 'set-up-broken',
      params: { side: 'ru', hexes: ['uP10', 'uO10'] },
      text: 'Russian units set up in P10 or O10 begin play broken, under DM.',
    },
  ],
};

/**
 * The test bed for pillboxes (full ASL B30): the Germans add a PzKpfw IVF2 and a PSW 234/1 (ordnance against a pillbox),
 * the Russians a 45L AT Gun with its crew (a Gun in a pillbox, B30.45); Russians set up in O6 begin broken (a broken unit
 * inside a pillbox, B30.5). The fortification counters are the test bed's.
 */
export const ASL_TESTBED_PILLBOX_SCENARIO: ScenarioDef = {
  ...ASL_TESTBED_SCENARIO,
  id: 'asl-testbed-pillbox',
  number: 'T4',
  title: 'T4 Full ASL Test Bed: Pillboxes',
  forces: ASL_TESTBED_SCENARIO.forces.map((f) =>
    f.side === 'ge'
      ? { ...f, units: [...f.units, { def: 'ge.pzivf2', count: 1 }, { def: 'ge.psw2341', count: 1 }, { def: 'ge.468', count: 1, withSw: ['ge.MTR'] }] }
      : { ...f, units: [...f.units, { def: 'ru.228c', count: 1, withSw: ['ru.AT45L'] }] },
  ),
  notes: [...ASL_TESTBED_SCENARIO.notes!, 'Pillboxes: the Germans add two AFV and the Russians a 45L AT Gun with its crew; Russians set up in O6 begin broken.'],
  ssr: [
    ...ASL_TESTBED_SCENARIO.ssr,
    {
      module: 'set-up-broken',
      params: { side: 'ru', hexes: ['uO6'] },
      text: 'Russian units set up in O6 (inside a pillbox there too) begin play broken, under DM.',
    },
  ],
};

/**
 * The test bed for vehicles and the fortification counters (full ASL B27.43, B27.51, B27.52, B9.32, B9.36, C10.3): the
 * Russians add a T-34 M41, which may set up beneath a trench (Hull Down, never moving), and a 45L AT Gun with its crew (to
 * push, and to fire at armor behind the roadblock); the Germans a PzKpfw IVF2, a PSW 234/1 (an Armored Car, slowed by a
 * foxhole), a 4-6-8 with a 50mm Mortar (Area Target Type fire at a hex holding a stopped AFV: SK4 7.11, ASLRB C3.33) and a
 * 2-2-8 crew with an 81mm Mortar (dismantled it is a five PP SW, ASLRB A9.8, C9.2). The fortification counters are the test bed's.
 */
export const ASL_TESTBED_VEHICLES_SCENARIO: ScenarioDef = {
  ...ASL_TESTBED_SCENARIO,
  id: 'asl-testbed-vehicles',
  number: 'T5',
  title: 'T5 Full ASL Test Bed: Vehicles and fortifications',
  forces: ASL_TESTBED_SCENARIO.forces.map((f) =>
    f.side === 'ge'
      ? { ...f, units: [...f.units, { def: 'ge.pzivf2', count: 1 }, { def: 'ge.psw2341', count: 1 }, { def: 'ge.468', count: 1, withSw: ['ge.MTR'] }, { def: 'ge.228c', count: 1, withSw: ['ge.MTR81s'] }] }
      : { ...f, units: [...f.units, { def: 'ru.T34M41', count: 1 }, { def: 'ru.228c', count: 1, withSw: ['ru.AT45L'] }] },
  ),
  notes: [...ASL_TESTBED_SCENARIO.notes!, 'Vehicles and fortifications: the Russians add a T-34 M41 (it may set up beneath a trench) and a 45L AT Gun with its crew; the Germans a PzKpfw IVF2, a PSW 234/1, a 4-6-8 with a 50mm Mortar and a 2-2-8 crew with an 81mm Mortar (it may be dismantled, A9.8).'],
};

/**
 * The test bed for Deployment and Recombination (full ASL A1.31, A1.32, A2.9, A2.52, A25.2): the Russians add two 2-2-6 HS
 * (to Recombine, A25.2: Russian squads never Deploy, their HS still Recombine), and the Germans a reinforcement group of an
 * 8-1 and three 4-6-7 entering on Turn 2 along the east edge (A2.9: one of the three may be Deployed at their offboard
 * setup; A2.52: the rest may Deploy offboard under the 8-1 in the German RPh). Everything else is the test bed.
 */
export const ASL_TESTBED_DEPLOY_SCENARIO: ScenarioDef = {
  ...ASL_TESTBED_SCENARIO,
  id: 'asl-testbed-deploy',
  number: 'T6',
  title: 'T6 Full ASL Test Bed: Deploy',
  forces: [
    ...ASL_TESTBED_SCENARIO.forces.map((f) => (f.side === 'ru' ? { ...f, units: [...f.units, { def: 'ru.226h', count: 2 }] } : f)),
    {
      id: 'ge-reinforcements',
      side: 'ge',
      group: 'Reinforcements',
      units: [
        { def: 'ge.L81', count: 1 },
        { def: 'ge.467', count: 3 },
      ],
      setup: { kind: 'enter', turn: 2, edge: 'E', description: 'enter on Turn 2 along the east edge' },
    },
  ],
  notes: [...ASL_TESTBED_SCENARIO.notes!, 'Deploy and Recombine: the Russians add two 2-2-6 half-squads; a German 8-1 with three 4-6-7 enters on Turn 2 along the east edge.'],
};

/**
 * The test bed for the movement options (full ASL A4.134 Minimum Move, A4.5 Double Time during the move, A4.63 Dash, A4.15
 * Infantry OVR and A8.312 mandatory TPBF): the Russian 9-1 holds the LMG himself (an armed leader who must TPBF when
 * overrun) and the 4-4-7 that held it goes without; the Germans add a 4-6-7 carrying a HMG and two LMG (6 PP: one MF,
 * so a woods or building hex is a Minimum Move). The setups decide the rest: a leader alone in a building next to the
 * German line is overrun, the road through N8 is Dashed across (dev fixtures in `packages/content/src/fixtures.ts`).
 */
export const ASL_TESTBED_MOVEMENT_SCENARIO: ScenarioDef = {
  ...ASL_TESTBED_SCENARIO,
  id: 'asl-testbed-movement',
  number: 'T7',
  title: 'T7 Full ASL Test Bed: Movement',
  forces: ASL_TESTBED_SCENARIO.forces.map((f) =>
    f.side === 'ru'
      ? { ...f, units: f.units.map((u) => (u.def === 'ru.L91' ? { ...u, withSw: ['ru.LMG'] } : u.withSw?.includes('ru.LMG') ? { def: u.def, count: u.count } : u)) }
      : { ...f, units: [...f.units, { def: 'ge.467', count: 1, withSw: ['ge.HMG', 'ge.LMG', 'ge.LMG'] }] },
  ),
  notes: [...ASL_TESTBED_SCENARIO.notes!, 'Movement: the Russian 9-1 carries the LMG; the Germans add a 4-6-7 with a HMG and two LMG (one MF: a Minimum Move into woods or a building).'],
};

/**
 * The test bed for overstacking (full ASL A5.1, A5.5, A5.11, A5.12, A5.131, A4.72, A10.51, A10.62): the Germans add an 8-0,
 * a 7-0 and a 9-1 (five SMC in one Location count as a HS, A5.5), a 2-2-8 crew and a 2-4-7 HS (the A5.11 EX: two squads
 * and a crew, then a squad or a HS entering); Russians set up in O6 or O10 begin broken (a rout to an overstacked
 * building, a DM kept in an overstacked woods). The setups decide the rest (dev fixtures in `packages/content/src/fixtures.ts`).
 */
export const ASL_TESTBED_STACKING_SCENARIO: ScenarioDef = {
  ...ASL_TESTBED_SCENARIO,
  id: 'asl-testbed-stacking',
  number: 'T8',
  title: 'T8 Full ASL Test Bed: Stacking',
  forces: ASL_TESTBED_SCENARIO.forces.map((f) =>
    f.side === 'ge'
      ? { ...f, units: [...f.units, { def: 'ge.L80', count: 1 }, { def: 'ge.L70', count: 1 }, { def: 'ge.L91', count: 1 }, { def: 'ge.228c', count: 1 }, { def: 'ge.247h', count: 1 }] }
      : f,
  ),
  notes: [...ASL_TESTBED_SCENARIO.notes!, 'Stacking: the Germans add an 8-0, a 7-0, a 9-1, a 2-2-8 crew and a 2-4-7 half-squad; Russians set up in O6 or O10 begin broken.'],
  ssr: [
    ...ASL_TESTBED_SCENARIO.ssr,
    {
      module: 'set-up-broken',
      params: { side: 'ru', hexes: ['uO6', 'uO10'] },
      text: 'Russian units set up in O6 or O10 begin play broken, under DM.',
    },
  ],
};

/**
 * The test bed with British against Germans (full ASL A7.9, A25.45, A1.123, A19.33, A8.31, A7.353, C2.29): Cowering spares
 * British Elite and 1st Line units and every Infantry crew (the 4-5-8, the 4-5-7, the 2-2-8 crew) but not the 2nd Line 4-4-7
 * or the Green 4-3-6, whose presence in a Fire Group doubles the shift. The crew mans a 40mm AA Gun whose IFE it must fire as
 * FPF; the Germans bring a 2-4-7 half-squad with a LMG (FPF with the LMG alone). Board u as the test bed, no fortifications.
 */
export const ASL_TESTBED_BRITISH_SCENARIO: ScenarioDef = {
  ...ASL_TESTBED_SCENARIO,
  id: 'asl-testbed-british',
  number: 'T9',
  title: 'T9 Full ASL Test Bed: British',
  place: 'Training ground, Normandy',
  sides: [
    { side: 'br', name: 'British', nationality: 'br', elr: 3, san: 7, setupFirst: true },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3, san: 7 },
  ],
  notes: [
    'Development test bed for the Full ASL rules: not a historical scenario, and not balanced.',
    'British Elite and 1st Line units and crews never cower (A25.45, A1.123); the 4-4-7 and the Green 4-3-6 do.',
  ],
  forces: [
    {
      id: 'br',
      side: 'br',
      units: [
        { def: 'br.L91', count: 1 },
        { def: 'br.L80', count: 1 },
        { def: 'br.458', count: 1, withSw: ['br.MMG'] },
        { def: 'br.457', count: 1, withSw: ['br.LMG'] },
        { def: 'br.457', count: 1 },
        { def: 'br.447', count: 2 },
        { def: 'br.436', count: 1 },
        { def: 'br.228c', count: 1, withSw: ['br.AA40L'] },
      ],
      setup: { kind: 'area', description: 'set up on/between hexrows C and P', hexes: hexesWhere('u', { rows: ['C', 'P'] }) },
    },
    {
      id: 'ge',
      side: 'ge',
      units: [
        { def: 'ge.L92', count: 1 },
        { def: 'ge.L80', count: 1 },
        { def: 'ge.467', count: 1, withSw: ['ge.MMG'] },
        { def: 'ge.467', count: 1, withSw: ['ge.LMG'] },
        { def: 'ge.467', count: 1 },
        { def: 'ge.247h', count: 1, withSw: ['ge.LMG'] },
        { def: 'ge.447', count: 2 },
      ],
      setup: { kind: 'area', description: 'set up on/between hexrows S and GG', hexes: hexesWhere('u', { rows: ['S', 'GG'] }) },
    },
  ],
  ssr: [],
};

/**
 * The test bed for the Morale rules (full ASL A10.41, A10.8, A19.12, A19.13, A19.131, A1.23): T1's board and forces with a
 * Russian 6+1 leader, no fortifications. Both sides have ELR 1, so Disruption (the 4-2-6 and the 6+1 end their Replacement
 * chains) and the underscored German 8-3-8 (ELR 5) come up often; the Russian 4-5-8s are Fanatic and the Germans suffer
 * Ammunition Shortage by SSR.
 */
export const ASL_TESTBED_MORALE_SCENARIO: ScenarioDef = {
  ...ASL_TESTBED_SCENARIO,
  id: 'asl-testbed-morale',
  number: 'T10',
  title: 'T10 Full ASL Test Bed: Morale',
  notes: [
    'Development test bed for the Full ASL rules: not a historical scenario, and not balanced.',
    'Voluntary Break (A10.41), Disruption (A19.12), the underscored-Morale Replacement (A19.13), Fanaticism (A10.8) and Ammunition Shortage (A19.131) in play.',
  ],
  forces: ASL_TESTBED_SCENARIO.forces.map((f) => (f.side === 'ru' ? { ...f, units: [...f.units, { def: 'ru.L61', count: 1 }] } : f)),
  ssr: [
    {
      module: 'hidden-units',
      params: { side: 'ru', quota: 1, notOpenGround: true, rule: 'SSR 1' },
      text: 'One Russian squad (or its equivalent) may set up using HIP (A12.3) in a hex that is not Open Ground.',
    },
    {
      module: 'fanatic',
      params: { side: 'ru', defs: ['ru.458'], rule: 'SSR 2' },
      text: 'The Russian 4-5-8s are Fanatic (A10.8).',
    },
    {
      module: 'ammo-shortage',
      params: { side: 'ge', rule: 'SSR 3' },
      text: 'The Germans suffer from Ammunition Shortage (A19.131). The circled B# of Guns and vehicles (D3.71) is not in play.',
    },
  ],
};

/**
 * The test bed for Close Combat (full ASL A11.13–A11.41, A19.36): T1's board and forces, a German 8-1 added, no
 * fortifications. The setup areas touch (the Russians on/between hexrows C and P, the Germans Q and GG), so a CC can
 * start in the first APh. The German 8-3-8 is Stealthy and the Russian 4-5-8s are Lax (Ambush drm -1 and +1); a Russian
 * unit set up in P3 begins broken (a broken unit caught in CC, then bound to Withdraw from Melee), and two German squads
 * may set up hidden (unseen, they force no rout; a Withdrawal into their Location is eliminated).
 */
export const ASL_TESTBED_CC_SCENARIO: ScenarioDef = {
  ...ASL_TESTBED_SCENARIO,
  id: 'asl-testbed-cc',
  number: 'T11',
  title: 'T11 Full ASL Test Bed: Close Combat',
  notes: [
    'Development test bed for the Full ASL rules: not a historical scenario, and not balanced.',
    'Close Combat in full: Withdrawal from Melee (A11.2), Infiltration (A11.22), the Ambush drm with Stealth and Lax (A11.4, A11.17, A11.18), Ambush Withdrawal (A11.41) and broken units in Melee (A11.16).',
  ],
  forces: ASL_TESTBED_SCENARIO.forces.map((f) =>
    f.side === 'ru'
      ? { ...f, setup: { kind: 'area', description: 'set up on/between hexrows C and P', hexes: hexesWhere('u', { rows: ['C', 'P'] }) } }
      : { ...f, units: [...f.units, { def: 'ge.L81', count: 1 }], setup: { kind: 'area', description: 'set up on/between hexrows Q and GG', hexes: hexesWhere('u', { rows: ['Q', 'GG'] }) } },
  ),
  ssr: [
    {
      module: 'stealthy',
      params: { side: 'ge', defs: ['ge.838'], rule: 'SSR 1' },
      text: 'The German 8-3-8 is Stealthy (A11.17).',
    },
    {
      module: 'lax',
      params: { side: 'ru', defs: ['ru.458'], rule: 'SSR 2' },
      text: 'The Russian 4-5-8s are Lax (A11.18).',
    },
    {
      module: 'set-up-broken',
      params: { side: 'ru', hexes: ['uP3'] },
      text: 'Russian units set up in P3 begin play broken, under DM.',
    },
    {
      module: 'hidden-units',
      params: { side: 'ge', quota: 2, notOpenGround: true, rule: 'SSR 4' },
      text: 'Two German squads (or their equivalent) may set up using HIP (A12.3) in hexes that are not Open Ground.',
    },
  ],
};

/**
 * The test bed for Prisoners (full ASL A20): T11's touching setup areas, so that broken units meet the enemy early and
 * surrender, and CC comes in the first APh. The Russians add two 4-2-6 Conscripts (Inexperienced: -1 to a capture attempt,
 * A19.35); the Germans a 4-3-6 Conscript, an SS 6-5-8 (never surrenders to Russians, A25.11; may Massacre, A20.4) and a
 * second 4-6-7. The game is won on Casualty VP, prisoners counted as A26.222 and A20.1 say.
 */
export const ASL_TESTBED_PRISONERS_SCENARIO: ScenarioDef = {
  ...ASL_TESTBED_SCENARIO,
  id: 'asl-testbed-prisoners',
  number: 'T12',
  title: 'T12 Full ASL Test Bed: Prisoners',
  notes: [
    'Development test bed for the Full ASL rules: not a historical scenario, and not balanced.',
    'Prisoners: surrender in the RtPh and No Quarter (A20.21, A20.3), capture in CC (A20.22), Guards and Unarmed units (A20.5), Massacre (A20.4), escape (A20.55), rearming and scrounging (A20.551, A20.552).',
  ],
  forces: ASL_TESTBED_SCENARIO.forces.map((f) =>
    f.side === 'ru'
      ? { ...f, units: [...f.units, { def: 'ru.426', count: 2 }], setup: { kind: 'area', description: 'set up on/between hexrows C and P', hexes: hexesWhere('u', { rows: ['C', 'P'] }) } }
      : {
          ...f,
          units: [...f.units, { def: 'ge.436', count: 1 }, { def: 'ge.658.s', count: 1 }, { def: 'ge.467', count: 1 }],
          setup: { kind: 'area', description: 'set up on/between hexrows Q and GG', hexes: hexesWhere('u', { rows: ['Q', 'GG'] }) },
        },
  ),
  victoryText: 'The Germans win at game end if they have amassed at least 12 Casualty VP; prisoners count when captured, double if still under guard at the end (A26.222, A20.1).',
  victory: [{ kind: 'eliminateCvp', side: 'ge', cvp: 12 }],
  ssr: [
    {
      module: 'set-up-broken',
      params: { side: 'ru', hexes: ['uP9', 'uP10'] },
      text: 'Russian units set up in P9 or P10 begin play broken, under DM.',
    },
    {
      module: 'set-up-broken',
      params: { side: 'ru', hexes: ['uP5'], disrupted: true },
      text: 'Russian units set up in P5 begin play broken and Disrupted (A19.12), under DM.',
    },
    {
      module: 'set-up-broken',
      params: { side: 'ge', hexes: ['uR3'] },
      text: 'German units set up in R3 begin play broken, under DM.',
    },
    {
      module: 'set-up-prisoners',
      params: { side: 'ru', hexes: ['uP1'], guardHex: 'uR3', rule: 'SSR 4' },
      text: 'Russian units set up in P1 begin play as prisoners (A20.5) of a German unit set up in R3.',
    },
    {
      module: 'set-up-prisoners',
      params: { side: 'ge', hexes: ['uQ1'], guardHex: 'uP2', rule: 'SSR 5' },
      text: 'German units set up in Q1 begin play as prisoners (A20.5) of a Russian unit set up in P2.',
    },
    {
      module: 'set-up-prisoners',
      params: { side: 'ge', hexes: ['uQ6'], abandoned: true, rule: 'SSR 6' },
      text: 'German units set up in Q6 begin play as Unarmed units abandoned by the Russians (A20.53).',
    },
  ],
};

/**
 * The test bed for Heat of Battle (full ASL A15, A17): T1's board and forces with T11's touching setup areas, so fire,
 * charges and CC come in the first Player Turns. The Russians (Heat of Battle DRM +2) add a 4-2-6 Conscript and a 9-1;
 * the Germans an 8-1, a hero (1-4-9), an SS 6-5-8 (berserk instead of surrendering to Russians, A15.5) and a 4-3-6. The
 * Russian 4-5-8s are Fanatic (a Surrender result is Berserk for them, A15.1). Units set up in given hexes begin berserk,
 * heroic or wounded, so a charge (A15.43), the heroic leader's DRM (A15.24) and carrying a wounded man (A17.2) can be
 * played from the first Player Turn; P2 and P3 are a Fortified Building for a berserk charge to stop beside (B23.922).
 * The game is won on Casualty VP.
 */
export const ASL_TESTBED_HOB_SCENARIO: ScenarioDef = {
  ...ASL_TESTBED_SCENARIO,
  id: 'asl-testbed-hob',
  number: 'T13',
  title: 'T13 Full ASL Test Bed: Heat of Battle',
  notes: [
    'Development test bed for the Full ASL rules: not a historical scenario, and not balanced.',
    'Heat of Battle: the DR after an Original 2 on a MC or a leader\'s Rally DR (A15.1), heroes and heroic leaders (A15.2-A15.24), Battle Hardening (A15.3), berserk units and their charge (A15.4-A15.46), Heat of Battle Surrender (A15.5), wounds and carrying a wounded man (A17).',
  ],
  forces: ASL_TESTBED_SCENARIO.forces.map((f) =>
    f.side === 'ru'
      ? { ...f, units: [...f.units, { def: 'ru.426', count: 1 }, { def: 'ru.L91', count: 1 }], setup: { kind: 'area', description: 'set up on/between hexrows C and P', hexes: hexesWhere('u', { rows: ['C', 'P'] }) } }
      : {
          ...f,
          units: [...f.units, { def: 'ge.L81', count: 1 }, { def: 'ge.hero', count: 1 }, { def: 'ge.658.s', count: 1 }, { def: 'ge.436', count: 1 }],
          setup: { kind: 'area', description: 'set up on/between hexrows Q and GG', hexes: hexesWhere('u', { rows: ['Q', 'GG'] }) },
        },
  ),
  victoryText: 'The Germans win at game end if they have amassed at least 12 Casualty VP (A26.2).',
  victory: [{ kind: 'eliminateCvp', side: 'ge', cvp: 12 }],
  ssr: [
    {
      module: 'fortified-buildings',
      params: { side: 'ru', count: 2, unit: 'location', exact: true, within: 'setup' },
      text: 'Before setting up, the Russian player secretly designates exactly two building Locations in hexes of the Russian setup area as Fortified Building Locations (B23.911); an upper level may be fortified only above a fortified ground level (B23.912).',
    },
    {
      module: 'fanatic',
      params: { side: 'ru', defs: ['ru.458'], rule: 'SSR 2' },
      text: 'The Russian 4-5-8s are Fanatic (A10.8).',
    },
    {
      module: 'heroic',
      params: { side: 'ge', defs: ['ge.L92'], rule: 'SSR 3' },
      text: 'The German 9-2 is heroic (A15.21), marked with a Hero counter.',
    },
    {
      module: 'set-up-berserk',
      params: { side: 'ru', hexes: ['uO7', 'uO10'], rule: 'SSR 4' },
      text: 'Russian units set up in O7 or O10 begin play berserk (A15.4).',
    },
    {
      module: 'set-up-berserk',
      params: { side: 'ge', hexes: ['uQ4'], rule: 'SSR 5' },
      text: 'German units set up in Q4 begin play berserk (A15.4).',
    },
    {
      module: 'set-up-wounded',
      params: { side: 'ge', hexes: ['uU4'], rule: 'SSR 6' },
      text: 'German leaders set up in U4 begin play wounded (A17.1).',
    },
  ],
};

/**
 * The test bed for Battlefield Integrity (full ASL A16): both sides start with at least ten squad-equivalents (A16
 * preamble), the card's brackets are the starting OB's MMC BPV (Russian [82], base 9; German [97], base 10), ELR 3 so a
 * drop shows and Replacement still happens. A German reinforcement group (an 8-1, three 4-6-7 and a PzKpfw IVF2) enters
 * on Turn 2 along the east edge: 30 BPV raise the base to 13 (A16.12) and open a regain attempt (A16.3). The Russian T-34
 * M41 starts as Unopposed Armor (the PSW 234/1's 20L AP TK# 6 at 12 hexes less its side AF 6 is 0 < 5) until the PzKpfw
 * IV arrives (75L AP 17 - 6 = 11). Board, setup areas and victory as T1.
 */
export const ASL_TESTBED_INTEGRITY_SCENARIO: ScenarioDef = {
  ...ASL_TESTBED_SCENARIO,
  id: 'asl-testbed-integrity',
  number: 'T14',
  title: 'T14 Full ASL Test Bed: Battlefield Integrity',
  sides: [
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3, san: 7, setupFirst: true },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3, san: 7 },
  ],
  notes: [
    'Development test bed for the Full ASL rules: not a historical scenario, and not balanced.',
    'Battlefield Integrity (A16): the Integrity Base and Casualty Tally, the Integrity Check that lowers a side\'s ELR, Unopposed Armor, and regaining ELR after reinforcements or a leader\'s Battle Hardening.',
  ],
  forces: [
    {
      id: 'ru',
      side: 'ru',
      units: [
        { def: 'ru.L91', count: 1 },
        { def: 'ru.L70', count: 1 },
        { def: 'ru.L61', count: 1 },
        { def: 'ru.458', count: 1, withSw: ['ru.MMG'] },
        { def: 'ru.458', count: 1 },
        { def: 'ru.447', count: 1, withSw: ['ru.HMG'] },
        { def: 'ru.447', count: 1, withSw: ['ru.LMG'] },
        { def: 'ru.447', count: 2 },
        { def: 'ru.527', count: 2 },
        { def: 'ru.426', count: 3 },
        { def: 'ru.228c', count: 1, withSw: ['ru.AT45L'] },
        { def: 'ru.T34M41', count: 1 },
      ],
      setup: { kind: 'area', description: 'set up on/between hexrows C and P', hexes: hexesWhere('u', { rows: ['C', 'P'] }) },
    },
    {
      id: 'ge',
      side: 'ge',
      units: [
        { def: 'ge.L92', count: 1 },
        { def: 'ge.L80', count: 1 },
        { def: 'ge.838', count: 1, withSw: ['ge.FT', 'ge.DC'] },
        { def: 'ge.548', count: 1 },
        { def: 'ge.467', count: 1, withSw: ['ge.HMG'] },
        { def: 'ge.467', count: 1, withSw: ['ge.MMG'] },
        { def: 'ge.467', count: 1, withSw: ['ge.LMG'] },
        { def: 'ge.467', count: 1 },
        { def: 'ge.447', count: 4 },
        { def: 'ge.psw2341', count: 1 },
      ],
      setup: { kind: 'area', description: 'set up on/between hexrows S and GG', hexes: hexesWhere('u', { rows: ['S', 'GG'] }) },
    },
    {
      id: 'ge-reinforcements',
      side: 'ge',
      group: 'Reinforcements',
      units: [
        { def: 'ge.L81', count: 1 },
        { def: 'ge.467', count: 3 },
        { def: 'ge.pzivf2', count: 1 },
      ],
      setup: { kind: 'enter', turn: 2, edge: 'E', description: 'enter on Turn 2 along the east edge' },
    },
  ],
  ssr: [
    {
      module: 'battlefield-integrity',
      params: { bpv: { ru: 82, ge: 97 } },
      text: 'Battlefield Integrity (A16) is in effect for both sides: Russian [82], German [97].',
    },
  ],
};

/**
 * The test bed for concealment (full ASL A12.1-A12.16): OB "?" for both sides (8 Russian, 4 German, 2 more with the German
 * reinforcements), so Dummy stacks, Detection, the Concealment Table's ranges and gain by Cases I, J and K come up. The
 * Russians add a 2-2-8 crew with an emplaced 45L AT Gun and one squad-equivalent set up HIP; a roadblock and 6 A-P mine
 * factors give B9.324 and A12.11's mine showing their ground. The Russian 4-5-8s are Stealthy and the German 4-4-7s Lax, so
 * the A12.122 drm come up. ELR 3, SAN 7, August; the test bed's Victory Conditions.
 */
export const ASL_TESTBED_CONCEALMENT_SCENARIO: ScenarioDef = {
  ...ASL_TESTBED_SCENARIO,
  id: 'asl-testbed-concealment',
  number: 'T15',
  title: 'T15 Full ASL Test Bed: Concealment',
  sides: [
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3, san: 7, setupFirst: true },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3, san: 7 },
  ],
  notes: [
    'Development test bed for the Full ASL rules: not a historical scenario, and not balanced.',
    'Concealment (A12): OB "?" counters and Dummy stacks, Detection, loss and gain by the Concealment Table, Right of Inspection.',
  ],
  forces: [
    {
      id: 'ru',
      side: 'ru',
      units: [
        { def: 'ru.L91', count: 1 },
        { def: 'ru.L80', count: 1 },
        { def: 'ru.458', count: 1, withSw: ['ru.MMG'] },
        { def: 'ru.458', count: 1 },
        { def: 'ru.447', count: 1, withSw: ['ru.LMG'] },
        { def: 'ru.447', count: 1, withSw: ['ru.HMG'] },
        { def: 'ru.447', count: 2 },
        { def: 'ru.426', count: 2 },
        { def: 'ru.228c', count: 1, withSw: ['ru.AT45L'] },
      ],
      concealment: 8,
      setup: { kind: 'area', description: 'set up on/between hexrows C and P', hexes: hexesWhere('u', { rows: ['C', 'P'] }) },
    },
    {
      id: 'ge',
      side: 'ge',
      units: [
        { def: 'ge.L92', count: 1 },
        { def: 'ge.L81', count: 1 },
        { def: 'ge.838', count: 1, withSw: ['ge.DC'] },
        { def: 'ge.467', count: 1, withSw: ['ge.MMG'] },
        { def: 'ge.467', count: 1, withSw: ['ge.LMG'] },
        { def: 'ge.467', count: 1 },
        { def: 'ge.447', count: 3 },
        { def: 'ge.psw2341', count: 1 },
      ],
      concealment: 4,
      setup: { kind: 'area', description: 'set up on/between hexrows S and GG', hexes: hexesWhere('u', { rows: ['S', 'GG'] }) },
    },
    {
      id: 'ge-reinforcements',
      side: 'ge',
      group: 'Reinforcements',
      units: [
        { def: 'ge.L80', count: 1 },
        { def: 'ge.467', count: 2 },
      ],
      concealment: 2,
      setup: { kind: 'enter', turn: 2, edge: 'E', description: 'enter on Turn 2 along the east edge' },
    },
  ],
  ssr: [
    {
      module: 'hidden-units',
      params: { side: 'ru', quota: 1, notOpenGround: true, rule: 'SSR 1' },
      text: 'One Russian squad (or its equivalent) may set up using HIP (A12.3) in a hex that is not Open Ground.',
    },
    {
      module: 'fortifications',
      params: { side: 'ru', roadblocks: 1, mines: { factors: 6 }, within: 'setup', rule: 'SSR 2' },
      text: 'The Russians receive one roadblock and 6 A-P minefield factors, set up in the Russian setup area, hidden or open per A12.33; minefields are recorded (B28.1).',
    },
    { module: 'stealthy', params: { side: 'ru', defs: ['ru.458'] }, text: 'The Russian 4-5-8 squads are Stealthy (A11.17).' },
    { module: 'lax', params: { side: 'ge', defs: ['ge.447'] }, text: 'The German 4-4-7 squads are Lax (A11.18).' },
  ],
};

/**
 * The test bed for Searching and Mopping Up (full ASL A12.152-A12.154): T15's forces, setup areas, "?" and Victory
 * Conditions, with what a Search or a Mopping Up finds: two Russian squad-equivalents HIP, one Fortified Building Location,
 * 12 A-P minefield factors and 24 Known factors with a Dummy Minefield counter, a Wire counter and a roadblock (hidden or
 * open per A12.33), Booby Trap capability Level C on board u (so the Search Casualty dr is always open to the Russians), and
 * Russian units set up in I4 beginning broken (a broken unit in a building to surrender when it is secured). The Russian
 * 4-5-8s are Stealthy and the German 4-4-7s Lax, so the Search and Search Casualty drm come up.
 */
export const ASL_TESTBED_SEARCH_SCENARIO: ScenarioDef = {
  ...ASL_TESTBED_CONCEALMENT_SCENARIO,
  id: 'asl-testbed-search',
  number: 'T16',
  title: 'T16 Full ASL Test Bed: Search',
  notes: [
    'Development test bed for the Full ASL rules: not a historical scenario, and not balanced.',
    'Searching and Mopping Up (A12.152-A12.154): hidden units, a Fortified Location, hidden and Dummy minefields, Wire and Booby Traps to find; broken Russians in I4 to surrender.',
  ],
  ssr: [
    {
      module: 'hidden-units',
      params: { side: 'ru', quota: 2, notOpenGround: true, rule: 'SSR 1' },
      text: 'Two Russian squads (or their equivalent) may set up using HIP (A12.3) in hexes that are not Open Ground.',
    },
    {
      module: 'fortified-buildings',
      params: { side: 'ru', count: 1, unit: 'location', exact: true, within: 'setup' },
      text: 'Before setting up, the Russian player secretly designates exactly one building Location in a hex of the Russian setup area as a Fortified Building Location (B23.911).',
    },
    {
      module: 'fortifications',
      params: { side: 'ru', wire: 1, roadblocks: 1, mines: { factors: 12, known: 24, dummies: 1 }, within: 'setup', rule: 'SSR 3' },
      text: 'The Russians receive one Wire counter, one roadblock, 12 A-P minefield factors and 24 Known minefield factors with one Dummy Minefield counter, set up in the Russian setup area, hidden or open per A12.33; minefields are recorded (B28.1).',
    },
    {
      module: 'booby-traps',
      params: { side: 'ru', boards: ['u'], level: 'C', rule: 'SSR 4' },
      text: 'The Russians have Booby Trap capability Level C on board u (B28.9).',
    },
    {
      module: 'set-up-broken',
      params: { side: 'ru', hexes: ['uI4'] },
      text: 'Russian units set up in I4 begin play broken, under DM.',
    },
    { module: 'stealthy', params: { side: 'ru', defs: ['ru.458'] }, text: 'The Russian 4-5-8 squads are Stealthy (A11.17).' },
    { module: 'lax', params: { side: 'ge', defs: ['ge.447'] }, text: 'The German 4-4-7 squads are Lax (A11.18).' },
  ],
};

/**
 * The test bed for concealed vehicles and Guns (full ASL A12.2, A12.11, A12.12, A12.121 vehicle row, A12.3-A12.34): T15's
 * forces, setup areas, "?" and Victory Conditions, with what the vehicle / unemplaced Gun row of the Concealment Table needs.
 * The Russians add a T-34 M41 and a second 45L AT Gun with its crew; one squad-equivalent and the T-34 may set up HIP in
 * Concealment Terrain (A12.3, the full ASL default; a woods-road or orchard-road hex counts for the T-34, A12.2), and either
 * Gun may set up hidden by A12.34 (out of Concealment Terrain only out of every German LOS). The Germans add a PzKpfw IVF2
 * (with its Smoke Dispenser) and a 2-2-8 crew with a 50L AT Gun, which loses its Emplacement once pushed (C10.3, C11.2). Any
 * OB "?" of either side may be 5/8" (A12.2). Board u's woods-road hexes CC4, DD4, EE5 lie in the German setup area, its
 * orchard-road hexes J5-J8, K8, M6, N5, O5, P4 in the Russian one.
 */
export const ASL_TESTBED_CONCEALMENT_VEHICLES_SCENARIO: ScenarioDef = {
  ...ASL_TESTBED_CONCEALMENT_SCENARIO,
  id: 'asl-testbed-concealment-vehicles',
  number: 'T17',
  title: 'T17 Full ASL Test Bed: Concealed vehicles and Guns',
  notes: [
    'Development test bed for the Full ASL rules: not a historical scenario, and not balanced.',
    'Concealed vehicles and Guns (A12.2): 5/8" "?" and 5/8" Dummy stacks, the vehicle row of the Concealment Table (Cases A, B, D, H, J, K), a hidden T-34 and hidden Guns (A12.3, A12.34).',
  ],
  forces: ASL_TESTBED_CONCEALMENT_SCENARIO.forces.map((f) =>
    f.id === 'ru'
      ? { ...f, units: [...f.units, { def: 'ru.T34M41', count: 1 }, { def: 'ru.228c', count: 1, withSw: ['ru.AT45L'] }] }
      : f.id === 'ge'
        ? { ...f, units: [...f.units, { def: 'ge.pzivf2', count: 1 }, { def: 'ge.228c', count: 1, withSw: ['ge.AT50L'] }] }
        : f,
  ),
  ssr: [
    {
      module: 'hidden-units',
      params: { side: 'ru', quota: 1, rule: 'SSR 1' },
      text: 'One Russian squad (or its equivalent) and the T-34 may set up using HIP in Concealment Terrain (A12.3; a woods-road or orchard-road hex is Concealment Terrain for a vehicle setting up, A12.2). Either Russian Gun may set up hidden per A12.34.',
    },
    ...ASL_TESTBED_CONCEALMENT_SCENARIO.ssr.filter((r) => r.module !== 'hidden-units'),
  ],
};

/**
 * The test bed for Flamethrowers and Molotov Cocktails (full ASL A22): T5's forces, the Russians with a 2-2-6 half-squad more
 * and MOL capability by special rule (A22.6, A22.61), EC Moderate and no wind, so a Flame from a FT or a MOL's coloured dr
 * neither spreads at once nor is stopped by wet ground. The German 8-3-8 carries the FT and the DC; the PzKpfw IVF2, the
 * Open-Topped PSW 234/1 and the Russian T-34 M41 are the AFVs a FT or a MOL may predesignate (A22.34, A22.612).
 */
export const ASL_TESTBED_FLAME_SCENARIO: ScenarioDef = {
  ...ASL_TESTBED_VEHICLES_SCENARIO,
  id: 'asl-testbed-flame',
  number: 'T18',
  title: 'T18 Full ASL Test Bed: Flame',
  ec: 'moderate',
  forces: ASL_TESTBED_VEHICLES_SCENARIO.forces.map((f) => (f.side === 'ru' ? { ...f, units: [...f.units, { def: 'ru.226h', count: 1 }] } : f)),
  notes: [
    ...ASL_TESTBED_VEHICLES_SCENARIO.notes!,
    'Flame: the Russians have Molotov Cocktails (A22.6): any Russian Personnel unit may make a MOL Check in a PBF or TPBF attack, adding 4 FP, or vs an AFV a MOL To Kill DR; the German 8-3-8 has the FT and the DC (A22, A23). The Russians add a 2-2-6 half-squad; EC Moderate, no wind.',
  ],
  ssr: [...ASL_TESTBED_VEHICLES_SCENARIO.ssr, { module: 'molotov', params: { side: 'ru', rule: 'SSR 4' }, text: 'The Russians have MOL capability (A22.6).' }],
};

/**
 * The test bed for the Thrown and Set Demolition Charge (full ASL A23.6, A23.7): T5's forces and fortification counters, with
 * a DC for throwers of each size on both sides (the Germans a 4-6-7 and a 2-4-7 half-squad, the Russians a 4-4-7, two 2-2-6
 * half-squads and an 8-1 leader whose only weapon is a DC, beside the German 8-3-8's DC), and the Russians' Set DC by special rule (A23.7, A23.72): two of their
 * DC set up before play, open or hidden, each with its detonator recorded. EC Moderate, no wind. The added units are forces
 * of their own, so the T5 units keep their order (and the fixtures' names for them).
 */
export const ASL_TESTBED_DEMOLITION_SCENARIO: ScenarioDef = {
  ...ASL_TESTBED_VEHICLES_SCENARIO,
  id: 'asl-testbed-demolition',
  number: 'T19',
  title: 'T19 Full ASL Test Bed: Demolition',
  ec: 'moderate',
  forces: [
    ...ASL_TESTBED_VEHICLES_SCENARIO.forces,
    { ...ASL_TESTBED_VEHICLES_SCENARIO.forces.find((f) => f.side === 'ru')!, id: 'ru-dc', units: [{ def: 'ru.447', count: 1, withSw: ['ru.DC'] }, { def: 'ru.226h', count: 2, withSw: ['ru.DC'] }, { def: 'ru.L81', count: 1, withSw: ['ru.DC'] }] },
    { ...ASL_TESTBED_VEHICLES_SCENARIO.forces.find((f) => f.side === 'ge')!, id: 'ge-dc', units: [{ def: 'ge.467', count: 1, withSw: ['ge.DC'] }, { def: 'ge.247h', count: 1, withSw: ['ge.DC'] }] },
  ],
  notes: [
    ...ASL_TESTBED_VEHICLES_SCENARIO.notes!,
    'Demolition: a DC may be Thrown into an ADJACENT Location in LOS in any friendly fire phase or Defensive First Fire, attacking its target at +2 and the thrower\'s own Location at +3 (A23.6); or Set with all of a unit\'s MF and detonated from a subsequent Player Turn by that unit, 2–6 hexes away in LOS, on a NTC: 36 FP at -3, no TEM (A23.7, A23.71). The Germans add a 4-6-7 and a 2-4-7 half-squad, each with a DC; the Russians a 4-4-7, two 2-2-6 half-squads and an 8-1 leader, each with a DC. EC Moderate, no wind.',
  ],
  ssr: [
    ...ASL_TESTBED_VEHICLES_SCENARIO.ssr,
    { module: 'set-dc', params: { side: 'ru', count: 2, hidden: true, rule: 'SSR 4' }, text: 'The Russians may Set two of their DC before play, in Locations of their setup area, each with a detonator recorded on their side record; either may set up hidden (A23.7, A23.72).' },
  ],
};

/**
 * Compact zero-setup Full ASL sandbox on Board 20 (hexrows F–P) exercising the new Chapter A, B, and C
 * features immediately on Turn 1: 105mm OBA (Radio + Pre-Registered Hex), US Paratroops WP grenades,
 * 60mm Mortar, Rooftops (B23.8), Sewers (B8.4), and German Assault Engineers (FT/DC).
 */
export const ASL_TESTBED_CHAPTERS_BC_SCENARIO: ScenarioDef = {
  id: 'asl-testbed-chapters-bc',
  ruleset: 'full-asl',
  product: 'demo',
  number: 'T20',
  title: 'T20 Full ASL Test Bed: Chapters A, B & C',
  place: 'Training ground, Eastern Front',
  date: '10 July 1944',
  history:
    'Zero-setup Full ASL sandbox dropping straight into Turn 1 PFPh to test Chapter A (WP grenades, Assault Engineers), Chapter B (Rooftops, Sewers, Fortified Buildings), and Chapter C (105mm OBA with Radio, Pre-Registered Hex, and 60mm Mortar).',
  victoryText: 'Sandbox: American side wins by controlling building 20M4 at game end.',
  notes: [
    'Fixed setup — starts immediately in Turn 1 PFPh with zero setup clicks.',
    'US 9-2 leader in 20I4 has a Radio for 105mm OBA (HE/Smoke/WP/Harassing, Pre-Registered Hex 20M4).',
    'US 7-4-7 Paratroops in 20J5/20K5 can throw WP grenades in MPh; Rooftop movement (B23.8) and Sewers (B8.4) are active.',
  ],
  boards: [{ board: '20', position: '0,0', columns: ['F', 'P'] }],
  turns: 4,
  halfFinalTurn: false,
  month: 7,
  ec: 'moderate',
  firstSide: 'am',
  sides: [
    { side: 'am', name: 'American', nationality: 'am', elr: 4, san: 6, setupFirst: true },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 4, san: 6 },
  ],
  forces: [
    {
      id: 'am-obs',
      group: 'OBA Observer',
      side: 'am',
      units: [{ def: 'am.L92', count: 1 }],
      setup: { kind: 'hexes', hexes: ['20I4'] },
    },
    {
      id: 'am-para-1',
      group: 'Paratroops (WP Grenades)',
      side: 'am',
      units: [{ def: 'am.747', count: 1, withSw: ['am.LMG'] }],
      setup: { kind: 'hexes', hexes: ['20J5'] },
    },
    {
      id: 'am-para-2',
      group: 'Paratroops (WP Grenades + BAZ)',
      side: 'am',
      units: [{ def: 'am.747', count: 1, withSw: ['am.BAZ44'] }],
      setup: { kind: 'hexes', hexes: ['20K5'] },
    },
    {
      id: 'am-mtr',
      group: '60mm Mortar Team',
      side: 'am',
      units: [{ def: 'am.667', count: 1, withSw: ['am.MTR'] }],
      setup: { kind: 'hexes', hexes: ['20I6'] },
    },
    {
      id: 'ge-ae',
      group: 'German Assault Engineers',
      side: 'ge',
      units: [{ def: 'ge.838', count: 1, withSw: ['ge.FT', 'ge.DC'] }],
      setup: { kind: 'hexes', hexes: ['20M5'] },
    },
    {
      id: 'ge-hq',
      group: 'German Defense (20M4)',
      side: 'ge',
      units: [
        { def: 'ge.467', count: 1, withSw: ['ge.MMG'] },
        { def: 'ge.L91', count: 1 },
      ],
      setup: { kind: 'hexes', hexes: ['20M4'] },
    },
    {
      id: 'ge-flank',
      group: 'German Flank',
      side: 'ge',
      units: [{ def: 'ge.467', count: 1, withSw: ['ge.LMG'] }],
      setup: { kind: 'hexes', hexes: ['20N5'] },
    },
  ],
  victory: [
    { kind: 'controlHexes', side: 'am', hexes: ['20M4'], atLeast: 1, hexesLabel: '20M4' },
  ],
  ssr: [
    {
      module: 'oba',
      params: {
        modules: [
          {
            id: 'us-105mm',
            side: 'am',
            caliber: 105,
            fp: 20,
            blackChits: 8,
            redChits: 3,
            radioType: 'radio',
            smoke: true,
            wp: true,
            preRegHex: '20M4',
          },
        ],
        rule: 'SSR 1',
      },
      text: '1. The American 9-2 leader has a Radio for 105mm OBA (20 FP, HE/Smoke/WP/Harassing, Pre-Registered Hex 20M4; ASLRB C1).',
    },
    { module: 'rooftops', params: { rule: 'SSR 2' }, text: '2. Rooftop movement is in effect (ASLRB B23.8).' },
    { module: 'sewers', params: { sides: ['am', 'ge'], rule: 'SSR 3' }, text: '3. Both sides may use Sewer Movement (ASLRB B8.4).' },
  ],
};

/**
 * Compact zero-setup Full ASL sandbox on Board 20 (hexrows F–P) exercising Chapter D (Vehicles)
 * immediately on Turn 1: two T-34 M41s (Platoon Movement, VBM, Overrun, ESB, Riders, Armored Assault),
 * a 45L AT Gun + crew (Gun Towing), and defending PzKpfw IVF2, PSW 234/1, and German Infantry
 * (DEFENDER Motion Attempt, Gun Duels, CC / Non-CC Reaction Fire, Abandon / Re-crew / Scuttle).
 */
export const ASL_TESTBED_CHAPTER_D_SCENARIO: ScenarioDef = {
  id: 'asl-testbed-chapter-d',
  ruleset: 'full-asl',
  product: 'demo',
  number: 'T21',
  title: 'T21 Full ASL Test Bed: Chapter D (Vehicles)',
  place: 'Training ground, Eastern Front',
  date: '12 July 1943',
  history:
    'Zero-setup Full ASL Chapter D vehicle sandbox dropping straight into Turn 1 to test VBM, Motion Attempts, ESB/Bog, Overrun, Reaction Fire, Gun Duels, Crew Survival/Abandonment, Armored Assault, PRC/Towing, and Platoon Movement.',
  victoryText: 'Sandbox: Russian side wins by controlling building 20M4 at game end.',
  notes: [
    'Fixed setup — starts immediately in Turn 1 PFPh with zero setup clicks.',
    'Russian T-34 M41s in 20I5 & 20I6 can test Platoon Movement (D14), VBM (D2.3), ESB (D2.5), Overrun (D7.1), Riders (D6.2), and Armored Assault (D9.31).',
    'Russian 45L AT Gun + crew in 20H5 can test Towing/Unhooking (C10.1); German PzKpfw IVF2 (20M5), PSW 234/1 (20M4), and Infantry (20K5) can test Motion Attempts (D2.401), Gun Duels (C2.2401), and CC/Non-CC Reaction Fire (D7.2).',
  ],
  boards: [{ board: '20', position: '0,0', columns: ['F', 'P'] }],
  turns: 5,
  halfFinalTurn: false,
  month: 7,
  ec: 'moderate',
  firstSide: 'ru',
  sides: [
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3, san: 5, setupFirst: true },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 4, san: 5 },
  ],
  forces: [
    {
      id: 'ru-tank-1',
      group: 'Russian Armor & Armored Assault',
      side: 'ru',
      units: [
        { def: 'ru.T34M41', count: 1 },
        { def: 'ru.447', count: 1 },
        { def: 'ru.L91', count: 1 },
      ],
      setup: { kind: 'hexes', hexes: ['20I5'] },
    },
    {
      id: 'ru-tank-2',
      group: 'Russian Platoon Mate',
      side: 'ru',
      units: [
        { def: 'ru.T34M41', count: 1 },
        { def: 'ru.447', count: 1 },
      ],
      setup: { kind: 'hexes', hexes: ['20I6'] },
    },
    {
      id: 'ru-gun',
      group: 'Russian 45L AT Gun (Towing)',
      side: 'ru',
      units: [{ def: 'ru.228c', count: 1, withSw: ['ru.AT45L'] }],
      setup: { kind: 'hexes', hexes: ['20H5'] },
    },
    {
      id: 'ge-screen',
      group: 'German Forward Infantry (OVR / Reaction Fire)',
      side: 'ge',
      units: [
        { def: 'ge.467', count: 1, withSw: ['ge.LMG'] },
        { def: 'ge.L91', count: 1 },
      ],
      setup: { kind: 'hexes', hexes: ['20K5'] },
    },
    {
      id: 'ge-pziv',
      group: 'German PzKpfw IVF2 (Gun Duel / Motion)',
      side: 'ge',
      units: [{ def: 'ge.pzivf2', count: 1 }],
      setup: { kind: 'hexes', hexes: ['20M5'] },
    },
    {
      id: 'ge-ac',
      group: 'German PSW 234/1 Armored Car',
      side: 'ge',
      units: [{ def: 'ge.psw2341', count: 1 }],
      setup: { kind: 'hexes', hexes: ['20N4'] },
    },
    {
      id: 'ge-defense',
      group: 'German Building Defense',
      side: 'ge',
      units: [{ def: 'ge.467', count: 1, withSw: ['ge.MMG'] }],
      setup: { kind: 'hexes', hexes: ['20M4'] },
    },
  ],
  victory: [
    { kind: 'controlHexes', side: 'ru', hexes: ['20M4'], atLeast: 1, hexesLabel: '20M4' },
  ],
  ssr: [],
};

/**
 * Compact zero-setup Full ASL sandbox on Board 20 (hexrows F–P) exercising the full Chapters A–D
 * completion ruleset: Cavalry, Captured Equipment, Full CVP/EVP, Advanced OBA (Radio Repair & Rockets),
 * LATW/ATMM/Backblast, Reverse Movement, Ramming, Nahverteidigungswaffe (sN), Motorcycles/Bicycles, and DD Tanks.
 */
export const ASL_TESTBED_CHAPTERS_AD_SCENARIO: ScenarioDef = {
  id: 'asl-testbed-chapters-ad',
  ruleset: 'full-asl',
  product: 'demo',
  number: 'T22',
  title: 'T22 Full ASL Test Bed: Chapters A–D Complete',
  place: 'Training ground, Eastern Front',
  date: '15 July 1944',
  history:
    'Zero-setup Full ASL sandbox exercising all Chapters A–D completion rules: Cavalry (A13), Captured Equipment (A21), CVP/EVP (A26), Water/Cliff/Urban Terrain (B), Advanced OBA/Ordnance/LATW/ATMM (C), and AFV Special Systems, Reverse/Ram, and Specialty Vehicles (D).',
  victoryText: 'Sandbox: German side wins by controlling 20I5 or inflicting >= 15 CVP (ASLRB A26.22).',
  notes: [
    'Fixed setup — starts immediately in Turn 1 PFPh with zero setup clicks.',
    '1944 date enables German ATMM (C13.7), PF/PSK Backblast (C13.8), and full Chapter D AFV systems (Reverse Move, Ram, sN, Armor Leaders, Gyro, Schürzen).',
    'Includes Russian 120mm OBA module (Radio Repair C1.22, Rocket/Harassing C1.72/C1.9) and opposing T-34 M41 & PzKpfw IVF2 armor with Infantry.',
  ],
  boards: [{ board: '20', position: '0,0', columns: ['F', 'P'] }],
  turns: 5,
  halfFinalTurn: false,
  month: 7,
  ec: 'moderate',
  firstSide: 'ge',
  sides: [
    { side: 'ge', name: 'German', nationality: 'ge', elr: 4, san: 5, setupFirst: true },
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3, san: 5 },
  ],
  forces: [
    {
      id: 'ge-armor',
      group: 'German Armor & Assault Infantry',
      side: 'ge',
      units: [
        { def: 'ge.pzivf2', count: 1 },
        { def: 'ge.467', count: 1, withSw: ['ge.PSK'] },
        { def: 'ge.L91', count: 1 },
      ],
      setup: { kind: 'hexes', hexes: ['20M5'] },
    },
    {
      id: 'ge-recon',
      group: 'German Armored Car',
      side: 'ge',
      units: [{ def: 'ge.psw2341', count: 1 }],
      setup: { kind: 'hexes', hexes: ['20N4'] },
    },
    {
      id: 'ge-recon-inf',
      group: 'German Building Defense',
      side: 'ge',
      units: [{ def: 'ge.467', count: 1, withSw: ['ge.LMG'] }],
      setup: { kind: 'hexes', hexes: ['20M4'] },
    },
    {
      id: 'ru-armor',
      group: 'Russian Armor & OBA Observer',
      side: 'ru',
      units: [
        { def: 'ru.T34M41', count: 1 },
        { def: 'ru.447', count: 1, withSw: ['ru.MMG'] },
        { def: 'ru.L91', count: 1 },
      ],
      setup: { kind: 'hexes', hexes: ['20I5'] },
    },
    {
      id: 'ru-gun',
      group: 'Russian 45L AT Gun & Support',
      side: 'ru',
      units: [
        { def: 'ru.228c', count: 1, withSw: ['ru.AT45L'] },
        { def: 'ru.447', count: 1 },
      ],
      setup: { kind: 'hexes', hexes: ['20I6'] },
    },
  ],
  victory: [
    { kind: 'controlHexes', side: 'ge', hexes: ['20I5'], atLeast: 1, hexesLabel: '20I5' },
  ],
  ssr: [
    {
      module: 'oba',
      params: {
        modules: [
          {
            id: 'ru-120mm',
            side: 'ru',
            caliber: 120,
            fp: 24,
            blackChits: 6,
            redChits: 3,
            radioType: 'radio',
            smoke: true,
            wp: false,
            preRegHex: '20M5',
          },
        ],
        rule: 'SSR 1',
      },
      text: '1. The Russian 9-1 leader has a Radio for 120mm OBA (Pre-Registered Hex 20M5; ASLRB C1).',
    },
  ],
};

/**
 * Compact zero-setup Full ASL sandbox on Board 20 (hexrows F–P) exercising Chapters E (Night,
 * Weather/Snow, Air Support, Barrage), F (Desert Terrain & Dust), and G (PTO Japanese, USMC, Caves, Seaborne).
 */
export const ASL_TESTBED_CHAPTERS_EFG_SCENARIO: ScenarioDef = {
  id: 'asl-testbed-chapters-efg',
  ruleset: 'full-asl',
  product: 'demo',
  number: 'T23',
  title: 'T23 Full ASL Test Bed: Chapters E, F & G',
  place: 'Training ground, Eastern Front',
  date: '15 January 1944',
  history:
    'Zero-setup Full ASL sandbox exercising Chapter E (Night NVR/Starshells/Cloaking, Ground Snow/Skis, Air Support, Barrage), Chapter F (Desert Terrain/Dust), and Chapter G (PTO Japanese/USMC/Caves/Seaborne).',
  victoryText: 'Sandbox: German side wins by controlling 20I5 at game end.',
  notes: [
    'Fixed setup — starts immediately in Turn 1 PFPh with zero setup clicks.',
    'Night rules (E1, NVR 4), Ground Snow (E3.72, Skis E4), and Air Support (E7) are active by SSR.',
    'Exercises Starshells, Cloaking, Ski toggle, Air Support runs, and full Chapters A–G core mechanics.',
  ],
  boards: [{ board: '20', position: '0,0', columns: ['F', 'P'] }],
  turns: 5,
  halfFinalTurn: false,
  month: 1,
  ec: 'wet',
  firstSide: 'ge',
  sides: [
    { side: 'ge', name: 'German', nationality: 'ge', elr: 4, san: 5, setupFirst: true },
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3, san: 5 },
  ],
  forces: [
    {
      id: 'ge-night-assault',
      group: 'German Night Assault & Armor',
      side: 'ge',
      units: [
        { def: 'ge.467', count: 2, withSw: ['ge.LMG'] },
        { def: 'ge.L91', count: 1 },
        { def: 'ge.pzivf2', count: 1 },
      ],
      setup: { kind: 'hexes', hexes: ['20M5'] },
    },
    {
      id: 'ru-night-defense',
      group: 'Russian Defense & Armor',
      side: 'ru',
      units: [
        { def: 'ru.447', count: 2, withSw: ['ru.MMG'] },
        { def: 'ru.L91', count: 1 },
        { def: 'ru.T34M41', count: 1 },
      ],
      setup: { kind: 'hexes', hexes: ['20I5'] },
    },
  ],
  victory: [
    { kind: 'controlHexes', side: 'ge', hexes: ['20I5'], atLeast: 1, hexesLabel: '20I5' },
  ],
  ssr: [
    {
      module: 'night',
      params: { nvr: 4, starshells: true },
      text: '1. Night rules are in effect (NVR 4, Starshells & Cloaking enabled; ASLRB E1).',
    },
    {
      module: 'weather-e',
      params: { ground: 'groundSnow', precipitation: 'none', overcast: false },
      text: '2. Ground Snow is in effect; Ski Troops may don/doff Skis (ASLRB E3.72, E4).',
    },
  ],
};

/**
 * The test bed for the Russian Nationality Distinctions (full ASL A25.2–A25.234) and the SS facing them (A25.11): September
 * 1942, inside A25.22's window, so the Russian player may exchange an 8-0 for a 9-0 Commissar or an 8-1 for a 10-0 Commissar
 * at setup (five leaders: one exchange is legal, both are not, as the scenario may not begin with more Commissars than other
 * leaders); the 8+1 Commissar comes in the OB (A25.224). Germans defend the stone village west of hexrow R; the Russians set up
 * east of it and attack across the open ground, where a chain of three or more hexes with two MMC a hex may go in as a
 * Human Wave (A25.23). A T-34 M41 under Early War Doctrine (A25.212) must move before any Russian Infantry. The Germans: a
 * 9-1 and a lone 8-0 (an automatic Infantry OVR, A25.232), two SS 6-5-8 and a SS 3-4-8 (never Disrupted or surrendering
 * facing Russians, A25.11; no Assault Fire before 1944), two 4-6-7 with the MMG and the LMG, a 8-3-8 (ELR 5, A1.23), OB "?"
 * counters and one squad hidden. ELR 2 both sides, so Replacement comes up; broken Russians set up in DD4 (and the 8+1 in
 * EE4) begin play broken, for the Commissar's rally.
 */
export const ASL_TESTBED_RUSSIANS_SCENARIO: ScenarioDef = {
  ...ASL_TESTBED_SCENARIO,
  id: 'asl-testbed-russians',
  number: 'T24',
  title: 'T24 Full ASL Test Bed: Russians',
  place: 'Training ground, Eastern Front',
  date: '20 September 1942',
  month: 9,
  turns: 5,
  firstSide: 'ru',
  sides: [
    { side: 'ge', name: 'German', nationality: 'ge', elr: 2, san: 3, setupFirst: true },
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 2, san: 3 },
  ],
  notes: [
    'Development test bed for the Full ASL rules: not a historical scenario, and not balanced.',
    'Russians (A25.2-A25.234): at setup the Russian player may exchange one 8-0 for a 9-0 Commissar and/or one 8-1 for a 10-0 Commissar, as long as the Commissars do not outnumber the other leaders (A25.22); the 8+1 is a Commissar from the start (A25.224). A Commissar raises the Morale of the Infantry in his Location, checks first, must rally the broken units there (a failure is Replaced or eliminated) and must Self-Rally when broken (A25.221, A25.222). In the Russian MPh a leader with a chain of three or more ADJACENT hexes of two MMC a hex may declare a Human Wave at an enemy in LOS within eight hexes (A25.23). Early War Doctrine: a Russian AFV that is to move must do so before any Russian Infantry moves (A25.212). The SS are never Disrupted and never surrender in the RtPh facing Russians (A25.11).',
  ],
  forces: [
    {
      id: 'ge',
      side: 'ge',
      units: [
        { def: 'ge.L91', count: 1 },
        { def: 'ge.L80', count: 1 },
        { def: 'ge.658.s', count: 2 },
        { def: 'ge.348h.s', count: 1 },
        { def: 'ge.467', count: 1, withSw: ['ge.MMG'] },
        { def: 'ge.467', count: 1, withSw: ['ge.LMG'] },
        { def: 'ge.838', count: 1 },
      ],
      concealment: 4,
      setup: { kind: 'area', description: 'set up on/between hexrows C and Q', hexes: hexesWhere('u', { rows: ['C', 'Q'] }) },
    },
    {
      id: 'ru',
      side: 'ru',
      units: [
        { def: 'ru.L91', count: 1 },
        { def: 'ru.L81', count: 1 },
        { def: 'ru.L80', count: 2 },
        { def: 'ru.L8p1c', count: 1 },
        { def: 'ru.447', count: 1, withSw: ['ru.MMG'] },
        { def: 'ru.447', count: 1, withSw: ['ru.LMG'] },
        { def: 'ru.447', count: 5 },
        { def: 'ru.426', count: 3 },
        { def: 'ru.226h', count: 2 },
        { def: 'ru.228c', count: 1 },
        { def: 'ru.T34M41', count: 1 },
      ],
      setup: { kind: 'area', description: 'set up on/between hexrows R and GG', hexes: hexesWhere('u', { rows: ['R', 'GG'] }) },
    },
  ],
  victoryText: 'The Russians win at game end if they Control at least three of the seven multi-hex stone buildings on/between hexrows I and P.',
  victory: [{ kind: 'controlBuildings', side: 'ru', buildings: TESTBED_VC_BUILDINGS, atLeast: 3 }],
  ssr: [
    { module: 'early-war-doctrine', params: { side: 'ru', rule: 'SSR 1' }, text: 'Russian Early War Doctrine (A25.212) is in effect.' },
    {
      module: 'hidden-units',
      params: { side: 'ge', quota: 1, notOpenGround: true, rule: 'SSR 2' },
      text: 'One German squad (or its equivalent) may set up using HIP (A12.3) in a hex that is not Open Ground.',
    },
    {
      module: 'set-up-broken',
      params: { side: 'ru', hexes: ['uDD4'], defs: ['ru.447', 'ru.426', 'ru.226h', 'ru.228c', 'ru.L80'] },
      text: 'Russian MMC and 8-0 leaders set up in DD4 begin play broken, under DM.',
    },
    {
      module: 'set-up-broken',
      params: { side: 'ru', hexes: ['uEE4'], defs: ['ru.L8p1c'] },
      text: 'The Russian 8+1 Commissar begins play broken, under DM, if set up in EE4.',
    },
  ],
};

/**
 * The test bed for the British, Italian and Allied Minor Nationality Distinctions (full ASL A25.43, A25.44, A25.6–A25.64,
 * A25.9): 1943, British with a Greek contingent (one side, British and Allied Minor counters, `minorNation` Greek) against an
 * all-Italian OB. The British 4-5-7s are Gurkhas (Hand-to-Hand CC at their option, Commandos: ELR 5 and Stealthy, never
 * Disrupted or surrendering in the RtPh, A25.43), the 4-4-7s ANZAC (Stealthy unless Green, A25.44), the 4-3-6 Green; the
 * Greek squads' broken Morale is one higher against the all-Italian OB (A25.9). The Italians: an elite 4-4-7 (neither Lax
 * nor spared the capture +1), and non-elite 3-4-7s, 3-4-6s and 3-3-6 Conscripts, always Lax (A25.64), never escaping once
 * captured and without the capture +1 against them (A25.63). The setup areas touch, so CC comes in the first APh; British
 * and Greek units set up in X3 begin play broken.
 */
export const ASL_TESTBED_COMMONWEALTH_SCENARIO: ScenarioDef = {
  ...ASL_TESTBED_SCENARIO,
  id: 'asl-testbed-commonwealth',
  number: 'T25',
  title: 'T25 Full ASL Test Bed: British and Italians',
  place: 'Training ground, Sicily',
  date: '20 July 1943',
  month: 7,
  turns: 5,
  firstSide: 'br',
  sides: [
    { side: 'it', name: 'Italian', nationality: 'it', elr: 2, san: 3, setupFirst: true },
    { side: 'br', name: 'British', nationality: 'br', nationalities: ['br', 'al'], minorNation: 'greek', elr: 3, san: 3 },
  ],
  notes: [
    'Development test bed for the Full ASL rules: not a historical scenario, and not balanced.',
    'British, Greeks and Italians (A25.43, A25.44, A25.6-A25.64, A25.9): the British 4-5-7s are Gurkhas: a CC in which they ATTACK or Ambush may be made Hand-to-Hand at the British player\'s option, with -1 to their attacks; they are Commandos (ELR 5, Stealthy) and never Disrupted or surrendering in the RtPh. The 4-4-7s are ANZAC: Stealthy unless Green. The Greek squads fight an all-Italian OB, so their broken Morale is one higher (A25.9). Non-elite Italians are always Lax (A25.64); a capture attempt against them has no +1 and, once captured, they never escape (A25.63).',
  ],
  forces: [
    {
      id: 'it',
      side: 'it',
      units: [
        { def: 'it.L91', count: 1 },
        { def: 'it.L80', count: 1 },
        { def: 'it.447', count: 1, withSw: ['it.LMG'] },
        { def: 'it.347', count: 2 },
        { def: 'it.346', count: 2 },
        { def: 'it.336', count: 2 },
      ],
      setup: { kind: 'area', description: 'set up on/between hexrows Q and GG', hexes: hexesWhere('u', { rows: ['Q', 'GG'] }) },
    },
    {
      id: 'br',
      side: 'br',
      units: [
        { def: 'br.L91', count: 1 },
        { def: 'br.L81', count: 1 },
        { def: 'br.457', count: 2, withSw: ['br.LMG'] },
        { def: 'br.447', count: 2 },
        { def: 'br.436', count: 1 },
        { def: 'al.L81', count: 1 },
        { def: 'al.458', count: 1 },
        { def: 'al.457', count: 1 },
      ],
      setup: { kind: 'area', description: 'set up on/between hexrows C and P', hexes: hexesWhere('u', { rows: ['C', 'P'] }) },
    },
  ],
  victoryText: 'The British win at game end if they have amassed at least 10 Casualty VP (A26.2).',
  victory: [{ kind: 'eliminateCvp', side: 'br', cvp: 10 }],
  ssr: [
    { module: 'gurkha', params: { side: 'br', defs: ['br.457'], rule: 'SSR 1' }, text: 'The British 4-5-7s are Gurkhas (A25.43).' },
    { module: 'anzac', params: { side: 'br', defs: ['br.447'], rule: 'SSR 2' }, text: 'The British 4-4-7s are ANZAC (A25.44).' },
    {
      module: 'set-up-broken',
      params: { side: 'br', hexes: ['uE3'] },
      text: 'British and Greek units set up in E3 begin play broken, under DM.',
    },
  ],
};

/**
 * The test bed for the Late War German Nationality Distinctions and the Americans facing them (full ASL A25.01, A25.1–A25.13,
 * A25.3, A25.31, A25.9): January 1945. The Germans are Late War SS by SSR (A25.111: the SS progression both ways, never
 * underscored, a SS Conscript no longer SS) with a SS 6-5-8, 5-4-8, 4-6-8 and 4-4-7, a SS 8-3-8 Assault Engineer (keeps its
 * underscore), two Volksgrenadier 5-3-7 (A25.13: Battle Harden to Fanatic, Replaced by a 4-3-6) and a 8-3-8 (ELR 5); the SS
 * squads have Assault Fire in 1945 (A25.11), and their PzKpfw IVJ belongs to a SS formation (Depletion Numbers +1, A25.11).
 * German ELR 1. The Americans: 7-4-7 Paratroops (ELR 5 at the side's ELR 2, A25.31), a 7-4-7 Assault Engineer (its printed
 * SMOKE exponent not raised, A25.01), 6-6-6s, every American squad's SMOKE exponent raised by one by SSR; a Polish 4-5-8 (the
 * eagle: broken Morale and Assault Fire on the counter, A25.9) on their side. The Germans hold the village and the hill west of
 * hexrow Q; the Americans attack from the east.
 */
export const ASL_TESTBED_LATE_WAR_SCENARIO: ScenarioDef = {
  ...ASL_TESTBED_SCENARIO,
  id: 'asl-testbed-late-war',
  number: 'T26',
  title: 'T26 Full ASL Test Bed: Late War',
  place: 'Training ground, Ardennes',
  date: '10 January 1945',
  month: 1,
  turns: 5,
  firstSide: 'am',
  sides: [
    { side: 'ge', name: 'German', nationality: 'ge', elr: 1, san: 3, setupFirst: true },
    { side: 'am', name: 'American', nationality: 'am', nationalities: ['am', 'al'], minorNation: 'polish', elr: 2, san: 3 },
  ],
  notes: [
    'Development test bed for the Full ASL rules: not a historical scenario, and not balanced.',
    'Late War (A25.01, A25.11-A25.13, A25.31, A25.9): the German SS are Late War SS: Replaced down 6-5-8 to 5-4-8 to 4-4-7 to 4-3-6 (4-6-8 to 4-4-7), never underscored, Battle Hardening up the same chain (a 4-4-7 to a 4-6-8); a SS Conscript is no longer SS (A25.111). The SS squads have Assault Fire in 1945 (A25.11). Volksgrenadiers Battle Harden to Fanatic and are Replaced by Conscripts (A25.13). The SS PzKpfw IVJ belongs to a SS formation: its Depletion Numbers are one higher (A25.11). American 7-4-7s have ELR 5 (A25.31); the Assault Engineer\'s SMOKE exponent stays at its printed 5 while the SSR raises the other squads\' by one (A25.01). The Polish 4-5-8 prints its broken Morale and Assault Fire (A25.9).',
  ],
  forces: [
    {
      id: 'ge',
      side: 'ge',
      units: [
        { def: 'ge.L91', count: 1 },
        { def: 'ge.L81', count: 1 },
        { def: 'ge.658.s', count: 1 },
        { def: 'ge.548.s', count: 1 },
        { def: 'ge.468.s', count: 1, withSw: ['ge.LMG'] },
        { def: 'ge.447.s', count: 1 },
        { def: 'ge.838.sae', count: 1 },
        { def: 'ge.537', count: 2 },
        { def: 'ge.838', count: 1 },
        { def: 'ge.pzivj', count: 1 },
      ],
      setup: { kind: 'area', description: 'set up on/between hexrows C and P', hexes: hexesWhere('u', { rows: ['C', 'P'] }) },
    },
    {
      id: 'am',
      side: 'am',
      units: [
        { def: 'am.L91', count: 1 },
        { def: 'am.L81', count: 1 },
        { def: 'am.747', count: 2, withSw: ['am.MMG'] },
        { def: 'am.747.ae', count: 1 },
        { def: 'am.666', count: 2, withSw: ['am.BAZ44'] },
        { def: 'al.458.po', count: 1 },
      ],
      setup: { kind: 'area', description: 'set up on/between hexrows Q and GG', hexes: hexesWhere('u', { rows: ['Q', 'GG'] }) },
    },
  ],
  victoryText: 'The Americans win at game end if they Control at least two Level 1 hill hexes and have amassed at least 8 Casualty VP.',
  victory: [
    {
      kind: 'all',
      side: 'am',
      of: [
        { kind: 'controlHexes', side: 'am', hexes: TESTBED_HILL_HEXES, atLeast: 2, hexesLabel: 'Level 1 hill hexes' },
        { kind: 'eliminateCvp', side: 'am', cvp: 8 },
      ],
    },
  ],
  ssr: [
    { module: 'late-war-ss', params: { side: 'ge', rule: 'SSR 1' }, text: 'The German SS are Late War SS (A25.111).' },
    { module: 'elite-formation', params: { side: 'ge', defs: ['ge.pzivj'], formation: 'SS Panzer formation', rule: 'SSR 2' }, text: 'The PzKpfw IVJ belongs to a SS formation: its Depletion Numbers are one higher (A25.11, C8.2).' },
    { module: 'smoke-exponent', params: { def: ['am.747', 'am.747.ae', 'am.666'], add: 1 }, text: 'Every American squad has its SMOKE Placement Exponent increased by one (an Assault Engineer\'s stays as printed, A25.01).' },
  ],
};

/**
 * T27 Full ASL Test Bed: Victory and capture (ASLRB A26.211-A26.23, A20.53, A21.13). T1's board, forces and setup areas
 * (the Russians on/between hexrows C and P, the Germans on/between S and GG), the Germans moving first. Each side adds
 * an AFV, two crews with an AT Gun and a mortar of 81/82mm, and a leader (the Germans a second 8-0, so two SMC can man a
 * Gun, A21.13). The Germans must exit VP off the west edge, prisoners leaving with their Guard counting (A26.23), while
 * keeping their Casualty VP losses low, captured German Guns counting (A26.222): the German VP tally is Exit VP and the
 * Russian one Casualty VP. Russian units set up in P1 begin play as prisoners of a German unit set up in S1, and those set
 * up in P10 of one set up in GG10 (on the German Friendly Board Edge, the east edge, A20.53), so an exit or an escort with
 * prisoners needs no Close Combat first. The Russians have two "?" and one squad HIP, for Control by hidden units and
 * Dummies at the end of the scenario (A26.15).
 */
export const ASL_TESTBED_VICTORY_SCENARIO: ScenarioDef = {
  ...ASL_TESTBED_SCENARIO,
  id: 'asl-testbed-victory',
  number: 'T27',
  title: 'T27 Full ASL Test Bed: Victory and capture',
  notes: [
    'Development test bed for the Full ASL rules: not a historical scenario, and not balanced.',
    'Victory Points (A26.21-A26.213): a squad or crew two, a HS one, a leader one plus one per negative leadership modifier, a non-vehicular Gun two (even dismantled), a vehicle one plus one for a MA not malfunctioned or disabled, plus one per multiple of five of its strongest AF (FRU), plus two for its inherent crew. Capture (A26.222): a Gun Recovered by the enemy is captured, its CVP to the captor at once, lost if its owner Recovers it back, double at the end of the scenario; destroyed while captured, the captor keeps its normal CVP. A captured crew is two CVP by side record (A20.5).',
    'Exit with prisoners (A26.23, A20.53): prisoners leaving the map with their Guard through the exit area are Exit VP of the captor, normal during play and double at the end. A Guard with prisoners on a hex of its Friendly Board Edge may escort them off the map in its MPh or APh: it is not eliminated, and its prisoners stay captured (their CVP double at the end).',
  ],
  forces: ASL_TESTBED_SCENARIO.forces.map((f) =>
    f.side === 'ru'
      ? { ...f, units: [...f.units, { def: 'ru.L81', count: 1 }, { def: 'ru.228c', count: 1, withSw: ['ru.AT45L'] }, { def: 'ru.228c', count: 1, withSw: ['ru.MTR82s'] }, { def: 'ru.T34M41', count: 1 }], concealment: 2 }
      : { ...f, units: [...f.units, { def: 'ge.L80', count: 1 }, { def: 'ge.228c', count: 1, withSw: ['ge.AT50L'] }, { def: 'ge.228c', count: 1, withSw: ['ge.MTR81s'] }, { def: 'ge.pzivf2', count: 1 }, { def: 'ge.228c', count: 1, withSw: ['ge.AA20L4'] }] },
  ),
  victoryText:
    'The Germans win at game end if they have amassed at least 12 Exit VP off the west edge, prisoners exited with their Guard counting (A26.23), provided they have lost fewer than 15 Casualty VP, a German Gun captured by the Russians counting (A26.222). Otherwise the Russians win.',
  victory: [
    {
      kind: 'all',
      side: 'ge',
      of: [
        { kind: 'exitVp', side: 'ge', edge: 'W', vp: 12 },
        { kind: 'cvpBelow', side: 'ge', cvp: 15 },
      ],
    },
  ],
  ssr: [
    {
      module: 'set-up-prisoners',
      params: { side: 'ru', hexes: ['uP1'], guardHex: 'uS1', rule: 'SSR 1' },
      text: 'Russian units set up in P1 begin play as prisoners (A20.5) of a German unit set up in S1.',
    },
    {
      module: 'set-up-prisoners',
      params: { side: 'ru', hexes: ['uP10'], guardHex: 'uGG10', rule: 'SSR 2' },
      text: 'Russian units set up in P10 begin play as prisoners (A20.5) of a German unit set up in GG10, on the German Friendly Board Edge (A20.53).',
    },
    {
      module: 'hidden-units',
      params: { side: 'ru', quota: 1, notOpenGround: true, rule: 'SSR 3' },
      text: 'One Russian squad (or its equivalent) may set up using HIP (A12.3) in a hex that is not Open Ground.',
    },
    {
      module: 'heroic',
      params: { side: 'ge', hexes: ['uV6'], rule: 'SSR 4' },
      text: 'A German leader set up in V6 is heroic (A15.21), marked with a Hero counter.',
    },
  ],
};

/** The scenarios that play under the Full ASL ruleset. */
export const ASL_SCENARIOS: ScenarioDef[] = [ASL_TESTBED_SCENARIO, ASL_TESTBED_FIRE_SCENARIO, ASL_TESTBED_MINES_SCENARIO, ASL_TESTBED_PILLBOX_SCENARIO, ASL_TESTBED_VEHICLES_SCENARIO, ASL_TESTBED_DEPLOY_SCENARIO, ASL_TESTBED_MOVEMENT_SCENARIO, ASL_TESTBED_STACKING_SCENARIO, ASL_TESTBED_BRITISH_SCENARIO, ASL_TESTBED_MORALE_SCENARIO, ASL_TESTBED_CC_SCENARIO, ASL_TESTBED_PRISONERS_SCENARIO, ASL_TESTBED_HOB_SCENARIO, ASL_TESTBED_INTEGRITY_SCENARIO, ASL_TESTBED_CONCEALMENT_SCENARIO, ASL_TESTBED_SEARCH_SCENARIO, ASL_TESTBED_CONCEALMENT_VEHICLES_SCENARIO, ASL_TESTBED_FLAME_SCENARIO, ASL_TESTBED_DEMOLITION_SCENARIO, ASL_TESTBED_CHAPTERS_BC_SCENARIO, ASL_TESTBED_CHAPTER_D_SCENARIO, ASL_TESTBED_CHAPTERS_AD_SCENARIO, ASL_TESTBED_CHAPTERS_EFG_SCENARIO, ASL_TESTBED_RUSSIANS_SCENARIO, ASL_TESTBED_COMMONWEALTH_SCENARIO, ASL_TESTBED_LATE_WAR_SCENARIO, ASL_TESTBED_VICTORY_SCENARIO];
