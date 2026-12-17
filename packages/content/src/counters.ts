import { CZ_DEF, CZ_DEF_ID, CZ5_DEF, CZ5_DEF_ID, UNKNOWN_DEF, UNKNOWN_DEF_ID, vehicleMgDefs, type CounterDef, type GunDef, type MmcDef, type SmcDef } from '@asl/rules';
import generated from './generated/counters.json';
import assets from './generated/assets.json';

/** Guns the ASLSK To Hit charts mark "AP only" ("British 40L is AP only"): no Area Target Type, no Residual FP (SK4 6.2). */
const AP_ONLY_GUNS = new Set(['br.AA40L', 'br.AT40L']);

/**
 * Starter Kit counters whose printed values differ from the full-ASL VASL piece: the SK value wins.
 * The SK3 PSW 234/1 (S22's card) has a front AF of 3 where VASL prints 4.
 */
const SK_PRINTED: Record<string, (d: CounterDef) => CounterDef> = {
  // The SK Sherman III(a) prints MG 2/4: no AAMG. Its "*75" is a notice asterisk (ASLRB C2.9), not a short barrel: the
  // counter back reads "Red TH#s (Pre44)" (SK3 Russian Vehicle Note 50); its AP stays on the 75 row of the To Kill Table.
  'ru.ShermanIII': (d) => (d.kind === 'vehicle' && d.mg ? { ...d, mg: { bmg: d.mg.bmg, cmg: d.mg.cmg }, redThBefore: 1944 } : d),
  // The 88L AA Gun's M# is printed in red: a large target (SK4 6.7); the VASL piece leaves it normal.
  'ge.AA88L': (d) => (d.kind === 'gun' ? { ...d, targetSize: 'large' } : d),
  'ge.psw2341': (d) =>
    d.kind === 'vehicle' ? { ...d, af: { hull: { ...d.af.hull, front: 3 }, turret: { ...d.af.turret, front: 3 } } } : d,
  // The Shinhoto CHI-HA prints no smoke dispenser: SK4's Japanese Vehicle Notes give sD to the Type 97A only.
  'ja.ty97Bchiha': (d) => (d.kind === 'vehicle' ? (({ smoke: _smoke, ...rest }) => rest)(d) : d),
};

/**
 * Starter Kit #4 counters whose printed values or links the VASL layers do not carry:
 * - U.S.M.C. MMC are Elite (SK4 8.4; the VASL pieces carry no class letter) and Raiders take -1 on ambush (8.4.2);
 * - Japanese squads and crews flip between a Full-Strength and a Reduced-Strength side (SK4 8.1.1, 8.1.2, 8.1.6):
 *   `stepTo` / `fullOf` link the two defs; the Reduced-Strength 1-2-8 crew's next step is the broken 1-2-7 crew.
 */
const USMC_SQUADS = ['am.768', 'am.668', 'am.558', 'am.558r', 'am.558p', 'am.458'];
const USMC_HS = ['am.348h', 'am.238h', 'am.238rh', 'am.238ph', 'am.248h'];
const RAIDERS = new Set(['am.558r', 'am.238rh']);
const JA_STEPS: Record<string, string> = { 'ja.448': 'ja.348r', 'ja.447': 'ja.347r', 'ja.347': 'ja.237r', 'ja.336': 'ja.226r', 'ja.228c': 'ja.128cr', 'ja.128cr': 'ja.127c' };
const JA_FULL: Record<string, string> = Object.fromEntries(Object.entries(JA_STEPS).filter(([, r]) => r !== 'ja.127c').map(([f, r]) => [r, f]));
const SK4_PRINTED = (id: string, d: CounterDef): CounterDef => {
  if (d.kind !== 'squad' && d.kind !== 'hs' && d.kind !== 'crew') return d;
  let out = d;
  if (USMC_SQUADS.includes(id) || USMC_HS.includes(id)) out = { ...out, quality: 'E', ...(RAIDERS.has(id) ? { raider: true as const } : {}) };
  if (JA_STEPS[id]) out = { ...out, stepTo: JA_STEPS[id] };
  if (JA_FULL[id]) out = { ...out, fullOf: JA_FULL[id] };
  return out;
};

/**
 * Basic Point Values (ASLRB A1.4: "its Basic Point Value (BPV) for Battlefield Integrity and DYO uses") of the MMC
 * in the Starter Kit counter sets, from the BPV columns of the eASLRB's A./G. National Capabilities Chart (squad, HS,
 * and the crew's BPV in brackets under the nationality), matched by Class and strength factors; H1.26's examples agree
 * (German 8-3-8 16, 4-6-8 13, 4-3-6 5). A16 Battlefield Integrity tallies them and A18.2 Leader Creation compares them.
 * Leaders and SW have no BPV (they are allotted, not bought: ASLRB H1.2).
 * Where the eASLRB lacks a value, the source used is the asl-players.net National Capabilities Chart
 * (checked 2026-11-05; it agrees with every value below). Both list
 * the American 2-2-8 crew only under U.S.M.C., BPV 8 (`am.228c`), the only American 2-2-8 crew. Neither has a row for
 * the German 1-2-8 crew (`ge.128c`); it takes the German 2-2-8 crew's 8 for now.
 */
