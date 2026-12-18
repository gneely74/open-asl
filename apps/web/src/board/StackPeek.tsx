import { CounterPortrait } from '../game/CounterPortrait';
import { guardLine, prisonerLines } from '../game/prisoners';
import { controlLine, victoryLines } from '../game/victory';
import { hobLines, woundMarker, woundedHeroFace } from '../game/heatOfBattle';
import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import type { HexId, Piece, PieceId, QueryEnv } from '@asl/engine';
import { CAPTURED_TAG, DARE_DEATH_TAG, LIMBERED_TAG, TH_HERO_TAG, crestCaOf, cycleKindOf, hasGunflash, hasNoMove, inArmoredAssault, inCrest, inPlatoon, inVbm, isAbandoned, isBeached, isClimbing, isCloaked, isCz, isDdScreenUp, isGalloping, isLax, isMounted, isRampDown, isSwimming, onSkis, czAt, locKey, prcOf, realConcealedAt, towedBy, bunkerTrenches, controlState, hexName, laborLoc, pillboxLoc, entrenchmentAt, entrenchmentName, haltedUnits, isEntrenched, lastMineAttacks, roadblockObstacles, sewerLoc, sewerState, stunLabel, wpAt } from '@asl/rules';
import { obaMarkersAt } from '../game/chaptersBcEntries';
import { smc, statics, AMMO_NAME, smokeDispenserLabel, acquisitionsAt, ammoOut, defOf, fireAt, fireMarker, fireNumbers, fortCounters, fortKindName, gunIdent, isWeaponDef, locationsOf, moveState, parseLabor, rubbleAt, shownFireMarker, smokeDrm, smokeGrenades, stackOrder, swHeldBy, terrainOf, windOf, type Statics, type VehicleDef } from '@asl/rules';
import { counterImage, cxMarker, markerImage } from '../game/assets';
import { ownCzNote, qmarkArt, standInNote } from '../game/cz58Entries';
import { fortMarker } from '../panels/FortTray';
import { identCss } from './ident';
import { pieceLabel } from '../game/describe';
import { StunCase } from '../game/StunCase';
import { smoke58Chits } from '../game/smoke';
import { HexArt, type ArtPlacement } from './HexArt';
import { lanePeekLines } from '../game/mgRules';
import { molCardLine } from '../game/molotov';
import { setDcCardLine } from '../game/demolition';
import { blanksBeneath, isUninspectedStandIn, type LastSeenBook } from '../game/lastSeen';
import { UninspectedRow } from '../panels/UninspectedCard';
import { hwCardLines } from '../game/humanWave';
import { commissarCardLines } from '../game/commissar';
import { elrCardLines, nationalityCardLines } from '../game/nationality';
import { alliedCardLines, gurkhaHthMarkers } from '../game/gurkha';
import { t, type MessageKey } from '../i18n';

/** A counter that is not Infantry (a weapon, a vehicle): no Lax status. */
const mmcLess = (env: QueryEnv, p: Piece) => { const k = defOf(env, p).kind; return k !== 'squad' && k !== 'hs' && k !== 'crew' && k !== 'leader'; };

interface Props {
  env: QueryEnv;
  hex: HexId;
  /** Anchor in board-pane pixels (the pointer when the card opened). */
  at: { x: number; y: number };
  /** Board pane size, to keep the card on screen. */
  bounds: { w: number; h: number };
  /** The boards as placed and the view rotation, to draw the hex's own artwork (none: no picture). */
  placements?: ArtPlacement[];
  rotation?: number;
  /**
   * Interactive card: the pointer may move onto it, chits can be clicked to select them and
   * right-clicked for their own actions. Without it the card is a passive peek.
   */
  interactive?: {
    selected: Set<PieceId>;
    /** Which chits may be selected (the acting side's). */
    selectable(p: Piece): boolean;
    onToggle(id: PieceId): void;
    onChitContextMenu(p: Piece, at: { x: number; y: number }): void;
    onEnter(): void;
    onLeave(): void;
    /** Close the card (its ✕, or Esc): it stays away until the pointer moves to another hex. */
    onClose?(): void;
  };
  /** What this seat was last shown of the enemy stacks it may not inspect (full ASL A12.16). */
  lastSeen?: LastSeenBook;
}

const SPINE_NAME = ['board.stackPeek.spineNe', 'board.stackPeek.spineE', 'board.stackPeek.spineSe', 'board.stackPeek.spineSw', 'board.stackPeek.spineW', 'board.stackPeek.spineNw'] as const satisfies readonly MessageKey[];
/** A vehicle's facing, by spine direction (0 to 5): its compass abbreviation, "?" when unknown. */
const spineName = (dir: number): string => {
  const key = SPINE_NAME[dir];
  return key ? t(key) : '?';
};

/** A vehicle's vehicular MGs (SK4 7.8) and their state: pieces held by the vehicle, never drawn themselves. */
function vehicleMgStates(env: QueryEnv, p: Piece): { type: string; state: 'malfunctioned' | 'disabled' | null; fire: ReturnType<typeof fireMarker> }[] {
  if (p.tags['vca'] === undefined) return [];
  return swHeldBy(env.state, p.id).flatMap((w) => {
    const d = defOf(env, w);
    if (d.kind !== 'sw' || !d.fixed) return [];
    return [{ type: d.type, state: w.tags['mgDisabled'] ? ('disabled' as const) : w.tags['malf'] ? ('malfunctioned' as const) : null, fire: fireMarker(w) }];
  });
}

/** A weapon's fire counter as the peek names it, with its marker art. */
const WEAPON_FIRE = {
  prep: { label: 'board.stackPeek.prepFire', marker: 'FirePrep' },
  adv: { label: 'board.stackPeek.advancingFire', marker: 'FireAdv' },
  first: { label: 'board.stackPeek.firstFire', marker: 'First' },
  final: { label: 'board.stackPeek.finalFire', marker: 'Final' },
  bff: { label: 'board.stackPeek.boundingFirstFire', marker: 'FireBnd' },
} as const satisfies Record<string, { label: MessageKey; marker: string }>;
type WeaponFire = (typeof WEAPON_FIRE)[keyof typeof WEAPON_FIRE];

/**
 * Status of a counter: the marker chit that sits on it on the board (if any) and a label.
 */
type Status = { label: string; marker?: string };
/** A Labor task's kind as the peek words it, with its Location (`flame:uK4` → "the Flame in K4"). */
const LABOR_TASK = { flame: 'board.stackPeek.laborFlame', entrench: 'board.stackPeek.laborEntrench', manhandle: 'board.stackPeek.laborManhandle' } as const satisfies Record<string, MessageKey>;
type LaborTask = (typeof LABOR_TASK)[keyof typeof LABOR_TASK];

