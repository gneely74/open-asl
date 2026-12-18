/*
 * The words on the chart binder (Charts.tsx): DRM lists, notes and the sequence of play.
 * Our own wording, kept short for the screen, with the rule number beside each line
 * (SK1 = ASLSK#1 2025, SK4 = ASLSK#4 2021). The tables the engine rolls against are not here:
 * Charts.tsx reads those from @asl/content so the two can never disagree.
 * The wording itself is in the charts catalog (src/i18n/en/charts.ts): the tables hold its keys.
 */
import type { charts } from '../i18n/en/charts';

type ChartsCatalog = typeof charts;
/** A text of the charts: the key of a charts message that takes no value. */
export type ChartText = { [K in keyof ChartsCatalog]: ChartsCatalog[K] extends `${string}{${string}` ? never : K }[keyof ChartsCatalog];
/** A bulleted line that opens on a bold lead: the key of a charts message whose value is that lead, `{lead}`. */
export type LeadLine = { [K in keyof ChartsCatalog]: ChartsCatalog[K] extends `${string}{lead}${string}` ? K : never }[keyof ChartsCatalog];

/** A DRM row, or a sub-heading row. */
export type Drm = { group: ChartText } | DrmRow;
export interface DrmRow {
  /** The DRM or value, as printed in the left column: "+1", "−2", "×½", "±L". */
  v?: string;
  /** The left column when it holds words ("fail", "−1 col"): shown instead of `v`. */
  vText?: ChartText;
  label: ChartText;
  ref?: string;
  /** A second, smaller line under the label. */
  note?: ChartText;
}
export interface DrmList {
  title: ChartText;
  ref?: string;
  rows: Drm[];
  foot?: ChartText;
}
/** A bulleted line. Its bold lead, if any, is the `{lead}` of `text`: a message (`leadText`), or a number as printed (`lead`). */
export type Bullet =
  | { text: ChartText; ref?: string }
  | { lead: string; text: LeadLine; ref?: string }
  | { leadText: ChartText; text: LeadLine; ref?: string };

// ------------------------------------------------------------------------------------ Infantry Fire

export const IFT_RESULTS: { code: string; kind: string; text: ChartText }[] = [
  { code: '#KIA', kind: 'KIA', text: 'charts.iftResult.kia' },
  { code: 'K/#', kind: 'K', text: 'charts.iftResult.k' },
  { code: '#MC', kind: 'MC', text: 'charts.iftResult.mc' },
  { code: 'NMC', kind: 'NMC', text: 'charts.iftResult.nmc' },
  { code: 'PTC', kind: 'PTC', text: 'charts.iftResult.ptc' },
  { code: '–', kind: 'none', text: 'charts.iftResult.none' },
];

export const FIRE_LISTS: DrmList[] = [
  {
    title: 'charts.iftDrm.title',
    ref: 'SK1 3.2',
    rows: [
      { v: '±L', label: 'charts.iftDrm.leader', ref: 'SK1 3.2', note: 'charts.iftDrm.leaderNote' },
      { v: '+TEM', label: 'charts.iftDrm.tem', ref: 'SK1 1.1.1' },
      { v: '+1', label: 'charts.iftDrm.hindrance', ref: 'SK1 2.0', note: 'charts.iftDrm.hindranceNote' },
      { v: '+2', label: 'charts.iftDrm.smoke', ref: 'SK1 3.3', note: 'charts.iftDrm.smokeNote' },
      { v: '−1', label: 'charts.iftDrm.ffmo', ref: 'SK1 3.3.1', note: 'charts.iftDrm.ffmoNote' },
      { v: '−1', label: 'charts.iftDrm.ffnam', ref: 'SK1 3.3.1' },
      { v: '+1', label: 'charts.iftDrm.cx', ref: 'SK1 3.3' },
      { v: '−1', label: 'charts.iftDrm.flamethrower', ref: 'SK1 4.2' },
      { v: '−2', label: 'charts.iftDrm.manhandling', ref: 'SK4 6.5', note: 'charts.iftDrm.manhandlingNote' },
      { v: '+1', label: 'charts.iftDrm.heightAdvantage', ref: 'SK4 1.1.1', note: 'charts.iftDrm.heightAdvantageNote' },
      { v: '+2', label: 'charts.iftDrm.emplaced', ref: 'SK4 6.3' },
      { v: '+2', label: 'charts.iftDrm.gunshield', ref: 'SK4 6.6', note: 'charts.iftDrm.gunshieldNote' },
      { group: 'charts.common.notes' },
      { v: '≥+6', label: 'charts.iftDrm.losBlocked', ref: 'SK1 3.2' },
      { v: '', label: 'charts.iftDrm.ffmoPhases', ref: 'SK1 3.4' },
      { v: '', label: 'charts.iftDrm.ftNoTem', ref: 'SK1 4.2' },
    ],
  },
  {
    title: 'charts.fpMods.title',
    ref: 'SK1 3.2',
    rows: [
      { v: '×2', label: 'charts.fpMods.pointBlank', ref: 'SK1 3.2' },
      { v: '×½', label: 'charts.fpMods.longRange', ref: 'SK1 3.2' },
      { v: '×½', label: 'charts.fpMods.advancingFire', ref: 'SK1 3.5' },
      { v: '×½', label: 'charts.fpMods.pinned', ref: 'SK1 3.2.1' },
      { v: '×½', label: 'charts.fpMods.subsequentFirst', ref: 'SK1 3.3.1' },
      { v: '×½', label: 'charts.fpMods.finalFire', ref: 'SK1 3.4' },
      { v: '×½', label: 'charts.fpMods.loneSmc', ref: 'SK1 4.1' },
      { v: '×½', label: 'charts.fpMods.longMg', ref: 'SK1 4.1' },
      { v: '×½', label: 'charts.fpMods.concealed', ref: 'SK4 8.3.2' },
      { v: '+1', label: 'charts.fpMods.assaultFire', ref: 'SK1 3.5', note: 'charts.fpMods.assaultFireNote' },
      { vText: 'charts.fpMods.coweringShift', label: 'charts.fpMods.cowering', ref: 'SK1 3.2' },
      { vText: 'charts.fpMods.coweringInexperiencedShift', label: 'charts.fpMods.coweringInexperienced', ref: 'SK1 5.4' },
      { group: 'charts.common.notes' },
      { vText: 'charts.fpMods.columnValue', label: 'charts.fpMods.column', ref: 'SK1 3.2.1' },
      { v: '', label: 'charts.fpMods.halvings', ref: 'SK1 3.2' },
      { vText: 'charts.fpMods.residualValue', label: 'charts.fpMods.residual', ref: 'SK1 3.3.1', note: 'charts.fpMods.residualNote' },
      { v: '×½ ×2', label: 'charts.fpMods.fpf', ref: 'SK1 3.3.1', note: 'charts.fpMods.fpfNote' },
    ],
  },
];