export const BPV: Record<string, number> = {
  // German: E 8-3-8 / 3-3-8, E 4-6-8 / 2-4-8, E 5-4-8 / 2-3-8, 1 4-6-7 / 2-4-7, 2 4-4-7 / 2-3-7, C 4-3-6 / 2-3-6; crews 2-2-8 (8), 1-2-7 (7).
  'ge.838': 16, 'ge.338h': 6, 'ge.468': 13, 'ge.248h': 5, 'ge.548': 13, 'ge.238h': 5, 'ge.467': 10, 'ge.247h': 4,
  'ge.447': 7, 'ge.237h': 3, 'ge.436': 5, 'ge.236h': 2, 'ge.228c': 8, 'ge.128c': 8, 'ge.127c': 7,
  // Russian: E 6-2-8 / 3-2-8, E 4-5-8 / 2-4-8, 1 4-4-7 / 2-3-7, 1 5-2-7 / 2-2-7, C 4-2-6 / 2-2-6; crews 2-2-8 (6), 1-2-7 (5).
  'ru.628': 12, 'ru.328h': 5, 'ru.458': 11, 'ru.248h': 5, 'ru.447': 7, 'ru.237h': 3, 'ru.527': 7, 'ru.227h': 3,
  'ru.426': 4, 'ru.226h': 1, 'ru.228c': 6, 'ru.127c': 5,
  // American (Army): E 7-4-7 / 3-3-7, E 6-6-7 / 3-4-7, 1 6-6-6 / 3-4-6, 2 5-4-6 / 2-3-6, G 5-3-6 / 2-2-6; crews 2-2-7 (7),
  // 1-2-6 (6).
  'am.747': 14, 'am.337h': 6, 'am.667': 14, 'am.347h': 6, 'am.666': 11, 'am.346h': 4, 'am.546': 7, 'am.236h': 3,
  'am.536': 6, 'am.226h': 2, 'am.227c': 7, 'am.126c': 6,
  // U.S.M.C. crew 2-2-8 (8): the American 2-2-8 crew counter.
  'am.228c': 8,
  // British: E 6-4-8 / 3-3-8, E 4-5-8 / 2-4-8, 1 4-5-7 / 2-4-7, 2 4-4-7 / 2-3-7, G 4-3-6 / 2-2-6; crews 2-2-8 (8), 1-2-7 (7).
  'br.648': 14, 'br.338h': 6, 'br.458': 13, 'br.248h': 5, 'br.457': 10, 'br.247h': 4, 'br.447': 7, 'br.237h': 3,
  'br.436': 5, 'br.226h': 2, 'br.228c': 8, 'br.127c': 7,
  // Italian: E 4-4-7 / 2-4-7, 1 3-4-7 / 1-3-7, 1 3-4-6 / 1-3-6, C 3-3-6 / 1-2-6; crews 2-2-7 (6), 1-2-6 (5).
  'it.447': 8, 'it.247h': 3, 'it.347': 6, 'it.137h': 2, 'it.346': 5, 'it.136h': 2, 'it.336': 3, 'it.126h': 1,
  'it.227c': 6, 'it.126c': 5,
  // Allied Minor: E 4-5-8 / 2-4-8, 1 4-5-7 / 2-3-7, G 4-3-7 / 2-2-7; crews 2-2-8 (7), 1-2-7 (5).
  'al.458': 12, 'al.248h': 5, 'al.457': 8, 'al.237h': 3, 'al.437': 6, 'al.227h': 2, 'al.228c': 7, 'al.127c': 5,
  // Japanese (G chart): E 4-4-8 / 2-3-8, 1 4-4-7 / 2-3-7, 2 3-4-7 / 1-3-7, C 3-3-6 / 1-2-6; crews 2-2-8 (10), 1-2-7 (8).
  // Reduced-Strength sides have no row of their own.
  'ja.448': 16, 'ja.238h': 7, 'ja.447': 13, 'ja.237h': 6, 'ja.347': 10, 'ja.137h': 4, 'ja.336': 6, 'ja.126h': 2,
  'ja.228c': 10, 'ja.127c': 8,
  // U.S.M.C.: 7-6-8 / 3-4-8 17/7, 6-6-8 / 3-4-8 16/7, 5-5-8 / 2-3-8 13/5 (the † row, 14/6, the Raiders), 4-5-8 / 2-4-8 12/6.
  'am.768': 17, 'am.668': 16, 'am.348h': 7, 'am.558': 13, 'am.238h': 5, 'am.558p': 13, 'am.238ph': 5, 'am.558r': 14, 'am.238rh': 6,
  'am.458': 12, 'am.248h': 6,
  // Early U.S. Army (P.A.): 2 4-4-7 / 2-3-7, G 3-3-6 / 1-2-6.
  'am.447': 7, 'am.237h': 3, 'am.336': 4, 'am.126h': 2,
};

