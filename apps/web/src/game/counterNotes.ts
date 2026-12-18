import { COUNTERS } from '@asl/content';
import { smokeDispenserLabel, type CounterDef, type SpecialAmmoDef, type VehicleDef } from '@asl/rules';
import { defLabel } from './describe';
import { t, type MessageKey } from '../i18n';

/** The key `table` gives an id from the counter data, if any. */
const keyIn = <K extends MessageKey>(table: Readonly<Record<string, K>>, id: string): K | undefined => table[id];

const QUALITY = { E: 'game.counterNotes.elite', '1': 'game.counterNotes.firstLine', '2': 'game.counterNotes.secondLine', G: 'game.counterNotes.green', C: 'game.counterNotes.conscript' } as const satisfies Record<string, MessageKey>;

const AMMO_WORDS = { HE: 'game.counterNotes.ammoHe', AP: 'game.counterNotes.ammoAp', HEAT: 'game.counterNotes.ammoHeat', APCR: 'game.counterNotes.ammoApcr', APDS: 'game.counterNotes.ammoApds', SMOKE: 'game.counterNotes.ammoSmoke', WP: 'game.counterNotes.ammoWp' } as const satisfies Record<string, MessageKey>;
const MONTHS = ['game.counterNotes.jan', 'game.counterNotes.feb', 'game.counterNotes.mar', 'game.counterNotes.apr', 'game.counterNotes.may', 'game.counterNotes.jun', 'game.counterNotes.jul', 'game.counterNotes.aug', 'game.counterNotes.sep', 'game.counterNotes.oct', 'game.counterNotes.nov', 'game.counterNotes.dec'] as const satisfies readonly MessageKey[];

/** "Smoke, depletion 7"; "APCR, depletion 5 from 1942, 4 from 1943, 3 from 1944" (SK4 6.2). */
function specialAmmoNote(s: SpecialAmmoDef): string {
  const steps = s.steps
    .map((step) => {
      if (!step.from) return `${step.n}`;
      const month = step.from.month ? MONTHS[step.from.month - 1] : undefined;
      return month ? t('game.counterNotes.depletionFromMonth', { n: step.n, month: t(month), year: step.from.year }) : t('game.counterNotes.depletionFrom', { n: step.n, year: step.from.year });
    })
    .join(', ');
  const kind = keyIn(AMMO_WORDS, s.kind);
  const ammo = kind ? t(kind) : s.kind;
  return t(s.theater === 'PTO' ? 'game.counterNotes.specialAmmoPto' : s.theater === 'ETO' ? 'game.counterNotes.specialAmmoEto' : 'game.counterNotes.specialAmmo', { ammo, steps });
}

/** A LATW's To Hit Table, as printed on the back of its counter (SK4 4.4): "TH 11/9/8/7/4 at range 0–4". */
export function latwToHit(th: number[]): string {
  return t('game.counterNotes.latwToHit', { th: th.join('/'), max: th.length - 1 });
}

/** The printed repair number: "repair on a dr of 1", "repair on a dr of ≤ 2". */
const repairNote = (repair: number) => (repair === 1 ? t('game.counterNotes.repairOne') : t('game.counterNotes.repair', { repair }));