export function statusOf(env: QueryEnv, p: Piece): Status[] {
  const tags = p.tags;
  // A wreck is an eliminated vehicle (SK4 7.4): what it had as a vehicle (Motion, a malfunctioned MA or MG...) went
  // with it.
  if (tags['vca'] !== undefined && tags['wreck']) return [{ label: t('board.stackPeek.wreck') }];
  const out: Status[] = [];
  if (tags['broken']) out.push({ label: t('board.stackPeek.broken') });
  // Removed at its owner's choice at the end of the Rally Phase (SK1 3.1 g).
  if (tags['dm']) out.push({ label: tags['dmRemove'] ? t('board.stackPeek.dmRemove') : t('board.stackPeek.dm'), marker: 'dm' });
  if (tags['pinned']) out.push({ label: t('board.stackPeek.pinned'), marker: 'pin' });
  // Full ASL Disruption and Fanaticism (ASLRB A19.12, A10.8).
  if (tags['disrupted']) out.push({ label: t('board.stackPeek.disrupted'), marker: 'Disrupted' });
  // Full ASL Prisoners (ASLRB A20.5, A20.51, A20.54): what a prisoner or Unarmed unit is, and a Guard's charge.
  for (const label of prisonerLines(env, p)) out.push({ label });
  const guard = guardLine(env, p);
  if (guard) out.push({ label: guard });
  // Full ASL VP values and captures (ASLRB A26.212, A26.222, A20.1).
  for (const label of victoryLines(env, p)) out.push({ label });
  if (tags['fanatic']) out.push({ label: t('board.stackPeek.fanatic', { morale: String(env.query('unit.morale', { unit: p.id }, 0)) }), marker: 'Fanatic' });
  if (tags['cx']) out.push({ label: t('board.stackPeek.cx'), marker: cxMarker(defOf(env, p).nationality) });
  if (tags['malf']) out.push({ label: t('board.stackPeek.malfunctioned') });
  // A vehicle's own fire counter is its Main Armament's; its MGs' are listed with the vehicle's state below (SK4 7.8).
  const veh = tags['vca'] !== undefined;
  const fire = veh ? fireMarker(p) : shownFireMarker(p);
  /** A fire counter's name: a vehicle's is its Main Armament's ("MA First Fire"). */
  const fired = (label: string) => (veh ? t('board.stackPeek.weaponFire', { weapon: t('board.stackPeek.ma'), fire: label }) : label);
  // Only its SW has fired: its own FP is free until the phase ends (SK4 4.0).
  if ((fire === 'prep' || fire === 'adv') && !veh && !fireMarker(p) && !tags['ownFpForfeit'] && defOf(env, p).kind !== 'sw') out.push({ label: t('board.stackPeek.swFired'), marker: fire === 'adv' ? 'FireAdv' : 'FirePrep' });
  else if (fire === 'prep') out.push({ label: fired(t('board.stackPeek.prepFire')), marker: 'FirePrep' });
  else if (fire === 'adv') out.push({ label: fired(t('board.stackPeek.advancingFire')), marker: 'FireAdv' });
  if (fire === 'opp') out.push({ label: t('board.stackPeek.opportunityFire'), marker: 'FireBnd' });
  if (fire === 'first') out.push({ label: fired(t('board.stackPeek.firstFire')), marker: 'First' });
  if (fire === 'final') out.push({ label: fired(t('board.stackPeek.finalFire')), marker: 'Final' });
  // Full ASL: a wounded hero shows his back (no Wound counter, ASLRB A17.1); a heroic leader's is the "Wnd Heroic" (A15.21).
  if (tags['wounds']) {
    const marker = woundMarker(p);
    out.push({ label: t('board.stackPeek.wounded'), ...(marker ? { marker } : {}) });
  }
  // Full ASL Heat of Battle: heroes, heroic leaders, berserk units, a carried wounded man (ASLRB A15.2, A15.21, A15.4, A17.2).
  out.push(...hobLines(env, p));
  if (tags['ti']) out.push({ label: t('board.stackPeek.ti'), marker: 'TI' });
  // A FT or DC used this Player Turn: no other this Player Turn (ASLRB A22.3).
  if (tags['ftDcUsed'] !== undefined) out.push({ label: t('board.stackPeek.ftDcUsed') });
  // Full ASL Molotov Cocktails by special rule: its MOL Check need, and the check made this phase (ASLRB A22.6, A22.611).
  const mol = molCardLine(env, p.id);
  if (mol) out.push({ label: mol });
  // Full ASL: a Set DC, its detonator and NTC for its owner, what it is for the enemy (ASLRB A23.7, A23.72).
  const setDc = setDcCardLine(env, p);
  if (setDc) out.push({ label: setDc });
  // Full ASL: Wall Advantage over the wall hexsides (a roadblock) of its hex (ASLRB B9.32, B9.31).
  if (typeof tags['wa'] === 'string') out.push({ label: t('board.stackPeek.wallAdvantage') });
  const labor = parseLabor(tags['labor']);
  if (labor) {
    const task = (LABOR_TASK as Partial<Record<string, LaborTask>>)[labor.task.split(':')[0]!];
    const at = { drm: labor.drm, hex: hexName(env, laborLoc(labor.task)) };
    out.push({ label: task ? t(task, at) : t('board.stackPeek.laborAt', at), marker: labor.drm <= -2 ? 'Labor2' : 'Labor1' });
  }
  // Full ASL: a vehicle beneath a trench (ASLRB B27.52), or Hull Down behind a roadblock (B9.36, worked out per firer).
  if (p.loc.kind === 'hex' && defOf(env, p).kind === 'vehicle' && isEntrenched(p)) {
    const ent = entrenchmentAt(env, p.loc.hex);
    out.push({ label: t('board.stackPeek.vehicleBeneath', { entrenchment: ent ? entrenchmentName(ent) : t('board.stackPeek.trench') }), marker: 'Trench' });
  }
  // Full ASL: beneath the foxhole or trench of the hex, or on top of it (ASLRB B27.1, B27.13).
  if (p.loc.kind === 'hex' && defOf(env, p).kind !== 'vehicle') {
    const ent = entrenchmentAt(env, p.loc.hex);
    if (ent) out.push({ label: isEntrenched(p) ? t('board.stackPeek.beneath', { entrenchment: entrenchmentName(ent) }) : t('board.stackPeek.onTop', { entrenchment: entrenchmentName(ent) }) });
  }
  // A leader relieved of command by SSR (LMA5 SSR 4): why he stays pinned.
  if (typeof tags['relieved'] === 'string') out.push({ label: tags['relieved'] });
  // Halted by a card's once-per-game dr for this Game Turn: no action but routing or Close Combat.
  const halt = haltedUnits(env).get(p.id);
  if (halt) out.push({ label: t('board.stackPeek.halted', { why: String(halt) }) });
  if (tags['moved']) out.push({ label: t('board.stackPeek.moved') });
  if (tags['advanced']) out.push({ label: t('board.stackPeek.advanced') });
  // SK2 Guns.
  if (tags['intensive']) out.push({ label: t('board.stackPeek.intensiveFire') });
  if (tags['acqHex']) out.push({ label: t('board.stackPeek.acquired', { hex: hexName(env, String(tags['acqHex'])), level: String(tags['acqLevel']) }) });
  if (tags['emplaced']) out.push({ label: t('board.stackPeek.emplaced') });
  // Limited ammo the Gun has run out of (SK4 6.2 depletion).
  if (ammoOut(p).length) out.push({ label: t('board.stackPeek.outOf', { ammo: ammoOut(p).map((k) => AMMO_NAME[k]).join(', ') }) });
  if (tags['hip']) out.push({ label: t('board.stackPeek.hip') });
  if (tags['concealed']) out.push({ label: t('board.stackPeek.concealed') });
  if (tags['banzai'] !== undefined) out.push({ label: tags['banzai'] === 'charging' ? t('board.stackPeek.banzaiCharge') : t('board.stackPeek.banzaiCharged'), marker: 'Banzai' });
  // Full ASL: the Human Wave and its Range counter (ASLRB A25.23, A25.2321), Lax (A11.18), a Commissar and his +1 (A25.221).
  out.push(...hwCardLines(p));
  if (statics(env).scenario.ruleset === 'full-asl' && isLax(env, p) && !mmcLess(env, p)) out.push({ label: t('board.stackPeek.lax'), marker: 'Lax' });
  out.push(...commissarCardLines(env, p));
  // Full ASL: German and Russian distinctions the counter does not print (ASLRB A25.01, A25.11, A25.111, A25.13, A25.2).
  out.push(...nationalityCardLines(env, p), ...alliedCardLines(env, p), ...elrCardLines(env, p));
  if (tags['sewerConcealed'] === true) out.push({ label: 'Sewer concealed' });
  if (inCrest(env, p.id)) {
    const caDir = ['N', 'NE', 'SE', 'S', 'SW', 'NW'][crestCaOf(env, p.id) ?? 0];
    out.push({ label: caDir ? `Crest (${caDir})` : 'Crest' });
  }
  const prcRec = prcOf(env, p.id);
  if (prcRec) out.push({ label: `${prcRec.role === 'passenger' ? 'Passenger' : 'Rider'} aboard ${pieceLabel(env, env.state.pieces[prcRec.vehicle]!).replace(/^\S+ /, '')} (D6)` });
  if (inArmoredAssault(env, p.id)) out.push({ label: 'Armored Assault (+1 AFV TEM, no FFMO; D9.31)' });
  if (tags[LIMBERED_TAG] === true) out.push({ label: 'Limbered (C10.1)' });
  if (tags[CAPTURED_TAG] === true) out.push({ label: 'Captured (A21)' });
  if (isMounted(p)) out.push({ label: isGalloping(p) ? 'Cavalry · Gallop (14 MF; A13)' : 'Cavalry · Mounted (12 MF; A13)' });
  if (isSwimming(p)) out.push({ label: 'Swimming (-2 DRM, no TEM; B21.4)' });
  if (isClimbing(p)) out.push({ label: 'Climbing Cliff (Hazardous; B11.4)' });
  const ck = cycleKindOf(p);
  if (ck) out.push({ label: `${ck === 'motorcycle' ? 'Motorcycle' : 'Bicycle'} Mounted (D15)` });
  if (isCloaked(p)) out.push({ label: 'Cloaked (+1 MF; E1.4)' });
  if (hasNoMove(p)) out.push({ label: 'No Move (E1.21)' });
  if (hasGunflash(p)) out.push({ label: 'Gunflash (E1.8)' });
  if (onSkis(p)) out.push({ label: 'On Skis (E4)' });
  if (tags[TH_HERO_TAG] === true) out.push({ label: 'Tank-Hunter Hero (G1.42)' });
  if (tags[DARE_DEATH_TAG] === true) out.push({ label: 'Dare-Death Squad (G18.6)' });
  if (tags['caLocked']) out.push({ label: t('board.stackPeek.caLocked') });
  if (tags['hazardous']) out.push({ label: t('board.stackPeek.hazardous') });
  if (tags['manhandled']) out.push({ label: t('board.stackPeek.manhandled') });
  // A unit still in its prepared position (SSR).
  if (p.loc.kind === 'hex' && tags['prepared'] === p.loc.hex) out.push({ label: t('board.stackPeek.preparedPosition') });
  // SK3 vehicles.
  if (tags['vca'] !== undefined) {
    if (tags['motion']) out.push({ label: t('board.stackPeek.inMotion'), marker: 'Motion' });
    if (tags['movingTarget'] && !tags['motion']) out.push({ label: t('board.stackPeek.movingTarget') });
    if (tags['bog'] === 'bogged') out.push({ label: t('board.stackPeek.bogged'), marker: 'Bog' });
    if (tags['bog'] === 'mired') out.push({ label: t('board.stackPeek.mired'), marker: 'Mired' });
    if (tags['immob']) out.push({ label: t('board.stackPeek.immobilized'), marker: 'Immob' });
    if (tags['dugIn']) out.push({ label: t('board.stackPeek.dugIn') });
    if (tags['shock'] === 'shock') out.push({ label: t('board.stackPeek.shocked'), marker: 'Shock' });
    if (tags['shock'] === 'uk') out.push({ label: t('board.stackPeek.unconfirmedKill'), marker: 'UK' });
    if (tags['stun'] !== undefined) out.push({ label: stunLabel(p), marker: tags['stun'] === 'plus1' ? 'StunPlus1' : 'Stun' });
    if (tags['recall']) out.push({ label: t('board.stackPeek.recalled'), marker: 'Recall' });
    if (tags['bff']) out.push({ label: t('board.stackPeek.boundingFirstFire'), marker: 'FireBnd' });
    if (tags['lowAmmo']) out.push({ label: t('board.stackPeek.lowAmmo'), marker: 'LowAmmo' });
    if (tags['maDisabled']) out.push({ label: t('board.stackPeek.weaponDisabled', { weapon: t('board.stackPeek.ma') }), marker: 'DisMA' });
    // Its MGs' malfunctions wear MG Malfunction / Disabled markers on the vehicle (SK4 7.8).
    for (const mg of vehicleMgStates(env, p)) {
      // Which MGs have fired, and in what: SFF and Final Fire after First Fire are barred to them (ASLRB A9.3).
      const mgFire = mg.fire ? (WEAPON_FIRE as Partial<Record<string, WeaponFire>>)[mg.fire] : undefined;
      if (mgFire) out.push({ label: t('board.stackPeek.weaponFire', { weapon: mg.type, fire: t(mgFire.label) }), marker: mgFire.marker });
      if (mg.state === 'malfunctioned') out.push({ label: t('board.stackPeek.weaponMalfunctioned', { weapon: mg.type }), marker: `Malf${mg.type}` });
      if (mg.state === 'disabled') out.push({ label: t('board.stackPeek.weaponDisabled', { weapon: mg.type }), marker: `Dis${mg.type}` });
    }
    if (tags['stalled']) out.push({ label: t('board.stackPeek.stalled') });
    if (inVbm(env, p.id)) out.push({ label: 'VBM (Bypass, D2.3)' });
    if (isAbandoned(p)) out.push({ label: 'Abandoned (D5.4)' });
    if (inPlatoon(env, p.id)) out.push({ label: 'Platoon Move (D14)' });
    if (isDdScreenUp(p)) out.push({ label: 'DD Screen Up (no MA; D16)' });
    if (isRampDown(p)) out.push({ label: 'Ramp Down (G12.4)' });
    if (isBeached(p)) out.push({ label: 'Beached (G12.6)' });
    const towed = towedBy(env, p.id);
    if (towed && env.state.pieces[towed]) out.push({ label: `Towing ${pieceLabel(env, env.state.pieces[towed]!).replace(/^\S+ /, '')} (C10)` });
  }
  return out;
}