/**
 * All counters imported from VASL for the supported nationalities. The counter art does not say
 * which ammunition a Gun has: the To Hit chart's notes do, and are applied here, as are the SK
 * counters' own printed values (`SK_PRINTED`) and the MMC's BPV (`BPV`).
 */
export const COUNTERS: Record<string, CounterDef> = Object.fromEntries(
  Object.entries(generated as unknown as Record<string, CounterDef>).map(([id, d]) => {
    const def =
      d.kind === 'gun' && AP_ONLY_GUNS.has(id)
        ? ({ ...d, ammo: { he: false, ap: true } } as GunDef)
        : BPV[id] !== undefined && (d.kind === 'squad' || d.kind === 'hs' || d.kind === 'crew')
          ? { ...d, bpv: BPV[id] }
          : d;
    return [id, SK4_PRINTED(id, SK_PRINTED[id]?.(def) ?? def)];
  }),
);

/**
 * Full ASL Prisoners (ASLRB A20.5, A20.51): the white Unarmed counters, printed "(1)-0-6", a squad and a HS. A captured
 * squad or HS (a crew as a HS) is exchanged for one of its size; it "loses all previous armed identity and classification".
 * Its FP (1) is usable only in CC vs Personnel (A20.5); never broken (A20.54); Inexperienced always (A19.3); not subject
 * to Replacement (A19.11). The prisoner face is the back of the same counter.
 */
export const UNARMED_COUNTERS: Record<string, CounterDef> = {
  'x.unarmed': { id: 'x.unarmed', nationality: 'x', kind: 'squad', quality: 'C', fp: 1, range: 0, morale: 6, brokenMorale: 6, selfRally: false, assaultFire: false, elrExempt: true, noBrokenSide: true, reducesTo: 'x.unarmedh', unarmed: true },
  'x.unarmedh': { id: 'x.unarmedh', nationality: 'x', kind: 'hs', quality: 'C', fp: 1, range: 0, morale: 6, brokenMorale: 6, selfRally: false, assaultFire: false, elrExempt: true, noBrokenSide: true, unarmed: true },
};

/**
 * Full ASL heroes (ASLRB A15.2, A15.21): each nationality's VASL "Hero" counter, a SMC of "1-4-9" with no broken side
 * (A1.4) and no leadership; its back, 1-3-8 "3MF", is the wounded hero (A17.1). SS create German heroes (A25.11: "SS crews
 * and SMC ... are represented by normal German crew and SMC counters").
 */
export const HERO_NATIONS = ['ge', 'ru', 'am', 'br', 'it', 'al'] as const;
export const HERO_COUNTERS: Record<string, CounterDef> = Object.fromEntries(
  HERO_NATIONS.map((n) => [`${n}.hero`, { id: `${n}.hero`, nationality: n, kind: 'leader', morale: 9, brokenMorale: 9, leadership: 0, selfRally: true, hero: { fp: 1, range: 4 } } as CounterDef]),
);

/**
 * Battle Hardening (ASLRB A15.3): "exchanging it for an unbroken, unpinned unit of the same size but the next higher
 * quality. ... none of the numbers of its Strength Factor can decrease and, if given a choice between two different unit
 * types of the next higher class, must use the one which gains the least"; "An already elite MMC (or best possible leader
 * ...) which is Battle Hardened also becomes Fanatic". The next higher Class is the next one the nationality has a counter
 * of (A25.2: "A 4-2-6 squad Battle Hardens to a 5-2-7"; footnote 31B: a German 4-3-6 to a 4-4-7). Applied to every
 * Personnel counter of the full ASL set; a test re-derives it from the sentence. Leaders go one grade up: "a 6+1 becomes a
 * 7-0, an 8-0 becomes an 8-1, or a 9-2 becomes a 10-2" (A15.3), the 10-2 a 10-3 (A15.21 names a 10-3 leader).
 */