/** What a counter's printed values and markings mean, in the words of the rules. */
export function counterNotes(d: CounterDef): string[] {
  const label = (id: string) => (COUNTERS[id] ? defLabel(COUNTERS[id]!) : id);
  if (d.kind === 'sw' && d.type === 'MTR' && d.ordnance) {
    // Light Mortar (SK4 4.5): fires on the To Hit Table, Area Target Type only.
    const o = d.ordnance;
    const n = [o.barrel ? t('game.counterNotes.lightMortarBarrel', { caliber: o.caliber, barrel: o.barrel }) : t('game.counterNotes.lightMortar', { caliber: o.caliber }), t('game.counterNotes.rangeSpan', { min: o.minRange!, max: o.maxRange! }), t('game.counterNotes.pp', { pp: d.pp })];
    if (d.rof) n.push(t('game.counterNotes.rof', { rof: d.rof }));
    for (const s of o.specialAmmo ?? []) n.push(specialAmmoNote(s));
    // The Type 89 knee mortar's counter note (SK4 Japanese Ordnance Notes).
    if (d.nationality === 'ja' && o.caliber === 50) n.push(t('game.counterNotes.kneeMortarHe'), t('game.counterNotes.kneeMortarWp'), t('game.counterNotes.kneeMortarSmoke'));
    n.push(t('game.counterNotes.breakdown', { b: d.b ?? 12 }));
    if (d.repair !== undefined) n.push(repairNote(d.repair));
    if (d.removeOnRepair6) n.push(t('game.counterNotes.removedOnRepair6'));
    return n;
  }
  if (d.kind === 'sw' && d.latw) {
    // A LATW (SK4 4.4): HEAT on its own To Hit Table, only at Infantry in a building or a Gun.
    const n = [t('game.counterNotes.latwTable', { type: d.type, table: d.latw.th.map((th, r) => `${r}:${th}`).join(' ') }), t('game.counterNotes.latwInfantry', { fp: d.fp }), t('game.counterNotes.range', { range: d.range }), t('game.counterNotes.pp', { pp: d.pp })];
    if (d.x) n.push(t('game.counterNotes.latwX', { x: d.x }));
    // A PIAT breaks down instead (B10 on the counter) and is repaired like any SW.
    if (d.b) n.push(t('game.counterNotes.breakdown', { b: d.b }));
    if (d.repair !== undefined) n.push(repairNote(d.repair));
    if (d.removeOnRepair6) n.push(t('game.counterNotes.removedOnRepair6'));
    if (d.latw.tk) n.push(t('game.counterNotes.heatToKill', { tk: d.latw.tk }));
    // A BAZ, PSK or PF brings Backblast (SK4 4.4.3): a PIAT fires from inside a building with no penalty.
    n.push(d.type === 'PIAT' ? t('game.counterNotes.noBackblast') : t('game.counterNotes.backblast'));
    return n;
  }
  if (d.kind === 'sw') {
    const n = [t('game.counterNotes.fp', { fp: d.fp }), t('game.counterNotes.range', { range: d.range }), t('game.counterNotes.pp', { pp: d.pp })];
    if (d.rof) n.push(t('game.counterNotes.rof', { rof: d.rof }));
    if (d.b) n.push(t('game.counterNotes.breakdown', { b: d.b }));
    else if (d.x) n.push(t('game.counterNotes.swX', { x: d.x }));
    else n.push(t('game.counterNotes.breakdown', { b: 12 }));
    if (d.repair !== undefined) n.push(repairNote(d.repair));
    if (d.removeOnRepair6) n.push(t('game.counterNotes.removedOnRepair6'));
    return n;
  }
  if (d.kind === 'gun') {
    const n = [d.barrel ? t('game.counterNotes.gunBarrel', { caliber: d.caliber, barrel: d.barrel, type: d.type }) : t('game.counterNotes.gun', { caliber: d.caliber, type: d.type })];
    if (d.ife) n.push(t('game.counterNotes.gunIfe', { ife: d.ife }));
    if (d.rof) n.push(t('game.counterNotes.rof', { rof: d.rof }));
    // Ammunition (SK4 6.0, 6.2): scoring, then Special Ammo with its Depletion Number and dates.
    if (!d.ammo.he && !d.specialAmmo?.some((s) => s.kind === 'HE')) n.push(t('game.counterNotes.noHe'));
    if (!d.ammo.ap && d.type !== 'MTR' && !d.specialAmmo?.some((s) => s.kind === 'AP')) n.push(t('game.counterNotes.noAp'));
    for (const s of d.specialAmmo ?? []) n.push(specialAmmoNote(s));
    if (d.noIntensive) n.push(t('game.counterNotes.noIntensive'));
    if (d.minRange !== undefined) n.push(t('game.counterNotes.rangeSpan', { min: d.minRange, max: d.maxRange! }));
    n.push(t('game.counterNotes.manhandling', { m: d.m }), d.mount === '360' ? t('game.counterNotes.mount360') : t('game.counterNotes.nonTurreted'), d.qsu ? t('game.counterNotes.qsu') : t('game.counterNotes.limbered'));
    if (d.targetSize !== 'normal') n.push(t(GUN_SIZE[d.targetSize]));
    if (d.gunshield) n.push(t('game.counterNotes.gunshield'));
    n.push(t('game.counterNotes.breakdown', { b: d.b ?? 12 }));
    if (d.repair !== undefined) n.push(repairNote(d.repair));
    if (d.removeOnRepair6) n.push(t('game.counterNotes.removedOnRepair6'));
    return n;
  }
  if (d.kind === 'vehicle') return vehicleNotes(d);
  if (d.kind === 'unknown') return [t('game.counterNotes.unknown')];
  if (d.kind === 'leader') {
    const n = [t('game.counterNotes.morale', { morale: d.morale }), t('game.counterNotes.leadership', { drm: `${d.leadership > 0 ? '+' : ''}${d.leadership}` }), t('game.counterNotes.selfRallies')];
    // The broken side's Morale is always given, equal or not: a broken unit rallies and takes MC on it (SK1 3.1).
    n.push(t('game.counterNotes.brokenMorale', { morale: d.brokenMorale }));
    if (d.elrReplacement) n.push(t('game.counterNotes.elrReplacement', { unit: label(d.elrReplacement) }));
    return n;
  }
  const quality = keyIn(QUALITY, d.quality);
  const n = [quality ? t(quality) : d.quality, t('game.counterNotes.fp', { fp: d.fp }), t('game.counterNotes.range', { range: d.range }), t('game.counterNotes.moraleBroken', { morale: d.morale, broken: d.brokenMorale })];
  if (d.assaultFire) n.push(t('game.counterNotes.assaultFire'));
  if (d.smoke) n.push(t('game.counterNotes.smokeExponent', { smoke: d.smoke }));
  if (d.selfRally) n.push(t('game.counterNotes.selfRalliesBoxed'));
  if (d.elrExempt) n.push(t('game.counterNotes.elrExempt'));
  else if (d.elrReplacement) n.push(t('game.counterNotes.elrReplacement', { unit: label(d.elrReplacement) }));
  if (d.reducesTo) n.push(t('game.counterNotes.reducesTo', { unit: label(d.reducesTo) }));
  return n;
}