/** The status labels in one line; a lowercase stun stays out of the line's capitals (StunCase). */
function StatusLine({ st }: { st: Status[] }) {
  return (
    <span className="peek-status">
      {st.map((x, i) => (
        <Fragment key={i}>
          {i > 0 && ' · '}
          <StunCase text={x.label} />
        </Fragment>
      ))}
    </span>
  );
}

/** A vehicle's crew posture (SK4 3.3.2), shown as its own pill rather than lost among the status words. */
function crewOf(p: Piece): 'ce' | 'bu' | null {
  if (p.tags['vca'] === undefined || p.tags['wreck']) return null;
  return p.tags['ce'] ? 'ce' : 'bu';
}

function CrewPill({ crew, big }: { crew: 'ce' | 'bu'; big?: boolean }) {
  const title = crew === 'ce' ? t('board.stackPeek.ceTitle') : t('board.stackPeek.buTitle');
  return (
    <span className={`crew-pill ${crew} ${big ? 'big' : ''}`} title={title}>
      <b>{crew === 'ce' ? t('board.stackPeek.ce') : t('board.stackPeek.bu')}</b>
      {big && <span>{crew === 'ce' ? t('board.stackPeek.crewExposed') : t('board.stackPeek.buttonedUp')}</span>}
    </span>
  );
}