export const BATTLE_HARDENING: Record<string, string> = {
  // German (the SS 6-5-8 and 3-4-8 are elite, A25.11).
  'ge.436': 'ge.447', 'ge.447': 'ge.467', 'ge.467': 'ge.468', 'ge.468': 'fanatic', 'ge.548': 'fanatic', 'ge.838': 'fanatic', 'ge.658.s': 'fanatic',
  'ge.236h': 'ge.237h', 'ge.237h': 'ge.247h', 'ge.247h': 'ge.248h', 'ge.248h': 'fanatic', 'ge.238h': 'fanatic', 'ge.338h': 'fanatic', 'ge.348h.s': 'fanatic',
  // Russian (A25.2: 4-2-6 → 5-2-7, 2-2-7 → 3-2-8).
  'ru.426': 'ru.527', 'ru.447': 'ru.458', 'ru.527': 'ru.628', 'ru.458': 'fanatic', 'ru.628': 'fanatic',
  'ru.226h': 'ru.227h', 'ru.237h': 'ru.248h', 'ru.227h': 'ru.328h', 'ru.248h': 'fanatic', 'ru.328h': 'fanatic',
  // American.
  'am.536': 'am.546', 'am.546': 'am.666', 'am.666': 'am.667', 'am.667': 'fanatic', 'am.747': 'fanatic',
  'am.226h': 'am.236h', 'am.236h': 'am.346h', 'am.346h': 'am.347h', 'am.347h': 'fanatic', 'am.337h': 'fanatic',
  // British.
  'br.436': 'br.447', 'br.447': 'br.457', 'br.457': 'br.458', 'br.458': 'fanatic', 'br.648': 'fanatic',
  'br.226h': 'br.237h', 'br.237h': 'br.247h', 'br.247h': 'br.248h', 'br.248h': 'fanatic', 'br.338h': 'fanatic',
  // Allied Minor.
  'al.437': 'al.457', 'al.457': 'al.458', 'al.458': 'fanatic',
  'al.227h': 'al.237h', 'al.237h': 'al.248h', 'al.248h': 'fanatic',
  // Polish (A25.9): within the counters with the eagle.
  'al.457.po': 'al.458.po', 'al.458.po': 'fanatic', 'al.237h.po': 'al.248h.po', 'al.248h.po': 'fanatic',
  // Italian.
  'it.336': 'it.346', 'it.346': 'it.447', 'it.347': 'it.447', 'it.447': 'fanatic',
  'it.126h': 'it.136h', 'it.136h': 'it.247h', 'it.137h': 'it.247h', 'it.247h': 'fanatic',
  // The other SS (A25.11, A25.111 and the National Capabilities Chart's "(E)" rows): elite, so Fanatic. A SS MMC Replaced by
  // a Conscript "is no longer considered SS" (A25.111): it Battle Hardens as a German Conscript does.
  'ge.838.s': 'fanatic', 'ge.548.s': 'fanatic', 'ge.468.s': 'fanatic', 'ge.447.s': 'fanatic', 'ge.436.s': 'ge.447',
  'ge.338h.s': 'fanatic', 'ge.238h.s': 'fanatic', 'ge.248h.s': 'fanatic', 'ge.237h.s': 'fanatic', 'ge.236h.s': 'ge.237h',
  // Volksgrenadiers (A25.13): "A Volksgrenadier MMC that Battle Hardens becomes Fanatic", keeping its counter.
  'ge.537': 'fanatic', 'ge.237h.vg': 'fanatic',
  // Leaders, every nationality.
  ...Object.fromEntries(
    ['ge', 'ru', 'am', 'br', 'it', 'al'].flatMap((n) => {
      const chain = ['L61', 'L70', 'L80', 'L81', 'L91', 'L92', 'L102', 'L103'];
      return chain.map((l, i) => [`${n}.${l}`, chain[i + 1] ? `${n}.${chain[i + 1]}` : 'fanatic']);
    }),
  ),
};

/** The Commissar counters (ASLRB A25.22, A25.224): the VASL Commissar layer's 10-0, 9-0 and 8+1. Full ASL only. */
export const COMMISSAR_IDS = ['ru.L100c', 'ru.L90c', 'ru.L8p1c'] as const;

/**
 * The SS MMC of the full ASL set (A25.11, A25.111), with the National Capabilities Chart's German "(E)" rows: elite Class
 * and their BPV. The SS 4-4-7/2-3-7 are "considered Elite Class" (A25.111; the chart's "(E) 4-4-7 8 / 2-3-7 4"); a SS
 * 4-3-6/2-3-6 is a Conscript (A25.111: "Replaced by a Conscript MMC ... no longer considered SS"), with the German
 * Conscript's BPV. VASL gives them all Class 1. Their printed underscore stands (Q&A [K33-ARE] to A25.11: "the counters
 * stand on their own"); the Late War SS SSR changes it (`lateWarSsCounters`).
 */
export const SS_CLASS: Record<string, [quality: 'E' | 'C', bpv: number]> = {
  'ge.838.s': ['E', 17], 'ge.338h.s': ['E', 7], 'ge.658.s': ['E', 15], 'ge.348h.s': ['E', 7], 'ge.548.s': ['E', 14], 'ge.238h.s': ['E', 6],
  'ge.468.s': ['E', 14], 'ge.248h.s': ['E', 6], 'ge.447.s': ['E', 8], 'ge.237h.s': ['E', 4], 'ge.436.s': ['C', 5], 'ge.236h.s': ['C', 2],
};

/**
 * The Assault Engineer counters (A25.01, H1.22: "MMC counters with a DC symbol"), elite (A25.01: "These Elite (1.25) MMC";
 * VASL gives most of them Class 1), with the chart's AE rows' BPV (German 8-3-8 17 / 3-3-8 6, SS 8-3-8 18 / 3-3-8 7,
 * Russian 6-2-8 13 / 3-2-8 5, American 7-4-7 15 / 3-3-7 6, British 6-4-8 15 / 3-3-8 6); an AE counter the chart has no
 * row for takes the BPV of the same counter without the DC symbol. Japanese AE counters are not in the full ASL set.
 */