export const SPECIAL_DR: Bullet[] = [
  { leadText: 'charts.fireDice.cowerLead', text: 'charts.fireDice.cower', ref: 'SK1 3.2' },
  { lead: '12', text: 'charts.fireDice.mc12', ref: 'SK1 3.2.1' },
  { lead: '12', text: 'charts.fireDice.rally12', ref: 'SK1 3.1' },
  { lead: '2', text: 'charts.fireDice.newLeader', ref: 'SK1 5.3' },
  { leadText: 'charts.fireDice.exactPassLead', text: 'charts.fireDice.exactPass', ref: 'SK1 3.2.1' },
  { leadText: 'charts.fireDice.elrLead', text: 'charts.fireDice.elr', ref: 'SK1 5.1' },
  { leadText: 'charts.fireDice.rofLead', text: 'charts.fireDice.rof', ref: 'SK1 1.2.4, SK4 1.2.4.1' },
  { leadText: 'charts.fireDice.breakdownLead', text: 'charts.fireDice.breakdown', ref: 'SK1 4.1' },
  { leadText: 'charts.fireDice.removalLead', text: 'charts.fireDice.removal', ref: 'SK1 4.2–4.3' },
  { leadText: 'charts.fireDice.molLead', text: 'charts.fireDice.mol', ref: 'ASLRB A22.6–A22.6111' },
  { leadText: 'charts.fireDice.thrownDcLead', text: 'charts.fireDice.thrownDc', ref: 'ASLRB A23.6, A23.61–A23.63, A23.4' },
  { leadText: 'charts.fireDice.setDcLead', text: 'charts.fireDice.setDc', ref: 'ASLRB A23.7–A23.72, B24.75' },
  { leadText: 'charts.fireDice.dcPositionLead', text: 'charts.fireDice.dcPosition', ref: 'ASLRB A23.5, C7.346' },
  { leadText: 'charts.fireDice.ftLead', text: 'charts.fireDice.ft', ref: 'ASLRB A22.3, A22.32' },
  { leadText: 'charts.fireDice.wpNmcLead', text: 'charts.fireDice.wpNmc', ref: 'ASLRB A24.31, A10.62, A12.14' },
  { leadText: 'charts.fireDice.wpFireLead', text: 'charts.fireDice.wpFire', ref: 'ASLRB A24.32' },
  { leadText: 'charts.fireDice.repairLead', text: 'charts.fireDice.repair', ref: 'SK1 3.1' },
  { leadText: 'charts.fireDice.inexperiencedLead', text: 'charts.fireDice.inexperienced', ref: 'SK1 5.4–5.5' },
];

// ------------------------------------------------------------------------------------ Close Combat

export const CC_RESOLUTION: Bullet[] = [
  { leadText: 'charts.ccResolution.belowLead', text: 'charts.ccResolution.below', ref: 'SK1 3.8' },
  { leadText: 'charts.ccResolution.equalLead', text: 'charts.ccResolution.equal', ref: 'SK1 3.8' },
  { leadText: 'charts.ccResolution.aboveLead', text: 'charts.ccResolution.above', ref: 'SK1 3.8' },
  { text: 'charts.ccResolution.odds', ref: 'SK1 3.8' },
  { text: 'charts.ccResolution.simultaneous', ref: 'SK1 3.8' },
  { text: 'charts.ccResolution.once', ref: 'SK1 3.8' },
];

/** When the Hand-to-Hand chart replaces the Close Combat chart (SK4 8.1.8.4), and what changes with it. */
export const HTH_RULES: Bullet[] = [
  { leadText: 'charts.hth.japaneseLead', text: 'charts.hth.japanese', ref: 'SK4 8.1.8.4' },
  { leadText: 'charts.hth.revertsLead', text: 'charts.hth.reverts', ref: 'SK4 8.1.8.4' },
  { leadText: 'charts.hth.drmLead', text: 'charts.hth.drm', ref: 'SK4 8.1.8.4' },
  { text: 'charts.hth.noAfv', ref: 'SK4 8.1.8.4' },
  { text: 'charts.hth.results', ref: 'SK1 3.8' },
];

/** Full ASL: Gurkha Hand-to-Hand CC (ASLRB A25.43, J2.31). */
export const HTH_GURKHA: Bullet[] = [
  { leadText: 'charts.hthGurkha.gurkhasLead', text: 'charts.hthGurkha.gurkhas', ref: 'ASLRB A25.43, J2.31' },
  { leadText: 'charts.hthGurkha.drmLead', text: 'charts.hthGurkha.drm', ref: 'ASLRB A25.43' },
];