const GUN_SIZE = { small: 'game.counterNotes.gunSmall', large: 'game.counterNotes.gunLarge' } as const satisfies Record<string, MessageKey>;
const TURRET_NAME = { T: 'game.counterNotes.turretFast', ST: 'game.counterNotes.turretSlow', RST: 'game.counterNotes.turretRestricted', '1MT': 'game.counterNotes.turretOneMan', NT: 'game.counterNotes.turretNone' } as const satisfies Record<VehicleDef['turret'], MessageKey>;
const SIZE_NAME = { veryLarge: 'game.counterNotes.sizeVeryLarge', large: 'game.counterNotes.sizeLarge', small: 'game.counterNotes.sizeSmall', verySmall: 'game.counterNotes.sizeVerySmall' } as const satisfies Record<Exclude<VehicleDef['targetSize'], 'normal'>, MessageKey>;
const GROUND_PRESSURE = { low: 'game.counterNotes.groundPressureLow', high: 'game.counterNotes.groundPressureHigh' } as const satisfies Record<Exclude<VehicleDef['groundPressure'], 'normal'>, MessageKey>;

/** A vehicle's printed values in the words of SK4 7.0–7.8. */
function vehicleNotes(d: VehicleDef): string[] {
  const n = [d.tracked ? t('game.counterNotes.tracked') : t('game.counterNotes.armoredCar'), d.redMp ? t(d.stallOn11 ? 'game.counterNotes.mpRedStall' : 'game.counterNotes.mpRed', { mp: d.mp }) : t('game.counterNotes.mp', { mp: d.mp })];
  if (d.groundPressure !== 'normal') n.push(t(GROUND_PRESSURE[d.groundPressure]));
  const tu = d.af.turret;
  const h = d.af.hull;
  const hull = { front: h.front, side: h.side, rear: h.rear };
  n.push(d.turret !== 'NT' && (tu.front !== h.front || tu.side !== h.side || tu.rear !== h.rear) ? t('game.counterNotes.armorTurret', { ...hull, turretFront: tu.front, turretSide: tu.side, turretRear: tu.rear }) : t('game.counterNotes.armor', hull));
  if (d.ma) {
    const gun = `${d.ma.caliber}${d.ma.barrel ?? ''}`;
    n.push(d.ma.rof ? t('game.counterNotes.mainArmamentRof', { gun, rof: d.ma.rof }) : t('game.counterNotes.mainArmament', { gun }), t(TURRET_NAME[d.turret]));
    if (d.ma.ife) n.push(t('game.counterNotes.ife', { ife: d.ma.ife }));
    if (!d.ma.ammo.he) n.push(t('game.counterNotes.noHe'));
    if (!d.ma.ammo.ap) n.push(t('game.counterNotes.noAp'));
    for (const s of d.ma.specialAmmo ?? []) n.push(specialAmmoNote(s));
    n.push(d.ma.lowAmmo ? t('game.counterNotes.breakdownLowAmmo', { b: d.ma.b ?? 12 }) : t('game.counterNotes.breakdown', { b: d.ma.b ?? 12 }));
    if (d.ma.noIntensive) n.push(t('game.counterNotes.noIntensive'));
  }
  const mgs = [
    d.mg.bmg !== undefined ? t(d.mg.bmgFixed ? 'game.counterNotes.bmgFixed' : 'game.counterNotes.bmg', { fp: d.mg.bmg }) : null,
    d.mg.cmg !== undefined ? t('game.counterNotes.cmg', { fp: d.mg.cmg }) : null,
    d.mg.aamg !== undefined ? t('game.counterNotes.aamg', { fp: d.mg.aamg }) : null,
    d.mg.rmg !== undefined ? (d.mg.rmgClock !== undefined ? t('game.counterNotes.rmgClock', { fp: d.mg.rmg, clock: d.mg.rmgClock }) : t('game.counterNotes.rmg', { fp: d.mg.rmg })) : null,
  ].filter(Boolean);
  if (mgs.length) n.push(t('game.counterNotes.machineGuns', { mgs: mgs.join(', ') }));
  for (const s of d.smoke ?? []) n.push(t('game.counterNotes.smokeDispenser', { dispenser: smokeDispenserLabel(s) }));
  if (d.targetSize !== 'normal') n.push(t(SIZE_NAME[d.targetSize]));
  if (d.openTopped) n.push(t('game.counterNotes.openTopped'));
  n.push(t('game.counterNotes.crewMorale', { morale: d.crewMorale }), t('game.counterNotes.ce', { drm: d.ceDrm }));
  return n;
}