export const AE_BPV: Record<string, number> = {
  'ge.838.ae': 17, 'ge.338h.ae': 6, 'ge.838.sae': 18, 'ge.338h.sae': 7, 'ru.628.ae': 13, 'ru.328h.ae': 5, 'am.747.ae': 15, 'am.337h.ae': 6,
  'br.648.ae': 15, 'br.338h.ae': 6,
  'ge.548.ae': 13, 'ge.238h.ae': 5, 'ge.468.ae': 13, 'ge.248h.ae': 5, 'ge.548.sae': 14, 'ge.238h.sae': 6, 'am.768.ae': 17, 'am.348h.ae': 7,
  'al.458.ae': 12, 'al.248h.ae': 5, 'it.447.ae': 8, 'it.247h.ae': 3,
};

/**
 * The Volksgrenadiers (A25.13): 2nd Line 5-3-7 squads and their 2-3-7 HS (the square "2"), with the chart's BPV (9 / 3).
 * Their ELR Replacement is "the next lower quality unit of its size" (A19.13): the German Conscript 4-3-6 / 2-3-6; no
 * Replacement or Battle Hardening leads to them ("Neither Heat of Battle nor ELR Replacement can transform a
 * non-Volksgrenadier MMC into a Volksgrenadier MMC").
 */
export const VG_COUNTERS: Record<string, { bpv: number; elrReplacement: string }> = {
  'ge.537': { bpv: 9, elrReplacement: 'ge.436' },
  'ge.237h.vg': { bpv: 3, elrReplacement: 'ge.236h' },
};

/**
 * The Polish counters (ASLRB A25.9): "Polish elite and 1st Line MMC, as well as Infantry crews, with the Polish eagle in the
 * upper left-hand corner have their broken Morale Level increased by one on the counter; such squads have their FP
 * underscored signifying Assault Fire capability" (the art prints both). BPV from the National Capabilities Chart's Polish
 * rows (E 4-5-8 13 / 2-4-8 6, crew 2-2-8 8); the 1st Line 4-5-7 and 2-3-7, with no row of their own, take the Allied Minor
 * 1st Line's (8 / 3). Their ELR chains are the VASL layer's: 4-5-8 to 4-5-7 to the Allied Minor Green 4-3-7 (HS likewise).
 * Battle Hardened, a Polish counter becomes the next Polish one (elite: Fanatic); no other counter becomes a Polish one.
 */
export const POLISH_COUNTERS: Record<string, { bpv: number }> = {
  'al.458.po': { bpv: 13 },
  'al.457.po': { bpv: 8 },
  'al.248h.po': { bpv: 6 },
  'al.237h.po': { bpv: 3 },
  'al.228c.po': { bpv: 8 },
};

/**
 * The full ASL counter set's additions to the Starter Kit's: the Unarmed counters, the SS squad and HS as elite Class
 * troops (A25.11: "SS squads/HS (6-5-8/3-4-8) are elite Class troops"; VASL gives them Class 1) with their BPV and the other
 * SS counters (`SS_CLASS`), the Assault Engineers (`AE_BPV`, A25.01), the Volksgrenadiers (`VG_COUNTERS`, A25.13), the 10-3
 * leaders (a 10-2 Battle Hardens to one, A15.3; ELR Replacement takes him to a 10-2, A19.13), the heroes, the Commissars
 * (A25.22), and the Battle Hardening exchange of every Personnel counter.
 */
export const aslExtraCounters = (base: Record<string, CounterDef> = {}): Record<string, CounterDef> => {
  // The "?" counter (A12.1): a piece of its own in full ASL, Dummies included.
  const out: Record<string, CounterDef> = { ...UNARMED_COUNTERS, ...HERO_COUNTERS, [CZ_DEF_ID]: { ...CZ_DEF }, [CZ5_DEF_ID]: { ...CZ5_DEF } };
  // The SS, with the chart's BPV: A16 tallies them (A1.4).
  for (const [id, [quality, bpv]] of Object.entries(SS_CLASS)) out[id] = { ...(COUNTERS[id] as MmcDef), quality, bpv };
  // The Assault Engineers (A25.01): elite. One without an underscore is Replaced as its counter without the DC symbol is,
  // a plain counter: "it loses all special capabilities" (A25.01); an underscored one splits into its own AE HS (A1.23).
  for (const [id, bpv] of Object.entries(AE_BPV)) {
    const d = COUNTERS[id] as MmcDef;
    const plainId = id.endsWith('.sae') ? id.replace(/\.sae$/, '.s') : id.replace(/\.ae$/, '');
    const plain = (out[plainId] ?? base[plainId]) as MmcDef | undefined;
    const { elrReplacement: _printed, ...rest } = d;
    out[id] = { ...rest, quality: 'E', bpv, ...(!d.elrExempt && plain?.elrReplacement ? { elrReplacement: plain.elrReplacement } : {}) };
  }
  for (const [id, v] of Object.entries(VG_COUNTERS)) out[id] = { ...(COUNTERS[id] as MmcDef), ...v };
  // The Polish counters (A25.9). The plain Allied Minor broken sides come from the imported counters (A25.9 and its chart).
  for (const [id, { bpv }] of Object.entries(POLISH_COUNTERS)) out[id] = { ...(COUNTERS[id] as MmcDef), bpv };
  for (const n of HERO_NATIONS) out[`${n}.L103`] = { ...(COUNTERS[`${n}.L103`] as SmcDef), elrReplacement: `${n}.L102` };
  // The Commissars (A25.22, A25.224): by OB, or an 8-0/8-1 exchanged at setup. "Not subject to Unit Substitution" (A25.221):
  // no ELR chain, and no Battle Hardening, "a form of Unit Substitution" (A15.3).
  for (const id of COMMISSAR_IDS) out[id] = { ...(COUNTERS[id] as SmcDef) };
  for (const [id, to] of Object.entries(BATTLE_HARDENING)) {
    const d = out[id] ?? base[id];
    if (d && (d.kind === 'squad' || d.kind === 'hs' || d.kind === 'leader')) out[id] = { ...d, battleHardening: to };
  }
  // An Assault Engineer is elite already: Battle Hardened, it becomes Fanatic and stays an Assault Engineer (A15.3, A25.01).
  for (const id of Object.keys(AE_BPV)) out[id] = { ...(out[id] as MmcDef), battleHardening: 'fanatic' };
  return out;
};