export const CC_LISTS: DrmList[] = [
  {
    title: 'charts.ccDrm.title',
    ref: 'SK1 3.8',
    rows: [
      { v: '±L', label: 'charts.ccDrm.leader', ref: 'SK1 3.8' },
      { v: '−2', label: 'charts.ccDrm.broken', ref: 'SK1 3.8', note: 'charts.ccDrm.brokenNote' },
      { v: '+1', label: 'charts.ccDrm.cxAttacker', ref: 'SK1 3.3' },
      { v: '−1', label: 'charts.ccDrm.cxTarget', ref: 'SK1 3.3' },
      { v: '−1', label: 'charts.ccDrm.ambusher', ref: 'SK1 3.8' },
      { v: '+1', label: 'charts.ccDrm.ambushed', ref: 'SK1 3.8' },
      { v: '×½', label: 'charts.ccDrm.pinned', ref: 'SK1 3.2.1' },
    ],
  },
  {
    title: 'charts.ambush.title',
    ref: 'SK1 3.8',
    foot: 'charts.ambush.foot',
    rows: [
      { v: '+1', label: 'charts.ambush.cx', ref: 'SK1 3.8' },
      { v: '+1', label: 'charts.ambush.pinned', ref: 'SK1 3.8' },
      { v: '+1', label: 'charts.ambush.inexperienced', ref: 'SK1 5.4' },
      { v: '±L', label: 'charts.ambush.leader', ref: 'SK1 3.8' },
      { v: '−2', label: 'charts.ambush.concealed', ref: 'SK4 8.3.2' },
    ],
  },
];

// ------------------------------------------------------------------------------------ Morale & Rally

export const MORALE_LISTS: DrmList[] = [
  {
    title: 'charts.mc.title',
    ref: 'SK1 3.2.1',
    rows: [
      { v: 'DR ≤ M', label: 'charts.mc.pass', ref: 'SK1 3.2.1' },
      { vText: 'charts.mc.fail', label: 'charts.mc.break', ref: 'SK1 3.2.1', note: 'charts.mc.breakNote' },
      { v: '±L', label: 'charts.mc.leader', ref: 'SK1 3.2.1', note: 'charts.mc.leaderNote' },
      { v: 'LLMC', label: 'charts.mc.llmc', ref: 'SK1 3.2.1' },
      { v: 'LLTC', label: 'charts.mc.lltc', ref: 'SK1 3.2.1' },
      { group: 'charts.mc.pinnedGroup' },
      { v: '×½', label: 'charts.mc.pinned', ref: 'SK1 3.2.1', note: 'charts.mc.pinnedNote' },
    ],
  },
  {
    title: 'charts.rally.title',
    ref: 'SK1 3.1',
    foot: 'charts.rally.foot',
    rows: [
      { v: '±L', label: 'charts.rally.leader', ref: 'SK1 3.1f' },
      { v: '−1', label: 'charts.rally.cover', ref: 'SK1 3.1f' },
      { v: '+4', label: 'charts.rally.dm', ref: 'SK1 3.1f' },
      { v: '+1', label: 'charts.rally.selfRally', ref: 'SK1 3.1e' },
      { v: 'DM', label: 'charts.rally.dmRemoved', ref: 'SK1 3.1g' },
    ],
  },
];

/** The drm the engine applies (packages/content tables.ts leaderCreation). */
/** Full ASL only: the Commissar (ASLRB A25.22-A25.224). */
export const COMMISSAR: Bullet[] = [
  { leadText: 'charts.commissar.setupLead', text: 'charts.commissar.setup', ref: 'A25.22, A25.224' },
  { leadText: 'charts.commissar.checksLead', text: 'charts.commissar.checks', ref: 'A25.221' },
  { lead: '+1', text: 'charts.commissar.morale', ref: 'A25.221' },
  { leadText: 'charts.commissar.rallyLead', text: 'charts.commissar.rally', ref: 'A25.222' },
  { leadText: 'charts.commissar.berserkLead', text: 'charts.commissar.berserk', ref: 'A25.223, A25.221' },
];

/** Full ASL only: Victory Points, capture and the end of the scenario (ASLRB A26.2-A26.23, A20.1, A20.53). */
export const VICTORY_POINTS: Bullet[] = [
  { leadText: 'charts.victoryPoints.infantryLead', text: 'charts.victoryPoints.infantry', ref: 'A26.211' },
  { leadText: 'charts.victoryPoints.gunsLead', text: 'charts.victoryPoints.guns', ref: 'A26.212' },
  { leadText: 'charts.victoryPoints.vehiclesLead', text: 'charts.victoryPoints.vehicles', ref: 'A26.212, A26.213' },
  { leadText: 'charts.victoryPoints.prisonersLead', text: 'charts.victoryPoints.prisoners', ref: 'A26.222, A20.1, A20.53' },
  { leadText: 'charts.victoryPoints.capturedGunLead', text: 'charts.victoryPoints.capturedGun', ref: 'A26.222' },
  { leadText: 'charts.victoryPoints.exitLead', text: 'charts.victoryPoints.exit', ref: 'A26.23, A20.53' },
];

export const LEADER_CREATION_DRM: Drm[] = [
  { group: 'charts.leaderDrm.group' },
  { v: '−1', label: 'charts.leaderDrm.majors', ref: 'SK1 5.3' },
  { v: '+1', label: 'charts.leaderDrm.minors', ref: 'SK1 5.3' },
  { v: '−1', label: 'charts.leaderDrm.odds', ref: 'SK4 3.8' },
  { v: '+1', label: 'charts.leaderDrm.morale', ref: 'SK1 5.3' },
  { v: '+1', label: 'charts.leaderDrm.broken', ref: 'SK1 5.3' },
];

export const WOUNDS: DrmList = {
  title: 'charts.wounds.title',
  ref: 'SK1 3.2.1',
  foot: 'charts.wounds.foot',
  rows: [
    { v: '1–4', label: 'charts.wounds.wounded', ref: 'SK1 3.2.1' },
    { v: '5–6', label: 'charts.wounds.eliminated', ref: 'SK1 3.2.1' },
    { v: '+1', label: 'charts.wounds.already', ref: 'SK1 3.2.1' },
  ],
};

// ------------------------------------------------------------------------------------ Movement & Rout