const TURRET_NAME = { T: 'board.stackPeek.turretFast', ST: 'board.stackPeek.turretSlow', RST: 'board.stackPeek.turretRestricted', '1MT': 'board.stackPeek.turretOneMan', NT: 'board.stackPeek.turretNone' } as const satisfies Record<VehicleDef['turret'], MessageKey>;
const SIZE_NAME = { veryLarge: 'board.stackPeek.sizeVeryLarge', large: 'board.stackPeek.sizeLarge', normal: 'board.stackPeek.sizeAverage', small: 'board.stackPeek.sizeSmall', verySmall: 'board.stackPeek.sizeVerySmall' } as const satisfies Record<VehicleDef['targetSize'], MessageKey>;

/**
 * A vehicle's counter read out line by line, so the hover card says what the counter under its
 * Motion/CE markers says (vehicles do not stack on the map, so there is room for it).
 */
function vehicleSheet(env: QueryEnv, p: Piece, d: VehicleDef): [string, string][] {
  const rows: [string, string][] = [];
  const ms = moveState(env);
  const moving = ms?.units[0] === p.id ? t('board.stackPeek.mpLeft', { left: (ms.allowance[p.id] ?? 0) - (ms.spent[p.id] ?? 0), allowance: String(ms.allowance[p.id]) }) : null;
  rows.push([
    t('board.stackPeek.rowMove'),
    [
      d.redMp ? t('board.stackPeek.mpRed', { mp: d.mp }) : t('board.stackPeek.mp', { mp: d.mp }),
      d.tracked ? t('board.stackPeek.fullyTracked') : t('board.stackPeek.armoredCar'),
      ...(d.groundPressure !== 'normal' ? [t('board.stackPeek.groundPressure', { gp: d.groundPressure })] : []),
      ...(moving ? [moving] : []),
    ].join(' · '),
  ]);
  const { hull, turret } = d.af;
  const tdiff = d.turret !== 'NT' && (turret.front !== hull.front || turret.side !== hull.side);
  rows.push([
    t('board.stackPeek.rowArmor'),
    [
      t('board.stackPeek.armorHull', { front: hull.front, side: hull.side }),
      ...(tdiff ? [t('board.stackPeek.armorTurret', { front: turret.front, side: turret.side })] : []),
      ...(d.openTopped ? [t('board.stackPeek.openTopped')] : []),
    ].join(' · '),
  ]);
  const ma = d.ma;
  if (!ma) rows.push([t('board.stackPeek.rowMa'), t('board.stackPeek.none')]);
  else if (d.maMg) rows.push([t('board.stackPeek.rowMa'), [t('board.stackPeek.maIsMg', { mg: d.maMg.mg.toUpperCase() }), ...(d.maMg.rof ? [t('board.stackPeek.rof', { rof: d.maMg.rof })] : [])].join(' · ')]);
  else {
    // Ammo with a Depletion Number is listed as Special Ammo, not as always on hand (SK4 6.2).
    const limited = new Set((ma.specialAmmo ?? []).map((a) => a.kind));
    const basic = [ma.ammo.he && !limited.has('HE') ? 'HE' : null, ma.ammo.ap && !limited.has('AP') ? 'AP' : null].filter(Boolean);
    const ammo = basic.length ? basic.join(', ') : null;
    const special = (ma.specialAmmo ?? []).map((a) => t('board.stackPeek.depletion', { ammo: AMMO_NAME[a.kind] ?? a.kind, numbers: a.steps.map((x) => x.n).join('/') }));
    const out = ammoOut(p).map((k) => AMMO_NAME[k]);
    rows.push([
      t('board.stackPeek.rowMa'),
      [`${ma.caliber}${ma.barrel ?? ''} ${ma.type}`, ma.rof ? t('board.stackPeek.rof', { rof: ma.rof }) : null, ma.lowAmmo ? t('board.stackPeek.breakdownLowAmmo', { b: ma.b ?? 12 }) : t('board.stackPeek.breakdown', { b: ma.b ?? 12 }), ammo, ...special, ma.ife ? t('board.stackPeek.ife', { ife: ma.ife }) : null, out.length ? t('board.stackPeek.outOf', { ammo: out.join(', ') }) : null]
        .filter(Boolean)
        .join(' · '),
    ]);
  }
  rows.push([t('board.stackPeek.rowTurret'), t(TURRET_NAME[d.turret])]);
  const mg = d.mg;
  /** A vehicular MG's line, with its state when it is malfunctioned or disabled. */
  const mgState = (type: string, line: string) => {
    const s = vehicleMgStates(env, p).find((x) => x.type === type)?.state;
    return s ? t('board.stackPeek.mgState', { mg: line, state: s === 'disabled' ? t('board.stackPeek.disabled') : t('board.stackPeek.malfunctioned') }) : line;
  };
  const mgs = [
    mg.bmg !== undefined ? mgState('BMG', mg.bmgFixed ? t('board.stackPeek.bmgFixed', { fp: mg.bmg }) : t('board.stackPeek.bmg', { fp: mg.bmg })) : null,
    mg.cmg !== undefined ? mgState('CMG', t('board.stackPeek.cmg', { fp: mg.cmg })) : null,
    mg.aamg !== undefined ? mgState('AAMG', t('board.stackPeek.aamg', { fp: mg.aamg })) : null,
    mg.rmg !== undefined ? mgState('RMG', mg.rmgClock !== undefined ? t('board.stackPeek.rmgClock', { fp: mg.rmg, clock: mg.rmgClock }) : t('board.stackPeek.rmg', { fp: mg.rmg })) : null,
  ].filter(Boolean);
  rows.push([t('board.stackPeek.rowMgs'), mgs.length ? mgs.join(' · ') : t('board.stackPeek.none')]);
  rows.push([t('board.stackPeek.rowTarget'), t(SIZE_NAME[d.targetSize])]);
  rows.push([t('board.stackPeek.rowCrew'), [t('board.stackPeek.crewMorale', { morale: d.crewMorale }), t('board.stackPeek.ceDrm', { drm: d.ceDrm }), ...(d.smoke?.length ? [t('board.stackPeek.smokeDispensers', { dispensers: d.smoke.map(smokeDispenserLabel).join(', ') })] : [])].join(' · ')]);
  return rows;
}