/**
 * Late War SS (ASLRB A25.111), by SSR: "the following special Unit Substitution (19.) rules apply for non-crew SS MMC [EXC: SS
 * 8-3-8s/3-3-8s], as shown in the progression below": squads 6-5-8 → 5-4-8 → 4-4-7 → 4-3-6 and 4-6-8 → 4-4-7 → 4-3-6; HS
 * 3-4-8 → 2-3-8 → 2-3-7 → 2-3-6 and 2-4-8 → 2-3-7 → 2-3-6 (a SS 5-4-8/2-3-8 Assault Engineer goes on as a plain SS 4-4-7/2-3-7:
 * Replaced by a lower quality unit, it "loses all special capabilities", A25.01). "All non-crew SS MMC that Battle Harden
 * follow the reverse of this progression [EXC: SS 4-4-7s/2-3-7s always Battle Harden to SS 4-6-8s/2-4-8s]": 5-4-8 → 6-5-8,
 * 2-3-8 → 3-4-8, 4-4-7 → 4-6-8, 2-3-7 → 2-4-8; the 6-5-8, 4-6-8, 3-4-8 and 2-4-8 head the progression and are elite, so Fanatic
 * (A15.3), as is an Assault Engineer (A25.01, counter kept). "The Morale Factor of Late War SS MMC [EXC: SS 8-3-8s/3-3-8s] is
 * never considered underscored": not `elrExempt`, so A19.13 Replaces them where A1.23 would split or Disrupt. "Any SS MMC
 * Replaced by a Conscript MMC is considered Inexperienced (19.3) for all purposes and is no longer considered SS": the SS
 * 4-3-6/2-3-6 are Class C (`SS_CLASS`) and Battle Harden as German Conscripts (`BATTLE_HARDENING`).
 */
export const LATE_WAR_SS_CHAINS: Record<string, { elrReplacement?: string; battleHardening: string }> = {
  'ge.658.s': { elrReplacement: 'ge.548.s', battleHardening: 'fanatic' },
  'ge.548.s': { elrReplacement: 'ge.447.s', battleHardening: 'ge.658.s' },
  'ge.548.sae': { elrReplacement: 'ge.447.s', battleHardening: 'fanatic' },
  'ge.468.s': { elrReplacement: 'ge.447.s', battleHardening: 'fanatic' },
  'ge.447.s': { elrReplacement: 'ge.436.s', battleHardening: 'ge.468.s' },
  'ge.436.s': { battleHardening: 'ge.447' },
  'ge.348h.s': { elrReplacement: 'ge.238h.s', battleHardening: 'fanatic' },
  'ge.238h.s': { elrReplacement: 'ge.237h.s', battleHardening: 'ge.348h.s' },
  'ge.238h.sae': { elrReplacement: 'ge.237h.s', battleHardening: 'fanatic' },
  'ge.248h.s': { elrReplacement: 'ge.237h.s', battleHardening: 'fanatic' },
  'ge.237h.s': { elrReplacement: 'ge.236h.s', battleHardening: 'ge.248h.s' },
  'ge.236h.s': { battleHardening: 'ge.237h' },
};

/** A full ASL counter set with Late War SS applied (A25.111): the SS counters' progression, hardening and Morale. */
export function lateWarSsCounters(counters: Record<string, CounterDef>): Record<string, CounterDef> {
  const out = { ...counters };
  for (const [id, v] of Object.entries(LATE_WAR_SS_CHAINS)) {
    const d = out[id] as MmcDef | undefined;
    if (!d) continue;
    const { elrReplacement: _was, ...rest } = d;
    out[id] = { ...rest, elrExempt: false, battleHardening: v.battleHardening, ...(v.elrReplacement ? { elrReplacement: v.elrReplacement } : {}) };
  }
  return out;
}