export const MF_PP: { ref: string; columns: ChartText[]; rows: { pp: string; mf: string[] }[]; foot: ChartText } = {
  ref: 'SK1 3.3, 4.0',
  columns: ['charts.mfPp.alone', 'charts.mfPp.aloneCx', 'charts.mfPp.withLeader', 'charts.mfPp.cxLeader'],
  rows: [
    { pp: '≤ 2', mf: ['4', '6', '6', '8'] },
    { pp: '3', mf: ['4', '5', '6', '7'] },
    { pp: '4', mf: ['3', '4', '6', '6'] },
    { pp: '5', mf: ['2', '3', '5', '5'] },
    { pp: '6', mf: ['1', '2', '4', '4'] },
    { pp: '7', mf: ['0', '1', '3', '3'] },
  ],
  foot: 'charts.mfPp.foot',
};

export const MOVEMENT: Bullet[] = [
  { leadText: 'charts.movement.mmcLead', text: 'charts.movement.mmc', ref: 'SK1 3.3, 5.4' },
  { leadText: 'charts.movement.leaderBonusLead', text: 'charts.movement.leaderBonus', ref: 'SK1 3.3' },
  { leadText: 'charts.movement.doubleTimeLead', text: 'charts.movement.doubleTime', ref: 'SK1 3.3' },
  { leadText: 'charts.movement.roadLead', text: 'charts.movement.road', ref: 'SK1 1.1.1' },
  { leadText: 'charts.movement.assaultMoveLead', text: 'charts.movement.assaultMove', ref: 'SK1 3.3' },
  { leadText: 'charts.movement.smokeLead', text: 'charts.movement.smoke', ref: 'SK1 3.3' },
  { leadText: 'charts.movement.grenadesLead', text: 'charts.movement.grenades', ref: 'ASLRB A24.1, A24.6' },
  { leadText: 'charts.movement.wpGrenadesLead', text: 'charts.movement.wpGrenades', ref: 'ASLRB A24.3, A25.34, A25.46' },
  { leadText: 'charts.movement.driftLead', text: 'charts.movement.drift', ref: 'ASLRB A24.61' },
  { leadText: 'charts.movement.stackingLead', text: 'charts.movement.stacking', ref: 'SK1 3.3' },
  { leadText: 'charts.movement.advanceLead', text: 'charts.movement.advance', ref: 'SK1 3.7' },
];

/** Full ASL only: the Russian Human Wave (ASLRB A25.23-A25.234, D14.3-D14.32). */
export const HUMAN_WAVE: Bullet[] = [
  { leadText: 'charts.humanWave.declareLead', text: 'charts.humanWave.declare', ref: 'A25.23' },
  { leadText: 'charts.humanWave.grainLead', text: 'charts.humanWave.grain', ref: 'A25.231' },
  { leadText: 'charts.humanWave.impulseLead', text: 'charts.humanWave.impulse', ref: 'A25.232, A25.2322, A25.233' },
  { leadText: 'charts.humanWave.rangeLead', text: 'charts.humanWave.range', ref: 'A25.2321' },
  { leadText: 'charts.humanWave.fireLead', text: 'charts.humanWave.fire', ref: 'D14.32, A8.312' },
  { leadText: 'charts.humanWave.statusLead', text: 'charts.humanWave.status', ref: 'A25.23' },
];

export const ROUT: Bullet[] = [
  { text: 'charts.rout.who', ref: 'SK1 3.6' },
  { leadText: 'charts.rout.mfLead', text: 'charts.rout.mf', ref: 'SK1 3.6' },
  { text: 'charts.rout.shelter', ref: 'SK1 3.6' },
  { text: 'charts.rout.never', ref: 'SK1 3.6' },
  { leadText: 'charts.rout.lowCrawlLead', text: 'charts.rout.lowCrawl', ref: 'SK1 3.6' },
  { text: 'charts.rout.cannot', ref: 'SK1 3.6' },
  { leadText: 'charts.rout.interdictionLead', text: 'charts.rout.interdiction', ref: 'SK1 3.6' },
];

// ------------------------------------------------------------------------------------ Terrain

export const TERRAIN_NOTES: Record<string, ChartText> = {
  open: 'charts.terrainNotes.open',
  woods: 'charts.terrainNotes.woods',
  orchard: 'charts.terrainNotes.orchard',
  grain: 'charts.terrainNotes.grain',
  brush: 'charts.terrainNotes.brush',
  'building-stone': 'charts.terrainNotes.buildingStone',
  'building-wood': 'charts.terrainNotes.buildingWood',
  jungle: 'charts.terrainNotes.jungle',
};

/** `los` as printed, or `losText` when it is a word. */
export const TERRAIN_EXTRA: { name: ChartText; mf: string; tem: string; los?: string; losText?: ChartText; notes: ChartText }[] = [
  { name: 'charts.terrainExtra.road', mf: '1', tem: '0', los: '—', notes: 'charts.terrainExtra.roadNotes' },
  { name: 'charts.terrainExtra.woodsRoad', mf: '1 / 2', tem: '0 / +1', losText: 'charts.terrain.losObstacle', notes: 'charts.terrainExtra.woodsRoadNotes' },
  { name: 'charts.terrainExtra.orchardRoad', mf: '1', tem: '0', losText: 'charts.terrainExtra.orchardRoadLos', notes: 'charts.terrainExtra.orchardRoadNotes' },
  { name: 'charts.terrainExtra.hill', mf: '×2', tem: '+1 HA', losText: 'charts.terrain.losObstacle', notes: 'charts.terrainExtra.hillNotes' },
  { name: 'charts.terrainExtra.smoke', mf: '+1', tem: '—', los: '+2 / +3', notes: 'charts.terrainExtra.smokeNotes' },
];