/** A vehicular MG piece: part of its vehicle, not a counter of its own. */
const isFixedMg = (d: { kind: string; fixed?: boolean }) => d.kind === 'sw' && !!d.fixed;

/** A road or similar feature of a hex, in words: `road:dirt` is a dirt road. */
const FEATURE_NAME = { 'road:dirt': 'board.stackPeek.dirtRoad', 'road:paved': 'board.stackPeek.pavedRoad', 'road:offboard': 'board.stackPeek.road', 'woods-road': 'board.stackPeek.woodsRoad', 'orchard-road': 'board.stackPeek.orchardRoad', path: 'board.stackPeek.path' } as const satisfies Record<string, MessageKey>;
type FeatureName = (typeof FEATURE_NAME)[keyof typeof FEATURE_NAME];

/**
 * The ground under the stack: the terrain as the rules see it (grain out of season is Open
 * Ground), its TEM, the level on a hill, and any road through it.
 */
function groundOf(env: QueryEnv, hex: HexId): string {
  const map = (env.statics as { map: { hex(id: HexId): { elevation?: number; features: string[] } | undefined } }).map;
  const ter = terrainOf(env, hex);
  const h = map.hex(hex);
  const parts = [ter.name, t('board.stackPeek.tem', { tem: `${ter.tem > 0 ? '+' : ''}${ter.tem}` })];
  if (h?.elevation) parts.push(t('board.stackPeek.level', { level: h.elevation }));
  for (const f of h?.features ?? []) {
    const name = (FEATURE_NAME as Partial<Record<string, FeatureName>>)[f];
    parts.push(name ? t(name) : f.replace(':', ' '));
  }
  // Full ASL rubble (ASLRB B24): what it was, and the three MF.
  const rb = rubbleAt(env, hex);
  if (rb) parts.push(rb.from === 0 ? t('board.stackPeek.rubbleGround') : t('board.stackPeek.rubbleLevel', { level: rb.from }));
  return parts.join(' · ');
}

/** Fire in the hex's Locations (full ASL B25): the Blaze and what it means, or the Flames and their numbers. */
function fireLines(env: QueryEnv, hex: HexId): string[] {
  const out: string[] = [];
  const wind = windOf(env);
  for (const loc of locationsOf(env, hex)) {
    const f = fireAt(env, loc);
    if (!f) continue;
    const where = (what: string) => (loc === hex ? what : t('board.stackPeek.atLevel', { what, level: loc.split(':')[1]! }));
    const n = fireNumbers(env, loc);
    if (f.blaze) out.push(t('board.stackPeek.blazeLine', { blaze: where(t('board.stackPeek.blaze')), height: wind.force === 'heavy' ? t('board.stackPeek.smokeNoLevel') : t('board.stackPeek.smokeLevels', { n: wind.force === 'breeze' ? 2 : 4 }) }));
    else if (f.flames.length) {
      const flames = [where(t('board.stackPeek.flames', { count: f.flames.length })), ...(f.flames.some((x) => x.hampered) ? [t('board.stackPeek.hampered')] : [])].join(' · ');
      out.push(t('board.stackPeek.flameLine', { flames, spread: String(n?.spread ?? '?') }));
    }
  }
  return out;
}

/** The fortification counters in a hex this viewer may see (full ASL A12.33, B26–B30), as the peek lists them. */
function fortLines(env: QueryEnv, hex: HexId): { marker: string; label: string; hidden: boolean }[] {
  // A roadblock is a stone wall on its hexside (ASLRB B29.2–B29.4): the card of either hex, and of a hex its extension
  // runs into, says so.
  const obstacles = roadblockObstacles(env);
  const wallOf = (id: string) => obstacles.find((o) => o.id === id);
  const wallText = (id: string) => {
    const o = wallOf(id);
    if (!o) return '';
    const wall = { a: hexName(env, o.a), b: hexName(env, o.b), hexes: o.extension.map((e) => hexName(env, e.hex)).join(', ') };
    return ` · ${o.extension.length ? t('board.stackPeek.stoneWallExtends', wall) : t('board.stackPeek.stoneWall', wall)}`;
  };
  const across = fortCounters(env)
    .filter((c) => c.kind === 'roadblock' && c.hex !== hex && (wallOf(c.id)?.b === hex || wallOf(c.id)?.extension.some((e) => e.hex === hex)))
    .map((c) => ({ marker: fortMarker(c), label: `${fortKindName(c)}${wallText(c.id)}`, hidden: !!c.hidden && !c.revealed }));
  return fortCounters(env)
    .filter((c) => c.hex === hex)
    .map((c) => {
      const what = fortKindName(c);
      const extra =
        c.kind === 'foxhole' ? ` · ${t('board.stackPeek.foxholeRoom', { count: c.capacity ?? 1 })}`
        : c.kind === 'trench' || c.kind === 'ditch' ? ` · ${t('board.stackPeek.trenchRoom')}`
        : c.kind === 'pillbox' ? ` · ${t('board.stackPeek.pillboxRoom', { count: c.pillbox?.capacity ?? 1, ca: String(c.pillbox?.ca), nca: String(c.pillbox?.nca) })}${pillboxNotes(env, c)}`
        : c.kind === 'roadblock' ? wallText(c.id)
        : c.kind === 'mines' && !c.mines?.ap && !c.mines?.at && !c.mines?.dummy ? ` · ${t('board.stackPeek.strengthUnknown')}` : '';
      const status = c.hidden && !c.revealed ? ` · ${c.kind === 'mines' ? t('board.stackPeek.recorded') : t('board.stackPeek.hidden')}` : c.revealed ? ` · ${t('board.stackPeek.revealed')}` : '';
      return { marker: fortMarker(c), label: `${what}${extra}${status}`, hidden: !!c.hidden && !c.revealed };
    })
    .concat(across);
}

/** Full ASL Fire Lanes in this hex, which attack after its normal Residual FP, in the order their owner picks where two or more cross (ASLRB A9.22, A9.222). */
const laneLines = (env: QueryEnv, hex: HexId) =>
  lanePeekLines(env, hex, (id) => (env.state.pieces[id] ? pieceLabel(env, env.state.pieces[id]!).replace(/^\S+ /, '') : id), (h) => hexName(env, h));

/**
 * What else the card says of a pillbox (full ASL): a bunker (B30.8); occupied, its contents not inspectable (B30.7) or Known
 * once an attack came from within; who Controls it (B30.91), and that the hex's Control needs it (A26.132).
 */
function pillboxNotes(env: QueryEnv, c: { hex: HexId; side: string; occupied?: true; known?: true }): string {
  const out: string[] = [];
  if (bunkerTrenches(env, c.hex).length) out.push(t('board.stackPeek.bunker'));
  if (c.occupied) out.push(t('board.stackPeek.occupied'));
  else if (c.known) out.push(t('board.stackPeek.contentsKnown'));
  const ctl = controlState(env).locations?.[pillboxLoc(c.hex)];
  const name = (side: string) => (env.statics as Statics).scenario.sides.find((x) => x.side === side)?.name ?? side;
  if (ctl) out.push(t('board.stackPeek.pillboxControl', { side: name(ctl) }));
  return out.length ? ` · ${out.join(' · ')}` : '';
}