export interface AssetManifest {
  source: { vasl: string };
  counters: Record<string, { front: string; back?: string; limbered?: string }>;
  markers: Record<string, string>;
  boards: Record<string, { image: string; width: number; height: number; hasHills?: boolean }>;
}
export const ASSETS = assets as AssetManifest;

/** SK1 Nationality Chart (rules p.12): ELR replacement chains, best to worst. */
export const SK1_NATIONALITY_CHART: Record<string, string[][]> = {
  ge: [
    ['ge.468', 'ge.467', 'ge.447', 'ge.436'],
    ['ge.548', 'ge.447', 'ge.436'],
    ['ge.248h', 'ge.247h', 'ge.237h', 'ge.236h'],
    ['ge.238h', 'ge.237h', 'ge.236h'],
  ],
  ru: [
    ['ru.458', 'ru.447', 'ru.426'],
    ['ru.527', 'ru.426'],
    ['ru.248h', 'ru.237h', 'ru.226h'],
    ['ru.227h', 'ru.226h'],
  ],
  am: [
    ['am.667', 'am.666', 'am.546', 'am.536'],
    ['am.747'],
    ['am.347h', 'am.346h', 'am.236h', 'am.226h'],
    ['am.337h'],
  ],
  leaders: [['L102', 'L92', 'L91', 'L81', 'L80', 'L70', 'L61']],
};

/**
 * SK2 Nationality Chart: the British (also the Australians of S13), the Allied Minor (the Greeks) and
 * the Italian ELR chains, as the VASL counter layers order them. Crews are not subject to ELR (SK4 5.1).
 */
export const SK2_NATIONALITY_CHART: Record<string, string[][]> = {
  br: [
    ['br.648', 'br.458', 'br.457', 'br.447', 'br.436'],
    ['br.338h', 'br.248h', 'br.247h', 'br.237h', 'br.226h'],
  ],
  al: [
    ['al.458', 'al.457', 'al.437'],
    ['al.248h', 'al.237h', 'al.227h'],
  ],
  // ASLRB 25.61-25.62: a 4-4-7 that fails ELR becomes a 3-4-6; a 3-4-7 (Bersaglieri, 1st Line) becomes a
  // Conscript, never a lower 1st Line squad. Their half-squads follow the same lines.
  it: [
    ['it.447', 'it.346', 'it.336'],
    ['it.347', 'it.336'],
    ['it.247h', 'it.136h', 'it.126h'],
    ['it.137h', 'it.126h'],
  ],
  leaders: [['L102', 'L92', 'L91', 'L81', 'L80', 'L70', 'L61']],
};

/**
 * SK4 Nationality Chart (rules p.33): the Japanese ELR chains (Full-Strength squads, Reduced-Strength squads and HS,
 * each class to the next: SK4 8.1.3), the early U.S. Army 4-4-7 / 3-3-6, and the Japanese leaders (8.1.7: 10-2, 10-1,
 * 10-0, 9-1, 9-0, 8-0, 8+1). U.S.M.C. MMC have underlined morale (no ELR replacement) and use American leaders.
 */
export const SK4_NATIONALITY_CHART: Record<string, string[][]> = {
  ja: [
    ['ja.448', 'ja.447', 'ja.347', 'ja.336'],
    ['ja.348r', 'ja.347r', 'ja.237r', 'ja.226r'],
    ['ja.238h', 'ja.237h', 'ja.137h', 'ja.126h'],
  ],
  am: [
    ['am.447', 'am.336'],
    ['am.237h', 'am.126h'],
  ],
  leaders: [['L102', 'L101', 'L100', 'L91', 'L90', 'L80', 'L8p1']],
};

const SW_TYPES = ['LMG', 'MMG', 'HMG', 'FT', 'DC'];

/** Counter ids of a kit: every chart unit, plus leaders and SW for each nationality, plus `extra`. */
function counterIds(chart: Record<string, string[][]>, nations: string[], extra: string[] = []): string[] {
  return [
    ...Object.entries(chart)
      .filter(([k]) => k !== 'leaders')
      .flatMap(([, chains]) => chains.flat()),
    ...nations.flatMap((n) => chart['leaders']![0]!.map((l) => `${n}.${l}`)),
    ...nations.flatMap((n) => SW_TYPES.map((t) => `${n}.${t}`)),
    ...extra,
  ].filter((id, i, a) => a.indexOf(id) === i);
}

/** Counters in the SK1 counter mix (nationality chart + leaders + SW, and the American .50 cal HMG). */
export const SK1_COUNTER_IDS: string[] = counterIds(SK1_NATIONALITY_CHART, ['ge', 'ru', 'am'], ['am.HMG50']);

/**
 * The SK2 additions: British, Allied Minor and Italian infantry, then every crew, Gun, Light Mortar and Bazooka imported
 * (those with a row on the ASLSK To Hit Chart; see tools/vasl-import). The Polish crew with the eagle is full ASL only
 * (A25.9, `POLISH_COUNTERS`): the Starter Kits have no Polish counters.
 */