export const TERRAIN_LISTS: DrmList[] = [
  {
    title: 'charts.hills.title',
    ref: 'SK4 1.1.1',
    rows: [
      { v: '+1', label: 'charts.hills.heightAdvantage', ref: 'SK4 1.1.1', note: 'charts.hills.heightAdvantageNote' },
      { v: 'LOS', label: 'charts.hills.blocks', ref: 'SK4 1.1.1' },
      { v: 'LOS', label: 'charts.hills.seeOver', ref: 'SK4 1.1.1' },
      { v: 'LOS', label: 'charts.hills.obstacle', ref: 'SK4 1.1.1' },
      { v: 'LOS', label: 'charts.hills.lookingDown', ref: 'SK4 1.1.1' },
    ],
  },
  {
    title: 'charts.los.title',
    ref: 'SK1 3.2',
    rows: [
      { v: '', label: 'charts.los.traced', ref: 'SK1 2.0' },
      { v: '', label: 'charts.los.ownHexes', ref: 'SK1 3.2' },
      { v: '≥+6', label: 'charts.los.blocked', ref: 'SK1 3.2' },
      { v: '−1', label: 'charts.los.rally', ref: 'SK1 3.1f' },
    ],
  },
];

// ------------------------------------------------------------------------------------ Guns

export const TH_KEY: Bullet[] = [
  { leadText: 'charts.thKey.hitLead', text: 'charts.thKey.hit', ref: 'SK4 3.2.4, 6.1' },
  { leadText: 'charts.thKey.redLead', text: 'charts.thKey.red', ref: 'SK4 3.2.4' },
  { leadText: 'charts.thKey.fpColumnLead', text: 'charts.thKey.fpColumn', ref: 'SK4 3.2.4' },
];

export const LATW_KEY: Bullet[] = [
  { leadText: 'charts.latwKey.ownTableLead', text: 'charts.latwKey.ownTable', ref: 'SK4 4.4, 4.4.1' },
  { leadText: 'charts.latwKey.vehicleLead', text: 'charts.latwKey.vehicle', ref: 'SK4 4.4, 7.3' },
  { leadText: 'charts.latwKey.removalLead', text: 'charts.latwKey.removal', ref: 'SK4 4.4.1' },
  { leadText: 'charts.latwKey.piatLead', text: 'charts.latwKey.piat', ref: 'SK4 4.4.5' },
  { leadText: 'charts.latwKey.pfLead', text: 'charts.latwKey.pf', ref: 'SK4 4.4.2' },
  { leadText: 'charts.latwKey.backblastLead', text: 'charts.latwKey.backblast', ref: 'SK4 4.4.3' },
];

export const GUN_LISTS: DrmList[] = [
  {
    title: 'charts.thDrm.title',
    ref: 'SK4 3.2.4',
    rows: [
      { group: 'charts.thDrm.firer' },
      { v: '+2', label: 'charts.thDrm.afph', ref: 'SK4 3.5' },
      { v: '+2', label: 'charts.thDrm.pinned', ref: 'SK4 3.2.4' },
      { v: '+2', label: 'charts.thDrm.nonQualified', ref: 'SK4 3.2.4' },
      { v: '+2', label: 'charts.thDrm.captured', ref: 'SK4 5.5' },
      { v: '+1', label: 'charts.thDrm.cx', ref: 'SK4 3.3.1' },
      { v: '+2', label: 'charts.thDrm.intensive', ref: 'SK4 3.2.4' },
      { v: '+CA', label: 'charts.thDrm.coveredArc', ref: 'SK4 3.2.4', note: 'charts.thDrm.coveredArcNote' },
      { v: '+2', label: 'charts.thDrm.latw', ref: 'SK4 4.4.3' },
      { group: 'charts.thDrm.target' },
      { v: '+TEM', label: 'charts.thDrm.tem', ref: 'SK4 3.2.4' },
      { v: '+H', label: 'charts.thDrm.hindrances', ref: 'SK4 3.2.4' },
      { v: '−1', label: 'charts.thDrm.ffmo', ref: 'SK4 3.2.4' },
      { v: '−1/−2', label: 'charts.thDrm.acquired', ref: 'SK4 6.10' },
      { v: '−2', label: 'charts.thDrm.hazardous', ref: 'SK4 6.5' },
      { v: '∓1', label: 'charts.thDrm.size', ref: 'SK4 6.7' },
      { v: '+2', label: 'charts.thDrm.concealed', ref: 'SK4 8.3.2, 6.4; C6.2' },
    ],
  },
  {
    title: 'charts.manhandling.title',
    ref: 'SK4 6.5',
    foot: 'charts.manhandling.foot',
    rows: [
      { v: '+TEM', label: 'charts.manhandling.tem', ref: 'SK4 6.5' },
      { v: '+MF', label: 'charts.manhandling.mf', ref: 'SK4 6.5' },
      { v: '−1', label: 'charts.manhandling.crew', ref: 'SK4 6.5' },
      { v: '−2', label: 'charts.manhandling.squad', ref: 'SK4 6.5' },
      { v: '−2', label: 'charts.manhandling.road', ref: 'SK4 6.5' },
    ],
  },
];

// ------------------------------------------------------------------------------------ Vehicles