/** Markers on the hex itself (Smoke, CC, Melee, Residual FP, Acquired Target counters). */
function locationMarkers(env: QueryEnv, hex: HexId): { marker: string; label: string; tint?: string }[] {
  const m = env.state.hexMarkers[hex] ?? {};
  const out: { marker: string; label: string; tint?: string }[] = [];
  // One Acquired Target counter per Gun, in that Gun's colour (as the board draws them).
  for (const a of acquisitionsAt(env, hex)) {
    const letter = gunIdent(env, a.gun);
    const acq = { level: a.level, gun: String(letter), unit: pieceLabel(env, a.gun) };
    out.push({ marker: a.level === 2 ? 'acq2wh' : 'acq1wh', label: a.type === 'ATT' ? t('board.stackPeek.acquiredByArea', acq) : t('board.stackPeek.acquiredBy', acq), ...(letter ? { tint: identCss(letter) } : {}) });
  }
  const grenades = smokeGrenades(m);
  for (let i = 0; i < grenades; i++) out.push({ marker: 'Smk12', label: grenades > 1 ? t('board.stackPeek.smokeInAll', { smoke: t('game.smoke.smokeGrenade'), drm: smokeDrm(env, hex) }) : t('game.smoke.smokeGrenade') });
  const s58 = smoke58Chits(m);
  const hasWp58 = s58.some((c) => c.marker === 'WP1' || c.marker === 'WP2');
  const wps = hasWp58 ? [] : wpAt(env, hex).map((w) => (w.dispersed ? { marker: 'WP1', label: t('game.smoke.dispersedWp') } : { marker: 'WP2', label: t('game.smoke.wp') }));
  const several = grenades + s58.length + wps.length > 1;
  for (const c of [...s58, ...wps]) out.push(several ? { ...c, label: t('board.stackPeek.smokeInAll', { smoke: c.label, drm: smokeDrm(env, hex) }) } : c);
  // Full ASL: a Gurkha Hand-to-Hand CC shows the H-t-H CC and H-t-H Melee counters (ASLRB A25.43, J2.31).
  const hth = gurkhaHthMarkers(m);
  if (m['cc']) out.push(hth ? { marker: 'H2HCC', label: t('board.stackPeek.hthCc') } : { marker: 'CC', label: t('board.stackPeek.closeCombat') });
  if (m['melee']) out.push(hth ? { marker: 'H2H', label: t('board.stackPeek.hthMelee') } : { marker: 'Melee', label: t('board.stackPeek.melee') });
  const rfp = m['residualFp'] as number | undefined;
  if (rfp) out.push({ marker: `RFP${String(Math.min(12, rfp)).padStart(2, '0')}`, label: t('board.stackPeek.residualFp', { fp: rfp }) });
  return out.filter((x) => markerImage(x.marker));
}

/** Everything in a hex, each side read from the top of its stack down (as the board stacks it), each with its SW (held: bottom up), loose SW last. */
/** The owner's own "?" counter (full ASL A12.11): how many "?" its stack has, and how many are Dummies. */
function czLabel(env: QueryEnv, p: Piece): string {
  if (p.loc.kind !== 'hex') return '"?"';
  const loc = locKey(p.loc);
  const n = czAt(env, loc, p.side).length;
  const real = realConcealedAt(env, loc, p.side).length;
  const dummies = real ? n - 1 : n;
  const cz = dummies ? t('board.stackPeek.czDummies', { n, count: dummies }) : t('board.stackPeek.cz', { n });
  return `${real ? t('board.stackPeek.czOver', { cz, count: real }) : t('board.stackPeek.czDummyStack', { cz })}${ownCzNote(env, loc, p.side)}`;
}

export function stackIn(env: QueryEnv, hex: HexId): { piece: Piece; held: Piece[] }[] {
  const s = env.state;
  const here = Object.values(s.pieces).filter((p) => (p.loc.kind === 'hex' || p.loc.kind === 'offboard') && p.loc.hex === hex);
  const people = here.filter((p) => !isWeaponDef(defOf(env, p)));
  return [...new Set(people.map((p) => p.side))]
    .sort()
    // A stack this seat may not inspect (full ASL A12.16): what lies beneath the top counter reads last.
    .flatMap((side) => {
      const top = stackOrder(env, people.filter((p) => p.side === side)).reverse();
      return [...top.filter((p) => !isUninspectedStandIn(p)), ...top.filter(isUninspectedStandIn)];
    })
    // Full ASL: a Guard's prisoners directly above it (ASLRB A20.5).
    .flatMap((p) => [...Object.values(s.pieces).filter((x) => x.loc.kind === 'guarded' && x.loc.by === p.id).sort((a, b) => (a.id < b.id ? -1 : 1)), p])
    .map((piece) => ({ piece, held: swHeldBy(s, piece.id).filter((w) => !isFixedMg(defOf(env, w))).sort((a, b) => Number(defOf(env, b).kind === 'gun') - Number(defOf(env, a).kind === 'gun')) }))
    .concat(here.filter((p) => isWeaponDef(defOf(env, p))).map((piece) => ({ piece, held: [] })));
}

/** Whether the card has anything to list in a hex (a counter, or a fortification this viewer may see): without, it is not drawn. */
export function hasPeek(env: QueryEnv, hex: HexId): boolean {
  return stackIn(env, hex).length > 0 || fortLines(env, hex).length > 0 || laneLines(env, hex).length > 0 || obaMarkersAt(env, hex).length > 0;
}

/** The building level a counter stands on (full ASL; 0 at ground level and off the map). */
const levelOfPiece = (p: Piece): number => (p.loc.kind === 'hex' ? (p.loc.level ?? 0) : 0);