export const SK2_COUNTER_IDS: string[] = counterIds(
  SK2_NATIONALITY_CHART,
  ['br', 'al', 'it'],
  Object.values(COUNTERS)
    .filter((d) => !(d.id in POLISH_COUNTERS))
    .filter((d) => d.kind === 'crew' || d.kind === 'gun' || (d.kind === 'sw' && (d.type === 'MTR' || !!d.latw)))
    .map((d) => d.id)
    .sort(),
);

/**
 * The listed counters with a nationality chart applied: leader ELR chains are capped at 10-2
 * and units the chart lists without a replacement have none.
 */
function countersFor(ids: string[], charts: Record<string, string[][]>[], nations: string[]): Record<string, CounterDef> {
  const out: Record<string, CounterDef> = {};
  for (const id of ids) {
    const d = COUNTERS[id];
    if (!d) throw new Error(`Counter ${id} missing from the VASL import`);
    out[id] = { ...d };
  }
  // The "?" stand-in a redacted view puts where an enemy's concealed stack is (`redactState`).
  out[UNKNOWN_DEF_ID] = { ...UNKNOWN_DEF };
  for (const chart of charts) {
    for (const chains of Object.values(chart)) {
      for (const chain of chains) {
        if (chain[0]!.startsWith('L')) {
          for (const n of nations) {
            chain.forEach((l, i) => {
              const d = out[`${n}.${l}`];
              if (!d || d.kind !== 'leader') return;
              const next = chain[i + 1];
              if (next) d.elrReplacement = `${n}.${next}`;
              else delete d.elrReplacement;
            });
          }
          continue;
        }
        chain.forEach((id, i) => {
          const d = out[id];
          if (!d || (d.kind !== 'squad' && d.kind !== 'hs' && d.kind !== 'crew')) return;
          const next = chain[i + 1];
          if (next) d.elrReplacement = next;
          else delete d.elrReplacement;
        });
      }
    }
  }
  return out;
}

/** SK1 counters with the SK1 chart applied. */
export const sk1Counters = (): Record<string, CounterDef> => countersFor(SK1_COUNTER_IDS, [SK1_NATIONALITY_CHART], ['ge', 'ru', 'am']);

/** SK1 + SK2 counters with both charts applied. */
export const sk2Counters = (): Record<string, CounterDef> =>
  countersFor([...SK1_COUNTER_IDS, ...SK2_COUNTER_IDS], [SK1_NATIONALITY_CHART, SK2_NATIONALITY_CHART], ['ge', 'ru', 'am', 'br', 'al', 'it']);

/**
 * The SK3 additions: the German 8-3-8 assault engineers and their 3-3-8 half-squads (underlined
 * morale: no ELR replacement, S22), the Russian 6-2-8 Guards and their 3-2-8 half-squads (S24; VASL's
 * ELR replacements 5-2-7 and 2-2-7), and every vehicle imported (tools/vasl-import `VEHICLES`).
 */
export const SK3_COUNTER_IDS: string[] = [
  'ge.838',
  'ge.338h',
  'ru.628',
  'ru.328h',
  // Anti-Tank Rifles (SK4 4.4.4): Russian (S25), German (S27), British (A22).
  'ru.ATR',
  'ge.ATR',
  'br.ATR',
  ...Object.values(COUNTERS)
    .filter((d) => d.kind === 'vehicle')
    .map((d) => d.id)
    .sort(),
];

/**
 * SK1 + SK2 + SK3 counters: the vehicles, and for each its vehicular MG pieces (`<vehicle>.bmg`, `.cmg`,
 * `.aamg`, `.rmg`), generated from the vehicle's printed MG factors (SK4 7.8).
 */
export const sk3Counters = (): Record<string, CounterDef> => {
  const out = sk2Counters();
  for (const id of SK3_COUNTER_IDS) {
    const d = COUNTERS[id]!;
    out[id] = { ...d };
    if (d.kind === 'vehicle') for (const mg of vehicleMgDefs(d)) out[mg.id] = mg;
  }
  return out;
};

/**
 * The SK4 additions: the Japanese (squads with both sides, HS, crews, leaders, SW incl. the 20mm ATR and the 50mm
 * mortar) and the U.S. Marine Corps / early U.S. Army infantry.
 */
export const SK4_COUNTER_IDS: string[] = counterIds(SK4_NATIONALITY_CHART, ['ja'], [...USMC_SQUADS, ...USMC_HS, 'ja.228c', 'ja.128cr', 'ja.127c', 'ja.ATR', 'ja.MTR']);

/** SK1 + SK2 + SK3 + SK4 counters, with the SK4 chart applied to the Japanese and early U.S. Army chains. */
export const sk4Counters = (): Record<string, CounterDef> => ({ ...sk3Counters(), ...countersFor(SK4_COUNTER_IDS, [SK4_NATIONALITY_CHART], ['ja']) });