export const VEHICLE_LISTS: DrmList[] = [
  {
    title: 'charts.vehicleThDrm.title',
    ref: 'SK4 3.2.4 cases 13–16, 22, 24, 25',
    rows: [
      { group: 'charts.vehicleThDrm.firing' },
      { v: '+1', label: 'charts.vehicleThDrm.buttonedUp', ref: 'case 13' },
      { v: '+1', label: 'charts.vehicleThDrm.stunned', ref: 'case 15' },
      { v: '+4/+5/+6', label: 'charts.vehicleThDrm.bounding', ref: 'case 14', note: 'charts.vehicleThDrm.boundingNote' },
      { v: '×2', label: 'charts.vehicleThDrm.motion', ref: 'case 16', note: 'charts.vehicleThDrm.motionNote' },
      { v: '+CA', label: 'charts.vehicleThDrm.coveredArc', ref: 'case 8', note: 'charts.vehicleThDrm.coveredArcNote' },
      { group: 'charts.vehicleThDrm.target' },
      { v: '∓1/∓2', label: 'charts.vehicleThDrm.size', ref: 'case 22' },
      { v: '+2', label: 'charts.vehicleThDrm.moving', ref: 'case 24' },
      { v: '+3/+4', label: 'charts.vehicleThDrm.movedLittle', ref: 'case 24' },
      { v: '−2/−1', label: 'charts.vehicleThDrm.stopped', ref: 'case 25', note: 'charts.vehicleThDrm.stoppedNote' },
      { v: '+2', label: 'charts.vehicleThDrm.crewExposed', ref: 'SK4 7.7' },
      { v: '+1', label: 'charts.vehicleThDrm.sharing', ref: 'SK4 7.6' },
    ],
  },
  {
    title: 'charts.afvDestruction.title',
    ref: 'SK4 7.3',
    foot: 'charts.afvDestruction.foot',
    rows: [
      { v: '< TK', label: 'charts.afvDestruction.eliminated' },
      { v: '= TK', label: 'charts.afvDestruction.equal', note: 'charts.afvDestruction.equalNote' },
      { v: 'TK+1', label: 'charts.afvDestruction.plusOne' },
      { group: 'charts.afvDestruction.crewGroup' },
      { v: 'KIA, K', label: 'charts.afvDestruction.stun', ref: 'SK4 7.7' },
      { vText: 'charts.afvDestruction.mcFailed', label: 'charts.afvDestruction.stunned', ref: 'SK4 7.7' },
      { vText: 'charts.afvDestruction.ptcFailed', label: 'charts.afvDestruction.buttonedUp', ref: 'SK4 7.7' },
    ],
  },
  {
    title: 'charts.vehicleCc.title',
    ref: 'SK4 3.7, 3.8, 3.3.4',
    foot: 'charts.vehicleCc.foot',
    rows: [
      { group: 'charts.vehicleCc.infantryGroup' },
      { v: '5/4/3/2', label: 'charts.vehicleCc.ccv' },
      { v: '−1', label: 'charts.vehicleCc.areaFire' },
      { v: '−1', label: 'charts.vehicleCc.crewExposed', ref: 'SK4 3.8' },
      { v: '+2', label: 'charts.vehicleCc.motion' },
      { v: '−1', label: 'charts.vehicleCc.immobile' },
      { v: '−2', label: 'charts.vehicleCc.openTopped', ref: 'SK4 7.13' },
      { v: '±L', label: 'charts.vehicleCc.leadership' },
      { v: '2', label: 'charts.vehicleCc.third' },
      { group: 'charts.vehicleCc.vehicleGroup' },
      { v: 'FP', label: 'charts.vehicleCc.mgFp' },
      { v: '+1', label: 'charts.vehicleCc.stunned', ref: 'SK4 7.10' },
      { group: 'charts.vehicleCc.meleeGroup' },
      { v: '—', label: 'charts.vehicleCc.melee' },
    ],
  },
  {
    title: 'charts.bog.title',
    ref: 'SK4 7.6',
    foot: 'charts.bog.foot',
    rows: [
      { v: '+1/+2', label: 'charts.bog.pressure' },
      { v: '+1', label: 'charts.bog.notTracked' },
      { v: '+3', label: 'charts.bog.woods' },
      { v: '+4', label: 'charts.bog.stone' },
      { v: '+1', label: 'charts.bog.elevation' },
    ],
  },
  {
    title: 'charts.vehicleMp.title',
    ref: 'SK4 3.3.2, 1.1.1',
    foot: 'charts.vehicleMp.foot',
    rows: [
      { v: '1', label: 'charts.vehicleMp.open' },
      { v: '2', label: 'charts.vehicleMp.brush' },
      { vText: 'charts.vehicleMp.woodsCost', label: 'charts.vehicleMp.woods' },
      { v: '½', label: 'charts.vehicleMp.building' },
      { v: '½ / 1', label: 'charts.vehicleMp.road' },
      { v: '+4', label: 'charts.vehicleMp.crest' },
      { v: '+1', label: 'charts.vehicleMp.crowded' },
    ],
  },
];

export const TK_KEY: Bullet[] = [
  { leadText: 'charts.tkKey.apLead', text: 'charts.tkKey.ap', ref: 'SK4 7.3' },
  { leadText: 'charts.tkKey.heLead', text: 'charts.tkKey.he', ref: 'SK4 7.3, 7.12' },
  { leadText: 'charts.tkKey.molLead', text: 'charts.tkKey.mol', ref: 'ASLRB A22.612, C7.21, C7.22' },
  { leadText: 'charts.tkKey.heatLead', text: 'charts.tkKey.heat', ref: 'SK4 4.4, 7.3' },
  { leadText: 'charts.tkKey.areaTargetLead', text: 'charts.tkKey.areaTarget', ref: 'SK4 7.11' },
];

export const GUN_PROCESS: Bullet[] = [
  { leadText: 'charts.gunProcess.infantryTargetLead', text: 'charts.gunProcess.infantryTarget', ref: 'SK4 3.2.4' },
  { leadText: 'charts.gunProcess.areaTargetLead', text: 'charts.gunProcess.areaTarget', ref: 'SK4 3.2.4' },
  { leadText: 'charts.gunProcess.criticalHitLead', text: 'charts.gunProcess.criticalHit', ref: 'SK4 6.1' },
  { leadText: 'charts.gunProcess.rofLead', text: 'charts.gunProcess.rof', ref: 'SK4 1.2.4.1' },
  { leadText: 'charts.gunProcess.intensiveLead', text: 'charts.gunProcess.intensive', ref: 'SK4 3.2.4' },
  { leadText: 'charts.gunProcess.malfunctionLead', text: 'charts.gunProcess.malfunction', ref: 'SK4 6.12' },
  { leadText: 'charts.gunProcess.gunHitLead', text: 'charts.gunProcess.gunHit', ref: 'SK4 6.7' },
  { leadText: 'charts.gunProcess.emplacedLead', text: 'charts.gunProcess.emplaced', ref: 'SK4 6.3–6.4' },
];