/** Card listing every counter in a hex; interactive, chits can be picked from it. */
export function StackPeek({ env, hex, at, bounds, placements, rotation, interactive, lastSeen }: Props) {
  // The card's drawn height, so a tall card (a vehicle's) is kept on screen; estimated until measured.
  const card = useRef<HTMLDivElement>(null);
  const [drawnH, setDrawnH] = useState<number | null>(null);
  useLayoutEffect(() => {
    const h = card.current?.offsetHeight ?? null;
    if (h !== drawnH) setDrawnH(h);
  });
  const stack = stackIn(env, hex);
  const forts = fortLines(env, hex);
  const lanes = laneLines(env, hex);
  const obaMarks = obaMarkersAt(env, hex);
  // As `hasPeek`: nothing to list, no card.
  if (stack.length === 0 && forts.length === 0 && lanes.length === 0 && obaMarks.length === 0) return null;
  // A pillbox is a Location of its own (B30.1): its units are listed under their own heading, above the ground's.
  const inPillbox = (p: Piece) => p.loc.kind === 'hex' && p.loc.sub === 'pb';
  const pillboxUnits = stack.filter((e) => inPillbox(e.piece));
  // A Rooftop Location (B23.8): listed above the building's upper levels.
  const onRoof = (p: Piece) => p.loc.kind === 'hex' && p.loc.sub === 'roof';
  const roofUnits = stack.filter((e) => onRoof(e.piece));
  // A Sewer Location is subterranean (B8.2): its units are listed under their own heading, below the ground's.
  const inSewer = (p: Piece) => p.loc.kind === 'hex' && p.loc.sub === 'sewer';
  const sewerUnits = stack.filter((e) => inSewer(e.piece));
  const sewerRec = sewerUnits.length > 0 ? sewerState(env).stacks[sewerLoc(hex)] : undefined;
  const sewerTags = [
    sewerRec?.lost ? 'Lost' : null,
    sewerRec?.emergence === 'discovered' ? 'Discovered' : sewerRec?.emergence === 'emerge' ? 'May Emerge' : sewerRec?.emergence === 'stay' ? 'Stay' : null,
  ].filter(Boolean);
  const sewerHeading = sewerTags.length ? `Sewer (${sewerTags.join(', ')})` : 'Sewer';
  const aboveUnits = stack.filter((e) => !inPillbox(e.piece) && !onRoof(e.piece) && !inSewer(e.piece));
  const aboveLevels = [...new Set(aboveUnits.map((e) => levelOfPiece(e.piece)))].sort((a, b) => b - a);
  // A concealed enemy stack is its "?" and the counters beneath it (SK4 8.3: the height of a stack is plain to see). In full
  // ASL the stand-in's count is the stack's whole height, "?" included (ASLRB A12.11), and the "?" row already counts once.
  const czFull = (env.statics as Statics).scenario.ruleset === 'full-asl';
  const beneath = (p: Piece) => blanksBeneath(p, czFull);
  const rows = stack.reduce((n, e) => n + 1 + e.held.length, 0);
  // A stack this seat may not inspect (ASLRB A12.16) has a stand-in row that is no counter of its own: only the counters
  // beneath the top one, which `beneath` already counts (as the map's pile draws them).
  const total = rows + stack.reduce((n, e) => n + beneath(e.piece) - (isUninspectedStandIn(e.piece) ? 1 : 0), 0);
  // A lone vehicle on the map gets the big card: its counter unmarked, and its values read out.
  const vehicles = stack.filter((e) => defOf(env, e.piece).kind === 'vehicle');
  const big = vehicles.length === 1 && vehicles[0]!.piece.loc.kind === 'hex' && !vehicles[0]!.piece.tags['wreck'] ? vehicles[0]!.piece.id : null;
  const W = big ? 340 : 240;
  const H = drawnH ?? 44 + rows * 46 + (big ? 300 : 0) + (interactive ? 22 : 0);
  // Just beside the pointer (close enough to slide onto), flipped to stay inside the pane.
  const GAP = 10;
  const left = at.x + GAP + W > bounds.w ? Math.max(4, at.x - GAP - W) : at.x + GAP;
  const top = Math.max(4, Math.min(at.y - 12, bounds.h - H - 4));
  const row = (p: Piece, nested: boolean) => {
    const d = defOf(env, p);
    // A prisoner shows its prisoner face (the back of the white Unarmed counter; ASLRB A20.5).
    const prisoner = p.loc.kind === 'guarded' || p.tags['prisoner'] === true;
    const flipped = p.tags['broken'] === true || (p.tags['malf'] === true && d.kind !== 'vehicle') || p.tags['wreck'] === true || prisoner || woundedHeroFace(p) || p.tags['dcSet'] === true;
    // An enemy's concealed stack (SK4 8.3.2) is one "?" counter, nothing beneath it to list.
    const nat = d.kind === 'unknown' ? ((env.statics as Statics).scenario.sides.find((x) => x.side === p.side)?.nationality ?? d.nationality) : d.nationality;
    const img = d.kind === 'unknown' ? markerImage(`${qmarkArt(p, (env.statics as Statics).scenario.ruleset === 'full-asl')}-${nat}`) : prisoner && d.kind === 'leader' ? markerImage('PrisL') : counterImage(p.defId, flipped);
    const under = p.tags['counters'];
    const fullAsl = (env.statics as Statics).scenario.ruleset === 'full-asl';
    const st =
      isCz(p)
        ? [{ label: czLabel(env, p) }]
        : d.kind === 'unknown'
          ? [{ label: fullAsl ? `${typeof under === 'number' ? t('board.stackPeek.concealedHigh', { count: under }) : t('board.stackPeek.concealedQ')}${standInNote(p)}` : typeof under === 'number' ? t('board.stackPeek.concealedOver', { count: under }) : t('board.stackPeek.concealedOne') }]
          : statusOf(env, p);
    const crew = d.kind === 'vehicle' ? crewOf(p) : null;
    if (d.kind === 'vehicle' && p.tags['vca'] !== undefined && !p.tags['wreck']) {
      const vca = spineName(Number(p.tags['vca']));
      const turned = d.turret !== 'NT' && p.tags['ca'] !== undefined && p.tags['ca'] !== p.tags['vca'];
      st.unshift({ label: turned ? t('board.stackPeek.facesTurret', { hull: vca, turret: spineName(Number(p.tags['ca'])) }) : t('board.stackPeek.faces', { hull: vca }) });
    }
    // A Gun a SMC holds (A21.13) lies above him (A4.43), where another unit's Gun would be: the card names its holder.
    const gunHolder = d.kind === 'gun' && p.loc.kind === 'held' ? env.state.pieces[p.loc.by] : undefined;
    if (gunHolder && smc(env, gunHolder)) st.unshift({ label: `held by ${pieceLabel(env, gunHolder)} (A21.13)` });
    if (p.loc.kind === 'hex' && p.loc.pos?.ent) st.unshift({ label: p.loc.pos.ent === 'ditch' ? t('board.stackPeek.inAtDitch') : t('board.stackPeek.inThe', { entrenchment: p.loc.pos.ent }) });
    if (p.loc.kind === 'hex' && p.loc.pos?.wire) st.unshift({ label: p.loc.pos.wire === 'on' ? t('board.stackPeek.onWire') : t('board.stackPeek.beneathWire') });
    // Full ASL: the minefield attacks this unit of the moving stack has just come through (ASLRB B28.41).
    for (const m of lastMineAttacks(env).filter((x) => x.units.includes(p.id))) st.unshift({ label: m.way === 'exit' ? t('board.stackPeek.minefieldLeaving', { hex: hexName(env, m.hex) }) : t('board.stackPeek.minefieldEntering', { hex: hexName(env, m.hex) }) });
    const can = !!interactive && interactive.selectable(p);
    const sel = !!interactive && interactive.selected.has(p.id);
    const sheet = p.id === big && d.kind === 'vehicle' ? vehicleSheet(env, p, d) : null;
    const body = isUninspectedStandIn(p) ? (
      <UninspectedRow env={env} standIn={p} book={lastSeen} />
    ) : sheet ? (
      <>
        <span className="peek-veh">
          {img ? <img className="peek-veh-img" src={img} alt="" width={112} height={112} draggable={false} /> : <span className="noimg" />}
          <span className="peek-name">
            <span className="peek-veh-name">{pieceLabel(env, p)}</span>
            {crew && <CrewPill crew={crew} big />}
            {st.length > 0 && <StatusLine st={st} />}
            {st.some((x) => x.marker && markerImage(x.marker)) && (
              <span className="peek-markers">
                {st
                  .filter((x) => x.marker && markerImage(x.marker))
                  .map((x) => (
                    <img key={x.marker} src={markerImage(x.marker!)!} alt={x.label} title={x.label} width={26} height={26} draggable={false} />
                  ))}
              </span>
            )}
          </span>
          {sel && <span className="peek-check">✓</span>}
        </span>
        <span className="peek-sheet">
          {sheet.map(([k, v]) => (
            <span key={k} className="peek-sheet-row">
              <span className="k">{k}</span>
              <span className="v">{v}</span>
            </span>
          ))}
        </span>
      </>
    ) : (
      <>
        {img ? <CounterPortrait env={env} piece={p} src={img} /> : <span className="noimg" />}
        <span className="peek-name">
          <span>
            {crew && <CrewPill crew={crew} />}
            {pieceLabel(env, p)}{defOf(env, p).kind === 'gun' ? ` · ${t('board.stackPeek.gun', { ident: String(gunIdent(env, p)) })}` : ''}
          </span>
          {st.length > 0 && <StatusLine st={st} />}
        </span>
        {st.some((x) => x.marker) && (
          <span className="peek-markers">
            {st
              .filter((x) => x.marker && markerImage(x.marker))
              .map((x) => (
                <img key={x.marker} src={markerImage(x.marker!)!} alt={x.label} title={x.label} width={26} height={26} draggable={false} />
              ))}
          </span>
        )}
        {sel && <span className="peek-check">✓</span>}
      </>
    );
    const cls = `peek-row ${nested ? 'nested' : ''} ${sheet ? 'big' : ''} side-${p.side}`;
    if (!interactive) return <li key={p.id} className={cls}>{body}</li>;
    return (
      <li key={p.id} className={`${cls} ${can ? 'can' : 'foreign'} ${sel ? 'sel' : ''}`}>
        <button
          type="button"
          onClick={() => can && interactive.onToggle(p.id)}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const pane = (e.currentTarget.closest('.board-pane') as HTMLElement | null)?.getBoundingClientRect();
            interactive.onChitContextMenu(p, { x: e.clientX - (pane?.left ?? 0), y: e.clientY - (pane?.top ?? 0) });
          }}
          title={can ? (sel ? t('board.stackPeek.deselectTitle') : t('board.stackPeek.selectTitle')) : t('board.stackPeek.detailsTitle')}
        >
          {body}
        </button>
      </li>
    );
  };
  return (
    <div
      ref={card}
      className={`stack-peek ${interactive ? 'interactive' : ''}`}
      style={{ left, top, width: W }}
      onClick={(e) => e.stopPropagation()}
      onPointerEnter={interactive?.onEnter}
      onPointerLeave={interactive?.onLeave}
    >
      {interactive?.onClose && (
        <button className="peek-close ghost" onClick={interactive.onClose} aria-label={t('board.stackPeek.close')} title={t('board.stackPeek.closeTitle')}>
          ✕
        </button>
      )}
      <div className="peek-top">
        {placements && <HexArt env={env} hex={hex} placements={placements} rotation={rotation ?? 0} />}
        <div className="peek-top-text">
          <div className="peek-head">
            <b>{hexName(env, hex)}</b>
            <span className="peek-markers">
              {locationMarkers(env, hex).map((m, i) => (
                <span key={`${m.marker}-${i}`} className="peek-marker" title={m.label} style={m.tint ? { backgroundColor: m.tint, WebkitMaskImage: `url(${markerImage(m.marker)!})`, maskImage: `url(${markerImage(m.marker)!})`, WebkitMaskSize: '100% 100%', maskSize: '100% 100%' } : undefined}>
                  <img src={markerImage(m.marker)!} alt={m.label} width={26} height={26} draggable={false} style={m.tint ? { mixBlendMode: 'multiply' } : undefined} />
                </span>
              ))}
            </span>
            <span className="muted">{t('board.stackPeek.counters', { count: total })}</span>
          </div>
          <div className="peek-ground">{groundOf(env, hex)}</div>
          {controlLine(env, hex) && <div className="peek-ground peek-control">{controlLine(env, hex)}</div>}
          {fireLines(env, hex).map((l) => (
            <div key={l} className="peek-fire">{l}</div>
          ))}
          {forts.map((f, i) => (
            <div key={`f${i}`} className={`peek-fort ${f.hidden ? 'hidden' : ''}`}>
              <img src={markerImage(f.marker) ?? ''} alt="" width={22} height={22} draggable={false} /> {f.label}
            </div>
          ))}
        </div>
      </div>
      {lanes.map((l, i) => (
        // The card's full width: a lane's line names its FP, source and order of attack.
        <div key={`l${i}`} className="peek-fort peek-lane">
          <span className="peek-fl" aria-hidden="true">{t('board.stackPeek.fireLane', { id: l.id })}</span> {l.text}
        </div>
      ))}
      {/* Top down, as on the board: a unit's weapons lie on top of it (SW over Gun), so they read first. */}
      {/* Full ASL: a building hex holding more than one Location is listed by Location, the highest first (ASLRB A2.8). */}
      <ul>
        {pillboxUnits.length > 0 && [
          <li key="pb" className="peek-loc loc-head upper">
            {t('board.stackPeek.pillbox')}
          </li>,
          ...pillboxUnits.map((e) => [...[...e.held].reverse().map((h) => row(h, true)), row(e.piece, false)]),
          ...(aboveUnits.length > 0
            ? [
                <li key="pb-ground" className="peek-loc loc-head ground">
                  {t('board.stackPeek.outsidePillbox')}
                </li>,
              ]
            : []),
        ]}
        {obaMarks.map((o) => (
          <li key={`oba-${o.moduleId}`} className="peek-loc loc-head upper">
            ✸ {o.label}
          </li>
        ))}
        {roofUnits.length > 0 && [
          <li key="roof" className="peek-loc loc-head upper">
            Rooftop
          </li>,
          ...roofUnits.map((e) => [...[...e.held].reverse().map((h) => row(h, true)), row(e.piece, false)]),
        ]}
        {aboveLevels.length < 2
          ? aboveUnits.map((e) => [...[...e.held].reverse().map((h) => row(h, true)), row(e.piece, false)])
          : aboveLevels.map((lv) => [
              <li key={`lv${lv}`} className={`peek-loc loc-head ${lv ? 'upper' : 'ground'}`}>
                {lv ? <img src={markerImage(`Lev${lv}`) ?? ''} alt="" width={18} height={18} draggable={false} /> : null}
                {lv ? t('board.stackPeek.levelHead', { level: lv }) : t('board.stackPeek.groundLevel')}
              </li>,
              ...aboveUnits.filter((e) => levelOfPiece(e.piece) === lv).map((e) => [...[...e.held].reverse().map((h) => row(h, true)), row(e.piece, false)]),
            ])}
        {sewerUnits.length > 0 && [
          <li key="sewer" className="peek-loc loc-head ground">
            {sewerHeading}
          </li>,
          ...sewerUnits.map((e) => [...[...e.held].reverse().map((h) => row(h, true)), row(e.piece, false)]),
        ]}
      </ul>
      {interactive && (stack.some((e) => interactive.selectable(e.piece)) || interactive.onClose) && (
        <div className="peek-hint">{[stack.some((e) => interactive.selectable(e.piece)) && t('board.stackPeek.hintSelect'), interactive.onClose && t('board.stackPeek.hintEsc')].filter(Boolean).join(' · ')}</div>
      )}
    </div>
  );
}
