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

const SPINE_NAME = ['NE', 'E', 'SE', 'SW', 'W', 'NW'];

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
const WEAPON_FIRE: Record<string, { label: string; marker: string }> = {
  prep: { label: 'Prep Fire', marker: 'FirePrep' },
  adv: { label: 'Advancing Fire', marker: 'FireAdv' },
  first: { label: 'First Fire', marker: 'First' },
  final: { label: 'Final Fire', marker: 'Final' },
  bff: { label: 'Bounding First Fire', marker: 'FireBnd' },
};

/**
 * Status of a counter: the marker chit that sits on it on the board (if any) and a label.
 */
type Status = { label: string; marker?: string };
/** A Labor task's kind as the peek words it, before its Location (`flame:uK4` → "the Flame in K4"). */
const LABOR_TASK: Record<string, string> = { flame: 'the Flame in ', entrench: 'entrenching in ', manhandle: 'pushing the Gun out of ' };

export function statusOf(env: QueryEnv, p: Piece): Status[] {
  const t = p.tags;
  // A wreck is an eliminated vehicle (SK4 7.4): what it had as a vehicle (Motion, a malfunctioned MA or MG...) went
  // with it.
  if (t['vca'] !== undefined && t['wreck']) return [{ label: 'wreck' }];
  const out: Status[] = [];
  if (t['broken']) out.push({ label: 'broken' });
  // Removed at its owner's choice at the end of the Rally Phase (SK1 3.1 g).
  if (t['dm']) out.push({ label: t['dmRemove'] ? 'DM (comes off at the end of the Rally Phase)' : 'DM', marker: 'dm' });
  if (t['pinned']) out.push({ label: 'pinned', marker: 'pin' });
  // Full ASL Disruption and Fanaticism (ASLRB A19.12, A10.8).
  if (t['disrupted']) out.push({ label: 'Disrupted: no Self-Rally; surrenders to an ADJACENT Good Order enemy (ASLRB A19.12)', marker: 'Disrupted' });
  // Full ASL Prisoners (ASLRB A20.5, A20.51, A20.54): what a prisoner or Unarmed unit is, and a Guard's charge.
  for (const label of prisonerLines(env, p)) out.push({ label });
  const guard = guardLine(env, p);
  if (guard) out.push({ label: guard });
  // Full ASL VP values and captures (ASLRB A26.212, A26.222, A20.1).
  for (const label of victoryLines(env, p)) out.push({ label });
  if (t['fanatic']) out.push({ label: `Fanatic: Morale +1 (${env.query('unit.morale', { unit: p.id }, 0)}), no Cowering or PAATC (ASLRB A10.8)`, marker: 'Fanatic' });
  if (t['cx']) out.push({ label: 'CX', marker: cxMarker(defOf(env, p).nationality) });
  if (t['malf']) out.push({ label: 'malfunctioned' });
  // A vehicle's own fire counter is its Main Armament's; its MGs' are listed with the vehicle's state below (SK4 7.8).
  const veh = t['vca'] !== undefined;
  const fire = veh ? fireMarker(p) : shownFireMarker(p);
  const ma = veh ? 'MA ' : '';
  // Only its SW has fired: its own FP is free until the phase ends (SK4 4.0).
  if ((fire === 'prep' || fire === 'adv') && !veh && !fireMarker(p) && !t['ownFpForfeit'] && defOf(env, p).kind !== 'sw') out.push({ label: 'SW fired; own FP may still fire', marker: fire === 'adv' ? 'FireAdv' : 'FirePrep' });
  else if (fire === 'prep') out.push({ label: `${ma}Prep Fire`, marker: 'FirePrep' });
  else if (fire === 'adv') out.push({ label: `${ma}Advancing Fire`, marker: 'FireAdv' });
  if (fire === 'opp') out.push({ label: 'Opportunity Fire: no Prep Fire or movement; fires in the AFPh at full FP (ASLRB A7.25)', marker: 'FireBnd' });
  if (fire === 'first') out.push({ label: `${ma}First Fire`, marker: 'First' });
  if (fire === 'final') out.push({ label: `${ma}Final Fire`, marker: 'Final' });
  // Full ASL: a wounded hero shows his back (no Wound counter, ASLRB A17.1); a heroic leader's is the "Wnd Heroic" (A15.21).
  if (t['wounds']) {
    const marker = woundMarker(p);
    out.push({ label: 'wounded', ...(marker ? { marker } : {}) });
  }
  // Full ASL Heat of Battle: heroes, heroic leaders, berserk units, a carried wounded man (ASLRB A15.2, A15.21, A15.4, A17.2).
  out.push(...hobLines(env, p));
  if (t['ti']) out.push({ label: 'TI: no fire, movement or advance this Player Turn; CC +1/-1 (ASLRB A4.8)', marker: 'TI' });
  // A FT or DC used this Player Turn: no other this Player Turn (ASLRB A22.3).
  if (t['ftDcUsed'] !== undefined) out.push({ label: 'used its FT/DC this Player Turn: no other FT or DC until the next (ASLRB A22.3)' });
  // Full ASL Molotov Cocktails by special rule: its MOL Check need, and the check made this phase (ASLRB A22.6, A22.611).
  const mol = molCardLine(env, p.id);
  if (mol) out.push({ label: mol });
  // Full ASL: a Set DC, its detonator and NTC for its owner, what it is for the enemy (ASLRB A23.7, A23.72).
  const setDc = setDcCardLine(env, p);
  if (setDc) out.push({ label: setDc });
  // Full ASL: Wall Advantage over the wall hexsides (a roadblock) of its hex (ASLRB B9.32, B9.31).
  if (typeof t['wa'] === 'string') out.push({ label: 'Wall Advantage: the wall TEM vs fire across its hexside, no in-hex TEM; denies it to the enemy across (ASLRB B9.31, B9.321)' });
  const labor = parseLabor(t['labor']);
  if (labor) out.push({ label: `Labor ${labor.drm} on the next attempt at ${LABOR_TASK[labor.task.split(':')[0]!] ?? ''}${hexName(env, laborLoc(labor.task))} (ASLRB B24.8)`, marker: labor.drm <= -2 ? 'Labor2' : 'Labor1' });
  // Full ASL: a vehicle beneath a trench (ASLRB B27.52), or Hull Down behind a roadblock (B9.36, worked out per firer).
  if (p.loc.kind === 'hex' && defOf(env, p).kind === 'vehicle' && isEntrenched(p)) {
    const ent = entrenchmentAt(env, p.loc.hex);
    out.push({ label: `beneath the ${ent ? entrenchmentName(ent) : 'trench'}: Hull Down to Direct Fire ordnance (only a turret hit counts), no Start MP, VCA change or Motion; the trench +2 vs Indirect Fire (ASLRB B27.52, D4.2)`, marker: 'Trench' });
  }
  // Full ASL: beneath the foxhole or trench of the hex, or on top of it (ASLRB B27.1, B27.13).
  if (p.loc.kind === 'hex' && defOf(env, p).kind !== 'vehicle') {
    const ent = entrenchmentAt(env, p.loc.hex);
    if (ent) out.push({ label: isEntrenched(p) ? `beneath the ${entrenchmentName(ent)}: +2 TEM, no FFMO (ASLRB B27.3)` : `on top of the ${entrenchmentName(ent)}: the hex TEM (ASLRB B27.1)` });
  }
  // A leader relieved of command by SSR (LMA5 SSR 4): why he stays pinned.
  if (typeof t['relieved'] === 'string') out.push({ label: t['relieved'] });
  // Halted by a card's once-per-game dr for this Game Turn: no action but routing or Close Combat.
  const halt = haltedUnits(env).get(p.id);
  if (halt) out.push({ label: `Halted (${halt}): no action this Game Turn but routing or Close Combat` });
  if (t['moved']) out.push({ label: 'moved' });
  if (t['advanced']) out.push({ label: 'advanced' });
  // SK2 Guns.
  if (t['intensive']) out.push({ label: 'Intensive Fire' });
  if (t['acqHex']) out.push({ label: `has acquired ${hexName(env, String(t['acqHex']))} (-${t['acqLevel']})` });
  if (t['emplaced']) out.push({ label: 'emplaced' });
  // Limited ammo the Gun has run out of (SK4 6.2 depletion).
  if (ammoOut(p).length) out.push({ label: `out of ${ammoOut(p).map((k) => AMMO_NAME[k]).join(', ')}` });
  if (t['hip']) out.push({ label: 'hidden (HIP): the enemy cannot see it' });
  if (t['concealed']) out.push({ label: 'concealed' });
  if (t['banzai'] !== undefined) out.push({ label: t['banzai'] === 'charging' ? 'Banzai Charge' : 'Banzai (charged)', marker: 'Banzai' });
  // Full ASL: the Human Wave and its Range counter (ASLRB A25.23, A25.2321), Lax (A11.18), a Commissar and his +1 (A25.221).
  out.push(...hwCardLines(p));
  if (statics(env).scenario.ruleset === 'full-asl' && isLax(env, p) && !mmcLess(env, p)) out.push({ label: 'Lax: +1 to its Ambush dr, Concealment Growth and Search drs (ASLRB A11.18)', marker: 'Lax' });
  out.push(...commissarCardLines(env, p));
  // Full ASL: German and Russian distinctions the counter does not print (ASLRB A25.01, A25.11, A25.111, A25.13, A25.2).
  out.push(...nationalityCardLines(env, p), ...alliedCardLines(env, p), ...elrCardLines(env, p));
  if (t['sewerConcealed'] === true) out.push({ label: 'Sewer concealed' });
  if (inCrest(env, p.id)) {
    const caDir = ['N', 'NE', 'SE', 'S', 'SW', 'NW'][crestCaOf(env, p.id) ?? 0];
    out.push({ label: caDir ? `Crest (${caDir})` : 'Crest' });
  }
  const prcRec = prcOf(env, p.id);
  if (prcRec) out.push({ label: `${prcRec.role === 'passenger' ? 'Passenger' : 'Rider'} aboard ${pieceLabel(env, env.state.pieces[prcRec.vehicle]!).replace(/^\S+ /, '')} (D6)` });
  if (inArmoredAssault(env, p.id)) out.push({ label: 'Armored Assault (+1 AFV TEM, no FFMO; D9.31)' });
  if (t[LIMBERED_TAG] === true) out.push({ label: 'Limbered (C10.1)' });
  if (t[CAPTURED_TAG] === true) out.push({ label: 'Captured (A21)' });
  if (isMounted(p)) out.push({ label: isGalloping(p) ? 'Cavalry · Gallop (14 MF; A13)' : 'Cavalry · Mounted (12 MF; A13)' });
  if (isSwimming(p)) out.push({ label: 'Swimming (-2 DRM, no TEM; B21.4)' });
  if (isClimbing(p)) out.push({ label: 'Climbing Cliff (Hazardous; B11.4)' });
  const ck = cycleKindOf(p);
  if (ck) out.push({ label: `${ck === 'motorcycle' ? 'Motorcycle' : 'Bicycle'} Mounted (D15)` });
  if (isCloaked(p)) out.push({ label: 'Cloaked (+1 MF; E1.4)' });
  if (hasNoMove(p)) out.push({ label: 'No Move (E1.21)' });
  if (hasGunflash(p)) out.push({ label: 'Gunflash (E1.8)' });
  if (onSkis(p)) out.push({ label: 'On Skis (E4)' });
  if (t[TH_HERO_TAG] === true) out.push({ label: 'Tank-Hunter Hero (G1.42)' });
  if (t[DARE_DEATH_TAG] === true) out.push({ label: 'Dare-Death Squad (G18.6)' });
  if (t['caLocked']) out.push({ label: 'turned (cannot move)' });
  if (t['hazardous']) out.push({ label: 'hazardous movement' });
  if (t['manhandled']) out.push({ label: 'manhandled' });
  // A unit still in its prepared position (SSR).
  if (p.loc.kind === 'hex' && t['prepared'] === p.loc.hex) out.push({ label: 'dug in (+TEM)' });
  // SK3 vehicles.
  if (t['vca'] !== undefined) {
    if (t['motion']) out.push({ label: 'in Motion', marker: 'Motion' });
    if (t['movingTarget'] && !t['motion']) out.push({ label: 'moving target' });
    if (t['bog'] === 'bogged') out.push({ label: 'bogged', marker: 'Bog' });
    if (t['bog'] === 'mired') out.push({ label: 'mired', marker: 'Mired' });
    if (t['immob']) out.push({ label: 'immobilized', marker: 'Immob' });
    if (t['dugIn']) out.push({ label: 'dug in' });
    if (t['shock'] === 'shock') out.push({ label: 'Shocked', marker: 'Shock' });
    if (t['shock'] === 'uk') out.push({ label: 'Unconfirmed Kill', marker: 'UK' });
    if (t['stun'] !== undefined) out.push({ label: stunLabel(p), marker: t['stun'] === 'plus1' ? 'StunPlus1' : 'Stun' });
    if (t['recall']) out.push({ label: 'Recalled', marker: 'Recall' });
    if (t['bff']) out.push({ label: 'Bounding First Fire', marker: 'FireBnd' });
    if (t['lowAmmo']) out.push({ label: 'Low Ammo', marker: 'LowAmmo' });
    if (t['maDisabled']) out.push({ label: 'MA disabled', marker: 'DisMA' });
    // Its MGs' malfunctions wear MG Malfunction / Disabled markers on the vehicle (SK4 7.8).
    for (const mg of vehicleMgStates(env, p)) {
      // Which MGs have fired, and in what: SFF and Final Fire after First Fire are barred to them (ASLRB A9.3).
      const fired = mg.fire ? WEAPON_FIRE[mg.fire] : undefined;
      if (fired) out.push({ label: `${mg.type} ${fired.label}`, marker: fired.marker });
      if (mg.state === 'malfunctioned') out.push({ label: `${mg.type} malfunctioned`, marker: `Malf${mg.type}` });
      if (mg.state === 'disabled') out.push({ label: `${mg.type} disabled`, marker: `Dis${mg.type}` });
    }
    if (t['stalled']) out.push({ label: 'stalled' });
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
  const title = crew === 'ce' ? 'Crew Exposed: the crew is out of its hatches' : 'Buttoned Up: hatches closed';
  return (
    <span className={`crew-pill ${crew} ${big ? 'big' : ''}`} title={title}>
      <b>{crew === 'ce' ? 'CE' : 'BU'}</b>
      {big && <span>{crew === 'ce' ? 'Crew Exposed' : 'Buttoned Up'}</span>}
    </span>
  );
}

const TURRET_NAME: Record<VehicleDef['turret'], string> = { T: 'Fast Turret', ST: 'Slow Turret', RST: 'Restricted Slow Turret', '1MT': 'One Man Turret', NT: 'non-turreted' };
const SIZE_NAME: Record<VehicleDef['targetSize'], string> = { veryLarge: 'Very Large (−2 To Hit)', large: 'Large (−1 To Hit)', normal: 'Average', small: 'Small (+1 To Hit)', verySmall: 'Very Small (+2 To Hit)' };

/**
 * A vehicle's counter read out line by line, so the hover card says what the counter under its
 * Motion/CE markers says (vehicles do not stack on the map, so there is room for it).
 */
function vehicleSheet(env: QueryEnv, p: Piece, d: VehicleDef): [string, string][] {
  const rows: [string, string][] = [];
  const ms = moveState(env);
  const moving = ms?.units[0] === p.id ? `${(ms.allowance[p.id] ?? 0) - (ms.spent[p.id] ?? 0)} of ${ms.allowance[p.id]} left` : null;
  rows.push(['Move', `${d.mp} MP${d.redMp ? ' (red: Mech. Reliability)' : ''} · ${d.tracked ? 'Fully Tracked' : 'Armored Car'}${d.groundPressure !== 'normal' ? ` · ${d.groundPressure} GP` : ''}${moving ? ` · ${moving}` : ''}`]);
  const { hull, turret } = d.af;
  const tdiff = d.turret !== 'NT' && (turret.front !== hull.front || turret.side !== hull.side);
  rows.push(['Armor', `hull ${hull.front} front / ${hull.side} side${tdiff ? ` · turret ${turret.front} / ${turret.side}` : ''}${d.openTopped ? ' · Open-Topped' : ''}`]);
  const ma = d.ma;
  if (!ma) rows.push(['MA', 'none']);
  else if (d.maMg) rows.push(['MA', `its ${d.maMg.mg.toUpperCase()}${d.maMg.rof ? ` · ROF ${d.maMg.rof}` : ''}`]);
  else {
    // Ammo with a Depletion Number is listed as Special Ammo, not as always on hand (SK4 6.2).
    const limited = new Set((ma.specialAmmo ?? []).map((a) => a.kind));
    const basic = [ma.ammo.he && !limited.has('HE') ? 'HE' : null, ma.ammo.ap && !limited.has('AP') ? 'AP' : null].filter(Boolean);
    const ammo = basic.length ? basic.join(', ') : null;
    const special = (ma.specialAmmo ?? []).map((a) => `${AMMO_NAME[a.kind] ?? a.kind} (depletion ${a.steps.map((x) => x.n).join('/')})`);
    const out = ammoOut(p).map((k) => AMMO_NAME[k]);
    rows.push([
      'MA',
      [`${ma.caliber}${ma.barrel ?? ''} ${ma.type}`, ma.rof ? `ROF ${ma.rof}` : null, `B${ma.b ?? 12}${ma.lowAmmo ? ' (Low Ammo)' : ''}`, ammo, ...special, ma.ife ? `IFE ${ma.ife}` : null, out.length ? `out of ${out.join(', ')}` : null]
        .filter(Boolean)
        .join(' · '),
    ]);
  }
  rows.push(['Turret', TURRET_NAME[d.turret]]);
  const mg = d.mg;
  const mgState = (type: string) => {
    const s = vehicleMgStates(env, p).find((x) => x.type === type)?.state;
    return s ? ` (${s})` : '';
  };
  const mgs = [
    mg.bmg !== undefined ? `BMG ${mg.bmg}${mg.bmgFixed ? ' (fixed)' : ''}${mgState('BMG')}` : null,
    mg.cmg !== undefined ? `CMG ${mg.cmg}${mgState('CMG')}` : null,
    mg.aamg !== undefined ? `AAMG ${mg.aamg}${mgState('AAMG')}` : null,
    mg.rmg !== undefined ? `RMG ${mg.rmg}${mg.rmgClock !== undefined ? ` (${mg.rmgClock}:00 from MA)` : ''}${mgState('RMG')}` : null,
  ].filter(Boolean);
  rows.push(['MGs', mgs.length ? mgs.join(' · ') : 'none']);
  rows.push(['Target', SIZE_NAME[d.targetSize]]);
  rows.push(['Crew', `morale ${d.crewMorale} · CE +${d.ceDrm} DRM${d.smoke?.length ? ` · ${d.smoke.map(smokeDispenserLabel).join(', ')} smoke` : ''}`]);
  return rows;
}

/** A vehicular MG piece: part of its vehicle, not a counter of its own. */
const isFixedMg = (d: { kind: string; fixed?: boolean }) => d.kind === 'sw' && !!d.fixed;

/** A road or similar feature of a hex, in words: `road:dirt` is a dirt road. */
const FEATURE_NAME: Record<string, string> = { 'road:dirt': 'dirt road', 'road:paved': 'paved road', 'road:offboard': 'road', 'woods-road': 'woods road', 'orchard-road': 'orchard road', path: 'path (1 MF into jungle)' };

/**
 * The ground under the stack: the terrain as the rules see it (grain out of season is Open
 * Ground), its TEM, the level on a hill, and any road through it.
 */
function groundOf(env: QueryEnv, hex: HexId): string {
  const map = (env.statics as { map: { hex(id: HexId): { elevation?: number; features: string[] } | undefined } }).map;
  const t = terrainOf(env, hex);
  const h = map.hex(hex);
  const parts = [t.name, `${t.tem > 0 ? '+' : ''}${t.tem} TEM`];
  if (h?.elevation) parts.push(`level ${h.elevation}`);
  for (const f of h?.features ?? []) parts.push(FEATURE_NAME[f] ?? f.replace(':', ' '));
  // Full ASL rubble (ASLRB B24): what it was, and the three MF.
  const rb = rubbleAt(env, hex);
  if (rb) parts.push(rb.from === 0 ? '3 MF · ½-level obstacle (rubble, ASLRB B24)' : `level ${rb.from} rubble (ASLRB B24.2)`);
  return parts.join(' · ');
}

/** Fire in the hex's Locations (full ASL B25): the Blaze and what it means, or the Flames and their numbers. */
function fireLines(env: QueryEnv, hex: HexId): string[] {
  const out: string[] = [];
  const wind = windOf(env);
  for (const loc of locationsOf(env, hex)) {
    const f = fireAt(env, loc);
    if (!f) continue;
    const where = loc === hex ? '' : ` (level ${loc.split(':')[1]})`;
    const n = fireNumbers(env, loc);
    if (f.blaze) out.push(`Blaze${where}: smoke +3 up to ${wind.force === 'heavy' ? 'no level (Heavy Winds)' : wind.force === 'breeze' ? '2 levels' : '4 levels'} · cannot be entered · units inside must leave by the end of the next RtPh (ASLRB B25.2, B25.4)`);
    else if (f.flames.length) out.push(`Flame${f.flames.length > 1 ? `s (${f.flames.length})` : ''}${where}${f.flames.some((x) => x.hampered) ? ' · Hampered this Player Turn' : ''}: a Blaze on a DR ≥ ${n?.spread ?? '?'} at the end of each AFPh, out on ≤ 2; extinguish on a Clearance DR ≤ 2 (ASLRB B25.151, B24.72)`);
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
    return o ? ` · a stone wall across ${hexName(env, o.a)}–${hexName(env, o.b)}: Half-Level LOS obstacle, +2 TEM in either hex (Wall Advantage), Infantry +1 MF to cross, no vehicles${o.extension.length ? `; extends into ${o.extension.map((e) => hexName(env, e.hex)).join(', ')}` : ''} (ASLRB B29.2–B29.4)` : '';
  };
  const across = fortCounters(env)
    .filter((c) => c.kind === 'roadblock' && c.hex !== hex && (wallOf(c.id)?.b === hex || wallOf(c.id)?.extension.some((e) => e.hex === hex)))
    .map((c) => ({ marker: fortMarker(c), label: `${fortKindName(c)}${wallText(c.id)}`, hidden: !!c.hidden && !c.revealed }));
  return fortCounters(env)
    .filter((c) => c.hex === hex)
    .map((c) => {
      const what = fortKindName(c);
      const extra =
        c.kind === 'foxhole' ? ` · room for ${c.capacity ?? 1} squad${(c.capacity ?? 1) === 1 ? '' : 's'} and four SMC (ASLRB B27.12)`
        : c.kind === 'trench' || c.kind === 'ditch' ? ' · room for three squads (ASLRB B27.51)'
        : c.kind === 'pillbox' ? ` · ${c.pillbox?.capacity ?? 1} squad${(c.pillbox?.capacity ?? 1) === 1 ? '' : 's'}, +${c.pillbox?.ca} in its arc, +${c.pillbox?.nca} outside (ASLRB B30.11)${pillboxNotes(env, c)}`
        : c.kind === 'roadblock' ? wallText(c.id)
        : c.kind === 'mines' && !c.mines?.ap && !c.mines?.at && !c.mines?.dummy ? ' · strength unknown' : '';
      const status = c.hidden && !c.revealed ? (c.kind === 'mines' ? ' · recorded (ASLRB B28.1)' : ' · hidden (ASLRB A12.33)') : c.revealed ? ' · revealed' : '';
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
  if (bunkerTrenches(env, c.hex).length) out.push('a bunker: moves to and from its trench as if a trench (ASLRB B30.8)');
  if (c.occupied) out.push('occupied: contents not inspectable (ASLRB B30.7)');
  else if (c.known) out.push('contents Known: an attack was made from within (ASLRB B30.7)');
  const ctl = controlState(env).locations?.[pillboxLoc(c.hex)];
  const name = (side: string) => (env.statics as Statics).scenario.sides.find((x) => x.side === side)?.name ?? side;
  if (ctl) out.push(`Pillbox: Controlled by ${name(ctl)}; hex Control needs the pillbox (ASLRB A26.132)`);
  return out.length ? ` · ${out.join(' · ')}` : '';
}

/** Markers on the hex itself (Smoke, CC, Melee, Residual FP, Acquired Target counters). */
function locationMarkers(env: QueryEnv, hex: HexId): { marker: string; label: string; tint?: string }[] {
  const m = env.state.hexMarkers[hex] ?? {};
  const out: { marker: string; label: string; tint?: string }[] = [];
  // One Acquired Target counter per Gun, in that Gun's colour (as the board draws them).
  for (const a of acquisitionsAt(env, hex)) {
    const letter = gunIdent(env, a.gun);
    out.push({ marker: a.level === 2 ? 'acq2wh' : 'acq1wh', label: `Acquired -${a.level} by Gun ${letter} (${pieceLabel(env, a.gun)})${a.type === 'ATT' ? ', Area' : ''}`, ...(letter ? { tint: identCss(letter) } : {}) });
  }
  const grenades = smokeGrenades(m);
  for (let i = 0; i < grenades; i++) out.push({ marker: 'Smk12', label: grenades > 1 ? `Smoke grenades ${i + 1} of ${grenades}: +${smokeDrm(env, hex)} in all, at most +3` : 'Smoke grenades (+2)' });
  const s58 = smoke58Chits(m);
  const hasWp58 = s58.some((c) => c.marker === 'WP1' || c.marker === 'WP2');
  const wps = hasWp58 ? [] : wpAt(env, hex).map((w) => (w.dispersed ? { marker: 'WP1', label: 'Dispersed WP (+1)' } : { marker: 'WP2', label: 'WP (+2)' }));
  const several = grenades + s58.length + wps.length > 1;
  for (const c of [...s58, ...wps]) out.push(several ? { ...c, label: `${c.label}: +${smokeDrm(env, hex)} in all, at most +3` } : c);
  // Full ASL: a Gurkha Hand-to-Hand CC shows the H-t-H CC and H-t-H Melee counters (ASLRB A25.43, J2.31).
  const hth = gurkhaHthMarkers(m);
  if (m['cc']) out.push(hth ? { marker: 'H2HCC', label: 'Hand-to-Hand Close Combat: red Kill Numbers (ASLRB J2.31)' } : { marker: 'CC', label: 'Close Combat' });
  if (m['melee']) out.push(hth ? { marker: 'H2H', label: 'Hand-to-Hand Melee: red Kill Numbers (ASLRB J2.31)' } : { marker: 'Melee', label: 'Melee' });
  const rfp = m['residualFp'] as number | undefined;
  if (rfp) out.push({ marker: `RFP${String(Math.min(12, rfp)).padStart(2, '0')}`, label: `Residual ${rfp} FP` });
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
  return `"?" ×${n}${dummies ? ` (${dummies} ${dummies === 1 ? 'Dummy' : 'Dummies'})` : ''}${real ? `: over ${real} concealed unit${real === 1 ? '' : 's'}` : ': a Dummy stack'} (A12.11)${ownCzNote(env, loc, p.side)}`;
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
          ? [{ label: fullAsl ? `concealed part of stack: ${typeof under === 'number' ? `${under} counter${under === 1 ? '' : 's'} high, "?" included` : 'a "?"'}, only counters beneath "?" cannot be inspected (A12.11)${standInNote(p)}` : `concealed part of stack: ${typeof under === 'number' ? `one "?" over ${under} counter${under === 1 ? '' : 's'}` : 'one "?"'}, only counters beneath "?" cannot be inspected (SK4 8.3.2)` }]
          : statusOf(env, p);
    const crew = d.kind === 'vehicle' ? crewOf(p) : null;
    if (d.kind === 'vehicle' && p.tags['vca'] !== undefined && !p.tags['wreck']) {
      const vca = SPINE_NAME[Number(p.tags['vca'])] ?? '?';
      const tca = d.turret !== 'NT' && p.tags['ca'] !== undefined && p.tags['ca'] !== p.tags['vca'] ? ` · turret ${SPINE_NAME[Number(p.tags['ca'])]}` : '';
      st.unshift({ label: `faces ${vca}${tca}` });
    }
    // A Gun a SMC holds (A21.13) lies above him (A4.43), where another unit's Gun would be: the card names its holder.
    const gunHolder = d.kind === 'gun' && p.loc.kind === 'held' ? env.state.pieces[p.loc.by] : undefined;
    if (gunHolder && smc(env, gunHolder)) st.unshift({ label: `held by ${pieceLabel(env, gunHolder)} (A21.13)` });
    if (p.loc.kind === 'hex' && p.loc.pos?.ent) st.unshift({ label: `in the ${p.loc.pos.ent === 'ditch' ? 'A-T Ditch' : p.loc.pos.ent}` });
    if (p.loc.kind === 'hex' && p.loc.pos?.wire) st.unshift({ label: p.loc.pos.wire === 'on' ? 'on top of the Wire' : 'beneath the Wire' });
    // Full ASL: the minefield attacks this unit of the moving stack has just come through (ASLRB B28.41).
    for (const m of lastMineAttacks(env).filter((x) => x.units.includes(p.id))) st.unshift({ label: `survived a minefield attack ${m.way === 'exit' ? 'leaving' : 'entering'} ${hexName(env, m.hex)}` });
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
            {pieceLabel(env, p)}{defOf(env, p).kind === 'gun' ? ` · Gun ${gunIdent(env, p)}` : ''}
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
          title={can ? `${sel ? 'Deselect' : 'Select'} · right-click for actions` : 'Right-click for details'}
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
        <button className="peek-close ghost" onClick={interactive.onClose} aria-label="Close the stack card" title="Close (Esc)">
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
            <span className="muted">{total} counter{total === 1 ? '' : 's'}</span>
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
          <span className="peek-fl" aria-hidden="true">FL {l.id}</span> {l.text}
        </div>
      ))}
      {/* Top down, as on the board: a unit's weapons lie on top of it (SW over Gun), so they read first. */}
      {/* Full ASL: a building hex holding more than one Location is listed by Location, the highest first (ASLRB A2.8). */}
      <ul>
        {pillboxUnits.length > 0 && [
          <li key="pb" className="peek-loc loc-head upper">
            Pillbox
          </li>,
          ...pillboxUnits.map((e) => [...[...e.held].reverse().map((h) => row(h, true)), row(e.piece, false)]),
          ...(aboveUnits.length > 0
            ? [
                <li key="pb-ground" className="peek-loc loc-head ground">
                  Outside the pillbox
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
                {lv ? `Level ${lv}` : 'Ground level'}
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
        <div className="peek-hint">{[stack.some((e) => interactive.selectable(e.piece)) && 'click a chit to select · right-click it for actions', interactive.onClose && 'Esc closes'].filter(Boolean).join(' · ')}</div>
      )}
    </div>
  );
}