// ------------------------------------------------------------------------------------ Sequence of Play

/** `abbr` names the phase as the rules abbreviate it, and keys its row; `abbrText` is shown instead when it is a word. */
export const SEQUENCE: { abbr: string; abbrText?: ChartText; name: ChartText; who: ChartText; ref?: string; steps: Bullet[] }[] = [
  {
    abbr: 'RPh',
    name: 'charts.sequence.rally',
    who: 'charts.sequence.whoBothAttackerFirst',
    ref: 'SK1 3.1',
    steps: [
      { text: 'charts.sequence.rallyReinforcements' },
      { text: 'charts.sequence.rallyRecover' },
      { text: 'charts.sequence.rallySelf' },
    ],
  },
  {
    abbr: 'PFPh',
    name: 'charts.sequence.prepFire',
    who: 'charts.sequence.whoAttacker',
    ref: 'SK1 3.2.2',
    steps: [
      { text: 'charts.sequence.prepFireMark' },
      { text: 'charts.sequence.prepFireGuns', ref: 'SK4' },
    ],
  },
  {
    abbr: 'MPh',
    name: 'charts.sequence.movement',
    who: 'charts.sequence.whoAttackerMoves',
    ref: 'SK1 3.3',
    steps: [
      { text: 'charts.sequence.movementStacks' },
      { text: 'charts.sequence.movementDefender', ref: 'SK1 3.3.1' },
      { text: 'charts.sequence.movementResidual' },
    ],
  },
  {
    abbr: 'DFPh',
    name: 'charts.sequence.defensiveFire',
    who: 'charts.sequence.whoDefender',
    ref: 'SK1 3.4',
    steps: [
      { text: 'charts.sequence.defensiveFinal' },
      { text: 'charts.sequence.defensiveCounters' },
    ],
  },
  {
    abbr: 'AFPh',
    name: 'charts.sequence.advancingFire',
    who: 'charts.sequence.whoAttacker',
    ref: 'SK1 3.5',
    steps: [
      { text: 'charts.sequence.advancingHalf' },
      { text: 'charts.sequence.advancingMoved', ref: 'SK4 3.5' },
      { text: 'charts.sequence.advancingCounters' },
    ],
  },
  {
    abbr: 'RtPh',
    name: 'charts.sequence.rout',
    who: 'charts.sequence.whoAttackerFirst',
    ref: 'SK1 3.6',
    steps: [{ text: 'charts.sequence.routSteps' }],
  },
  {
    abbr: 'APh',
    name: 'charts.sequence.advance',
    who: 'charts.sequence.whoAttacker',
    ref: 'SK1 3.7',
    steps: [{ text: 'charts.sequence.advanceSteps' }],
  },
  {
    abbr: 'CCPh',
    name: 'charts.sequence.closeCombat',
    who: 'charts.sequence.whoBoth',
    ref: 'SK1 3.8',
    steps: [{ text: 'charts.sequence.closeCombatSteps' }],
  },
  {
    abbr: 'Turn',
    abbrText: 'charts.sequence.turnAbbr',
    name: 'charts.sequence.turnRecord',
    who: 'charts.sequence.whoBoth',
    ref: 'SK1 3.9',
    steps: [{ text: 'charts.sequence.turnRecordSteps' }],
  },
];

// ------------------------------------------------------------------------------------ AFV counter

/**
 * How a mark is printed on the counter, so the key can draw it: boxed, circled, red, on a white disc,
 * over- or underlined; or one of the MP backgrounds that say what kind of vehicle it is.
 */
export type MarkStyle =
  | 'sq' | 'ring' | 'red' | 'disc' | 'over' | 'under' | 'rof' | 'rofWhite'
  | 'tracked' | 'truck' | 'ht' | 'ac' | 'sledge';
export interface Mark {
  t: string;
  s?: MarkStyle;
  /** Printed before the mark, unstyled ("B" before a circled B#). */
  pre?: string;
  /** Superscript after it ("s" for amphibious MP, "R#" for a rear MG). */
  sup?: string;
}
export interface AfvKeyRow {
  m: Mark[];
  label: ChartText;
  ref?: string;
}
/** One area of the counter: its number on the diagram, an example as printed, and the key to its marks. */
export interface AfvKey {
  n: number;
  title: ChartText;
  ref?: string;
  example: { m: Mark[]; text: ChartText };
  rows: AfvKeyRow[];
  notes?: ChartText[];
}

/** The AFV counter, area by area (after Neal Ulen's AFV Cheat Sheet v1.3; rule numbers are the ASLRB's, SK4 beside). */
export const AFV_KEYS: AfvKey[] = [
  {
    n: 1,
    title: 'charts.afvKey.identifierTitle',
    ref: 'SK4 7.6',
    example: { m: [{ t: 'A', s: 'sq' }], text: 'charts.afvKey.identifierExample' },
    rows: [
      { m: [{ t: '#' }], label: 'charts.afvKey.pressureNormal', ref: 'D1.42' },
      { m: [{ t: '#', s: 'sq' }], label: 'charts.afvKey.pressureLow', ref: 'D1.41' },
      { m: [{ t: '#', s: 'ring' }], label: 'charts.afvKey.pressureHigh', ref: 'D1.43' },
    ],
  },
  {
    n: 2,
    title: 'charts.afvKey.movementTitle',
    ref: 'SK4 1.2.7, 3.3.2',
    example: { m: [{ t: '13', s: 'tracked' }], text: 'charts.afvKey.movementExample' },
    rows: [
      { m: [{ t: '13', s: 'tracked' }], label: 'charts.afvKey.tracked', ref: 'D1.13' },
      { m: [{ t: '13', s: 'ht' }], label: 'charts.afvKey.halfTrack', ref: 'D1.14' },
      { m: [{ t: '13', s: 'truck' }], label: 'charts.afvKey.truck', ref: 'D1.15' },
      { m: [{ t: '13', s: 'ac' }], label: 'charts.afvKey.armoredCar', ref: 'D1.12' },
      { m: [{ t: '13', s: 'sledge' }], label: 'charts.afvKey.airSledge' },
      { m: [{ t: '#' }], label: 'charts.afvKey.mp', ref: 'D1.1' },
      { m: [{ t: '#', s: 'red' }], label: 'charts.afvKey.breakdown', ref: 'D2.5' },
      { m: [{ t: '#', sup: 's' }], label: 'charts.afvKey.amphibious', ref: 'D1.1' },
    ],
  },
  {
    n: 3,
    title: 'charts.afvKey.armorTitle',
    ref: 'SK4 7.1',
    example: { m: [{ t: '8', s: 'red' }, { t: '4', s: 'sq' }], text: 'charts.afvKey.armorExample' },
    rows: [
      { m: [{ t: '#' }], label: 'charts.afvKey.af', ref: 'D1.6' },
      { m: [{ t: '#', s: 'red' }], label: 'charts.afvKey.larger', ref: 'D1.7' },
      { m: [{ t: '#', s: 'disc' }], label: 'charts.afvKey.smaller', ref: 'D1.7' },
      { m: [{ t: '#', s: 'ring' }], label: 'charts.afvKey.inferior', ref: 'D1.64' },
      { m: [{ t: '#', s: 'sq' }], label: 'charts.afvKey.superior', ref: 'D1.63' },
      { m: [{ t: '★' }], label: 'charts.afvKey.unarmored', ref: 'D1.21' },
    ],
    notes: ['charts.afvKey.ladder'],
  },
  {
    n: 4,
    title: 'charts.afvKey.breakdownTitle',
    ref: 'SK4 7.2, 7.2.1',
    example: { m: [{ t: 'B11' }], text: 'charts.afvKey.breakdownExample' },
    rows: [
      { m: [{ t: 'B#' }], label: 'charts.afvKey.breakdownNumber', ref: 'D3.7' },
      { m: [{ pre: 'B', t: '#', s: 'ring' }], label: 'charts.afvKey.lowAmmo', ref: 'D3.71' },
    ],
  },
  {
    n: 5,
    title: 'charts.afvKey.rofTitle',
    ref: 'SK4 1.2.4.1',
    example: { m: [{ t: '1', s: 'rof' }], text: 'charts.afvKey.rofExample' },
    rows: [
      { m: [{ t: '#', s: 'rof' }], label: 'charts.afvKey.rof', ref: 'C2.24' },
      { m: [{ t: '#', s: 'rofWhite' }], label: 'charts.afvKey.multipleHits', ref: 'C3.8' },
    ],
  },
  {
    n: 6,
    title: 'charts.afvKey.maTitle',
    ref: 'SK4 7.2, 6.8',
    example: { m: [{ t: '75(20)' }], text: 'charts.afvKey.maExample' },
    rows: [
      { m: [{ t: '##' }], label: 'charts.afvKey.size', ref: 'D1.3' },
      { m: [{ t: '##', s: 'over' }], label: 'charts.afvKey.heOnly', ref: 'C2.21' },
      { m: [{ t: '##', s: 'under' }], label: 'charts.afvKey.apOnly', ref: 'C2.21' },
      { m: [{ t: '##', sup: '*' }], label: 'charts.afvKey.lowVelocity', ref: 'C4.11' },
      { m: [{ t: '##L' }], label: 'charts.afvKey.highVelocity', ref: 'C4.12' },
      { m: [{ t: '##LL' }], label: 'charts.afvKey.veryHighVelocity', ref: 'C4.13' },
      { m: [{ t: '(##)' }], label: 'charts.afvKey.ife', ref: 'C2.29' },
    ],
    notes: ['charts.afvKey.specialAmmo'],
  },
  {
    n: 7,
    title: 'charts.afvKey.mgTitle',
    ref: 'SK4 7.8',
    example: { m: [{ t: '2/-/4' }], text: 'charts.afvKey.mgExample' },
    rows: [
      { m: [{ t: '#/#/#' }], label: 'charts.afvKey.mgPositions', ref: 'D1.8' },
      { m: [{ t: '#', sup: 'R#' }], label: 'charts.afvKey.rearMg', ref: 'D1.81' },
      { m: [{ t: '#' }], label: 'charts.afvKey.mgFp' },
      { m: [{ t: '-' }], label: 'charts.afvKey.noMg' },
      { m: [{ t: '#', s: 'disc' }], label: 'charts.afvKey.fixedBmg', ref: 'D1.81' },
      { m: [{ t: '(R)BMG' }], label: 'charts.afvKey.bmg' },
      { m: [{ t: '(R)CMG' }], label: 'charts.afvKey.cmg' },
      { m: [{ t: 'AAMG' }], label: 'charts.afvKey.aamg' },
    ],
    notes: [
      'charts.afvKey.noRof',
      'charts.afvKey.mgBreakdown',
      'charts.afvKey.aamgCe',
      'charts.afvKey.noAamg',
    ],
  },
];

/** Turret types (SK4 7.2): the line around the vehicle depiction. */
export const TURRET_TYPES: { kind: 'NT' | 'T' | 'ST' | 'RST' | '1MT'; name: ChartText; ref: string; text?: ChartText }[] = [
  { kind: 'NT', name: 'charts.turret.nt', ref: 'D1.33', text: 'charts.turret.ntText' },
  { kind: 'T', name: 'charts.turret.t', ref: 'D1.31', text: 'charts.turret.tText' },
  { kind: 'ST', name: 'charts.turret.st', ref: 'D1.32', text: 'charts.turret.stText' },
  { kind: 'RST', name: 'charts.turret.rst', ref: 'D1.321', text: 'charts.turret.rstText' },
  { kind: '1MT', name: 'charts.turret.oneMan', ref: 'D1.322', text: 'charts.turret.oneManText' },
];
