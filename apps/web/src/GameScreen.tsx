import { reserveWeaponAssignments } from './game/setupReserve';
import { orderUnits } from './game/orderUnits';
import { declaredFireMarker } from './game/fireMarkers';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Action, Decision, GameState, HexId, Piece, PieceId, QueryEnv, SideId } from '@asl/engine';
import { fixtureActions } from '@asl/content';
import {
  adjacentLocs,
  overstackEntryMf,
  scenarioRuleset,
  sideToward,
  attackFp,
  buildAttack,
  buildAttacks,
  fpNotes,
  cavesParams,
  caveLoc,
  isCaveLoc,
  hexOfLoc,
  levelOfLoc,
  locOf,
  moveLoc,
  BLAZE_ESCAPE_DECISION,
  blazeAt,
  burnable,
  clearanceDrm,
  clearers,
  EC_NAME,
  ecState,
  escapeDestinations,
  fireNumbers,
  fireView,
  flamesAt,
  kindleIllegal,
  kindlers,
  kindlingDrm,
  molCapable,
  molCheckDrm,
  molNeed,
  rubbleView,
  trailBreaksAt,
  fortState as fortificationsState,
  beltHexes,
  type MineBelt,
  partialTbsAt,
  WIND_NAME,
  windOf,
  locationAt,
  locationsOf,
  controlChits,
  controlMatters,
  defOf,
  defaultVca,
  directorIllegal,
  isRofShot,
  fireMarker,
  finalFireMarker,
  hideIllegal,
  hiddenUnitsParams,
  entryAfterFireParams,
  compulsoryHidden,
  gameTurns,
  revealedLength,
  inPlay,
  digInParams,
  deployableSquads,
  deployQuota,
  DEPLOYED_FROM,
  setupDeployParams,
  squadsDeployed,
  ssrHexAttacks,
  artilleryMissions,
  artilleryImpact,
  artilleryObservers,
  setupAnchorProgress,
  isGoodOrder,
  iftColumn,
  moveState,
  objectiveAreas,
  roadBonusEarned,
  assaultMoving,
  isOrchardRoad,
  isWoodsRoad,
  firstFireTargets,
  firstFireTargetsAt,
  acrossSide,
  sideHex,
  bypassPlan,
  cornerBetween,
  cornerLabel,
  cornerOffset,
  hexPixel,
  movingInfo,
  pendingRouts,
  ROUT_BAR_TEXT,
  planRout,
  defaultPlacement,
  defaultSwAssignment,
  weaponDropIllegal,
  FORTIFY_DECISION,
  fortifiableBuildings,
  fortifiableLocations,
  fortifiedKnownTo,
  fortifiedParams,
  fortifiedState,
  hasDm,
  fortifiedView,
  fortifyIllegal,
  breachIllegal,
  BREACH_SIDE_DECISION,
  personnelAt,
  personnelInHex,
  piecesToPlace,
  placementHexes,
  entryHexesOf,
  exitHexes,
  exitHexesEver,
  placementIllegal,
  reserveIllegal,
  reserveRuleFor,
  swAssignmentIllegal,
  routEscorts,
  activeRout,
  activeRoutEnds,
  routMfLeft,
  swHeldBy,
  terrainOf,
  unpossessedSwAt,
  chartLabel,
  pendingVariableReinforcements,
  entryOrderDrPending,
  entryOrderDrParams,
  forceChartParams,
  forceChartResult,
  weatherOf,
  withoutSecrets,
  coveredArc,
  gun as gunDef,
  gunIdent,
  vehicle as vehicleDef,
  moverDef,
  moverVca,
  smokeDispenser,
  vehicleEntryTerrain,
  vehicleIfe,
  turretTurnFor,
  hullTurnFor,
  ordnanceDirectorIllegal,
  swDirectorIllegal,
  ordnanceOf,
  mgAsOrdnance,
  mgHelperIllegal,
  shotWeaponOf,
  pfCap,
  pfCheckDrm,
  pfCheckNeedText,
  pfIllegal,
  pfMaxRange,
  pfUnitIllegal,
  pfUsed,
  AMMO_NAME,
  ammoStatus,
  defaultAmmo,
  gunFirstFireMode,
  gunHeldBy,
  isFixedWeapon,
  isKnownTo,
  isVisibleTo,
  isWeaponDef,
  rofChoices,
  snapWhyNot,
  rofDeclineResidual,
  type FireDeclaration,
  type MoveState,
  type FireMode,
  type OrdnanceShot,
  type ScenarioDef,
  type RoutReason,
  routStepStrands,
  type Statics,
  type TargetType,
  type AmmoKind,
  SNIPER_EXT,
  type SniperState,
} from '@asl/rules';
import { caChangeFor, directedShotOptions, fireEntryLabel, gunHexOf, pillboxArcLabel, pillboxCaToward, shotAmmo, shotOptions, smcGunWays, smcWayShots, gunShotDirectors, gunShotHints, ifePreview, spineLabel, spineToward, thPreview, type SmcGunWay } from './game/ordnance';
import { screenViewer } from './game/visibility';
import { czAlwaysAsks, czOrderEntries, czPromptChoices, czWindowBadge, czWindowTitle, standingChoice, useCzPrefs, type CzReader } from './game/czWindows';
import { CZ5_DEF_ID, CZ_CA, CZ_CLAIM, CZ_DEF_ID, CZ_SIDE_KEY, CZ_WINDOW, czSecretFree, czSetupAreaRefusal, isCz, type Cz58Dummy, MOPUP_GUARD_DECISION, SEARCH_HEXES_DECISION, czWindowData, mmc as mmcOf, searchHexesData, sideNameOf, stripWatchers, type CzChoice, type CzMode } from '@asl/rules';
import { guardHandles, leaveOutStep, mopUpEntry, mopUpWith, searchEntry, searchedThisPhase, toggleLeaveOut } from './game/searchEntries';
import { emptyBook, noteShown, noteView, type LastSeenBook } from './game/lastSeen';
import { advanceTos, clickLoc } from './game/clickLoc';
import { clickDestination, destinationEntries, destinationMarks, destinationPreview } from './game/routDesignation';
import { withdrawClick, withdrawHover, withdrawMarks } from './game/ccWithdrawal';
import { chargeHardenEntries, chargeTargetClick, chargeTargetHover, chargeTargetView, keepEntries, keepMark } from './game/charge';
import { carryEntries, hardenCauseText, hardenEntries, hardenMark, hardenQuestion, heroicFireWays, mayDirect } from './game/heatOfBattle';
import { elrShown, integrityCell, regainAsk } from './game/integrity';
import { choiceMarks, noQuarterBadges, prisonerEntries, surrenderClick, surrenderHover, surrenderView, type PrisonerEntry } from './game/prisoners';
import { counterImage, markerImage } from './game/assets';
import { hasLeftMap, streetBuildings } from '@asl/rules';
import { DirectorPicker, GunComposer } from './panels/GunComposer';
import type { SmokeThrow } from '@asl/rules';
import { DISRUPTED_NO_LOW_CRAWL, VOL_BREAK_DECISION, ammoShortage, isDisrupted } from '@asl/rules';
import { maBffRefusal, maRmgRefusal, recallPrepRefusal, vehicleMgUnavailable, entrenchDrm, entrenchHexIllegal, entrenchers, entrenchmentKnownTo, entrenchmentMf, entrenchmentName, entrenchmentRoom, isEntrenched, smc, stackEntrenchment, mineStepChoices, mineTbThrough, removeMinesIllegal, sideToward as mineSideToward, lastMineAttacks } from '@asl/rules';
import { WIRE_DROP_DECISION, HD_CHOICE_DECISION, hullDownLabel, shotHullDown, WA_RPH_DECISION, CLEARANCE_RULE, roadblockBetween, clearanceCandidates, hasWa, lastWireExit, roadblockObstacles, stackWire, taskDrm, type ClearanceKind, type WireExitResult } from '@asl/rules';
import { enemyVehicleAt, shotContext } from '@asl/rules';
import { isCommissarCounter, humanWaveState, hwPending, hwWindowIllegal, hwWindowsPending, ACQ_CHOICE_DECISION, CONCEAL_RTPH_DECISION, backblastFrom, mmc, squadEquivalents, LEADER_PTC_DECISION, ONCE_DR_DECISION, actionIllegal, onceDrRules, ordnanceWeaponIllegal, ordnanceShotLimit, banzaiStepRefusal, banzaiSteps, banzaiState, banzaiWindowsPending, concealRtphUnits, concealmentActive, declareIllegal as banzaiIllegal, dcChargeOptions, isJapanese, obConcealment, redactState } from '@asl/rules';
import { SEWER_LOST_DECISION, manholeUsable, sewerDestinations, sewerEmergeIllegal, sewerEnterIllegal, sewerState, sewersParams } from '@asl/rules';
import { isRoofLoc } from '@asl/rules';
import { crestEntries, obaHudModules, obaWheelEntries, tunnelEntries, wpGrenadeEntries, type GroupedWheelOption, type SimpleWheelOption } from './game/chaptersBcEntries';
import { firstFireChapterDEntries, hexVehicleChapterDEntries, movingVehicleChapterDEntries } from './game/chapterDEntries';
import { hexAdExtrasEntries, movingVehicleAdExtrasEntries } from './game/chaptersAdExtrasEntries';
import { hexEfgEntries } from './game/chaptersEfgEntries';
import { ewdMoveHint } from './game/nationality';
import { counterTerrainIllegal, defaultFortPlacement, fortArea, fortCounters, fortKindName, fortPlaceIllegal, fortPools, fortSetupIllegal, fortificationView, fortificationsParams, hipIllegal, isPillboxLoc, roadblockExtension, type FortPlacement } from '@asl/rules';
import { CZ_OVR_DECISION, FIRE_LANE_ORDER_DECISION, MANDATORY_TPBF, OFFBOARD_SETUP_DECISION, OVR_EVADE, OVR_PLACE, entryCz, isPlacementHex, obCz } from '@asl/rules';
import { SNIPER_CHOICE_DECISION, SNIPER_PLACE_DECISION, SNIPER_REPOSITION_DECISION, currentSan, sniperPlaceIllegal } from '@asl/rules';
import { sniperChoiceUi, sniperHudMark, sniperOrderEntries, sniperPlaceUi } from './game/sniper';
import { EXIT_ENTRY, EXIT_HINT, previewMovingSelection, dashEndHexes, dashEntry, dashTargets, evadeEntries, lateDoubleTimeEntries, minimumMoveNote, moveEndsItself, moveIntoEntry, ovrStep, shortName as moveShortName, tpbfPanel } from './game/movementEntries';
import { advanceNote, overstackBadges, overstackStepNote, vehicleTargets } from './game/overstacking';
import { ccStateOf, isGroundLoc, arcSpine, bunkerTrenches, inPillboxCa, pillboxCcUnits, pillboxKnownToSide, pillboxLoc, pillboxMf, possiblePillbox } from '@asl/rules';
import { BoardView, type BoardOverlay, type FireHex, type FortHex, type FortifiedHex, type HexBadge, type HexControl, type Placement, type RubbleHex } from './board/BoardView';
import { ActionWheel, action, group, type WheelItem } from './board/ActionWheel';
import { mgAfvInReach } from './game/mgAfv';
import { StackPeek, hasPeek, stackIn } from './board/StackPeek';
import { NATION, PHASE_NAME, defLabel, describeEvents, hexNamer, humanize, phaseSections, pieceLabel } from './game/describe';
import { drmHeadline, targetDrmRange, targetOwnDrms } from './game/targetDrm';
import { LogSections } from './game/LogEntries';
import { pillboxRoutMarks } from './game/pillboxRout';
import { RofChoice, type RofChoiceItem } from './panels/RofChoice';
import { dcPlacement as dcPlacementOf, dcTargets as dcTargetsOf } from './game/dcTargets';
import { bffWheelKind } from './game/bffWheel';
import { gunHipRefusal, setupHidden, setupHip } from './game/gunHip';
import { dmChoices, type DmChoice } from './game/dmChoice';
import { forcedWreck, wreckChoices } from './game/wreckChoice';
import { SMOKE_DISPENSER_MPH_ONLY, turnAndFireHint, turnEntries, turnWithoutFiringLabel } from './game/vehicleEntries';
import { offboardShown as offboardHexesShown, offboardStepKey } from './game/offboard';
import { caveFireTarget } from './game/caveFire';
import { ftAfvHint, ftAfvTargets, ftUnseenTargets, isLoneFt, wheelDecl } from './game/ftTarget';
import { MOL_HANDLE_DIST, kindleMolNote, molEntries, molHandles, type MolEntry } from './game/molotov';
import { locationTasks } from './game/locationTasks';
import { waUnitsHere } from './game/wallAdvantage';
import { liveSwAssignment, provisionalDetonator } from './game/setDcSetup';
import { dcThrowEntries, dcThrowHandles, detonateEntries, locWords, setDcEntry, setDcLeaderHandles, setDcSetterHandles, type DcThrowEntry, type SetDcEntry, type SetDcSetter } from './game/demolition';
import { detonatorLines, ownSetDcAt } from './game/detonatorLine';
import { setDcRecordOf, setDcRecords, setDcArea, setDcParams, setDcPlaceIllegal, setDcPool, type SetDcPlacement } from '@asl/rules';
import { passRefusal } from './game/passRefusal';
import { recoverRefusal } from './game/recoverRefusal';
import { routWaitHint } from './game/routWait';
import { groupRallyRefusals, rallyRefusals, selfRallyRefusals } from './game/rallyRefusal';
import { appearMix, appearWords } from './game/appear';
import { moverHex, turnSpineToward } from './game/vehicleTurn';
import { staleFire, weaponHolder } from './game/staleFire';
import { keepsTicks } from './game/stackClick';
import { resumedSubgroup } from './game/moveResume';
import { addToGroupBlocked, aimsAt, OFFBOARD_NO_FIRE, beyondRange, blindFireOffered, fireLeaders, firstFireLeftOut, fireSelectable, leaderSwBarred, rofRepeat, swCarriers, withinRange } from './game/fireSelection';
import { endPhaseWarning, type EndPhaseWarning } from './game/endPhaseGuard';
import { oppEntries } from './game/opportunityFire';
import { sprayEntries, sprayGroupItems, sprayRefusal } from './game/sprayingFire';
import { FieldOfFireDialog } from './game/FieldOfFireDialog';
import { withUnambiguousFieldOfFire, fieldOfFireChoices, arcNote, mgFieldsOfFire, mgWheelEntries, laneDrawings, laneGrainHints, lanePills, lanePreviews, laneSnapChoices, nextLaneId, orderDrawings, orderHandles, placementFor, placementHandles, placementsAt, previewDrawing, sprayLaneEntries, weaponEntries } from './game/mgRules';
import { Modal } from './ui/Modal';
import { useStackCardHold } from './settings/stackCardHold';
import { deployEntries, type DeployEntry, type DeployOption } from './game/deployEntries';
import { comeOutEntries } from './game/hipEntries';
import { concealEntryHint, concealEntryLabel, cz58SetupEntries, type CzDraft } from './game/cz58Entries';
import { moveBadgeText, movesAsEntries } from './game/cz58Move';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { formatAuditReport, runLiveAuditSummary, type AuditSummary } from './game/liveAudit';
import type { MapPoint, Session } from './game/session';
import type { InkStroke } from './board/ink';
import { SetupTray, type TrayGroup } from './panels/SetupTray';
import { SetupWeaponAssignments } from './panels/SetupWeaponAssignments';
import { FortTray, fortMarker, type FortSpec } from './panels/FortTray';
import { useScatterPlanner } from './panels/ScatterPlanner';
import { useEntryGroupsPicker } from './panels/EntryGroupsPicker';
import { useEntryTurnsPicker } from './panels/EntryTurnsPicker';
import { useEntryStretchPicker } from './panels/EntryStretchPicker';
import { useGameLengthPicker } from './panels/GameLengthPicker';
import { StackInspector } from './panels/StackInspector';
import { ConnectionBox } from './panels/ConnectionBox';
import { CloseCombat } from './panels/CloseCombat';
import { gurkhaHthEntry } from './game/gurkha';
import { BriefingDialog, EDGE_NAME, VictoryPanel, edgeWords, setupRule } from './panels/Briefing';
import { CasualtyLedger, sideTally } from './panels/CasualtyLedger';
import { Hud } from './hud/Hud';
import { PhaseWheel, resetWheel } from './fx/PhaseWheel';
import { DiceLog, DiceTray } from './fx/DiceTray';
import { chooseTrayDock, sniperAvoidHexes, sniperAvoidWords, type TrayDock } from './fx/trayDock';
import { CalloutBanner, GameOver, YourCall, type AarCue } from './fx/Overlays';
import { gameOverText } from './game/gameOver';
import { banzaiCandidates, toggleBanzaiHex } from './game/banzaiDraft';
import { hwAutoStep, hwClickAt, hwDeclareEntry, hwDraftView, hwEligible, hwGrainDrawings, hwMarks, hwOpenEntry, hwPanel, hwPanelUnits, hwStepper, hwTargetAt, hwUnitEntries, hwWindowEntry, offersHumanWave, toggleHwHex, type HwDraft, type HwGrainDrawing as HwGrainLine } from './game/humanWave';
import { commissarDutyLines, commissarOwes, commissarRallyEntries, commissarSetupEntries, isCommissarRallyAll } from './game/commissar';
import type { MatchAwards } from '@asl/platform';
import { DICE_LOG_LIMIT, useGameFx } from './fx/useGameFx';
import { usePresentation } from './game/presentation';
import { playSfx } from './audio/engine';
import { SettingsPanel } from './settings/SettingsPanel';
import { ShortcutsDialog } from './panels/Shortcuts';
import { ChartsDialog } from './panels/Charts';
import { useFollowAction, useFxLevel, useStackCard, useWeatherFx, useYourCallStrip } from './fx/settings';
import { hexsideScreenAngle, northScreenAngle, weatherFxKind, windScreenAngle } from './game/weatherView';
import { CompassRose } from './hud/CompassRose';
import { HudTools } from './deployment';
import { useNow } from './ui/time';
import { t, tx, type MessageKey } from './i18n';

/** The Covered Arc ring of a setup's 5/8" Dummy stack (ASLRB A12.11) is keyed by its hex: `cz58:<hex>`. */
const CZ58_RING = 'cz58:';

interface Props {
  scenario: ScenarioDef;
  session: Session;
  /** The match this is; the way the map is turned is remembered per match on this device. */
  matchId?: string;
  /**
   * The key the map's orientation is remembered under in this browser, when it is not the match id: a replay or a
   * watched match (no `matchId`) keeps the viewer's rotation from one visit to the next.
   */
  viewKey?: string;
  /** Back to the lobby. A persisted game stays where it is. */
  onQuit(): void;
  /**
   * Told whether the screen is busy showing something the player should see first: results still
   * being revealed, or the phase wheel turning (a computer opponent waits for it).
   */
  onResolvingChange?(busy: boolean): void;
  /**
   * Told what the screen shows of the game: whether it is still revealing results, and whose decision it shows (null when
   * none), for the position `seq` (the real state's). An online match's bar reads this, not the latest position, so it
   * never runs ahead of the board.
   */
  onShown?(shown: { resolving: boolean; owner: string | null; seq: number }): void;
  /** The Slow pace of a game against the computer: results the player reads (Close Combat) stay up longer. */
  slow?: boolean;
  /** A column between the board and the orders panel, e.g. the table chat rail. */
  aside?: ReactNode;
  /** The after action report's place on the victory screen (see GameOver). */
  aar?: AarCue | null;
  /** What the match did for this player's decorations, once the server has scored it. */
  awards?: MatchAwards | null;
  /** The victory screen's way out, when it is not the Lobby (a season battle goes back to its campaign). */
  quitLabel?: string;
  /** Who plays each side, for the top bar (see `seatNames`). */
  players?: Record<string, string>;
  /** More settings for this screen, shown at the foot of the Settings dialog (a commentator's switch). */
  settingsExtra?: ReactNode;
  /** A commentator's board: their tools on the map (see superSpectator/). */
  ss?: SsScreen;
}

/** What a commentator's board adds to the screen. */
export interface SsScreen {
  /** Ink on the map. */
  ink: InkStroke[];
  /** The pen, while drawing: a press on the map draws instead of panning. */
  pen: { color: number; width: number } | null;
  onInk(stroke: { color: number; width: number; points: number[] }): void;
  /** A click on a hex for a commentator's tool: 'ping' pings it, true means the tool took it, false lets the screen have it. */
  onHexClick(hex: HexId, e: { shift: boolean; at: MapPoint }): boolean | 'ping';
  /** Shown over the board pane: the LIVE / REWOUND / VIRTUAL banner and the card of the check being looked at. */
  banner: ReactNode;
  /** Hexes a check lights (firers, target), by colour. */
  marks: Map<HexId, number>;
  /** The LOS thread of a check, drawn growing from its firer. */
  checkLos: { key: number; from: HexId; to: HexId; clear: boolean; blockedAt?: { x: number; y: number } } | null;
  /** Tints the board pane's frame: red for a virtual board, amber for a rewound one. */
  status: 'live' | 'rewound' | 'virtual';
  /** The virtual board's Move tool: the counter a press on a hex picks up (its stack goes with it), and where it is dropped. */
  drag?: { piece(hex: HexId, e: { shift: boolean }): string | null; drop(hex: HexId, piece: string): void };
  /** The danger map: each hex's colour (drawn over the counters). */
  heat?: { hex: HexId; color: number }[] | null;
  /** The hex under the pointer (the danger map's readout). */
  onHover?(hex: HexId | null): void;
  /** Counters or markers left off, from the commentators' controls. */
  hideUnits: boolean;
  hideMarkers: boolean;
}

const VIEW_KEY = (matchId: string) => `asl.view.${matchId}`;

/** Quarter turns the player had the map turned by when this match was last open here. */
function readQuarterTurns(matchId: string | undefined): number {
  if (!matchId) return 0;
  try {
    const n = Number(localStorage.getItem(VIEW_KEY(matchId)));
    return Number.isInteger(n) ? n : 0;
  } catch {
    return 0;
  }
}

const SIDE_KEY = 'asl.sideCollapsed';

/**
 * The orders panel folded away to a strip, for a small screen. Remembered in this browser; the page root carries it
 * as a class, since the panel's width (--side-w) also places things outside the game screen.
 */
function useSideCollapsed(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(SIDE_KEY) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    document.documentElement.classList.toggle('side-collapsed', on);
    return () => document.documentElement.classList.remove('side-collapsed');
  }, [on]);
  const set = useCallback((v: boolean) => {
    setOn(v);
    try {
      localStorage.setItem(SIDE_KEY, v ? '1' : '0');
    } catch {
      /* private mode etc.: not remembered */
    }
  }, []);
  return [on, set];
}

const GREEN = 0x5fd35f;
const RED = 0xe0504a;
const BLUE = 0x5aa0ff;
const AMBER = 0xf0b030;
const VIOLET = 0xb07cf0;
const TEAL = 0x3cc8b4;
/** Full ASL: a rout destination that may be designated (ASLRB A10.51), lit fainter than the one designated. */
const TEAL_FAINT = 0x2c8679;
/** Full ASL: an equidistant berserk charge target the owner may pick (ASLRB A15.43), lit faintly. */
const CHARGE_FAINT = 0x9a4a3a;
/** A router with no building or woods in reach this RtPh has no ROUT END hexes to make for (SK1 3.6). */
const NO_SHELTER = 'screen.rout.noShelter' as const satisfies MessageKey;
/** The counter kind named in a combined CC Reaction Fire's hint (SK4 3.3.4, 3.8). */
const REACTION_KIND = { squad: 'screen.reaction.kindSquad', hs: 'screen.reaction.kindHs', crew: 'screen.reaction.kindCrew' } as const satisfies Record<string, MessageKey>;
/** How long (ms) a hex's Close Combat results stay up at the Slow pace (7 s otherwise; Close dismisses them sooner). */
const CC_LINGER_SLOW = 11000;

const FIRE_MODE: Record<string, FireMode> = { PFPh: 'prep', DFPh: 'final', AFPh: 'advancing' };
/** Ping colours: one per player by seat order, chosen to stand out on any terrain (none is a map colour); the last is a spectator's. */
const PING_COLORS = [0xff2fd6, 0x19e8ff, 0xfff23a];

/** The game screen; a render error anywhere in it shows a notice to try again or reload, not a blank page. */
/** What a side forfeits by confirming its setup with counters unplaced (the `fortifications` special rule): one line per pool. */
function fortLeftovers(left: ReturnType<typeof fortPools>): string[] {
  const out: string[] = [];
  if (left.foxholes > 0) out.push(t('screen.fortLeft.foxholes', { count: left.foxholes }));
  if (left.trenches > 0) out.push(t('screen.fortLeft.trenches', { count: left.trenches }));
  if (left.ditch > 0) out.push(t('screen.fortLeft.ditches', { count: left.ditch }));
  if (left.wire > 0) out.push(t('screen.fortLeft.wire', { count: left.wire }));
  if (left.roadblocks > 0) out.push(t('screen.fortLeft.roadblocks', { count: left.roadblocks }));
  if (left.pillboxes.length > 0) out.push(t('screen.fortLeft.pillboxes', { count: left.pillboxes.length }));
  if (left.factors > 0) out.push(t(left.factors >= 6 ? 'screen.fortLeft.apFactors' : left.at && left.factors >= 3 ? 'screen.fortLeft.apFactorsAtOnly' : 'screen.fortLeft.apFactorsTooFew', { count: left.factors }));
  if (left.known > 0) out.push(t(left.known < 6 ? 'screen.fortLeft.knownFactorsTooFew' : 'screen.fortLeft.knownFactors', { count: left.known }));
  if (left.dummies > 0) out.push(t('screen.fortLeft.dummies', { count: left.dummies }));
  return out;
}

export function GameScreen(props: Props) {
  return (
    <ErrorBoundary what={t('screen.errorBoundary.what')}>
      <GameScreenView {...props} />
    </ErrorBoundary>
  );
}

function VehicleEntryMp({ hexLabel, destinations, left, check, enter }: {
  hexLabel(hex: HexId): string;
  destinations: ReadonlyMap<HexId, number>;
  left: number;
  check: Session['check'];
  enter: Session['act'];
}) {
  const [to, setTo] = useState<HexId>('');
  const [mp, setMp] = useState('');
  const minimum = destinations.get(to);
  const total = Number(mp);
  const step = minimum !== undefined && total > minimum && total <= left && Number.isInteger((total - minimum) * 2)
    ? { type: 'move.step' as const, to, declared: total }
    : null;
  const refusal = step ? check(step) : null;

  return (
    <form className="row" onSubmit={(e) => {
      e.preventDefault();
      if (step && !refusal && !enter(step)) setMp('');
    }}>
      <span>{t('screen.entryMp.enterHex')}</span>
      <span className="mp-ctl" title={t('screen.entryMp.help')}>
        <select aria-label={t('screen.entryMp.destination')} value={minimum === undefined ? '' : to} onChange={(e) => {
          setTo(e.target.value);
          setMp('');
        }}>
          <option value="">{t('screen.entryMp.chooseHex')}</option>
          {[...destinations].map(([hex, cost]) => <option key={hex} value={hex}>{t('screen.entryMp.option', { hex: hexLabel(hex), cost })}</option>)}
        </select>
        <input aria-label={t('screen.entryMp.total')} type="number" min={minimum === undefined ? undefined : minimum + 0.5} max={left} step={0.5} placeholder={t('screen.entryMp.mp')} disabled={minimum === undefined} value={mp} onChange={(e) => setMp(e.target.value)} />
        <button type="submit" disabled={!step || !!refusal} title={refusal ?? undefined}>{t('screen.entryMp.enter')}</button>
      </span>
    </form>
  );
}

function GameScreenView({ scenario, session, matchId, viewKey, onQuit, onResolvingChange, onShown, slow = false, aside, aar = null, awards = null, quitLabel, players, settingsExtra, ss }: Props) {
  const { engine } = session;
  const [fxLevel, setFxLevel] = useFxLevel();
  // The screen shows the game as far as the dice have been revealed (see usePresentation).
  const present = usePresentation(engine, session.state, session.log, fxLevel === 'off', session.seek);
  const state = present.state;
  const resolving = present.resolving;
  const statics = engine.statics as Statics;
  const env: QueryEnv = useMemo(() => engine.env(state), [engine, state]);
  // Hexes as players name them: with their board letter on a map of several boards (two boards may both have an M4).
  const hexLabel = hexNamer(env);
  const realEnv: QueryEnv = useMemo(() => engine.env(session.state), [engine, session.state]);
  const placements: Placement[] = useMemo(
    () =>
      scenario.boards.map((b) => ({
        board: b.board,
        x: Number(b.position.split(',')[0]),
        y: Number(b.position.split(',')[1]),
        ...(b.columns ? { columns: b.columns } : {}),
        ...(b.rows ? { rows: b.rows } : {}),
        ...(b.rotation ? { rotation: b.rotation } : {}),
      })),
    [scenario],
  );
  // Turn the board so the scenario's north is up (the board side the card's north arrow names),
  // plus however many quarter turns the player has added with the map rotate buttons.
  const northUp = { N: 0, E: 270, S: 180, W: 90 }[scenario.compass?.N ?? 'N'];
  const viewId = viewKey ?? matchId;
  const [quarterTurns, setQuarterTurns] = useState(() => readQuarterTurns(viewId));
  useEffect(() => {
    if (!viewId) return;
    try {
      localStorage.setItem(VIEW_KEY(viewId), String(((quarterTurns % 4) + 4) % 4));
    } catch {
      /* private mode etc.: the orientation is simply not remembered */
    }
  }, [viewId, quarterTurns]);
  const rotation = (northUp + quarterTurns * 90 + 360) % 360;
  // Counters hidden to look at the terrain: toggled from the HUD, or held with the T key.
  const [unitsHidden, setUnitsHidden] = useState(false);
  const [peekTerrain, setPeekTerrain] = useState(false);
  // Markers left off the counters (M held, or the HUD toggle), so the counter underneath can be read.
  const [markersHidden, setMarkersHidden] = useState(false);
  const [peekBare, setPeekBare] = useState(false);
  const [objectivesHidden, setObjectivesHidden] = useState(false);
  const [controlMarkersHidden, setControlMarkersHidden] = useState(false);
  // The dice log: the last rolls, pulled back up over the tray. The briefing: the scenario card, over the board.
  const [diceLog, setDiceLog] = useState(false);
  const [briefing, setBriefing] = useState(false);
  // The casualty ledger: the chits behind a side's CVP total, opened from the HUD tally.
  const [ledger, setLedger] = useState<SideId | null>(null);
  /** The current pass handler, for the P key (null when there is nothing to pass on). */
  const passRef = useRef<(() => void) | null>(null);
  /** While one of our vehicles is moving: Q/E turn the hull, A/D the turret (a hexspine each). */
  const vehicleKeysRef = useRef<((key: string) => boolean) | null>(null);
  /** Closes the stack card when one is up; true when it did (Esc). */
  const closePeekRef = useRef<(() => boolean) | null>(null);
  const [shortcuts, setShortcuts] = useState(false);
  const [charts, setCharts] = useState(false);
  // Keyboard: [ and ] turn the map a quarter turn; T (held) hides the counters; M (held) hides the markers on them; L toggles the dice log; B the briefing; C the charts; P passes a First Fire opportunity; ? lists these (ignored while typing in a field).
  useEffect(() => {
    const typing = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
      if (e.key === '[') setQuarterTurns((q) => q - 1);
      else if (e.key === ']') setQuarterTurns((q) => q + 1);
      else if (e.key === 't' || e.key === 'T') setPeekTerrain(true);
      else if (e.key === 'm' || e.key === 'M') setPeekBare(true);
      else if (e.key === 'l' || e.key === 'L') setDiceLog((o) => !o);
      else if (e.key === 'b' || e.key === 'B') setBriefing((o) => !o);
      else if (e.key === 'c' || e.key === 'C') setCharts((o) => !o);
      else if ((e.key === 'p' || e.key === 'P') && passRef.current) passRef.current();
      else if (e.key === '?') setShortcuts((o) => !o);
      else if (e.key === 'Escape' && closePeekRef.current?.()) e.preventDefault();
      else if (vehicleKeysRef.current?.(e.key.toLowerCase())) e.preventDefault();
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key === 't' || e.key === 'T') setPeekTerrain(false);
      if (e.key === 'm' || e.key === 'M') setPeekBare(false);
    };
    const onBlur = () => {
      setPeekTerrain(false);
      setPeekBare(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const [selectedHex, setSelectedHex] = useState<HexId | null>(null);
  const [selected, setSelected] = useState<Set<PieceId>>(new Set());
  const [hoverHex, setHoverHex] = useState<HexId | null>(null);
  // Action wheel (right-click a hex) and the stack peek (linger over a hex).
  /** The action wheel at a hex; `items` replaces the hex's usual entries with a choice to make there (road or woods). */
  const [wheel, setWheel] = useState<{ hex: HexId; at: { x: number; y: number }; items?: WheelItem[]; title?: string } | null>(null);
  /** Where the last wheel opened: the Bypass point picker opens there after a Fire chosen on it. */
  const lastWheelAt = useRef<{ x: number; y: number }>({ x: 420, y: 360 });
  if (wheel) lastWheelAt.current = wheel.at;
  /** Full ASL Bypass (ASLRB A4.3): a corner picked on the map, waiting for the confirm bar (UI option B2). */
  const [bypassPick, setBypassPick] = useState<{ id: string; action: Omit<Action, 'side' | 'decisionId'>; text: string } | null>(null);
  /**
   * Full ASL: Defensive First Fire declared at a stack in Bypass, each firing hex now choosing the point its LOS is
   * traced to (ASLRB A4.34, A6.11; read here as each firing hex choosing its own).
   */
  /**
   * Full ASL Snap Shot (ASLRB A8.15): the declared fire is previewed as a Snap Shot at the hexside the moving stack crossed
   * (`snapAim`); `snapShown` keeps the stack drawn on that hexside while the shot's result is on screen, until the next action.
   */
  const [snapAim, setSnapAim] = useState(false);
  /** Full ASL Spraying Fire (ASLRB A9.5): the second Location of the attack being previewed at `target`, if it is a spray. */
  const [sprayWith, setSprayWith] = useState<string | null>(null);
  /**
   * Full ASL MG rules: the MGs of the declared group that lay a Fire Lane with this Defensive First Fire attack (ASLRB A9.22),
   * the second SMC firing a SMC's MG with him (A9.12), and the Fire Lane placement hovered in the `fireLane` step.
   */
  /** The Fire Lane placement chosen on the map in the `fireLane` step: the counter's hex and, on an Alternate Hex Grain, its side. */
  const [laneSel, setLaneSel] = useState<{ to: HexId; side: 'alt-left' | 'alt-right' } | null>(null);
  /** Full ASL: the hex chosen for the Sniper counter in its placement decision (ASLRB A14.2), before the handle places it. */
  const [sniperSel, setSniperSel] = useState<{ id: string; hex: HexId } | null>(null);
  const [snapShown, setSnapShown] = useState<{ hex: HexId; from: HexId; units: PieceId[] } | null>(null);
  const [pointPick, setPointPick] = useState<{ decl: FireDeclaration; hexes: HexId[]; i: number; chosen: Record<HexId, [HexId, HexId]>; points: [HexId, HexId][] } | null>(null);
  const [peek, setPeek] = useState<{ hex: HexId; at: { x: number; y: number } } | null>(null);
  /** The wheel can be about a whole hex or one chit in the stack card. */
  const [chitWheel, setChitWheel] = useState<{ piece: PieceId; at: { x: number; y: number } } | null>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  /** The board's hex centres in page pixels, and the dice tray, so the tray can stand aside from a Sniper sequence. */
  const hexToClient = useRef<((id: HexId, dx?: number, dy?: number) => { x: number; y: number } | null) | null>(null);
  const trayRef = useRef<HTMLDivElement | null>(null);
  const [trayDock, setTrayDock] = useState<TrayDock>('left');
  /**
   * Hover bookkeeping for the stack card: it appears after a short linger, and stays while the
   * pointer is on the card itself (or a chit wheel from it is open), so chits can be picked.
   */
  const hover = useRef<{
    hex: HexId | null;
    at: { x: number; y: number };
    show: number | null;
    hide: number | null;
    overCard: boolean;
    pinned: boolean;
    /** A click on the hovered hex was deliberate: no card until the pointer visits another hex. */
    clicked: boolean;
    /** The card was closed (its ✕, Esc): not even a fresh linger brings it back until the pointer visits another hex. */
    closed: boolean;
  }>({
    hex: null,
    at: { x: 0, y: 0 },
    show: null,
    hide: null,
    overCard: false,
    pinned: false,
    clicked: false,
    closed: false,
  });
  const PEEK_DELAY = 500;
  /**
   * While a stack is moving the card asks for a longer linger: the moved stack slides in under the
   * pointer after each step, and a card that pops up there sits over the next hex to click.
   */
  const PEEK_DELAY_MOVING = 1000;
  /** Time the pointer has to reach the card after leaving the hex. */
  const PEEK_GRACE = 300;
  const onHexHover = (hex: HexId | null, at: { x: number; y: number }, dragging = false) => {
    ss?.onHover?.(hex);
    const h = hover.current;
    h.at = at;
    // Carrying a counter in setup: the hex is where it may land, not one to inspect. No card opens, and one
    // already up goes (a native drag from the tray gets no pointer events, so it would otherwise outlive the drag).
    if (dragging) {
      if (h.show) clearTimeout(h.show);
      if (h.hide) clearTimeout(h.hide);
      h.show = h.hide = null;
      h.hex = hex;
      h.clicked = true;
      setHoverHex(hex);
      if (!h.pinned) setPeek(null);
      return;
    }
    if (hex === h.hex) {
      // After a click the card stays away while the pointer rests, but a fresh linger on the same
      // hex brings it back (to untick units of a stack just selected). Not while a stack moves:
      // the card would sit over the next hex to click.
      if (hex && h.clicked && !h.closed && !ms) {
        if (h.show) clearTimeout(h.show);
        h.show = window.setTimeout(() => {
          h.clicked = false;
          if (!h.overCard && !h.pinned) setPeek({ hex, at: hover.current.at });
        }, PEEK_DELAY);
      }
      return;
    }
    h.hex = hex;
    h.clicked = false;
    h.closed = false;
    setHoverHex(hex);
    if (h.show) clearTimeout(h.show);
    if (h.hide) clearTimeout(h.hide);
    h.show = null;
    h.hide = window.setTimeout(() => {
      if (!h.overCard && !h.pinned) setPeek(null);
    }, PEEK_GRACE);
    if (hex)
      h.show = window.setTimeout(() => {
        if (!h.overCard && !h.pinned && !h.clicked) setPeek({ hex, at: hover.current.at });
      }, ms ? PEEK_DELAY_MOVING : PEEK_DELAY);
  };
  /** A click on the map is deliberate: drop any pending card and keep it away until the pointer moves on. */
  const peekDismiss = () => {
    const h = hover.current;
    h.clicked = true;
    if (h.show) clearTimeout(h.show);
    h.show = null;
    if (!h.overCard && !h.pinned) setPeek(null);
  };
  const cardEnter = () => {
    hover.current.overCard = true;
  };
  const cardLeave = () => {
    hover.current.overCard = false;
    if (!hover.current.pinned) setPeek(null);
  };
  const closeChitWheel = () => {
    setChitWheel(null);
    hover.current.pinned = false;
    if (!hover.current.overCard) setPeek(null);
  };
  /** Close the stack card (its ✕, or Esc), pointer on it or not: it stays away until the pointer moves to another hex. */
  const closePeek = () => {
    const h = hover.current;
    h.clicked = true;
    h.closed = true;
    h.overCard = false;
    h.pinned = false;
    if (h.show) clearTimeout(h.show);
    h.show = null;
    setChitWheel(null);
    setPeek(null);
  };
  useEffect(
    () => () => {
      if (hover.current.show) clearTimeout(hover.current.show);
      if (hover.current.hide) clearTimeout(hover.current.hide);
    },
    [],
  );
  const [target, setTarget] = useState<HexId | null>(null);
  /** Leaders directing the declared fire, one per firing hex (SK1 3.2). */
  const [directors, setDirectors] = useState<PieceId[]>([]);
  /** Full ASL: heroic leaders firing their inherent FP in the declared group, with their heroic DRM (ASLRB A15.21, A15.24). */
  const [heroicFirers, setHeroicFirers] = useState<PieceId[]>([]);
  /** Fire has been declared: `selected` is the fire group, marked on the map; the next enemy hex clicked is shot at. */
  const [declared, setDeclared] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lowCrawl, setLowCrawl] = useState(false);
  const [mode, setMode] = useState<'normal' | 'smoke' | 'dc' | 'bffMg' | 'dash'>('normal');
  /** Full ASL Dash (ASLRB A4.63): the end hex chosen when two road hexes lead to it; the road hex is clicked next. */
  const [dashTo, setDashTo] = useState<HexId | null>(null);
  useEffect(() => {
    if (mode !== 'dash') setDashTo(null);
  }, [mode]);
  /** A Kindling attempt being composed (full ASL B25.11): the Location, the MMC attempting, and a SMC attempting alone. */
  const [kindle, setKindle] = useState<{ loc: string; picks: string[]; self: string | null; mol?: string[] } | null>(null);
  // Full ASL Searching (ASLRB A12.152): the hexes the searcher leaves out, drafted on the map for the decision `id`.
  const [leaveOut, setLeaveOut] = useState<{ id: string; hexes: string[] }>({ id: '', hexes: [] });
  // Full ASL "Mop Up with…" (ASLRB A12.153): the units declaring together, chosen on the map.
  const [mopWith, setMopWith] = useState<PieceId[] | null>(null);
  /** Full ASL: a MOL attack whose thrower is being chosen on the map (ASLRB A22.611): its entry, with a handle per unit. */
  const [molPick, setMolPick] = useState<{ entry: MolEntry; target: HexId } | null>(null);
  /**
   * Full ASL: a Thrown DC whose thrower, or a Setting whose setter and assisting leader, is being chosen on the map (ASLRB
   * A23.6, A23.7): its wheel entry, with a handle per unit.
   */
  const [dcPick, setDcPick] = useState<{ kind: 'throw'; entry: DcThrowEntry; mode: FireMode; target: HexId } | { kind: 'set'; entry: SetDcEntry; setter?: SetDcSetter } | null>(null);
  /** A Flame clearance being composed (full ASL B24.72): the Location and the units joining the one DR. */
  const [douse, setDouse] = useState<{ loc: string; picks: string[]; flame?: number } | null>(null);
  // Full ASL Deployment (ASLRB A1.31): the weapons the second half-squad takes, asked before the NTC when the squad has two or more.
  const [deploySplit, setDeploySplit] = useState<{ unit: string; leader: string; second: string[] } | null>(null);
  // Full ASL: the Clearance Task being composed (ASLRB B24.73, B24.76): the counter, its Location and the units ticked.
  const [clearing, setClearing] = useState<{ kind: ClearanceKind; counter: string; loc: string; picks: string[]; hexsides?: [number, number] } | null>(null);
  // An Entrenching Attempt being composed (ASLRB B27.11): the Location, the MMC ticked, the directing leader.
  const [entrench, setEntrench] = useState<{ loc: string; picks: string[]; director: string | null } | null>(null);
  /**
   * Smoke grenade attempts declared so far for the stack's next MF expenditure, and the unit to throw next: every
   * attempt declared together is one expenditure of the stack (ASLRB A4.2), thrown with the Throw button.
   */
  const [smokePlan, setSmokePlan] = useState<SmokeThrow[]>([]);
  const [smokeNext, setSmokeNext] = useState<PieceId | null>(null);
  useEffect(() => {
    if (mode === 'smoke') return;
    setSmokePlan([]);
    setSmokeNext(null);
  }, [mode]);
  // Esc leaves picking a Smoke or DC target for ordinary moving; in a Dash with its end hex chosen, it goes back to the end hexes.
  useEffect(() => {
    if (mode !== 'smoke' && mode !== 'dc' && mode !== 'dash') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (mode === 'dash' && dashTo) setDashTo(null);
      else setMode('normal');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, dashTo]);
  // Vehicular MGs lined up for Bounding First Fire (SK3): the next enemy hex clicked is their target.
  const [bffMgs, setBffMgs] = useState<PieceId[]>([]);
  /** A Gun lined up to fire: which, how (target type) and whether as Intensive Fire; the next enemy hex clicked is shot at. */
  // `helpers`: the SMC who may fire a SMC's crew-served Gun with him (ASLRB A21.13); the one of them lit (selected) on the map is
  // the second firer, named on the shot as `helper`.
  // `asHero`: a hero's mortar ≤ 82mm fired by him as a hero, not as a light mortar (ASLRB A15.23).
  const [gunShot, setGunShot] = useState<{ gun: PieceId; holder: PieceId | null; targetType: TargetType; intensive: boolean; ammo?: AmmoKind; backblast?: boolean; director?: PieceId; targetUnit?: PieceId; helpers?: PieceId[]; asHero?: true } | null>(null);
  /** A Panzerfaust try lined up (SK4 4.4.2): the unit and what it aims at, waiting for the target hex. */
  const [pfShot, setPfShot] = useState<{ unit: PieceId; targetType: 'VTT' | 'ITT'; backblast?: boolean; director?: PieceId } | null>(null);
  const [weatherFx, setWeatherFx] = useWeatherFx();
  const [callStrip, setCallStrip] = useYourCallStrip();
  const [stackCard, setStackCard] = useStackCard();
  /** Off: the stack card is a readout the pointer passes through, gone once the pointer leaves the hex. */
  const stackCardHold = useStackCardHold();
  const [followAction, setFollowAction] = useFollowAction();
  /** The phase the player hid the "your call" strip in: it stays hidden until the next one. */
  const [callHiddenIn, setCallHiddenIn] = useState<string | null>(null);
  const [sideCollapsed, setSideCollapsed] = useSideCollapsed();
  const [reviewing, setReviewing] = useState(false);
  /** The Close Combat overlay is up: a game it ends waits for it to clear before the result covers the board. */
  const [ccShown, setCcShown] = useState(false);
  /** ...and is lingering over its results: a computer opponent waits for them to clear. */
  const [ccLingering, setCcLingering] = useState(false);
  const [settings, setSettings] = useState(false);
  const [auditReport, setAuditReport] = useState<AuditSummary | null>(null);
  const [auditCopied, setAuditCopied] = useState(false);
  const runAudit = useCallback(() => {
    setAuditCopied(false);
    setAuditReport(runLiveAuditSummary(engine, state, session.log, scenario.id, session.actionCount, matchId));
  }, [engine, state, session.log, scenario.id, session.actionCount, matchId]);
  useEffect(() => {
    if (error) playSfx('ui.deny');
  }, [error]);
  useEffect(() => {
    resetWheel();
  }, [scenario, engine]);

  const decision = engine.currentDecision(state);
  /** The side whose decision this browser may answer; undefined when it is someone else's move (or we are watching). */
  // While results are still being revealed nobody gives orders: the decision shown may be gone already.
  const owner = !resolving && decision && (session.mySide === undefined || decision.owner === session.mySide) ? decision.owner : undefined;
  // Full ASL Sniper placement (ASLRB A14.2): the lit hexes and the reach of the one pointed at, for the placer.
  const sniperUi = useMemo(() => sniperPlaceUi(env, decision, owner ?? null, sniperSel && sniperSel.id === decision?.id ? sniperSel.hex : null, hoverHex, hexLabel), [env, decision, owner, sniperSel, hoverHex, hexLabel]);
  // Full ASL Sniper target choices (ASLRB A14.2, A14.21): the tied hexes lit, or handles at the target hex.
  const sniperChoice = useMemo(() => sniperChoiceUi(env, decision, owner ?? null, hexLabel), [env, decision, owner, hexLabel]);
  // These decisions require panel controls. Reveal them once when this seat can answer,
  // including when reopening a game with the Orders panel previously collapsed.
  useEffect(() => {
    if (owner && (decision?.kind === ONCE_DR_DECISION || decision?.kind === ACQ_CHOICE_DECISION || decision?.kind === SEWER_LOST_DECISION)) setSideCollapsed(false);
  }, [decision?.id, decision?.kind, owner, setSideCollapsed]);
  const waitingOn = !resolving && decision && !owner ? decision.owner : undefined;
  const ms = moveState(env);
  /**
   * SK1 3.3: a moving stack may break up. With only some of its units ticked in the Stack panel, a step takes those on
   * and the rest wait to move separately (`move.step` `units`); null while every unit (or none) is ticked.
   */
  const goingOn = useMemo(() => {
    if (!ms || ms.vehicle || ms.units.length < 2) return null;
    const ticked = ms.units.filter((u) => selected.has(u));
    return ticked.length && ticked.length < ms.units.length ? ticked : null;
  }, [ms, selected]);
  const movementPreview = useMemo(() => previewMovingSelection(engine, state, owner, goingOn), [engine, state, owner, goingOn]);
  const previewMs = moveState(engine.env(movementPreview)) ?? ms;
  const legal = useMemo((): Action[] => {
    const all = owner ? engine.legalActions(state, owner) : [];
    if (!owner || !goingOn || movementPreview === state) return all;
    const steps = engine.legalActions(movementPreview, owner).filter((a) => a.type === 'move.step').map((a): Action => ({ ...a, units: goingOn }));
    return [...all.filter((a) => a.type !== 'move.step'), ...steps];
  }, [engine, state, owner, goingOn, movementPreview]);
  /**
   * Two friendly vehicles left in one hex (SK4 3.3.2): the owner is asked at once to wreck one, rather than left to find
   * the entry on the wheel while the phase will not end. "Move one on" puts it off until the next change of state.
   */
  const wreckAsk = owner ? forcedWreck(legal, state.pieces, !!ms) : null;
  const [wreckLater, setWreckLater] = useState<GameState | null>(null);
  /**
   * A subgroup left waiting when its stack broke up (SK1 3.3) that has just taken over the move (`resumedSubgroup`), and
   * where: the board selects it and the orders panel says it is moving, until it steps or ends.
   */
  const [resumed, setResumed] = useState<{ units: PieceId[]; hex: HexId } | null>(null);
  const msBefore = useRef(ms);
  useEffect(() => {
    const units = resumedSubgroup(msBefore.current, ms);
    msBefore.current = ms;
    if (!units || !ms?.hex || owner !== state.attacker) return;
    setResumed({ units, hex: ms.hex });
    setSelectedHex(ms.hex);
    setSelected(new Set(units));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ms]);
  const resumedNow = resumed && ms?.hex === resumed.hex && ms.units.length === resumed.units.length && ms.units.every((u) => resumed.units.includes(u)) ? resumed : null;
  /** A step by the units ticked of the moving stack, when only some are (see `goingOn`). */
  const withGoingOn = <A extends Omit<Action, 'side' | 'decisionId'>>(a: A): A => (goingOn && a.type === 'move.step' && !a['units'] ? { ...a, units: goingOn } : a);
  /** The movers that may still throw Smoke grenades this MPh (SK1 3.3: once per unit) and are not in the plan, best Smoke exponent first. */
  const smokeThrowers = (): PieceId[] =>
    (ms?.units ?? [])
      .filter((u) => env.query('unit.smoke', { unit: u }, 0) && !ms!.smokeTriedBy?.includes(u) && !smokePlan.some((t) => t.unit === u))
      .sort((a, b) => env.query('unit.smoke', { unit: b }, 0) - env.query('unit.smoke', { unit: a }, 0));
  /** The mover whose Smoke target the next amber click picks: the player's choice, else the best exponent. */
  const smokeThrower = (): PieceId | undefined => {
    const left = smokeThrowers();
    return smokeNext && left.includes(smokeNext) ? smokeNext : left[0];
  };
  const dcPlacement = (target: string) => dcPlacementOf(env, owner, target);
  /**
   * Full ASL: what the CC of the current hex is across a pillbox (ASLRB B30.6): the units inside against those outside, with
   * no Melee; or a pillbox whose units are screened by a friendly unit outside and take no part.
   */
  const pillboxCcNote = (): string | null => {
    const hex = ccStateOf(env)?.hex;
    if (!fullAslRules || !hex || !isGroundLoc(hex)) return null;
    const pb = pillboxKnownToSide(env, hex, owner ?? null);
    if (!pb) return null;
    const across = state.sides.some((side) => pillboxCcUnits(env, hex, side).length > 0);
    if (across) return t('screen.cc.pillboxAcross');
    const inside = Object.values(state.pieces).filter((p) => p.loc.kind === 'hex' && p.loc.hex === hex && p.loc.sub === 'pb');
    const screen = inside.length ? Object.values(state.pieces).find((p) => p.loc.kind === 'hex' && p.loc.hex === hex && !p.loc.sub && !p.loc.level && p.side === inside[0]!.side && !isWeaponDef(defOf(env, p))) : undefined;
    return screen ? t('screen.cc.pillboxScreened', { unit: pieceLabel(env, screen) }) : null;
  };
  /** The unit of the moving stack carrying a DC, if any. */
  const dcPlacementPlacer = (): PieceId | undefined => {
    const dc = ms?.units.flatMap((u) => swHeldBy(state, u)).find((s) => (defOf(env, s) as { type?: string }).type === 'DC');
    return dc && dc.loc.kind === 'held' ? dc.loc.by : undefined;
  };
  const dcTargets = () => dcTargetsOf(env, owner, (a) => session.check(a), fullAslRules);
  const throwSmoke = (plan: SmokeThrow[]) => {
    setMode('normal');
    run(plan.length === 1 ? { type: 'move.smoke', ...plan[0]! } : { type: 'move.smoke', throws: plan }, true);
  };
  const phase = state.phase;
  /** This phase of this Player Turn, for what the player hid "until the next phase". */
  const phaseKey = `${state.turn}.${state.attacker}.${phase}`;
  const isFireDecision = (decision?.kind === 'phase' && phase in FIRE_MODE) || decision?.kind === 'firstFire';
  const phases = useMemo(() => env.query('turn.phases', {}, [] as string[]), [env]);
  const fx = useGameFx(realEnv, session.log, decision, fxLevel, session.mySide !== undefined ? session.mySide : (decision?.owner ?? null), present, session.seek);
  const showingWheel = !!fx.wheel;
  useEffect(() => onResolvingChange?.(resolving || showingWheel || ccLingering), [resolving, showingWheel, ccLingering, onResolvingChange]);
  const shownOwner = state.result ? null : (decision?.owner ?? null);
  // Reported with the position it is about (the real state's seq): the bar takes a position the board has not reported on
  // yet as still being revealed (`boardShown`).
  const realSeq = session.state.seq;
  useEffect(() => onShown?.({ resolving, owner: shownOwner, seq: realSeq }), [resolving, shownOwner, realSeq, onShown]);
  /** An engine message made readable (unit names and hexes instead of ids). */
  const plain = (m: string | null | undefined): string | null => (m ? humanize(env, m) : null);
  /** A wheel's hints as a player reads them: an engine reason passed on as it came names no raw hex or piece id. */
  const plainWheel = (items: WheelItem[]): WheelItem[] => items.map((it) => ({ ...it, ...(it.hint ? { hint: humanize(env, it.hint) } : {}), ...(it.kind === 'group' ? { children: plainWheel(it.children) } : {}) }) as WheelItem);
  /**
   * A unit in a Rally Phase list, told apart from others of its type: by its hex (`where`) and its DM counter, which adds
   * +4 to its rally DR (SK1 3.1), so the player can pick the one he means.
   */
  const rallyName = (id: PieceId, where: boolean): string => {
    const p = state.pieces[id];
    const at = where && p ? hexOfId(state, id) : null;
    const unit = pieceLabel(env, p);
    const dm = !!p && hasDm(p);
    return at ? t(dm ? 'screen.rallyName.inDm' : 'screen.rallyName.in', { unit, hex: hexNamer(env)(at) }) : dm ? t('screen.rallyName.dm', { unit }) : unit;
  };
  // Pings (Ctrl+click): rings close in on the hex in the pinger's colour. Online, the seated player's;
  // hotseat, the side whose decision it is, so a recording shows who was pointing.
  const pingColor = (side: string | null | undefined) => {
    const i = side ? scenario.sides.findIndex((s) => s.side === side) : -1;
    return PING_COLORS[i >= 0 && i < PING_COLORS.length - 1 ? i : PING_COLORS.length - 1]!;
  };
  const lastPing = useRef<{ hex: HexId; at: number } | null>(null);
  const pingHex = (hex: HexId, at?: MapPoint) => {
    // A Mac may report Ctrl+click twice (click and context menu): one ping.
    const t = performance.now();
    if (lastPing.current && lastPing.current.hex === hex && t - lastPing.current.at < 300) return;
    lastPing.current = { hex, at: t };
    const side = session.mySide !== undefined ? session.mySide : (decision?.owner ?? state.attacker);
    fx.ping(hex, session.pingColor ?? pingColor(side), at);
    session.sendPing?.(hex, at);
  };
  const seenPing = useRef(0);
  useEffect(() => {
    for (const p of session.pings ?? [])
      if (p.id > seenPing.current) {
        seenPing.current = p.id;
        fx.ping(p.hex as HexId, p.color ?? pingColor(p.side), p.at);
      }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.pings]);
  // Online play: the hex this player has selected goes to the opponent, who sees it ringed in this side's colour while they
  // wait. Every hex, a hidden unit's too: holding some back would itself point them out, so a selection proves nothing
  // (and a player may bluff). Nothing before play starts, where a click shows where units go, hidden ones included, or
  // which buildings are secretly fortified (ASLRB B23.911: "secretly recorded prior to the start of play").
  const setupDecision = decision?.kind === 'setup' || decision?.kind === 'offboardSetup' || state.phase === 'setup';
  // A hex selected before play (the last unit placed, a building looked at) stays selected into play: only a selection
  // made since play began is shared, or the first ring would point at a setup choice.
  const [selectedInPlay, setSelectedInPlay] = useState(false);
  useEffect(() => setSelectedInPlay(state.phase !== 'setup'), [selectedHex]); // eslint-disable-line react-hooks/exhaustive-deps
  const focusShown = session.mySide && !setupDecision && selectedInPlay ? selectedHex : null;
  useEffect(() => {
    session.sendFocus?.(focusShown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusShown]);
  const theirFocus = session.theirFocus && !setupDecision ? { hex: session.theirFocus.hex as HexId, color: pingColor(session.theirFocus.side) } : null;
  // Rout Phase: each broken unit of the routing side, whether it must rout and why.
  const routs = useMemo(() => (phase === 'RtPh' && decision?.kind === 'phase' ? pendingRouts(env) : []), [env, phase, decision]);
  const routInfo = (id: PieceId) => routs.find((r) => r.unit === id);
  /** The rout under way: that unit walks on, hex by hex, until it stops or can go no further. */
  const routing = phase === 'RtPh' && decision?.kind === 'phase' ? activeRout(env) : undefined;
  /**
   * Full ASL: the unit whose destination is to be designated now (ASLRB A10.51), with its legal destinations by hex: the
   * rout under way after a re-figure, else the first selected broken unit that has a choice to make. Empty in the
   * Starter Kit.
   */
  const routChoosing = useMemo(() => {
    if (phase !== 'RtPh' || decision?.kind !== 'phase' || !owner || decision.owner !== owner) return null;
    const units = routing ? [routing.unit] : [...selected];
    for (const u of units) {
      const marks = destinationMarks(env, u);
      if (marks.size) return { unit: u, marks };
    }
    return null;
  }, [phase, decision, owner, routing, selected, env]);
  const designateRout = (unit: PieceId, to: string) => run({ type: 'rout.designate', unit, to }, true);
  /**
   * Full ASL: the withdrawal being placed on the map (ASLRB A11.21): the unit dropped into the Withdraw zone of the CC
   * overlay, its Accessible Locations lit (from what its side knows), a click withdrawing it there. Cleared with the decision.
   */
  const [ccPickRaw, setCcPick] = useState<{ unit: PieceId; keep?: PieceId[]; decisionId: string } | null>(null);
  const ccPick = ccPickRaw && decision && ccPickRaw.decisionId === decision.id && owner && decision.owner === owner ? ccPickRaw : null;
  const ccMarks = useMemo(() => (ccPick ? withdrawMarks(env, decision ?? undefined, ccPick.unit) : null), [ccPick, env, decision]);
  // Full ASL: the surrender the captor is asked about (ASLRB A20.21): the stack and the units that may receive it, lit.
  const surrender = useMemo(() => (decision && decision.owner === owner ? surrenderView(env, decision) : null), [env, decision, owner]);
  // Full ASL: the equidistant targets of the moving berserk charge, one to pick on the map (ASLRB A15.43).
  const chargePick = useMemo(() => chargeTargetView(env, decision, owner ?? null), [env, decision, owner]);
  // A Massacre (ASLRB A20.4) is confirmed in the in-app Modal first.
  const [prisonerAsk, setPrisonerAsk] = useState<PrisonerEntry | null>(null);
  const ccWithdrawTo = (to: string) => {
    if (!ccPick) return;
    const err = run({ type: 'cc.withdraw', unit: ccPick.unit, to, ...(ccPick.keep ? { keep: ccPick.keep } : {}) }, true);
    if (!err) setCcPick(null);
  };
  const routReason = (r: RoutReason) =>
    r.kind === 'adjacent'
      ? t('screen.rout.reasonAdjacent', { enemy: pieceLabel(env, state.pieces[r.enemy]), hex: hexLabel(r.hex) })
      : t('screen.rout.reasonOpenGround', { enemy: pieceLabel(env, state.pieces[r.enemy]), hex: hexLabel(r.hex) });
  const endBlocked = decision?.kind === 'phase' ? plain(env.query('phase.endBlocked', {}, null)) : null;

  // ------------------------------------------------------------------ setup (scenario + offboard)
  const placing = owner && (decision?.kind === 'setup' || decision?.kind === 'offboardSetup') ? decision : null;
  const todo = useMemo(() => (placing ? piecesToPlace(env, placing) : []), [placing, env]);
  // Card-style groups for the tray, when the scenario labels its forces (see ScenarioForce.group).
  // Support weapons to set up: held by units being placed. Each is a counter of its own in the
  // tray and goes in a hex with a unit of its group, which then carries it (never unpossessed, SK1 4.0).
  // A vehicle's MGs are part of it (SK4 7.8), not counters to place.
  const swTodo = useMemo(() => todo.flatMap((p) => swHeldBy(state, p.id)).filter((w) => !(defOf(env, w).kind === 'sw' && (defOf(env, w) as { fixed?: boolean }).fixed)), [todo, state, env]);
  /** The scenario group (force index) a counter belongs to; a weapon's is its card carrier's. */
  const forceOf = (p: Piece): number => (p.loc.kind === 'held' ? (state.pieces[p.loc.by]?.tags['force'] as number) : (p.tags['force'] as number));
  /** The tray's counters grouped the way the card groups them (null when the scenario labels no force). */
  const groupTray = (pieces: Piece[]): TrayGroup[] | null => {
    const forces = scenario.forces;
    const byForce = new Map<number, Piece[]>();
    for (const p of pieces) {
      const fi = forceOf(p);
      byForce.set(fi, [...(byForce.get(fi) ?? []), p]);
    }
    if (![...byForce.keys()].some((fi) => forces[fi]?.group)) return null;
    return [...byForce]
      .sort(([a], [b]) => a - b)
      .map(([fi, ps]) => {
        const f = forces[fi]!;
        return { key: String(fi), label: f.group ?? f.id ?? t('screen.setup.group', { n: fi + 1 }), rule: setupRule(f, scenario), pieces: ps };
      });
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const trayGroups = useMemo((): TrayGroup[] | null => groupTray([...todo, ...swTodo]), [todo, swTodo, scenario]);
  const [pending, setPending] = useState<Record<PieceId, HexId>>({});
  const [picked, setPicked] = useState<PieceId | null>(null);
  // Which unit carries each placed weapon (SW id → unit), confirmed with the placements.
  const [swAssign, setSwAssign] = useState<Record<PieceId, PieceId>>({});
  // A DC Set by the special rule (ASLRB A23.7) is no SW of the setup any more: its assignment goes.
  useEffect(() => {
    const live = liveSwAssignment(swAssign, swTodo);
    if (live !== swAssign) setSwAssign(live);
  }, [swAssign, swTodo]);
  // Guns being set up: the Covered Arc chosen for each (hexspine 0–5), which were put in the open rather than
  // hidden (HIP), and the Gun (or vehicle) whose six hexspine handles are shown on the map to face it.
  const [pendingCa, setPendingCa] = useState<Record<PieceId, number>>({});
  const [openGuns, setOpenGuns] = useState<Set<PieceId>>(new Set());
  const [caFor, setCaFor] = useState<PieceId | null>(null);
  /** The ring open on `caFor` points a turreted vehicle's turret, not its hull (setup, SK4 3.2.4: TCA and VCA may differ). */
  const [caTurret, setCaTurret] = useState(false);
  // A ring put away (Later, a choice made) leaves turret mode with it, so the next ring opened points the hull.
  useEffect(() => {
    if (!caFor) setCaTurret(false);
  }, [caFor]);
  /** Turret Covered Arcs chosen at setup, where they differ from the hull's (SK4 3.3.2). */
  const [pendingTca, setPendingTca] = useState<Record<PieceId, number>>({});
  /** A Banzai Charge being put together (SK4 8.1.8.6): the leader, the units ticked so far, the target hex once clicked. */
  const [banzaiDraft, setBanzaiDraft] = useState<{ leader: PieceId; units: PieceId[]; target: HexId | null } | null>(null);
  /** The charging unit the player will step next (clicking one of its green hexes moves it). */
  const [banzaiUnit, setBanzaiUnit] = useState<PieceId | null>(null);
  /** Full ASL: a Human Wave drawn up on the map (ASLRB A25.23, A25.231): its leader, the units ticked, the target, the grain. */
  const [hwDraft, setHwDraft] = useState<HwDraft | null>(null);
  /** The HW Unit whose options are lit this Impulse (ASLRB A25.232). */
  const [hwUnit, setHwUnit] = useState<PieceId | null>(null);
  /**
   * A facing ring in play (SK4 3.2.4), opened from the wheel's "turn toward…" entries: a vehicle's
   * hull or turret while it moves, or a Gun's Covered Arc change in its fire phase. Each hexspine's
   * sector runs `action` for that spine (null: nothing to do, it points there already).
   */
  /** The side panel's free Delay amount (SK4 3.3.2), typed while a vehicle stands stopped. */
  const [delayMp, setDelayMp] = useState('');
  /**
   * The hexspine ring on the map. `then` makes it the first of two picks: the spine chosen opens the next ring instead of
   * acting (the end-of-phase hull and turret turn, taken together).
   */
  type Ring = { hex: HexId; piece: PieceId; what: string; current: number; turret?: boolean; note: string; action(spine: number): Omit<Action, 'side' | 'decisionId'> | null; then?: (spine: number) => Ring };
  const [ring, setRing] = useState<Ring | null>(null);
  useEffect(() => setRing(null), [decision?.id]);
  // A facing ring wants the hex to itself: no stack card pops up over it while it is shown.
  useEffect(() => {
    if (!caFor && !ring) return;
    const h = hover.current;
    if (h.show) clearTimeout(h.show);
    h.show = null;
    setPeek(null);
  }, [caFor, ring]);
  // Vehicles being set up (SK3): `pendingCa` holds their Vehicle Covered Arc too; which start Crew Exposed.
  const [pendingCe, setPendingCe] = useState<Set<PieceId>>(new Set());
  // Units the player set up otherwise than the hidden-units rule's default (S23 SSR 1; `setupHidden`).
  const [hiddenFlipped, setHiddenFlipped] = useState<Set<PieceId>>(new Set());
  /** Units set up under an OB concealment counter (SK4 8.3): toggled per stack. */
  const [pendingConcealed, setPendingConcealed] = useState<Set<PieceId>>(new Set());
  /** Full ASL: OB "?" placed as Dummies, per hex (ASLRB A12.11, A12.12). */
  const [pendingDummies, setPendingDummies] = useState<Record<HexId, number>>({});
  /** Full ASL: 5/8" Dummy stacks with their claim and CA, and the hexes whose OB "?" over units is taken 5/8" (ASLRB A12.2, A12.11). */
  const [pendingDummies58, setPendingDummies58] = useState<Record<HexId, Cz58Dummy>>({});
  const [pendingBig, setPendingBig] = useState<HexId[]>([]);
  /** The Covered Arc of each 5/8" OB "?" over Infantry alone (ASLRB A12.2). */
  const [pendingBigCa, setPendingBigCa] = useState<Record<HexId, number>>({});
  // Vehicles dug in at setup where a special rule allows it (S28 SSR 3, `dig-in`).
  const [pendingDugIn, setPendingDugIn] = useState<Set<PieceId>>(new Set());
  // Fortification counters (full ASL A12.33, B26–B30; the `fortifications` special rule): the counters put down in this
  // draft, the tray tile in hand, the placed counter (by index) whose hexside or Covered Arc ring is open on the map,
  // the units to set up beneath their hex's foxhole/trench/Wire, and the forfeit question before the counters are sent.
  const [pendingForts, setPendingForts] = useState<FortPlacement[]>([]);
  const [pickedFort, setPickedFort] = useState<FortSpec | null>(null);
  const [fortRingFor, setFortRingFor] = useState<number | null>(null);
  const [pendingBeneath, setPendingBeneath] = useState<Set<PieceId>>(new Set());
  /** Full ASL: the 8-0 and 8-1 leaders this draft makes Commissars (ASLRB A25.22), exchanged as the setup is confirmed. */
  const [pendingCommissars, setPendingCommissars] = useState<PieceId[]>([]);
  /** Known minefield belts laid in this draft (ASLRB B28.46), and the belt tool: its first hex, then (off a Hex Grain) the zigzag to choose. */
  const [pendingBelts, setPendingBelts] = useState<MineBelt[]>([]);
  const [beltTool, setBeltTool] = useState<{ from?: HexId; to?: HexId } | null>(null);
  const [fortConfirm, setFortConfirm] = useState<string[] | null>(null);
  /**
   * Full ASL Set DC by special rule (ASLRB A23.7, A23.72): the DC put down in this draft (each Location, hidden or open, and its
   * detonator, '' until chosen), the DC counter in hand, and the placed one whose detonator handles are on the map.
   */
  const [setDcDraft, setSetDcDraft] = useState<SetDcPlacement[]>([]);
  const [setDcHand, setSetDcHand] = useState<PieceId | null>(null);
  const [setDcDetFor, setSetDcDetFor] = useState<number | null>(null);
  /** The unit setup to send once the counters have been accepted (one Confirm sends both). */
  const afterFort = useRef<Omit<Action, 'side' | 'decisionId'> | null>(null);
  useEffect(() => {
    setPending({});
    setPendingForts([]);
    setPendingBelts([]);
    setBeltTool(null);
    setPickedFort(null);
    setFortRingFor(null);
    setPendingBeneath(new Set());
    setPendingCommissars([]);
    setFortConfirm(null);
    setSetDcDraft([]);
    setSetDcHand(null);
    setSetDcDetFor(null);
    afterFort.current = null;
    setPicked(null);
    setSwAssign({});
    setPendingCa({});
    setOpenGuns(new Set());
    setHiddenFlipped(new Set());
    setPendingConcealed(new Set());
    setPendingDummies({});
    setPendingDummies58({});
    setPendingBig([]);
    setPendingBigCa({});
    setPendingCe(new Set());
    setPendingDugIn(new Set());
    setCaFor(null);
    // The counters to set up are listed in the orders panel: a panel folded away earlier would hide them.
    if (placing) setSideCollapsed(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placing?.id]);
  /** The fortification counters this setup places (the `fortifications` special rule), and whether they are already with the engine. */
  const fortRule = placing?.kind === 'setup' ? fortificationsParams(env, placing.owner) : null;
  const fortLocked = !!placing && !!fortRule && fortCounters(env).some((c) => c.side === placing.owner);
  const fortDraft = useMemo(() => (fortRule && !fortLocked ? pendingForts : []), [fortRule, fortLocked, pendingForts]);
  /** The Set DC this setup may place before play (the `set-dc` special rule), and whether they are already with the engine. */
  const setDcRule = placing?.kind === 'setup' && statics.scenario.ruleset === 'full-asl' ? setDcParams(env, placing.owner) : null;
  const setDcLocked = !!placing && setDcRecords(env).some((r) => r.side === placing.owner && !r.setIn);
  /** The units of the setting side that may be the detonator (A23.7: Infantry), where they stand in the draft or on the map. */
  const setDcDetonators = (): { unit: PieceId; hex: HexId }[] => {
    if (!placing) return [];
    const out: { unit: PieceId; hex: HexId }[] = [];
    for (const p of Object.values(state.pieces)) {
      if (p.side !== placing.owner || !['squad', 'hs', 'crew', 'leader', 'hero'].includes(defOf(env, p).kind)) continue;
      const hex = pending[p.id] ? hexOfLoc(pending[p.id]!) : p.loc.kind === 'hex' ? p.loc.hex : null;
      if (hex) out.push({ unit: p.id, hex });
    }
    return out.sort((a, b) => (a.unit < b.unit ? -1 : 1));
  };
  // A placement of a counter that is no longer there (a squad deployment undone) is dropped.
  useEffect(() => {
    if (Object.keys(pending).some((id) => !state.pieces[id])) setPending(Object.fromEntries(Object.entries(pending).filter(([id]) => !!state.pieces[id])));
  }, [state.pieces, pending]);
  const isGunPiece = (id: PieceId) => !!state.pieces[id] && !!gunDef(env, state.pieces[id]!);
  const isVehiclePiece = (id: PieceId) => !!state.pieces[id] && !!vehicleDef(env, state.pieces[id]!);
  /**
   * Repair entries for a vehicle's malfunctioned Main Armament and vehicular MGs (SK4 3.1 c): the
   * engine's `vehicle.repair`, not the SW `rally.repair`, which skips fixed weapons. Greyed, with the
   * reason, when the attempt is not allowed now (already tried, Shocked, not the RPh).
   */
  const vehicleRepairItems = (v: Piece, chit = false): WheelItem[] => {
    const targets: { weapon: 'ma' | PieceId; label: string }[] = [];
    if (v.tags['wreck']) return [];
    if (v.tags['malf']) targets.push({ weapon: 'ma', label: chit ? t('screen.vehicle.repairChitMa') : t('screen.vehicle.repairMa', { vehicle: pieceLabel(env, v) }) });
    for (const w of swHeldBy(state, v.id)) if (w.tags['malf']) targets.push({ weapon: w.id, label: chit ? t('screen.vehicle.repairChit', { weapon: pieceLabel(env, w) }) : `${pieceLabel(env, v)} ${pieceLabel(env, w)}` });
    return targets.map((tg) => {
      const a = { type: 'vehicle.repair', vehicle: v.id, weapon: tg.weapon };
      const err = plain(session.check(a));
      return action(tg.label, () => run(a, true), { icon: '🔧', disabled: !!err, hint: err ?? t('screen.vehicle.repairHint') });
    });
  };
  /**
   * Vehicles never act as a group (each is set up, moves and fires on its own), so a selection
   * holds one at most: of the vehicles among `ids`, the one in `current` if any, else the top of
   * the pile (the last, as the board draws them).
   */
  const soloVehicles = (ids: PieceId[], current: Set<PieceId> = selected): PieceId[] => {
    const vehicles = ids.filter(isVehiclePiece);
    if (vehicles.length <= 1) return ids;
    const keep = vehicles.find((id) => current.has(id)) ?? vehicles[vehicles.length - 1]!;
    return ids.filter((id) => !isVehiclePiece(id) || id === keep);
  };
  /**
   * Rout Phase: units rout one at a time (SK1 3.6), so picking up a stack selects just its first broken
   * unit (a MMC before a broken leader, so a leader may go with it) and the first Good Order leader who may
   * rout along. The Stack panel still lets the player tick another unit or leader, or untick the leader.
   */
  const routDefaults = (ids: PieceId[]): PieceId[] => {
    if (routing) return ids;
    const isLeader = (u: PieceId) => defOf(env, state.pieces[u]!).kind === 'leader';
    const first = [...ids].sort((a, b) => Number(isLeader(a)) - Number(isLeader(b)))[0];
    if (!first) return [];
    const escort = routEscorts(env, first)[0];
    return escort ? [first, escort] : [first];
  };
  /** The units a click or "Select stack" picks up in a hex: one vehicle at most, and in the RtPh one broken unit with its leader. */
  const stackPick = (ids: PieceId[], current: Set<PieceId> = selected): PieceId[] =>
    decision?.kind === 'phase' && phase === 'RtPh' ? routDefaults(ids) : soloVehicles(ids, current);
  /** The acting side's live vehicles in a hex (on board or waiting offboard), bottom of the pile first. */
  const vehiclesIn = (hex: HexId): Piece[] =>
    Object.values(state.pieces).filter((p) => p.side === owner && (p.loc.kind === 'hex' || p.loc.kind === 'offboard') && p.loc.hex === hex && vehicleDef(env, p) && !p.tags['wreck']);
  /** Of a hex's vehicles, the one the wheel gives orders to: the selected one, else the top of the pile. */
  const chosenVehicle = (vehicles: Piece[]): Piece | undefined => {
    const id = soloVehicles(vehicles.map((v) => v.id)).find(isVehiclePiece);
    return vehicles.find((v) => v.id === id);
  };
  /** Several vehicles in a hex (an offboard pile): a ring to pick which one the wheel works on; the wheel stays open on it. */
  const vehicleChooser = (hex: HexId, vehicles: Piece[]): WheelItem | null => {
    if (vehicles.length < 2) return null;
    const cur = chosenVehicle(vehicles);
    const name = (v: Piece) => pieceLabel(env, v).replace(/^\S+ /, '');
    const entry = (v: Piece) =>
      action(
        name(v),
        () => {
          setSelectedHex(hex);
          setSelected((s) => new Set([...[...s].filter((id) => !isVehiclePiece(id)), v.id]));
        },
        { icon: gunIdent(env, v) || '•', active: cur?.id === v.id, stay: true, hint: t('screen.vehicle.chooseHint', { vehicle: vehicleDef(env, v)!.name }) },
      );
    // Top of the pile first. A big pile is split by vehicle type so no ring gets crowded.
    const top = [...vehicles].reverse();
    const types = [...new Set(top.map((v) => v.defId))];
    const entries =
      top.length <= 6 || types.length < 2
        ? top.map(entry)
        : types.map((t) => {
            const of = top.filter((v) => v.defId === t);
            const here = of.find((v) => v.id === cur?.id);
            return group(`${vehicleDef(env, of[0]!)!.name} ×${of.length}${here ? ` (${gunIdent(env, here)})` : ''}`, of.map(entry), { icon: String(of.length) });
          });
    return group(cur ? t('screen.vehicle.chooserCurrent', { vehicle: name(cur) }) : t('screen.vehicle.chooser'), entries, { icon: '☰', hint: t('screen.vehicle.chooserHint') });
  };
  /**
   * A vehicle's wheel entry: named when the hex holds other units of the side (an offboard pile, two
   * vehicles left in a hex at the end of the MPh, or Infantry with it), so "Go Crew Exposed" never
   * reads as an order to the squads selected beside it.
   */
  const vehicleEntry = (v: Piece, pile: boolean, label: string) =>
    pile || sharesHex(v) ? `${pieceLabel(env, v).replace(/^\S+ /, '')}: ${label}` : label.charAt(0).toUpperCase() + label.slice(1);
  /** Whether other units of the vehicle's side stand in its hex, on the map or in an offboard pile. */
  const sharesHex = (v: Piece) => {
    const at = (p: Piece) => (p.loc.kind === 'hex' || p.loc.kind === 'offboard' ? `${p.loc.kind}:${p.loc.hex ?? ''}` : null);
    const here = at(v);
    return !!here && !here.endsWith(':') && Object.values(state.pieces).some((p) => p.id !== v.id && p.side === v.side && at(p) === here);
  };
  /** A vehicle's CE/BU switch, in its owner's MPh or APh (ASLRB D5.33). */
  const ceEntry = (v: Piece, pile: boolean): WheelItem => {
    const ceErr = plain(session.check({ type: 'vmove.ce', vehicle: v.id, ce: !v.tags['ce'] }));
    return action(vehicleEntry(v, pile, v.tags['ce'] ? t('screen.vehicle.buttonUp') : t('screen.vehicle.goCe')), () => run({ type: 'vmove.ce', vehicle: v.id, ce: !v.tags['ce'] }, true), { icon: v.tags['ce'] ? t('screen.vehicle.buIcon') : t('screen.vehicle.ceIcon'), disabled: !!ceErr, hint: ceErr ?? t('screen.vehicle.ceHint') });
  };
  const gunTodo = swTodo.filter((s) => gunDef(env, s));
  const vehicleTodo = todo.filter((p) => vehicleDef(env, p));
  /** The hex a piece with a Covered Arc to choose stands in: a Gun's carrier's, a vehicle's own. */
  const facingHexOf = (id: PieceId): HexId | undefined => (id.startsWith(CZ58_RING) ? id.slice(CZ58_RING.length) : isVehiclePiece(id) ? pending[id] : swHexes[id]);
  const isSw = (id: PieceId) => swTodo.some((s) => s.id === id);
  /** The hex each placed weapon sits in: its carrier's. */
  const swHexes: Record<PieceId, HexId> = Object.fromEntries(Object.entries(swAssign).flatMap(([s, h]) => (pending[h] ? [[s, pending[h]!]] : [])));
  /** Everything in the tray and where it sits: units in their hexes, weapons with their carriers. */
  const trayTodo = [...todo, ...swTodo];
  const trayPending: Record<PieceId, HexId> = { ...pending, ...swHexes };
  /**
   * The unit in a hex that takes a weapon dropped there: one of the weapon's group, carrying the
   * fewest weapons so far, a squad before a leader, and one that may take it (offboard, a leader
   * cannot take an HMG: SK1 4.0). The Weapon assignments controls let the player choose a particular carrier.
   */
  const swHolderAt = (swId: PieceId, hex: HexId, assign: Record<PieceId, PieceId> = swAssign): PieceId | null => {
    const sw = state.pieces[swId];
    if (!sw || !placing) return null;
    const force = forceOf(sw);
    const load = (id: PieceId) => Object.values(assign).filter((h) => h === id).length;
    const here = todo.filter((p) => hexOfLoc(pending[p.id] ?? '') === hex && p.tags['force'] === force);
    here.sort((a, b) => load(a.id) - load(b.id) || Number(defOf(env, a).kind === 'leader') - Number(defOf(env, b).kind === 'leader'));
    return (here.find((p) => !weaponDropIllegal(env, placing.owner, todo, pending, assign, swId, p.id)) ?? here[0])?.id ?? null;
  };
  const placeSw = (swId: PieceId, hex: HexId) => {
    if (!placing) return;
    const holder = swHolderAt(swId, hex);
    if (!holder) {
      setError(t('screen.setup.weaponNeedsUnit'));
      return;
    }
    assignSw(swId, holder);
  };
  const assignSw = (swId: PieceId, holder: PieceId) => {
    if (!placing || !pending[holder]) return;
    const next = { ...swAssign, [swId]: holder };
    // The card's constraints bind the weapon where it now stands (a Gun beside a building), as they bind a unit placed.
    const err = weaponDropIllegal(env, placing.owner, todo, pending, swAssign, swId, holder);
    setError(plain(err));
    if (!err) {
      setSwAssign(next);
      setPicked(null);
      // A Gun needs a Covered Arc: handles on its hex's six hexspines offer one.
      if (isGunPiece(swId)) setCaFor(swId);
    }
  };
  const unplaceSw = (swId: PieceId, pick = true) => {
    const { [swId]: _, ...rest } = swAssign;
    setSwAssign(rest);
    setPicked(pick ? swId : null);
    setError(null);
    if (isGunPiece(swId)) {
      const { [swId]: __, ...ca } = pendingCa;
      setPendingCa(ca);
      if (caFor === swId) setCaFor(null);
    }
  };
  /** Point a placed Gun or vehicle at hexspine `spine` of its hex (SK4 3.2.4), and put the handles away. */
  const faceGun = (gunId: PieceId, spine: number) => {
    setPendingCa({ ...pendingCa, [gunId]: spine });
    setCaFor(null);
    setError(null);
  };
  /** Point a vehicle's turret at hexspine `spine` at setup: its Turret Covered Arc may differ from the hull's (SK4 3.3.2). */
  const pointTurret = (id: PieceId, spine: number) => {
    setPendingTca({ ...pendingTca, [id]: spine });
    setCaFor(null);
    setCaTurret(false);
    setError(null);
  };
  const toggleCe = (id: PieceId) => {
    const next = new Set(pendingCe);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPendingCe(next);
  };
  const toggleDugIn = (id: PieceId) => {
    const next = new Set(pendingDugIn);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPendingDugIn(next);
  };
  const toggleHip = (gunId: PieceId) => {
    const next = new Set(openGuns);
    if (next.has(gunId)) next.delete(gunId);
    else next.add(gunId);
    setOpenGuns(next);
  };
  /** Whether a placed Gun may set up hidden where it stands: null if so, a reason to grey the entry, undefined for none. */
  const hipWhy = (gunId: PieceId) => gunHipRefusal(env, gunId, swHexes[gunId], swAssign, statics.scenario.ruleset === 'full-asl');
  const hipAllowed = (gunId: PieceId) => hipWhy(gunId) === null;
  const pendingHip = new Set([...setupHip(env, gunTodo.map((g) => g.id), swHexes, openGuns)].filter(hipAllowed));
  // The other player's setup as they lay it out (online): shown as it changes, translucent until confirmed.
  const theirPlacing = waitingOn && (decision?.kind === 'setup' || decision?.kind === 'offboardSetup') ? decision : null;
  const theirTodo = useMemo(() => (theirPlacing ? piecesToPlace(env, theirPlacing) : []), [theirPlacing, env]);
  const theirDraft = useMemo((): Record<PieceId, HexId> => {
    const d = session.theirDraft;
    if (!theirPlacing || !d || d.decisionId !== theirPlacing.id) return {};
    const ids = new Set(theirTodo.map((p) => p.id));
    return Object.fromEntries(Object.entries(d.placements).filter(([id, hex]) => ids.has(id) && (statics.map.hex(hexOfLoc(hex)) || statics.map.offboardHex(hex))));
  }, [session.theirDraft, theirPlacing, theirTodo, statics]);
  // Their tray, as ours: units and weapons to place, grouped as the card groups them, each placed counter with its hex.
  const theirSwTodo = useMemo(() => theirTodo.flatMap((p) => swHeldBy(state, p.id)).filter((w) => !(defOf(env, w).kind === 'sw' && (defOf(env, w) as { fixed?: boolean }).fixed)), [theirTodo, state, env]);
  const theirTray = useMemo(() => [...theirTodo, ...theirSwTodo], [theirTodo, theirSwTodo]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const theirTrayGroups = useMemo((): TrayGroup[] | null => groupTray(theirTray), [theirTray, scenario]);
  const theirTrayPending = useMemo((): Record<PieceId, HexId> => {
    const d = session.theirDraft;
    if (!theirPlacing || !d || d.decisionId !== theirPlacing.id) return {};
    const ids = new Set(theirTray.map((p) => p.id));
    return Object.fromEntries(Object.entries(d.placements).filter(([id]) => ids.has(id)));
  }, [session.theirDraft, theirPlacing, theirTray]);
  // Our own setup goes out to the opponent as we place it, and is cleared when the decision is answered.
  useEffect(() => {
    if (!session.publishDraft || session.mySide === undefined) return;
    // Whatever may set up hidden or concealed where it stands stays out of the draft the opponent watches, chosen or
    // not: a unit placed first and hidden a moment later would already have been seen there, and a counter's id names
    // it. So: HIP-capable Guns (SK4 6.4) with their crews, units a special rule hides or lets hide (S23 SSR 1, the
    // Japanese 10%), and units in Concealment Terrain (SK4 8.3).
    const hipGuns = new Set([...pendingHip, ...gunTodo.filter((g) => hipAllowed(g.id)).map((g) => g.id)]);
    const secret = new Set([
      ...[...hipGuns].map((g) => swAssign[g]).filter((u): u is PieceId => !!u),
      ...pendingConcealed,
      ...hiddenByRule,
      ...Object.keys(pending).filter((id) => hideable(id) || concealable(id)),
    ]);
    const shownPending = Object.fromEntries(Object.entries(pending).filter(([id]) => !secret.has(id)));
    // Placed weapons go too (for the opponent's view of our tray), unless hidden or carried by a unit kept back.
    const shownSw = Object.fromEntries(Object.entries(swHexes).filter(([sw]) => !hipGuns.has(sw) && !secret.has(swAssign[sw]!)));
    // Full ASL: "the first side sets up out of vision of his opponent" (ASLRB A12.12): no draft is shown at all.
    session.publishDraft(placing && statics.scenario.ruleset !== 'full-asl' ? { decisionId: placing.id, placements: { ...shownPending, ...shownSw } } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placing?.id, pending, openGuns, hiddenFlipped, pendingConcealed, swAssign, swHexes]);
  /** Who this screen shows the game to (`screenViewer`): 'all' shows everything, hidden units included. */
  const seenBy = screenViewer(session, decision?.owner, !!state.result);
  const seeAll = seenBy === 'all';
  const viewer: SideId | null = seeAll ? null : seenBy;
  /** The state as it will be once the pending placements are confirmed (drawn on the board), without what the viewer may not see. */
  const shown: GameState = useMemo(() => {
    // The viewer's redacted view: hidden pieces gone, an enemy's concealed stacks as "?" stand-ins, secrets as their modules show them.
    const base = seeAll ? state : redactState(engine, state, viewer);
    const draft = placing ? pending : theirDraft;
    if (!placing && Object.keys(draft).length === 0) return base;
    const pieces = { ...base.pieces };
    for (const [id, hex] of Object.entries(draft)) {
      const p = pieces[id];
      if (!p) continue;
      // A placement may name an upper building level (full ASL: 'uK4:1').
      pieces[id] = {
        ...p,
        loc: statics.map.hex(hexOfLoc(hex)) ? locationAt(hex) : { kind: 'offboard', edge: p.loc.kind === 'offboard' ? p.loc.edge : undefined, hex },
      };
    }
    // A vehicle wears the facing and CE chosen for it while it is being set up: CE as soon as it is chosen, even while
    // the vehicle keeps its default facing (an offboard entry, say), or the board shows it BU while it will enter CE.
    if (placing)
      for (const v of vehicleTodo) {
        const p = pieces[v.id];
        if (!p) continue;
        const ca = pendingCa[v.id];
        const tca = pendingTca[v.id];
        if (ca === undefined && tca === undefined && !pendingCe.has(v.id)) continue;
        pieces[v.id] = { ...p, tags: { ...p.tags, ...(ca !== undefined ? { vca: ca, ca } : {}), ...(tca !== undefined ? { ca: tca } : {}), ...(pendingCe.has(v.id) ? { ce: true } : {}) } };
      }
    // A stack given an OB concealment counter (SK4 8.3) wears its "?" while it is being set up.
    if (placing)
      for (const id of pendingConcealed) {
        const p = pieces[id];
        if (p) pieces[id] = { ...p, tags: { ...p.tags, concealed: true } };
      }
    // Full ASL: the Dummy "?" placed so far stand on their hexes as the "?" counters they will be (A12.11, A12.12), drawn
    // before the setup is confirmed. Draft ids only: the engine creates the real ones.
    if (placing)
      for (const [hex, n] of Object.entries(pendingDummies))
        for (let k = 0; k < n; k++) pieces[`${placing.owner}.czDraft.${hex}.${k}`] = { id: `${placing.owner}.czDraft.${hex}.${k}`, defId: CZ_DEF_ID, side: placing.owner, loc: { kind: 'hex', hex }, tags: {} };
    // 5/8" Dummy stacks wear their claim and Covered Arc, and a stack's OB "?" taken 5/8" shows over it (ASLRB A12.2, A12.11).
    if (placing && statics.scenario.ruleset === 'full-asl') {
      for (const [hex, d] of Object.entries(pendingDummies58))
        for (let k = 0; k < d.n; k++) pieces[`${placing.owner}.cz58Draft.${hex}.${k}`] = { id: `${placing.owner}.cz58Draft.${hex}.${k}`, defId: CZ5_DEF_ID, side: placing.owner, loc: { kind: 'hex', hex }, tags: { [CZ_CLAIM]: d.claim, [CZ_CA]: d.ca } };
      for (const hex of pendingBig)
        if ([...pendingConcealed].some((id) => pending[id] && hexOfLoc(pending[id]!) === hex)) pieces[`${placing.owner}.cz58Draft.${hex}.big`] = { id: `${placing.owner}.cz58Draft.${hex}.big`, defId: CZ5_DEF_ID, side: placing.owner, loc: { kind: 'hex', hex }, tags: pendingBigCa[hex] !== undefined ? { [CZ_CA]: pendingBigCa[hex] } : {} };
    }
    // Weapons: with the unit they were given to; still in the tray until then (not drawn). A Gun
    // wears the Covered Arc chosen for it, so its wedge shows while it is being set up.
    if (placing)
      for (const s of swTodo)
        pieces[s.id] = {
          ...s,
          loc: swAssign[s.id] ? { kind: 'held', by: swAssign[s.id]! } : { kind: 'offboard', edge: 'setup' },
          ...(pendingCa[s.id] !== undefined ? { tags: { ...s.tags, ca: pendingCa[s.id]! } } : {}),
        };
    // Fortification counters put down in this draft stand on the board as placed ones would, and the units chosen to
    // set up beneath their hex's counter take that position (full ASL B27.1, B26.4).
    let ext = base.ext;
    if (placing && fortDraft.length) {
      const prev = (base.ext['asl.fortifications'] as { counters: unknown[] } | undefined) ?? { counters: [] };
      ext = { ...base.ext, 'asl.fortifications': { ...prev, counters: [...prev.counters, ...fortDraft.map((c, i) => ({ ...c, id: `${placing.owner}.draft${i + 1}`, side: placing.owner }))], ...(pendingBelts.length ? { belts: pendingBelts.map((b) => ({ ...b, side: placing.owner })) } : {}) } };
    }
    if (placing && pendingBeneath.size) {
      const ent = new Set(['foxhole', 'trench', 'ditch']);
      const drafts = (ext['asl.fortifications'] as { counters: { hex: string; kind: string; side: string }[] } | undefined)?.counters ?? [];
      for (const id of pendingBeneath) {
        const p = pieces[id];
        if (!p || p.loc.kind !== 'hex' || p.loc.sub) continue;
        const here = drafts.filter((c) => c.hex === (p.loc as { hex: string }).hex && c.side === placing.owner);
        const e = here.find((c) => ent.has(c.kind));
        const w = here.find((c) => c.kind === 'wire');
        if (!e && !w) continue;
        pieces[id] = { ...p, loc: { ...p.loc, pos: { ...(e ? { ent: e.kind as 'foxhole' } : {}), ...(w ? { wire: 'beneath' as const } : {}) } } };
      }
    }
    return { ...base, pieces, ext };
  }, [placing, pending, swAssign, swTodo, vehicleTodo, pendingCe, pendingConcealed, theirDraft, state, statics, pendingCa, pendingTca, env, viewer, seeAll, fortDraft, pendingBeneath, pendingBelts, pendingDummies, pendingDummies58, pendingBig, pendingBigCa]);
  /** The visible state as a query environment, for everything that lists or inspects what is on the board. */
  const shownEnv: QueryEnv = useMemo(() => engine.env(shown), [engine, shown]);
  /** The stack card is drawn: it is up, nothing hides it (T held, counters hidden, a wheel or facing ring) and the hex has something to list. */
  const peekDrawn = !!peek && stackCard && !unitsHidden && !peekTerrain && !wheel && !caFor && !ring && hasPeek(shownEnv, peek.hex);
  // Esc closes the card while it is up (the keyboard handler above is installed once, so it reads this ref).
  closePeekRef.current = peekDrawn ? () => (closePeek(), true) : null;
  // A card that closes or is hidden under the pointer gets no pointerleave: the pointer is off it all the same,
  // or the card, drawn again where it was, would stay up once the pointer has moved on.
  useEffect(() => {
    if (!peekDrawn) hover.current.overCard = false;
  }, [peekDrawn]);
  // A chit wheel whose counter is gone (eliminated by the opponent online, or taken back) is not drawn and gets no
  // onClose: close it here, or the card it came from stays pinned.
  useEffect(() => {
    if (chitWheel && !state.pieces[chitWheel.piece]) closeChitWheel();
  }, [chitWheel, state]);
  /** The fortification counters this viewer may see, draft ones included, for the board and the wheel (full ASL A12.33). */
  const fortHexes = useMemo((): FortHex[] => {
    if (statics.scenario.ruleset !== 'full-asl') return [];
    // The arrowed end counters of Known minefield belts (B28.46), each pointing along its belt.
    const belts = fortificationsState(shownEnv)?.belts ?? [];
    const beltArrowOf = (hex: HexId): { beltArrow?: number } => {
      for (const b of belts) {
        const path = beltHexes(shownEnv, b);
        if (!path || path.length < 2) continue;
        if (hex === b.from) return { beltArrow: sideToward(statics.map, hex, path[1]!) ?? 0 };
        if (hex === b.to) return { beltArrow: sideToward(statics.map, hex, path[path.length - 2]!) ?? 0 };
      }
      return {};
    };
    return fortificationView(shownEnv, viewer).map((c) => ({
      hex: c.hex,
      kind: c.kind,
      marker: fortMarker(c),
      ...(c.hidden && !c.revealed ? { hidden: true } : {}),
      ...(c.hexside !== undefined ? { hexside: c.hexside, extension: roadblockExtension(shownEnv, c) } : {}),
      ...(c.ca !== undefined ? { ca: c.ca } : {}),
      // A pillbox whose contents the viewer may not inspect, holding units (ASLRB B30.7).
      ...(c.kind === 'pillbox' && c.occupied ? { occupied: true } : {}),
      ...(c.kind === 'mines' && trailBreaksAt(shownEnv, c.hex).length ? { tbs: trailBreaksAt(shownEnv, c.hex) } : {}),
      ...(c.kind === 'mines' && partialTbsAt(shownEnv, c.hex).length ? { partial: partialTbsAt(shownEnv, c.hex).map((p) => p.side) } : {}),
      ...(c.kind === 'mines' ? beltArrowOf(c.hex) : {}),
      label: fortKindName(c),
      // The card the roadblock's bar shows under the pointer (ASLRB B29.2–B29.5).
      ...(c.kind === 'roadblock' && c.hexside !== undefined
        ? (() => {
            const o = roadblockObstacles(shownEnv).find((x) => x.id === c.id);
            const where = o ? `${hexLabel(o.a)}–${hexLabel(o.b)}` : hexLabel(c.hex);
            return { tip: t(c.hidden && !c.revealed ? 'screen.fort.roadblockTipHidden' : 'screen.fort.roadblockTip', { where }) };
          })()
        : {}),
    }));
  }, [shownEnv, viewer, statics]);
  /** The counters of this player's own side in a hex, the draft's included (the wheel's entries while setting up). */
  const fortificationsHereOf = (hex: HexId) => (placing ? fortificationView(shownEnv, placing.owner).filter((c) => c.hex === hex && c.side === placing.owner) : []);
  /** S70's Connection Location (SSR 2): a hidden hex, never drawn; its owner works it from the side panel. */
  const caves = cavesParams(env);
  const connection = caves?.connection ?? null;
  const place = (id: PieceId, hex: HexId) => {
    if (!placing) return;
    if (isSw(id)) {
      placeSw(id, hex);
      return;
    }
    const next = { ...pending, [id]: hex };
    const err = placementIllegal(shownEnv, placing.owner, todo, next, true);
    setError(plain(err));
    if (!err) {
      setPending(next);
      setPicked(null);
      // A vehicle faces into the map from an offboard hex (north otherwise) until the player turns it:
      // handles on its hex's six hexspines offer the Vehicle Covered Arc as soon as it is down.
      if (isVehiclePiece(id)) {
        setPendingCa({ ...pendingCa, [id]: defaultVca(env, hex) });
        setCaFor(id);
        // It is the vehicle the wheel and the facing handles work on (one at a time in a pile).
        setSelectedHex(hex);
        setSelected(new Set([id]));
      }
    }
  };
  const unplace = (id: PieceId, pick = true) => {
    if (isSw(id)) {
      unplaceSw(id, pick);
      return;
    }
    const { [id]: _, ...rest } = pending;
    setPending(rest);
    // Its weapons go back to the tray with it.
    setSwAssign(Object.fromEntries(Object.entries(swAssign).filter(([, h]) => h !== id)));
    setPicked(pick ? id : null);
    setError(null);
    if (isVehiclePiece(id)) {
      const { [id]: __, ...ca } = pendingCa;
      setPendingCa(ca);
      const { [id]: ___, ...tca } = pendingTca;
      setPendingTca(tca);
      if (caFor === id) setCaFor(null);
      setSelected((s) => new Set([...s].filter((x) => x !== id)));
    }
  };
  /** Put the fortification counter in hand down in `hex` (full ASL A12.33, B26–B30): hidden where the rule allows, a roadblock on the first road hexside, a pillbox facing the middle of the map, both then offered their ring. */
  const placeFort = (spec: FortSpec, hex: HexId) => {
    if (!placing || !fortRule || fortLocked) return;
    const side = placing.owner;
    const c: FortPlacement = { ...spec, hex, hidden: !(spec.kind === 'mines' && spec.mines?.known) };
    if (c.kind === 'roadblock') {
      const k = [0, 1, 2, 3, 4, 5].find((side) => !counterTerrainIllegal(env, { ...c, hexside: side }));
      if (k === undefined) {
        setError(plain(counterTerrainIllegal(env, { ...c, hexside: 0 })));
        return;
      }
      c.hexside = k;
    }
    if (c.kind === 'pillbox') {
      const hexes = [...statics.map.hexes()];
      const mid = hexes[Math.floor(hexes.length / 2)]?.id;
      c.ca = mid ? pillboxCaToward(env, hex, mid) : 0;
    }
    // A-T mines on a paved road are placed in full view (B28.53).
    if (c.kind === 'mines' && hipIllegal(env, c)) c.hidden = !c.hidden;
    const err = fortPlaceIllegal(env, side, [...pendingForts, c], pendingBelts);
    setError(plain(err));
    if (err) return;
    setPendingForts([...pendingForts, c]);
    setPickedFort(null);
    setFortRingFor(c.kind === 'roadblock' || c.kind === 'pillbox' ? pendingForts.length : null);
    setSelectedHex(hex);
  };
  const unplaceFort = (i: number) => {
    // A belt hex taken back takes its whole belt with it (B28.46: every hex between the arrows is part of it).
    const belt = pendingForts[i]?.belt;
    if (belt) {
      setPendingForts(pendingForts.filter((c) => c.belt !== belt));
      setPendingBelts(pendingBelts.filter((b) => b.id !== belt));
      setFortRingFor(null);
      setError(null);
      return;
    }
    setPendingForts(pendingForts.filter((_, k) => k !== i));
    if (fortRingFor === i) setFortRingFor(null);
    setError(null);
  };
  const changeFort = (i: number, patch: Partial<FortPlacement>) => {
    const next = pendingForts.map((c, k) => (k === i ? { ...c, ...patch } : c));
    const err = placing ? fortPlaceIllegal(env, placing.owner, next, pendingBelts) : null;
    setError(plain(err));
    if (!err) setPendingForts(next);
  };
  /**
   * Lay a Known minefield belt from `from` to `to` (ASLRB B28.46): every hex between, inclusive, becomes a Known minefield
   * record, unmined until a strength is chosen in the tray's strip; a Known minefield already placed there joins the belt.
   */
  const layBelt = (from: HexId, to: HexId, grain: MineBelt['grain']) => {
    if (!placing) return;
    const path = beltHexes(env, { from, to, grain });
    if (!path) {
      setError(t(grain === 'hex' ? 'screen.fort.beltNotHexGrain' : 'screen.fort.beltNotAltGrain', { from: hexLabel(from), to: hexLabel(to) }));
      return;
    }
    const id = `belt${pendingBelts.length + 1}`;
    const belts = [...pendingBelts, { id, from, to, grain }];
    const forts = pendingForts.map((c) => (c.kind === 'mines' && c.mines?.known && path.includes(c.hex) && !c.belt ? { ...c, belt: id } : c));
    for (const h of path) if (!forts.some((c) => c.kind === 'mines' && c.hex === h)) forts.push({ kind: 'mines', hex: h, hidden: false, mines: { known: true, dummy: true }, belt: id });
    const err = fortPlaceIllegal(env, placing.owner, forts, belts);
    setError(plain(err));
    if (err) return;
    setPendingForts(forts);
    setPendingBelts(belts);
    setBeltTool(null);
  };
  /** Top placed counter in a hex (the one a drag or click picks up). */
  const placedAt = (hex: HexId) => {
    const here = todo.filter((p) => hexOfLoc(pending[p.id] ?? '') === hex);
    // The selected vehicle sits on top of its pile, as drawn.
    const sel = here.find((p) => selected.has(p.id) && isVehiclePiece(p.id));
    if (sel) return sel.id;
    // Squads above leaders, as drawn.
    here.sort((a, b) => Number(defOf(env, b).kind !== 'leader') - Number(defOf(env, a).kind !== 'leader'));
    return here.length ? here[here.length - 1]!.id : null;
  };
  /**
   * The placed counters of a hex in the order clicks pick them: the unit a drag takes first, then the
   * other units, then the weapons they carry, so a weapon can be picked up and moved on its own.
   */
  const pickOrderAt = (hex: HexId): PieceId[] => {
    const top = placedAt(hex);
    const units = todo.filter((p) => hexOfLoc(pending[p.id] ?? '') === hex).map((p) => p.id);
    const weapons = swTodo.filter((w) => hexOfLoc(swHexes[w.id] ?? '') === hex).map((w) => w.id);
    return [...(top ? [top] : []), ...units.filter((id) => id !== top), ...weapons];
  };
  const autoPlace = () => {
    if (!placing) return;
    if (fortRule && !fortLocked && pendingForts.length === 0) setPendingForts(defaultFortPlacement(env, placing.owner));
    // Weapons not yet given out go to their card's carriers (or, where the player swapped them, to the unit left without one),
    // and the units are placed with the weapons where they will stand.
    const assign = defaultSwAssignment(env, todo, swAssign);
    const next = defaultPlacement(env, placing.owner, todo, pending, assign);
    if (!next) {
      const why = placementIllegal(env, placing.owner, todo, pending, true, assign);
      setError(why ? t('screen.setup.autoPlaceRefused', { why: plain(why)! }) : t('screen.setup.autoPlaceNoFit'));
      return;
    }
    setPending(next);
    setSwAssign(assign);
    // Guns without a Covered Arc yet face the middle of the map (the player can turn them before confirming).
    const hexes = [...statics.map.hexes()];
    const mid = hexes[Math.floor(hexes.length / 2)]?.id;
    const ca = { ...pendingCa };
    for (const v of vehicleTodo) if (ca[v.id] === undefined && next[v.id]) ca[v.id] = defaultVca(env, next[v.id]!);
    for (const g of gunTodo) {
      const at = assign[g.id] ? next[assign[g.id]!] : undefined;
      if (ca[g.id] !== undefined || !at || !mid) continue;
      ca[g.id] = spineToward(env, at, mid) ?? 0;
    }
    setPendingCa(ca);
    setPicked(null);
  };
  // Weapons in the tray, not yet given to a unit, stand nowhere (not with the carrier the card gave them).
  const swWhere = useMemo(() => ({ ...Object.fromEntries(swTodo.map((w) => [w.id, '-'])), ...swAssign }), [swTodo, swAssign]);
  const reserveWeapons = useMemo(() => placing?.kind === 'offboardSetup' ? reserveWeaponAssignments(env, todo, swTodo, pending, swAssign) : { sw: swAssign, error: null, weapons: 0 }, [placing, env, todo, swTodo, pending, swAssign]);
  const setupError = placing ? plain(reserveWeapons.error ?? placementIllegal(shownEnv, placing.owner, todo, pending, false, { ...swWhere, ...reserveWeapons.sw }) ?? swAssignmentIllegal(env, placing.owner, todo, reserveWeapons.sw) ?? reserveIllegal(env, placing.owner, todo, pending, reserveWeapons.sw)) : null;
  // A card's deployment hexes with minimums by each (LMA9 SSR 1): how far the placements so far go.
  const anchors = useMemo(() => (placing ? setupAnchorProgress(env, placing.owner, pending, swWhere) : []), [placing, env, pending, swWhere]);
  // A reserve rule (SSR tactical reserve) lets this setup leave units behind to enter later.
  // Reinforcements set up on the map hexes their card names rather than offboard (ASLRB A2.51): the panel says so.
  const appearing = placing?.kind === 'offboardSetup' ? appearMix(todo) : 'none';
  const reserve = useMemo(() => (placing?.kind === 'offboardSetup' ? (todo.map((p) => reserveRuleFor(env, p)).find((r) => r) ?? null) : null), [placing, todo, env]);
  // Every entry edge the card names, and any a reserve rule has since sent units to ('N,E'), as
  // one sorted key: the hex list below is rebuilt only when that set changes, not on every action
  // (BoardView rebuilds its whole canvas when the list it was set up with is replaced).
  const entryEdges = useMemo(() => {
    // A force that appears on map hexes (ASLRB A2.51) enters by no edge: none is drawn for it.
    const edges = new Set(scenario.forces.flatMap((f) => (f.setup.kind === 'enter' && !f.setup.appear ? [f.setup.edge] : [])));
    for (const p of Object.values(state.pieces)) if (typeof p.tags['entryEdge'] === 'string') for (const e of p.tags['entryEdge'].split(',')) edges.add(e);
    return [...edges].sort().join(',');
  }, [scenario, state.pieces]);
  /**
   * The map's exit hexes, whoever may use them and from whatever turn: the offboard hexes beyond them are drawn and
   * clickable, so a stack leaves the map with an ordinary step.
   */
  const exitAreas = useMemo(() => {
    const out = new Set<HexId>();
    for (const side of scenario.sides) for (const h of exitHexesEver(scenario, statics.map, side.side)) out.add(h);
    return [...out].sort().join(',');
  }, [scenario, statics]);
  // Offboard hexes a step may enter now (a Recalled AFV at its friendly board edge, SK4 7.10).
  const offboardSteps = useMemo(() => offboardStepKey(legal, statics.map), [legal, statics]);
  const offboardShown = useMemo(() => offboardHexesShown(statics.map, entryEdges, exitAreas, offboardSteps), [entryEdges, exitAreas, offboardSteps, statics]);
  const objectives = useMemo(() => objectiveAreas(scenario, statics.map), [scenario, statics]);
  // Control chits only on the hexes a victory condition turns on, read as it reads them; elsewhere they are clutter.
  const control = useMemo(() => (controlMatters(scenario) ? controlChits(env, scenario) : {}), [env, scenario]);

  const [mgArcAsk, setMgArcAsk] = useState<{ state: GameState; owner: string; action: Omit<Action, 'side' | 'decisionId'>; keepSelection: boolean } | null>(null);
  useEffect(() => setMgArcAsk(null), [state, owner]);

  const reset = () => {
    setSelected(new Set());
    setTarget(null);
    setDirectors([]);
    setDeclared(false);
    setGunShot(null);
    setPfShot(null);
    setMode('normal');
    setSnapAim(false);
    setSprayWith(null);
  };

  const run = (a: Omit<Action, 'side' | 'decisionId'>, keepSelection = false) => {
    if (resolving) return t('screen.act.waitForDice');
    const decl = (a.type === 'fire' || a.type === 'defFire') ? withUnambiguousFieldOfFire(env, a['decl'] as FireDeclaration) : undefined;
    if (decl) a = { ...a, decl };
    if (decl && owner && fieldOfFireChoices(env, decl).length) {
      const why = plain(session.check(a));
      if (why) { setError(why); return why; }
      setMgArcAsk({ state, owner, action: a, keepSelection });
      return t('screen.act.chooseFieldOfFire');
    }
    setSnapShown(null);
    const err = session.act(withGoingOn(a));
    if (!err && decl?.snap && ms) setSnapShown({ hex: decl.snap[0], from: decl.snap[1], units: firstFireTargets(env, ms) });
    setError(plain(err));
    if (!err && !keepSelection) reset();
    return err;
  };
  /** Take back a move that has spent nothing: the units that were to move stay selected, ready for another choice
   * (Assault Movement, Double Time) instead of being picked out of their stack again. */
  const cancelMove = () => {
    const units = ms?.units ?? [];
    const err = run({ type: 'move.cancel' });
    if (!err) setSelected(new Set(units.filter((u) => state.pieces[u])));
    return err;
  };
  /** The latest `run`, for callbacks held by memoised overlays. */
  const runRef = useRef(run);
  runRef.current = run;
  /** Full ASL: the roadblock hexside the moving stack has just crossed into its hex (ASLRB B29.4), named for the prompt. */
  const roadblockCrossed = (): string | null => {
    if (!fullAslRules || !ms?.hex || !ms.from || ms.hexesEntered === 0) return null;
    const last = ms.trail?.[ms.trail.length - 1];
    if (!last || last.hex !== ms.hex || last.mp !== ms.mfHere) return null;
    return roadblockBetween(env, ms.from, ms.hex) ? `${hexLabel(ms.from)}–${hexLabel(ms.hex)}` : null;
  };
  /** The Wire Exit drs for a prompt: each unit's dr, the MF it paid and where it ended (ASLRB B26.4). */
  const wireDrText = (drs: WireExitResult[]) =>
    drs.map((r) => t(r.outcome === 'beneath' ? 'screen.wire.drBeneath' : 'screen.wire.drOnTop', { unit: pieceLabel(env, state.pieces[r.unit]).replace(/^\S+ /, ''), dr: r.dr, mf: r.mf })).join('; ');
  /** The legal next rout step of a unit into `to` (normal, or Low Crawl as chosen for a first step), if any. */
  const routStepTo = (unit: PieceId, to: HexId, crawl = lowCrawl && !routing, woods = false) => {
    const opts = legal.filter((a) => a.type === 'rout.step' && a['unit'] === unit && !!a['lowCrawl'] === crawl && !!a['woods'] === woods);
    const loc = clickLoc(opts.map((a) => a['to'] as string), to, hexOfId(state, unit));
    return opts.find((a) => a['to'] === loc);
  };
  /**
   * Why a broken unit may not take its first rout step into each hex beside it, distinct reasons only. A rout
   * may never shorten the range to a Known enemy unit in LOS, broken or far away (ASLRB A10.51), which can box
   * a unit in with no hex to go to; without the reason the map just stays dark.
   */
  const routRefusals = (unit: PieceId, only?: HexId): string[] => {
    const p = state.pieces[unit];
    if (p?.loc.kind !== 'hex') return [];
    // The off-board hex beyond an edge hex too: the rules say why it may not be entered (ASLRB A2.6).
    const offEdge = only && statics.map.offboardHex(only) && statics.map.offboardNeighbors(only).onboard.includes(p.loc.hex) ? [only] : [];
    const near = [...statics.map.neighbors(p.loc.hex), ...offEdge].filter((h) => !only || h === only);
    return [...new Set(near.map((to) => plain(session.check({ type: 'rout.step', unit, to }))).filter((m): m is string => !!m))];
  };
  /** Whether the routing unit may end its rout where it stands (a legal building or woods hex, SK1 3.6). */
  const canStopRout = !!routing && legal.some((a) => a.type === 'rout.stop' && a['unit'] === routing.unit);
  /**
   * A rout standing in a building or woods hex it may not end in: the engine's reason, naming the hex it must reach
   * (SK1 3.6: the nearest one in MF, unless that one may be ignored), so the hex is not taken for anything but shelter.
   */
  const routStopWhy = (() => {
    if (!routing || canStopRout) return null;
    const at = hexOfId(state, routing.unit);
    return at && terrainOf(env, at).routShelter ? plain(session.check({ type: 'rout.stop', unit: routing.unit })) : null;
  })();
  /**
   * Walk a routing unit one hex: the first step takes the ticked leaders along (SK1 3.6) and may be a Low
   * Crawl; each hex is chosen by the player, so a route through Open Ground is theirs to take.
   */
  const routStep = (unit: PieceId, to: HexId, leaders: PieceId[] = [], woods = false, confirmed = false) => {
    const opt = routStepTo(unit, to, lowCrawl && !routing, woods);
    if (!opt) return t('screen.rout.cannotRoutInto', { unit: pieceLabel(env, state.pieces[unit]!), hex: hexLabel(to) });
    const escorts = routing ? [] : routEscorts(env, unit).filter((l) => leaders.includes(l));
    // A step that leaves the rout no way on and no hex to stop in, beside an unbroken Known Enemy Unit, eliminates the
    // unit for failure to rout (SK1 3.6): legal, but asked first, since each click walks the routing unit one more hex.
    const strands = !confirmed && !opt['lowCrawl'] ? routStepStrands(env, unit, opt['to'] as string, { leaders: escorts, woods }) : null;
    if (strands) {
      playSfx('ui.deny');
      setRoutAsk({ unit, to, leaders, woods, enemy: strands.id });
      return null;
    }
    const err = run({ ...opt, ...(escorts.length ? { leaders: escorts } : {}) }, true);
    // Low Crawl is chosen per unit: once one has crawled, the next broken unit routs normally unless
    // the player picks Low Crawl again (the wheel entry is a toggle, so a setting left on would flip off).
    if (!err && opt['lowCrawl']) setLowCrawl(false);
    return err;
  };
  useEffect(() => setLowCrawl(false), [phase]);
  /** A rout step that would strand its unit beside the enemy, waiting for the player's answer (see `routStep`). */
  const [routAsk, setRoutAsk] = useState<{ unit: PieceId; to: HexId; leaders: PieceId[]; woods: boolean; enemy: PieceId } | null>(null);
  useEffect(() => setRoutAsk(null), [decision?.id]);
  // Fire lined up on a weapon or unit the game has since taken away (destroyed, dropped, passed, eliminated by
  // enemy fire) is dropped, so the panel and the map clicks never aim a weapon nobody possesses.
  useEffect(() => {
    const fix = staleFire(env, { selected, declared, gunShot, pfShot });
    if (!fix) return;
    setSelected(fix.selected);
    if (fix.declared !== declared) setDeclared(fix.declared);
    if (fix.clearGunShot) setGunShot(null);
    if (fix.clearPfShot) setPfShot(null);
    if (fix.clearGunShot || fix.clearPfShot || fix.declared !== declared) setTarget(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  // Ending a phase with rallies unrolled, units unmoved or reinforcements still offboard asks first.
  const [endAsk, setEndAsk] = useState<EndPhaseWarning | null>(null);
  useEffect(() => setEndAsk(null), [decision?.id]);
  /** A wheel entry for one DM choice (SK1 3.1 g). */
  const dmItem = (c: DmChoice): WheelItem =>
    action(c.label, () => run({ type: c.kind === 'keep' ? 'rally.dmKeep' : 'rally.dmRemove', unit: c.unit }), {
      icon: c.kind === 'keep' ? '⚑' : '⚐',
      disabled: !!c.why,
      hint: plain(c.why) ?? c.hint,
    });
  const endPhase = () => {
    const w = endPhaseWarning(env, legal);
    if (w) {
      playSfx('ui.deny');
      setEndAsk(w);
    } else run({ type: 'endPhase' });
  };
  /** MF a moving unit still has for any step; the road bonus (shown apart) pays only for another road step. */
  const mfLeft = (u: PieceId) => (ms ? (ms.allowance[u] ?? 0) - (ms.spent[u] ?? 0) : 0);
  const previewMfLeft = (u: PieceId) => (previewMs ? (previewMs.allowance[u] ?? 0) - (previewMs.spent[u] ?? 0) : 0);
  /**
   * A moving stack that can go nowhere because some of its units are out of MF while the others still have
   * some (SK1 3.3 lets the stack break up): who is spent and who could go on.
   */
  const stuck = useMemo(() => {
    if (!ms || ms.units.length < 2 || legal.some((a) => a.type === 'move.step')) return null;
    const left = Object.fromEntries(ms.units.map((u) => [u, mfLeft(u)]));
    const most = Math.max(...Object.values(left));
    const spent = ms.units.filter((u) => left[u]! < most);
    if (!spent.length) return null;
    return { spent, rest: ms.units.filter((u) => !spent.includes(u)) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ms, legal]);
  const endLabel = phase === 'RPh' || phase === 'RtPh' ? t('screen.phase.done') : t('screen.phase.end');
  /**
   * A moving stack that has spent all its MF, and can do nothing else that costs none, ends its move by
   * itself. It arms when an action is added (a step, a smoke try, or the enemy's Defensive First Fire
   * against it) and is disarmed by an undo, so undoing back to a spent stack leaves it where it stands.
   * Dropping a SW is free but does not hold the move open: the APh allows it too. A move that has spent nothing never ends
   * by itself (`moveEndsItself`).
   */
  const autoEnd = useRef({ count: session.actionCount, armed: false });
  useEffect(() => {
    const a = autoEnd.current;
    if (session.actionCount !== a.count) a.armed = session.actionCount > a.count;
    a.count = session.actionCount;
    if (!a.armed || !owner) return;
    if (decision?.kind !== 'phase' || phase !== 'MPh' || !ms?.hex || ms.vehicle || !moveEndsItself(ms, legal)) {
      // Still resolving or another side deciding: wait. Otherwise this stack can act on, so stay out of it.
      if (decision?.kind === 'phase') a.armed = false;
      return;
    }
    // A beat to see the counter land before it is marked as moved.
    const t = window.setTimeout(() => {
      a.armed = false;
      runRef.current({ type: 'move.end' });
    }, 350);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, owner, session.actionCount]);
  /**
   * Full ASL Human Wave (ASLRB A25.232): a HW Unit with exactly one option this Impulse is moved for its owner, a beat after
   * the last action, with the log saying it was its only option. Armed only by a new action (the declaration, a step), so an
   * undo stays where it is.
   */
  const hwAuto = useRef({ count: session.actionCount, armed: false });
  useEffect(() => {
    const a = hwAuto.current;
    if (session.actionCount !== a.count) a.armed = session.actionCount > a.count;
    a.count = session.actionCount;
    if (!a.armed || !owner || !fullAslRules || decision?.kind !== 'phase' || phase !== 'MPh') return;
    const st = humanWaveState(env);
    if (!st || st.side !== owner || st.dff || st.stepping) return;
    const step = hwAutoStep(env);
    if (!step) return;
    const t = window.setTimeout(() => runRef.current(step, true), 450);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, owner, session.actionCount]);
  /**
   * At a Banzai Impulse's end the DEFENDER may fire at any Banzai hex (SK4 8.1.8.6): a shot at one whose window is still
   * to come first goes to that window (`banzai.window`), then fires once it is open.
   */
  const [afterWindow, setAfterWindow] = useState<{ hex: HexId; gun: boolean } | null>(null);
  const toBanzaiWindow = (hex: HexId, then: 'fire' | 'gun' | null) => {
    const err = run({ type: 'banzai.window', hex }, true);
    if (!err && then) setAfterWindow({ hex, gun: then === 'gun' });
  };
  const toHwWindow = (hex: HexId, then: 'fire' | 'gun' | null) => {
    const err = run({ type: 'hw.window', hex }, true);
    if (!err && then) setAfterWindow({ hex, gun: then === 'gun' });
  };
  useEffect(() => {
    if (!afterWindow || resolving) return;
    if (decision?.kind !== 'firstFire' || ms?.hex !== afterWindow.hex) {
      // The window never opened (nobody left who could fire there): nothing to fire.
      if (decision?.kind !== 'firstFire') setAfterWindow(null);
      return;
    }
    const { hex, gun } = afterWindow;
    setAfterWindow(null);
    if (gun) fireGunAt(hex);
    else fireAt(hex);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [decision?.id, resolving]);
  // An undo (here, or one the opponent allowed online) leaves nothing selected from the position it took back.
  const lastCount = useRef(session.actionCount);
  useEffect(() => {
    if (session.actionCount < lastCount.current) reset();
    lastCount.current = session.actionCount;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.actionCount]);
  /**
   * Decline a First Fire opportunity: on the wheel, the top bar, the side panel and the P key alike. With
   * nothing left to fire at, the same pass keeps a weapon's Rate of Fire (the `rofResidual` decision).
   */
  const canPass = !!owner && (decision?.kind === 'firstFire' || decision?.kind === 'rofResidual');
  const passFirstFire = () => run({ type: 'defPass' });
  passRef.current = canPass ? passFirstFire : null;
  const passLabel = decision?.kind === 'rofResidual' ? t('screen.pass.keepRof') : t('screen.pass.pass');
  const passHint = decision?.kind === 'rofResidual' ? t('screen.pass.keepRofHint') : t('screen.pass.passHint');
  /**
   * A mid-phase decision waiting on this player (the enemy's move interrupted for Defensive First Fire, a
   * ROF choice, a Motion facing): a standing cue on the board until it is answered. Players missed the
   * three-second banner and did not know the game was waiting for them to fire or pass.
   */
  const yourCall = useMemo((): { title: string; text: string } | null => {
    if (!owner || !decision || resolving) return null;
    const at = decision.data?.['hex'] ? hexLabel(String(decision.data['hex'])) : '';
    // The Rally Phase is shared: after the attacker's rallies it passes to the defender, in the enemy's turn.
    if (decision.kind === 'phase' && phase === 'RPh' && owner !== state.attacker) {
      const broken = Object.values(state.pieces).some((p) => p.side === owner && p.loc.kind === 'hex' && p.tags['broken'] === true);
      const malf = Object.values(state.pieces).some((p) => p.side === owner && p.loc.kind !== 'eliminated' && p.tags['malf'] === true);
      return { title: t('screen.yourCall.rallyTitle'), text: t(broken && malf ? 'screen.yourCall.rallyBoth' : broken ? 'screen.yourCall.rallyBroken' : malf ? 'screen.yourCall.rallyMalf' : 'screen.yourCall.rallyNothing') };
    }
    switch (decision.kind) {
      case 'firstFire': {
        // A Banzai Impulse's end (SK4 8.1.8.6): one hex's window at a time, any of them first.
        const others = banzaiWindowsPending(env);
        // Full ASL: a Human Wave Impulse's end (ASLRB D14.32): one Location's window at a time, any of them first.
        if (humanWaveState(env)?.dff) {
          // A window behind a mandatory TPBF elsewhere is not offered yet (A8.312).
          const rest = hwWindowsPending(env).filter((l) => !hwWindowIllegal(env, l));
          return { title: t('screen.yourCall.hwTitle', { at }), text: rest.length ? t('screen.yourCall.hwOthers', { hexes: rest.map(hexLabel).join(', ') }) : t('screen.yourCall.hw') };
        }
        if (banzaiState(env)?.dff)
          return { title: t('screen.yourCall.banzaiTitle', { at }), text: others.length ? t('screen.yourCall.banzaiOthers', { hexes: others.map(hexLabel).join(', ') }) : t('screen.yourCall.banzai') };
        return decision.data?.['ending']
          ? { title: t('screen.yourCall.moveOverTitle', { at }), text: t(ms && assaultMoving(ms) ? 'screen.yourCall.moveOverAssault' : 'screen.yourCall.moveOver') }
          : (() => {
              // Full ASL: a MF spent within the hex to go beneath or climb out of its entrenchment (ASLRB B27.4, A8.12).
              const se = ms && statics.scenario.ruleset === 'full-asl' ? stackEntrenchment(env, ms) : null;
              // The stack's latest expenditure was in its own hex: nothing entered this move yet, or a second trail entry for the hex.
              const trail = ms?.trail ?? [];
              const inPlace = !!ms?.hex && trail.length > 0 && trail[trail.length - 1]!.hex === ms.hex && (ms.hexesEntered === 0 || trail.filter((t) => t.hex === ms.hex).length >= 2);
              const drs = statics.scenario.ruleset === 'full-asl' ? lastWireExit(env) : null;
              if (drs) return { title: t('screen.yourCall.dffTitle', { at }), text: t('screen.yourCall.dffWire', { drs: wireDrText(drs) }) };
              if (se && inPlace) {
                const name = entrenchmentName(se.counter);
                return { title: t('screen.yourCall.dffTitle', { at }), text: se.beneath ? t('screen.yourCall.dffGoingBeneath', { name }) : t('screen.yourCall.dffClimbingOut', { name }) };
              }
              const assault = !!ms && assaultMoving(ms);
              return {
                title: t('screen.yourCall.dffTitle', { at }),
                text: se?.beneath
                  ? t(assault ? 'screen.yourCall.dffMovingAssaultBeneath' : 'screen.yourCall.dffMovingBeneath', { name: entrenchmentName(se.counter) })
                  : t(assault ? 'screen.yourCall.dffMovingAssault' : 'screen.yourCall.dffMoving'),
              };
            })()
      }
      case 'rofResidual':
        return { title: t('screen.yourCall.rofTitle'), text: t('screen.yourCall.rof', { at }) };
      case 'motionFacing':
        return { title: t('screen.yourCall.motionTitle'), text: t('screen.yourCall.motion') };
      default:
        return null;
    }
  }, [owner, decision, resolving, phase, state.attacker, state.pieces, ms]);
  // Online, the tab title says when the game waits on this player, so a tab switched away from shows it.
  useEffect(() => {
    if (typeof session.mySide !== 'string') return;
    document.title = owner && !resolving ? (yourCall ? t('screen.tabTitle.yourCall') : t('screen.tabTitle.yourMove')) : t('screen.tabTitle.idle');
    return () => {
      document.title = t('screen.tabTitle.idle');
    };
  }, [owner, resolving, yourCall, session.mySide]);
  /**
   * Weapons that kept ROF in Defensive First Fire and may give it up for the attack's Residual FP instead
   * (SK1 3.3.1). Firing them again or passing keeps the ROF; only a decline is an action.
   */
  const rofChoiceUi = useMemo((): RofChoiceItem[] => {
    if (!owner || !decision || decision.owner !== owner || (decision.kind !== 'firstFire' && decision.kind !== 'rofResidual')) return [];
    return rofChoices(env)
      .flatMap((c) =>
        c.pending.map((sw): RofChoiceItem => {
          const p = state.pieces[sw];
          const holder = p?.loc.kind === 'held' ? p.loc.by : sw;
          const canFire =
            decision.kind === 'firstFire' && !!p && defOf(env, p).kind === 'sw' && legal.some((a) => a.type === 'defFire' && (a['decl'] as FireDeclaration).sw.includes(sw));
          const r = rofDeclineResidual(env, sw);
          // Full ASL Spraying Fire: the second Location's Residual FP too (ASLRB A8.24).
          return { sw, label: p ? pieceLabel(env, p).replace(/^\S+ /, '') : sw, at: hexOfId(state, holder), target: c.hex, targetName: hexLabel(c.hex), residual: r?.residual ?? 0, canFire, ...(r?.also ? { also: { name: hexLabel(r.also.hex), residual: r.also.residual } } : {}) };
        }),
      )
      .filter((c) => c.residual > 0 || (c.also?.residual ?? 0) > 0);
  }, [owner, decision, env, state, legal]);
  /**
   * The vehicle whose hull and turret the owner may turn now, and the actions that do it: the vehicle
   * moving in its MPh (at the MP cost), or a defending vehicle that has just gone into Motion by a Motion
   * Status attempt and may change its facing freely (SK4 3.3.2.1). The on-map handles and the Q/E/A/D keys
   * serve both.
   */
  const turnable = useMemo((): { v: Piece; hex: HexId; moving: boolean; turn(vca: number): Omit<Action, 'side' | 'decisionId'>; turret(tca: number): Omit<Action, 'side' | 'decisionId'>; hullHint: string; turretHint: string } | null => {
    if (!owner || !decision || decision.owner !== owner) return null;
    // A vehicle waiting offboard to enter turns there too, from its offboard hex (SK4 3.3, 3.3.2).
    const at = moverHex(ms);
    if (decision.kind === 'phase' && phase === 'MPh' && ms?.vehicle && at) {
      const v = state.pieces[ms.units[0]!]!;
      return { v, hex: at, moving: true, turn: (vca) => ({ type: 'vmove.turn', vca }), turret: (tca) => ({ type: 'vmove.turret', tca }), hullHint: t('screen.facing.hullMoving'), turretHint: t('screen.facing.turretMoving') };
    }
    if (decision.kind === 'motionFacing') {
      const v = state.pieces[decision.data?.['vehicle'] as string];
      if (v?.loc.kind === 'hex') return { v, hex: v.loc.hex, moving: false, turn: (vca) => ({ type: 'defMotion.turn', vehicle: v.id, vca }), turret: (tca) => ({ type: 'defMotion.turret', vehicle: v.id, tca }), hullHint: t('screen.facing.hullMotion'), turretHint: t('screen.facing.turretMotion') };
    }
    return null;
  }, [owner, decision, phase, ms, state.pieces]);
  const facingDone = turnable && !turnable.moving ? () => run({ type: 'defMotion.done', vehicle: turnable.v.id }) : null;
  /** Defending vehicles that may make a Motion Status attempt at this expenditure (SK4 3.3.2.1), for the side panel. */
  const motionAttempts = useMemo(() => {
    if (!owner || decision?.kind !== 'firstFire') return [];
    return legal
      .filter((a) => a.type === 'defMotion')
      .map((a) => {
        const v = state.pieces[a['vehicle'] as string]!;
        const mp = env.query('vehicle.motionMp', { vehicle: v.id }, 0);
        return { vehicle: v.id, label: pieceLabel(env, v).replace(/^\S+ /, ''), mp, hint: t('screen.motion.attemptHint', { mp }) };
      });
  }, [owner, decision, legal, state.pieces, env]);
  vehicleKeysRef.current = turnable
    ? (key) => {
        const vca = Number(turnable.v.tags['vca'] ?? 0);
        const tca = Number(turnable.v.tags['ca'] ?? vca);
        const a =
          key === 'q' ? turnable.turn((vca + 5) % 6)
          : key === 'e' ? turnable.turn((vca + 1) % 6)
          : key === 'a' ? turnable.turret((tca + 5) % 6)
          : key === 'd' ? turnable.turret((tca + 1) % 6)
          : key === 's' && turnable.moving ? { type: 'vmove.delay', mp: 1 }
          : null;
        if (!a) return false;
        if (session.check(a) === null) run(a, true);
        return true;
      }
    : null;
  /** Lock in the setup: on the wheel and the top bar alike, enabled once every unit sits in a legal hex. */
  const setupLeft = todo.length - Object.keys(pending).length;
  const swLeft = swTodo.length - Object.keys(swAssign).length;
  // Full ASL: a Gun set up in a pillbox takes its Covered Arc, with no choice (ASLRB B30.1): no facing ring for it.
  const pillboxCaOf = (gunId: PieceId): number | undefined => {
    const by = swAssign[gunId];
    const loc = by ? pending[by] : undefined;
    const pb = loc && isPillboxLoc(loc) ? fortificationsHereOf(hexOfLoc(loc)).find((c) => c.kind === 'pillbox') : undefined;
    return pb?.ca !== undefined ? arcSpine(pb.ca) : undefined;
  };
  const caLeft = gunTodo.filter((g) => swAssign[g.id] && pendingCa[g.id] === undefined && pillboxCaOf(g.id) === undefined).length;
  const gunsField = Object.fromEntries(gunTodo.filter((g) => swAssign[g.id] && (pendingCa[g.id] !== undefined || pillboxCaOf(g.id) !== undefined)).map((g) => [g.id, { ca: pillboxCaOf(g.id) ?? pendingCa[g.id]!, ...(pendingHip.has(g.id) ? { hip: true } : {}) }]));
  // A vehicle may dig in only where it sets up on the map and a special rule lets its side do so.
  const digInRule = placing ? digInParams(env, placing.owner) : undefined;
  // Squads a special rule lets the side split into half-squads at setup (LMA7 SSR 3, `setup-deploy`).
  const deployRule = placing ? setupDeployParams(env, placing.owner) : undefined;
  // Full ASL A2.9: the group's 10% (FRU), with the squads still to place; a nationality that may not Deploy gets its reason.
  const aslSetupQuota = useMemo(() => {
    if (!placing || statics.scenario.ruleset !== 'full-asl') return null;
    const squads = todo.filter((p) => defOf(env, p).kind === 'squad');
    const any = squads[0] ?? todo.find((p) => p.tags[DEPLOYED_FROM] !== undefined);
    const quota = any ? deployQuota(env, placing.owner, any.id) : null;
    return quota ? { quota, squads } : null;
  }, [placing, todo, env, statics]);
  const canDigIn = (id: PieceId) => !!digInRule && !digInRule.defs && placing?.kind === 'setup' && !!pending[id];
  const vehiclesField = Object.fromEntries(vehicleTodo.filter((v) => pending[v.id]).map((v) => [v.id, { vca: pendingCa[v.id] ?? defaultVca(env, pending[v.id]!), ...(pendingTca[v.id] !== undefined && vehicleDef(env, v)?.turret !== 'NT' ? { tca: pendingTca[v.id] } : {}), ...(pendingCe.has(v.id) ? { ce: true } : {}), ...(pendingDugIn.has(v.id) && canDigIn(v.id) ? { dugIn: true } : {}) }]));
  // Hidden units (SSR): only those still placed where hiding is allowed go into the setup.
  const hiddenRule = hiddenUnitsParams(env);
  // A card that sets whole forces up hidden (LMA4 SSR 2) leaves no choice: the engine hides them as the setup is placed.
  const hiddenByRule = hiddenRule?.forces?.length && placing?.owner === hiddenRule.side ? compulsoryHidden(env, todo.map((p) => p.id), pending) : [];
  const hideable = (id: PieceId) => !!hiddenRule && !hiddenRule.forces?.length && placing?.owner === hiddenRule.side && !!pending[id] && !hideIllegal(env, id, hexOfLoc(pending[id]!), swAssign);
  // A crew whose Gun may use HIP hides by the Gun (SK4 6.4), shown or hidden with it, outside the rule's choice.
  const hipGunCrews = new Set(gunTodo.filter((g) => hipAllowed(g.id) && !hiddenByRule.some((id) => swAssign[g.id] === id)).map((g) => swAssign[g.id]).filter(Boolean));
  const hiddenByDefault = hiddenRule?.quota === undefined;
  const hiddenField = setupHidden(Object.keys(pending), (id) => hideable(id) && !hipGunCrews.has(id), hiddenFlipped, hiddenByDefault);
  const hiddenSet = new Set(hiddenField);
  /** Squad equivalents of MMC hidden so far, against a hidden-units quota (SK4 8.1.8.5). */
  const hiddenSe = squadEquivalents(env, hiddenField.map((id) => state.pieces[id]!).filter((p) => p && mmc(env, p)));
  // Concealment (SK4 8.3): OB counters, one per stack in Concealment Terrain; the engine conceals unseen units itself.
  const concealmentOn = concealmentActive(env) && !!placing && placing.kind === 'setup';
  // Full ASL: the initial setup's OB "?" are those of the forces set up on the map (an entering force brings its own, A12.11).
  const obConceal = concealmentOn ? (statics.scenario.ruleset === 'full-asl' ? obCz(env, placing!.owner) : obConcealment(env, placing!.owner)) : { total: 0, used: 0 };
  // A placement may be a Location (a Cave, 'mX3:cave'): its hex decides Concealment Terrain and counts the stack, as the
  // engine's setup check does (SK4 8.3).
  // Full ASL: a vehicle may set up beneath an OB "?" too, a woods-road or orchard-road hex counting as Concealment Terrain
  // for it (ASLRB A12.2, A12.12); the Starter Kit conceals no vehicle at setup.
  const concealable = (id: PieceId) => concealmentOn && !!pending[id] && !!statics.map.hex(hexOfLoc(pending[id]!)) && env.query('hex.concealmentTerrain', { hex: hexOfLoc(pending[id]!) }, false) && !isSw(id) && (statics.scenario.ruleset === 'full-asl' || !vehicleTodo.some((v) => v.id === id));
  const concealedField = [...pendingConcealed].filter(concealable).sort();
  const czFullAsl = statics.scenario.ruleset === 'full-asl';
  const dummiesField = Object.fromEntries(Object.entries(pendingDummies).filter(([, n]) => n > 0));
  const dummies58Field = czFullAsl ? Object.fromEntries(Object.entries(pendingDummies58).filter(([, d]) => d.n > 0)) : {};
  // An OB "?" taken 5/8" goes over the stack's Location (ASLRB A12.2).
  const bigField = czFullAsl ? [...new Set(concealedField.map((id) => pending[id]!).filter((loc) => pendingBig.includes(hexOfLoc(loc))))].sort() : [];
  // Each one over Infantry alone with the Covered Arc chosen for it (a Gun's or vehicle's stack shows theirs; A12.2).
  const bigCaField = Object.fromEntries(bigField.filter((loc) => pendingBigCa[hexOfLoc(loc)] !== undefined).map((loc) => [loc, pendingBigCa[hexOfLoc(loc)]!]));
  // Full ASL: every OB "?" counts, a stack's and each Dummy alike (ASLRB A12.12).
  const concealedStacks = new Set(concealedField.map((id) => hexOfLoc(pending[id]!))).size + (czFullAsl ? Object.values(dummiesField).reduce((a, b) => a + b, 0) + Object.values(dummies58Field).reduce((a, d) => a + d.n, 0) : 0);
  // Units beneath their hex's foxhole, trench or Wire (full ASL B27.1, B26.4): only those still placed where a counter of theirs is.
  const beneathField = [...pendingBeneath].filter((id) => pending[id] && !isPillboxLoc(pending[id]!) && fortificationsHereOf(hexOfLoc(pending[id]!)).some((c) => c.kind !== 'mines' && c.kind !== 'roadblock' && c.kind !== 'pillbox')).sort();
  const fortLeftOver = fortRule && !fortLocked ? fortLeftovers(fortPools(env, placing!.owner, pendingForts)) : [];
  const fortBlocked = fortRule && !fortLocked ? plain(fortPlaceIllegal(env, placing!.owner, pendingForts, pendingBelts)) : null;
  // Full ASL: the leaders made Commissars, those still placed (ASLRB A25.22).
  const commissarsField = placing?.kind === 'setup' ? pendingCommissars.filter((id) => !!pending[id]).sort() : [];
  const setupAction = placing
    ? {
        type: placing.kind === 'setup' ? 'setup.place' : 'setup.offboard',
        placements: pending,
        ...(Object.keys(reserveWeapons.sw).length ? { sw: reserveWeapons.sw } : {}),
        ...(Object.keys(gunsField).length ? { guns: gunsField } : {}),
        ...(Object.keys(vehiclesField).length ? { vehicles: vehiclesField } : {}),
        ...(hiddenField.length ? { hidden: hiddenField } : {}),
        ...(concealedField.length ? { concealed: concealedField } : {}),
        ...(czFullAsl && Object.keys(dummiesField).length ? { dummies: dummiesField } : {}),
        ...(Object.keys(dummies58Field).length ? { dummies58: dummies58Field } : {}),
        ...(bigField.length ? { big: bigField } : {}),
        ...(Object.keys(bigCaField).length ? { bigCa: bigCaField } : {}),
        ...(beneathField.length ? { beneath: beneathField } : {}),
        ...(commissarsField.length ? { commissars: commissarsField } : {}),
      }
    : null;
  /** One Confirm: the counters go first (`fort.place`), the units follow once they are accepted. */
  const sendSetup = () => {
    if (!placing || !setupAction) return;
    if (fortRule && !fortLocked) {
      afterFort.current = setupAction;
      const err = run({ type: 'fort.place', counters: pendingForts, ...(pendingBelts.length ? { belts: pendingBelts } : {}) }, true);
      if (err) afterFort.current = null;
      return;
    }
    run(setupAction);
  };
  useEffect(() => {
    if (fortLocked && afterFort.current) {
      const a = afterFort.current;
      afterFort.current = null;
      run(a);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fortLocked]);
  const confirmSetup = placing
    ? {
        label: t('screen.setup.confirm'),
        icon: '✔',
        blocked:
          setupError ??
          fortBlocked ??
          (setDcRule && !setDcLocked && setDcDraft.length ? t('screen.setup.setDcFirst') : null) ??
          (reserve ? null : setupLeft > 0 ? t('screen.setup.unitsLeft', { n: setupLeft }) : swLeft > 0 ? t('screen.setup.weaponsLeft', { n: swLeft }) : caLeft > 0 ? t('screen.setup.gunsNeedCa', { n: caLeft }) : null),
        ...(reserve && setupLeft > 0 ? { hint: t('screen.setup.reserveHint', { units: setupLeft, sw: reserveWeapons.weapons, turn: reserve.turn }) } : {}),
        onClick: () => (fortLeftOver.length ? setFortConfirm(fortLeftOver) : sendSetup()),
      }
    : null;

  // ------------------------------------------------------------------ fortified buildings (SSR)
  /** The fortifying side's pre-designation step, when it is this player's to make. */
  const fortifying = owner && decision?.kind === FORTIFY_DECISION ? decision : null;
  const fortMax = fortifying ? Number(fortifying.data?.['count'] ?? 0) : 0;
  /** Designation by Location (ASLRB B23.911): picks are Locations and clicks cycle a hex's levels; else whole buildings. */
  const fortByLoc = fortifying?.data?.['unit'] === 'location';
  const fortExact = fortByLoc && fortifying?.data?.['exact'] === true;
  const fortifiable = useMemo(() => (fortifying ? (fortByLoc ? fortifiableLocations(env, fortifying.owner) : fortifiableBuildings(env, fortifying.owner)) : []), [fortifying, fortByLoc, env]);
  const [fortPicks, setFortPicks] = useState<string[]>([]);
  useEffect(() => setFortPicks([]), [fortifying?.id]);
  /** Every hex of a building, by its id (building ids are the engine's; players see hexes). */
  const buildingHexes = (id: string): HexId[] => [...statics.map.hexes()].filter((h) => h.buildingId === id).map((h) => h.id);
  const buildingLabel = (id: string) => {
    const hs = buildingHexes(id);
    return hs.length > 1 ? t('screen.fortify.building', { hex: hexLabel(hs[0]!), n: hs.length }) : hexLabel(hs[0] ?? id);
  };
  const fortLocLabel = (loc: string) => (levelOfLoc(loc) ? t('screen.fortify.locLevel', { hex: hexLabel(hexOfLoc(loc)), level: levelOfLoc(loc) }) : t('screen.fortify.locGround', { hex: hexLabel(hexOfLoc(loc)) }));
  const fortPicksArg = (picks: string[]) => (fortByLoc ? { locations: picks } : { buildings: picks });
  const toggleFortify = (hex: HexId) => {
    if (!fortifying) return;
    const b = statics.map.hex(hex)?.buildingId;
    if (fortByLoc) {
      // Each click on a building hex cycles: nothing → the ground → the ground and level 1 → nothing (B23.912: the ground first).
      const levels = fortifiable.filter((l) => hexOfLoc(l) === hex).sort((a, c) => levelOfLoc(a) - levelOfLoc(c));
      if (!b || levels.length === 0) {
        setError(b ? t('screen.fortify.outsideSetup') : t('screen.fortify.clickBuilding'));
        return;
      }
      const have = levels.filter((l) => fortPicks.includes(l)).length;
      const want = have >= levels.length ? 0 : have + 1;
      const next = [...fortPicks.filter((l) => hexOfLoc(l) !== hex), ...levels.slice(0, want)];
      const err = fortifyIllegal(env, fortifying.owner, fortPicksArg(next));
      // Over the count: say so, and leave the picks as they were.
      setError(err && /At most/.test(err) ? plain(err) : null);
      if (!err || !/At most/.test(err)) setFortPicks(next);
      return;
    }
    if (!b || !fortifiable.includes(b)) {
      setError(b ? t('screen.fortify.outsideSetup') : t('screen.fortify.clickBuilding'));
      return;
    }
    const next = fortPicks.includes(b) ? fortPicks.filter((x) => x !== b) : [...fortPicks, b];
    const err = fortifyIllegal(env, fortifying.owner, fortPicksArg(next));
    setError(plain(err));
    if (!err) setFortPicks(next);
  };
  const confirmFortify = fortifying
    ? {
        // The designation comes before any unit is placed (a pre-designation, ASLRB B23.911): the button says what follows.
        label: fortPicks.length ? t(fortByLoc ? 'screen.fortify.confirmLocations' : 'screen.fortify.confirmBuildings', { count: fortPicks.length }) : t('screen.fortify.confirmNone'),
        icon: '✔',
        blocked: plain(fortifyIllegal(env, fortifying.owner, fortPicksArg(fortPicks))),
        onClick: () => run({ type: 'fortify.designate', ...fortPicksArg(fortPicks) }),
      }
    : null;
  // Fortified buildings this screen may show: online, the fortifying player's own as well as the
  // revealed ones; a hotseat screen (shared by both players) and a spectator see only revealed
  // ones, so once the choice is made neither hotseat player is shown it until it is revealed.
  const fortState = fortifiedState(env);
  /** The card names the buildings and the choice is public (S16 SSR 2): no secrecy wording, everyone sees the list. */
  const fortOpen = !!fortifiedParams(env)?.open;
  const fortViewer = session.mySide ?? null;
  // Hexes a rule has taken out of play (S36's secret game length, once revealed).
  const outOfPlay = useMemo((): HexId[] => {
    if (!revealedLength(env)?.area) return [];
    return [...(env.statics as Statics).map.hexes()].filter((h) => !inPlay(env, h.id)).map((h) => h.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [env.state.ext['ssr.length']]);
  /** Full ASL Fire and rubble (B25, B24): every record is public, so the board and the peek card show them all. */
  const fullAslRules = statics.scenario.ruleset === 'full-asl';
  // The hovered hex when it holds a Set DC of this seat (its detonator's line is drawn, A23.7), else null: the map's overlays
  // are recomputed only on entering or leaving such a hex.
  const detHoverHex = fullAslRules && hoverHex && ownSetDcAt(shownEnv, session.mySide ?? owner, hoverHex) ? hoverHex : null;

  // ---------------------------------------------------------------- the fixed windows (full ASL "?", A12.1 footnote 18)
  const czOnline = session.czWindow;
  const cz = useCzPrefs({ matchId, online: !!czOnline, sides: state.sides });
  /** The sides this browser answers windows for: its seat, or every side of a hotseat game. */
  const czMySides = session.mySide === undefined ? state.sides : session.mySide ? [session.mySide] : [];
  const czModeOf = (side: string): CzMode => cz.prefs(side).mode ?? 'auto';
  // Online a window is shown with its deadline: one played at once under its owner's standing order has none to show, and
  // is not announced at all (`Deadline.atOnce`).
  const czWin = !resolving && decision?.kind === CZ_WINDOW && (session.windowDueAt === undefined || !!(session.czWindow?.dueAt ?? session.windowDueAt)) ? decision : null;
  const czMine = !!czWin && czMySides.includes(czWin.owner);
  /** The window's prompt is shown to its owner in "Ask each time"; "Don't ask" shows nothing (but the Sniper Check's, A14.4). */
  const czAsk = czMine && (czModeOf(czWin!.owner) === 'ask' || czAlwaysAsks(czWin));
  /** A hotseat prompt's toggles (the Sniper Check's units) are kept here until a handle that answers is clicked. */
  const [czLocalHeld, setCzLocalHeld] = useState<{ id: string; choice: CzChoice } | null>(null);
  const czHeld: CzChoice | null = czOnline ? (czOnline.held ?? null) : czWin && czLocalHeld?.id === czWin.id ? czLocalHeld.choice : null;
  /** The open window's deadline online (a spectator's too): the time left to act, once its choice is shown. */
  const czDueAt = czOnline?.dueAt ?? session.windowDueAt ?? null;
  // Ticks as the bar's clock does, and at the deadline itself: the handles grey the moment the time is up.
  const czNow = useNow(czDueAt ? 250 : 60_000, czDueAt);
  const czLeft = czDueAt ? Math.max(0, Math.ceil((czDueAt - czNow) / 1000)) : null;
  /** The fixed time is up on this screen (A12.1 footnote 18): the handles are greyed; an answer now would come too late. */
  const czTimeUp = !!czOnline && (czLeft === 0 || czOnline.timeUp === true);
  /** Who reads the window's words: its owner, the side waiting on it, or a spectator, told each side by name. */
  const czReader = (w: Decision): CzReader => (session.mySide === null ? { owner: sideNameOf(env, w.owner), enemy: sideNameOf(env, state.sides.find((x) => x !== w.owner) ?? '') } : w.owner !== owner ? 'waiting' : 'owner');
  // Hotseat and computer games have no remote opponent: no window, the standing order applies at once (or the prompt).
  const czAnswered = useRef<string | null>(null);
  useEffect(() => {
    if (!czWin || !czMine || czOnline || czAsk || czAnswered.current === czWin.id) return;
    czAnswered.current = czWin.id;
    runRef.current({ type: 'cz.window', choice: standingChoice(env, czWin, cz.prefs(czWin.owner)) } as never, true);
  }, [czWin, czMine, czOnline, czAsk, env, cz]);
  /** Answer the open window: online the answer is held on the server until the window closes. */
  const czAnswer = (choice: CzChoice) => {
    if (!czWin) return;
    // At or past the deadline the answer would come too late: not sent (the handles are greyed as this renders).
    if (czOnline && czDueAt && Date.now() >= czDueAt) return;
    if (czOnline) void czOnline.answer(choice);
    else run({ type: 'cz.window', choice } as never, true);
  };
  // In the MPh a concealed watcher's choice rides on the Defensive First Fire prompt (cz.strip): in "Don't ask" its
  // standing order is played as soon as the prompt opens.
  const czStripDone = useRef<string | null>(null);
  useEffect(() => {
    if (!decision || decision.kind !== 'firstFire' || !owner || czModeOf(owner) === 'ask' || czStripDone.current === decision.id) return;
    if (!legal.some((a) => a.type === 'cz.strip')) return;
    czStripDone.current = decision.id;
    const ms0 = moveState(env);
    if (!ms0?.hex) return;
    const w = stripWatchers(env, [ms0.hex], state.attacker, ms0.assault ? 'open' : 'moved');
    const yes = standingChoice(env, { ...decision, kind: CZ_WINDOW, data: { window: 'strip', stacks: w.stacks, units: w.units, fallback: { yes: w.stacks.length > 0 } } }, cz.prefs(owner)).yes;
    if (yes) runRef.current({ type: 'cz.strip' } as never, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [decision, owner, legal]);
  /**
   * Full ASL: what this seat was last shown of each enemy stack it may not inspect now (A12.16). Online the session builds
   * it from the seat's own steps; a hotseat screen notes each view it shows a seat, and the showings made to each.
   */
  const hotseatBooks = useRef<{ books: Record<string, LastSeenBook>; logAt: number }>({ books: {}, logAt: 0 });
  const lastSeen = useMemo((): LastSeenBook | undefined => {
    if (!fullAslRules || seeAll) return undefined;
    if (session.mySide !== undefined) return session.lastSeen;
    const hs = hotseatBooks.current;
    if (session.log.length < hs.logAt) hs.logAt = 0;
    const fresh = session.log.slice(hs.logAt);
    hs.logAt = session.log.length;
    const at = { turn: state.turn, phase: state.phase, attacker: state.attacker };
    for (const side of statics.scenario.sides.map((x) => x.side)) if (side !== viewer) hs.books[side] = noteShown(hs.books[side] ?? emptyBook(), at, fresh, side);
    if (!viewer) return undefined;
    hs.books[viewer] = noteView(hs.books[viewer] ?? emptyBook(), shown, viewer, fresh);
    return hs.books[viewer];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullAslRules, seeAll, session.lastSeen, session.mySide, session.log, shown, viewer]);
  const fireHexes = useMemo((): FireHex[] => {
    if (!fullAslRules) return [];
    const heavy = windOf(env).force === 'heavy';
    return fireView(env).map((f) => ({ loc: f.loc, ...(f.blaze ? { blaze: true, smoke: !heavy } : {}), flames: f.flames.length, ...(f.flames.some((x) => x.hampered) ? { hampered: true } : {}) }));
  }, [env, fullAslRules]);
  const rubbleHexes = useMemo((): RubbleHex[] => (fullAslRules ? rubbleView(env).map((r) => ({ hex: r.hex, from: r.from, kind: r.kind, ...(r.burning ? { burning: true } : {}), ...(trailBreaksAt(env, r.hex).length ? { tbs: trailBreaksAt(env, r.hex) } : {}) })) : []), [env, fullAslRules]);
  /** The full ASL wind and EC for the HUD (B25.5, B25.63–B25.65); null under the Starter Kit, which has neither. */
  const aslWind = useMemo(() => {
    if (!fullAslRules) return null;
    const w = windOf(env);
    const ec = ecState(env);
    return { force: w.force, dir: w.dir, gusts: !!w.gusts, gustDir: w.gustDir, ec: ec ? { name: EC_NAME[ec.ec], drm: ec.drm } : null };
  }, [env, fullAslRules]);
  /** The fortified Locations this viewer may know of, with their Breaches, and the picks being made. */
  const fortifiedLocs = useMemo((): { loc: string; breached: HexId[] }[] => {
    if (!fortState) return [];
    const out = fortState.locations
      ? fortifiedView(env, fortViewer)
      : [...statics.map.hexes()].filter((h) => h.buildingId && fortifiedKnownTo(env, h.id, fortViewer)).flatMap((h) => locationsOf(env, h.id).map((loc) => ({ loc, breached: [] })));
    if (fortifying) for (const pick of fortPicks) for (const loc of fortByLoc ? [pick] : buildingHexes(pick)) if (!out.some((x) => x.loc === loc)) out.push({ loc, breached: [] });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fortState, fortViewer, env, fortifying, fortPicks, fortByLoc]);
  const fortifiedShown = useMemo((): FortifiedHex[] => {
    const byHex = new Map<HexId, FortifiedHex>();
    for (const { loc, breached } of fortifiedLocs) {
      const hex = hexOfLoc(loc);
      const f = byHex.get(hex) ?? { hex };
      if (levelOfLoc(loc) > 0) f.upper = true;
      const sides = breached.map((toward) => sideToward(statics.map, hex, toward)).filter((k): k is number => k !== null);
      if (sides.length) f.breached = [...(f.breached ?? []), ...sides];
      byHex.set(hex, f);
    }
    // A badge only where the ground is shown too; a level shown alone (never by the rules) is still marked.
    for (const f of byHex.values()) if (f.upper && !fortifiedLocs.some((x) => x.loc === f.hex)) f.upperOnly = true;
    return [...byHex.values()];
  }, [fortifiedLocs]);
  /** The fortifying player's own list, online only (a hotseat screen keeps the secret from both). */
  const secretFortList = fortState && fortState.buildings.length > 0 && (fortOpen || fortViewer === fortState.side) ? fortState : null;

  // ------------------------------------------------------------------ scatter setup and secret entry groups (SSR)
  const scatterUi = useScatterPlanner({ env, decision, owner, viewer: session.mySide ?? null, run, setError, plain });
  const entryUi = useEntryGroupsPicker({ env, decision, owner, viewer: session.mySide ?? null, run, setError, plain });
  const turnsUi = useEntryTurnsPicker({ env, decision, owner, run, plain });
  const lengthUi = useGameLengthPicker({ env, decision, owner, run });
  const stretchUi = useEntryStretchPicker({ env, decision, owner, run, plain });
  /** Their board marks, as one key so the highlight memo recomputes only when they change. */
  const ssrMarks = [...scatterUi.highlights, ...entryUi.highlights, ...stretchUi.highlights].map(([h, r]) => `${h}:${r}`).join(',');

  // ------------------------------------------------------------------ fire composer
  /**
   * The turn a vehicle's weapons make before they fire at `target`: the turret for its CMG/RMG/IFE (case 8, SK4 3.2.4),
   * else the hull for its BMG (NT case 8, SK4 7.8); none with Infantry in the group.
   */
  const armTurn = (sw: PieceId[], target: HexId, units: PieceId[]): { tca?: number; vca?: number } => {
    if (units.length > 0) return {};
    const tca = turretTurnFor(env, { sw, target });
    if (tca !== undefined) return { tca };
    const vca = hullTurnFor(env, { sw, target });
    return vca !== undefined ? { vca } : {};
  };
  /** A declaration without its turn, to be worked out again for what is left of it. */
  const unturned = (d: FireDeclaration): FireDeclaration => {
    const { tca: _tca, vca: _vca, ...base } = d;
    return base;
  };
  /** The declaration the selected fire group would make against `at`, every selected SW in it. */
  const chosenDecl = (at: HexId): FireDeclaration => {
    const units: PieceId[] = [];
    const sws: PieceId[] = [];
    for (const id of selected) {
      const p = state.pieces[id];
      if (!p) continue;
      // A vehicle among the weapons is its MA firing IFE with its MGs (SK4 7.8).
      if (defOf(env, p).kind === 'sw' || defOf(env, p).kind === 'vehicle') sws.push(id);
      else if (defOf(env, p).kind !== 'leader' && defOf(env, p).kind !== 'gun') units.push(id);
      // Full ASL: a hero fires his inherent FP (ASLRB A15.2), and a heroic leader does when he fires rather than directs
      // (A15.21, A15.24).
      else if (defOf(env, p).kind === 'leader' && (!mayDirect(env, p) || heroicFirers.includes(id))) units.push(id);
    }
    // A vehicle's CMG/RMG/IFE aimed outside the turret's arc turn it first, paying case 8 (SK4 3.2.4), as a Gun turns to fire;
    // its BMG outside the hull's arc turns the hull (SK4 7.8).
    return { units, sw: sws, target: at, ...(directors.length ? { directors } : {}), ...armTurn(sws, at, units) };
  };
  /**
   * A half-squad or crew selected together with the weapon it holds fires the weapon, not its own FP (SK1 4.0: it
   * forfeits its own FP to fire a SW). Its own FP leaves the declaration, but only when the group as chosen is
   * illegal and becomes legal so (otherwise two adjacent half-squads with a HMG and a LMG could not form a Fire Group,
   * and a lone one would fire its own FP and leave its HMG out).
   */
  const holdersFiringSw = (decl: FireDeclaration): PieceId[] => {
    if (!owner || decl.sw.length === 0) return [];
    const holders = decl.units.filter((u) => {
      const k = defOf(env, state.pieces[u]!).kind;
      return (k === 'hs' || k === 'crew') && decl.sw.some((w) => { const l = state.pieces[w]?.loc; return l?.kind === 'held' && l.by === u; });
    });
    if (!holders.length) return [];
    const moving = ms ? { moving: firstFireTargetsAt(env, ms, decl.target) } : {};
    const illegal = (d: FireDeclaration) => plain(env.query('fire.illegal', { decl: d, mode: fireModeFor(d), side: owner, ...moving }, null));
    if (!illegal(decl)) return [];
    const units = decl.units.filter((u) => !holders.includes(u));
    return illegal({ ...unturned(decl), units, ...armTurn(decl.sw, decl.target, units) }) ? [] : holders;
  };
  /** The chosen group with its half-squads and crews firing the weapons they hold instead of their own FP (`holdersFiringSw`). */
  const withSwFirers = (decl: FireDeclaration): FireDeclaration => {
    const holders = holdersFiringSw(decl);
    if (!holders.length) return decl;
    const units = decl.units.filter((u) => !holders.includes(u));
    return { ...unturned(decl), units, ...armTurn(decl.sw, decl.target, units) };
  };
  /** The declaration the selected fire group makes against `at`: as chosen, its HS/crews firing their SW, less any SW left out (`swLeftOut`). */
  const buildDecl = (at: HexId): FireDeclaration => {
    const decl = withSwFirers(chosenDecl(at));
    const out = swLeftOut(decl);
    let built = decl;
    if (out.length) {
      // What is left may need a different turn, or none (the BMG left out of a CMG's turn needs it still; a CMG left out, no turn).
      const sw = decl.sw.filter((id) => !out.some((l) => l.id === id));
      built = { ...unturned(decl), sw, ...armTurn(sw, at, decl.units) };
    }
    const marked = markedLeftOut(built);
    const kept = marked.ids.length ? { ...built, units: built.units.filter((u) => !marked.ids.includes(u)) } : built;
    const far = rangeLeftOut(kept);
    return far.length ? { ...kept, units: kept.units.filter((u) => !far.includes(u)) } : kept;
  };
  /**
   * Units beyond their range of the target (`beyondRange`) that keep the rest of the group from shooting: they stay
   * out when that makes the shot legal, so a stack picked up whole fires the MG its out-of-range squad holds (SK1 4.0).
   */
  const rangeLeftOut = (decl: FireDeclaration): PieceId[] => {
    if (!owner) return [];
    const moving = ms ? { moving: firstFireTargetsAt(env, ms, decl.target) } : {};
    const illegal = (d: FireDeclaration) =>
      decision?.kind === 'firstFire' ? plain(session.check({ type: 'defFire', decl: d })) : plain(env.query('fire.illegal', { decl: d, mode: fireModeFor(d), side: owner, ...moving }, null));
    const far = beyondRange(env, decl);
    if (!far.length || !illegal(decl)) return [];
    const rest = { ...decl, units: decl.units.filter((u) => !far.includes(u)) };
    return rest.units.length + rest.sw.length > 0 && !illegal(rest) ? far : [];
  };
  /**
   * Units already marked First Fire (and leaders so marked) that keep the defender's group from shooting: in the MPh they
   * fire again only as Subsequent First Fire (SK1 3.3.1: within normal range, at the nearest target), and in the DFPh only
   * at an adjacent hex (Final Fire, SK1 3.4), while the MG that kept ROF may fire alone, in the DFPh too (ASLRB A9.21: an
   * MG that kept ROF in First Fire may fire at another target in the DFPh; Q&A [K33]). Like a SW in `swLeftOut`, they
   * stay out when that makes the rest of the group's shot legal.
   */
  const markedLeftOut = (decl: FireDeclaration): { ids: PieceId[]; why: string | null } => {
    const dfph = decision?.kind === 'phase' && phase === 'DFPh';
    if (!owner || (decision?.kind !== 'firstFire' && !dfph)) return { ids: [], why: null };
    const illegal = (d: FireDeclaration) => (dfph ? plain(env.query('fire.illegal', { decl: d, mode: fireModeFor(d), side: owner }, null)) : plain(session.check({ type: 'defFire', decl: d })));
    return firstFireLeftOut(env, decl, illegal);
  };
  /**
   * The selected SW that cannot fire at this target on their own (a FT out of range, a MMG or HMG
   * whose holder moved before the AFPh, …) and would make the group's shot illegal: they stay out of
   * it, so the rest of the group fires without unticking them (tester request 2026-11-06). Only when
   * leaving them out makes the shot legal; otherwise the group is shown as chosen, with its reason.
   */
  const swLeftOut = (decl: FireDeclaration): { id: PieceId; why: string }[] => {
    if (!owner || decl.sw.length === 0) return [];
    const moving = ms ? { moving: firstFireTargetsAt(env, ms, decl.target) } : {};
    const illegal = (d: FireDeclaration) => plain(env.query('fire.illegal', { decl: d, mode: fireModeFor(d), side: owner, ...moving }, null));
    if (!illegal(decl)) return [];
    const out = decl.sw.flatMap((id) => {
      const why = illegal({ units: [], sw: [id], target: decl.target, ...armTurn([id], decl.target, []) });
      return why ? [{ id, why }] : [];
    });
    const restSw = decl.sw.filter((id) => !out.some((l) => l.id === id));
    const rest: FireDeclaration = { ...unturned(decl), sw: restSw, ...armTurn(restSw, decl.target, decl.units) };
    // The rest may be legal only once its units beyond range step out too (`rangeLeftOut` takes them next): a moved
    // MMG and the squads beyond range that carried it leave their LMG to fire alone (SK1 3.2, 3.5, 4.0).
    const shoots = (d: FireDeclaration) => d.units.length + d.sw.length > 0 && !illegal(d);
    if (out.length > 0) return shoots(rest) || shoots(withinRange(env, rest)) ? out : [];
    // A SW that may fire alone but joins no Fire Group (a FT, SK1 4.2): the group fires without it, and it may fire on its own.
    const why = illegal(decl)!;
    const loner = decl.sw.find((id) => {
      const without = { ...decl, sw: decl.sw.filter((x) => x !== id) };
      return without.units.length + without.sw.length > 0 && !illegal(without);
    });
    return loner ? [{ id: loner, why }] : [];
  };
  const fireModeFor = (decl: FireDeclaration): FireMode =>
    decision?.kind === 'firstFire'
      ? [...decl.units, ...decl.sw].some((id) => state.pieces[id]?.tags['fire'] === 'final')
        ? 'fpf'
        : [...decl.units, ...decl.sw].some((id) => state.pieces[id]?.tags['fire'] === 'first')
          ? 'subsequentFirst'
          : 'first'
      : FIRE_MODE[phase]!;
  /**
   * The marker each firer of a declared group wears until the shot resolves (as the counter would be
   * placed): in Defensive First Fire an unmarked unit takes First Fire, one already marked First Fire
   * (Subsequent First Fire) or Final Fire (FPF) ends Final Fire (SK1 3.3.1).
   */
  // A leader marked First Fire directing only weapons not yet marked (a MG's Multiple ROF shot) stays First Fire: he
  // "can direct the fire of a MG as many times as the MG can fire" (ASLRB A7.53).
  const directsRofOnly = (id: PieceId) =>
    directors.includes(id) &&
    [...selected].filter((x) => x !== id && !directors.includes(x)).every((x) => {
      const p = state.pieces[x];
      return !!p && !p.tags['fire'] && defOf(env, p).kind === 'sw';
    });
  const declMarkerOf = (id: PieceId): string | null => declaredFireMarker(state.pieces[id], phase, decision?.kind === 'firstFire', directsRofOnly(id));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  /** The hexside a Snap Shot at the moving stack in `loc` may be traced to now (full ASL, ASLRB A8.15), or null. */
  const snapAt = (loc: string): [HexId, HexId] | null => (decision?.kind === 'firstFire' ? env.query('fire.snapSide', { target: loc }, null) : null);
  const fireDecl: FireDeclaration | null = useMemo(() => {
    if (!(isFireDecision && target && selected.size > 0)) return null;
    if (sprayWith) return { ...buildDecl(target), spray: sprayWith };
    const snap = snapAim ? snapAt(target) : null;
    return snap ? snapDeclFor(target, snap).decl : buildDecl(target);
  }, [isFireDecision, target, selected, directors, heroicFirers, state, env, snapAim, sprayWith]);

  /** Shoot the declared fire group at `at`: refused (with the reason shown) when the rules do not allow it. */
  /**
   * Why a declared fire is refused, if it is. Defensive First Fire is judged as the engine will judge the shot (its
   * validation adds the Subsequent First Fire and MF-spent limits to `fire.illegal`).
   */
  const fireRefusal = (decl: FireDeclaration, moving?: PieceId[]): string | null => {
    if (!owner) return t('screen.fire.noOwner');
    if (decision?.kind === 'firstFire') return plain(session.check({ type: 'defFire', decl }));
    return plain(env.query('fire.illegal', { decl, mode: fireModeFor(decl), side: owner, ...(moving ? { moving } : {}) }, null));
  };
  /** The Panzerfaust lined up (`pfShot`) fired at `at` (SK4 4.4.2): its PF check, then the shot; refused, says why. */
  const firePf = (at: HexId, targetUnit?: PieceId) => {
    if (!owner || !decision || !pfShot) return;
    const pf = { ...pfShot, target: at, ...(targetUnit ? { targetUnit } : {}) };
    const why = plain(pfIllegal(env, owner, pf, decision.kind === 'firstFire' ? 'first' : FIRE_MODE[phase]!, decision.kind === 'firstFire' ? ms?.units : undefined));
    if (why) {
      setTarget(at);
      setError(why);
      return;
    }
    run(decision.kind === 'firstFire' ? { type: 'defFire.pf', pf } : { type: 'fire.pf', pf });
    setPfShot(null);
    setDeclared(false);
  };

  /** `extra`: what a wheel entry adds to the group's declaration (full ASL: a MG's Fire Lane, a second SMC on a SMC's MG). */
  const fireAt = (at: HexId, vsVehicle?: PieceId, extra?: Partial<FireDeclaration>) => {
    if (!owner || !decision) return;
    fireWith({ ...buildDecl(at), ...(vsVehicle ? { vsVehicle } : {}), ...extra });
  };
  /** Shoot `decl` as it stands: refused (with the reason shown) when the rules do not allow it. */
  const fireWith = (decl: FireDeclaration) => {
    const at = decl.target;
    if (!owner || !decision) return;
    // A MOL thrown alone (a HS, crew or SMC) is its own attack (ASLRB A22.611).
    if (decl.units.length + decl.sw.length === 0 && decl.mol === undefined) {
      setError(t('screen.fire.noUnits'));
      return;
    }
    const illegal = fireRefusal(decl, ms ? firstFireTargetsAt(env, ms, decl.target) : undefined);
    if (illegal) {
      setTarget(at);
      setError(illegal);
      return;
    }
    // Full ASL: fire at a stack in Bypass. The fire is declared; now each firing hex picks the point its LOS is traced to,
    // the hex centre or a corner of a hexside the targets went along (ASLRB A4.34). No LOS is told before (A6.11).
    if (decision.kind === 'firstFire') {
      const points = env.query('fire.targetPoints', { target: decl.target }, []);
      if (points.length) {
        const hexes = [...new Set([...decl.units, ...decl.sw].map((id) => hexOfId(state, id)).filter((h): h is HexId => !!h))].sort();
        // After the wheel the Fire came from has closed (it closes once its entry has run).
        setTimeout(() => askPoint({ decl, hexes, i: 0, chosen: {}, points }), 0);
        return;
      }
    }
    run(decision.kind === 'firstFire' ? { type: 'defFire', decl } : { type: 'fire', decl });
  };

  /** Full ASL, Defensive First Fire: is this a full ASL game (Snap Shots exist)? */
  const fullAsl = scenarioRuleset(statics.scenario) === 'full-asl';
  /**
   * Full ASL Snap Shot (ASLRB A8.15): the declared group fires at the whole hexside the moving stack crossed in entering the
   * hex. The stack is drawn on that hexside for the shot (`snapShown`); the engine records the hexside with the shot.
   */
  /**
   * The Snap Shot the declared group makes at `loc`: a SW that cannot make one (an ATR, a Gun's IFE, ...) stays out while
   * the rest fires, as `swLeftOut` does for any shot; `out` names what stays out.
   */
  function snapDeclFor(loc: HexId, snap: [HexId, HexId]): { decl: FireDeclaration; out: PieceId[] } {
    const decl: FireDeclaration = { ...buildDecl(loc), snap };
    if (!owner || !ms) return { decl, out: [] };
    const moving = firstFireTargets(env, ms);
    const illegal = (d: FireDeclaration) => env.query('fire.illegal', { decl: d, mode: fireModeFor(d), side: owner, moving }, null);
    if (!illegal(decl)) return { decl, out: [] };
    const out = decl.sw.filter((id) => illegal({ units: [], sw: [id], target: loc, snap }));
    const rest: FireDeclaration = { ...decl, sw: decl.sw.filter((id) => !out.includes(id)) };
    return out.length && rest.units.length + rest.sw.length > 0 && !illegal(rest) ? { decl: rest, out } : { decl, out: [] };
  }
  const snapFireAt = (loc: HexId) => {
    if (!owner || decision?.kind !== 'firstFire' || !ms) return;
    const snap = snapAt(loc);
    if (!snap) return;
    const { decl } = snapDeclFor(loc, snap);
    const why = plain(env.query('fire.illegal', { decl, mode: fireModeFor(decl), side: owner, moving: firstFireTargets(env, ms) }, null));
    if (why) {
      setError(why);
      return;
    }
    run({ type: 'defFire', decl });
  };
  /** The Snap Shot entries of the wheel on the moving stack's hex, in full ASL Defensive First Fire (none in the Starter Kit). */
  function snapItems(hex: HexId): WheelItem[] {
    if (!fullAsl || decision?.kind !== 'firstFire' || !ms?.hex || ms.hex !== hexOfLoc(hex) || !owner) return [];
    const loc = moveLoc(ms)!;
    const snap = snapAt(loc);
    if (!snap) {
      // The engine says why (a further MF, the stairs, from off the map, trench to trench, ...).
      const why = snapWhyNot(env, loc) ?? t('screen.snap.none');
      return [action(t('screen.snap.label'), () => {}, { icon: '⌁', disabled: true, hint: why })];
    }
    const { decl, out } = snapDeclFor(loc, snap);
    const why = selected.size === 0 ? t('screen.fire.selectFirersFirst') : plain(env.query('fire.illegal', { decl, mode: fireModeFor(decl), side: owner, moving: firstFireTargets(env, ms) }, null));
    const name = `${short(snap[0])}-${short(snap[1])}`;
    return [
      action(t('screen.snap.at', { hexside: name }), () => snapFireAt(loc), {
        icon: '⌁',
        disabled: !!why,
        hint: why ?? (out.length ? t('screen.snap.hintLeftOut', { hexside: name, units: out.map((id) => pieceLabel(env, state.pieces[id])).join(', ') }) : t('screen.snap.hint', { hexside: name })),
      }),
      action(t('screen.snap.preview'), () => { setTarget(loc); setSnapAim(true); }, { icon: '◎', active: snapAim && target === loc, disabled: selected.size === 0, hint: t('screen.snap.previewHint') }),
    ];
  }

  /** Full ASL Spraying Fire (ASLRB A9.5): the declared group fires at `at` and `spray` with one DR; refused, says why. */
  const sprayFireAt = (at: string, spray: string, extra?: Partial<FireDeclaration>) => {
    if (!owner || !decision) return;
    const decl: FireDeclaration = { ...buildDecl(at), spray, ...extra };
    const why = fireRefusal(decl, ms ? firstFireTargetsAt(env, ms, decl.target) : undefined);
    if (why) {
      setTarget(at);
      setSprayWith(spray);
      setError(why);
      return;
    }
    run(decision.kind === 'firstFire' ? { type: 'defFire', decl } : { type: 'fire', decl });
  };
  /**
   * The Spraying Fire entries of the wheel on a target hex (full ASL; none in the Starter Kit): for each target Location
   * there, a group of the Locations it may be sprayed with, each disabled with the engine's reason, or one disabled entry
   * when the group cannot spray at all (ASLRB A9.5, A9.52, A7.34).
   */
  function sprayItems(targets: string[]): WheelItem[] {
    if (!fullAsl || !owner || selected.size === 0) return [];
    return targets.flatMap((tl) => {
      const base = buildDecl(tl);
      const moving = ms ? firstFireTargetsAt(env, ms, tl) : undefined;
      const entries = sprayEntries(env, base, (l) => hexLabel(l), enemyNames, (d) => fireRefusal(d, moving));
      const label = targets.length > 1 ? t('screen.fire.entryAt', { label: t('screen.spray.label'), loc: locName(tl) }) : t('screen.spray.label');
      const refusal = sprayRefusal(entries);
      if (refusal) return [action(label, () => {}, { icon: '⁂', disabled: true, hint: refusal })];
      // Full ASL Defensive First Fire: a spraying MG may lay a Fire Lane (ASLRB A9.22; Q&A to A9.5), one entry per MG.
      const short = (id: PieceId) => pieceLabel(env, state.pieces[id]).replace(/^\S+ /, '');
      const lanes = decision?.kind === 'firstFire' ? entries.filter((e) => !e.disabled).flatMap((e) => sprayLaneEntries(env, { ...base, spray: e.spray }, owner, short, (l) => hexLabel(l), (d) => fireRefusal(d, moving))) : [];
      return [
        group(
          label,
          sprayGroupItems(entries, lanes, {
            fire: (e) => sprayFireAt(tl, e.spray),
            lane: (e) => sprayFireAt(tl, e.decl.spray!, { ...(e.decl.fireLane ? { fireLane: e.decl.fireLane } : {}), ...(e.decl.mgHelpers ? { mgHelpers: e.decl.mgHelpers } : {}) }),
            preview: (e) => { setTarget(tl); setSprayWith(e.spray); setSnapAim(false); },
            previewing: (e) => target === tl && sprayWith === e.spray,
          }),
          { icon: '⁂', hint: t('screen.spray.hint') },
        ),
      ];
    });
  }

  /**
   * The MG entries of the wheel on a target (full ASL): "Fire + Fire Lane (HMG)" in Defensive First Fire (ASLRB A9.22) and the
   * second SMC on a SMC's MG (A9.12), each greyed with the engine's reason for that declaration.
   */
  function mgItems(targets: string[]): WheelItem[] {
    if (!fullAsl || !owner || selected.size === 0) return [];
    const short = (id: PieceId) => pieceLabel(env, state.pieces[id]).replace(/^\S+ /, '');
    return targets.flatMap((tl) => {
      const base = buildDecl(tl);
      const moving = ms ? firstFireTargetsAt(env, ms, tl) : undefined;
      return mgWheelEntries(env, base, fireModeFor(base), owner, decision?.kind === 'firstFire', short, (d) => fireRefusal(d, moving)).map((e) =>
        action(targets.length > 1 ? t('screen.fire.entryAt', { label: e.label, loc: locName(tl) }) : e.label, () => fireAt(tl, undefined, { ...(e.decl.fireLane ? { fireLane: e.decl.fireLane } : {}), ...(e.decl.mgHelpers ? { mgHelpers: e.decl.mgHelpers } : {}) }), { icon: e.kind === 'lane' ? '⇶' : '✦', disabled: e.disabled, hint: e.hint }),
      );
    });
  }

  /** Declare fire with these units (and SW), optionally directed by a leader there: they are marked and wait for a target. */
  const declareFire = (hex: HexId, ids: PieceId[], leader: PieceId | '', heroic: PieceId[] = []) => {
    setSelectedHex(hex);
    setSelected(new Set(heroic.length ? [...ids, ...heroic] : ids));
    setDirectors(leader ? [leader] : []);
    setHeroicFirers(heroic);
    setTarget(null);
    setDeclared(true);
    setError(null);
  };

  // ---------------------------------------------------------------- Gun fire (SK2 ordnance)
  const gunMode = (): FireMode =>
    decision?.kind === 'firstFire' && gunShot
      ? gunFirstFireMode(env, { weapon: gunShot.gun, target: ms?.hex ?? '', targetType: gunShot.targetType })
      : phase === 'MPh' && ms?.vehicle
        ? 'bounding'
        : FIRE_MODE[phase]!;
  /** The shot the lined-up Gun would take at `at` (turning first when the target is outside its arc). */
  const buildShot = (at: HexId, targetUnit?: PieceId): OrdnanceShot | null => {
    if (!gunShot) return null;
    const smcHelper = gunSmcHelper();
    const ca = caChangeFor(env, gunShot.gun, at, smcHelper);
    // Full ASL: the vehicle named among several enemy vehicles in the Location (ASLRB A5.2), when it is there.
    const named = targetUnit ?? (gunShot.targetUnit && locOf(state, state.pieces[gunShot.targetUnit] ?? ({} as Piece)) === at ? gunShot.targetUnit : undefined);
    return {
      weapon: gunShot.gun,
      target: at,
      targetType: gunShot.targetType,
      ...(gunShot.targetType === 'VTT' && named ? { targetUnit: named } : {}),
      ...(ca !== null ? { ca } : {}),
      ...(gunShot.intensive ? { intensive: true } : {}),
      ...(gunShot.ammo ? { ammo: gunShot.ammo } : {}),
      ...(gunShot.backblast !== undefined ? { backblast: gunShot.backblast } : {}),
      ...(gunShot.director ? { director: gunShot.director } : {}),
      ...(mgShotHelper(gunShot.gun, gunShot.director) ?? {}),
      ...(smcHelper !== undefined ? { helper: smcHelper } : {}),
      ...(gunShot.asHero ? { asHero: true as const } : {}),
    };
  };
  /** The second SMC firing a SMC's crew-served Gun with him (ASLRB A21.13): the one candidate, or the one lit on the map. */
  const gunSmcHelper = (): PieceId | undefined => {
    const hs = gunShot?.helpers ?? [];
    if (hs.length === 1) return hs[0];
    const lit = hs.filter((h) => selected.has(h));
    return lit.length === 1 ? lit[0] : undefined;
  };
  /**
   * A SMC's MG fired To Kill is fired by two SMC (SK1/SK4 4.1; ASLRB A9.12, A9.61): the first other SMC of his Location who may
   * help (not the director), named on the shot; none when the holder is no SMC or no one may help (the shot is then refused).
   */
  const mgShotHelper = (gun: PieceId, director?: PieceId): { helper: PieceId } | null => {
    const w = state.pieces[gun];
    const holder = w?.loc.kind === 'held' ? state.pieces[w.loc.by] : undefined;
    if (!owner || !w || !holder || defOf(env, holder).kind !== 'leader' || !mgAsOrdnance(env, w)) return null;
    const mode = gunMode();
    const helper = personnelAt(env, locOf(state, holder)!, owner).find((p) => p.id !== holder.id && p.id !== director && defOf(env, p).kind === 'leader' && !mgHelperIllegal(env, gun, p.id, mode, owner));
    return helper ? { helper: helper.id } : null;
  };
  /** Leaders beside a lined-up weapon who might modify its To Hit DR (ordnance SW, or a Gun a special rule names). */
  const gunLeaders = useMemo(() => {
    if (!gunShot || !owner) return [];
    const hex = gunHexOf(env, gunShot.gun);
    if (!hex) return [];
    return gunShotDirectors(env, hex, gunShot, FIRE_MODE[phase] ?? 'prep', owner).map((l) => ({ ...l, why: plain(l.why) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gunShot, owner, env]);
  /** The ammunition a lined-up Gun shot announces (its default when none is), for the panel. */
  const gunAmmoInfo = (gs: { gun: PieceId; targetType: TargetType; ammo?: AmmoKind }): { ammo: string | null; depletion?: number } => {
    const g = state.pieces[gs.gun];
    const d = g ? shotWeaponOf(env, g) : null;
    if (!g || !d || gs.targetType === 'IFE') return { ammo: null };
    const kind = shotAmmo(env, gs.gun, gs.targetType, gs.ammo) ?? defaultAmmo(env, g, d);
    const dep = ammoStatus(env, g, d, kind).depletion;
    return { ammo: AMMO_NAME[kind], ...(dep !== undefined ? { depletion: dep } : {}) };
  };
  /** Line up a Gun: it is marked as firing and waits for a target. */
  const declareGun = (gunId: PieceId, targetType: TargetType, intensive = false, ammo?: AmmoKind, backblast?: boolean, director?: PieceId, helpers?: PieceId[], asHero?: boolean) => {
    setSelectedHex(gunHexOf(env, gunId));
    // One second SMC is lit at once; of several, the player lights the one he picks on the map (ASLRB A21.13).
    setSelected(new Set([gunId, ...(helpers?.length === 1 ? helpers : [])]));
    setDirectors([]);
    setGunShot({ gun: gunId, holder: weaponHolder(state, gunId), targetType, intensive, ...(ammo ? { ammo } : {}), ...(backblast !== undefined ? { backblast } : {}), ...(director ? { director } : {}), ...(helpers?.length ? { helpers } : {}), ...(asHero ? { asHero: true as const } : {}) });
    setTarget(null);
    setDeclared(true);
    setError(null);
  };
  /**
   * The shots of one way a SMC fires his crew-served Gun (ASLRB A21.13, A15.23, C9.2): with the second SMC (no leader
   * directs it), as a hero (none either), or as a light mortar (a leader may direct it); `intensive` for Intensive Fire.
   */
  const smcWayChoices = (gunId: PieceId, w: SmcGunWay, mode: FireMode, intensive: boolean): WheelItem[] => {
    const ways = smcWayShots(env, gunId, w, mode, intensive);
    return ways.map((t) => action(t.label, () => declareGun(gunId, t.type, intensive, t.ammo, t.backblast, t.director, w.kind === 'pair' ? w.helpers : undefined, w.kind === 'hero'), { hint: t.hint, ...(t.available ? {} : { disabled: true }) }));
  };
  /** The moving vehicle's MGs picked for Bounding First Fire fire at `at` (SK4 3.3.2.2). */
  const fireBffMgsAt = (at: HexId) => {
    if (!owner) return;
    const illegal = (sw: PieceId[]) => plain(env.query('fire.illegal', { decl: { units: [], sw, target: at }, mode: 'bounding', side: owner }, null));
    // MGs picked together fire with those that bear on the target (a BMG outside the hull's arc
    // need not stop the CMG): each MG has its own Covered Arc (SK4 7.8).
    const bearing = bffMgs.filter((id) => !illegal([id]));
    const sw = illegal(bffMgs) && bearing.length && !illegal(bearing) ? bearing : bffMgs;
    const err = illegal(sw);
    if (err) setError(err);
    else {
      run({ type: 'vmove.bffMg', decl: { units: [], sw, target: at } }, true);
      setMode('normal');
      setBffMgs([]);
    }
  };
  const fireGunAt = (at: HexId, targetUnit?: PieceId) => {
    if (!owner || !decision || !gunShot) return;
    const shot = buildShot(at, targetUnit);
    if (!shot) return;
    const bounding = gunMode() === 'bounding';
    // Defensive First Fire asks the engine itself, which adds the shots the moving stack's MF there allow (SK1 3.3.1).
    const illegal =
      decision.kind === 'firstFire' && !bounding
        ? plain(session.check({ type: 'defFire.ordnance', shot }))
        : plain(env.query('ordnance.illegal', { shot, mode: gunMode(), side: owner, ...(ms && !bounding ? { moving: firstFireTargets(env, ms) } : {}) }, null));
    if (illegal) {
      setTarget(at);
      setError(illegal);
      return;
    }
    if (bounding) {
      // Bounding First Fire (SK4 3.3.2.2): the moving vehicle's shot; the move goes on afterwards.
      run({ type: 'vmove.bff', shot }, true);
      setGunShot(null);
      setDeclared(false);
      setTarget(null);
      return;
    }
    run(decision.kind === 'firstFire' ? { type: 'defFire.ordnance', shot } : { type: 'fire.ordnance', shot });
  };
  const gunPreview = useMemo(() => {
    if (!gunShot || !owner || !target) return null;
    const shot = buildShot(target);
    const p = shot ? thPreview(env, shot, gunMode(), owner, gunMode() === 'bounding' || !ms ? undefined : firstFireTargets(env, ms)) : null;
    // Full ASL: a vehicle Hull Down to the shot (beneath a trench, B27.52; behind a roadblock, B9.36) is named: only a turret hit counts.
    if (p && shot && shot.targetType === 'VTT' && !p.illegal) {
      const hd = shotHullDown(env, shotContext(env, shot, gunMode(), owner), shot.targetUnit ?? enemyVehicleAt(env, shot.target, owner)?.id);
      if (hd) return { ...p, also: [...(p.also ?? []), hullDownLabel(hd)] };
    }
    return p;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gunShot, owner, target, env, state, ms, decision, phase]);
  /** An IFE shot's preview: on the IFT like a MG (ASLRB C2.29), so FP, column and DRM, as the fire preview shows them. */
  const gunIfePreview = useMemo(() => {
    if (!gunShot || gunShot.targetType !== 'IFE' || !owner || !target) return null;
    const shot = buildShot(target);
    if (!shot) return null;
    try {
      return ifePreview(env, shot, gunMode(), owner, !ms ? undefined : firstFireTargets(env, ms));
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gunShot, owner, target, env, state, ms, decision, phase]);
  /** Everyone standing in a hex (units and vehicles; held weapons excluded). */
  const unitsHereOf = (hex: HexId): Piece[] => Object.values(state.pieces).filter((p) => p.loc.kind === 'hex' && p.loc.hex === hex && !isWeaponDef(defOf(env, p)));
  /** A vehicle's MGs that have not fired and are not malfunctioned or disabled: `vehicleMgsReady` those whose crew may fire them now. */
  const vehicleMgsUnfired = (v: Piece): Piece[] => swHeldBy(state, v.id).filter((w) => (defOf(env, w) as { kind: string; fixed?: boolean }).fixed && !w.tags['fire'] && !w.tags['malf'] && !w.tags['mgDisabled']);
  // The AAMG only while Crew Exposed (SK4 7.8; ASLRB D1.83), a Buttoned Up Open-Topped AFV only its BMG.
  const vehicleMgsReady = (v: Piece): Piece[] => vehicleMgsUnfired(v).filter((w) => !vehicleMgUnavailable(env, w.id));
  const mgLabel = (mgs: Piece[]) => mgs.map((w) => `${(defOf(env, w) as { type: string }).type} ${(defOf(env, w) as { fp: number }).fp}`).join(' + ');
  /** An enemy AFV the acting side can see: only then is an Infantry MG offered as ordnance (SK4 4.1). */
  const enemyAfvInSight =
    !!owner &&
    Object.values(state.pieces).some((p) => p.side !== owner && p.loc.kind === 'hex' && vehicleDef(env, p) && !p.tags['wreck'] && env.query('piece.visibleTo', { piece: p.id, viewer: owner }, true));
  const afvInMgReach = (hex: HexId, w: Piece): boolean => !!owner && enemyAfvInSight && mgAfvInReach(env, owner, hex, w);
  /** The label of a weapon's Fire entry in this fire phase, when it may still fire there without Intensive Fire; else null. */
  const fireEntryFor = (w: Piece): string | null => {
    const mode = FIRE_MODE[phase];
    if (!owner || !mode || w.tags['fire']) return null;
    // A SMC's Gun: its own entry ("Fire (9-1 + 8-1, Non-Qualified)", "Fire (as a light mortar ...)", ASLRB A21.13, C9.2).
    return fireEntryLabel(env, w.id, mode, owner, ordnanceWeaponIllegal(env, w.id, mode, owner));
  };
  /** Guns of the acting side in a hex, manned and able to fire now (the wheel offers each its target types); MGs too while an AFV is in sight. */
  const gunsFireable = (hex: HexId): Piece[] =>
    owner
      ? [
          ...personnelInHex(env, hex, owner)
            .flatMap((u) => swHeldBy(state, u.id))
            .filter((w) => (ordnanceOf(env, w) || (mgAsOrdnance(env, w) && afvInMgReach(hex, w))) && !w.tags['malf']),
          // A vehicle's Main Armament fires like a Gun (SK3).
          ...Object.values(state.pieces).filter((p) => p.side === owner && p.loc.kind === 'hex' && p.loc.hex === hex && vehicleDef(env, p) && !p.tags['wreck'] && !p.tags['malf'] && !p.tags['maDisabled'] && ordnanceOf(env, p)),
          // A vehicle whose MA is a MG fires it To Kill at an AFV in sight (SK4 4.1 "or vehicular MA MG"; ASLRB D3.54).
          ...(enemyAfvInSight
            ? Object.values(state.pieces)
                .filter((p) => p.side === owner && p.loc.kind === 'hex' && p.loc.hex === hex && vehicleDef(env, p) && !p.tags['wreck'])
                .flatMap((v) => swHeldBy(state, v.id))
                .filter((w) => !!mgAsOrdnance(env, w) && afvInMgReach(hex, w) && !w.tags['malf'] && !w.tags['mgDisabled'])
            : []),
        ]
      : [];

  const firePreview = useMemo(() => {
    if (!fireDecl || !owner) return null;
    const fmode = fireModeFor(fireDecl);
    const illegal = fireRefusal(fireDecl, ms ? firstFireTargets(env, ms) : undefined);
    if (fireDecl.units.length + fireDecl.sw.length === 0) return { illegal: t('screen.firePreview.selectFirers'), fp: 0, column: null, drm: 0, parts: [] as string[] };
    try {
      // The LOS (and so any hindrance along it, or where it crosses a Woods-Road's woods) is only checked once the shot
      // is declared (ASLRB A6.11, SK4 3.2.1), so the preview shows the DRM without it.
      const attack = { ...buildAttack(env, fireDecl, fmode, owner, ms ? firstFireTargets(env, ms) : undefined, ms ? movingInfo(env, ms) : undefined), hindrance: 0, losBlind: true };
      const fp = attackFp(env, attack);
      // A secret DRM (an unrevealed fortified building) is never previewed: see `discloseDrm`.
      const drm = withoutSecrets(env.explain('fire.drm', { attack }, 0));
      // Full ASL Spraying Fire (ASLRB A9.5): one line per Location, each with its own FP, column and DRM.
      const spray = fireDecl.spray
        ? buildAttacks(env, fireDecl, fmode, owner, ms ? firstFireTargets(env, ms) : undefined, ms ? movingInfo(env, ms) : undefined).map((a0) => {
            const a = { ...a0, hindrance: 0, losBlind: true };
            const f = attackFp(env, a);
            const d = withoutSecrets(env.explain('fire.drm', { attack: a }, 0));
            const notes = fpNotes(env, a).flatMap((n) => (n.label ? [n.label] : []));
            return { loc: a.target, fp: f, column: iftColumn(env, f), drm: d.value, notes: [...new Set([...notes, ...d.trace.filter((t) => !t.suppressedBy && t.label).map((t) => t.label!)])], residualOnly: !!a.spray?.residualOnly };
          })
        : undefined;
      return {
        illegal,
        ...(spray ? { spray } : {}),
        fp,
        column: iftColumn(env, fp),
        drm: drm.value,
        // The DRM as it will fall on the targets, each one's own included (ASLRB A5.131 overstacking, A22.4 FT).
        drmRange: targetDrmRange(env, attack, drm.value),
        parts: [
          // Full ASL Snap Shot (ASLRB A8.15): say what it is aimed at and why its numbers differ.
          ...(fireDecl.snap ? [t('screen.firePreview.snap', { hexside: fireDecl.snap.map((h) => h.replace(/^[a-z]+/, '')).join('-') })] : []),
          ...drm.trace.filter((t) => !t.suppressedBy && t.label).map((t) => t.label!),
          // A target's own DRM (-1 vs a FT possessor) is on its result alone: named per unit (SK1 4.2, ASLRB A22.4).
          ...targetOwnDrms(env, attack, drm.value),
          t('screen.firePreview.losLater'),
          // A FT's Long Range fire is "looping" fire: a Hindrance between firer and target voids it, the FT still used (ASLRB A22.32).
          ...(attack.parts.some((p) => p.kind === 'sw' && p.dist > p.range && (defOf(env, state.pieces[p.piece]!) as { type?: string }).type === 'FT')
            ? [t('screen.firePreview.ftLongRange')]
            : []),
        ],
        leftOut: [
          ...holdersFiringSw(chosenDecl(fireDecl.target)).map((u) => t('screen.firePreview.firesWeapon', { unit: pieceLabel(env, state.pieces[u]) })),
          ...swLeftOut(withSwFirers(chosenDecl(fireDecl.target))).map((l) => t('screen.firePreview.leftOut', { why: l.why })),
          ...(() => {
            const m = markedLeftOut(withSwFirers(chosenDecl(fireDecl.target)));
            return m.ids.length ? [t('screen.firePreview.leftOutMarked', { units: m.ids.map((u) => pieceLabel(env, state.pieces[u]!).replace(/^\S+ /, '')).join(', '), why: m.why! })] : [];
          })(),
          ...(() => {
            const far = beyondRange(env, withSwFirers(chosenDecl(fireDecl.target))).filter((u) => !fireDecl.units.includes(u));
            return far.length ? [t('screen.firePreview.leftOutRange', { units: far.map((u) => pieceLabel(env, state.pieces[u]!).replace(/^\S+ /, '')).join(', ') })] : [];
          })(),
        ],
      };
    } catch (e) {
      return { illegal: illegal ?? plain((e as Error).message), fp: 0, column: null, drm: 0, parts: [] };
    }
  }, [fireDecl, owner, decision, phase, env, state, ms]);

  // ------------------------------------------------------------------ highlights
  /**
   * The rout being shown: the unit under way, else the selected broken units that may start one. Its
   * legal ends (SK1 3.6, the nearest building or woods hexes) are lit on the board, so a step sideways
   * reads as a step towards them, and the hex readout says why a neighbouring hex is barred.
   */
  const routShown = useMemo(() => {
    if (phase !== 'RtPh' || !owner) return null;
    // Under way, the ends it can still reach: a step that brings an enemy into view may close the first ones
    // (ASLRB A10.51 re-figures the destination, so an old ROUT END must not stay lit).
    // A pillbox end (full ASL B30.5: a building for rout) lights its hex; the hex readout says which Location.
    // Full ASL: a destination to designate (ASLRB A10.51): the legal ones are lit, with their MF.
    if (routChoosing) {
      const endLocs = new Set([...routChoosing.marks.values()].flatMap((m) => [...(m.ground ? [m.ground.to] : []), ...m.levels.map((l) => l.to)]));
      return { unit: routChoosing.unit, ends: new Set(routChoosing.marks.keys()), endLocs: endLocs as ReadonlySet<string> | null, viaMines: new Set<HexId>(), choosing: true };
    }
    if (routing) {
      const ends = activeRoutEnds(env);
      return { unit: routing.unit, ends: ends ? new Set([...ends].map((h) => hexOfLoc(h))) : ends, endLocs: ends as ReadonlySet<string> | null, viaMines: new Set<HexId>(), choosing: false };
    }
    const units = [...selected].filter((u) => legal.some((a) => a.type === 'rout.step' && a['unit'] === u));
    if (!units.length) return null;
    // Each unit with a building or woods in reach marks its ends; one without (it may go anywhere away from the
    // enemy, SK1 3.6) leaves the others' ends on the map. `ends` is null only when none of them has any.
    const ends = new Set<HexId>();
    const endLocs = new Set<string>();
    // Full ASL: ends reached only through a known minefield, which the rout need not brave (ASLRB B28.413, A10.51).
    const viaMines = new Set<HexId>();
    for (const u of units) {
      const plan = planRout(env, u);
      if (plan.sheltered) for (const h of plan.destinations) {
        ends.add(hexOfLoc(h));
        endLocs.add(h);
      }
      for (const h of plan.viaAvoided ?? []) viaMines.add(hexOfLoc(h));
    }
    return { unit: units[0]!, ends: ends.size ? ends : null, endLocs: endLocs.size ? endLocs : null, viaMines, choosing: false };
  }, [phase, owner, routing, selected, legal, env, routChoosing]);
  /** The ROUT END hexes the rout under way may still reach, as "I5" (or "I5 or J3"), or null when none is known. */
  const routEndNames = (() => {
    const at = routing ? hexOfId(state, routing.unit) : '';
    const names = [...(routShown?.ends ?? [])].filter((h) => h !== at).sort().map(hexLabel);
    return names.length ? names.join(t('screen.dcHover.or')) : null;
  })();
  /**
   * Full ASL: each pillbox the router may make for, marked on its own counter (a building for rout, ASLRB B30.5): a
   * ROUT END with the MF of going in, or barred, the hex readout and the wheel giving the rule.
   */
  const pbRoutMarks = useMemo(() => {
    if (!routShown || !fullAslRules || !owner) return null;
    return pillboxRoutMarks(env, owner, routShown.unit, routShown.endLocs, (h) => statics.map.neighbors(h), (a) => plain(session.check(a)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routShown, fullAslRules, owner, env, session, statics]);
  /** The fortifications as drawn, a pillbox the router may make for carrying its rout tag (full ASL B30.5). */
  /** A click on a hex the rout may not enter: a pillbox there barred too gives its own rule (B30.5, B30.42). */
  const pbBarNote = (hex: HexId) => {
    const m = pbRoutMarks?.get(hex);
    return m?.barred ? m.text : '';
  };
  /** Why `unit` may not rout into `hex`: the rules' reason, and the pillbox's when it bars the rout (B30.5). */
  const routRefusedText = (unit: PieceId, hex: HexId, why: string) => {
    const note = pbBarNote(hex);
    const params = { unit: pieceLabel(env, state.pieces[unit]!), hex: hexLabel(hex), why };
    return note ? t('screen.rout.refusedPillbox', { ...params, note }) : t('screen.rout.refused', params);
  };
  const fortHexesShown = useMemo(
    () => (pbRoutMarks?.size ? fortHexes.map((f) => (f.kind === 'pillbox' && pbRoutMarks.has(f.hex) ? { ...f, rout: { chip: pbRoutMarks.get(f.hex)!.chip, barred: pbRoutMarks.get(f.hex)!.barred } } : f)) : fortHexes),
    [fortHexes, pbRoutMarks],
  );
  /** Full ASL: the pointer over a destination it may designate: the way there and where Interdiction could fall (A10.51). */
  const routPreviewShown = useMemo(() => {
    if (!routChoosing || !hoverHex) return null;
    const to = clickDestination(routChoosing.marks, hoverHex);
    return to ? destinationPreview(env, routChoosing.unit, to) : null;
  }, [routChoosing, hoverHex, env]);
  const routHover = useMemo(() => {
    if (ccPick && ccMarks && hoverHex) return withdrawHover(env, decision ?? undefined, ccPick.unit, hoverHex, ccMarks);
    if (chargePick && hoverHex) {
      const h = chargeTargetHover(env, chargePick, hoverHex);
      if (h) return h;
    }
    if (surrender && hoverHex && hoverHex !== surrender.hex) {
      const h = surrenderHover(surrender, hoverHex);
      if (h) return h;
    }
    if (routPreviewShown) return { text: routPreviewShown.text, barred: false };
    if (!routShown || !hoverHex) return null;
    const at = hexOfId(state, routShown.unit);
    const viaMines = routShown.ends?.has(hoverHex) ? routShown.viaMines.has(hoverHex) : null;
    const end = viaMines === null ? null : t(viaMines ? 'screen.routHover.endViaMines' : 'screen.routHover.endHere');
    // Full ASL: a pillbox in the hex, a building for rout (B30.5): its MF, or why the rout may not end in it.
    const mark = pbRoutMarks?.get(hoverHex);
    if (mark) return { text: mark.text, barred: mark.barred };
    const step = { type: 'rout.step', unit: routShown.unit, to: hoverHex, ...(lowCrawl && !routing ? { lowCrawl: true } : {}) };
    // The off-board hex beyond the router's edge hex: the rules' refusal (ASLRB A2.6: no exit in the RtPh).
    const offEdge = !!at && !!statics.map.offboardHex(hoverHex) && statics.map.offboardNeighbors(hoverHex).onboard.includes(at);
    if (offEdge) {
      const err = session.check(step);
      if (err) return { text: plain(err) ?? err, barred: true };
    }
    if (!at || hoverHex === at || !statics.map.neighbors(at).includes(hoverHex)) return end ? { text: end, barred: false } : null;
    const err = session.check(step);
    // Full ASL: a rout step into an overstacked Location pays its MF (ASLRB A5.11; A10.51 "even if overstacked").
    const over = !err && statics.scenario.ruleset === 'full-asl' ? overstackEntryMf(env, hoverHex, [routShown.unit], state.pieces[routShown.unit]!.side) : 0;
    if (over > 0) return { text: t(viaMines === null ? 'screen.routHover.overstacked' : viaMines ? 'screen.routHover.overstackedEndViaMines' : 'screen.routHover.overstackedEndHere', { mf: over }), barred: false };
    if (!err || !session.check({ ...step, woods: true })) return end ? { text: end, barred: false } : null;
    const text = plain(err) ?? err;
    const ends = [...(routShown.ends ?? [])].map(hexLabel).sort();
    return { text: ends.length && /nearest legal/.test(text) ? `${text} (${ends.join(', ')})` : text, barred: true };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routShown, pbRoutMarks, hoverHex, state, lowCrawl, routing, session, env, routPreviewShown, ccPick, ccMarks, decision, surrender, chargePick]);
  /**
   * MPh: why the moving stack may not step into the neighbouring hex under the pointer (a stack
   * under Assault Movement may be offered one hex of six, and the player needs to see why).
   */
  const moveHover = useMemo((): { text: string; barred: boolean } | null => {
    if (phase !== 'MPh' || !ms?.hex || !hoverHex || decision?.kind !== 'phase' || !owner || decision.owner !== owner) return null;
    if (!statics.map.neighbors(ms.hex).includes(hoverHex)) return null;
    // Choosing a DC target the question is the placement, not a step: a DC goes into an enemy-occupied hex the stack
    // may not enter (SK4 4.3, ASLRB A23.3), for the MF entering it would cost.
    if (mode === 'dc') {
      // Several Locations there (a Cave and its hill): the click asks which.
      const locs = adjacentLocs(env, moveLoc(ms)!).filter((l) => hexOfLoc(l) === hoverHex);
      // (locName is declared further down the component: this memo runs before it.)
      const where = (l: string) => (isCaveLoc(l) ? t('screen.loc.cave', { hex: hexLabel(hexOfLoc(l)) }) : locs.some(isCaveLoc) ? t('screen.dcHover.hill') : levelOfLoc(l) ? t('screen.loc.level', { level: levelOfLoc(l) }) : t('screen.loc.ground'));
      if (locs.length > 1 && dcPlacement(hoverHex) && !dcPlacement(hoverHex)!.vehicle) return { text: t('screen.dcHover.choose', { locs: locs.map(where).join(t('screen.dcHover.or')) }), barred: false };
      const place = dcPlacement(hoverHex);
      if (!place) return null;
      const err = session.check(place);
      if (err) return { text: plain(err) ?? err, barred: true };
      const placer = (state.pieces[place['dc'] as PieceId]!.loc as { by: PieceId }).by;
      const cost = env.query('move.cost', { unit: placer, from: ms.hex, to: hoverHex, viaRoad: false }, 0);
      const afv = place.vehicle ? state.pieces[place.vehicle] : undefined;
      return { text: afv ? t('screen.dcHover.placeVsAfv', { mf: cost, afv: pieceLabel(env, afv).replace(/^\S+ /, '') }) : t('screen.dcHover.place', { mf: cost }), barred: false };
    }
    const err = session.check(withGoingOn({ type: 'move.step', to: hoverHex }));
    // Full ASL: a step into an overstacked Location names its extra MF and what overstacking brings (ASLRB A5.11, A5.12, A5.131).
    const over = !err && statics.scenario.ruleset === 'full-asl' ? overstackStepNote(env, ms, hoverHex) : null;
    if (over) return { text: `${hexLabel(hoverHex)}: ${over.badge}. ${over.warning}`, barred: false };
    // Starter Kit: a vehicle may pass through a friendly vehicle's hex, but if two friendly AFV are in one hex at the end of
    // the MPh, the owner must flip one to its wreck side (SK4 3.3.2).
    const friend = !err && ms.vehicle && statics.scenario.ruleset !== 'full-asl' ? vehiclesIn(hoverHex).find((v) => v.id !== ms.units[0]) : undefined;
    if (friend) {
      const cost = env.query('move.stepCost', { ms, to: hoverHex }, 1);
      const left = (ms.allowance[ms.units[0]!] ?? 0) - (ms.spent[ms.units[0]!] ?? 0) - cost;
      return { text: t('screen.moveHover.friendlyVehicle', { hex: hexLabel(hoverHex), mp: cost, left, vehicle: pieceLabel(env, friend).replace(/^\S+ /, '') }), barred: false };
    }
    if (!err || !session.check(withGoingOn({ type: 'move.step', to: hoverHex, woods: true }))) return null;
    return { text: plain(err) ?? err, barred: true };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, ms, hoverHex, decision, owner, session, env, mode, goingOn]);

  /** Full ASL: the Fire Lanes a step of the moving stack into the hex under the pointer would meet (ASLRB A9.222). */
  const laneStepPills = useMemo(() => {
    if (phase !== 'MPh' || !ms?.hex || !hoverHex || !statics.map.neighbors(ms.hex).includes(hoverHex)) return [];
    return lanePills(shownEnv, hoverHex);
  }, [phase, ms, hoverHex, shownEnv, statics]);

  /**
   * Full ASL Fire Lane placement on the map (ASLRB A9.22, A9.221), for the side placing it: every placement, the hex under the
   * pointer when the counter may go there (its placement is previewed), and the placement chosen by a click.
   */
  const lanePlacing = decision?.kind === 'fireLane' && !!owner && decision.owner === owner;
  const lanePlaces = useMemo(() => (lanePlacing ? lanePreviews(env, hexLabel) : []), [lanePlacing, env]);
  const laneHoverTo = lanePlacing && hoverHex && lanePlaces.some((p) => p.to === hoverHex) ? hoverHex : null;
  const laneChosen = laneSel ? placementFor(lanePlaces, laneSel.to, laneSel.side) : null;
  const laneHovered = laneHoverTo && laneHoverTo !== laneSel?.to ? placementFor(lanePlaces, laneHoverTo, laneSel?.side ?? 'alt-left') : null;
  useEffect(() => {
    if (!lanePlacing) setLaneSel(null);
  }, [lanePlacing]);
  // Esc lets go of the chosen placement.
  useEffect(() => {
    if (!laneSel) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLaneSel(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [laneSel]);

  // Off-board artillery (SSR): each side's mission on its way and the salvo that landed this Player Turn, for the map.
  const obaShown = useMemo(
    () =>
      scenario.sides
        .map((s) => ({ side: s.side, missions: artilleryMissions(env, s.side), impact: artilleryImpact(env, s.side) }))
        .filter((x) => x.missions !== null),
    [env, scenario],
  );
  /** A corner of a hex in map pixels (Bypass). */
  function cornerAt(hex: HexId, k: number) {
    const h = statics.map.hex(hex)!;
    const c = hexPixel(h.cube);
    const o = cornerOffset(k);
    return { x: c.x + o.x, y: c.y + o.y };
  }
  /** "R3" for "uR3". */
  const short = (h: HexId) => h.replace(/^[a-z]+/, '');
  /** The hex across hexside `k` of `hex`. */
  const acrossSideOf = (hex: HexId, k: number) => sideHex(statics.map, hex, k) ?? '?';

  // Bypass corners (full ASL; UI options A3 and B2): every corner the stack may bypass to is a numbered handle on the map,
  // with its MF and, under the pointer, the way it goes and what it costs. A tap picks it; the confirm bar commits.
  const bypassControls: HexControl[] = useMemo(() => {
    const out: HexControl[] = [];
    // Defensive First Fire at a stack in Bypass: the corners the firing hex may choose are numbered on the map too.
    if (pointPick) {
      const hex = hexOfLoc(pointPick.decl.target);
      pointPick.points.forEach((pt, j) => {
        const k = cornerBetween(statics.map, hex, pt[0], pt[1]);
        if (k === null) return;
        out.push({ id: `pt-${j}`, hex, corner: k, glyph: String(j + 1), tone: 'turret', hint: t('screen.bypass.traceTo', { hex: short(pointPick.hexes[pointPick.i]!), corner: cornerLabel(statics.map, hex, k) }), onClick: () => choosePoint(pt) });
      });
      return out;
    }
    if (!ms?.hex || !owner || decision?.kind !== 'phase' || decision.owner !== owner || phase !== 'MPh' || mode !== 'normal') return out;
    const best = new Map<string, { a: Omit<Action, 'side' | 'decisionId'>; to: HexId; via: HexId[]; cost: number; at: number; sides: number[] }>();
    for (const a of legal) {
      if (a.type !== 'move.step' || !a['bypass']) continue;
      const to = a['to'] as HexId;
      const via = a['bypass'] as HexId[];
      const p = bypassPlan(env, ms, to, via);
      if (typeof p === 'string') continue;
      const key = `${to}|${p.pos.at}`;
      const cur = best.get(key);
      if (!cur || p.cost < cur.cost || (p.cost === cur.cost && via.length < cur.via.length)) best.set(key, { a: { type: 'move.step', to, bypass: via }, to, via, cost: p.cost, at: p.pos.at, sides: p.pos.sides.slice(-via.length) });
    }
    const left = Math.min(...ms.units.map((u) => (ms.allowance[u] ?? 0) - (ms.spent[u] ?? 0)));
    const numbered = new Map<HexId, number>();
    for (const b of [...best.values()].sort((x, y) => (x.to < y.to ? -1 : x.to > y.to ? 1 : x.at - y.at))) {
      const n = (numbered.get(b.to) ?? 0) + 1;
      numbered.set(b.to, n);
      // The way: from the stack's spot (a hex centre, or its corner) round the corners passed.
      const corners = [b.at];
      for (const k of [...b.sides].reverse()) {
        const cur = corners[0]!;
        corners.unshift(k === (cur + 5) % 6 ? k : (k + 1) % 6);
      }
      const startPt = ms.bypass ? cornerAt(ms.bypass.hex, ms.bypass.at) : hexPixel(statics.map.hex(ms.hex)!.cube);
      const path = [startPt, ...corners.map((k) => cornerAt(b.to, k))];
      const further = ms.bypass?.hex === b.to;
      // A hexside along the map edge is named by the offboard hex beyond it: say so, as that hex is not on the map.
      const along = b.via.map((nb) => (statics.map.hex(nb) ? `${short(b.to)}-${short(nb)}` : t('screen.bypass.mapEdge', { hexside: `${short(b.to)}-${short(nb)}` }))).join(', ');
      const text = t(further ? 'screen.bypass.onRound' : 'screen.bypass.bypass', { hex: short(b.to), along, corner: cornerLabel(statics.map, b.to, b.at), mf: b.cost, left: left - b.cost });
      const id = `byp-${b.to}-${b.at}`;
      out.push({
        id,
        hex: b.to,
        corner: b.at,
        glyph: String(n),
        tone: 'turret',
        tag: t(further ? 'screen.bypass.tagMore' : 'screen.bypass.tag', { mf: b.cost }),
        path,
        active: bypassPick?.id === id,
        hint: t('screen.bypass.hint', { text }),
        onClick: () => setBypassPick({ id, action: b.a, text }),
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ms, legal, env, owner, decision, phase, mode, bypassPick, pointPick]);
  // A picked corner is forgotten once anything moves; Escape forgets it too.
  useEffect(() => setBypassPick(null), [ms]);
  useEffect(() => {
    if (!bypassPick && !pointPick) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setBypassPick(null);
      setPointPick(null);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [bypassPick, pointPick]);

  /** Ask firing hex `i` of a Defensive First Fire at a stack in Bypass for the point its LOS is traced to (A4.34). */
  function askPoint(p: { decl: FireDeclaration; hexes: HexId[]; i: number; chosen: Record<HexId, [HexId, HexId]>; points: [HexId, HexId][] }) {
    setPointPick(p);
    const hex = hexOfLoc(p.decl.target);
    const from = p.hexes[p.i]!;
    setWheel({
      hex: p.decl.target,
      at: lastWheelAt.current,
      title: t('screen.bypass.tracesTo', { hex: short(from) }),
      items: [
        action(t('screen.bypass.centre'), () => choosePoint(null, p), { icon: '◎', hint: t('screen.bypass.centreHint') }),
        ...p.points.map((pt, j) => {
          const k = cornerBetween(statics.map, hex, pt[0], pt[1]);
          return action(`${j + 1} · ${k === null ? '' : cornerLabel(statics.map, hex, k)}`, () => choosePoint(pt, p), {
            icon: String(j + 1),
            hint: t('screen.bypass.cornerHint', { hexes: [hex, ...pt].map(short).join(', ') }),
          });
        }),
      ],
    });
  }
  /** The current firing hex chose `pt` (null: the centre): the next one is asked, or the fire goes. */
  function choosePoint(pt: [HexId, HexId] | null, cur = pointPick) {
    if (!cur) return;
    const from = cur.hexes[cur.i]!;
    const chosen = pt ? { ...cur.chosen, [from]: pt } : cur.chosen;
    setWheel(null);
    if (cur.i + 1 < cur.hexes.length) {
      setTimeout(() => askPoint({ ...cur, i: cur.i + 1, chosen }), 0);
      return;
    }
    setPointPick(null);
    run({ type: 'defFire', decl: { ...cur.decl, ...(Object.keys(chosen).length ? { at: chosen } : {}) } });
  }

  // A "Mop Up with…" draft belongs to its PFPh.
  useEffect(() => setMopWith(null), [phase, state.turn, state.attacker]);
  // A thrower choice belongs to the fire decision it was made in: gone when that changes; Escape forgets it too.
  useEffect(() => setMolPick(null), [phase, state.turn, state.attacker, decision?.id, selected]);
  useEffect(() => setDcPick(null), [phase, state.turn, state.attacker, decision?.id]);
  useEffect(() => {
    if (!molPick && !dcPick) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMolPick(null);
        setDcPick(null);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [molPick, dcPick]);
  const searchMarks = useMemo(() => {
    if (!fullAslRules) return [];
    const name = (def: string) => (statics.counters[def] ? defLabel(statics.counters[def]!) : def);
    return searchedThisPhase(present.log, name, (b) => buildingHexes(b));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [present.log, fullAslRules]);
  const overlay: BoardOverlay = useMemo(() => {
    const highlights = new Map<HexId, number>();
    // A window: its Location amber, its countdown over it for both seats, and in "Ask each time" its choices as handles.
    if (czWin) {
      const w = czWindowData(czWin);
      const at = w.loc ?? w.stacks?.[0];
      const hex = at ? hexOfLoc(at) : null;
      if (hex) highlights.set(hex, AMBER);
      // Under the hex: the words of the attack's result rise from the counters above it.
      // At the deadline the badge reads as the bar does, for every seat and a spectator ("Time's up").
      const badge = czWindowBadge(czWin, czReader(czWin));
      const badges: HexBadge[] = hex ? [{ hex, text: czTimeUp || czLeft === 0 ? t('screen.cz.badgeTimeUp', { badge }) : czLeft !== null ? t('screen.cz.badgeLeft', { badge, s: czLeft }) : badge, below: true }] : [];
      const controls: HexControl[] = czAsk
        ? czPromptChoices(env, czWin, czHeld).map((c, k, all) => ({
            id: `cz-${c.id}`,
            hex: c.hex,
            angle: all.length > 1 ? -60 + (120 * k) / (all.length - 1) : 0,
            dist: 0.75,
            glyph: c.glyph,
            tag: c.tag,
            tone: 'hull' as const,
            active: !!czHeld && JSON.stringify(czHeld) === JSON.stringify(c.choice),
            ...(czTimeUp ? { disabled: true } : {}),
            hint: czTimeUp ? t(czHeld ? 'screen.cz.timeUpHeld' : 'screen.cz.timeUp') : t(czOnline && !czSecretFree(czWin) ? 'screen.cz.choiceHintHeld' : 'screen.cz.choiceHint', { title: czWindowTitle(czWin), hint: c.hint }),
            onClick: () => (c.hold && !czOnline ? setCzLocalHeld({ id: czWin.id, choice: c.choice }) : czAnswer(c.choice)),
          }))
        : [];
      return { selectedHex, highlights, selectedPieces: new Set<PieceId>(), los: null, badges, controls };
    }
    // Full ASL Sniper placement (ASLRB A14.2): the placer's legal hexes green; the one pointed at or chosen amber, the enemy-
    // occupied hexes within six hexes of it red and the edge of its reach outlined; the handle on the chosen hex places it.
    if (sniperUi?.mine && !resolving) {
      for (const h of sniperUi.lit) highlights.set(h, GREEN);
      for (const h of sniperUi.reach) highlights.set(h, RED);
      if (sniperUi.focus) highlights.set(sniperUi.focus, AMBER);
      const confirm = sniperUi.confirm;
      const controls: HexControl[] = confirm
        ? [{ id: 'sniper-place', hex: confirm.hex, angle: 0, dist: 0.8, glyph: '✓', tag: sniperUi.action === 'sniper.reposition' ? t('screen.sniper.moveTag') : t('screen.sniper.placeTag'), tone: 'turret', active: true, hint: confirm.hint, onClick: () => { setSniperSel(null); run({ type: sniperUi.action, hex: confirm.hex }); } }]
        : [];
      const badges: HexBadge[] = sniperUi.focus ? [{ hex: sniperUi.focus, text: t('screen.sniper.reachBadge', { count: sniperUi.reach.length }) }] : [];
      return { selectedHex: sniperUi.focus ?? selectedHex, highlights, selectedPieces: new Set<PieceId>(), los: null, controls, badges, outlines: sniperUi.edge.map((hex) => ({ hex, color: 0x4fa3ff })) };
    }
    // Full ASL Sniper target choices (ASLRB A14.2, A14.21): the equidistant hexes green (a click chooses), or a handle per
    // choice around the target hex.
    if (sniperChoice?.mine && !resolving) {
      for (const h of sniperChoice.lit) highlights.set(h, GREEN);
      // A tied hex's handle sits in its own hex, below the counters' middle; the other choices ring the target hex.
      const own = sniperChoice.step === 'hex';
      const controls: HexControl[] = sniperChoice.handles.map((c, k, all) => ({
        id: `sniper-choice-${c.choice}`,
        hex: c.hex,
        angle: own ? 180 : (360 / Math.max(all.length, 1)) * k,
        dist: own ? 0.45 : 0.8,
        glyph: c.glyph,
        tag: c.tag,
        tone: 'turret',
        active: true,
        hint: c.hint,
        onClick: () => run({ type: 'sniper.choose', choice: c.choice }),
      }));
      return { selectedHex, highlights, selectedPieces: new Set<PieceId>(), los: null, controls, badges: [] };
    }
    // Full ASL Searching (ASLRB A12.152): after the dr, every Accessible hex ringed; a click toggles it searched or left
    // out, the own hex always searched; the handle at the stack confirms. The other seat sees the pause, the dr and the
    // number left out (public), never the draft.
    if (decision?.kind === SEARCH_HEXES_DECISION && !resolving) {
      const data = searchHexesData(decision);
      const own = hexOfLoc(data.loc);
      if (owner === decision.owner) {
        const left = leaveOut.id === decision.id ? leaveOut.hexes : [];
        const step = leaveOutStep(decision, left);
        const controls: HexControl[] = [];
        for (const r of step.rings) {
          highlights.set(r.hex, r.state === 'left' ? RED : r.state === 'own' ? BLUE : GREEN);
          if (r.state === 'own') continue;
          controls.push({
            id: `so-${r.hex}`,
            hex: r.hex,
            angle: 180,
            dist: 0.45,
            glyph: r.state === 'left' ? '✕' : '✓',
            tag: r.state === 'left' ? t('screen.search.leftOutTag') : t('screen.search.searchTag'),
            tone: 'hull',
            active: r.state === 'searched',
            hint: r.state === 'left' ? t('screen.search.leftOutHint') : t('screen.search.searchedHint'),
            onClick: () => setLeaveOut({ id: decision.id, hexes: toggleLeaveOut(decision, left, r.hex) }),
          });
        }
        controls.push({
          id: 'so-confirm',
          hex: own,
          angle: 0,
          dist: 0.8,
          glyph: '✓',
          tag: step.confirm.label.replace(/^✓ /, '').toUpperCase(),
          tone: 'turret',
          active: step.confirm.enabled,
          disabled: !step.confirm.enabled,
          hint: step.confirm.enabled ? t('screen.search.confirmHint', { label: step.confirm.label }) : t('screen.search.leaveOutExactly', { count: data.leaveOut }),
          onClick: () => step.confirm.enabled && run({ type: 'search.hexes', leaveOut: step.confirm.leaveOut }),
        });
        return { selectedHex: own, highlights, selectedPieces: new Set<PieceId>(), los: null, controls, badges: [{ hex: own, text: t('screen.search.ownAlways', { title: step.title, hex: own.replace(/^[a-z]+/, '') }) }] };
      }
      highlights.set(own, AMBER);
      return { selectedHex, highlights, selectedPieces: new Set<PieceId>(), los: null, badges: [{ hex: own, text: t('screen.search.theirChoice', { side: sideNameOf(env, decision.owner), dr: data.dr, n: data.leaveOut }) }] };
    }
    // Full ASL Mopping Up (ASLRB A12.153, A20.23): a "Guard" handle on each unit of the ATTACKER's in the building that may
    // take the surrendering unit on.
    if (decision?.kind === MOPUP_GUARD_DECISION && !resolving) {
      const hs = guardHandles(env, decision);
      const who = state.pieces[hs[0]?.surrendering ?? ''];
      const at = who && who.loc.kind === 'hex' ? who.loc.hex : null;
      if (at) highlights.set(at, RED);
      if (owner !== decision.owner) return { selectedHex, highlights, selectedPieces: new Set<PieceId>(), los: null, badges: at ? [{ hex: at, text: t('screen.mopUp.theirGuard', { side: sideNameOf(env, decision.owner) }) }] : [] };
      for (const h of hs) highlights.set(h.hex, GREEN);
      const controls: HexControl[] = hs.map((h, k) => ({ id: `guard-${h.unit}`, hex: h.hex, angle: 30 + 40 * (k % 3), dist: 0.7, glyph: '⛨', tag: t('screen.mopUp.guardTag', { unit: pieceLabel(env, state.pieces[h.unit]).replace(/^\S+ /, '') }), tone: 'turret' as const, hint: h.hint, onClick: () => run({ type: 'mopUp.guard', guard: h.unit }) }));
      return { selectedHex: at ?? selectedHex, highlights, selectedPieces: new Set<PieceId>(who ? [who.id] : []), los: null, controls, ...(at ? { badges: [{ hex: at, text: t('screen.mopUp.chooseGuard') }] } : {}) };
    }
    // "Mop Up with…" (ASLRB A12.153 "If necessary, two or more units in different hexes"): the other MMC that may join lit,
    // the two-hex reach of those chosen, the Locations still out of it red; a handle adds or drops a unit, one confirms.
    if (mopWith && phase === 'PFPh' && decision?.kind === 'phase' && owner === decision.owner) {
      const m = mopUpWith(env, owner, mopWith, (units) => plain(session.check({ type: 'mopUp.declare', units })));
      for (const h of m.reach) highlights.set(h, BLUE);
      for (const h of m.uncovered) highlights.set(h, RED);
      const controls: HexControl[] = [];
      const hexOfP = (id: PieceId) => (state.pieces[id]?.loc.kind === 'hex' ? (state.pieces[id]!.loc as { hex: string }).hex : '');
      for (const u of mopWith) highlights.set(hexOfP(u), GREEN);
      for (const p of m.candidates) {
        const h = (p.loc as { hex: string }).hex;
        if (mopWith.some((u) => hexOfP(u) === h)) continue;
        highlights.set(h, AMBER);
        controls.push({ id: `mw-${p.id}`, hex: h, angle: 150, dist: 0.7, glyph: '+', tag: t('screen.mopUp.addTag'), tone: 'hull', hint: t('screen.mopUp.addHint', { unit: pieceLabel(env, p) }), onClick: () => setMopWith([...mopWith, p.id]) });
      }
      for (const u of mopWith.slice(1)) controls.push({ id: `mw-x-${u}`, hex: hexOfP(u), angle: 150, dist: 0.7, glyph: '−', tag: t('screen.mopUp.dropTag'), tone: 'hull', hint: t('screen.mopUp.dropHint'), onClick: () => setMopWith(mopWith.filter((x) => x !== u)) });
      const first = hexOfP(mopWith[0]!);
      controls.push({ id: 'mw-ok', hex: first, angle: 0, dist: 0.8, glyph: '✓', tag: t('screen.mopUp.okTag'), tone: 'turret', active: !m.ok, disabled: !!m.ok, hint: m.ok ?? t('screen.mopUp.okHint'), onClick: () => {
        if (m.ok) return;
        setMopWith(null);
        run({ type: 'mopUp.declare', units: [...mopWith] });
      } });
      controls.push({ id: 'mw-cancel', hex: first, angle: 60, dist: 0.8, glyph: '✕', tag: t('screen.mapHandle.cancel'), tone: 'hull', hint: t('screen.mopUp.cancelHint'), onClick: () => setMopWith(null) });
      return { selectedHex: first, highlights, selectedPieces: new Set<PieceId>(mopWith), los: null, controls, badges: [{ hex: first, text: m.uncovered.length ? t('screen.mopUp.outOfReach', { count: m.uncovered.length }) : t('screen.mopUp.allInReach') }] };
    }
    // Full ASL: who throws the MOL (ASLRB A22.611): a handle on each unit of the Fire Group's Locations, its MOL Check need on
    // its tag, greyed with the engine's reason when it cannot throw; the target amber; a handle there cancels.
    if (molPick && isFireDecision && !resolving) {
      const name = (id: PieceId) => pieceLabel(shownEnv, shownEnv.state.pieces[id]).replace(/^\S+ /, '');
      const hs = molHandles(molPick.entry, name);
      for (const h of hs) if (!h.disabled) highlights.set(h.hex, GREEN);
      highlights.set(molPick.target, AMBER);
      const controls: HexControl[] = hs.map((h) => ({
        id: h.id,
        hex: h.hex,
        angle: h.angle,
        dist: h.dist,
        glyph: 'M',
        tag: h.tag,
        tone: 'turret' as const,
        ...(h.disabled ? { disabled: true } : {}),
        hint: h.hint,
        onClick: () => {
          setMolPick(null);
          fireWith(h.decl);
        },
      }));
      controls.push({ id: 'mol-cancel', hex: molPick.target, angle: 0, dist: MOL_HANDLE_DIST, glyph: '✕', tag: t('screen.mapHandle.cancel'), tone: 'hull', hint: t('screen.throw.noMol'), onClick: () => setMolPick(null) });
      return { selectedHex: molPick.target, highlights, selectedPieces: new Set<PieceId>(hs.map((h) => h.unit)), los: null, controls, badges: [{ hex: molPick.target, text: t('screen.throw.whoThrows', { label: molPick.entry.label }) }] };
    }
    // Full ASL: who Throws the DC (ASLRB A23.6), or who Sets it and whether a leader assists (A23.7): a handle on each unit, its
    // X# or dr need on its tag, greyed with the engine's reason; a handle at the target (or the Location) cancels.
    if (dcPick && !resolving) {
      const name = (id: PieceId) => pieceLabel(shownEnv, shownEnv.state.pieces[id]).replace(/^\S+ /, '');
      const toControl = (h: { id: string; hex: HexId; angle: number; tag: string; disabled: boolean; hint: string }, glyph: string, onClick: () => void): HexControl => ({
        id: h.id,
        hex: h.hex,
        angle: h.angle,
        // On the unit's own counter, as the MOL thrower's (not out in the next hex).
        dist: MOL_HANDLE_DIST,
        glyph,
        tag: h.tag,
        tone: 'turret' as const,
        ...(h.disabled ? { disabled: true } : {}),
        hint: h.hint,
        onClick,
      });
      if (dcPick.kind === 'throw' && isFireDecision) {
        const hs = dcThrowHandles(shownEnv, dcPick.entry, dcPick.mode, name);
        for (const h of hs) if (!h.disabled) highlights.set(h.hex, GREEN);
        highlights.set(dcPick.target, AMBER);
        const controls: HexControl[] = hs.map((h) =>
          toControl(h, 'D', () => {
            setDcPick(null);
            fireWith(h.decl);
          }),
        );
        controls.push({ id: 'dc-cancel', hex: dcPick.target, angle: 0, dist: MOL_HANDLE_DIST, glyph: '✕', tag: t('screen.mapHandle.cancel'), tone: 'hull', hint: t('screen.throw.noThrow'), onClick: () => setDcPick(null) });
        return { selectedHex: dcPick.target, highlights, selectedPieces: new Set<PieceId>(hs.map((h) => h.unit)), los: null, controls, badges: [{ hex: dcPick.target, text: t('screen.throw.whoThrows', { label: dcPick.entry.label }) }] };
      }
      if (dcPick.kind === 'set' && phase === 'MPh') {
        const hex = hexOfLoc(dcPick.entry.loc);
        const setter = dcPick.setter;
        highlights.set(hex, AMBER);
        const controls: HexControl[] = setter
          ? setDcLeaderHandles(shownEnv, dcPick.entry, setter, name, (l) => plain(session.check({ type: 'move.setDc', dc: setter.dc, setter: setter.unit, leader: l }))).map((h) =>
              toControl(h, h.id === 'dcl-none' ? '–' : 'L', () => {
                setDcPick(null);
                run({ type: 'move.setDc', dc: setter.dc, setter: setter.unit, ...(h.id === 'dcl-none' ? {} : { leader: h.unit }) }, true);
              }),
            )
          : setDcSetterHandles(dcPick.entry, name).map((h) =>
              toControl(h, 'D', () => {
                const chosen = dcPick.entry.setters.find((x) => `dcs-${x.unit}-${x.dc}` === h.id)!;
                if (dcPick.entry.leaders.some((l) => !plain(session.check({ type: 'move.setDc', dc: chosen.dc, setter: chosen.unit, leader: l.unit })))) setDcPick({ ...dcPick, setter: chosen });
                else {
                  setDcPick(null);
                  run({ type: 'move.setDc', dc: chosen.dc, setter: chosen.unit }, true);
                }
              }),
            );
        controls.push({ id: 'dc-cancel', hex, angle: 0, dist: MOL_HANDLE_DIST, glyph: '✕', tag: t('screen.mapHandle.cancel'), tone: 'hull', hint: t('screen.setDc.noSetting'), onClick: () => setDcPick(null) });
        return { selectedHex: hex, highlights, selectedPieces: new Set<PieceId>(setter ? [setter.unit] : dcPick.entry.setters.map((x) => x.unit)), los: null, controls, badges: [{ hex, text: setter ? t('screen.setDc.leaderAssists') : t('screen.setDc.whoSets') }] };
      }
    }
    // Scatter setup / entry groups (SSR): green = hexes to pick from, amber = chosen, blue = secret or beside a chosen one.
    const SSR_TONE = { pick: GREEN, chosen: AMBER, chosenSecret: BLUE, near: BLUE } as const;
    if (scatterUi.active || entryUi.active || stretchUi.active) {
      for (const [h, r] of [...scatterUi.highlights, ...entryUi.highlights, ...stretchUi.highlights]) highlights.set(h, SSR_TONE[r]);
      return { selectedHex, highlights, selectedPieces: new Set<PieceId>(), los: null };
    }
    for (const [h, r] of [...scatterUi.highlights, ...entryUi.highlights, ...stretchUi.highlights]) highlights.set(h, SSR_TONE[r]);
    // A scattered acquired stack (SK4 6.10): amber = the hexes the Gun's owner may keep the Acquired counter in.
    if (decision?.kind === ACQ_CHOICE_DECISION && owner === decision.owner) {
      for (const a of legal) if (a.type === 'acq.choose') highlights.set(a['hex'] as HexId, AMBER);
      return { selectedHex, highlights, selectedPieces: new Set<PieceId>(), los: null };
    }
    if (fortifying) {
      // Green = buildings that may be fortified; amber = the ones chosen so far (by Location: amber the ground, violet both levels).
      if (fortByLoc) {
        for (const loc of fortifiable) {
          const hex = hexOfLoc(loc);
          const picked = fortPicks.filter((l) => hexOfLoc(l) === hex).length;
          highlights.set(hex, picked === 0 ? GREEN : picked === 1 ? AMBER : VIOLET);
        }
      } else for (const h of statics.map.hexes()) if (h.buildingId && fortifiable.includes(h.buildingId)) highlights.set(h.id, fortPicks.includes(h.buildingId) ? AMBER : GREEN);
      return { selectedHex, highlights, selectedPieces: new Set<PieceId>(), los: null };
    }
    if (placing) {
      // Deployment hexes with minimums by each (LMA9 SSR 1): a tag over each with its count so far.
      const anchorBadges: HexBadge[] = anchors.map((a) => ({
        hex: a.anchor,
        text: `${a.counts.every((c) => c.have >= c.need) ? '✓' : '⚑'} ${a.counts.map((c) => `${c.label} ${c.have}/${c.need}`).join(' · ')}`,
      }));
      // Full ASL: the Set DC of this draft (ASLRB A23.7), each with its Location, hidden or open, and its detonator.
      if (setDcRule && !setDcLocked)
        for (const x of setDcDraft)
          anchorBadges.push({ hex: hexOfLoc(x.loc), text: (() => {
            const badge = x.loc !== hexOfLoc(x.loc) ? t('screen.setDc.badgeAt', { loc: locWords(env, x.loc) }) : t('screen.setDc.badge');
            return t('screen.setDc.badgeDetonator', { badge: x.hidden ? t('screen.setDc.badgeHidden', { badge }) : badge, detonator: x.detonator ? pieceLabel(env, state.pieces[x.detonator]).replace(/^\S+ /, '') : t('screen.setDc.noDetonator') });
          })() });
      if (setDcRule && !setDcLocked && setDcHand) {
        // Green = the hexes the special rule lets the DC be Set in.
        for (const h of setDcArea(env, placing.owner)) highlights.set(h, GREEN);
        return { selectedHex, highlights, selectedPieces: new Set<PieceId>(), los: null, badges: anchorBadges };
      }
      if (setDcRule && !setDcLocked && setDcDetFor !== null && setDcDraft[setDcDetFor]) {
        // A handle on each Infantry unit of the side, where it stands in the draft or on the map: the detonator (A23.7).
        const idx = setDcDetFor;
        const x = setDcDraft[idx]!;
        const dets = setDcDetonators();
        const perHex = new Map<HexId, number>();
        const controls: HexControl[] = dets.map((d) => {
          const k = perHex.get(d.hex) ?? 0;
          perHex.set(d.hex, k + 1);
          const n = dets.filter((y) => y.hex === d.hex).length;
          const name = pieceLabel(env, state.pieces[d.unit]).replace(/^\S+ /, '');
          const range = statics.map.distance(d.hex, hexOfLoc(x.loc));
          return {
            id: `dcdet-${d.unit}`,
            hex: d.hex,
            angle: n > 1 ? 120 + (120 * k) / (n - 1) : 180,
            dist: 0.8,
            glyph: '▸',
            tag: t('screen.setDc.detonatorTag', { unit: name, count: range }),
            tone: 'turret' as const,
            active: x.detonator === d.unit,
            hint: t('screen.setDc.detonatorHint', { unit: name, loc: locWords(env, x.loc) }),
            onClick: () => {
              setSetDcDraft(setDcDraft.map((y, i) => (i === idx ? { ...y, detonator: d.unit } : y)));
              setSetDcDetFor(null);
            },
          };
        });
        highlights.set(hexOfLoc(x.loc), AMBER);
        return { controls, selectedHex: hexOfLoc(x.loc), highlights, selectedPieces: new Set<PieceId>(), los: null, badges: [...anchorBadges, { hex: hexOfLoc(x.loc), text: t('screen.setDc.whoDetonates') }] };
      }
      const facingHex = caFor ? facingHexOf(caFor) : undefined;
      if (caFor && facingHex && pillboxCaOf(caFor) === undefined) {
        // A ring around the Gun's or vehicle's hex cut into six segments, one per hexspine: click one to
        // point its Covered Arc along that hexspine (the chosen one is brass; pointing at another previews its arc).
        // A 5/8" Dummy stack of this draft (ASLRB A12.11) is faced like the Gun or vehicle it claims to be.
        const dummy58 = caFor.startsWith(CZ58_RING) ? pendingDummies58[facingHex] : undefined;
        // An OB "?" taken 5/8" over Infantry alone is faced the same way (ASLRB A12.2).
        const bigFace = caFor.startsWith(CZ58_RING) && !dummy58 && pendingBig.includes(facingHex);
        const p = state.pieces[caFor];
        const hull = dummy58 ? dummy58.ca : bigFace ? (pendingBigCa[facingHex] ?? defaultVca(env, facingHex)) : (pendingCa[caFor] ?? (isVehiclePiece(caFor) ? defaultVca(env, facingHex) : undefined));
        const turret = caTurret && isVehiclePiece(caFor);
        const chosen = turret ? (pendingTca[caFor] ?? hull) : hull;
        const what = turret ? t('screen.ca.turret') : isVehiclePiece(caFor) ? t('screen.ca.vehicle') : t('screen.ca.gun');
        const nat = p ? defOf(env, p).nationality : (statics.scenario.sides.find((x) => x.side === placing?.owner)?.nationality ?? '?');
        const controls: HexControl[] = [0, 1, 2, 3, 4, 5].map((spine) => ({
          id: `face-${spine}`,
          hex: facingHex,
          spine,
          glyph: '▲',
          tone: turret ? 'turret' : 'hull',
          active: chosen === spine,
          arc: nat,
          hint: t('screen.ca.spine', { what, spine: spineLabel(env, facingHex, spine) }),
          onClick: () => {
            if (dummy58) {
              setPendingDummies58({ ...pendingDummies58, [facingHex]: { ...dummy58, ca: spine } });
              setCaFor(null);
            } else if (bigFace) {
              setPendingBigCa({ ...pendingBigCa, [facingHex]: spine });
              setCaFor(null);
            } else if (turret) pointTurret(caFor, spine);
            else faceGun(caFor, spine);
          },
        }));
        return { controls, selectedHex: facingHex, highlights, selectedPieces: new Set([caFor]), los: null };
      }
      // A placed roadblock's hexside or pillbox's Covered Arc (full ASL B29.1, B30.1): handles on the map.
      const ringed = fortRingFor !== null ? pendingForts[fortRingFor] : undefined;
      if (ringed && (ringed.kind === 'roadblock' || ringed.kind === 'pillbox')) {
        const idx = fortRingFor!;
        const controls: HexControl[] = [0, 1, 2, 3, 4, 5].map((k) => {
          if (ringed.kind === 'roadblock') {
            const err = counterTerrainIllegal(env, { ...ringed, hexside: k });
            return { id: `rb-${k}`, hex: ringed.hex, angle: hexsideScreenAngle(k, rotation), dist: 0.5, glyph: '▬', tag: t('screen.fort.roadTag'), tone: 'turret' as const, active: ringed.hexside === k, disabled: !!err, hint: err ? plain(err)! : t('screen.fort.roadblockHexside'), onClick: () => { if (!err) { changeFort(idx, { hexside: k }); setFortRingFor(null); } } };
          }
          // Handle `k` sets the arc to hex corner `k` (`FortPlacement.ca`): it is drawn on, and previews, the Gun spine of that hexspine.
          return { id: `pb-${k}`, hex: ringed.hex, spine: arcSpine(k), glyph: '▲', tone: 'hull' as const, active: ringed.ca === k, arc: statics.scenario.sides.find((x) => x.side === placing.owner)?.nationality, hint: t('screen.fort.pillboxCa', { arc: pillboxArcLabel(env, ringed.hex, k) }), onClick: () => { changeFort(idx, { ca: k }); setFortRingFor(null); } };
        });
        return { controls, selectedHex: ringed.hex, highlights, selectedPieces: new Set<PieceId>(), los: null };
      }
      if (pickedFort && fortRule) {
        // Green = where the counter in hand may go (terrain, one per hex, the area; a roadblock needs a road hexside there).
        const area = fortArea(env, placing.owner);
        const probe = (hex: HexId): FortPlacement => ({ ...pickedFort, hex, hidden: !(pickedFort.kind === 'mines' && pickedFort.mines?.known), ...(pickedFort.kind === 'pillbox' ? { ca: 0 } : {}) });
        for (const h of area) {
          const c = probe(h);
          if (c.kind === 'mines' && hipIllegal(env, c)) c.hidden = !c.hidden;
          const ok = c.kind === 'roadblock' ? [0, 1, 2, 3, 4, 5].some((k) => !fortPlaceIllegal(env, placing.owner, [...pendingForts, { ...c, hexside: k }])) : !fortPlaceIllegal(env, placing.owner, [...pendingForts, c]);
          if (ok) highlights.set(h, GREEN);
        }
        return { selectedHex, highlights, selectedPieces: new Set<PieceId>(), los: null, badges: anchorBadges };
      }
      if (picked && isSw(picked)) {
        // Green = hexes holding a placed unit of the weapon's group that may take it there (a Gun not beside a building).
        for (const h of new Set(Object.values(pending))) {
          const holder = swHolderAt(picked, h);
          if (holder && !weaponDropIllegal(env, placing.owner, todo, pending, swAssign, picked, holder)) highlights.set(h, GREEN);
        }
        return { selectedHex, highlights, selectedPieces: selected, los: null, badges: anchorBadges };
      }
      const candidates = picked ? todo.filter((p) => p.id === picked) : todo.filter((p) => !pending[p.id]);
      // Green = where that counter may legally go now (area, per-hex limits, stacking); with none picked up, where
      // some counter may, so a hex already green is not checked again for the next one (S26 has ~760 setup hexes).
      const green = new Set<HexId>();
      for (const p of candidates)
        for (const h of placementHexes(env, p))
          if (!green.has(h) && !placementIllegal(shownEnv, placing.owner, todo, { ...pending, [p.id]: h }, true)) {
            green.add(h);
            highlights.set(h, GREEN);
          }
      // Blue = the map hexes a group with a restricted entry ("on or west of J10") may come onto the board by,
      // so its offboard spot is chosen with the way in in view (an offboard hex can touch a hex it may not enter).
      if (placing.kind === 'offboardSetup')
        for (const p of candidates)
          if (p.tags['entryHexes'])
            for (const h of entryHexesOf(env, p)) if (!highlights.has(h)) highlights.set(h, BLUE);
      // Full ASL: the leaders this setup makes Commissars, exchanged as it is confirmed (ASLRB A25.22).
      if (placing.kind === 'setup' && statics.scenario.ruleset === 'full-asl')
        for (const id of pendingCommissars) {
          const at = pending[id];
          const p = state.pieces[id];
          if (at && p) anchorBadges.push({ hex: hexOfLoc(at), text: t('screen.commissar.onConfirm', { change: p.defId === 'ru.L80' ? '8-0 → 9-0' : '8-1 → 10-0' }) });
        }
      // The selection (a vehicle picked from a pile) is framed, and so is the counter picked up to move.
      return { selectedHex, highlights, selectedPieces: new Set([...selected, ...(picked ? [picked] : [])]), los: null, badges: anchorBadges };
    }
    // A vehicle that has just gone into Motion (SK3) is marked while it may turn. Hull and turret turn by
    // the hexspine ring (from the action wheel) or Q/E and A/D, as for a moving vehicle.
    const controls: HexControl[] = [];
    if (turnable && !turnable.moving) highlights.set(turnable.hex, BLUE);
    if (ring) {
      // One sector per hexspine, the current one brass.
      const nat = state.pieces[ring.piece] ? defOf(env, state.pieces[ring.piece]!).nationality : undefined;
      for (const spine of [0, 1, 2, 3, 4, 5]) {
        const a = ring.action(spine);
        const err = a ? plain(session.check(a)) : null;
        controls.push({
          id: `face-${spine}`,
          hex: ring.hex,
          turretPiece: ring.turret ? ring.piece : undefined,
          spine,
          glyph: '▲',
          tone: 'hull',
          active: ring.current === spine,
          ...(nat ? { arc: nat } : {}),
          disabled: !!err,
          hint: err ?? (a
            ? t(ring.then ? 'screen.ca.ringNoteThen' : 'screen.ca.ringNote', { what: ring.what, spine: spineLabel(env, ring.hex, spine), note: ring.note })
            : t(ring.then ? 'screen.ca.ringAsNowThen' : 'screen.ca.ringAsNow', { what: ring.what, spine: spineLabel(env, ring.hex, spine) })),
          onClick: () => {
            if (ring.then) {
              setRing(ring.then(spine));
              return;
            }
            if (a) runRef.current(a, true);
            setRing(null);
          },
        });
      }
    }
    // Violet = where the side to move may leave the map (an exit VC or SSR); the green steps drawn below win where they meet.
    if (phase === 'MPh' && owner && decision?.kind === 'phase') for (const h of exitHexes(env, owner) ?? []) highlights.set(h, VIOLET);
    if (ms?.hex) highlights.set(ms.hex, BLUE);
    // A Banzai Charge (SK4 8.1.8.6): the target in red, the charging units' hexes in blue (amber once moved this Impulse),
    // the hexes the unit to step next may enter in green. While it is being declared: the ticked units and the target.
    const bz = banzaiState(env);
    const hexOfUnit = (id: PieceId) => {
      const p = state.pieces[id];
      return p?.loc.kind === 'hex' ? p.loc.hex : null;
    };
    if (bz && phase === 'MPh' && owner === bz.side && decision?.kind === 'phase') {
      // A hex is amber only once every Banzai unit in it has made its one step this Impulse.
      for (const u of bz.units) {
        const h = hexOfUnit(u);
        if (h && highlights.get(h) !== BLUE) highlights.set(h, bz.moved.includes(u) ? AMBER : BLUE);
      }
      highlights.set(bz.target, RED);
      const stepper = banzaiUnit && bz.units.includes(banzaiUnit) && !bz.moved.includes(banzaiUnit) ? banzaiUnit : bz.units.find((u) => !bz.moved.includes(u) && banzaiSteps(env, u).length > 0);
      if (stepper) for (const h of banzaiSteps(env, stepper)) highlights.set(h, GREEN);
    } else if (banzaiDraft && phase === 'MPh' && decision?.kind === 'phase') {
      for (const u of banzaiDraft.units) {
        const h = hexOfUnit(u);
        if (h) highlights.set(h, BLUE);
      }
      if (banzaiDraft.target) highlights.set(banzaiDraft.target, RED);
    }
    // Full ASL Human Wave (ASLRB A25.23-A25.233). Drawn up: the ticked units' hexes in blue, the other units that may take
    // part faint, the target in red, each candidate Hex Grain with its HW Direction counter. Under way, for its side: the
    // HW Units still to act in blue (amber once acted), the picked one's Forward Locations green, Side Locations with an
    // enemy amber, a red ring on those A25.233 forces it into. Every viewer sees the HW Direction counter.
    const hwOutlines: { hex: HexId; color: number }[] = [];
    let hwGrainsShown: HwGrainLine[] = [];
    const hwNow = fullAslRules ? humanWaveState(env) : undefined;
    if (hwDraft && owner && phase === 'MPh' && decision?.kind === 'phase') {
      for (const c of hwEligible(env, owner)) if (c.why === null && !highlights.has(c.hex)) highlights.set(c.hex, VIOLET);
      for (const u of hwDraft.units) {
        const h = hexOfUnit(u);
        if (h) highlights.set(h, BLUE);
      }
      if (hwDraft.target) {
        highlights.set(hexOfLoc(hwDraft.target), RED);
        hwGrainsShown = hwDraftView(env, owner, hwDraft).drawings;
      }
    } else if (hwNow) {
      const marks = hwGrainDrawings(env, hwNow.side, hwNow.target, [hwNow.grain], hwNow.grain);
      hwGrainsShown = marks;
      if (owner === hwNow.side && phase === 'MPh' && decision?.kind === 'phase' && !hwNow.dff) {
        // The picked unit's lit Locations over the HW hexes, a ring through any stack there (ASLRB A25.2311, A25.233).
        const marks = hwMarks(env, hwStepper(env, hwUnit));
        const TONE = { acted: AMBER, toAct: BLUE, target: RED, forward: GREEN, side: AMBER, forced: RED } as const;
        for (const [h, tone] of marks.tones) highlights.set(h, TONE[tone]);
        for (const r of marks.rings) hwOutlines.push({ hex: r.hex, color: TONE[r.tone] });
      }
    }
    // The moving stack's MF/MP left, on the map beside it for every player and watcher (not under an open facing ring).
    const badges: HexBadge[] = [];
    // Off-board artillery (SSR): the target of a mission on its way; where the last salvo landed, its drift and blast.
    const arrows: { from: HexId; to: HexId }[] = [];
    // Full ASL: this seat's Set DC in the selected or hovered hex: a line to its detonator with the range (ASLRB A23.7), whoever
    // is to act. The other side's view has no detonator in its record, so it sees none.
    if (fullAslRules)
      for (const l of detonatorLines(shownEnv, session.mySide ?? owner, [selectedHex, detHoverHex])) {
        arrows.push({ from: l.from, to: l.to });
        badges.push({ hex: l.to, text: t('screen.setDc.detonatorLine', { hex: hexLabel(l.from), range: l.range }) });
      }
    for (const o of obaShown) {
      const m = o.missions!;
      if (m.pending) {
        highlights.set(m.pending.target, AMBER);
        badges.push({ hex: m.pending.target, text: t('screen.oba.pending', { mission: m.label }) });
      }
      if (o.impact) {
        for (const h of o.impact.hexes) highlights.set(h, RED);
        if (o.impact.landing && o.impact.landing !== o.impact.target) arrows.push({ from: o.impact.target, to: o.impact.landing });
        badges.push({ hex: o.impact.target, text: o.impact.distance ? t('screen.oba.drifted', { mission: m.label, distance: o.impact.distance }) : t('screen.oba.onTarget', { mission: m.label }) });
      }
    }
    // Full ASL Fire Lanes (ASLRB A9.22): each lane in place, for both sides, and the placement under the pointer (or chosen) in
    // the `fireLane` step: drawn by the board as a ribbon with its FP chips, gaps and counter.
    let fireLanes = laneDrawings(shownEnv);
    // Full ASL: two or more lanes in the Location the moving stack entered (ASLRB A9.222): their owner clicks the lit lanes on
    // the map in the order they attack (each handle points back along its lane); the other seat sees who is choosing. The
    // banner stands under the hex: the moving stack's MF badge holds the spot above it.
    if (decision?.kind === FIRE_LANE_ORDER_DECISION) {
      const loc = String(decision.data?.['loc'] ?? '');
      const lanes = (decision.data?.['lanes'] as string[] | undefined) ?? [];
      fireLanes = orderDrawings(shownEnv, lanes);
      if (owner === decision.owner) {
        const short = (id: PieceId) => pieceLabel(env, state.pieces[id]).replace(/^\S+ /, '');
        for (const h of orderHandles(env, loc, lanes, rotation, short, hexLabel)) {
          controls.push({ id: `fl-next-${h.lane}`, hex: hexOfLoc(loc), angle: h.angle, dist: 0.8, glyph: h.lane, tone: 'turret', tag: 'NEXT', hint: h.hint, onClick: () => run({ type: 'fireLane.next', lane: h.lane }) });
        }
        badges.push({ hex: hexOfLoc(loc), text: `Fire Lanes ${lanes.join(' and ')}: click the one to attack next (A9.222)`, below: true });
      } else badges.push({ hex: hexOfLoc(loc), text: `Fire Lanes: ${sideNameOf(env, decision.owner)} choosing the order`, below: true });
    }
    if (lanePlacing) {
      // The `fireLane` step: every grain the counter may go along, faint, its hexes ringed; the one under the pointer (else the
      // one chosen) in full; with a chosen one, Place beyond its counter and, on an Alternate Hex Grain, Left and Right.
      fireLanes.push(...laneGrainHints(env));
      const shownPlace = laneHovered ?? laneChosen;
      if (shownPlace) fireLanes.push(previewDrawing(shownPlace, nextLaneId(env)));
      const here = laneChosen ? placementsAt(lanePlaces, laneChosen.to) : [];
      // The handles keep off hexes holding counters where they can.
      const stacked = new Set(Object.values(shown.pieces).flatMap((p) => (p.loc.kind === 'hex' ? [hexOfLoc(p.loc.hex)] : [])));
      const handles = laneChosen ? placementHandles(env, here, rotation, (h) => stacked.has(h)) : null;
      if (laneChosen && handles) {
        const mg = String(decision?.data?.['mg'] ?? '');
        const chips = laneChosen.chips.map((c) => t('screen.lane.chip', { fp: c.fp, hex: hexLabel(c.hex) })).join(', ');
        const fpText = laneChosen.gaps.length ? t('screen.lane.chipsGaps', { chips, gaps: laneChosen.gaps.map(hexLabel).join(', ') }) : chips;
        controls.push({ id: 'fl-place', hex: laneChosen.to, angle: handles.place, dist: 1.0, glyph: '✓', tone: 'turret', tag: t('screen.mapHandle.place'), active: true, hint: t('screen.lane.placeHint', { lane: nextLaneId(env), fp: fpText }), onClick: () => { setLaneSel(null); run({ type: 'fireLane.place', mg, grain: laneChosen.grain, to: laneChosen.to }); } });
        for (const sd of handles.sides) {
          controls.push({ id: `fl-${sd.grain}`, hex: laneChosen.to, angle: sd.angle, dist: 0.9, glyph: sd.grain === 'alt-left' ? t('screen.lane.leftGlyph') : t('screen.lane.rightGlyph'), tone: 'hull', tag: sd.grain === 'alt-left' ? t('screen.lane.leftTag') : t('screen.lane.rightTag'), active: laneChosen.grain === sd.grain, hint: sd.grain === 'alt-left' ? t('screen.lane.leftHint') : t('screen.lane.rightHint'), onClick: () => setLaneSel({ to: laneChosen.to, side: sd.grain }) });
        }
      }
    }
    // Full ASL Field of Fire (ASLRB A9.21): the board draws the fixed arc as a wedge; its MG's hex says whose it is.
    for (const f of mgFieldsOfFire(shown, statics)) badges.push({ hex: f.hex, text: t('screen.lane.fieldOfFire', { mg: pieceLabel(shownEnv, shown.pieces[f.weapon]).replace(/^\S+ /, '') }) });
    const movingAt = ms?.hex ?? ms?.off ?? null;
    if (ms && movingAt && ring?.hex !== movingAt) {
      // Another side's moving stack as the viewer's view holds it: a concealed stack's allowance is not his to know (A12.16).
      const ms = (viewer !== null && viewer !== state.attacker ? moveState(shownEnv) : null) ?? previewMs!;
      const units = ms.units.filter((u) => state.pieces[u]);
      const badgeBase = moveBadgeText(ms, units);
      if (badgeBase) {
        let text = badgeBase;
        if (ms.bypass) text = t('screen.moveBadge.bypass', { badge: text });
        if (assaultMoving(ms)) text = t('screen.moveBadge.assault', { badge: text });
        // Smoke grenades: once per unit per MPh (SK1 3.3), so the stack says who has thrown already.
        const smokers = units.filter((u) => env.query('unit.smoke', { unit: u }, 0) > 0);
        const tried = smokers.filter((u) => ms.smokeTriedBy?.includes(u)).length;
        if (!ms.vehicle && roadBonusEarned(ms)) text = t('screen.moveBadge.road', { badge: text });
        if (tried > 0) text = tried === smokers.length ? t('screen.moveBadge.smokeTried', { badge: text }) : t('screen.moveBadge.smokeTriedSome', { badge: text, tried, of: smokers.length });
        badges.push({ hex: movingAt, text, ...(ms.bypass ? { at: cornerAt(ms.bypass.hex, ms.bypass.at) } : {}) });
      }
    }
    if (routing) highlights.set(hexOfId(state, routing.unit) as HexId, BLUE);
    // Full ASL: where the unit being withdrawn may go, faint; a building level by a handle on its hex (ASLRB A11.21).
    if (ccPick && ccMarks) {
      highlights.set(hexOfId(state, ccPick.unit) as HexId, BLUE);
      for (const m of ccMarks.values()) {
        if (m.ground) highlights.set(m.hex, TEAL_FAINT);
        badges.push({ hex: m.hex, text: m.text });
        m.levels.forEach((l, i) =>
          controls.push({
            id: `cc-wd-${l.to}`,
            hex: m.hex,
            angle: 225 + i * 35,
            dist: 0.72,
            glyph: '▲',
            tone: 'turret',
            tag: t(l.cx ? 'screen.ccWithdraw.tagCx' : 'screen.ccWithdraw.tag', { level: l.level }),
            hint: t(l.cx ? 'screen.ccWithdraw.hintCx' : 'screen.ccWithdraw.hint', { level: l.level, hex: hexLabel(m.hex) }),
            onClick: () => ccWithdrawTo(l.to),
          }),
        );
      }
    }
    // Full ASL: a surrender (ASLRB A20.21): the stack ringed, each unit that may receive it lit faintly; a click takes it.
    if (surrender) {
      highlights.set(surrender.hex, BLUE);
      badges.push({ hex: surrender.hex, text: surrender.units.length > 1 ? t('screen.surrender.badgeMany') : t('screen.surrender.badge') });
      for (const r of surrender.receivers) {
        if (r.hex === surrender.hex) continue;
        highlights.set(r.hex, TEAL_FAINT);
        badges.push({ hex: r.hex, text: r.fit.length ? t('screen.surrender.takePrisoner', { room: r.room }) : t('screen.surrender.noRoom') });
      }
    }
    // Full ASL Battle Hardening (ASLRB A15.3 "can be refused"): the unit asked about it ringed; accept or refuse on its wheel.
    const harden = hardenMark(env, decision, owner ?? null) ?? keepMark(env, decision, owner ?? null);
    if (harden) {
      highlights.set(harden.hex, BLUE);
      badges.push({ hex: harden.hex, text: harden.text });
    }
    // Full ASL: the berserk charge's equidistant targets (ASLRB A15.43): each lit faintly; a click picks it.
    if (chargePick)
      for (const t of chargePick.targets) {
        highlights.set(t.hex, CHARGE_FAINT);
        badges.push({ hex: t.hex, text: t.text });
      }
    // Full ASL: the captor's choice of Guard and the owner's choice of counter (ASLRB A20.5, A20.551): the stack lit.
    for (const m of choiceMarks(env, decision, owner ?? null)) {
      highlights.set(m.hex, TEAL_FAINT);
      badges.push({ hex: m.hex, text: m.text });
    }
    // Where the rout may end (teal, the next steps drawn below win where they meet), each tagged on the map.
    // Full ASL: the destinations to designate, faint with their MF; a building level is a handle on its hex (ASLRB A10.51).
    if (routChoosing) {
      for (const m of routChoosing.marks.values()) {
        highlights.set(m.hex, TEAL_FAINT);
        badges.push({ hex: m.hex, text: m.text });
        m.levels.forEach((l, i) =>
          controls.push({
            id: `rout-dest-${l.to}`,
            hex: m.hex,
            angle: 225 + i * 35,
            dist: 0.72,
            glyph: '▲',
            tone: 'turret',
            tag: t('screen.routMap.levelTag', { level: l.level, mf: l.mf }),
            hint: t('screen.routMap.levelHint', { level: l.level, hex: hexLabel(m.hex), mf: l.mf }),
            onClick: () => designateRout(routChoosing.unit, l.to),
          }),
        );
      }
      if (routPreviewShown) {
        arrows.push(...routPreviewShown.arrows);
        for (const h of routPreviewShown.interdiction) badges.push({ hex: h, text: t('screen.routMap.interdiction') });
      }
    } else
      for (const h of routShown?.ends ?? []) {
        if (h === hexOfId(state, routShown!.unit)) continue;
        highlights.set(h, TEAL);
        const dest = routing?.dest && hexOfLoc(routing.dest) === h ? routing.dest : null;
        badges.push({ hex: h, text: dest ? (levelOfLoc(dest) ? t('screen.routMap.destinationLevel', { level: levelOfLoc(dest) }) : t('screen.routMap.destination')) : routShown!.viaMines.has(h) ? t('screen.routMap.endViaMines') : t('screen.routMap.end') });
      }
    // Full ASL: the stairs of the routing unit's own hex, a handle on it while they are a legal step (ASLRB B23.4, A10.51).
    const stairsUnit = routing?.unit ?? (selected.size ? [...selected][0] : undefined);
    const stairsAt = stairsUnit ? hexOfId(state, stairsUnit) : null;
    if (phase === 'RtPh' && stairsUnit && stairsAt && !routChoosing)
      for (const a of legal.filter((x) => x.type === 'rout.step' && x['unit'] === stairsUnit && !!x['lowCrawl'] === (lowCrawl && !routing) && !x['beneath'] && hexOfLoc(x['to'] as string) === stairsAt && !isPillboxLoc(x['to'] as string) && !isCaveLoc(x['to'] as string))) {
        const lv = levelOfLoc(a['to'] as string);
        const from = levelOfLoc(locOf(state, state.pieces[stairsUnit]!) ?? '');
        controls.push({ id: `rout-stairs-${a['to']}`, hex: stairsAt, angle: lv > from ? 135 : 225, dist: 0.72, glyph: lv > from ? '▲' : '▼', tone: 'hull', tag: lv > from ? t('screen.routMap.upTag', { level: lv }) : lv ? t('screen.routMap.downTag', { level: lv }) : t('screen.routMap.downGround'), hint: lv > from ? t(a['lowCrawl'] ? 'screen.routMap.upCrawl' : 'screen.routMap.up', { hex: hexLabel(stairsAt) }) : t(a['lowCrawl'] ? 'screen.routMap.downCrawl' : 'screen.routMap.down', { hex: hexLabel(stairsAt) }), onClick: () => run(a, true) });
      }
    if (phase === 'RtPh' && selected.size === 0 && !routing) {
      for (const r of routs) if (r.must && !r.done) highlights.set(hexOfId(state, r.unit) as HexId, RED);
    }
    // Choosing a Smoke target: only the hexes the grenades can go into (amber) are lit, not the steps, so a
    // click meant as a move is not taken for a throw.
    const smokeAt = mode === 'smoke' && ms?.hex ? smokeThrower() : null;
    if (smokeAt && ms?.hex)
      for (const h of [ms.hex, ...statics.map.neighbors(ms.hex)]) if (!session.check({ type: 'move.smoke', throws: [...smokePlan, { unit: smokeAt, target: h }] })) highlights.set(h, AMBER);
    if (mode === 'smoke') for (const p of smokePlan) badges.push({ hex: p.target, text: `smoke: ${pieceLabel(env, state.pieces[p.unit]).replace(/^\S+ /, '')}` });
    // Choosing a DC target: the adjacent hexes the DC may be placed in (amber), enemy-held ones included (SK4 4.3), and
    // not the steps, as for Smoke.
    if (mode === 'dc') for (const h of dcTargets().hexes) highlights.set(h, AMBER);
    // Full ASL Dash (ASLRB A4.63): the end hexes it may be declared to, with the two-hex cost; once an end hex two road
    // hexes lead to is chosen, those road hexes, each with its own cost, and the other end hexes to change the choice.
    if (ms?.dash && !ms.dash.void && ms.hex === ms.dash.road) badges.push({ hex: ms.hex as HexId, text: t('screen.dash.dashing', { hex: hexLabel(ms.dash.to) }) });
    if (mode === 'dash' && ms?.hex) {
      const ends = dashEndHexes(dashTargets(env));
      const roads = new Set(ends.find((e) => e.to === dashTo)?.routes.map((r) => r.road) ?? []);
      for (const e of ends) {
        if (e.to === dashTo) {
          highlights.set(e.to as HexId, BLUE);
          badges.push({ hex: e.to as HexId, text: t('screen.dash.to', { hex: hexLabel(e.to) }) });
          for (const r of e.routes) {
            highlights.set(r.road as HexId, AMBER);
            badges.push({ hex: r.road as HexId, text: r.via });
          }
        } else if (!roads.has(e.to)) {
          highlights.set(e.to as HexId, AMBER);
          badges.push({ hex: e.to as HexId, text: e.badge });
        }
      }
    }
    // Full ASL Infantry OVR (ASLRB A4.151): the hexes the ATTACKER may put the slipping SMC in.
    if (decision?.kind === OVR_PLACE && decision.owner === owner) for (const h of (decision.data?.['hexes'] as string[] | undefined) ?? []) highlights.set(h as HexId, AMBER);
    if (decision?.kind === SEWER_LOST_DECISION && decision.owner === owner) for (const h of (decision.data?.['destinations'] as HexId[] | undefined) ?? []) highlights.set(h, AMBER);
    for (const a of legal) {
      // Full ASL: the stairs of the stack's own hex are a wheel entry, not a green hex (ASLRB B23.4).
      // A Bypass is a corner handle, not a green hex; the obstacle a stack in Bypass may enter is green (full ASL).
      if ((a.type === 'move.step' || a.type === 'move.manhandle') && mode !== 'smoke' && mode !== 'dc' && mode !== 'dash' && !a['bypass'] && (hexOfLoc(a['to'] as string) !== ms?.hex || (ms?.bypass && a['to'] === ms.bypass.hex))) highlights.set(hexOfLoc(a['to'] as string), GREEN);
      // Full ASL Voluntary Break (ASLRB A10.41): every hex holding a unit that may break now.
      if (a.type === 'rout.volBreak') {
        const h = hexOfId(state, a['unit'] as string);
        if (h) highlights.set(h, AMBER);
      }
      // Rally Phase: every hex holding a broken unit that may attempt to rally right now.
      if (a.type === 'rally.selfRally' || a.type === 'rally.rally') {
        const h = hexOfId(state, a['unit'] as string);
        if (h) highlights.set(h, AMBER);
      }
      // Rout: the hexes the unit on its way (or the selected broken units) may step into next.
      if (a.type === 'rout.step' && (routing ? a['unit'] === routing.unit : selected.has(a['unit'] as string))) {
        if (!!a['lowCrawl'] === (lowCrawl && !routing) && hexOfLoc(a['to'] as string) !== hexOfId(state, a['unit'] as string)) highlights.set(hexOfLoc(a['to'] as string), AMBER);
      }
      if (a.type === 'advance') {
        const units = a['units'] as PieceId[];
        if (units.some((u) => selected.has(u)) && hexOfLoc(a['to'] as string) !== hexOfId(state, units[0]!)) highlights.set(hexOfLoc(a['to'] as string), GREEN);
      }
      // Close Combat order: every hex still to be fought.
      if (a.type === 'cc.chooseHex') highlights.set(a['hex'] as HexId, RED);
    }
    // Full ASL: an advance whose cost overstacking raises, or that makes a unit CX, says so on its hex (ASLRB A5.11, A4.72).
    if (fullAslRules && phase === 'APh' && decision?.kind === 'phase' && selected.size > 0) {
      const sel = [...selected].filter((u) => state.pieces[u]?.side === state.attacker);
      const tos = new Set(legal.filter((a) => a.type === 'advance' && (a['units'] as PieceId[]).some((u) => selected.has(u)) && !a['beneath']).map((a) => a['to'] as string));
      for (const to of tos) {
        if (!sel.length || hexOfLoc(to) === hexOfId(state, sel[0]!)) continue;
        const note = advanceNote(env, sel, to);
        if (note) badges.push({ hex: hexOfLoc(to), text: note });
      }
    }
    // Full ASL: every overstacked Location wears its attack penalty (ASLRB A5.12), for every viewer as far as each knows.
    if (fullAslRules)
      for (const b of overstackBadges(shownEnv, owner ?? null)) {
        const same = badges.find((x) => x.hex === b.hex && !x.at);
        if (same) same.text = `${same.text} · ${b.text}`;
        else badges.push({ hex: b.hex, text: b.text });
      }
    if (target) highlights.set(hexOfLoc(target), RED);
    // Full ASL Spraying Fire: both Locations of the attack previewed (ASLRB A9.5).
    if (target && sprayWith) highlights.set(hexOfLoc(sprayWith), RED);
    const declaredMarkers = new Map<string, string>();
    if (declared) for (const id of selected) {
      const m = declMarkerOf(id);
      if (m) declaredMarkers.set(id, m);
    }
    const declaredFire = declaredMarkers.size ? { units: declaredMarkers } : undefined;
    // Movement / Advance Phase: units that have finished their move (or advanced) are drawn
    // dimmed, so the stacks still free to act stand out (there is no counter for this in SK1).
    const spent = new Set<PieceId>();
    const doneTag = phase === 'MPh' ? 'moved' : phase === 'APh' ? 'advanced' : null;
    if (doneTag)
      for (const p of Object.values(state.pieces))
        if (p.side === state.attacker && p.tags[doneTag] && !ms?.units.includes(p.id)) spent.add(p.id);
    // No LOS thread before the shot: the thread is only stretched once fire is declared (SK1 3.2),
    // and the tracer effect then shows where it ran.
    const los = null;
    const ghost = new Set(Object.keys(theirDraft));
    // A stack that came along the road into a Woods-Road or Orchard-Road hex is out on the road, for both players to see
    // (SK1/SK4 1.1.1).
    const onRoad = ms?.viaRoad && ms.hex && (isWoodsRoad(env, ms.hex) || isOrchardRoad(env, ms.hex)) ? new Set<PieceId>(ms.units) : null;
    const smokeTried = ms?.smokeTriedBy?.length ? new Set<PieceId>(ms.smokeTriedBy.filter((u) => ms.units.includes(u))) : null;
    // The weapons they carry wear it too, so the tag shows whichever counter tops the pile.
    const amUnits = ms && assaultMoving(ms) ? new Set<PieceId>([...ms.units, ...Object.values(state.pieces).filter((p) => p.loc.kind === 'held' && ms.units.includes(p.loc.by)).map((p) => p.id)]) : null;
    // Full ASL Bypass: the stack on its corner with its path, the costs of what it may do next,
    // the corners it may bypass to, and the points a defender's fire may be traced to.
    const inBypass = ms?.bypass ? new Set<PieceId>([...ms.units, ...Object.keys(ms.stoppedBypass ?? {})]) : null;
    const bypass = ms?.bypass && inBypass ? { hex: ms.bypass.hex, sides: ms.bypass.sides, at: ms.bypass.at, from: ms.from ?? null, units: inBypass } : null;
    if (ms?.bypass && decision?.kind === 'phase' && phase === 'MPh') {
      for (const a of legal) {
        if (a.type !== 'move.step' || a['bypass']) continue;
        const to = a['to'] as string;
        const c = env.query('move.stepCost', { ms, to }, 0);
        badges.push({ hex: hexOfLoc(to), text: to === ms.bypass.hex ? `enter · ${c} MF` : `${c} MF` });
      }
    }
    controls.push(...bypassControls);
    // Full ASL Snap Shot (ASLRB A8.15): while one is previewed, and while its result is shown, the stack is drawn back on the
    // hexside it crossed, where the shot is traced; otherwise nothing of it is on the map.
    const snapPreview = snapAim && target && ms && decision?.kind === 'firstFire' && target === moveLoc(ms) ? snapAt(target) : null;
    const snap = snapShown ? { hex: snapShown.hex, from: snapShown.from, units: new Set<PieceId>(snapShown.units) } : snapPreview && ms ? { hex: snapPreview[0], from: snapPreview[1], units: new Set<PieceId>(firstFireTargets(env, ms)) } : null;
    // Full ASL: the hexes searched or Mopped Up this phase keep a dashed outline and a chip of what they showed (A12.152).
    for (const m of searchMarks) if (m.chip) badges.push({ hex: m.hex, text: m.chip });
    const outlinesAll = [...searchMarks.map((m) => ({ hex: m.hex, color: 0x4fd6d0 })), ...hwOutlines];
    return { controls, badges, ...(outlinesAll.length ? { outlines: outlinesAll } : {}), ...(hwGrainsShown.length ? { hwGrains: hwGrainsShown } : {}), ...(arrows.length ? { arrows } : {}), selectedHex, highlights, selectedPieces: selected, los, ...(declaredFire ? { declaredFire } : {}), ...(spent.size ? { spent } : {}), ...(ghost.size ? { ghost } : {}), ...(onRoad ? { onRoad } : {}), ...(smokeTried?.size ? { smokeTried } : {}), ...(amUnits?.size ? { assaultMoving: amUnits } : {}), ...(bypass ? { bypass, inBypass: inBypass! } : {}), ...(snap ? { snap } : {}), ...(fireLanes.length ? { fireLanes } : {}) };
  }, [sniperUi, sniperChoice, previewMs, declared, directors, leaveOut, mopWith, molPick, dcPick, setDcDraft, setDcHand, setDcDetFor, setDcRule, setDcLocked, searchMarks, resolving, czWin, czAsk, czLeft, czTimeUp, czOnline?.held, czHeld, snapAim, sprayWith, lanePlacing, laneHovered, laneChosen, lanePlaces, rotation, snapShown, ms, legal, selected, lowCrawl, target, selectedHex, isFireDecision, state, env, placing, picked, pending, todo, phase, routs, routing, routShown, routChoosing, routPreviewShown, ccPick, ccMarks, surrender, chargePick, theirDraft, fortifying, fortifiable, fortPicks, ssrMarks, caFor, caTurret, pendingCa, pendingTca, pendingDummies58, pendingBig, pendingBigCa, swHexes, ring, owner, decision, session, turnable, mode, anchors, obaShown, banzaiDraft, banzaiUnit, hwDraft, hwUnit, pendingCommissars, bypassControls, smokePlan, smokeNext, dashTo, shownEnv, detHoverHex]);

  // ------------------------------------------------------------------ board clicks
  const onHexClick = (hex: HexId, e: { shift: boolean; ctrl: boolean; at: MapPoint; screen?: { x: number; y: number } }) => {
    // A thrower being chosen (ASLRB A22.611): a click off the handles puts them away.
    if (molPick && !e.ctrl) {
      setMolPick(null);
      return;
    }
    // A DC thrower, setter or leader being chosen (ASLRB A23.6, A23.7): likewise.
    if (dcPick && !e.ctrl) {
      setDcPick(null);
      return;
    }
    // Full ASL: a lit Location of the withdrawal being placed (ASLRB A11.21): a click withdraws there.
    if (ccPick && ccMarks) {
      const to = withdrawClick(ccMarks, hex);
      if (to) {
        ccWithdrawTo(to);
        return;
      }
    }
    // Full ASL: a lit unit that may receive the surrender (ASLRB A20.21): a click takes the stack to it.
    if (surrender && hex !== surrender.hex) {
      const a = surrenderClick(surrender, hex);
      if (a) {
        run(a);
        return;
      }
    }
    setError(null);
    peekDismiss();
    if (e.ctrl) {
      pingHex(hex, e.at);
      return;
    }
    const took = ss?.onHexClick(hex, e);
    if (took === 'ping') pingHex(hex, e.at);
    if (took) return;
    if (!owner) {
      // Not this seat's decision: a click still selects a hex holding its own Set DC, to show the detonator's line (A23.7).
      if (fullAslRules && ownSetDcAt(shownEnv, session.mySide, hex)) setSelectedHex(hex);
      return;
    }
    // Full ASL Sniper Alternate Target (ASLRB A14.21): a click on a green hex chooses it.
    if (sniperChoice?.mine && sniperChoice.step === 'hex') {
      if (sniperChoice.lit.includes(hex)) run({ type: 'sniper.choose', choice: hex });
      else setError(t('screen.sniper.chooseGreenTied'));
      return;
    }
    // Full ASL Sniper placement (ASLRB A14.2): a click on a green hex chooses it; elsewhere the engine says why not.
    if (sniperUi?.mine && decision) {
      if (sniperUi.lit.includes(hex)) setSniperSel({ id: decision.id, hex });
      else setError(sniperPlaceIllegal(env, decision.owner, hex) ?? t('screen.sniper.chooseGreen'));
      return;
    }
    // Full ASL Fire Lane: a click on a hex the counter may go in chooses that placement (ASLRB A9.22); elsewhere lets it go.
    if (lanePlacing) {
      setLaneSel(lanePlaces.some((p) => p.to === hex) ? { to: hex, side: laneSel?.to === hex ? laneSel.side : 'alt-left' } : null);
      return;
    }
    // Scatter setup / entry groups (SSR): a click picks a rendezvous or entry hex.
    if (scatterUi.onHexClick(hex) || entryUi.onHexClick(hex) || stretchUi.onHexClick(hex)) return;
    // Full ASL: a lit charge target picks it (ASLRB A15.43); only the steps toward it are legal then.
    if (chargePick) {
      const a = chargeTargetClick(chargePick, hex);
      if (a) {
        run(a, true);
        return;
      }
    }
    // Full ASL Infantry OVR: the ATTACKER puts the slipping SMC in one of the amber hexes (ASLRB A4.151).
    if (decision?.kind === OVR_PLACE && decision.owner === owner) {
      const put = legal.find((a) => a.type === 'ovr.place' && a['hex'] === hex);
      if (put) run(put);
      else setError(t('screen.ovr.placeSmc'));
      return;
    }
    // Full ASL Sewer Movement (ASLRB B8.41): DEFENDER places a Lost sewer stack in one of the amber Sewer Locations.
    if (decision?.kind === SEWER_LOST_DECISION && decision.owner === owner) {
      const put = legal.find((a) => a.type === 'sewer.placeLost' && a['to'] === hex);
      if (put) run(put);
      else setError('Choose one of the amber destination Sewer Locations (ASLRB B8.41)');
      return;
    }
    // A scattered acquired stack: clicking one of the amber hexes keeps the Acquired counter there (SK4 6.10).
    if (decision?.kind === ACQ_CHOICE_DECISION) {
      const keep = legal.find((a) => a.type === 'acq.choose' && a['hex'] === hex);
      if (keep) run(keep);
      else setSelectedHex(hex);
      return;
    }
    // Fortified buildings (SSR): click a building in the setup area to fortify it, again to undo.
    if (fortifying) {
      toggleFortify(hex);
      return;
    }
    // A facing ring's sectors are clicked on the map; a click on a hex instead puts it away
    // (and, elsewhere than its hex, goes on to do what it would have).
    if (ring) {
      setRing(null);
      if (hex === ring.hex) return;
    }
    // Setup: place the picked counter, or pick a placed one back up.
    if (placing) {
      // Facing handles are clicked on the map; a click on a hex instead puts them away
      // (and, elsewhere than the faced hex, goes on to do what it would have).
      if (caFor) {
        setCaFor(null);
        if (hex === facingHexOf(caFor)) return;
      }
      if (fortRingFor !== null) {
        const at = pendingForts[fortRingFor]?.hex;
        setFortRingFor(null);
        if (hex === at) return;
      }
      // The Known belt tool (B28.46): the first hex, then the second; off a Hex Grain the tray asks which zigzag.
      if (beltTool) {
        if (!beltTool.from || beltTool.to) setBeltTool({ from: hex });
        else if (hex === beltTool.from) setBeltTool({});
        else if (beltHexes(env, { from: beltTool.from, to: hex, grain: 'hex' })) layBelt(beltTool.from, hex, 'hex');
        else if (beltHexes(env, { from: beltTool.from, to: hex, grain: 'alt-left' })) setBeltTool({ from: beltTool.from, to: hex });
        else setError(t('screen.fort.beltNotGrain', { from: hexLabel(beltTool.from), to: hexLabel(hex) }));
        return;
      }
      // A Set DC in hand goes down in this hex's ground Location (full ASL A23.7); its detonator is chosen next, by handles.
      if (setDcHand && setDcRule && !setDcLocked) {
        const next = [...setDcDraft.filter((x) => x.dc !== setDcHand), { dc: setDcHand, loc: hex, detonator: '', ...(setDcRule.hidden ? { hidden: true } : {}) }];
        // The detonator comes next (any Infantry unit of the side, placed or not): the Location is checked with a stand-in one.
        const det = provisionalDetonator(env, placing.owner, setDcDetonators().map((d) => d.unit)) ?? '';
        const err = setDcPlaceIllegal(env, placing.owner, next.map((x) => ({ ...x, detonator: x.detonator || det })));
        setError(plain(err));
        if (err) return;
        setSetDcDraft(next);
        setSetDcHand(null);
        setSetDcDetFor(next.length - 1);
        return;
      }
      if (setDcDetFor !== null) {
        setSetDcDetFor(null);
        return;
      }
      // A fortification counter in hand goes down here (full ASL).
      if (pickedFort) {
        placeFort(pickedFort, hex);
        return;
      }
      if (picked) {
        // Clicking the picked counter's own hex picks the next counter there, then none.
        if (trayPending[picked] === hex) {
          const order = pickOrderAt(hex);
          setPicked(order[order.indexOf(picked) + 1] ?? null);
        } else place(picked, hex);
        return;
      }
      // Pick up a placed counter (it stays put until dropped elsewhere).
      const top = placedAt(hex);
      if (top) {
        setPicked(top);
        return;
      }
      setSelectedHex(hex);
      return;
    }
    // Full ASL: a Human Wave being drawn up (ASLRB A25.23, A25.231): a HW Direction counter picks its grain, an enemy hex is
    // its target (its LOS checked now), one of the side's hexes ticks or unticks its units.
    if (decision?.kind === 'phase' && phase === 'MPh' && hwDraft && owner) {
      const g = hwDraftView(env, owner, hwDraft).drawings.find((d) => d.marker === hex);
      if (g) {
        setHwDraft({ ...hwDraft, grain: g.grain });
        setError(null);
        return;
      }
      const target = hwTargetAt(env, owner, hex);
      if (target) {
        const next = { ...hwDraft, target, grain: null };
        setHwDraft(next);
        const v = hwDraftView(env, owner, next);
        setError(v.grains.length ? null : v.why);
        return;
      }
      const r = toggleHwHex(env, owner, hwDraft, hex);
      if (r && 'draft' in r) setHwDraft(r.draft);
      else setError(r?.error ?? t('screen.hw.clickHelp'));
      return;
    }
    // A Human Wave under way: a lit Location moves the HW Unit picked; a hex of HW Units still to act picks one (A25.232).
    const hwSt = humanWaveState(env);
    if (decision?.kind === 'phase' && phase === 'MPh' && hwSt && !hwSt.dff && owner === hwSt.side) {
      const r = hwClickAt(env, hwUnit, hex);
      if (r && 'action' in r) {
        setHwUnit(null);
        run(r.action, true);
        return;
      }
      if (r && 'pick' in r) {
        setHwUnit(r.pick);
        setSelectedHex(hex);
        return;
      }
      if (r) {
        setError('error' in r ? r.error : t('screen.hw.severalLocations'));
        return;
      }
    }
    // Movement: click a highlighted hex to step / place smoke / place DC.
    // A Banzai Charge being declared: the clicked enemy hex is its target.
    if (decision?.kind === 'phase' && phase === 'MPh' && banzaiDraft && owner) {
      if (unitsHereOf(hex).some((p) => p.side !== owner)) setBanzaiDraft({ ...banzaiDraft, target: hex });
      else {
        // One of our own hexes: tick (or untick) the units there that may charge.
        const r = toggleBanzaiHex(env, owner, banzaiDraft, hex);
        if (r && 'draft' in r) setBanzaiDraft(r.draft);
        else setError(r?.error ?? t('screen.banzai.clickHelp'));
      }
      return;
    }
    // A charge under way: a green hex moves the unit to step; a Banzai hex picks which unit steps next.
    const bzClick = banzaiState(env);
    if (decision?.kind === 'phase' && phase === 'MPh' && bzClick && owner === bzClick.side) {
      const stepper = banzaiUnit && bzClick.units.includes(banzaiUnit) && !bzClick.moved.includes(banzaiUnit) ? banzaiUnit : bzClick.units.find((u) => !bzClick.moved.includes(u) && banzaiSteps(env, u).length > 0);
      if (stepper && banzaiSteps(env, stepper).includes(hex)) {
        setBanzaiUnit(null);
        run({ type: 'banzai.step', unit: stepper, to: hex }, true);
        return;
      }
      const here = bzClick.units.filter((u) => state.pieces[u]?.loc.kind === 'hex' && (state.pieces[u]!.loc as { hex?: string }).hex === hex && !bzClick.moved.includes(u));
      if (here.length) {
        setBanzaiUnit(here[0]!);
        setSelectedHex(hex);
        return;
      }
      // A hex next to the stepping unit that it may not enter: say which rule refuses it (MF left, a hex left, ...).
      const from = stepper ? state.pieces[stepper]?.loc : undefined;
      if (stepper && from?.kind === 'hex' && statics.map.neighbors(from.hex).includes(hex)) {
        setError(plain(banzaiStepRefusal(env, stepper, hex)));
        return;
      }
    }
    if (decision?.kind === 'phase' && phase === 'MPh' && ms) {
      // A vehicle lined up for Bounding First Fire shoots at the hex clicked (SK4 3.3.2.2).
      if (gunShot && ms.vehicle) {
        if (hex === ms.hex && !unitsHereOf(hex).some((p) => p.side !== owner)) {
          setTarget(hex);
          return;
        }
        fireGunAt(hex);
        return;
      }
      if (mode === 'bffMg' && ms.vehicle) {
        fireBffMgsAt(hex);
        return;
      }
      if (mode === 'dash') {
        // A Dash names the road hex and the end hex (A4.63): when two road hexes lead to the clicked end hex, the road
        // hex is clicked next.
        const ends = dashEndHexes(dashTargets(env));
        const chosen = dashTo ? ends.find((e) => e.to === dashTo) : undefined;
        const end = ends.find((e) => e.to === hex);
        const route = chosen?.routes.find((r) => r.road === hex) ?? (end?.routes.length === 1 ? end.routes[0] : undefined);
        if (route) {
          run({ type: 'move.dash', road: route.road, to: route.to }, true);
          setMode('normal');
          if (route.warning) setError(route.warning);
        } else if (end) setDashTo(hex);
        else setError(dashTo ? t('screen.dash.clickRoad', { hex: hexLabel(dashTo) }) : t('screen.dash.clickAmber'));
        return;
      }
      if (mode === 'smoke') {
        const unit = smokeThrower();
        const plan = unit ? [...smokePlan, { unit, target: hex }] : smokePlan;
        const why = unit ? session.check({ type: 'move.smoke', throws: plan }) : t('screen.smoke.noSmokeThrower');
        if (!why) {
          // The last unit that may throw: the declaration is complete, so it is thrown at once.
          if (smokeThrowers().length <= 1) throwSmoke(plan);
          else {
            setSmokePlan(plan);
            setSmokeNext(null);
          }
          return;
        }
        // A hex the grenades cannot reach says why and leaves the stack where it is: a step would spend MF the
        // player never meant to spend. Esc or Cancel goes back to moving.
        setError(plain(why));
        return;
      }
      if (mode === 'dc') {
        // A hex with more than one Location the stack is ADJACENT to (S70's hill and its Cave, a building's levels): the
        // wheel asks which one the DC goes into; a click alone would place it on the ground/hill (S70 SSR 2: the Cave is
        // "a different hex" for all but Area Fire).
        const here = ms.hex ? adjacentLocs(env, moveLoc(ms)!).filter((l) => hexOfLoc(l) === hex) : [];
        // Full ASL: a pillbox the stack knows of, from an adjacent hex or its own (ASLRB B30.2, B30.31).
        const pbThere = fullAslRules && ms.hex ? pillboxKnownToSide(env, hex, owner ?? null) : null;
        if (pbThere && !here.includes(pillboxLoc(hex)) && ms.sub !== 'pb') here.push(pillboxLoc(hex));
        if (e.screen && here.length > 1 && !dcPlacement(hex)?.vehicle) {
          setMode('normal');
          setPeek(null);
          setSelectedHex(hex);
          setWheel({
            hex,
            at: e.screen,
            title: t('screen.dcWheel.title', { hex: hexLabel(hex) }),
            items: here.map((l) => {
              const p = dcPlacement(l)!;
              const why = plain(session.check(p));
              if (isPillboxLoc(l) && pbThere?.pillbox) {
                // B30.31: the CA DM from an adjacent CA hex or the pillbox hex itself, the NCA DM from any other adjacent hex.
                const ca = ms.hex === hex || inPillboxCa(env, pbThere, ms.hex!);
                const dm = ca ? t('screen.dcWheel.dmCa', { dm: pbThere.pillbox.ca }) : t('screen.dcWheel.dmNca', { dm: pbThere.pillbox.nca });
                const mf = env.query('move.cost', { unit: (dcPlacementPlacer() ?? ms.units[0])!, from: ms.hex, to: hex, viaRoad: false, loc: l }, 1);
                return action(t('screen.dcWheel.pillbox', { hex: hexLabel(hex), dm, mf }), () => run(p, true), { icon: '✸', disabled: !!why, hint: why ?? t(ca ? 'screen.dcWheel.pillboxHintCa' : 'screen.dcWheel.pillboxHintNca') });
              }
              return action(isCaveLoc(l) ? t('screen.dcWheel.intoLoc', { loc: locName(l) }) : here.some(isCaveLoc) ? t('screen.dcWheel.onHill', { hex: hexLabel(hex) }) : t('screen.dcWheel.onLoc', { hex: hexLabel(hex), loc: locName(l) }), () => run(p, true), { icon: '✸', disabled: !!why, hint: why ?? t('screen.dcWheel.locHint') });
            }),
          });
          return;
        }
        const placement = dcPlacement(hex);
        const dc = ms.units.flatMap((u) => swHeldBy(state, u)).find((s) => (defOf(env, s) as { type?: string }).type === 'DC');
        const afv = !!placement?.vehicle;
        const place = () => { if (placement) run(placement, true); };
        // Full ASL: an ADJACENT building Location of a scenario with Fortified Buildings may instead have its hexside
        // Breached, whether or not the stack knows it is fortified (ASLRB B23.9221); one it cannot be shows the entry greyed, with the reason.
        const breachable = !!dc && !!ms.hex && !afv && !!fortifiedState(env) && !!statics.map.hex(hexOfLoc(hex))?.buildingId && adjacentLocs(env, moveLoc(ms)!).includes(hex);
        if (dc && ms.hex && e.screen && breachable) {
          const cost = plain(session.check({ type: 'move.placeDc', dc: dc.id, target: hex }));
          const entry = env.query('move.cost', { unit: dc.loc.kind === 'held' ? dc.loc.by : ms.units[0]!, from: ms.hex, to: hex, viaRoad: false }, 0);
          const breachWhy = plain(breachIllegal(env, ms, dc.id, hex));
          const known = fortifiedKnownTo(env, hex, state.attacker);
          setMode('normal');
          setPeek(null);
          setSelectedHex(hex);
          setWheel({
            hex,
            at: e.screen,
            title: t('screen.dcWheel.title', { hex: hexLabel(hex) }),
            items: [
              action(t('screen.dcWheel.onHexMf', { hex: hexLabel(hex), mf: entry }), place, { icon: '✸', disabled: !!cost, hint: cost ?? t(known ? 'screen.dcWheel.placeHintFortified' : 'screen.dcWheel.placeHint') }),
              action(t('screen.dcWheel.breach', { hex: hexLabel(hex), from: hexLabel(ms.hex) }), () => run({ type: 'move.breach', dc: dc.id, target: hex }, true), {
                icon: '⟋',
                disabled: !!breachWhy,
                hint:
                  breachWhy ??
                  (known
                    ? t('screen.dcWheel.breachHintKnown')
                    : t('screen.dcWheel.breachHint')),
              }),
            ],
          });
          return;
        }
        place();
        setMode('normal');
        return;
      }
      // Full ASL: from beneath a trench the bunker of the next hex may be entered along it (ASLRB B30.8): the wheel asks.
      if (e.screen && ms.hex !== hex && legal.some((a) => a.type === 'move.step' && a['to'] === pillboxLoc(hex))) {
        const into = pillboxLoc(hex);
        setPeek(null);
        setSelectedHex(hex);
        setWheel({
          hex,
          at: e.screen,
          title: t('screen.moveWheel.into', { hex: hexLabel(hex) }),
          items: [
            action(t('screen.moveWheel.bunker', { mf: env.query('move.stepCost', { ms, to: into }, 1) }), () => run({ type: 'move.step', to: into }, true), { icon: '⌂', hint: t('screen.moveWheel.bunkerHint') }),
            ...(legal.some((a) => a.type === 'move.step' && a['to'] === hex) ? [action(t('screen.moveWheel.intoMf', { hex: hexLabel(hex), mf: stepCostOf(hex) ?? '?' }), () => run({ type: 'move.step', to: hex }, true), { icon: '➜', hint: t('screen.moveWheel.groundHint') })] : []),
          ],
        });
        return;
      }
      // S70 caves: a hex with a cave the stack may enter as well as the hill: the wheel asks which.
      if (e.screen && legal.some((a) => a.type === 'move.step' && a['to'] === caveLoc(hex)) && legal.some((a) => a.type === 'move.step' && a['to'] === hex)) {
        setPeek(null);
        setSelectedHex(hex);
        setWheel({ hex, at: e.screen });
        return;
      }
      // Full ASL: from an upper level a click steps along the same floor of that hex (ASLRB B23.25).
      const stepTo = clickLoc(legal.filter((a) => a.type === 'move.step').map((a) => a['to'] as string), hex, ms.hex);
      if (stepTo !== hex && legal.some((a) => a.type === 'move.step' && a['to'] === stepTo)) {
        run({ type: 'move.step', to: stepTo }, true);
        return;
      }
      // Full ASL Infantry OVR (ASLRB A4.15): into a lone Known enemy SMC's Location, the NTC chosen on the wheel.
      const ovr = fullAslRules && !ms.vehicle && ms.hex !== hex ? ovrStep(env, ms, hex, (a) => plain(session.check(a))) : null;
      if (ovr) {
        if (ovr.refusal || !ovr.options.length) setError(ovr.refusal ?? t('screen.ovr.none'));
        else if (ovr.options.length === 1 || !e.screen) run(ovr.options[0]!.action, true);
        else {
          setPeek(null);
          setSelectedHex(hex);
          setWheel({ hex, at: e.screen, title: t('screen.moveWheel.into', { hex: hexLabel(hex) }), items: ovr.options.map((o) => action(o.label, () => run(o.action, true), { icon: '⚔', hint: o.hint })) });
        }
        return;
      }
      if (legal.some((a) => a.type === 'move.step' && a['to'] === hex && !a['bypass'])) {
        // Full ASL Minimum Move (ASLRB A4.134): the step says so, and who ends pinned and CX, before it is made.
        const minNote = fullAslRules && !ms.vehicle ? minimumMoveNote(env, ms, hex, goingOn ?? ms.units) : null;
        if (minNote && e.screen) {
          setPeek(null);
          setSelectedHex(hex);
          setWheel({ hex, at: e.screen, title: t('screen.moveWheel.into', { hex: hexLabel(hex) }), items: [action(minNote, () => run({ type: 'move.step', to: hex }, true), { icon: '➜', hint: t('screen.moveWheel.minimumMoveHint') })] });
          return;
        }
        // Along the road into a Woods-Road hex: the road or its woods (SK1 1.1.1).
        if (askRoadOrWoods(woodsRoadEntry(hex), hex, e.screen)) return;
        // Full ASL: straight beneath the foxhole or trench of the hex (Assault Movement, B27.4; connecting trenches, B27.54).
        if (askBeneath(hex, e.screen)) return;
        // Full ASL: into a Known minefield, the plain step, along its TB, or with all MF to clear it (B28.41, B28.61, B24.74).
        if (askMinefield(hex, e.screen)) return;
        // Woods a tracked vehicle may enter at half its MP or with all of them: let the player choose.
        if (woodsEntry(hex) && e.screen) {
          setPeek(null);
          setSelectedHex(hex);
          setWheel({ hex, at: e.screen });
          return;
        }
        run({ type: 'move.step', to: hex }, true);
        return;
      }
      if (legal.some((a) => a.type === 'move.manhandle' && a['to'] === hex)) {
        run({ type: 'move.manhandle', to: hex }, true);
        return;
      }
      // A moving vehicle: clicking a neighbouring hex it cannot drive into turns the hull toward it (1 MP per hexspine).
      const from = moverHex(ms);
      if (ms.vehicle && from) {
        const spine = turnSpineToward(statics.map, from, hex, moverVca(env, state.pieces[ms.units[0]!]!));
        if (spine !== null && session.check({ type: 'vmove.turn', vca: spine }) === null) {
          run({ type: 'vmove.turn', vca: spine }, true);
          return;
        }
      }
      // A hex the stack could step into but may not (stacking limit, MF, enemy units, Bog ...):
      // say why, then carry on to look at the hex as any other click would.
      if (stepTarget(ms, hex)) {
        const why = plain(session.check({ type: 'move.step', to: hex }));
        if (why) setError(why);
      }
    }
    if (decision?.kind === 'phase' && phase === 'RtPh') {
      // Full ASL: a destination to designate (ASLRB A10.51): a click on a lit hex designates it (a level by its handle).
      if (routChoosing) {
        const to = clickDestination(routChoosing.marks, hex);
        if (to) {
          designateRout(routChoosing.unit, to);
          return;
        }
      }
      // A rout under way: every click walks that unit one more hex.
      if (routing) {
        if (routStepTo(routing.unit, hex)) {
          if (askRoadOrWoods(woodsRoadRout(routing.unit, hex), hex, e.screen)) return;
          if (askBeneathRout(routing.unit, hex, e.screen)) return;
          routStep(routing.unit, hex);
          return;
        }
        const why = routRefusals(routing.unit, hex)[0];
        if (why) {
          setError(routRefusedText(routing.unit, hex, why));
          return;
        }
      } else if (selected.size >= 1) {
        // The selection is the broken units to rout, plus any leaders ticked to rout along (SK1 3.6).
        // Units rout one at a time (SK1 3.6): the first selected unit that can step into the hex sets
        // off (MMC before broken leaders, so a ticked Good Order leader escorts an MMC), and the rest
        // wait until it has finished.
        const units = [...selected].filter((id) => routs.some((r) => r.unit === id && !r.done));
        const isLeader = (u: PieceId) => defOf(env, state.pieces[u]!).kind === 'leader';
        const can = units.filter((u) => routStepTo(u, hex)).sort((a, b) => Number(isLeader(a)) - Number(isLeader(b)));
        if (can.length) {
          const leaders = [...selected].filter((id) => !units.includes(id));
          if (!lowCrawl && askRoadOrWoods(woodsRoadRout(can[0]!, hex, leaders), hex, e.screen)) return;
          if (askBeneathRout(can[0]!, hex, e.screen, leaders)) return;
          routStep(can[0]!, hex, leaders);
          return;
        }
        // Low Crawl is on but the hex is only a normal rout step (a crawl must head for the nearest
        // shelter, SK1 3.6): say so rather than silently selecting the hex, and keep the setting.
        if (lowCrawl && !routing) {
          const walker = units.find((u) => routStepTo(u, hex, false));
          if (walker) {
            setError(plain(session.check({ type: 'rout.step', unit: walker, to: hex, lowCrawl: true })) ?? t('screen.rout.cannotLowCrawl', { unit: pieceLabel(env, state.pieces[walker]!), hex: hexLabel(hex) }));
            return;
          }
        }
        // A hex beside the unit that is not a rout step: say why rather than leave the click unanswered.
        const refused = units.map((u) => ({ u, why: routRefusals(u, hex)[0] })).find((r) => r.why);
        if (refused) {
          setError(routRefusedText(refused.u, hex, refused.why!));
          return;
        }
      }
    }
    if (decision?.kind === 'phase' && phase === 'APh' && selected.size > 0) {
      const units = [...selected];
      const advTo = clickLoc(advanceTos(legal, units), hex, hexOfId(state, units[0]!));
      const why = plain(session.check({ type: 'advance', units, to: advTo }));
      if (why === null) {
        // Full ASL: the advance may end beneath the foxhole or trench of the hex entered (ASLRB B27.44): ask which.
        const ent = fullAslRules ? entrenchmentKnownTo(env, hexOfLoc(advTo), owner!) : null;
        if (ent && e.screen && session.check({ type: 'advance', units, to: advTo, beneath: true }) === null) {
          const name = entrenchmentName(ent);
          setPeek(null);
          setSelectedHex(hex);
          setWheel({
            hex,
            at: e.screen,
            items: [
              action(t('screen.advance.into', { hex: hexLabel(hex) }), () => run({ type: 'advance', units, to: advTo }), { icon: '➜', hint: t('screen.advance.onTop', { name }) }),
              action(t('screen.advance.beneath', { name }), () => run({ type: 'advance', units, to: advTo, beneath: true }), { icon: '⌂', hint: t('screen.advance.beneathHint') }),
            ],
          });
          return;
        }
        run({ type: 'advance', units, to: advTo });
        return;
      }
      // An adjacent hex the selection may not advance into (stacking limit, CX ...): say why.
      const from = state.pieces[units[0]!]?.loc;
      const near = from?.kind === 'hex' ? statics.map.neighbors(from.hex) : from?.kind === 'offboard' && from.hex ? statics.map.offboardNeighbors(from.hex).onboard : [];
      if (near.includes(hex)) setError(why);
    }
    // Fire: once declared, clicking a hex with enemy units shoots at it; before that it only previews.
    if (isFireDecision && selected.size > 0) {
      // Enemy personnel, a "?" stack, or an enemy vehicle (a CE crew is a target on the IFT, SK4 7.7).
      const enemy = aimsAt(shownEnv, hex, owner!, gunShot ?? pfShot);
      if (enemy) {
        // Full ASL: the target is a Location (ASLRB A2.8). Defensive First Fire aims at the moving stack's; a hex with
        // enemy units on more than one level opens the wheel to pick one (design C1). In the Starter Kit: the hex.
        const firstFireLoc = decision?.kind === 'firstFire' && ms?.hex === hex ? moveLoc(ms) : null;
        const locs = enemyLocsIn(hex);
        if (!firstFireLoc && locs.length > 1) {
          setPeek(null);
          setSelectedHex(hex);
          if (e.screen) setWheel({ hex, at: e.screen });
          else setError(t('screen.fire.severalLevels'));
          return;
        }
        const at = firstFireLoc ?? locs[0] ?? hex;
        // Full ASL: several enemy vehicles in the Location: a Vehicle Target Type shot names one, on the wheel (ASLRB A5.2).
        const aimVehicles = (gunShot ?? pfShot)?.targetType === 'VTT' ? vehicleTargets(shownEnv, at, owner!) : [];
        if (aimVehicles.length > 1 && !(gunShot?.targetUnit && aimVehicles.some((v) => v.id === gunShot.targetUnit))) {
          setPeek(null);
          setSelectedHex(hex);
          if (e.screen) setWheel({ hex, at: e.screen });
          else setError(t('screen.fire.severalVehicles'));
          return;
        }
        if (gunShot) {
          if (declared) fireGunAt(at);
          else setTarget(at);
          return;
        }
        // A Panzerfaust lined up fires the PF, never the unit's own FP.
        if (pfShot) {
          if (declared) firePf(at);
          else setTarget(at);
          return;
        }
        // A lone Flamethrower at a hex where it sees only enemy AFVs predesignates one: on the IFT it could never harm a
        // Buttoned Up AFV (SK4 4.2). Several there: the wheel picks which.
        const ftAfvs = declared ? ftAfvTargets(shownEnv, wheelDecl({ fireDecision: isFireDecision, declared, selected: selected.size, lined: false }, buildDecl, at), hex, owner!) : [];
        if (ftAfvs.length > 1) {
          setPeek(null);
          setSelectedHex(hex);
          if (e.screen) setWheel({ hex, at: e.screen });
          else setError(t('screen.fire.severalAfvsFt'));
          return;
        }
        if (declared) fireAt(at, ftAfvs[0]);
        else setTarget(at);
        return;
      }
      if (declared) {
        if (gunShot?.targetType === 'VTT' && hex !== gunHexOf(env, gunShot.gun)) setError(t('screen.fire.noVehicle'));
        // The fire group is committed: clicking around only looks at hexes. An Area Target Type Gun
        // shot may go at any hex: the click previews it, the panel's Fire button shoots.
        if (gunShot?.targetType === 'ATT') setTarget(hex);
        setSelectedHex(hex);
        return;
      }
    }
    setSelectedHex(hex);
    // Clicking your own stack selects it (shift adds it to the selection), so the orders panel
    // is ready to go; individual units can still be unticked in the Stack panel.
    const mine = selectableAt(hex);
    setSelected((s) => {
      if (keepsTicks(s, mine, { shift: e.shift, sameHex: hex === selectedHex })) return s;
      // A pile of vehicles yields one: the one already selected, else the top. A routing stack yields its first broken unit and leader.
      const add = stackPick(mine, s);
      if (!e.shift) return new Set(add);
      return new Set(soloVehicles([...s, ...add], new Set(add)));
    });
    if (!e.shift) setTarget(null);
  };

  /** Whether a hex is one a moving stack would step into from where it stands: a neighbour on board, or an entry hex while offboard. */
  function stepTarget(m: MoveState, hex: HexId): boolean {
    if (m.hex) return statics.map.neighbors(m.hex).includes(hex);
    if (m.off) return statics.map.offboardNeighbors(m.off).onboard.includes(hex);
    const p = state.pieces[m.units[0]!];
    const edge = (p?.loc.kind === 'offboard' && p.loc.edge) || (p?.tags['entryEdge'] as string | undefined);
    return !!edge && statics.map.edge(edge).includes(hex);
  }

  /** The acting side's units in a hex (on board or waiting offboard) that can be given orders now. */
  function selectableAt(hex: HexId): PieceId[] {
    if (!owner) return [];
    const here = Object.values(state.pieces).filter(
      (p) => p.side === owner && (p.loc.kind === 'hex' || p.loc.kind === 'offboard') && p.loc.hex === hex && !isWeaponDef(defOf(env, p)),
    );
    // Movement: only units that may start moving now (not broken, not yet moved, due to enter).
    if (decision?.kind === 'phase' && phase === 'MPh' && !ms) {
      const can = new Set(legal.filter((a) => a.type === 'move.start').flatMap((a) => a['units'] as PieceId[]));
      for (const a of legal) if (a.type === 'vmove.start' || a.type === 'vmove.begin') can.add(a['vehicle'] as PieceId);
      return here.filter((p) => can.has(p.id)).map((p) => p.id);
    }
    // Advance: only units that can advance somewhere (Good Order, unpinned, not yet advanced ...).
    if (decision?.kind === 'phase' && phase === 'APh') {
      const can = new Set(legal.filter((a) => a.type === 'advance').flatMap((a) => a['units'] as PieceId[]));
      return here.filter((p) => can.has(p.id)).map((p) => p.id);
    }
    // Rout: the broken units that have not routed yet (tick a leader to take him along); only the one on its way while it routs.
    if (decision?.kind === 'phase' && phase === 'RtPh') return here.filter((p) => (routing ? p.id === routing.unit : routs.some((r) => r.unit === p.id && !r.done))).map((p) => p.id);
    // Fire: a unit fires together with the working SW it carries (untick a weapon to hold it back).
    if (isFireDecision) {
      return fireSelectable(env, here, { firstFire: decision?.kind === 'firstFire', phase });
    }
    return here.map((p) => p.id);
  }

  /**
   * A Fully Tracked vehicle moving into woods chooses its cost (SK4 1.1.1, ASLRB B13.42): half its MP
   * with a +3 Bog Check DRM, or all its MP without it. Both entries, with what each costs, when the
   * vehicle has more than half its MP left, also coming on from offboard (with half or fewer, the plain step is
   * already the all-MP entry on its first hex, ASLRB B13.41). All MP is the whole allotment, so once the vehicle has
   * moved that entry is greyed with the reason (ASLRB D2.7).
   */
  const woodsEntry = (hex: HexId): WheelItem[] | null => {
    if (!ms?.vehicle || !(ms.hex || ms.off) || !legal.some((a) => a.type === 'move.step' && a['to'] === hex)) return null;
    const v = state.pieces[ms.units[0]!];
    const vd = v && moverDef(env, v);
    if (!v || !vd || !vd.tracked || terrainOf(env, hex).id !== 'woods') return null;
    const left = (ms.allowance[v.id] ?? 0) - (ms.spent[v.id] ?? 0);
    const half = env.query('move.stepCost', { ms, to: hex }, 0);
    if (half !== vd.mp / 2 || left <= vd.mp / 2) return null;
    const allErr = session.check({ type: 'move.step', to: hex, declared: left });
    // A 5/8" Dummy stack moving as a vehicle takes no Bog Check (ASLRB A12.11): no vehicle to bog.
    const dummy = isCz(v);
    const bog = (halfMp: boolean) => (dummy ? t('screen.woodsEntry.noBog') : t('screen.woodsEntry.bog', { drm: sign(env.query('vehicle.bogDrm', { vehicle: v.id, hex, halfMp }, 0)) }));
    const sign = (n: number) => (n >= 0 ? `+${n}` : String(n));
    return [
      action(t('screen.woodsEntry.half', { mp: half }), () => run({ type: 'move.step', to: hex }, true), { icon: '½', hint: t('screen.woodsEntry.halfHint', { bog: bog(true), left: left - half }) }),
      action(t('screen.woodsEntry.all', { mp: left }), () => run({ type: 'move.step', to: hex, declared: left }, true), { icon: '■', disabled: !!allErr, hint: allErr ?? t('screen.woodsEntry.allHint', { bog: bog(false) }) }),
    ];
  };

  /**
   * Into a Woods-Road hex along the road, Infantry choose (SK1 1.1.1): the road, at its rate, out in the open
   * to any enemy who does not see the hex through its trees; or the woods, at their rate, under their TEM.
   * An Orchard-Road hex (SK4 1.1.1, ASLRB B14.6) offers the same choice in the MPh, both at one MF: the road, open to
   * FFMO from a firer whose LOS stays on it, or the orchard's non-Open Ground for the road bonus.
   */
  const roadOrWoods = (road: number, woods: number, go: (woods: boolean) => void, routing: boolean, orchard = false): WheelItem[] =>
    orchard
      ? [
          action(t('screen.roadOrWoods.road', { mf: road }), () => go(false), {
            icon: '═',
            hint: t('screen.roadOrWoods.orchardRoadHint'),
          }),
          action(t('screen.roadOrWoods.orchard', { mf: woods }), () => go(true), {
            icon: '♣',
            hint: t('screen.roadOrWoods.orchardHint'),
          }),
        ]
      : [
          action(t('screen.roadOrWoods.road', { mf: road }), () => go(false), {
            icon: '═',
            hint: routing
              ? t('screen.roadOrWoods.roadRoutHint')
              : t('screen.roadOrWoods.roadHint'),
          }),
          action(t('screen.roadOrWoods.woods', { mf: woods }), () => go(true), {
            icon: '♣',
            hint: routing ? t('screen.roadOrWoods.woodsRoutHint') : t('screen.roadOrWoods.woodsHint'),
          }),
        ];
  /** The road-or-woods choice for the moving stack's step into `hex`, when both are open to it. */
  const woodsRoadEntry = (hex: HexId): WheelItem[] | null => {
    if (!ms || ms.vehicle) return null;
    const steps = legal.filter((a) => a.type === 'move.step' && a['to'] === hex);
    if (!steps.some((a) => !a['woods']) || !steps.some((a) => a['woods'])) return null;
    const cost = (woods: boolean) => env.query('move.stepCost', { ms, to: hex, ...(woods ? { woods } : {}) }, 0);
    return roadOrWoods(cost(false), cost(true), (woods) => run({ type: 'move.step', to: hex, ...(woods ? { woods: true } : {}) }, true), false, isOrchardRoad(env, hex));
  };
  /** The road-or-woods choice for a rout step of `unit` into `hex`, when both are open to it. */
  const woodsRoadRout = (unit: PieceId, hex: HexId, leaders: PieceId[] = []): WheelItem[] | null => {
    if (!routStepTo(unit, hex, false, false) || !routStepTo(unit, hex, false, true)) return null;
    const from = state.pieces[unit]?.loc;
    if (from?.kind !== 'hex') return null;
    const cost = (viaRoad: boolean) => env.query('move.cost', { unit, from: from.hex, to: hex, viaRoad }, 1);
    return roadOrWoods(cost(true), cost(false), (woods) => routStep(unit, hex, leaders, woods), true);
  };
  /** Opens the road-or-woods choice for a click on `hex` when there is one to make; true if it did. */
  /** The MF a step of the moving stack into `hex` costs, with every rule's addition (the extra MF beneath an entrenchment, B27.4). */
  const stepCostOf = (hex: HexId, beneath = false): number | undefined => (ms ? env.query('move.stepCost', { ms, to: hex, ...(beneath ? { beneath: true } : {}) }, 1) : undefined);
  /** The First Fire panel's first sentence: a MF spent within the hex to go beneath or climb out of its entrenchment is named (ASLRB B27.4, A8.12). */
  const firstFireMoveText = (where: string): string => {
    // Full ASL: the Wire Exit drs the DEFENDER is entitled to see before he fires (ASLRB B26.4).
    const drs = fullAslRules ? lastWireExit(env) : null;
    if (drs) return t('screen.firstFire.wireExit', { where, drs: wireDrText(drs) });
    // Full ASL: the minefield attacks the stack has just survived on this step (ASLRB B28.41; resolved before any First Fire).
    const mines = fullAslRules ? lastMineAttacks(env) : [];
    if (mines.length) return t('screen.firstFire.mines', { where, attacks: mines.map((m) => t(m.way === 'exit' ? 'screen.firstFire.mineLeaving' : 'screen.firstFire.mineEntering', { hex: hexLabel(m.hex) })).join(t('screen.firstFire.minesJoin')) });
    const rb = roadblockCrossed();
    if (rb) return t('screen.firstFire.roadblock', { roadblock: rb, where });
    const se = ms && fullAslRules ? stackEntrenchment(env, ms) : null;
    const trail = ms?.trail ?? [];
    const inPlace = !!ms?.hex && trail.length > 0 && trail[trail.length - 1]!.hex === ms.hex && (ms.hexesEntered === 0 || trail.filter((t) => t.hex === ms.hex).length >= 2);
    if (se && inPlace) {
      const name = entrenchmentName(se.counter);
      return se.beneath ? t('screen.firstFire.goingBeneath', { name, where }) : t('screen.firstFire.climbingOut', { name, where });
    }
    const movers = movingUnitsText();
    if (se?.beneath) {
      const name = entrenchmentName(se.counter);
      return movers ? t('screen.firstFire.unitsMovingBeneath', { units: movers.list, count: movers.count, where, name }) : t('screen.firstFire.movingBeneath', { where, name });
    }
    return movers ? t('screen.firstFire.unitsMoving', { units: movers.list, count: movers.count, where }) : t('screen.firstFire.moving', { where });
  };
  /**
   * Who is moving, for the First Fire prompt: a stack may move into a hex where others of its side already stand, and only
   * the movers may be fired at as they move. Names the units this player knows; concealed ones stay "?" (SK4 8.3).
   */
  const movingUnitsText = (): { list: string; count: number } | null => {
    const ids = ((decision?.data?.['units'] as PieceId[] | undefined) ?? []).filter((id) => state.pieces[id]);
    if (!ids.length) return null;
    const known = ids.filter((id) => isKnownTo(env, state.pieces[id]!, owner ?? null));
    const names = known.map((id) => pieceLabel(env, state.pieces[id]!));
    const hidden = ids.length - known.length;
    if (hidden) names.push(t('screen.firstFire.concealedUnits', { count: hidden }));
    const list = names.length > 1 ? t('screen.list.and', { list: names.slice(0, -1).join(', '), last: names[names.length - 1]! }) : names[0]!;
    return { list, count: ids.length };
  };
  /** A moving stack clicking a foxhole or trench hex it may also enter beneath (ASLRB B27.4, B27.54): the plain step or the combined one. */
  const askBeneath = (hex: HexId, at: { x: number; y: number } | undefined) => {
    if (!at || !ms?.hex || !fullAslRules) return false;
    const ent = entrenchmentKnownTo(env, hex, owner!);
    if (!ent || session.check({ type: 'move.step', to: hex, beneath: true }) !== null) return false;
    const name = entrenchmentName(ent);
    const plainCost = ms ? (session.check({ type: 'move.step', to: hex }) === null ? stepCostOf(hex) : null) : null;
    const trench = !!ms.ent && ent.kind !== 'foxhole';
    const items: WheelItem[] = [
      ...(plainCost !== null
        ? [action(plainCost !== undefined ? t('screen.beneath.enterMf', { hex: hexLabel(hex), mf: plainCost }) : t('screen.beneath.enter', { hex: hexLabel(hex) }), () => run({ type: 'move.step', to: hex }, true), { icon: '➜', hint: t('screen.beneath.onTopHint', { name }) })]
        : []),
      action(trench ? t('screen.beneath.alongTrench', { hex: hexLabel(hex), mf: stepCostOf(hex, true) ?? 1 }) : t('screen.beneath.goBeneath', { name, mf: stepCostOf(hex, true) ?? '?' }), () => run({ type: 'move.step', to: hex, beneath: true }, true), {
        icon: '⌂',
        hint: trench ? t('screen.beneath.alongTrenchHint') : t('screen.beneath.goBeneathHint'),
      }),
    ];
    setPeek(null);
    setSelectedHex(hex);
    setWheel({ hex, at, items });
    return true;
  };
  /**
   * A moving stack clicking a Known minefield it may enter: the ways in, each with its cost or the reason it is refused
   * (ASLRB B28.41: attacked on entry; B28.61: along a TB at twice the cost, free of attack, -1 to First Fire; B24.74: all MF,
   * TI, a partial TB, the Clearance DR at the end of the CCPh, the TB's second hexside chosen now).
   */
  const askMinefield = (hex: HexId, at: { x: number; y: number } | undefined) => {
    if (!at || !ms?.hex || !fullAslRules) return false;
    const choices = mineStepChoices(env, ms, hex);
    if (!choices.length) return false;
    const plainWhy = plain(session.check({ type: 'move.step', to: hex }));
    const items: WheelItem[] = [];
    for (const c of choices) {
      if (c.mines === null) {
        items.push(action(plainWhy ? t('screen.minefield.enter', { hex: hexLabel(hex) }) : t(ms.vehicle ? 'screen.minefield.enterMp' : 'screen.minefield.enterMf', { hex: hexLabel(hex), cost: stepCostOf(hex) ?? '?' }), () => run({ type: 'move.step', to: hex }, true), { icon: '✹', ...(plainWhy ? { disabled: true, hint: plainWhy } : { hint: t('screen.minefield.enterHint') }) }));
      } else if (c.mines === 'tb') {
        const why = c.reason ?? plain(session.check({ type: 'move.step', to: hex, mines: 'tb' }));
        const cost = why ? null : env.query('move.stepCost', { ms, to: hex, mines: 'tb' }, 1);
        items.push(action(cost !== null ? t(ms.vehicle ? 'screen.minefield.tbVehicleCost' : 'screen.minefield.tbCost', { cost }) : t(ms.vehicle ? 'screen.minefield.tbVehicle' : 'screen.minefield.tb'), () => run({ type: 'move.step', to: hex, mines: 'tb' }, true), { icon: '⟿', ...(why ? { disabled: true, hint: why } : { hint: t('screen.minefield.tbHint') }) }));
      } else {
        const why = c.reason ?? plain(session.check({ type: 'move.step', to: hex, mines: 'clear' }));
        const entry = mineSideToward(statics.map, hex, ms.hex);
        if (why || entry === null) {
          items.push(action(t('screen.minefield.clear'), () => undefined, { icon: '🧹', disabled: true, hint: why ?? t('screen.minefield.notFromHere') }));
          continue;
        }
        // The TB's second hexside is the clearing player's choice, made now (ASLRB B24.74); the partial TB's is the first.
        const sides = [0, 1, 2, 3, 4, 5].filter((k) => k !== entry);
        const kids = sides
          .map((k) => {
            const pair: [number, number] = entry < k ? [entry, k] : [k, entry];
            const bad = plain(session.check({ type: 'move.step', to: hex, mines: 'clear', hexsides: pair }));
            const nb = statics.map.neighbors(hex).find((n) => mineSideToward(statics.map, hex, n) === k);
            return action(nb ? t('screen.minefield.tbToward', { hex: hexLabel(nb) }) : t('screen.minefield.tbTowardSide', { side: k }), () => run({ type: 'move.step', to: hex, mines: 'clear', hexsides: pair }, true), { icon: '⟋', ...(bad ? { disabled: true, hint: bad } : { hint: t('screen.minefield.tbTowardHint', { hex: hexLabel(ms.hex!) }) }) });
          });
        items.push(group(t('screen.minefield.clear'), kids, { icon: '🧹', hint: t('screen.minefield.clearHint') }));
      }
    }
    setPeek(null);
    setSelectedHex(hex);
    setWheel({ hex, at, items });
    return true;
  };
  /** A routing unit clicking a foxhole or trench hex it may rout beneath (ASLRB B27.41): through, or beneath and safe from Interdiction there. */
  const askBeneathRout = (unit: PieceId, hex: HexId, at: { x: number; y: number } | undefined, leaders: PieceId[] = []) => {
    if (!at || !fullAslRules) return false;
    const ent = entrenchmentKnownTo(env, hex, owner!);
    const extra = leaders.length ? { leaders } : {};
    // A pillbox in the hex (B30.5: a building for rout): straight into it as one expenditure, free of Interdiction in the
    // hex (B30.41, A10.531), or the ground; a pillbox it may not use is shown greyed with the reason.
    const pb = pillboxKnownToSide(env, hex, owner ?? null);
    if (pb && hexOfId(state, unit) !== hex) {
      const into = pillboxLoc(hex);
      const why = plain(session.check({ type: 'rout.step', unit, to: into, ...extra }));
      const items: WheelItem[] = [
        ...(session.check({ type: 'rout.step', unit, to: hex, ...extra }) === null ? [action(t('screen.routWheel.into', { hex: hexLabel(hex) }), () => run({ type: 'rout.step', unit, to: hex, ...extra }), { icon: '➜', hint: t('screen.routWheel.groundHint') })] : []),
        ...(ent && session.check({ type: 'rout.step', unit, to: hex, beneath: true, ...extra }) === null ? [action(t('screen.routWheel.beneath', { name: entrenchmentName(ent), mf: entrenchmentMf(env, hex, owner!) }), () => run({ type: 'rout.step', unit, to: hex, beneath: true, ...extra }), { icon: '⌂', hint: t('screen.routWheel.beneathHint') })] : []),
        action(t('screen.routWheel.pillbox', { mf: pillboxMf(env, pb, owner!) }), () => run({ type: 'rout.step', unit, to: into, ...extra }), {
          icon: '⌂',
          disabled: !!why,
          hint: why ?? t('screen.routWheel.pillboxHint'),
        }),
      ];
      setPeek(null);
      setSelectedHex(hex);
      setWheel({ hex, at, items });
      return true;
    }
    if (!ent || session.check({ type: 'rout.step', unit, to: hex, beneath: true, ...extra }) !== null) return false;
    const name = entrenchmentName(ent);
    const items: WheelItem[] = [
      ...(session.check({ type: 'rout.step', unit, to: hex, ...extra }) === null ? [action(t('screen.routWheel.into', { hex: hexLabel(hex) }), () => run({ type: 'rout.step', unit, to: hex, ...extra }), { icon: '➜', hint: t('screen.routWheel.onTopHint', { name }) })] : []),
      action(t('screen.routWheel.beneath', { name, mf: entrenchmentMf(env, hex, owner!) }), () => run({ type: 'rout.step', unit, to: hex, beneath: true, ...extra }), { icon: '⌂', hint: t('screen.routWheel.beneathHint') }),
    ];
    setPeek(null);
    setSelectedHex(hex);
    setWheel({ hex, at, items });
    return true;
  };
  const askRoadOrWoods = (items: WheelItem[] | null, hex: HexId, at: { x: number; y: number } | undefined) => {
    if (!items || !at) return false;
    setPeek(null);
    setSelectedHex(hex);
    setWheel({ hex, at, items });
    return true;
  };
  /**
   * What the action wheel offers for a hex: everything the sidebar can do with that stack in the
   * current phase, grouped into categories where a phase has many options.
   */
  /** The Locations of a hex holding enemy units of the acting side, highest first (full ASL: several in a building hex). */
  function enemyLocsIn(hex: HexId): string[] {
    const at = new Set(Object.values(shown.pieces).filter((p) => p.side !== owner && p.loc.kind === 'hex' && p.loc.hex === hex).map((p) => locOf(shown, p)!));
    // Full ASL: a pillbox shown occupied, its contents not inspectable (B30.7), is a target Location though no unit shows.
    if (fortificationView(shownEnv, owner ?? null).some((c) => c.kind === 'pillbox' && c.hex === hex && c.side !== owner && c.occupied)) at.add(pillboxLoc(hex));
    return [...at].sort((a, b) => levelOfLoc(b) - levelOfLoc(a) || (isPillboxLoc(a) ? -1 : isPillboxLoc(b) ? 1 : 0));
  }
  /** Fire at the hex's Cave Location while it stands, beside the hex's other targets (`caveFireTarget`). */
  function caveFireItems(hex: HexId, already: string[]): WheelItem[] {
    const cave = caveFireTarget(env, hex, already);
    if (!cave) return [];
    const why = fireRefusal(buildDecl(cave));
    return [
      action(enemyNames(cave) ? t('screen.fire.atLocNames', { loc: locName(cave), names: enemyNames(cave) }) : t('screen.fire.atLoc', { loc: locName(cave) }), () => fireAt(cave), {
        icon: '✦',
        disabled: !!why,
        hint: why ?? (caves?.rule ? t('screen.fire.caveHintRule', { rule: caves.rule }) : t('screen.fire.caveHint')),
      }),
    ];
  }
  /**
   * Full ASL "Set DC" (ASLRB A23.7): one entry per Location of this hex where a unit of the side holds a DC, at the start of
   * its move, greyed with the engine's reason; one possible setter with no leader to ask about Sets at once, otherwise the
   * setter and an assisting leader are chosen by handles on the map.
   */
  function setDcItems(hex: HexId): WheelItem[] {
    if (!fullAslRules || !owner || phase !== 'MPh' || owner !== state.attacker) return [];
    const name = (id: PieceId) => pieceLabel(shownEnv, shownEnv.state.pieces[id]).replace(/^\S+ /, '');
    const locs = [...new Set(Object.values(shownEnv.state.pieces).filter((p) => p.side === owner && p.loc.kind === 'hex' && p.loc.hex === hex).map((p) => locOf(shownEnv.state, p)!))].sort();
    const out: WheelItem[] = [];
    for (const l of locs) {
      const e = setDcEntry(shownEnv, l, owner, name);
      if (!e) continue;
      const leaderLive = e.live.length === 1 && e.leaders.some((x) => !plain(session.check({ type: 'move.setDc', dc: e.live[0]!.dc, setter: e.live[0]!.unit, leader: x.unit })));
      const go = () => {
        if (e.live.length === 1 && !leaderLive) run({ type: 'move.setDc', dc: e.live[0]!.dc, setter: e.live[0]!.unit }, true);
        else setDcPick(e.live.length === 1 ? { kind: 'set', entry: e, setter: e.live[0]! } : { kind: 'set', entry: e });
      };
      out.push(action(`${e.label}${locs.length > 1 || l !== hex ? ` · ${locWords(shownEnv, l)}` : ''}`, go, { icon: '✸', disabled: e.disabled, hint: e.hint }));
    }
    return out;
  }
  /** Defensive First Fire at the moving stack: its Location, when it is in `hex` (full ASL: maybe an upper level). */
  const firstFireAt = (hex: HexId): string | null => (decision?.kind === 'firstFire' && ms?.hex === hex ? moveLoc(ms) : null);
  const locName = (l: string) =>
    isCaveLoc(l) ? t('screen.loc.cave', { hex: hexLabel(hexOfLoc(l)) }) : l === connection ? t('screen.loc.connection') : isPillboxLoc(l) ? t('screen.loc.pillbox') : levelOfLoc(l) ? t('screen.loc.level', { level: levelOfLoc(l) }) : pillboxKnownToSide(env, l, owner ?? null) ? t('screen.loc.outsidePillbox') : t('screen.loc.ground');
  const enemyNames = (l: string) =>
    Object.values(shown.pieces)
      .filter((p) => p.side !== owner && p.loc.kind === 'hex' && locOf(shown, p) === l && !isWeaponDef(defOf(env, p)))
      .map((p) => pieceLabel(env, p).replace(/^\S+ /, ''))
      .join(', ');
  /**
   * 'Preview attack' at a hex: one entry, or (full ASL, design C1) one per Location holding enemy units, naming them,
   * so the target Location is a deliberate choice (ASLRB A2.8: an attack hits one Location).
   */
  function previewItems(hex: HexId, noFirers: boolean): WheelItem[] {
    const hint = noFirers ? t('screen.fire.selectFirersFirst') : t('screen.preview.hint');
    const locs = enemyLocsIn(hex);
    if (locs.length < 2) {
      const at = firstFireAt(hex) ?? locs[0] ?? hex;
      const pb = isPillboxLoc(at) ? (enemyNames(at) ? t('screen.preview.pillbox') : t('screen.preview.pillboxUnknown')) : '';
      return [action(pb ? t('screen.preview.attackAt', { label: pb }) : t('screen.preview.attack'), () => { setTarget(at); setSnapAim(false); setSprayWith(null); }, { icon: '◎', active: target === at && !snapAim, disabled: noFirers, hint: pb ? t('screen.preview.pillboxOnly', { hint }) : hint })];
    }
    // Full ASL (B30.34): an attack on a pillbox hex reaches the pillbox only when the pillbox is its target Location, and
    // the other way round; an Area Target Type shot reaches both (said in the ordnance panel).
    return locs.map((l) => {
      const names = enemyNames(l);
      const outside = !isPillboxLoc(l) && locName(l) === t('screen.loc.outsidePillbox');
      const label = isPillboxLoc(l) ? (names ? t('screen.preview.pillboxNames', { names }) : t('screen.preview.pillboxUnknown')) : outside ? t('screen.preview.outsideNames', { names }) : t('screen.preview.locNames', { loc: locName(l), names });
      const scoped = isPillboxLoc(l) ? t('screen.preview.pillboxOnly', { hint }) : outside ? t('screen.preview.outsideOnly', { hint }) : hint;
      return action(t('screen.preview.attackAt', { label }), () => { setTarget(l); setSprayWith(null); }, { icon: '◎', active: target === l, disabled: noFirers, hint: scoped });
    });
  }
  /** Rout steps up or down the stairs of the unit's own hex (full ASL: rout by Location, ASLRB A10.51, B23.4). */
  function routStairs(unit: PieceId): WheelItem[] {
    const at = hexOfId(state, unit);
    const from = state.pieces[unit] ? levelOfLoc(locOf(state, state.pieces[unit]!) ?? '') : 0;
    // S70 caves: into a cave or the Connection Location (a building for rout, SSR 2).
    const caveRouts = legal
      .filter((a) => a.type === 'rout.step' && a['unit'] === unit && !a['lowCrawl'] && (isCaveLoc(a['to'] as string) || a['to'] === connection))
      .map((a) => action(t('screen.routWheel.intoLoc', { loc: locName(a['to'] as string) }), () => run(a, true), { icon: '◒', hint: a['to'] === connection ? t('screen.routWheel.connectionHint') : t('screen.routWheel.caveHint') }));
    // Full ASL: into the pillbox of the unit's own hex, or out of it into the hex (B30.4, B30.5, B30.6).
    const inPb = state.pieces[unit] ? isPillboxLoc(locOf(state, state.pieces[unit]!) ?? '') : false;
    const pbRouts = legal
      .filter((a) => a.type === 'rout.step' && a['unit'] === unit && !a['lowCrawl'] && hexOfLoc(a['to'] as string) === at && (isPillboxLoc(a['to'] as string) || inPb) && !a['beneath'])
      .map((a) => action(inPb ? t('screen.routWheel.outOfPillbox') : t('screen.routWheel.intoPillbox'), () => run(a, true), { icon: inPb ? '⬆' : '⌂', hint: inPb ? t('screen.routWheel.outOfPillboxHint') : t('screen.routWheel.intoPillboxHint') }));
    return caveRouts.concat(pbRouts).concat(legal
      .filter((a) => a.type === 'rout.step' && a['unit'] === unit && !a['lowCrawl'] && !a['woods'] && hexOfLoc(a['to'] as string) === at && !isPillboxLoc(a['to'] as string) && !inPb)
      .map((a) => {
        const lv = levelOfLoc(a['to'] as string);
        const mf = env.query('rout.stairsMf', { unit, to: a['to'] as string }, 1);
        return action(lv > from ? t('screen.routWheel.stairsUp', { level: lv, mf }) : lv ? t('screen.routWheel.stairsDown', { level: lv, mf }) : t('screen.routWheel.stairsDownGround', { mf }), () => run(a, true), {
          icon: lv > from ? '▲' : '▼',
          hint: t('screen.routWheel.stairsHint'),
        });
      }));
  }

  /**
   * What the Connection's owner may do from the side panel (the Connection is on no board to click): start a move of
   * the units there (the selected ones, else all), step a stack that is there into a cave, advance or rout into one.
   */
  function connectionActions(): { label: string; run: () => void; hint?: string; disabled?: boolean }[] {
    if (!connection || !owner || decision?.kind !== 'phase') return [];
    const inside = Object.values(state.pieces).filter((p) => p.side === owner && p.loc.kind === 'hex' && p.loc.hex === connection && !isWeaponDef(defOf(env, p))).map((p) => p.id);
    const ticked = inside.filter((id) => selected.has(id));
    const units = ticked.length ? ticked : inside;
    const out: { label: string; run: () => void; hint?: string; disabled?: boolean }[] = [];
    // Refused moves and advances are still listed, greyed with the reason (a full Cave: G11.4 stacking), so the player
    // is not left wondering why nothing is offered.
    if (phase === 'MPh' && !ms && units.length) {
      const why = plain(session.check({ type: 'move.start', units }));
      out.push({ label: units.length > 1 ? t('screen.connection.moveThese', { n: units.length }) : t('screen.connection.moveUnit', { unit: pieceLabel(env, state.pieces[units[0]!]) }), run: () => run({ type: 'move.start', units }, true), ...(why ? { disabled: true, hint: why } : {}) });
    }
    if (ms?.hex === connection) {
      for (const a of legal.filter((x) => x.type === 'move.step')) out.push({ label: t('screen.connection.into', { loc: locName(a['to'] as string) }), run: () => run(a, true), hint: t('screen.connection.intoHint') });
      if (legal.some((a) => a.type === 'move.end')) out.push({ label: t('screen.move.end'), run: () => run({ type: 'move.end' }) });
      if (session.check({ type: 'move.cancel' }) === null) out.push({ label: t('screen.move.cancel'), run: () => cancelMove(), hint: t('screen.move.cancelHint') });
    }
    if (phase === 'APh' && units.length)
      for (const to of adjacentLocs(env, connection)) {
        const why = plain(session.check({ type: 'advance', units, to }));
        out.push({ label: t('screen.connection.advance', { loc: locName(to) }), run: () => run({ type: 'advance', units, to }), ...(why ? { disabled: true, hint: why } : {}) });
      }
    if (phase === 'RtPh')
      for (const a of legal.filter((x) => x.type === 'rout.step' && inside.includes(x['unit'] as string) && !x['lowCrawl'])) out.push({ label: t('screen.connection.rout', { unit: pieceLabel(env, state.pieces[a['unit'] as string]), loc: locName(a['to'] as string) }), run: () => run(a, true) });
    return out;
  }

  /** A scenario choice takes precedence over orders for the hex or counter (#373). */
  function pendingScenarioItems(): WheelItem[] | null {
    if (!owner || decision?.kind !== ONCE_DR_DECISION) return null;
    const rule = onceDrRules(env).find((x) => x.index === decision.data?.['index'])?.q.rule ?? t('screen.scenarioChoice.fallback');
    return [action(t('screen.scenarioChoice.resolveFirst', { rule }), () => setSideCollapsed(false), {
      icon: '?',
      hint: t('screen.scenarioChoice.resolveHint'),
    })];
  }

  /**
   * Full ASL Snipers: the standing orders of the Sniper windows, on a Sniper counter in `hex`, for `sides` (ASLRB A14.2,
   * A14.21, A14.4). They answer windows that open while the enemy acts, so they can be changed whenever the wheel is open
   * on a Sniper counter, the enemy's decision or turn included (online they are this seat's own document).
   */
  function sniperOrderGroup(hex: HexId, sides: SideId[]): WheelItem | null {
    if (!fullAslRules || placing || !sides.length) return null;
    const orders = sniperOrderEntries(env, hex, sides, (sd) => cz.prefs(sd)).map((e) => action(e.label, () => cz.setOrder(e.side, CZ_SIDE_KEY, e.patch), { icon: '◎', active: e.active, disabled: !!e.disabled, hint: e.disabled ?? e.hint }));
    return orders.length ? group(t('screen.sniper.orders'), orders, { icon: '◎', hint: t('screen.sniper.ordersHint') }) : null;
  }

  function wheelItems(hex: HexId): WheelItem[] {
    const items: WheelItem[] = [];
    if (!owner || !decision) {
      // Not this seat's decision (or the results are still being shown): only the Sniper orders, which may change any time.
      const g = state.result ? null : sniperOrderGroup(hex, session.mySide ? [session.mySide] : []);
      return g ? [g] : items;
    }
    const scenarioItems = pendingScenarioItems();
    if (scenarioItems) return scenarioItems;
    const own = selectableAt(hex);
    // The units an order applies to: the current selection if it is (partly) in this hex, else the whole stack; a "?"
    // goes with the whole stack only (`orderUnits`, ASLRB A12.11).
    const chosen = [...selected].some((id) => own.includes(id)) ? orderUnits(own, selected, (id) => isCz(state.pieces[id])) : [];
    const units = chosen.length ? chosen : own;
    const unitsHere = stackIn(shownEnv, hex).map((e) => e.piece);
    // Full ASL: a pillbox shown occupied holds enemy units though none is drawn (ASLRB B30.7).
    const enemyHere = unitsHere.some((p) => p.side !== owner) || (fullAslRules && enemyLocsIn(hex).some(isPillboxLoc));
    // Full ASL: a pillbox the side has not been shown may be there (Q&A to A7 and B30: an IFT attack at a suspected one).
    const maybePillbox = fullAslRules && !!owner && isFireDecision && possiblePillbox(shownEnv, owner, hex);
    const possiblePillboxItem = () =>
      action(t('screen.fire.possiblePillbox', { hex: hexLabel(hex) }), () => fireAt(pillboxLoc(hex)), {
        icon: '✦',
        hint: t('screen.fire.possiblePillboxHint'),
      });
    const selectAll = action(t('screen.wheel.selectStack'), () => { setSelectedHex(hex); setSelected(new Set(stackPick(own))); }, { icon: '☰', hint: t('screen.wheel.selectStackHint') });
    // Full ASL: a squad that detonates a Set DC split outside the RPh (a setup Deploy, a guard's split): its owner records which
    // HS keeps the ability, on the HS's own hex (Q&A [An92] to ASLRB A23.7).
    for (const a of legal.filter((x) => x.type === 'dcSet.keep' && hexOfId(state, x['unit'] as string) === hex))
      items.push(action(t('screen.setDc.keeps', { unit: pieceLabel(env, state.pieces[a['unit'] as string]).replace(/^\S+ /, '') }), () => run(a), { icon: '▸', hint: t('screen.setDc.keepsHint', { loc: locWords(env, setDcRecordOf(env, a['dc'] as string)?.loc ?? '') }) }));

    for (const c of [scatterUi.confirm, entryUi.confirm, turnsUi.confirm, lengthUi.confirm, stretchUi.confirm]) {
      if (c) items.push(action(c.label, c.onClick, { icon: c.icon, disabled: !!c.blocked, hint: c.blocked ?? c.hint ?? c.label }));
    }
    // A moving vehicle lined up for Bounding First Fire (SK4 3.3.2.2): a right-click on another hex offers the shot
    // at it, not the mover's own orders.
    const bffKind = bffWheelKind({ decisionKind: decision.kind, phase, moverHex: ms?.hex, vehicle: !!ms?.vehicle, hex, gunLinedUp: !!gunShot, mgMode: mode === 'bffMg' });
    if (bffKind) {
      if (bffKind === 'gun' && gunShot) {
        const turn = caChangeFor(env, gunShot.gun, hex, gunSmcHelper());
        items.push(action(turn !== null ? t('screen.gun.turnAndFire') : t('screen.gun.fireHere'), () => fireGunAt(hex), { icon: '✦', hint: turn !== null ? t('screen.gun.turnAndFireHint') : t('screen.gun.fireHereHint') }));
        items.push(action(t('screen.gun.preview'), () => setTarget(hex), { icon: '◎', active: target === hex, hint: t('screen.gun.previewHint') }));
        items.push(action(t('screen.gun.cancel'), () => { setDeclared(false); setTarget(null); setGunShot(null); setSelected(new Set()); }, { icon: '✕' }));
      } else {
        items.push(action(t('screen.bff.fireMgs'), () => fireBffMgsAt(hex), { icon: '✦', hint: t('screen.bff.fireMgsHint') }));
        items.push(action(t('screen.bff.cancel'), () => { setMode('normal'); setBffMgs([]); }, { icon: '✕' }));
      }
      return items;
    }
    if (fortifying && confirmFortify) {
      items.push(action(confirmFortify.label, confirmFortify.onClick, { icon: '✔', disabled: !!confirmFortify.blocked, hint: confirmFortify.blocked ?? (fortOpen ? t('screen.fortify.lockOpen') : t('screen.fortify.lockSecret')) }));
    }
    if (placing && confirmSetup) {
      const allPlaced = Object.keys(pending).length === todo.length;
      items.push(
        action(confirmSetup.label, confirmSetup.onClick, {
          icon: '✔',
          disabled: !!confirmSetup.blocked,
          hint: confirmSetup.blocked ?? t('screen.setup.lockIn'),
        }),
      );
      items.push(action(t('screen.setup.autoPlace'), autoPlace, { icon: '⚡', disabled: allPlaced, hint: allPlaced ? t('screen.setup.autoPlaceAllPlaced') : t('screen.setup.autoPlaceHint') }));
      // Full ASL: each 8-0 and 8-1 placed here may be made a Commissar, reversible until the setup is confirmed (ASLRB A25.22).
      if (fullAslRules && placing.kind === 'setup')
        for (const e of commissarSetupEntries(env, placing.owner, todo.filter((p) => hexOfLoc(pending[p.id] ?? '') === hex), pendingCommissars.filter((id) => !!pending[id])))
          items.push(
            action(e.label, () => { setPendingCommissars(e.on ? pendingCommissars.filter((id) => id !== e.unit) : [...pendingCommissars, e.unit]); setError(null); }, {
              icon: '★',
              active: e.on,
              disabled: !!e.disabled,
              hint: e.hint,
            }),
          );
      // Guns placed here: face them (a ring of hexspines on the map) and hide them where allowed.
      for (const g of gunTodo.filter((x) => swHexes[x.id] === hex)) {
        items.push(
          action(t('screen.setup.faceGun', { gun: pieceLabel(env, g).replace(/^\S+ /, '') }), () => setCaFor(g.id), {
            icon: '◠',
            hint: pendingCa[g.id] === undefined ? t('screen.setup.gunNeedsCa') : t('screen.setup.gunCa', { spine: spineLabel(env, hex, pendingCa[g.id]!) }),
          }),
        );
        // Where a special rule lets this stack set up hidden, its one "Set up hidden" entry covers the Gun too (below).
        const hipRefused = hipWhy(g.id);
        if (hipRefused !== undefined && !hiddenByRule.some((id) => swAssign[g.id] === id) && !todo.some((p) => hexOfLoc(pending[p.id] ?? '') === hex && hideable(p.id)))
          items.push(
            action(pendingHip.has(g.id) ? t('screen.setup.inTheOpen') : t('screen.setup.hip'), () => toggleHip(g.id), {
              icon: '?',
              active: pendingHip.has(g.id),
              disabled: !!hipRefused,
              hint: hipRefused ?? (statics.scenario.ruleset === 'full-asl' ? t('screen.setup.hipHintFull') : t('screen.setup.hipHint')),
            }),
          );
      }
      // Squads placed here that may deploy as they set up (SK4 8.4 Marines, an SSR, or full ASL A2.9): the same split
      // the setup panel offers, on the squad's own wheel.
      for (const p of todo.filter((x) => hexOfLoc(pending[x.id] ?? '') === hex && legal.some((a) => a.type === 'setup.deploy' && a['unit'] === x.id)))
        items.push(
          action(t('screen.setup.deploy', { unit: pieceLabel(env, p).replace(/^\S+ /, '') }), () => run({ type: 'setup.deploy', unit: p.id }, true), {
            icon: '⑂',
            hint: t('screen.setup.deployHint'),
          }),
        );
      // Full ASL: units placed in a building hex with upper levels may set up on any of them (ASLRB A2.8, B23.42), and in a pillbox of their side (B30.1).
      const levels = statics.map.hex(hex) ? locationsOf(shownEnv, hex).filter((l) => !isPillboxLoc(l) || fortificationsHereOf(hex).some((c) => c.kind === 'pillbox')) : [];
      if (levels.length > 1) {
        const placedHere = todo.filter((p) => hexOfLoc(pending[p.id] ?? '') === hex && !isVehiclePiece(p.id));
        const chosenHere = placedHere.filter((p) => selected.has(p.id));
        const movers = chosenHere.length ? chosenHere : placedHere;
        for (const loc of levels) {
          const who = movers.filter((p) => pending[p.id] !== loc);
          if (!who.length) continue;
          const next = { ...pending, ...Object.fromEntries(who.map((p) => [p.id, loc])) };
          const pb = isPillboxLoc(loc);
          const pbCap = pb ? (fortificationsHereOf(hex).find((c) => c.kind === 'pillbox')?.pillbox?.capacity ?? 1) : 0;
          const err = plain(placementIllegal(shownEnv, placing.owner, todo, next, true) ?? (pb || levels.some(isPillboxLoc) ? fortSetupIllegal(shownEnv, placing.owner, { type: 'setup.place', side: placing.owner, decisionId: placing.id, placements: next, beneath: [...pendingBeneath].filter((id) => next[id] && !isPillboxLoc(next[id]!)) }) : null));
          const lv = levelOfLoc(loc);
          const cave = isCaveLoc(loc);
          const roof = isRoofLoc(loc);
          items.push(
            action(cave ? t('screen.setupLevel.cave') : pb ? t('screen.setupLevel.pillbox', { count: pbCap }) : roof ? 'Set up on the rooftop' : lv ? t('screen.setupLevel.level', { level: lv }) : levels.some(isCaveLoc) ? t('screen.setupLevel.hill') : levels.some(isPillboxLoc) ? t('screen.setupLevel.outsidePillbox') : t('screen.setupLevel.ground'), () => { setPending(next); setError(null); }, {
              icon: cave ? '◒' : pb ? '▣' : roof || lv ? '▲' : '▼',
              disabled: !!err,
              hint: err ?? (roof ? `${who.length === 1 ? pieceLabel(env, who[0]) : t('screen.setupLevel.theseUnits', { n: who.length })} on the rooftop of the building (ASLRB B23.8)` : t('screen.setupLevel.hint', { who: who.length === 1 ? pieceLabel(env, who[0]) : t('screen.setupLevel.theseUnits', { n: who.length }), where: cave ? t('screen.setupLevel.inCave') : pb ? t('screen.setupLevel.inPillbox') : lv ? t('screen.setupLevel.onLevel', { level: lv }) : t('screen.setupLevel.onGround') })),
            }),
          );
        }
      }
      // Units placed here that a special rule lets set up hidden (S23 SSR 1; the Japanese 10%, SK4 8.1.8.5): the stack hides or
      // shows as one, with one entry. A Gun in it that may use HIP (SK4 6.4) hides by that, its crew with it, at no cost
      // to the rule's allowance; the other units by the rule.
      const hipGunsHere = gunTodo.filter((g) => swHexes[g.id] === hex && hipAllowed(g.id) && !hiddenByRule.some((id) => swAssign[g.id] === id));
      const hipCrews = new Set(hipGunsHere.map((g) => swAssign[g.id]).filter(Boolean));
      const ruleHere = todo.some((p) => hexOfLoc(pending[p.id] ?? '') === hex && hideable(p.id));
      const hideHere = todo.filter((p) => hexOfLoc(pending[p.id] ?? '') === hex && hideable(p.id) && !hipCrews.has(p.id));
      if (ruleHere && hideHere.length + hipGunsHere.length > 0) {
        const all = hideHere.every((p) => hiddenSet.has(p.id)) && hipGunsHere.every((g) => pendingHip.has(g.id));
        const quota = hiddenRule?.quota;
        items.push(
          action(all ? t('screen.setup.inTheOpen') : t('screen.setup.hidden'), () => {
            const next = new Set(hiddenFlipped);
            for (const p of hideHere) {
              if (!all === hiddenByDefault) next.delete(p.id);
              else next.add(p.id);
            }
            setHiddenFlipped(next);
            const open = new Set(openGuns);
            for (const g of hipGunsHere) {
              if (all) open.add(g.id);
              else open.delete(g.id);
            }
            setOpenGuns(open);
          }, {
            icon: '?',
            active: all,
            hint: (() => {
              const rule = hiddenRule?.rule ?? t('screen.setupHide.ssr');
              const one = hideHere.length === 1 && !hipGunsHere.length;
              let hint = one ? t(all ? 'screen.setupHide.showUnit' : 'screen.setupHide.hideUnit', { unit: pieceLabel(env, hideHere[0]), rule }) : t(all ? 'screen.setupHide.showStack' : 'screen.setupHide.hideStack', { rule });
              if (hipGunsHere.length) hint = t('screen.setupHide.gunHip', { hint });
              if (quota !== undefined) hint = t('screen.setupHide.quota', { hint, se: hiddenSe, count: quota });
              return hint;
            })(),
          }),
        );
      }
      // A Set DC of this draft here (full ASL A23.7): to another Location of the hex (an upper level, a known pillbox), its
      // detonator again, hidden or open, or taken back.
      if (setDcRule && !setDcLocked)
        for (const [i, x] of setDcDraft.entries()) {
          if (hexOfLoc(x.loc) !== hex) continue;
          for (const l of locationsOf(env, hex).filter((l) => l !== x.loc && (!isPillboxLoc(l) || !!pillboxKnownToSide(env, hex, placing.owner)))) {
            const next = setDcDraft.map((y, k) => (k === i ? { ...y, loc: l } : y));
            const why = plain(setDcPlaceIllegal(env, placing.owner, next.map((y) => ({ ...y, detonator: y.detonator || (setDcDetonators()[0]?.unit ?? '') }))));
            items.push(action(t('screen.setDc.toLoc', { loc: locWords(env, l) }), () => setSetDcDraft(next), { icon: '✸', disabled: !!why, hint: why ?? t('screen.setDc.toLocHint') }));
          }
          items.push(action(t('screen.setDc.chooseDetonator'), () => setSetDcDetFor(i), { icon: '▸', hint: t('screen.setDc.chooseDetonatorHint') }));
          if (setDcRule.hidden) items.push(action(x.hidden ? t('screen.setDc.inTheOpen') : t('screen.setDc.hidden'), () => setSetDcDraft(setDcDraft.map((y, k) => (k === i ? { ...y, hidden: !y.hidden } : y))), { icon: '◌', hint: x.hidden ? t('screen.setDc.inTheOpenHint') : t('screen.setDc.hiddenHint') }));
          items.push(action(t('screen.setDc.takeBack'), () => setSetDcDraft(setDcDraft.filter((_, k) => k !== i)), { icon: '↶' }));
        }
      // Fortification counters here (full ASL): hide or show them, set a roadblock's hexside or a pillbox's arc, take one back;
      // units placed here go beneath the foxhole, trench or Wire, or stay on top (B27.1, B27.51, B26.4).
      if (fortRule) {
        const here = pendingForts.map((c, i) => ({ c, i })).filter(({ c }) => c.hex === hex);
        for (const { c, i } of here) {
          const name = fortKindName(c);
          const mines = c.kind === 'mines';
          if (!fortLocked) {
            items.push(
              action(c.hidden ? t('screen.fortSetup.inTheOpen', { name }) : t('screen.fortSetup.hidden', { name }), () => changeFort(i, { hidden: !c.hidden }), {
                icon: '?',
                active: c.hidden,
                disabled: mines,
                hint: mines ? (c.mines?.known ? t('screen.fortSetup.knownMinesHint') : t('screen.fortSetup.minesHint')) : c.hidden ? t('screen.fortSetup.inTheOpenHint') : t('screen.fortSetup.hiddenHint'),
              }),
            );
            if (c.kind === 'roadblock') items.push(action(t('screen.fortSetup.roadblockSide'), () => setFortRingFor(i), { icon: '▬', hint: t('screen.fortSetup.roadblockSideHint') }));
            if (c.kind === 'pillbox') items.push(action(t('screen.fortSetup.pillboxFace'), () => setFortRingFor(i), { icon: '◠', hint: c.ca !== undefined ? t('screen.fortSetup.pillboxFaceHint', { arc: pillboxArcLabel(env, hex, c.ca) }) : t('screen.fortSetup.pillboxFaceHintNone') }));
            items.push(action(t('screen.fortSetup.takeBack', { name }), () => unplaceFort(i), { icon: '↩', hint: t('screen.fortSetup.takeBackHint') }));
          }
        }
        const cover = fortificationsHereOf(hex).find((c) => c.kind === 'foxhole' || c.kind === 'trench' || c.kind === 'ditch') ?? fortificationsHereOf(hex).find((c) => c.kind === 'wire');
        const unitsHere = todo.filter((p) => pending[p.id] === hex && !isSw(p.id) && !vehicleTodo.some((v) => v.id === p.id));
        if (cover && unitsHere.length) {
          const chosen = unitsHere.filter((p) => selected.has(p.id));
          const who = chosen.length ? chosen : unitsHere;
          const all = who.every((p) => pendingBeneath.has(p.id));
          const next = new Set(pendingBeneath);
          for (const p of who) if (all) next.delete(p.id);
          else next.add(p.id);
          const err = all ? null : plain(fortSetupIllegal(shownEnv, placing.owner, { type: 'setup.place', side: placing.owner, decisionId: placing.id, placements: pending, beneath: [...next].filter((id) => pending[id] && !isPillboxLoc(pending[id]!)) }));
          const room = cover.capacity ?? 1;
          const label = all
            ? (cover.kind === 'wire' ? t('screen.setupBeneath.onTopWire') : t('screen.setupBeneath.onTop', { name: fortKindName(cover) }))
            : cover.kind === 'wire' ? t('screen.setupBeneath.beneathWire') : cover.kind === 'foxhole' ? t('screen.setupBeneath.inFoxhole', { count: room }) : t('screen.setupBeneath.beneath', { name: fortKindName(cover) });
          const where = cover.kind === 'wire'
            ? t(all ? 'screen.setupBeneath.whereOnTopWire' : 'screen.setupBeneath.whereBeneathWire')
            : cover.kind === 'foxhole'
              ? (all ? t('screen.setupBeneath.whereOnTopFoxhole') : t('screen.setupBeneath.whereInFoxhole', { count: room }))
              : (all ? t('screen.setupBeneath.whereOnTopTrench') : t('screen.setupBeneath.whereBeneath', { name: fortKindName(cover) }));
          items.push(
            action(label, () => { setPendingBeneath(next); setError(null); }, {
              icon: all ? '▴' : '▾',
              active: all,
              disabled: !!err,
              hint: err ?? t('screen.setupLevel.hint', { who: who.length === 1 ? pieceLabel(env, who[0]) : t('screen.setupLevel.theseUnits', { n: who.length }), where }),
            }),
          );
        }
        // Full ASL: a vehicle may start beneath a trench or A-T Ditch (ASLRB B27.51), Hull Down and never moving (B27.52);
        // never beneath a foxhole (B27.1) or Wire (B26.43): the entry stays, greyed with the reason.
        const vehiclesHereNow = todo.filter((p) => pending[p.id] === hex && vehicleTodo.some((v) => v.id === p.id));
        const fortHere = fortificationsHereOf(hex).find((c) => c.kind === 'foxhole' || c.kind === 'trench' || c.kind === 'ditch') ?? fortificationsHereOf(hex).find((c) => c.kind === 'wire');
        if (fortHere)
          for (const v of vehiclesHereNow) {
            const on = pendingBeneath.has(v.id);
            const next = new Set(pendingBeneath);
            if (on) next.delete(v.id);
            else next.add(v.id);
            const err = on ? null : plain(fortSetupIllegal(shownEnv, placing.owner, { type: 'setup.place', side: placing.owner, decisionId: placing.id, placements: pending, beneath: [...next].filter((id) => pending[id] && !isPillboxLoc(pending[id]!)) }));
            const name = fortKindName(fortHere);
            items.push(
              action(t(on ? 'screen.setupBeneath.vehicleOnTop' : 'screen.setupBeneath.vehicleBeneath', { vehicle: pieceLabel(env, v).replace(/^\S+ /, ''), name }), () => { setPendingBeneath(next); setError(null); }, {
                icon: on ? '▴' : '▾',
                active: on,
                disabled: !!err,
                hint: err ?? (on ? t('screen.setupBeneath.vehicleOnTopHint') : t('screen.setupBeneath.vehicleBeneathHint', { name })),
              }),
            );
          }
      }
      // Concealment (SK4 8.3): the OB's counters go on stacks set up in Concealment Terrain, one per stack.
      if (concealmentOn) {
        // Full ASL: a vehicle may set up beneath an OB "?" too (ASLRB A12.2, A12.12).
        const here = todo.filter((p) => pending[p.id] === hex && !isSw(p.id) && (fullAsl || !vehicleTodo.some((v) => v.id === p.id)));
        if (here.length) {
          const all = here.every((p) => pendingConcealed.has(p.id));
          const terrainOk = concealable(here[0]!.id);
          const left = obConceal.total - obConceal.used - concealedStacks;
          items.push(
            action(all ? t('screen.setup.inTheOpen') : concealEntryLabel(left, obConceal.total), () => {
              const next = new Set(pendingConcealed);
              for (const p of here) {
                if (all) next.delete(p.id);
                else next.add(p.id);
              }
              setPendingConcealed(next);
            }, {
              icon: '?',
              active: all,
              disabled: !all && (!terrainOk || left <= 0),
              hint: concealEntryHint(fullAsl, { terrainOk, left, all, total: obConceal.total, vehicle: here.some((p) => vehicleTodo.some((v) => v.id === p.id)) }),
            }),
          );
        }
      }
      // Full ASL: more OB "?" on this hex, over the stack placed here or as a Dummy stack of two or more (ASLRB A12.11, A12.12).
      if (concealmentOn && fullAsl && statics.map.hex(hex)) {
        const n = pendingDummies[hex] ?? 0;
        const real = todo.some((p) => pending[p.id] === hex && pendingConcealed.has(p.id));
        const terrainOk = env.query('hex.concealmentTerrain', { hex }, false);
        const left = obConceal.total - obConceal.used - concealedStacks;
        const step = n === 0 && !real ? 2 : 1;
        const big58 = !!pendingDummies58[hex];
        // A Dummy stack sets up in the side's setup area, as a real one would (ASLRB A2.9).
        const outside = real ? null : czSetupAreaRefusal(env, placing!.owner, hex);
        items.push(
          action(t(step === 2 ? 'screen.dummy.addStack' : 'screen.dummy.add', { left: Math.max(0, left), total: obConceal.total }), () => setPendingDummies({ ...pendingDummies, [hex]: n + step }), {
            icon: '?',
            disabled: !terrainOk || left < step || big58 || !!outside,
            hint: !terrainOk ? t('screen.dummy.notTerrain') : outside ? t('screen.dummy.outside', { why: plain(outside)! }) : big58 ? t('screen.dummy.big58Here') : left < step ? t(step === 2 ? 'screen.dummy.notEnoughObStack' : 'screen.dummy.notEnoughOb', { total: obConceal.total }) : t('screen.dummy.addHint'),
          }),
        );
        if (n > 0) items.push(action(t('screen.dummy.takeBack'), () => setPendingDummies({ ...pendingDummies, [hex]: !real && n === 2 ? 0 : n - 1 }), { icon: '−', hint: !real && n === 2 ? t('screen.dummy.loneBack') : t('screen.dummy.oneBackTray') }));
        // 5/8" "?" (ASLRB A12.2, A12.11): Dummy stacks claiming a vehicle or an Emplaced Gun, faced on the map; a stack's OB "?" 5/8".
        const concealedHere = todo.filter((p) => pending[p.id] && hexOfLoc(pending[p.id]!) === hex && pendingConcealed.has(p.id));
        const holdsGun = concealedHere.some((u) => gunTodo.some((g) => swAssign[g.id] === u.id) || vehicleTodo.some((v) => v.id === u.id));
        const draft: CzDraft = { dummies: pendingDummies, dummies58: pendingDummies58, big: pendingBig, bigCa: pendingBigCa };
        for (const e of cz58SetupEntries(env, placing!.owner, hex, { left, total: obConceal.total, concealedHere: concealedHere.length, holdsGun, defaultCa: defaultVca(env, hex) }, draft))
          items.push(
            action(e.label, () => {
              if (e.next === 'face') {
                setCaTurret(false);
                setCaFor(`${CZ58_RING}${hex}`);
                return;
              }
              setPendingDummies58(e.next.dummies58);
              setPendingBig(e.next.big);
              setPendingBigCa(e.next.bigCa ?? {});
              // A 5/8" "?" just taken over Infantry alone: its Covered Arc is chosen on the map (ASLRB A12.2).
              if (e.key === 'cz58.big' && !e.active && !holdsGun) {
                setCaTurret(false);
                setCaFor(`${CZ58_RING}${hex}`);
              }
              setError(null);
            }, { icon: e.icon, disabled: e.disabled, hint: plain(e.hint) ?? e.hint, ...(e.active !== undefined ? { active: e.active } : {}) }),
          );
      }
      // Full ASL: the entering forces' OB "?" as Dummies waiting with them offboard, in their turn of entry (ASLRB A12.11).
      if (fullAsl && placing?.kind === OFFBOARD_SETUP_DECISION && !statics.map.hex(hex) && todo.some((p) => isPlacementHex(env, p, hex))) {
        const n = pendingDummies[hex] ?? 0;
        const real = todo.some((p) => pending[p.id] === hex && !isSw(p.id));
        const ob = entryCz(env, todo.map((p) => p.id));
        const left = ob.total - ob.used - Object.values(dummiesField).reduce((a, b) => a + b, 0) - Object.values(dummies58Field).reduce((a, d) => a + d.n, 0);
        const step = n === 0 && !real ? 2 : 1;
        items.push(
          action(t(step === 2 ? 'screen.dummy.addStack' : 'screen.dummy.add', { left: Math.max(0, left), total: ob.total }), () => setPendingDummies({ ...pendingDummies, [hex]: n + step }), {
            icon: '?',
            disabled: left < step,
            hint: left < step ? t(step === 2 ? 'screen.dummy.notEnoughEnteringStack' : 'screen.dummy.notEnoughEntering', { total: ob.total }) : t('screen.dummy.addEnteringHint'),
          }),
        );
        if (n > 0) items.push(action(t('screen.dummy.takeBack'), () => setPendingDummies({ ...pendingDummies, [hex]: !real && n === 2 ? 0 : n - 1 }), { icon: '−', hint: !real && n === 2 ? t('screen.dummy.loneBack') : t('screen.dummy.oneBack') }));
        // 5/8" Dummy stacks among the entering OB "?" (ASLRB A12.2, A12.11): claiming a vehicle, alone at their offboard hex.
        const d58 = pendingDummies58[hex];
        const without = Object.fromEntries(Object.entries(pendingDummies58).filter(([h]) => h !== hex));
        if (!d58) {
          const why = n > 0 || real ? t('screen.dummy.big58Alone') : left < 2 ? t('screen.dummy.notEnoughEnteringStack', { total: ob.total }) : null;
          items.push(action(t('screen.dummy.add58Vehicle', { left: Math.max(0, left), total: ob.total }), () => setPendingDummies58({ ...pendingDummies58, [hex]: { n: 2, claim: 'vehicle', ca: defaultVca(env, hex) } }), { icon: '?', disabled: !!why, hint: why ?? t('screen.dummy.add58VehicleHint') }));
        } else {
          items.push(action(t('screen.dummy.add58'), () => setPendingDummies58({ ...pendingDummies58, [hex]: { ...d58, n: d58.n + 1 } }), { icon: '+', disabled: left < 1, hint: left < 1 ? t('screen.dummy.noneLeftEntering', { total: ob.total }) : t('screen.dummy.add58Hint') }));
          items.push(action(t('screen.dummy.takeBack58'), () => setPendingDummies58(d58.n <= 2 ? without : { ...pendingDummies58, [hex]: { ...d58, n: d58.n - 1 } }), { icon: '−', hint: d58.n <= 2 ? t('screen.dummy.loneBack') : t('screen.dummy.oneBack58') }));
        }
      }
      // Vehicles placed here, one at a time (they never act together): point the hull (the turret
      // follows) and choose Crew Exposed or Buttoned Up (SK4 3.2.4, 7.7). A pile of them (offboard)
      // gets the selected one's entries and a ring to switch to another.
      const vehiclesHere = vehicleTodo.filter((x) => pending[x.id] === hex).sort((a, b) => Object.keys(state.pieces).indexOf(a.id) - Object.keys(state.pieces).indexOf(b.id));
      const chooser = vehicleChooser(hex, vehiclesHere);
      if (chooser) items.push(chooser);
      const vehicle = chosenVehicle(vehiclesHere);
      for (const v of vehicle ? [vehicle] : []) {
        const pile = vehiclesHere.length > 1;
        const hullCa = pendingCa[v.id] ?? defaultVca(env, hex);
        items.push(action(pile ? t('screen.vehicleSetup.faceVehicle', { vehicle: pieceLabel(env, v).replace(/^\S+ /, '') }) : t('screen.vehicleSetup.face'), () => { setCaTurret(false); setCaFor(v.id); }, { icon: '◠', hint: t('screen.vehicleSetup.vcaHint', { spine: spineLabel(env, hex, hullCa) }) }));
        // A turret may start pointing elsewhere than the hull (SK4 3.3.2: TCA and VCA are separate), to fire one way and
        // drive off another without turning first.
        if (vehicleDef(env, v)?.turret !== 'NT')
          items.push(action(vehicleEntry(v, pile, t('screen.vehicle.pointTurret')), () => { setCaTurret(true); setCaFor(v.id); }, { icon: '◎', hint: t('screen.vehicleSetup.tcaHint', { spine: spineLabel(env, hex, pendingTca[v.id] ?? hullCa) }) }));
        items.push(action(vehicleEntry(v, pile, pendingCe.has(v.id) ? t('screen.vehicle.buttonUp') : t('screen.vehicle.goCe')), () => toggleCe(v.id), { icon: pendingCe.has(v.id) ? t('screen.vehicle.buIcon') : t('screen.vehicle.ceIcon'), active: pendingCe.has(v.id), hint: t('screen.vehicleSetup.ceHint') }));
        if (canDigIn(v.id))
          items.push(action(vehicleEntry(v, pile, pendingDugIn.has(v.id) ? t('screen.vehicleSetup.notDugIn') : t('screen.vehicleSetup.digIn')), () => toggleDugIn(v.id), { icon: '⛏', active: pendingDugIn.has(v.id), hint: t('screen.vehicleSetup.digInHint', { drm: digInRule!.thDrm, rule: digInRule!.rule ?? t('screen.setupHide.ssr') }) }));
      }
    }

    // Full ASL: the owner orders his stack: the unit chosen is the top counter an enemy out of LOS sees (A12.16). A weapon
    // lies on the unit holding it (A4.43) and is never the stack's top counter on its own: no entry for one.
    if (fullAslRules && !placing && chosen.length === 1) {
      const unit = state.pieces[chosen[0]!];
      if (unit && unit.side === owner && unit.loc.kind === 'hex' && !isWeaponDef(defOf(env, unit))) {
        const err = plain(session.check({ type: 'stack.top', unit: unit.id }));
        items.push(action(t('screen.cz.putOnTop', { unit: pieceLabel(env, unit).replace(/^\S+ /, '') }), () => run({ type: 'stack.top', unit: unit.id }), { icon: '⤒', disabled: !!err, hint: err ?? t('screen.cz.putOnTopHint') }));
      }
    }

    // Concealment (SK4 8.3): the owner may drop a stack's "?" at any time.
    {
      const mine = unitsHere.filter((p) => p.side === owner && p.tags['concealed'] === true && !isWeaponDef(defOf(env, p)));
      if (mine.length && !placing) {
        const err = plain(session.check({ type: 'conceal.drop', units: mine.map((p) => p.id) }));
        items.push(action(t('screen.cz.drop'), () => run({ type: 'conceal.drop', units: mine.map((p) => p.id) }, true), { icon: '?', disabled: !!err, hint: err ?? (fullAslRules ? t('screen.cz.dropHintFull') : t('screen.cz.dropHint')) }));
      }
      // Full ASL: hidden units may come out beneath a "?" at any time, free (ASLRB A12.31; acting does it by itself).
      if (fullAslRules && !placing)
        for (const e of comeOutEntries(env, owner, unitsHere, (a) => plain(session.check(a as never)))) items.push(action(e.label, () => run(e.action as never, true), { icon: '?', disabled: e.disabled, hint: e.hint }));
      // Full ASL: the standing orders that answer this stack's windows (A12.14, A12.32, A12.41, A10.533, B9.324).
      if (fullAslRules && !placing && czMySides.includes(owner)) {
        const hidden = state.sides.length ? Object.values(state.pieces).filter((p) => p.side === owner && p.loc.kind === 'hex' && p.loc.hex === hex && p.tags['hip'] === true && !isWeaponDef(defOf(env, p))).map((p) => p.id) : [];
        // One submenu of their own, so they never mix with the stack's acts (Fire, its directors).
        const orders = czOrderEntries(env, hex, owner, cz.prefs(owner), hidden).map((e) => action(e.label, () => cz.setOrder(owner, e.key, e.patch), { icon: '⚑', active: e.active, hint: t('screen.cz.orderHint', { hint: e.hint }) }));
        if (orders.length) items.push(group(t('screen.cz.orders'), orders, { icon: '⚑', hint: t('screen.cz.ordersHint') }));
      }
      // Full ASL Snipers: the standing orders of the Sniper windows, on the Sniper counters (ASLRB A14.2, A14.21, A14.4).
      if (czMySides.includes(owner)) {
        const g = sniperOrderGroup(hex, [owner]);
        if (g) items.push(g);
      }
      // A12.15: Detection revealed only a SMC; the ATTACKER may overrun it (A4.15) or be forced back. Offered at that Location.
      if (decision.kind === CZ_OVR_DECISION && decision.owner === owner && hexOfLoc(String(decision.data?.['loc'] ?? '')) === hex) {
        const whoDef = statics.counters[String(decision.data?.['def'] ?? '')];
        const who = whoDef ? defLabel(whoDef) : t('screen.cz.smc');
        const mf = Number(decision.data?.['mf'] ?? 0);
        items.push(action(t('screen.cz.overrun', { who, mf }), () => run({ type: 'cz.ovr', ovr: true } as never, true), { icon: '»', hint: t('screen.cz.overrunHint', { who }) }));
        items.push(action(t('screen.cz.goBack'), () => run({ type: 'cz.ovr', ovr: false } as never, true), { icon: '↩', hint: t('screen.cz.goBackHint', { hex: hexLabel(String(decision.data?.['from'] ?? '')) }) }));
      }
      if (decision.kind === 'firstFire' && ms?.hex && hexOfLoc(ms.hex) === hex && legal.some((a) => a.type === 'cz.strip'))
        items.push(action(t('screen.cz.strip'), () => run({ type: 'cz.strip' } as never, true), { icon: '?', hint: t('screen.cz.stripHint') }));
    }

    if (decision.kind === 'phase' && phase === 'MPh') {
      // A Smoke Mortar fires into a hex 1 to 3 hexes from the moving AFV, in its LOS and TCA (SK4 7.5): offered on that hex.
      if (ms?.vehicle && ms.hex && hex !== ms.hex && statics.map.hex(hex) && statics.map.distance(ms.hex, hex) <= 3) {
        const mv = state.pieces[ms.units[0]!];
        const mvd = mv ? vehicleDef(env, mv) : null;
        const disp = mvd ? smokeDispenser(env, mvd) : undefined;
        if (disp?.kind === 'sM') {
          const err = plain(session.check({ type: 'vmove.smoke', target: hex }));
          items.push(
            action(t('screen.vehicleMove.smokeMortarHere', { n: disp.n }), () => run({ type: 'vmove.smoke', target: hex }, true), {
              icon: '☁',
              disabled: !!err,
              hint: err ?? t('screen.vehicleMove.smokeMortarHereHint', { n: disp.n }),
            }),
          );
        }
      }
      // Another of our vehicles here while a unit is still moving: it waits until that move ends (the engine refuses to
      // start it), so say so and offer the end of the move, as for a stack of Infantry.
      const waiting = ms ? vehiclesIn(hex).filter((p) => !ms.units.includes(p.id)) : [];
      if (ms && waiting.length) {
        const mover = ms.units.map((u) => pieceLabel(env, state.pieces[u])).join(', ');
        const endType = ms.vehicle ? 'vmove.end' : 'move.end';
        const endErr = plain(session.check({ type: endType }));
        const waiter = chosenVehicle(waiting) ?? waiting[0]!;
        items.push(action(t('screen.vehicleMove.moveWaiter', { vehicle: pieceLabel(env, waiter).replace(/^\S+ /, '') }), () => {}, { icon: '➜', disabled: true, hint: t('screen.vehicleMove.stillMoving', { mover, count: ms.units.length }) }));
        items.push(action(t('screen.vehicleMove.endMovers', { mover }), () => run({ type: endType }), { icon: '■', disabled: !!endErr, hint: endErr ?? t(ms.vehicle?.stopped ? 'screen.vehicleMove.endMoversDelayHint' : 'screen.vehicleMove.endMoversHint', { mover }) }));
      }
      // Vehicles here (SK3), one at a time: start one (or carry on in Motion), and CE/BU before it
      // moves. A pile of them (offboard) gets the selected one's entries and a ring to switch to another.
      if (!ms || ms.vehicle) {
        const vehiclesHere = vehiclesIn(hex);
        const chooser = ms ? null : vehicleChooser(hex, vehiclesHere);
        if (chooser) items.push(chooser);
        // Full ASL: a 5/8" Dummy stack moving as a vehicle is the mover here, its top "?" the vehicle (ASLRB A12.11).
        const dummyMover = ms?.vehicle && ms.czAs ? state.pieces[ms.units[0]!] : undefined;
        const dummyHere = dummyMover && (dummyMover.loc.kind === 'hex' || dummyMover.loc.kind === 'offboard') && dummyMover.loc.hex === hex ? dummyMover : undefined;
        const vehicle = ms ? (vehiclesHere.find((p) => ms.units[0] === p.id) ?? dummyHere) : chosenVehicle(vehiclesHere);
        // Full ASL: an own 5/8" Dummy stack here claiming a vehicle: "Moves as …" (ASLRB A12.11; Q&A [K33] to A9.8 & A12.11).
        if (!ms && fullAslRules) {
          const own = Object.values(state.pieces).filter((p) => p.side === owner && (p.loc.kind === 'hex' || p.loc.kind === 'offboard') && p.loc.hex === hex && !isWeaponDef(defOf(env, p)) && (isCz(p) || p.tags['concealed'] === true));
          const entries = movesAsEntries(env, owner!, own, (a) => plain(session.check(a as never)));
          if (entries.length === 1) items.push(action(entries[0]!.label, () => run(entries[0]!.action as never, true), { icon: '➜', disabled: entries[0]!.disabled, hint: entries[0]!.hint }));
          else if (entries.length) items.push(group(t('screen.vehicleMove.movesAs'), entries.map((e) => action(e.label, () => run(e.action as never, true), { disabled: e.disabled, hint: e.hint })), { icon: '➜', hint: t('screen.vehicleMove.movesAsHint') }));
        }
        for (const v of vehicle ? [vehicle] : []) {
          const err = plain(session.check({ type: 'vmove.start', vehicle: v.id }));
          const moving = !!ms && ms.units[0] === v.id;
          const pile = !moving && vehiclesHere.length > 1;
          if (!moving || ms.vehicle?.stopped)
            items.push(
              action(moving ? (ms.vehicle?.startMp === undefined && !ms.hexesEntered ? t('screen.vehicleMove.start') : t('screen.vehicleMove.startAgain')) : vehicleEntry(v, pile, v.tags['motion'] ? t('screen.vehicleMove.carryOn') : t('screen.vehicleMove.startLower')), () => run({ type: 'vmove.start', vehicle: v.id }, true), {
                icon: '➜',
                disabled: !!err,
                hint: err ?? (v.tags['bog'] ? t('screen.vehicleMove.bogHint') : moverDef(env, v)!.redMp ? t('screen.vehicleMove.redMpHint') : t('screen.vehicleMove.startHint')),
              }),
            );
          // Stay where it is, stopped, without the start MP: Delay, fire Bounding First Fire or use its smoke dispenser
          // first, and start later or not at all (ASLRB D3.3; SK4 3.3.2.2, 7.6). Shown greyed with its reason only for a
          // vehicle that could otherwise act, so a vehicle in Motion or one that fired does not grow a dead entry.
          if (!moving && v !== dummyHere && !v.tags['motion'] && v.loc.kind === 'hex') {
            const why = plain(session.check({ type: 'vmove.begin', vehicle: v.id }));
            items.push(
              action(vehicleEntry(v, pile, t('screen.vehicleMove.stayPut')), () => run({ type: 'vmove.begin', vehicle: v.id }, true), {
                icon: '⏸',
                disabled: !!why,
                hint: why ?? t('screen.vehicleMove.stayPutHint'),
              }),
            );
          }
          // A Dummy stack claims no status (Q&A [Probst] to ASLRB A12.2): no CE/BU.
          if (v !== dummyHere) items.push(ceEntry(v, pile));
        }
        // Two friendly vehicles left in one hex at the end of the MPh: the owner flips one, whichever he picks, to its wreck side (SK4 3.3.2).
        for (const id of wreckChoices(vehiclesHere, (a) => session.check(a))) {
          const v = state.pieces[id]!;
          items.push(action(vehicleEntry(v, vehiclesHere.length > 1, t('screen.vehicleMove.wreck')), () => run({ type: 'vmove.wreck', vehicle: v.id }, true), { icon: '✕', hint: t('screen.vehicleMove.wreckHint') }));
        }
      }
      if (ms?.vehicle) {
        const woods = woodsEntry(hex);
        if (woods) items.push(...woods);
        const v = state.pieces[ms.units[0]!]!;
        const vd = moverDef(env, v)!;
        // Declaring more MP than needed (SK4 3.3.2) is not open into woods (half or all, above) or a building (half its
        // printed MP, ASLRB B23.41).
        if (!vehicleEntryTerrain(env, ms, hex) && legal.some((a) => a.type === 'move.step' && a['to'] === hex && !a['bypass'])) {
          const minimum = env.query('move.stepCost', { ms, to: hex }, 0);
          const left = mfLeft(v.id);
          const enterAll = { type: 'move.step', to: hex, declared: left } as const;
          if (left > minimum && session.check(enterAll) === null) {
            items.push(action(t('screen.vehicleMove.enterAll', { mp: left }), () => run(enterAll, true), {
              icon: '■',
              hint: t('screen.vehicleMove.enterAllHint'),
            }));
          }
        }
        const at = ms.hex ?? ms.off ?? hex;
        if (!ms.vehicle.stopped) {
          const err = plain(session.check({ type: 'vmove.stop' }));
          items.push(action(ms.vehicle.freeStop ? t('screen.vehicleMove.stopFree') : t('screen.vehicleMove.stop'), () => run({ type: 'vmove.stop' }, true), { icon: '■', disabled: !!err, hint: err ?? t('screen.vehicleMove.stopHint') }));
        } else {
          // Delay (SK4 3.3.2): any number of MP in one go, with one Defensive First Fire window for the lot.
          const err = plain(session.check({ type: 'vmove.delay', mp: 1 }));
          const left = mfLeft(v.id);
          const delayHint = t('screen.vehicleMove.delayHint');
          if (err) items.push(action(t('screen.vehicleMove.delay'), () => {}, { icon: '⏱', disabled: true, hint: err }));
          else
            items.push(
              group(
                t('screen.vehicleMove.delay'),
                [
                  ...[1, 2, 3, 5, 10].filter((n) => n < left).map((n) => action(t('screen.vehicleMove.delayMp', { n }), () => run({ type: 'vmove.delay', mp: n }, true), { hint: t('screen.vehicleMove.delayMpHint', { n, left: left - n }) })),
                  action(t('screen.vehicleMove.delayAll', { n: left }), () => run({ type: 'vmove.delay', mp: left }, true), { hint: t('screen.vehicleMove.delayAllHint') }),
                ],
                { icon: '⏱', hint: delayHint },
              ),
            );
        }
        // Hull and turret facing: a ring of hexspines around the vehicle to click (SK4 3.2.4).
        const vca = moverVca(env, v);
        const tca = Number(v.tags['ca'] ?? vca);
        items.push(
          action(
            t('screen.vehicle.turnHull'),
            () => setRing({ hex: at, piece: v.id, what: t('screen.ca.vehicle'), current: vca, note: t('screen.vehicleMove.hullNote'), action: (spine) => (spine === vca ? null : { type: 'vmove.turn', vca: spine }) }),
            { icon: '◠', hint: t('screen.vehicleMove.vcaHint', { spine: spineLabel(env, at, vca) }) },
          ),
        );
        if (vd.turret !== 'NT')
          items.push(
            action(
              t('screen.vehicle.pointTurret'),
              () => setRing({ hex: at, piece: v.id, what: t('screen.ca.turret'), turret: true, current: tca, note: t('screen.vehicleMove.turretNote'), action: (spine) => (spine === tca ? null : { type: 'vmove.turret', tca: spine }) }),
              { icon: '◎', hint: t('screen.vehicleMove.tcaHint', { spine: spineLabel(env, at, tca) }) },
            ),
          );
        // Bounding First Fire (SK4 3.3.2.2), one entry: the MA's shots (then click the target hex) and the MGs together.
        const bff: WheelItem[] = [];
        if (ms.hex && vd.ma && !v.tags['malf'] && !v.tags['maDisabled']) {
          const opts = shotOptions(env, v.id, 'bounding').filter((o) => o.type !== 'ATT' && o.type !== 'IFE');
          // From the vehicle's move so far, as the engine judges it: its MGs firing first leave the MA free to fire (SK4 3.3.2.2).
          const bffErr = maBffRefusal(env, v.id);
          const ma = `${vd.ma.caliber}${vd.ma.barrel ?? ''}`;
          if (bffErr) bff.push(action(ma, () => {}, { disabled: true, hint: bffErr }));
          else bff.push(...opts.map((o) => action(`${ma} · ${o.label}`, () => declareGun(v.id, o.type, false, o.ammo), { hint: o.hint, disabled: !o.available })));
        }
        const vdDisp = smokeDispenser(env, vd);
        if (ms.hex && vdDisp) {
          const disp = vdDisp;
          if (disp.kind === 'sM') {
            // A Smoke Mortar never smokes its own hex: the entry is on the target hex (above).
            const anyErr = plain(session.check({ type: 'vmove.smoke', target: '' }));
            const own = anyErr && !/Choose a hex|reaches 1 to 3|not on the map/i.test(anyErr) ? anyErr : null;
            items.push(action(t('screen.vehicleMove.smokeMortar', { n: disp.n }), () => {}, { icon: '☁', disabled: true, hint: own ?? t('screen.vehicleMove.smokeMortarHint') }));
          } else {
            const smErr = plain(session.check({ type: 'vmove.smoke' }));
            items.push(action(t('screen.vehicleMove.smokeDispenser', { kind: disp.kind, n: disp.n }), () => run({ type: 'vmove.smoke' }, true), { icon: '☁', disabled: !!smErr, hint: smErr ?? t('screen.vehicleMove.smokeDispenserHint', { n: disp.n }) }));
          }
        }
        if (ms.hex) {
          const mgs = vehicleMgsReady(v);
          const hint = t('screen.bff.mgsHint');
          if (mode === 'bffMg') bff.push(action(t('screen.bff.cancel'), () => { setMode('normal'); setBffMgs([]); }, { active: true, hint }));
          else if (mgs.length) {
            const pick = (ws: Piece[]) => () => { setMode('bffMg'); setBffMgs(ws.map((w) => w.id)); };
            bff.push(action(t('screen.bff.mgs', { mgs: mgLabel(mgs) }), pick(mgs), { hint: mgs.length > 1 ? t('screen.bff.mgsHintMany') : hint }));
            // Or one MG on its own (the BMG through the hull's arc, the CMG through the turret's).
            if (mgs.length > 1) bff.push(...mgs.map((w) => action(t('screen.bff.mgOnly', { mg: mgLabel([w]) }), pick([w]), { hint })));
          }
          // An MG the crew's posture bars (a Buttoned Up AAMG) stays on the menu, greyed with the reason.
          if (mode !== 'bffMg')
            for (const w of vehicleMgsUnfired(v)) {
              const why = vehicleMgUnavailable(env, w.id);
              if (why) bff.push(action(`${mgLabel([w])}`, () => {}, { disabled: true, hint: why }));
            }
        }
        if (bff.length)
          items.push(
            group(t('screen.bff.group'), bff, {
              icon: '✦',
              hint: t('screen.bff.groupHint', { from: vd.turret === 'NT' ? 5 : 4, to: vd.turret === 'NT' ? 7 : 6 }),
            }),
          );
        const exits = legal.filter((a) => a.type === 'move.exit' && ms.units.includes(a['unit'] as string));
        if (exits.length) items.push(group(t('screen.vehicleMove.exit'), exits.map((a) => action(pieceLabel(env, state.pieces[a['unit'] as string]), () => run(a))), { icon: '⇥', hint: t('screen.vehicleMove.exitHint') }));
        // Off the map by an ordinary step (a Recalled AFV at its friendly board edge, SK4 7.10).
        else if (ms.hex === hex)
          for (const to of offboardSteps.split(',').filter((o) => o && statics.map.offboardNeighbors(o).onboard.includes(hex)))
            items.push(action(t('screen.vehicleMove.exitMp', { mp: env.query('move.stepCost', { ms, to }, 1) }), () => run({ type: 'move.step', to }, true), { icon: '⇥', hint: t('screen.vehicleMove.exitEdgeHint') }));
        if (fullAslRules) {
          const checkFn = (a: Record<string, unknown>) => plain(session.check(a as never));
          for (const e of [...movingVehicleChapterDEntries(env, ms, hex, checkFn), ...movingVehicleAdExtrasEntries(env, ms, hex, checkFn)]) {
            if ('items' in e) items.push(group(e.label, e.items.map((x) => action(x.label, () => run(x.action as never, true), { icon: x.icon, disabled: x.disabled, hint: x.hint })), { icon: e.icon, hint: e.hint }));
            else items.push(action(e.label, () => run(e.action as never, true), { icon: e.icon, disabled: e.disabled, hint: e.hint }));
          }
        }
        const endErr = plain(session.check({ type: 'vmove.end' }));
        items.push(action(ms.vehicle.stopped ? t('screen.vehicleMove.endStopped') : t('screen.vehicleMove.endInMotion'), () => run({ type: 'vmove.end' }), { icon: '■', disabled: !!endErr, hint: endErr ?? (ms.vehicle.stopped ? t('screen.vehicleMove.endStoppedHint') : t('screen.vehicleMove.endInMotionHint')) }));
        // Taken up without starting and nothing done yet: it may be put back and act later this phase.
        if (session.check({ type: 'move.cancel' }) === null)
          items.push(action(t('screen.move.cancel'), () => cancelMove(), { icon: '↶', hint: t('screen.vehicleMove.cancelHint') }));
      } else if (!ms) {
        // Full ASL Chapter D (Vehicles) & Chapters A–G completion actions.
        if (fullAslRules && owner) {
          const checkFn = (a: Record<string, unknown>) => plain(session.check(a as never));
          for (const e of [...hexVehicleChapterDEntries(env, hex, owner, phase, ms, checkFn), ...hexAdExtrasEntries(env, hex, owner, phase, ms, checkFn), ...hexEfgEntries(env, hex, owner, phase, ms, checkFn)]) {
            if ('items' in e) items.push(group(e.label, e.items.map((x) => action(x.label, () => run(x.action as never, true), { icon: x.icon, disabled: x.disabled, hint: x.hint })), { icon: e.icon, hint: e.hint }));
            else items.push(action(e.label, () => run(e.action as never, true), { icon: e.icon, disabled: e.disabled, hint: e.hint }));
          }
        }
        // Full ASL: the Human Wave (ASLRB A25.23): drawn up on the map from a leader's wheel, then each Impulse's actions.
        items.push(...hwItems(hex, own));
        // A Japanese leader may lead a Banzai Charge (SK4 8.1.8.6): the panel takes the target and the units.
        if (!banzaiState(env) && !banzaiDraft) {
          const leaders = own.filter((id) => {
            const p = state.pieces[id]!;
            return defOf(env, p).kind === 'leader' && isJapanese(env, p) && p.tags['broken'] !== true && p.tags['pinned'] !== true && p.tags['moved'] === undefined && p.tags['banzai'] === undefined;
          });
          const candidates = owner ? banzaiCandidates(env, owner) : [];
          for (const l of leaders) {
            // The leader's hex starts ticked: the units there that may charge. A leader who may not (over his IPC) is greyed with why.
            const why = candidates.find((c) => c.id === l)?.why ?? null;
            const mates = [l, ...candidates.filter((c) => c.id !== l && c.why === null && own.includes(c.id)).map((c) => c.id)];
            items.push(
              action(t('screen.banzaiWheel.charge', { leader: pieceLabel(env, state.pieces[l]).replace(/^\S+ /, '') }), () => setBanzaiDraft({ leader: l, units: mates, target: null }), {
                icon: '!',
                disabled: !!why,
                hint: why ?? t('screen.banzaiWheel.chargeHint'),
              }),
            );
          }
        }
        // Full ASL Sewer Movement (ASLRB B8.4): enter from a usable Manhole Location or move from a Sewer Location.
        if (sewersParams(env) && owner && !sewerState(env).pendingLost) {
          const sewerEligible = unitsHere
            .filter(
              (p) =>
                p.side === owner &&
                p.loc.kind === 'hex' &&
                p.loc.sub === 'sewer' &&
                (mmc(env, p) || smc(env, p)) &&
                p.tags['broken'] !== true &&
                p.tags['moved'] === undefined &&
                p.tags['fire'] === undefined &&
                p.tags['firedSw'] === undefined,
            )
            .map((p) => p.id);
          const sewerSelected = chosen.filter((id) => sewerEligible.includes(id));
          const sewerMovers = sewerSelected.length ? sewerSelected : sewerEligible;
          if (sewerMovers.length > 0) {
            const dests = sewerDestinations(env, hex, owner, true, sewerMovers);
            if (dests.length > 0) {
              items.push(
                group(
                  'Sewer Movement…',
                  dests.map((to) => {
                    const why = plain(sewerEnterIllegal(env, sewerMovers, owner, to));
                    return action(`→ ${hexLabel(to)}`, () => run({ type: 'sewer.enter', units: sewerMovers, to }, true), {
                      disabled: !!why,
                      hint: why ?? `Move in Sewer to ${hexLabel(to)} (ASLRB B8.41)`,
                    });
                  }),
                  { icon: '⬇', hint: 'Move from this Sewer Location to a new Sewer Location ≤ 3 hexes away (ASLRB B8.41)' },
                ),
              );
            }
          }
          if (manholeUsable(env, hex)) {
            const manholeEligible = unitsHere
              .filter(
                (p) =>
                  p.side === owner &&
                  p.loc.kind === 'hex' &&
                  !p.loc.level &&
                  !p.loc.sub &&
                  (mmc(env, p) || smc(env, p)) &&
                  p.tags['broken'] !== true &&
                  p.tags['moved'] === undefined &&
                  p.tags['fire'] === undefined &&
                  p.tags['firedSw'] === undefined,
              )
              .map((p) => p.id);
            const manholeSelected = chosen.filter((id) => manholeEligible.includes(id));
            const manholeMovers = manholeSelected.length ? manholeSelected : manholeEligible;
            if (manholeMovers.length > 0) {
              const dests = sewerDestinations(env, hex, owner, false, manholeMovers);
              const needsTc = !sewersParams(env)?.sides?.includes(owner);
              if (dests.length > 0) {
                items.push(
                  group(
                    sewerMovers.length > 0 ? 'Enter Sewer from Manhole…' : 'Sewer Movement…',
                    dests.map((to) => {
                      const why = plain(sewerEnterIllegal(env, manholeMovers, owner, to));
                      return action(`→ ${hexLabel(to)}${needsTc ? ' (4TC)' : ''}`, () => run({ type: 'sewer.enter', units: manholeMovers, to }, true), {
                        disabled: !!why,
                        hint: why ?? (needsTc ? `Enter Sewer toward ${hexLabel(to)} — 4TC required by a Good Order leader (ASLRB B8.4, B8.41)` : `Enter Sewer toward ${hexLabel(to)} (ASLRB B8.4, B8.41)`),
                      });
                    }),
                    {
                      icon: '⬇',
                      hint: needsTc ? 'Enter the Manhole for Sewer Movement (4TC required by a Good Order leader; ASLRB B8.4)' : 'Enter the Manhole for Sewer Movement (ASLRB B8.4, B8.41)',
                    },
                  ),
                );
              }
            }
          }
        }
        // Full ASL Tunnels (ASLRB B8.61): units in tunnel transit may emerge into the destination hex during the MPh.
        if (fullAslRules && owner) {
          for (const e of tunnelEntries(env, hex, owner, [], phase, (a) => plain(session.check(a as never)))) {
            if ('items' in e) items.push(group(e.label, e.items.map((x) => action(x.label, () => run(x.action as never, true), { icon: x.icon, disabled: x.disabled, hint: x.hint })), { icon: e.icon, hint: e.hint }));
            else items.push(action(e.label, () => run(e.action as never, true), { icon: e.icon, disabled: e.disabled, hint: e.hint }));
          }
        }
        // S71 SSR 2: a Japanese unit with a DC may charge an AFV alone, then attack it in CC (CCV 5, -3).
        // Offered without the LOS requirement, which is checked when the charge is declared (ASLRB A6.11).
        const dcCharges = owner ? dcChargeOptions(env, owner, { skipLos: true }).filter((a) => own.includes(a.leader)) : [];
        if (dcCharges.length)
          items.push(
            group(
              t('screen.dcCharge.group'),
              dcCharges.map((a) => {
                const v = state.pieces[a['vehicle'] as string]!;
                return action(t('screen.dcCharge.entry', { unit: pieceLabel(env, state.pieces[a['leader'] as string]).replace(/^\S+ /, ''), vehicle: pieceLabel(env, v).replace(/^\S+ /, ''), hex: hexLabel(a['target'] as string) }), () => run(a), {
                  hint: t('screen.dcCharge.entryHint'),
                });
              }),
              { icon: '!', hint: t('screen.dcCharge.groupHint') },
            ),
          );
        items.push(...setDcItems(hex));
        // Infantry movement only: vehicles start with their own entries above (SK4 3.3.2).
        const units = chosen.length ? chosen.filter((id) => !isVehiclePiece(id)) : own.filter((id) => !isVehiclePiece(id));
        if (units.length) {
          const start = (dt: boolean, as: boolean) => run({ type: 'move.start', units, doubleTime: dt, assault: as }, true);
          // A Gun in the stack is pushed, not carried: manhandling (SK4 6.5).
          const guns = units.flatMap((u) => swHeldBy(state, u)).filter((w) => gunDef(env, w));
          for (const g of guns) {
            const err = plain(session.check({ type: 'move.start', units, manhandle: g.id }));
            items.push(
              action(units.length > 1 ? t('screen.infantryMove.manhandleMany', { gun: pieceLabel(env, g).replace(/^\S+ /, ''), n: units.length }) : t('screen.infantryMove.manhandle', { gun: pieceLabel(env, g).replace(/^\S+ /, '') }), () => run({ type: 'move.start', units, manhandle: g.id }, true), {
                icon: '⚙',
                disabled: !!err,
                hint: err ?? t('screen.infantryMove.manhandleHint', { m: gunDef(env, g)!.m }),
              }),
            );
          }
          // A stack an SSR halts (S64 SSR 3: `unit.actionIllegal`) gets its reason on the greyed entries.
          const haltedMove = plain(actionIllegal(env, units));
          const moveErr = plain(session.check({ type: 'move.start', units })) ?? haltedMove;
          // Early War Doctrine (ASLRB A25.212): moving Infantry first costs an unmoved AFV its move; the entries say so.
          const ewd = ewdMoveHint(env, owner!, units);
          const ewdHint = (h: string) => (ewd ? t('screen.infantryMove.ewdHint', { ewd, hint: h }) : h);
          items.push(action(units.length > 1 ? t('screen.infantryMove.moveMany', { n: units.length }) : t('screen.infantryMove.move'), () => start(false, false), { icon: '➜', disabled: !!moveErr, ...(moveErr ? { hint: moveErr } : ewd ? { hint: ewd } : {}) }));
          // No Double Time while CX, wounded, or in the MPh that took the CX counter off (SK1 3.3).
          const dtErr = plain(session.check({ type: 'move.start', units, doubleTime: true }));
          // Each unit announces its own Double Time (SK1 3.3): the stack moves together, only the units named Double Timing.
          const dtSome = (dtUnits: PieceId[]) => {
            const why = haltedMove ?? moveErr ?? plain(session.check({ type: 'move.start', units, doubleTime: true, dtUnits }));
            const label = (u: PieceId) => pieceLabel(env, state.pieces[u]).replace(/^\S+ /, '');
            const named = dtUnits.length === 1 ? `only ${label(dtUnits[0]!)}` : `all but ${label(units.find((u) => !dtUnits.includes(u))!)}`;
            return action(named, () => run({ type: 'move.start', units, doubleTime: true, dtUnits }, true), {
              disabled: !!why,
              hint: why ?? ewdHint(`${dtUnits.map(label).join(', ')} ${dtUnits.length > 1 ? 'Double Time and become' : 'Double Times and becomes'} CX (+2 MF); the rest move with their own MF (SK1 3.3)`),
            });
          };
          const dtSomeItems = units.length > 1 ? [...units.map((u) => dtSome([u])), ...(units.length > 2 ? units.map((u) => dtSome(units.filter((x) => x !== u))) : [])] : [];
          items.push(
            group(t('screen.infantryMove.moveAs'), [
              action(t('screen.infantryMove.doubleTime'), () => start(true, false), { disabled: !!haltedMove || (!!dtErr && !moveErr), hint: haltedMove ?? (dtErr && !moveErr ? dtErr : ewdHint(t('screen.infantryMove.doubleTimeHint'))) }),
              ...(dtSomeItems.length ? [group('Double Time some…', dtSomeItems, { icon: '»', hint: 'Only some of the stack Double Time; the stack moves at the MF of its slowest unit (SK1 3.3)' })] : []),
              action(t('screen.infantryMove.assault'), () => start(false, true), { disabled: !!haltedMove, hint: haltedMove ?? ewdHint(t('screen.infantryMove.assaultHint')) }),
              // Full ASL Dash (ASLRB A4.63): start the move, then pick the end hex beyond the road.
              ...(fullAslRules
                ? (() => {
                    const road = statics.map.neighbors(hex).some((h) => (statics.map.hex(h)?.features ?? []).some((f) => f === 'road' || f.startsWith('road:')));
                    const why = haltedMove ?? moveErr ?? (road ? null : t('screen.infantryMove.dashNoRoad'));
                    return [action(t('screen.infantryMove.dash'), () => { start(false, false); setMode('dash'); }, { disabled: !!why, hint: why ?? ewdHint(t('screen.infantryMove.dashHint')) })];
                  })()
                : []),
            ], { icon: '⚑' }),
          );
          // Full ASL: a concealed stack splits (A12.11): "Split off…" a unit, then how many of the stack's "?" go with it (the
          // engine adds the moving part's own new "?"); or, from a Dummy stack, some of its "?" alone. A choice that would
          // leave a lone "?" is greyed with the engine's reason (A12.1 footnote 18).
          const czHere = fullAslRules ? units.filter((u) => isCz(state.pieces[u])).sort() : [];
          if (czHere.length && units.length > 1) {
            const real = units.filter((u) => !czHere.includes(u));
            const entry = (label: string, ids: PieceId[], hint: string) => {
              const why = plain(session.check({ type: 'move.start', units: ids }));
              return action(label, () => run({ type: 'move.start', units: ids }, true), { disabled: !!why, hint: why ?? hint });
            };
            const children = real.length
              ? real.map((u) =>
                  group(
                    pieceLabel(env, state.pieces[u]).replace(/^\S+ /, ''),
                    Array.from({ length: czHere.length + 1 }, (_, n) =>
                      entry(n === 0 ? t('screen.split.ownNew') : t('screen.split.withN', { n }), [u, ...czHere.slice(0, n)], n === 0 ? t('screen.split.ownNewHint') : t('screen.split.withNHint', { n })),
                    ),
                    { hint: t('screen.split.unitHint') },
                  ),
                )
              : Array.from({ length: czHere.length - 1 }, (_, k) => entry(t('screen.split.dummies', { n: k + 1 }), czHere.slice(0, k + 1), t(k === 0 ? 'screen.split.dummiesFirstHint' : 'screen.split.dummiesHint', { n: k + 1, stay: czHere.length - k - 1 })));
            items.push(group(t('screen.split.group'), children, { icon: '⑂', hint: t('screen.split.groupHint') }));
            // A Dummy stack moves "as if it contains a real unit" (A12.11): it may claim a leader's bonus.
            if (!real.length) {
              const why = plain(session.check({ type: 'move.start', units }));
              items.push(action(t('screen.split.asLeader'), () => run({ type: 'move.start', units, czLeader: true } as never, true), { icon: '★', disabled: !!why, hint: why ?? t('screen.split.asLeaderHint') }));
            }
          }
          if (own.length > 1) items.push(selectAll);
        } else {
          // Units here that may not start because of a Gun they hold and cannot push: Move greyed with the reason, next to
          // the Drop that frees them (SK4 4.0: dropped before expending MF, the Gun was never possessed this phase).
          const stuck = Object.values(state.pieces).filter((p) => p.side === owner && p.loc.kind === 'hex' && p.loc.hex === hex && !p.tags['moved'] && !isVehiclePiece(p.id) && swHeldBy(state, p.id).some((w) => gunDef(env, w)));
          const why = stuck.length ? plain(session.check({ type: 'move.start', units: stuck.map((p) => p.id) })) : null;
          if (why) items.push(action(t('screen.infantryMove.move'), () => {}, { icon: '➜', disabled: true, hint: why }));
        }
      } else {
        const movers = ms.units.map((u) => state.pieces[u]!);
        // SK1 3.3: the stack may break up. Ticked units in the stack card pick who stops and who goes on.
        const ticked = ms.units.filter((u) => selected.has(u));
        const names = (ids: PieceId[]) => ids.map((u) => pieceLabel(env, state.pieces[u])).join(', ');
        // Another stack of ours here: it can start only once the moving one has finished (one stack moves at a time).
        const idle = own.filter((id) => !ms.units.includes(id) && !isVehiclePiece(id) && !state.pieces[id]!.tags['moved']);
        const elsewhere = ms.hex !== hex;
        const thereHex = ms.hex ? hexLabel(ms.hex) : null;
        // A hex the moving stack would step into: its wheel offers the step itself (a click makes it too), greyed with the
        // engine's reason where it may not, so a right-click on the destination never offers only End move and Cancel move.
        const into = moveIntoEntry(env, ms, hex, stepTarget(ms, hex), legal, (a) => plain(session.check(a as never)));
        if (into) items.push(action(into.label, () => run({ type: 'move.step', to: hex }, true), { icon: '➜', ...(into.disabled ? { disabled: true } : {}), hint: into.hint }));
        // Full ASL: beneath the foxhole or trench of the stack's hex, or out of it, for a MF of its own (ASLRB B27.4).
        const se = !elsewhere && fullAslRules ? stackEntrenchment(env, ms) : null;
        if (se) {
          const beneath = !se.beneath;
          const whyEnt = plain(session.check({ type: 'move.entrenchment', beneath }));
          const name = entrenchmentName(se.counter);
          items.push(
            action(t(beneath ? 'screen.entrenchMove.into' : 'screen.entrenchMove.outOf', { name, mf: se.mf }), () => run({ type: 'move.entrenchment', beneath }, true), {
              icon: beneath ? '⌂' : '⬆',
              disabled: !!whyEnt,
              hint: whyEnt ?? (beneath ? (se.mf === 0 ? t('screen.entrenchMove.intoFreeHint') : t('screen.entrenchMove.intoHint')) : t('screen.entrenchMove.outOfHint')),
            }),
          );
        }
        // Full ASL: open A-T mines in the stack's hex, removed by a MF of Infantry at the end of the MPh (ASLRB B28.53).
        if (!elsewhere && fullAslRules && !ms.vehicle && ms.hex && removeMinesIllegal(env) !== `No A-T mines in full view in ${ms.hex} (ASLRB B28.53)`) {
          const why = plain(removeMinesIllegal(env));
          items.push(action(t('screen.infantryMove.removeMines'), () => run({ type: 'move.removeMines' }, true), { icon: '✂', disabled: !!why, hint: why ?? t('screen.infantryMove.removeMinesHint') }));
        }
        // Full ASL: units on top of the Wire of the stack's hex get beneath it by a Wire Exit dr each (ASLRB B26.4).
        const sw = !elsewhere && fullAslRules ? stackWire(env, ms) : null;
        if (sw && sw.onTop.length) {
          items.push(
            action(t('screen.infantryMove.wire'), () => run({ type: 'move.wire' }, true), {
              icon: '⌇',
              disabled: !!sw.refusal,
              hint: sw.refusal ?? t('screen.infantryMove.wireHint'),
            }),
          );
        }
        // Full ASL: Double Time declared during the move (ASLRB A4.5 EXC), and a Dash across the road (A4.63).
        if (!elsewhere && fullAslRules && !ms.vehicle) {
          const dts = lateDoubleTimeEntries(env);
          const dtItem = (d: (typeof dts)[number]) => action(d.label, () => run({ type: 'move.doubleTime', units: d.units }, true), { icon: '»', disabled: !!d.disabled, hint: d.disabled ?? t('screen.infantryMove.lateDoubleTimeHint') });
          if (dts.length === 1) items.push(dtItem(dts[0]!));
          else if (dts.length) items.push(group(t('screen.infantryMove.lateDoubleTime'), dts.map(dtItem), { icon: '»' }));
          const de = dashEntry(env);
          if (de) items.push(action(de.label, () => setMode(mode === 'dash' ? 'normal' : 'dash'), { icon: '⇢', active: mode === 'dash', disabled: !!de.disabled, hint: de.disabled ?? de.hint }));
          // Searching (ASLRB A12.152): one MF more where the stack stands, its last act; greyed with the engine's reason.
          const se = searchEntry(env, plain(session.check({ type: 'move.search' })));
          if (se) items.push(action(se.label, () => run({ type: 'move.search' }), { icon: '⌕', disabled: !!se.disabled, hint: se.disabled ?? se.hint }));
        }
        // A move the rules forbid to end yet (full ASL: a berserk charge, ASLRB A15.431) keeps its entry, greyed with the reason.
        const endWhy = plain(session.check({ type: 'move.end' }));
        const endOpts = (hint?: string) => ({ icon: '■', ...(endWhy ? { disabled: true, hint: endWhy } : hint ? { hint } : {}) });
        if (elsewhere && idle.length) {
          items.push(action(t('screen.infantryMove.move'), () => {}, { icon: '➜', disabled: true, hint: thereHex ? t('screen.infantryMove.stillMovingIn', { units: names(ms.units), hex: thereHex, count: ms.units.length }) : t('screen.infantryMove.stillMoving', { units: names(ms.units), count: ms.units.length }) }));
          items.push(action(thereHex ? t('screen.infantryMove.endMoveIn', { hex: thereHex }) : t('screen.move.end'), () => run({ type: 'move.end' }), endOpts(t('screen.infantryMove.endOthersHint', { units: names(ms.units) }))));
          // A DC is Set before its unit moves, with no stack moving (ASLRB A23.7): greyed here with the engine's reason.
          items.push(...setDcItems(hex));
        } else if (ticked.length && ticked.length < ms.units.length) {
          const rest = ms.units.filter((u) => !ticked.includes(u));
          items.push(action(t('screen.infantryMove.stopTicked', { units: names(ticked) }), () => run({ type: 'move.stopUnits', units: ticked }), { icon: '■', hint: t('screen.infantryMove.stopTickedHint', { rest: names(rest) }) }));
          items.push(action(t('screen.infantryMove.goOnWith', { units: names(ticked) }), () => run({ type: 'move.split', units: rest }), { icon: '➜', hint: t('screen.infantryMove.goOnWithHint', { rest: names(rest) }) }));
          items.push(action(t('screen.infantryMove.endGroup'), () => run({ type: 'move.end' }), endOpts()));
        } else {
          // Ended before it enters, an offboard stack stays offboard for the phase: the hint says so.
          const offboardStop = !ms.hex && ms.off ? `${names(ms.units)} stay offboard and may not enter this phase; Cancel move instead keeps them free to move later` : undefined;
          items.push(action(t('screen.move.end'), () => run({ type: 'move.end' }), endOpts(resumedNow ? t('screen.infantryMove.endResumedHint', { units: names(ms.units) }) : offboardStop)));
          if (ms.units.length > 1)
            items.push(
              group(t('screen.infantryMove.stopHere'), ms.units.map((u) => action(pieceLabel(env, state.pieces[u]), () => run({ type: 'move.stopUnits', units: [u] }))), {
                icon: '■',
                hint: t('screen.infantryMove.stopHereHint'),
              }),
            );
        }
        // Until the stack spends MF it has not moved: the choice can be taken back (offered only while it can).
        if (session.check({ type: 'move.cancel' }) === null)
          items.push(action(elsewhere && thereHex ? t('screen.infantryMove.cancelIn', { hex: thereHex }) : t('screen.move.cancel'), () => cancelMove(), { icon: '↶', hint: t('screen.infantryMove.cancelHint', { units: names(ms.units) }) }));
        // Full ASL: up or down the stairs of this building hex for one MF (ASLRB B23.4), a new Location where the
        // defender may fire at the stack (A8.12).
        // Full ASL: into or out of the pillbox of this hex, one MF of its own (ASLRB B30.4, B30.33); a bunker's trench (B30.8).
        // Every refusal shows greyed with its rule (B30.42, B30.44, B30.6, B30.111, B26.4).
        const pbHere = !elsewhere && fullAslRules && ms.hex ? pillboxKnownToSide(env, ms.hex, owner ?? null) : null;
        if (pbHere && ms.hex) {
          const inside = ms.sub === 'pb';
          const to = inside ? ms.hex : pillboxLoc(ms.hex);
          const why = plain(session.check({ type: 'move.step', to }));
          const cost = why ? pillboxMf(env, pbHere, owner!) : env.query('move.stepCost', { ms, to }, 1);
          items.push(
            action(t(inside ? 'screen.pillboxMove.out' : 'screen.pillboxMove.into', { mf: cost }), () => run({ type: 'move.step', to }, true), {
              icon: inside ? '⬆' : '⌂',
              disabled: !!why,
              hint:
                why ??
                (inside
                  ? t('screen.pillboxMove.outHint')
                  : cost === 0 ? t('screen.pillboxMove.intoFreeHint') : t('screen.pillboxMove.intoHint')),
            }),
          );
          // The bunker's own trench (B30.8): from the bunker straight beneath it.
          if (inside && bunkerTrenches(env, ms.hex).includes(ms.hex)) {
            const whyT = plain(session.check({ type: 'move.step', to: ms.hex, beneath: true }));
            items.push(action(t('screen.pillboxMove.trench', { mf: env.query('move.stepCost', { ms, to: ms.hex, beneath: true }, 1) }), () => run({ type: 'move.step', to: ms.hex!, beneath: true }, true), { icon: '⌂', disabled: !!whyT, hint: whyT ?? t('screen.pillboxMove.trenchHint') }));
          }
        }
        if (!elsewhere && ms.hex)
          for (const a of legal.filter((x) => x.type === 'move.step' && hexOfLoc(x['to'] as string) === ms.hex && !isPillboxLoc(x['to'] as string) && !(ms.sub === 'pb' && x['to'] === ms.hex))) {
            const to = a['to'] as string;
            const roof = isRoofLoc(to);
            const up = roof || levelOfLoc(to) > (ms.level ?? 0);
            const cost = env.query('move.stepCost', { ms, to }, 1);
            items.push(
              action(roof ? `Rooftop · ${cost} MF` : levelOfLoc(to) ? t('screen.stairs.level', { level: levelOfLoc(to), mf: cost }) : t('screen.stairs.ground', { mf: cost }), () => run({ type: 'move.step', to }, true), {
                icon: up ? '▲' : '▼',
                hint: roof ? `Onto the rooftop of ${hexLabel(ms.hex)} (ASLRB B23.8); the defender may fire at the stack there` : t(up ? 'screen.stairs.upHint' : 'screen.stairs.downHint', { hex: hexLabel(ms.hex) }),
              }),
            );
          }
        // S70 caves (SSR 2): into a cave from a ground-level hex beside it (the wheel on the cave hex offers the hill too);
        // from a cave into the Connection Location, the unit's sole action (all MF).
        for (const a of legal.filter((x) => x.type === 'move.step' && ((isCaveLoc(x['to'] as string) && hexOfLoc(x['to'] as string) === hex && hex !== ms.hex) || (!elsewhere && x['to'] === connection)))) {
          const to = a['to'] as string;
          const cost = env.query('move.stepCost', { ms, to }, 1);
          items.push(action(to === connection ? t('screen.connection.into', { loc: locName(to) }) : t('screen.caveMove.into', { loc: locName(to), mf: cost }), () => run({ type: 'move.step', to }, true), { icon: '◒', hint: to === connection ? t('screen.caveMove.connectionHint') : t('screen.caveMove.intoHint') }));
          if (isCaveLoc(to) && legal.some((x) => x.type === 'move.step' && x['to'] === hex)) items.push(action(t('screen.caveMove.hill', { mf: env.query('move.stepCost', { ms, to: hex }, 1) }), () => run({ type: 'move.step', to: hex }, true), { icon: '▲', hint: t('screen.caveMove.hillHint', { hex: hexLabel(hex) }) }));
        }
        const exits = legal.filter((a) => a.type === 'move.exit' && ms.units.includes(a['unit'] as string) && hexOfId(state, a['unit'] as string) === hex);
        if (exits.length)
          items.push(group(t('screen.vehicleMove.exit'), exits.map((a) => action(pieceLabel(env, state.pieces[a['unit'] as string]), () => run(a))), { icon: '⇥', hint: t('screen.infantryMove.exitHint') }));
        if (movers.some((p) => defOf(env, p).kind !== 'leader')) {
          // Shown, but greyed out once every mover with a Smoke exponent has tried (SK1 3.3: once per unit per MPh).
          // Not offered at all to a stack without a Smoke exponent (a half-squad, most leaders, some squads).
          const smokers = movers.filter((p) => env.query('unit.smoke', { unit: p.id }, 0));
          const thrower = smokeThrower();
          const smokeErr = smokers.every((p) => ms.smokeTriedBy?.includes(p.id)) ? `Smoke already attempted by ${smokers.length > 1 ? 'every unit' : 'this unit'} this MPh` : null;
          if (smokers.length)
            items.push(
              action('Smoke…', () => setMode(mode === 'smoke' && smokePlan.length === 0 ? 'normal' : 'smoke'), {
                icon: '☁',
                active: mode === 'smoke' && !smokePlan.length,
                disabled: !!smokeErr,
                hint:
                  smokeErr ??
                  `${thrower ? `${pieceLabel(env, state.pieces[thrower])} throws (Smoke exponent ${env.query('unit.smoke', { unit: thrower }, 0)})` : 'Grenades'}: 1 MF into this hex or 2 MF next to it, spent by the whole moving stack, which may then be fired on. Then click an amber hex${smokers.length > 1 ? '; other units may throw for the same MF (ASLRB A4.2)' : ''}`,
              }),
            );
        }
        if (movers.flatMap((u) => swHeldBy(state, u.id)).some((s) => (defOf(env, s) as { type?: string }).type === 'DC')) {
          // Greyed with the reason once no adjacent hex will take it (its MF spent on Smoke, say).
          const dcNow = dcTargets();
          const dcWhy = dcNow.hexes.length || mode === 'dc' ? null : (plain(dcNow.why) ?? t('screen.placeDc.none'));
          items.push(action(t('screen.placeDc.label'), () => setMode(mode === 'dc' ? 'normal' : 'dc'), { icon: '✸', active: mode === 'dc', disabled: !!dcWhy, hint: dcWhy ?? t('screen.placeDc.hint') }));
        }
        if (ms.hex) {
          // Full ASL WP grenades (ASLRB A24.3, A25.34, A25.46) and Depression Crest status (ASLRB B20.9).
          if (!elsewhere && fullAslRules && !ms.vehicle) {
            const checkFn = (a: Record<string, unknown>) => plain(session.check(a as never));
            const wpGroup = wpGrenadeEntries(env, ms, checkFn);
            if (wpGroup) {
              items.push(
                group(
                  wpGroup.label,
                  wpGroup.items.map((x) => action(x.label, () => run(x.action as never, true), { icon: x.icon, disabled: x.disabled, hint: x.hint })),
                  { icon: wpGroup.icon, hint: wpGroup.hint },
                ),
              );
            }
            for (const e of crestEntries(env, ms.hex, ms.units, checkFn)) {
              if ('items' in e) items.push(group(e.label, e.items.map((x) => action(x.label, () => run(x.action as never, true), { icon: x.icon, disabled: x.disabled, hint: x.hint })), { icon: e.icon, hint: e.hint }));
              else items.push(action(e.label, () => run(e.action as never, true), { icon: e.icon, disabled: e.disabled, hint: e.hint }));
            }
          }
          // Recovery (and so capture of an enemy weapon, SK1 5.5 / ASLRB A21.1) by a moving unit of the player's choosing
          // (ticking a mover here means leaving it behind, so there is no shortcut by selection).
          const rec = recoverMenu('move.recover', unpossessedSwAt(env, ms.hex), ms.units.map((u) => state.pieces[u]!).filter(Boolean));
          if (rec) items.push(rec);
        }
      }
    }

    // Full ASL Fire (ASLRB B25.11, B24.72): Kindling in the PFPh, fighting a Flame in the MPh or DFPh, per Location of the hex.
    if (fullAslRules && decision.kind === 'phase' && decision.owner === owner && !placing && !fortifying && (phase === 'PFPh' || phase === 'MPh' || phase === 'DFPh')) {
      for (const loc of locationsOf(env, hex)) {
        const ownHere = personnelAt(env, loc, owner);
        if (!ownHere.length) continue;
        const where = levelOfLoc(loc) ? t('screen.locTask.where', { level: levelOfLoc(loc) }) : '';
        if (phase === 'PFPh' && owner === state.attacker) {
          const n = fireNumbers(env, loc);
          const { leaders, smcs, mmcs } = kindlers(env, loc, owner);
          const possible = (leaders.length && mmcs.length) || smcs.length;
          const why = !n
            ? t('screen.kindle.notBurnable', { terrain: terrainOf(env, loc).name })
            : blazeAt(env, loc)
              ? t('screen.kindle.ablaze')
              : !possible
                ? mmcs.length
                  ? t('screen.kindle.needsLeader')
                  : t('screen.kindle.noInfantry')
                : plain(session.check({ type: 'fire.kindle', loc, attempts: mmcs.length && leaders.length ? mmcs.map((m) => ({ unit: m.id, director: leaders[0]!.id })) : [{ unit: smcs[0]!.id }] }));
          items.push(
            action(t('screen.kindle.label', { where }), () => setKindle({ loc, picks: leaders.length ? mmcs.map((m) => m.id) : [], self: leaders.length || !smcs.length ? null : smcs[0]!.id }), {
              icon: '🔥',
              disabled: !!why,
              active: kindle?.loc === loc,
              hint: why ?? t('screen.kindle.hint', { terrain: terrainOf(env, loc).name, n: n!.kindle }),
            }),
          );
          // Mopping Up (ASLRB A12.153): each MMC here in a multi-hex or multi-level building, greyed with the engine's reason;
          // "Mop Up with…" when it alone cannot reach every ground Location the side does not Control.
          {
            const check = (units: PieceId[]) => plain(session.check({ type: 'mopUp.declare', units }));
            const entries = ownHere
              .filter((p) => !!mmcOf(env, p))
              .map((p) => ({ p, e: mopUpEntry(env, p, owner!, check) }))
              .filter((x): x is { p: Piece; e: NonNullable<ReturnType<typeof mopUpEntry>> } => !!x.e);
            const mk = (x: (typeof entries)[number], label: string) =>
              action(label, () => (x.e.withMore ? setMopWith([x.p.id]) : run({ type: 'mopUp.declare', units: [x.p.id] })), { icon: '⌂', disabled: !!x.e.disabled, active: !!mopWith?.includes(x.p.id), hint: x.e.disabled ?? x.e.hint });
            if (entries.length === 1) items.push(mk(entries[0]!, t('screen.locTask.labelWhere', { label: entries[0]!.e.label, where })));
            else if (entries.length > 1) items.push(group(t('screen.mopUp.group', { where }), entries.map((x) => mk(x, t('screen.mopUp.unitEntry', { unit: pieceLabel(env, x.p).replace(/^\S+ /, ''), label: x.e.label }))), { icon: '⌂', hint: t('screen.mopUp.groupHint') }));
          }
          // Entrenching (ASLRB B27.11): a foxhole dug by any unbroken MMC here that has attempted nothing yet, at ground level.
          if (!levelOfLoc(loc)) {
            const hexWhy = entrenchHexIllegal(env, hex);
            const { mmcs, leaders } = entrenchers(env, loc, owner);
            const ent = entrenchmentKnownTo(env, hex, owner);
            const probe = mmcs.length ? plain(session.check({ type: 'entrench.attempt', loc, attempts: mmcs.slice(0, 1).map((m) => ({ unit: m.id, ...(leaders[0] ? { director: leaders[0].id } : {}) })) })) : null;
            const whyEnt = hexWhy ?? (mmcs.length ? probe : ownHere.some((p) => isEntrenched(p)) ? (ent ? t('screen.entrench.alreadyBeneath', { name: entrenchmentName(ent) }) : t('screen.entrench.alreadyEntrenched')) : t('screen.entrench.noMmc'));
            const dig = mmcs[0] ? entrenchDrm(env, loc, mmcs[0].id, leaders[0]?.id) : null;
            const drms = dig?.drm ? dig.explain.join(', ') : null;
            items.push(
              action(t('screen.entrench.label'), () => setEntrench({ loc, picks: mmcs.map((m) => m.id), director: leaders[0]?.id ?? null }), {
                icon: '⛏',
                disabled: !!whyEnt,
                active: entrench?.loc === loc,
                hint: whyEnt ?? (ent
                  ? (drms ? t('screen.entrench.hintDrmGrow', { drms, name: entrenchmentName(ent) }) : t('screen.entrench.hintGrow', { name: entrenchmentName(ent) }))
                  : (drms ? t('screen.entrench.hintDrm', { drms }) : t('screen.entrench.hint'))),
              }),
            );
          }
        }
        // Fighting a Flame (ASLRB B24.72) and the Clearance Tasks (B24.71, B24.73–B24.76), each on its own conditions.
        for (const t of locationTasks(env, loc, owner, { phase, ms, where, check: (a) => plain(session.check(a as never)) })) {
          if (t.task === 'flame')
            items.push(action(t.label, () => setDouse({ loc, picks: t.picks }), { icon: '🧯', disabled: !!t.why, active: douse?.loc === loc, hint: t.hint }));
          else
            items.push(
              action(t.label, () => setClearing({ kind: t.kind, counter: t.counter, loc, picks: t.picks, ...(t.hexsides ? { hexsides: t.hexsides } : {}) }), {
                icon: '🧹',
                disabled: !!t.why,
                active: clearing?.loc === loc && clearing.counter === t.counter,
                hint: t.hint,
              }),
            );
        }
      }
    }
    if (decision.kind === 'phase' && phase === 'RPh') {
      const idsHere = new Set(unitsHere.map((p) => p.id));
      // A leader with several broken units here may rally them all at once, or one at a time: a broken leader rallied
      // first may then rally the others himself in the same RPh (ASLRB A10.71, Q&A), so broken leaders head the list.
      // Full ASL: a Commissar's own entries come first ("Rally all (Commissar)", a broken one's "Self-Rally (must)"), in place
      // of the generic ones for him (ASLRB A25.221, A25.222).
      const commissarItems = owner && fullAslRules ? commissarRallyEntries(env, owner, unitsHere, legal, (a) => plain(session.check(a as never))) : [];
      const isCommissarHere = (id: string) => fullAslRules && isCommissarCounter(env, state.pieces[id]);
      const allBy = legal.filter((a) => a.type === 'rally.rallyAll' && idsHere.has(a['leader'] as string) && !isCommissarRallyAll(env, a));
      const isLeaderUnit = (a: (typeof legal)[number]) => defOf(env, state.pieces[a['unit'] as string]!).kind === 'leader';
      const rallies = legal
        .filter((a) => (a.type === 'rally.selfRally' || a.type === 'rally.rally') && idsHere.has(a['unit'] as string) && !(a.type === 'rally.selfRally' && isCommissarHere(a['unit'] as string)))
        .sort((a, b) => Number(isLeaderUnit(b)) - Number(isLeaderUnit(a)));
      const rallyItems = [
        ...commissarItems.map((e) => action(e.label, () => (e.action ? run(e.action) : undefined), { disabled: !!e.disabled, hint: e.hint })),
        ...allBy.map((a) => action(t('screen.rallyWheel.rallyAll', { leader: pieceLabel(env, state.pieces[a['leader'] as string]) }), () => run(a))),
        ...rallies.map((a) =>
          action(
            a.type === 'rally.selfRally'
              ? t('screen.rallyWheel.selfRally', { unit: rallyName(a['unit'] as string, false) })
              : t('screen.rallyWheel.rally', { leader: pieceLabel(env, state.pieces[a['leader'] as string]), unit: rallyName(a['unit'] as string, false) }),
            () => run(a),
          ),
        ),
        // A leader who may not rally a broken unit here (in Melee he is not in Good Order, SK1 3.1 f): greyed, with why.
        ...(owner
          ? groupRallyRefusals(
              rallyRefusals(
                env,
                owner,
                unitsHere,
                (leader, unit) => rallies.some((a) => a.type === 'rally.rally' && a['leader'] === leader && a['unit'] === unit),
                (leader, unit) => plain(session.check({ type: 'rally.rally', leader, unit })),
              ),
            ).map((r) =>
              action(r.units.length === 1 ? t('screen.rallyWheel.rally', { leader: pieceLabel(env, state.pieces[r.leader]), unit: rallyName(r.units[0]!, false) }) : t('screen.rallyWheel.rallyBroken', { leader: pieceLabel(env, state.pieces[r.leader]), n: r.units.length }), () => {}, { disabled: true, hint: r.reason }),
            )
          : []),
        // A broken unit with no rally on offer: greyed, with why (only the ATTACKER self-rallies a MMC, one per RPh; SK1 3.1 e).
        ...(owner
          ? selfRallyRefusals(env, owner, unitsHere.filter((u) => !isCommissarHere(u.id)), (unit) => rallies.some((a) => a['unit'] === unit), (unit) => plain(session.check({ type: 'rally.selfRally', unit }))).map((r) =>
              action(t('screen.rallyWheel.selfRally', { unit: rallyName(r.unit, false) }), () => {}, { disabled: true, hint: r.reason }),
            )
          : []),
      ];
      if (rallyItems.length === 1) items.push({ ...rallyItems[0]!, icon: '♥' } as WheelItem);
      else if (rallyItems.length > 1) items.push(group(t('screen.rallyWheel.group'), rallyItems, { icon: '♥' }));
      // Recovery by the unit the player picks (Good Order, not yet acted this RPh; a MMC for a Gun), or the one unit ticked here.
      const holders = unitsHere.filter((p) => p.side === owner && !isWeaponDef(defOf(env, p)));
      const ticked = holders.filter((p) => selected.has(p.id));
      const rec = recoverMenu('rally.recover', unpossessedSwAt(env, hex), holders, ticked.length === 1 ? ticked[0] : undefined);
      if (rec) items.push(rec);
      // U.S. Marine Corps (SK4 8.4): a 7-6-8 deploys by NTC; two 3-4-8 with a leader recombine.
      if (!fullAslRules) {
        for (const a of legal.filter((x) => x.type === 'rally.deploy' && idsHere.has(x['unit'] as string)))
          items.push(action(t('screen.usmc.deploy', { unit: pieceLabel(env, state.pieces[a['unit'] as string]).replace(/^\S+ /, '') }), () => run(a), { icon: '⇉', hint: t('screen.usmc.deployHint') }));
        for (const a of legal.filter((x) => x.type === 'rally.recombine' && (x['units'] as string[]).every((u) => idsHere.has(u))))
          items.push(action(t('screen.usmc.recombine', { leader: pieceLabel(env, state.pieces[a['leader'] as string]).replace(/^\S+ /, '') }), () => run(a), { icon: '⇇', hint: t('screen.usmc.recombineHint') }));
      } else items.push(...aslDeployItems(unitsHere, owner!));
      // DM (SK1 3.1 g): "Remove DM" (or "Keep DM", to take that back) on every broken unit here under DM.
      const dms = dmChoices(env, owner!, unitsHere).map((c) => ({ ...dmItem(c), label: t('screen.dm.entry', { label: c.label, unit: pieceLabel(env, state.pieces[c.unit]) }) }));
      if (dms.length === 1) items.push(dms[0]!);
      else if (dms.length > 1) items.push(group(t('screen.dm.group'), dms, { icon: '⚐' }));
      const deployHere = unitsHere.filter((p) => p.side === owner && p.defId === 'am.768' && !fullAslRules);
      if (deployHere.length && !legal.some((x) => x.type === 'rally.deploy' && idsHere.has(x['unit'] as string))) {
        const why = plain(session.check({ type: 'rally.deploy', unit: deployHere[0]!.id }));
        if (why && !/Only in the/.test(why)) items.push(action(t('screen.usmc.deployNtc'), () => {}, { icon: '⇉', disabled: true, hint: why }));
      }
    }

    if (isFireDecision) {
      const inGroup = own.some((id) => selected.has(id));
      // The declared group aimed at this hex: the FT and MOL entries are offered from it, with or without a preview.
      const hexDecl = wheelDecl({ fireDecision: isFireDecision, declared, selected: selected.size, lined: !!gunShot || !!pfShot }, buildDecl, firstFireAt(hex) ?? hex);
      // Full ASL: another Human Wave Location whose Impulse-end window is still to come (ASLRB D14.32): turn to it first.
      if (decision.kind === 'firstFire' && fullAslRules && humanWaveState(env)?.dff) {
        const w = hwWindowEntry(env, hex, legal);
        if (w) items.push(action(w.label, () => (w.action ? run(w.action, true) : undefined), { icon: '✦', disabled: !!w.disabled, hint: w.hint }));
      }
      // Another Banzai hex whose Impulse-end window is still to come (SK4 8.1.8.6): fire there first.
      const banzaiNext = decision.kind === 'firstFire' && banzaiWindowsPending(env).includes(hex);
      // Another Human Wave Location whose Impulse-end window is still to come (ASLRB A25.232): fire there first.
      const hwNext = decision.kind === 'firstFire' && hwWindowsPending(env).some((l) => l === hex || hexOfLoc(l) === hex);
      if (banzaiNext && declared && !pfShot) {
        items.push(action(t('screen.fireWheel.atHex'), () => toBanzaiWindow(hex, gunShot ? 'gun' : 'fire'), { icon: '✦', hint: t('screen.fireWheel.banzaiHint', { hex: hexLabel(ms?.hex ?? '') }) }));
      } else if (banzaiNext && !declared) {
        items.push(action(t('screen.fireWheel.banzaiNow'), () => toBanzaiWindow(hex, null), { icon: '✦', hint: t('screen.fireWheel.banzaiNowHint', { hex: hexLabel(ms?.hex ?? '') }) }));
        items.push(...previewItems(hex, selected.size === 0));
      } else if (hwNext && declared && !pfShot) {
        items.push(action('Fire at this hex', () => toHwWindow(hex, gunShot ? 'gun' : 'fire'), { icon: '✦', hint: `Human Wave Impulse over: the defender may fire at any Human Wave Location (ASLRB A25.232). ${hexLabel(ms?.hex ?? '')} comes up again after this one` }));
      } else if (hwNext && !declared) {
        items.push(action('Fire at this Human Wave hex now', () => toHwWindow(hex, null), { icon: '✦', hint: `Turn to this Human Wave hex first, then pick the firers; ${hexLabel(ms?.hex ?? '')} comes up again after it (ASLRB A25.232)` }));
        items.push(...previewItems(hex, selected.size === 0));
      } else if (enemyHere && declared && pfShot) {
        const { drm, notes } = pfCheckDrm(env, pfShot.unit, pfShot.targetType === 'VTT');
        const pfHint = t('screen.pf.hint', { need: pfCheckNeedText(drm, notes), toHit: [10, 8, 6, 4].slice(0, pfMaxRange(env) + 1).map((th, r) => t('screen.pf.toHitAt', { th, range: r })).join(', ') });
        // Full ASL: several enemy vehicles in the hex: one entry per vehicle, the PF aims at the one named (ASLRB A5.2).
        const named = pfShot.targetType === 'VTT' ? vehicleTargets(shownEnv, hex, owner!) : [];
        for (const v of named.length > 1 ? named : [null]) {
          const pf = { ...pfShot, target: hex, ...(v ? { targetUnit: v.id } : {}) };
          const why = plain(pfIllegal(env, owner!, pf, decision.kind === 'firstFire' ? 'first' : FIRE_MODE[phase]!, decision.kind === 'firstFire' ? ms?.units : undefined));
          items.push(action(v ? t('screen.pf.fireAtVehicle', { vehicle: v.label }) : t('screen.pf.fireAtHex'), () => firePf(hex, v?.id), { icon: '✦', disabled: !!why, hint: why ?? pfHint }));
        }
        items.push(action(t('screen.pf.cancel'), () => { setPfShot(null); setDeclared(false); setSelected(new Set()); }, { icon: '✕' }));
      } else if ((enemyHere || gunShot?.targetType === 'ATT') && declared && gunShot) {
        const turn = caChangeFor(env, gunShot.gun, hex, gunSmcHelper());
        // Full ASL: several enemy vehicles in the hex: the Vehicle Target Type shot names one (ASLRB A5.2); a miss by less
        // than the vehicles there may still hit another (A5.132).
        const named = gunShot.targetType === 'VTT' ? vehicleTargets(shownEnv, hex, owner!) : [];
        if (named.length > 1)
          for (const v of named) {
            items.push(action(t(turn !== null ? 'screen.gunShot.turnFireAtVehicle' : 'screen.gunShot.fireAtVehicle', { vehicle: v.label }), () => fireGunAt(hex, v.id), { icon: '✦', hint: t('screen.gunShot.atVehicleHint', { vehicle: v.label, n: named.length }) }));
            items.push(action(t('screen.gunShot.previewVehicle', { vehicle: v.label }), () => { setGunShot({ ...gunShot, targetUnit: v.id }); setTarget(hex); }, { icon: '◎', active: target === hex && gunShot.targetUnit === v.id, hint: t('screen.gunShot.previewHint') }));
          }
        else {
          const hints = gunShotHints(gunShot.targetType, turn !== null);
          // A standing Cave and its hill are two Locations, each a target of its own (S70 SSR 2): the Cave even with no
          // enemy seen in it, since an HE KIA there eliminates it. The hill is offered to an Area Target Type shot or
          // when enemy units are seen on it.
          const cave = caveFireTarget(env, hex, []);
          const seenAt = cave ? enemyLocsIn(hex) : [];
          const aims = cave ? [hex, cave].filter((l) => l === cave || gunShot.targetType === 'ATT' || seenAt.includes(l)) : [hex];
          for (const l of aims) {
            const where = cave ? (l === cave ? locName(cave) : 'the hill') : 'this hex';
            const caveHint = l === cave ? ` (${caves?.rule ?? 'SSR'}: any HE KIA eliminates the Cave and its contents)` : '';
            items.push(action(turn !== null ? `Turn the Gun and fire at ${where}` : `Fire at ${where}`, () => fireGunAt(l), { icon: '✦', hint: hints.fire + caveHint }));
            items.push(action(cave ? `Preview shot at ${where}` : t('screen.gunShot.preview'), () => setTarget(l), { icon: '◎', active: target === l, hint: hints.preview }));
          }
        }
      } else if (declared && !enemyHere && !gunShot && !pfShot && maybePillbox) {
        items.push(possiblePillboxItem());
        if (decision.kind === 'phase' && (phase === 'PFPh' || phase === 'DFPh' || phase === 'AFPh') && blindFireOffered(shownEnv, hex, owner))
          items.push(action(t('screen.fireWheel.blind'), () => fireAt(hex), { icon: '✦', hint: t('screen.fireWheel.blindHint') }));
      } else if (declared && !enemyHere && decision.kind === 'phase' && (phase === 'PFPh' || phase === 'DFPh' || phase === 'AFPh') && (blindFireOffered(shownEnv, hex, owner) || !!caveFireTarget(env, hex, []))) {
        // Blind fire at a hex where no enemy is seen: a hidden unit there is attacked as Area Fire and revealed if
        // affected (SK4 6.4; ASLRB A12.13 "reveal the unit if affected"). Offered at every such hex alike, so it tells
        // nothing about what may be hidden. Not at a hex holding the firer's own units: nothing hidden can be there.
        if (blindFireOffered(shownEnv, hex, owner))
          items.push(action(t('screen.fireWheel.blind'), () => fireAt(hex), { icon: '✦', hint: t('screen.fireWheel.blindHint') }));
        items.push(...caveFireItems(hex, []));
      } else if (enemyHere && declared) {
        // Full ASL: a hex with enemy units on more than one level is fired at one Location at a time (ASLRB A2.8, A7.3).
        const enemyLocs = enemyLocsIn(hex);
        // A lone Flamethrower facing only enemy AFVs: its To Kill attack on one comes first, the IFT attack (harmless to a
        // Buttoned Up AFV) after it (SK4 4.2).
        const ftOnlyAfvs = ftAfvTargets(shownEnv, hexDecl, hex, owner!).length > 0;
        const loneFt = isLoneFt(env, hexDecl);
        /** A "Flamethrower at <AFV>" entry: greyed with the engine's reason when the FT may not fire (ASLRB A22.3; SK4 4.2). */
        const ftAfvEntry = (at: HexId, v: PieceId) => {
          const why = owner ? fireRefusal({ ...buildDecl(at), vsVehicle: v }, ms ? firstFireTargetsAt(env, ms, at) : undefined) : null;
          return why
            ? { disabled: true, hint: why }
            : fullAslRules
              ? { hint: ftAfvHint(shownEnv, hexDecl!.sw[0]!, v) }
              : { hint: t('screen.fireWheel.ftAfvHint') };
        };
        if (loneFt && ftOnlyAfvs)
          for (const v of unitsHere.filter((p) => p.side !== owner && vehicleDef(env, p) && !p.tags['wreck']))
            items.push(action(t('screen.fireWheel.ftAt', { vehicle: pieceLabel(env, v).replace(/^\S+ /, '') }), () => fireAt(hex, v.id), { icon: '🔥', ...ftAfvEntry(hex, v.id) }));
        const hexHint = loneFt && ftOnlyAfvs ? t('screen.fireWheel.ftHexHint') : t('screen.fireWheel.atHexHint');
        // Defensive First Fire: greyed with the engine's reason when the declaration may not stand (a unit using FPF must fire its
        // usable MG up to its capability, ASLRB A8.31, A7.353).
        const dffWhy = (at: HexId) => (decision.kind === 'firstFire' && owner && ms ? fireRefusal({ ...buildDecl(at) }, firstFireTargetsAt(env, ms, at)) : null);
        // A lone FT is greyed with the engine's reason in every fire phase (one FT/DC per Player Turn, ASLRB A22.3; pinned, SK4 4.2).
        const ftWhy = (at: HexId, vsVehicle?: PieceId) => (loneFt && owner ? fireRefusal({ ...buildDecl(at), ...(vsVehicle ? { vsVehicle } : {}) }, ms ? firstFireTargetsAt(env, ms, at) : undefined) : null);
        if (enemyLocs.length < 2) {
          const at = firstFireAt(hex) ?? enemyLocs[0] ?? hex;
          const why = dffWhy(at) ?? ftWhy(at);
          items.push(action(isPillboxLoc(at) ? (enemyNames(at) ? t('screen.fireWheel.atPillbox') : t('screen.fireWheel.atPillboxUnknown')) : t('screen.fireWheel.atHex'), () => fireAt(at), { icon: '✦', ...(why ? { disabled: true, hint: why } : { hint: isPillboxLoc(at) ? t('screen.fireWheel.pillboxHint') : hexHint }) }));
        } else
          for (const l of enemyLocs)
            items.push(action(isPillboxLoc(l) ? (enemyNames(l) ? t('screen.fireWheel.atPillboxUnits', { units: enemyNames(l) }) : t('screen.fireWheel.atPillboxUnknown')) : t('screen.fireWheel.atLoc', { loc: locName(l), units: enemyNames(l) }), () => fireAt(l), { icon: '✦', hint: isPillboxLoc(l) ? t('screen.fireWheel.pillboxHint') : locName(l) === t('screen.loc.outsidePillbox') ? t('screen.fireWheel.outsidePillboxHint') : t('screen.fireWheel.atLocHint', { hex: hexLabel(l) }) }));
        items.push(...caveFireItems(hex, enemyLocs));
        items.push(...mgItems(enemyLocs.length < 2 ? [firstFireAt(hex) ?? enemyLocs[0] ?? hex] : enemyLocs));
        items.push(...snapItems(hex));
        items.push(...sprayItems(enemyLocs.length < 2 ? [firstFireAt(hex) ?? enemyLocs[0] ?? hex] : enemyLocs));
        if (maybePillbox && !enemyLocs.some(isPillboxLoc)) items.push(possiblePillboxItem());
        if (loneFt && !ftOnlyAfvs)
          for (const v of unitsHere.filter((p) => p.side !== owner && vehicleDef(env, p) && !p.tags['wreck']))
            items.push(action(t('screen.fireWheel.ftAt', { vehicle: pieceLabel(env, v).replace(/^\S+ /, '') }), () => fireAt(hex, v.id), { icon: '🔥', ...ftAfvEntry(hex, v.id) }));
        // Full ASL Molotov Cocktails (ASLRB A22.611, A22.612): "Fire with a MOL" and "MOL at <AFV>", greyed with the engine's
        // reason; one possible thrower throws at once, several are chosen by their handles on the map.
        if (fullAslRules && owner && hexDecl)
          for (const l of enemyLocs.length < 2 ? [firstFireAt(hex) ?? enemyLocs[0] ?? hex] : enemyLocs)
            for (const m of molEntries(shownEnv, buildDecl(l), fireModeFor(buildDecl(l)), owner, (d) => fireRefusal(d, ms ? firstFireTargetsAt(env, ms, l) : undefined), (id) => pieceLabel(shownEnv, shownEnv.state.pieces[id]).replace(/^\S+ /, ''), { ...(ms ? { moving: firstFireTargetsAt(env, ms, l) } : {}), selected: [...selected] }))
              items.push(
                action(`${m.label}${enemyLocs.length < 2 ? '' : ` · ${locName(l)}`}`, () => (m.live.length === 1 ? fireWith(m.live[0]!.decl) : setMolPick({ entry: m, target: hexOfLoc(l) })), {
                  icon: '🔥',
                  disabled: m.disabled,
                  hint: m.hint,
                }),
              );
        items.push(...previewItems(hex, false));
      } else if (enemyHere) {
        items.push(...previewItems(hex, selected.size === 0));
      }
      // Full ASL Thrown DC (ASLRB A23.6, A23.5): "Throw DC" and "Throw DC at <AFV>" at each Location of this hex a unit of the
      // side holding a DC could reach, greyed with the engine's reason; one possible thrower throws at once, several are chosen
      // by their handles on the map. In Defensive First Fire only at the moving stack's Location (A8.1).
      if (fullAslRules && owner && !gunShot && !pfShot) {
        const dcMode: FireMode = decision.kind === 'firstFire' ? 'first' : FIRE_MODE[phase]!;
        const dffLoc = firstFireAt(hex);
        const targets = decision.kind === 'firstFire' ? (dffLoc ? [dffLoc] : []) : locationsOf(shownEnv, hex).filter((l) => !isPillboxLoc(l) || !!pillboxKnownToSide(shownEnv, hex, owner));
        const dcName = (id: PieceId) => pieceLabel(shownEnv, shownEnv.state.pieces[id]).replace(/^\S+ /, '');
        for (const l of targets) {
          const moving = ms ? firstFireTargetsAt(env, ms, l) : undefined;
          for (const t of dcThrowEntries(shownEnv, l, dcMode, owner, (d) => fireRefusal(d, moving), dcName, moving ? { moving } : {})) {
            // A DC is never Thrown into its own Location (A23.61): no entry on the thrower's own Location for it alone.
            if (t.throwers.every((x) => locOf(shownEnv.state, shownEnv.state.pieces[x.unit]!) === l)) continue;
            items.push(
              action(`${t.label}${l === hex ? '' : ` · ${locWords(shownEnv, l)}`}`, () => (t.live.length === 1 ? fireWith(t.live[0]!.decl) : setDcPick({ kind: 'throw', entry: t, mode: dcMode, target: hexOfLoc(l) })), {
                icon: '✸',
                disabled: t.disabled,
                hint: t.hint,
              }),
            );
          }
        }
      }
      // Full ASL Set DC detonation (ASLRB A23.7, A23.71): on the wheel of the Set DC's hex, in a friendly fire phase and in
      // Defensive First Fire at a stack moving in its Location; greyed with the engine's reason.
      if (fullAslRules && owner && !gunShot && !pfShot)
        for (const d of detonateEntries(shownEnv, owner, hex, (id) => pieceLabel(shownEnv, shownEnv.state.pieces[id]).replace(/^\S+ /, '')))
          items.push(action(d.label, () => run({ type: 'fire.detonate', dc: d.dc }), { icon: '✹', disabled: d.disabled, hint: d.hint }));
      // Full ASL: a lone FT at what its side cannot see: the 5/8" "?" here, or a possible hidden vehicle (Q&A to A22.34), offered
      // on public conditions alone and greyed with the engine's reason.
      if (owner && hexDecl)
        for (const u of ftUnseenTargets(shownEnv, hexDecl, hex, owner)) {
          const at = firstFireAt(hex) ?? hex;
          const why = fireRefusal({ ...buildDecl(at), vsVehicle: u.vsVehicle });
          items.push(action(u.label, () => fireAt(at, u.vsVehicle), { icon: '🔥', ...(why ? { disabled: true, hint: why } : { hint: u.hint }) }));
        }
      // German Infantry here that may try a Panzerfaust (SK4 4.4.2): pick what it aims at, then the target hex.
      if (!declared && owner && pfCap(env, owner) !== null) {
        const pfMode = decision.kind === 'firstFire' ? 'first' : FIRE_MODE[phase];
        for (const u of unitsHere.filter((p) => p.side === owner && !vehicleDef(env, p) && ['squad', 'hs', 'crew', 'leader'].includes(defOf(env, p).kind) && defOf(env, p).nationality === 'ge')) {
          const why = pfMode ? plain(pfUnitIllegal(env, owner, u.id, pfMode)) : t('screen.pfWay.notFirePhase');
          const uname = pieceLabel(env, u).replace(/^\S+ /, '');
          // From inside a building a PF takes the Backblast or the +2 To Hit DRM; not from a PTO hut (SK4 4.4.3, 8.2.1).
          const inBuilding = backblastFrom(env, hex);
          const line = (targetType: 'VTT' | 'ITT', backblast?: boolean, director?: PieceId) => () => {
            setSelectedHex(hex);
            setSelected(new Set([u.id]));
            setPfShot({ unit: u.id, targetType, ...(backblast !== undefined ? { backblast } : {}), ...(director ? { director } : {}) });
            setTarget(null);
            setDeclared(true);
            setError(null);
          };
          type Way = readonly [string, 'VTT' | 'ITT', boolean | undefined];
          const ways: readonly Way[] = [
            ...(inBuilding
              ? [[t('screen.pfWay.vehicleNoBackblast'), 'VTT', false] as Way, [t('screen.pfWay.vehicleBackblast'), 'VTT', true] as Way]
              : [[t('screen.pfWay.vehicle'), 'VTT', undefined] as Way]),
            ...(inBuilding
              ? [[t('screen.pfWay.infantryNoBackblast'), 'ITT', false] as Way, [t('screen.pfWay.infantryBackblast'), 'ITT', true] as Way]
              : [[t('screen.pfWay.infantry'), 'ITT', undefined] as Way]),
          ];
          // Each way again directed by each leader beside the firer (SK4 4.4; ASLRB A7.531), greyed with the reason when he may not.
          const pfLeaders = leadersHere(hex);
          const opts = ways.flatMap(([label, type, bb]) => [
            action(label, line(type, bb)),
            ...pfLeaders.map((l) => {
              const lwhy = plain(swDirectorIllegal(env, l.id, owner, hex, u.id));
              return action(t('screen.pfWay.directed', { label, leader: pieceLabel(env, l).replace(/^\S+ /, '') }), line(type, bb, l.id), lwhy ? { disabled: true, hint: lwhy } : { hint: t('screen.pfWay.directedHint') });
            }),
          ]);
          const left = (pfCap(env, owner) ?? 0) - pfUsed(env, owner);
          if (why) items.push(action(t('screen.pfWay.unit', { unit: uname }), () => {}, { icon: '✦', disabled: true, hint: why }));
          else items.push(group(t('screen.pfWay.unitGroup', { unit: uname }), opts, { icon: '✦', hint: t('screen.pfWay.left', { count: left }) }));
        }
      }
      // Guns here that can shoot: each by target type, and as Intensive Fire once it has lost ROF.
      if (!declared)
        for (const g of gunsFireable(hex)) {
          // An Infantry MG fires as ordnance only at an AFV (SK4 4.1): its entry says so.
          const mgShot = !ordnanceOf(env, g);
          const swName = pieceLabel(env, g).replace(/^\S+ /, '');
          const name = mgShot ? t('screen.gunFire.atVehicle', { name: swName }) : swName;
          // Every Target Type × ammunition the counter allows; the ones the Gun cannot use now say why.
          const mode = decision.kind === 'firstFire' ? gunFirstFireMode(env, { weapon: g.id, target: ms?.hex ?? '', targetType: 'ITT' }) : FIRE_MODE[phase]!;
          // In Final Fire a Gun fires under its manning crew's First Fire marker too (SK4 3.3.3): Intensive Fire only.
          const fired = !!(mode === 'final' && !vehicleDef(env, g) ? finalFireMarker(env, g) : g.tags['fire']);
          // An ordnance SW lists each shot again directed by each leader beside it (SK4 4.4, 4.5), as Fire does for Infantry.
          const opts = directedShotOptions(env, g.id, shotOptions(env, g.id, mode)).map((t) =>
            action(t.label, () => declareGun(g.id, t.type, fired && t.type !== 'IFE', t.ammo, t.backblast, t.director), { hint: t.hint, ...(t.available ? {} : { disabled: true }) }),
          );
          // A single way to fire (a light Mortar's HE on the Area Target Type) needs no menu of one: the entry fires it.
          const fireMenu = (label: string, choices: WheelItem[], hint: string): WheelItem => {
            const only = choices.length === 1 ? choices[0]! : null;
            // A MG's one shot is already named by its entry ("Fire LMG at a vehicle").
            return only?.kind === 'action' ? { ...only, label: mgShot ? label : t('screen.gunFire.menuOne', { label, shot: only.label }), icon: '✦', hint: only.hint ?? hint } : group(t('screen.gunFire.menu', { label }), choices, { icon: '✦', hint });
          };
          // A weapon that cannot fire at all now (a Mortar or Gun that moved, in the AFPh; malfunctioned; its crew broken):
          // the entry is greyed with the reason, rather than leading through the shot to a refusal.
          // A turreted MA whose turret Rear MG fired this phase (ASLRB D1.82) is greyed the same way, as is a Recalled AFV's
          // in the PFPh (SK4 7.10: it must head for its edge in the MPh).
          // In Defensive First Fire, also a weapon that has used every attack the moving stack's MF there allow (a Mortar that
          // kept ROF on the stack's only MF there, offered again as the stack ends its move: SK1 3.3.1; ASLRB A8.1).
          const cannot = owner
            ? plain(ordnanceWeaponIllegal(env, g.id, mode, owner) ?? (vehicleDef(env, g) ? (maRmgRefusal(env, g.id) ?? recallPrepRefusal(env, g)) : null) ?? (decision.kind === 'firstFire' ? ordnanceShotLimit(env, g.id) : null))
            : null;
          // Intensive Fire is a Gun's or vehicle's (SK4 3.2.4); a SW that has fired (BAZ, PSK, PIAT, ATR, Light Mortar) is
          // done for the phase, and its holder's own FP is offered by the stack's Fire (SK4 4.4 LATW To Hit Example).
          const holder = g.loc.kind === 'held' ? state.pieces[g.loc.by] : undefined;
          const ownFp = !!holder && !fireMarker(holder) && !holder.tags['ownFpForfeit'];
          const swDone =
            fired && !!shotWeaponOf(env, g)?.light
              ? g.tags['fire']
                ? t(ownFp ? 'screen.gunFire.swFiredOwnFp' : 'screen.gunFire.swFiredOwnFpToo', { sw: swName })
                : t('screen.gunFire.swHolderFirstFire', { sw: swName })
              : null;
          // IFE fires again like a MG, never as Intensive Fire (SK4 6.8; ASLRB C2.29): an entry of its own.
          const ife = shotOptions(env, g.id, mode).find((t) => t.type === 'IFE');
          const ifeAgain = (key: 'screen.gunFire.ifeAdjacent' | 'screen.gunFire.ifeFpf' | 'screen.gunFire.ifeSff', hint: string): WheelItem[] =>
            ife ? [action(t(key, { name, ife: ife.label }), () => declareGun(g.id, 'IFE', false, undefined, undefined, undefined, smcAgain.find((w) => w.kind === 'pair')?.helpers), { icon: '✦', hint: ife.available ? hint : ife.hint, ...(ife.available ? {} : { disabled: true }) })] : [];
          const smcWays = owner && !fired && !swDone ? smcGunWays(env, g.id, mode, owner, cannot) : [];
          // A SMC's Gun that has fired is fired again as Intensive Fire the way it was fired: by the same two SMC, or by the
          // hero as a hero; a mortar fired as a light mortar is a SW and has none (ASLRB A21.13, A15.23, C9.2).
          const smcAgain = owner && fired && !swDone ? smcGunWays(env, g.id, mode, owner, cannot) : [];
          const intensiveEntries = (label: string, hint: string): WheelItem[] =>
            smcAgain.length
              ? smcAgain.map((w) =>
                  w.kind === 'light'
                    ? action(`${label} ${w.label.replace(/^Fire /, '')}`, () => {}, { icon: '✦', disabled: true, hint: 'A mortar fired as a light mortar is a SW: no Intensive Fire (ASLRB A21.13, C9.2)' })
                    : w.disabled
                      ? action(`${label} ${w.label.replace(/^Fire /, '')}`, () => {}, { icon: '✦', disabled: true, hint: w.hint })
                      : fireMenu(`${label} ${w.label.replace(/^Fire /, '')}`, smcWayChoices(g.id, w, mode, true), hint),
                )
              : [fireMenu(label, opts.filter((o) => !/IFE/.test(o.label)), hint)];
          if ((cannot || swDone) && !smcWays.length) items.push(action(t('screen.gunFire.fire', { name }), () => {}, { icon: '✦', disabled: true, hint: (cannot ?? swDone)! }));
          else if (fired && !g.tags['intensive'] && decision.kind !== 'firstFire' && phase !== 'AFPh')
            items.push(
              ...intensiveEntries(
                t('screen.gunFire.intensive', { name }),
                g.tags['fire']
                  ? t(fullAslRules ? 'screen.gunFire.intensiveHintAsl' : 'screen.gunFire.intensiveHint')
                  : t(fullAslRules ? 'screen.gunFire.intensiveCrewHintAsl' : 'screen.gunFire.intensiveCrewHint'),
              ),
              ...(phase === 'DFPh' && finalFireMarker(env, g) === 'first' ? ifeAgain('screen.gunFire.ifeAdjacent', t('screen.gunFire.ifeAdjacentHint')) : []),
            );
          else if (fired && decision.kind === 'firstFire') {
            items.push(...intensiveEntries(t('screen.gunFire.againIntensive', { name }), t('screen.gunFire.againIntensiveHint')));
            items.push(
              ...(gunFirstFireMode(env, { weapon: g.id, target: ms?.hex ?? '', targetType: 'IFE' }) === 'fpf'
                ? ifeAgain('screen.gunFire.ifeFpf', t('screen.gunFire.ifeFpfHint'))
                : ifeAgain('screen.gunFire.ifeSff', t('screen.gunFire.ifeSffHint'))),
            );
          } else if (!fired && smcWays.length)
            // A SMC possessing a crew-served weapon (ASLRB A21.13, C9.2): with a second SMC as a non-qualified MMC (no leader
            // directs it), or alone a mortar <= 82mm as a light mortar; each greyed with the engine's reason when it may not.
            for (const w of smcWays) {
              if (w.disabled) {
                items.push(action(w.label, () => {}, { icon: '✦', disabled: true, hint: w.hint }));
                continue;
              }
              items.push(fireMenu(w.label, smcWayChoices(g.id, w, mode, false), w.hint));
            }
          else if (!fired) items.push(fireMenu(t('screen.gunFire.fire', { name }), opts, t('screen.gunFire.fireHint')));
        }
      // Infantry sharing the moving vehicle's hex: CC Reaction Fire (SK4 3.3.4).
      if (decision.kind === 'firstFire' && ms?.vehicle && ms.hex === hex)
        for (const u of unitsHere.filter((p) => p.side === owner && !vehicleDef(env, p) && ['squad', 'hs', 'crew', 'leader'].includes(defOf(env, p).kind))) {
          const err = plain(session.check({ type: 'reactionFire', unit: u.id }));
          const uname = pieceLabel(env, u).replace(/^\S+ /, '');
          const marker = u.tags['fire'] as string | undefined;
          const d = defOf(env, u);
          const ccv = d.kind === 'squad' ? 5 : d.kind === 'crew' ? 4 : d.kind === 'hs' ? 3 : 2;
          items.push(
            action(marker ? t(marker === 'first' ? 'screen.reaction.labelSff' : 'screen.reaction.labelFpf', { unit: uname }) : t('screen.reaction.label', { unit: uname }), () => run({ type: 'reactionFire', unit: u.id }), {
              icon: '⚔',
              disabled: !!err,
              hint: err ?? t(d.kind === 'leader' ? (marker === 'final' ? 'screen.reaction.hintLeaderFpf' : 'screen.reaction.hintLeader') : marker === 'final' ? 'screen.reaction.hintFpf' : 'screen.reaction.hint', { ccv: marker ? t('screen.reaction.ccvFired', { ccv }) : ccv }),
            }),
          );
        }
      // A SMC combining with a MMC in one CC Reaction Fire attack: +1 CCV and his leadership DRM (SK4 3.3.4, 3.8).
      if (decision.kind === 'firstFire' && ms?.vehicle && ms.hex === hex) {
        const own = unitsHere.filter((p) => p.side === owner && !vehicleDef(env, p));
        for (const u of own.filter((p) => ['squad', 'hs', 'crew'].includes(defOf(env, p).kind)))
          for (const l of own.filter((p) => defOf(env, p).kind === 'leader')) {
            const err = plain(session.check({ type: 'reactionFire', unit: u.id, with: l.id }));
            const d = defOf(env, u);
            const ccv = (d.kind === 'squad' ? 5 : d.kind === 'crew' ? 4 : 3) + 1;
            const fired = !!u.tags['fire'] || !!l.tags['fire'];
            const lead = (defOf(env, l) as { leadership?: number }).leadership ?? 0;
            items.push(
              action(t('screen.reaction.withLabel', { unit: pieceLabel(env, u).replace(/^\S+ /, ''), leader: pieceLabel(env, l).replace(/^\S+ /, '') }), () => run({ type: 'reactionFire', unit: u.id, with: l.id }), {
                icon: '⚔',
                disabled: !!err,
                hint:
                  err ??
                  t(lead < 0 ? 'screen.reaction.withHintLead' : 'screen.reaction.withHint', { kind: t(REACTION_KIND[d.kind as keyof typeof REACTION_KIND] ?? 'screen.reaction.kindSquad'), ccv: fired ? t('screen.reaction.ccvLeaderFired', { ccv }) : t('screen.reaction.ccvLeader', { ccv }), lead }),
              }),
            );
          }
      }
      // Full ASL Street Fighting CC Reaction Fire (ASLRB A11.8, D7.211): Infantry on the ground level of a building beside the
      // road hex the vehicle enters attack it there, at -1, and come back.
      if (decision.kind === 'firstFire' && ms?.vehicle && ms.hex && fullAslRules && streetBuildings(env, hexOfLoc(ms.hex) as HexId).includes(hex)) {
        const veh = state.pieces[ms.units[0]!];
        for (const u of unitsHere.filter((p) => p.side === owner && !vehicleDef(env, p) && ['squad', 'hs', 'crew', 'leader'].includes(defOf(env, p).kind) && p.loc.kind === 'hex' && !p.loc.level)) {
          const err = plain(session.check({ type: 'reactionFire.street', unit: u.id }));
          const uname = pieceLabel(env, u).replace(/^\S+ /, '');
          items.push(
            action(t('screen.street.label', { unit: uname, hex: hexLabel(hexOfLoc(ms.hex)) }), () => run({ type: 'reactionFire.street', unit: u.id }), {
              icon: '⚔',
              disabled: !!err,
              hint: err ?? t(defOf(env, u).kind === 'leader' ? 'screen.street.hintLeader' : 'screen.street.hint', { vehicle: veh ? pieceLabel(env, veh).replace(/^\S+ /, '') : t('screen.street.vehicle'), hex: hexLabel(hex) }),
            }),
          );
        }
      }
      // Defending vehicles (SK4 3.3.2.1, 7.5): a Motion attempt instead of firing, or a smoke dispenser.
      if (decision.kind === 'firstFire')
        for (const v of unitsHere.filter((p) => p.side === owner && vehicleDef(env, p) && !p.tags['wreck'])) {
          const pile = unitsHere.filter((p) => p.side === owner && vehicleDef(env, p) && !p.tags['wreck']).length > 1;
          const mErr = plain(session.check({ type: 'defMotion', vehicle: v.id }));
          const mpSeen = env.query('vehicle.motionMp', { vehicle: v.id }, 0);
          items.push(action(vehicleEntry(v, pile, t('screen.defVehicle.motion')), () => run({ type: 'defMotion', vehicle: v.id }), { icon: '➜', disabled: !!mErr, hint: mErr ?? t(v.tags['motion'] ? 'screen.defVehicle.motionHintInMotion' : 'screen.defVehicle.motionHint', { mp: mpSeen }) }));
          const vd = vehicleDef(env, v)!;
          const dDisp = smokeDispenser(env, vd);
          if (dDisp && dDisp.kind !== 'sM') {
            const sErr = plain(session.check({ type: 'defSmoke', vehicle: v.id }));
            items.push(action(vehicleEntry(v, pile, t('screen.defVehicle.smoke', { kind: dDisp.kind, n: dDisp.n })), () => run({ type: 'defSmoke', vehicle: v.id }), { icon: '☁', disabled: !!sErr, hint: sErr ?? t('screen.defVehicle.smokeHint') }));
          }
        }
      // Full ASL Chapter D Defensive First Fire: Motion Attempt (D2.401), Gun Duel (C2.2401), CC & Non-CC Reaction Fire (D7.21–D7.22).
      if (decision.kind === 'firstFire' && fullAslRules && owner) {
        const checkFn = (a: Record<string, unknown>) => plain(session.check(a as never));
        for (const e of firstFireChapterDEntries(env, hex, owner, ms, checkFn)) {
          if ('items' in e) items.push(group(e.label, e.items.map((x) => action(x.label, () => run(x.action as never, true), { icon: x.icon, disabled: x.disabled, hint: x.hint })), { icon: e.icon, hint: e.hint }));
          else items.push(action(e.label, () => run(e.action as never, true), { icon: e.icon, disabled: e.disabled, hint: e.hint }));
        }
      }
      // The end-of-phase turn without MP (SK4 3.3.2): hull and turret each pick a hexspine on the map; the vehicle then fires
      // no more this phase, and a PFPh turn keeps it from moving (ASLRB C3.22).
      if (!declared && decision.kind === 'phase' && (phase === 'PFPh' || phase === 'DFPh' || phase === 'AFPh'))
        for (const v of unitsHere.filter((p) => p.side === owner && vehicleDef(env, p) && !p.tags['wreck'])) {
          const pile = unitsHere.filter((p) => p.side === owner && vehicleDef(env, p) && !p.tags['wreck']).length > 1;
          const vca = Number(v.tags['vca'] ?? 0);
          const tca = Number(v.tags['ca'] ?? vca);
          const after = phase === 'PFPh' ? t('screen.vehicleTurn.afterPfph') : t('screen.vehicleTurn.after');
          const turretOn = vehicleDef(env, v)!.turret !== 'NT';
          const parts: { what: string; key: 'vca' | 'tca'; current: number; icon: string }[] = [{ what: t('screen.ca.vehicle'), key: 'vca', current: vca, icon: '◠' }];
          if (turretOn) parts.push({ what: t('screen.ca.turret'), key: 'tca', current: tca, icon: '◎' });
          // Hull, turret, and hull and turret: one wheel entry that opens onto them (`turnEntries`).
          const turns: { part: string; item: WheelItem }[] = [];
          for (const part of parts) {
            const act = (spine: number) => ({ type: 'vehicle.face', vehicle: v.id, [part.key]: spine });
            const open = [0, 1, 2, 3, 4, 5].some((s) => s !== part.current && !session.check(act(s)));
            const why = open ? null : plain(session.check(act((part.current + 1) % 6)));
            turns.push({
              part: part.key === 'vca' ? t('screen.vehicleTurn.partHull') : t('screen.vehicleTurn.partTurret'),
              item: action(vehicleEntry(v, pile, turnWithoutFiringLabel(part.key === 'vca' ? t('screen.vehicleTurn.turnHull') : t('screen.vehicleTurn.turnTurret'))), () => setRing({ hex, piece: v.id, what: part.what, current: part.current, note: t('screen.vehicleTurn.note', { after }), action: (spine) => (spine === part.current ? null : act(spine)) }), {
                icon: part.icon,
                disabled: !open,
                hint: why ?? `${t('screen.vehicleTurn.hint', { after })}${turnAndFireHint(gunsFireable(hex).some((w) => w.id === v.id) ? fireEntryFor(v) : null)}`,
              }),
            });
          }
          // Hull and turret in the one end-of-phase change (SK4 3.3.2 "A TCA/VCA may also be changed"): the hull's spine,
          // then the turret's, which otherwise rides round with the hull (SK4 7.8). Turning one alone ends the vehicle's
          // turn for the phase, so the other could not follow.
          if (turretOn) {
            // The turret's spine is absolute; left where the hull carries it, it is not sent.
            const both = (hullSpine: number, turretSpine: number) => {
              const riding = (tca + hullSpine - vca + 6) % 6;
              return { type: 'vehicle.face', vehicle: v.id, ...(hullSpine !== vca ? { vca: hullSpine } : {}), ...(turretSpine !== riding ? { tca: turretSpine } : {}) };
            };
            const hullOk = (s: number) => s === vca || !session.check({ type: 'vehicle.face', vehicle: v.id, vca: s });
            const turretOk = [0, 1, 2, 3, 4, 5].some((s) => s !== tca && !session.check({ type: 'vehicle.face', vehicle: v.id, tca: s }));
            const open = turretOk && [0, 1, 2, 3, 4, 5].some((s) => s !== vca && hullOk(s));
            const why = open ? null : plain(session.check({ type: 'vehicle.face', vehicle: v.id, vca: (vca + 1) % 6 })) ?? plain(session.check({ type: 'vehicle.face', vehicle: v.id, tca: (tca + 1) % 6 }));
            turns.push({
              part: t('screen.vehicleTurn.partBoth'),
              item: action(vehicleEntry(v, pile, turnWithoutFiringLabel(t('screen.vehicleTurn.turnBoth'))), () =>
                setRing({
                  hex,
                  piece: v.id,
                  what: t('screen.ca.vehicle'),
                  current: vca,
                  note: t('screen.vehicleTurn.hullFirst'),
                  action: (spine) => (spine === vca ? null : { type: 'vehicle.face', vehicle: v.id, vca: spine }),
                  then: (hullSpine) => {
                    const riding = (tca + hullSpine - vca + 6) % 6;
                    return { hex, piece: v.id, what: t('screen.ca.turret'), turret: true, current: riding, note: t('screen.vehicleTurn.note', { after }), action: (spine) => (hullSpine === vca && spine === tca ? null : both(hullSpine, spine)) };
                  },
                }), {
                icon: '◎',
                disabled: !open,
                hint: why ?? t('screen.vehicleTurn.bothHint', { after }),
              }),
            });
          }
          items.push(...turnEntries(turns, vehicleEntry(v, pile, t('screen.vehicleTurn.withoutFiring')), after));
          // A smoke dispenser is used only in a Movement Phase (SK4 7.5): greyed here with the reason.
          const disp = smokeDispenser(env, vehicleDef(env, v)!);
          if (disp) items.push(action(vehicleEntry(v, pile, t('screen.defVehicle.smoke', { kind: disp.kind, n: disp.n })), () => {}, { icon: '☁', disabled: true, hint: t(SMOKE_DISPENSER_MPH_ONLY) }));
        }
      // A vehicle's machine guns fire together, on the IFT (SK4 7.8).
      if (!declared)
        for (const v of unitsHere.filter((p) => p.side === owner && vehicleDef(env, p) && !p.tags['wreck'])) {
          const mgs = vehicleMgsReady(v);
          const pile = unitsHere.filter((p) => p.side === owner && vehicleDef(env, p) && !p.tags['wreck']).length > 1;
          // An MG barred whatever the target (a turret Rear MG in the phase its MA fired, ASLRB D1.82; a Buttoned Up
          // AAMG) stays on the menu, greyed with the reason.
          for (const w of vehicleMgsUnfired(v)) {
            const why = vehicleMgUnavailable(env, w.id);
            if (why) items.push(action(vehicleEntry(v, pile, t('screen.vehicleFire.mg', { mg: mgLabel([w]) })), () => {}, { icon: '✦', disabled: true, hint: why }));
          }
          if (!mgs.length) continue;
          const err = plain(env.query('fire.illegal', { decl: { units: [], sw: mgs.map((w) => w.id), target: hex }, mode: decision.kind === 'firstFire' ? 'first' : FIRE_MODE[phase]!, side: owner }, null));
          // The vehicle's own hex stands in for a target here: only what stops the MGs at any target greys the entry out
          // (it read "Cannot fire into own hex", which disabled the entry for every vehicle).
          const arcErr = err && !/Covered Arc|Unknown target|own hex/.test(err) ? err : null;
          items.push(action(vehicleEntry(v, pile, t('screen.vehicleFire.mgs', { mgs: mgLabel(mgs) })), () => declareFire(hex, mgs.map((w) => w.id), ''), { icon: '✦', disabled: !!arcErr, hint: arcErr ?? t('screen.vehicleFire.mgsHint') }));
          // The MA's IFE adds to the MGs' FP in one attack; at one target they must fire together (SK4 7.8).
          const ife = vehicleIfe(env, v);
          if (ife && !v.tags['fire'] && !v.tags['malf'] && !v.tags['maDisabled']) {
            const ma = vehicleDef(env, v)!.ma!;
            const all = [v.id, ...mgs.map((w) => w.id)];
            const ifeErr = plain(env.query('fire.illegal', { decl: { units: [], sw: all, target: hex }, mode: decision.kind === 'firstFire' ? 'first' : FIRE_MODE[phase]!, side: owner }, null));
            const ifeArcErr = ifeErr && !/Covered Arc|Unknown target|outside|own hex/.test(ifeErr) ? ifeErr : null;
            items.push(
              action(vehicleEntry(v, pile, t('screen.vehicleFire.ife', { ma: `${ma.caliber}${ma.barrel ?? ''}`, ife: ife.ife, mgs: mgLabel(mgs) })), () => declareFire(hex, all, ''), {
                icon: '✦',
                disabled: !!ifeArcErr,
                hint: ifeArcErr ?? t('screen.vehicleFire.ifeHint'),
              }),
            );
          }
          if (mgs.length > 1)
            items.push(group(vehicleEntry(v, pile, t('screen.vehicleFire.oneMg')), mgs.map((w) => action(mgLabel([w]), () => declareFire(hex, [w.id], ''))), { icon: '✦' }));
        }
      if (own.length && !declared) {
        // Declare fire with the units here (the ticked ones, or the whole stack), led by a leader or not.
        const label = units.length < own.length ? t('screen.fireWheel.fireN', { n: units.length }) : t('screen.fireWheel.fire');
        // A hero counter is no leader and directs nothing (ASLRB A15.2): he fires as a unit of the stack.
        const leaders = fireLeaders(env, leadersHere(hex), units, own).filter((l) => mayDirect(env, l));
        // Units waiting offboard "may not perform any action while offboard except move during the MPh" (SK4 3.3).
        const offboard = units.some((id) => state.pieces[id]?.loc.kind === 'offboard') ? t(OFFBOARD_NO_FIRE) : null;
        const halted = offboard ?? plain(actionIllegal(env, units)) ?? leaderSwBarred(env, units, decision.kind === 'firstFire' ? 'first' : FIRE_MODE[phase]!);
        const fireMode: FireMode = decision.kind === 'firstFire' ? 'first' : FIRE_MODE[phase]!;
        // Full ASL: a heroic leader directs with his leadership or fires with his heroic -1, never both (ASLRB A15.21): two
        // entries, each greyed with the engine's reason.
        const leaderWays = (l: Piece): WheelItem[] => {
          const firers = units.filter((id) => id !== l.id && state.pieces[id] && !['leader', 'sw', 'gun'].includes(defOf(env, state.pieces[id]).kind));
          const ways = heroicFireWays(env, l, firers, {
            mode: fireMode,
            rofShot: isRofShot(env, { units: firers, sw: units.filter((id) => state.pieces[id] && defOf(env, state.pieces[id]).kind === 'sw') }),
            parts: [...firers, ...units.filter((id) => state.pieces[id] && defOf(env, state.pieces[id]).kind === 'sw')],
            probe: (ids) => {
              const why = plain(env.query('fire.illegal', { decl: { units: ids, sw: [], target: hex }, mode: fireMode, side: owner }, null));
              // The stack's own hex stands in for the target: only what bars him at any target greys the entry.
              return why && !/Covered Arc|Unknown target|own hex|own Location|LOS|range|target/i.test(why) ? why : null;
            },
          });
          if (!ways) return [directBy(l, units, () => declareFire(hex, units, l.id))];
          const others = units.filter((id) => id !== l.id);
          return [
            action(ways.direct.label, () => declareFire(hex, units, l.id), { disabled: !!ways.direct.why, hint: ways.direct.why ?? ways.direct.hint }),
            action(ways.heroic.label, () => declareFire(hex, others, '', [l.id]), { disabled: !!ways.heroic.why, hint: plain(ways.heroic.why) ?? ways.heroic.hint }),
          ];
        };
        if (halted) items.push(action(label, () => {}, { icon: '✦', disabled: true, hint: halted }));
        else if (leaders.length)
          items.push(
            group(label, [action(t('screen.fireWheel.noLeader'), () => declareFire(hex, units, '')), ...leaders.flatMap(leaderWays)], {
              icon: '✦',
              hint: t('screen.fireWheel.fireHint'),
            }),
          );
        else items.push(action(label, () => declareFire(hex, units, ''), { icon: '✦', hint: t('screen.fireWheel.fireHint') }));
        // A weapon that kept its ROF fires again alone, and a leader who directed it may direct it again (SK4 1.2.3 "to
        // direct ROF ... attacks"); with its holder's own FP added it is a new attack, which he may not. So the ROF shot is
        // offered on its own whenever the selection holds more than those weapons.
        const rofSws = rofRepeat(env, units);
        if (!halted && rofSws) {
          const rofLabel = t('screen.fireWheel.rofAgain', { weapons: rofSws.map((id) => pieceLabel(env, state.pieces[id]).replace(/^\S+ /, '')).join(' + ') });
          const rofLeaders = fireLeaders(env, leadersHere(hex), rofSws, own).filter((l) => mayDirect(env, l));
          const hint = t('screen.fireWheel.rofHint');
          if (rofLeaders.length)
            items.push(group(rofLabel, [action(t('screen.fireWheel.noLeader'), () => declareFire(hex, rofSws, '')), ...rofLeaders.map((l) => directBy(l, rofSws, () => declareFire(hex, rofSws, l.id)))], { icon: '✦', hint }));
          else items.push(action(rofLabel, () => declareFire(hex, rofSws, ''), { icon: '✦', hint }));
        }
      }
      // A FT never combines with another attack nor forms a Fire Group, and no leader directs it (SK1 4.2): it has its
      // own entry that fires it alone, whatever else is ticked. The stack's Fire leaves it out (`swLeftOut`).
      if (!declared) {
        const fts = Object.values(state.pieces).filter((p) => p.loc.kind === 'held' && own.includes(p.loc.by) && (defOf(env, p) as { type?: string }).type === 'FT');
        for (const ft of fts) {
          const holder = state.pieces[(ft.loc as { by: PieceId }).by]!;
          // The rules judge the FT alone in this phase's mode (a FT that has fired this Player Turn, one with no SFF/FPF);
          // the stack's own hex stands in for the target, so only what stops it at any target greys the entry out (a
          // First Fire FT may still Final Fire at an adjacent hex, ASLRB A8.4).
          const ftErr = plain(env.query('fire.illegal', { decl: { units: [], sw: [ft.id], target: hex }, mode: decision.kind === 'firstFire' ? 'first' : FIRE_MODE[phase]!, side: owner }, null));
          const anyTarget = ftErr && !/own hex|Unknown target|adjacent hex|not ADJACENT|out of range|LOS/.test(ftErr) ? ftErr : null;
          const why = holder.tags['pinned'] === true ? t('screen.fireWheel.ftPinned') : (plain(actionIllegal(env, [holder.id])) ?? anyTarget);
          items.push(
            action(fts.length > 1 ? t('screen.fireWheel.ftBy', { unit: pieceLabel(env, holder).replace(/^\S+ /, '') }) : t('screen.fireWheel.ft'), () => declareFire(hex, [ft.id], ''), {
              icon: '🔥',
              disabled: !!why,
              hint: why ?? t('screen.fireWheel.ftHint'),
            }),
          );
        }
      }
      if (own.length && declared && !inGroup) {
        const add = () => setSelected((s) => new Set([...s, ...own]));
        const leaders = directors.length ? leadersHere(hex).filter((l) => mayDirect(env, l)) : [];
        // A stack not next to the group cannot join it (SK1 3.2); the engine would refuse the shot only once the
        // target is clicked.
        const blocked = addToGroupBlocked(env, selected, own);
        // A directed Fire Group needs a directing leader in every hex (SK1 3.2): adding a stack
        // means naming its leader too, or giving up the direction.
        if (blocked) items.push(action(t('screen.fireWheel.addToGroup'), add, { icon: '＋', disabled: true, hint: blocked }));
        else if (leaders.length)
          items.push(
            group(
              t('screen.fireWheel.addToGroup'),
              [
                ...leaders.map((l) =>
                  directBy(l, [...selected, ...own], () => {
                    add();
                    setDirectors((d) => [...d, l.id]);
                  }),
                ),
                action(t('screen.fireWheel.noLeaderUndirected'), () => {
                  add();
                  setDirectors([]);
                }),
              ],
              { icon: '＋', hint: t('screen.fireWheel.addToGroupHint') },
            ),
          );
        else
          items.push(
            action(t('screen.fireWheel.addToGroup'), add, {
              icon: '＋',
              hint: directors.length ? t('screen.fireWheel.addNoLeaderHint') : t('screen.fireWheel.addToGroupHint'),
            }),
          );
      } else if (own.length && inGroup) {
        items.push(action(t('screen.fireWheel.cancel'), () => { setDeclared(false); setTarget(null); setGunShot(null); }, { icon: '✕', hint: t('screen.fireWheel.cancelHint') }));
      }
      if (gunShot && gunHexOf(env, gunShot.gun) === hex) items.push(action(t('screen.fireWheel.cancelGun'), () => { setDeclared(false); setTarget(null); setGunShot(null); setSelected(new Set()); }, { icon: '✕' }));
      // A Gun that will not fire may turn to a new Covered Arc at the end of its own fire phase (SK4 3.2.4): doing so ends
      // its fire and its crew's this phase. To turn and shoot, the player picks the target through Fire (case 8 DRM).
      if (decision.kind === 'phase' && !declared)
        for (const g of gunsFireable(hex).filter((w) => gunDef(env, w))) {
          const why = plain(env.query('gun.canChangeCa', { gun: g.id }, null));
          const label = turnWithoutFiringLabel(t('screen.gunTurn.turn', { gun: pieceLabel(env, g).replace(/^\S+ /, '') }));
          if (why) items.push(action(label, () => {}, { icon: '◠', disabled: true, hint: why }));
          else
            items.push(
              action(
                label,
                () => setRing({ hex, piece: g.id, what: t('screen.ca.gun'), current: coveredArc(g), note: t('screen.gunTurn.note'), action: (spine) => (spine === coveredArc(g) ? null : { type: 'gun.changeCa', gun: g.id, ca: spine }) }),
                { icon: '◠', hint: `${t('screen.gunTurn.hint', { spine: spineLabel(env, hex, coveredArc(g)) })}${turnAndFireHint(fireEntryFor(g))}` },
              ),
            );
        }
      if (canPass) items.push(action(passLabel, passFirstFire, { icon: '—', hint: passHint }));
    }
    if (decision.kind === 'motionFacing' && turnable && hex === turnable.hex) {
      // Free turns in Motion (SK4 3.3.2.1): a ring of hexspines around the vehicle to click.
      const tv = turnable.v;
      const vca = Number(tv.tags['vca'] ?? 0);
      const tca = Number(tv.tags['ca'] ?? vca);
      items.push(action(t('screen.vehicle.turnHull'), () => setRing({ hex, piece: tv.id, what: t('screen.ca.vehicle'), current: vca, note: turnable.hullHint, action: (spine) => (spine === vca ? null : turnable.turn(spine)) }), { icon: '◠', hint: t('screen.motionFacing.vcaHint', { spine: spineLabel(env, hex, vca) }) }));
      if (vehicleDef(env, tv)!.turret !== 'NT')
        items.push(action(t('screen.vehicle.pointTurret'), () => setRing({ hex, piece: tv.id, what: t('screen.ca.turret'), turret: true, current: tca, note: turnable.turretHint, action: (spine) => (spine === tca ? null : turnable.turret(spine)) }), { icon: '◎', hint: t('screen.motionFacing.tcaHint', { spine: spineLabel(env, hex, tca) }) }));
    }
    if (facingDone) items.push(action(t('screen.motionFacing.done'), facingDone, { icon: '✓', hint: t('screen.motionFacing.doneHint') }));

    if (decision.kind === 'phase' && phase === 'RtPh' && routing) {
      // A rout under way: the next hexes it may enter, and stopping where it is when that is legal.
      // The next hexes are clicked on the map (amber), never picked from a list.
      if (canStopRout) items.push(action(t('screen.routWheel.stopHere'), () => run({ type: 'rout.stop', unit: routing.unit }), { icon: '⌂', hint: t('screen.routWheel.stopHereHint') }));
      // Full ASL: its destination re-figured (ASLRB A10.51): the new one to designate, the shelters it may not choose greyed.
      if (hexOfId(state, routing.unit) === hex)
        for (const d of destinationEntries(env, routing.unit)) items.push(action(d.label, () => designateRout(routing.unit, d.to), { icon: '⚑', disabled: d.disabled, hint: d.hint }));
      // Full ASL: a squad Reduced to a HS by a minefield attack routs on by default, or ends its rout here (ASLRB B28.413).
      if (legal.some((a) => a.type === 'rout.endHere' && a['unit'] === routing.unit))
        items.push(action(t('screen.routWheel.endHere'), () => run({ type: 'rout.endHere', unit: routing.unit }), { icon: '⏹', hint: t('screen.routWheel.endHereHint') }));
      // Full ASL: on top of the Wire, the Wire Exit dr comes before any step (ASLRB B26.41).
      if (legal.some((a) => a.type === 'rout.wire' && a['unit'] === routing.unit))
        items.push(action(t('screen.routWheel.wire'), () => run({ type: 'rout.wire', unit: routing.unit }), { icon: '⌇', hint: t('screen.routWheel.wireHint') }));
      items.push(...routStairs(routing.unit));
      // Right-clicked on one of the amber hexes: that step, as a click on it would take (the road-or-woods choice too).
      if (routStepTo(routing.unit, hex)) items.push(...(woodsRoadRout(routing.unit, hex) ?? [action(t('screen.routWheel.into', { hex: hexLabel(hex) }), () => routStep(routing.unit, hex), { icon: '➜', hint: t('screen.routWheel.intoHint') })]));
      // On the routing unit itself, with nowhere to stop: say what is left to do rather than "nothing to do".
      else if (hexOfId(state, routing.unit) === hex && !canStopRout)
        items.push(
          action(t('screen.routWheel.routOn'), () => {}, {
            icon: '➜',
            disabled: true,
            hint: routStopWhy ?? (routEndNames ? t('screen.routWheel.notReachedEnds', { ends: routEndNames }) : t('screen.routWheel.notReached')),
          }),
        );
      // Other broken units here wait for this rout to end: say so, and where the router must still go (SK1 3.6).
      for (const b of unitsHere.filter((p) => p.side === owner && p.id !== routing.unit && p.tags['broken'] && !routInfo(p.id)?.done && !routing.escort.includes(p.id))) {
        const why = routWaitHint(env, b.id);
        if (why) items.push(action(t('screen.routWheel.rout', { unit: pieceLabel(env, b).replace(/^\S+ /, '') }), () => {}, { icon: '➜', disabled: true, hint: why }));
      }
    } else if (decision.kind === 'phase' && phase === 'RtPh') {
      const broken = unitsHere.filter((p) => p.side === owner && p.tags['broken']);
      for (const b of broken) {
        const r = routInfo(b.id);
        if (r?.done) continue;
        const stay = action(t('screen.routWheel.stay'), () => run({ type: 'rout.stay', unit: b.id }), {
          icon: '⌂',
          disabled: !!r?.must,
          hint: r?.must && r.reason ? t('screen.routWheel.mustRout', { reason: routReason(r.reason) }) : b.loc.kind === 'hex' && b.loc.sub === 'pb' ? t('screen.routWheel.inPillbox') : t('screen.routWheel.noRout'),
        });
        // The rout is walked on the map, hex by hex: the entry selects the unit (with the Good Order
        // leader going along, SK1 3.6, when one is picked), the hexes it may enter light up amber, and a
        // click on one is the first step. Low Crawl is the toggle below.
        // Full ASL: the destination to designate before the first step (ASLRB A10.51), the shelters it may not choose greyed.
        const dests = destinationEntries(env, b.id);
        const canRout = legal.some((a) => a.type === 'rout.step' && a['unit'] === b.id) || dests.some((d) => !d.disabled);
        const escorts = routEscorts(env, b.id);
        const pick = (leaders: PieceId[]) => () => { setSelectedHex(hex); setSelected(new Set([b.id, ...leaders])); };
        const children = [stay];
        // Full ASL: a unit on top of the Wire rolls its Wire Exit dr first; getting beneath may be its whole rout (ASLRB B26.4, B26.41).
        const wireDr = legal.filter((a) => a.type === 'rout.wire' && a['unit'] === b.id);
        for (const a of wireDr)
          children.push(
            action(
              a['lowCrawl']
                ? t('screen.routWire.lowCrawl')
                : (a['leaders'] as string[] | undefined)?.length
                  ? t('screen.routWire.withLeaders', { leaders: (a['leaders'] as string[]).map((l) => pieceLabel(env, state.pieces[l]).replace(/^\S+ /, '')).join(', ') })
                  : t('screen.routWire.alone'),
              () => run({ type: 'rout.wire', unit: b.id, ...(a['lowCrawl'] ? { lowCrawl: true } : {}), ...(a['leaders'] ? { leaders: a['leaders'] } : {}) }),
              {
                icon: '⌇',
                hint: a['lowCrawl']
                  ? t('screen.routWire.lowCrawlHint')
                  : (a['leaders'] as string[] | undefined)?.length
                    ? t(r?.must ? 'screen.routWire.leadersMustHint' : 'screen.routWire.leadersHint')
                    : t(r?.must ? 'screen.routWire.mustHint' : 'screen.routWire.hint'),
              },
            ),
          );
        if (!canRout && !wireDr.length) {
          const why = routRefusals(b.id);
          children.push(action(t('screen.routWheel.noHex'), () => {}, { icon: '✖', disabled: true, hint: why.length ? why.join('; ') : t('screen.routWheel.noHexHint') }));
        }
        for (const d of dests) children.push(action(d.label, () => { setSelectedHex(hex); setSelected(new Set([b.id])); designateRout(b.id, d.to); }, { icon: '⚑', disabled: d.disabled, hint: d.hint }));
        if (canRout) {
          children.push(...routStairs(b.id));
          children.push(action(escorts.length ? t('screen.routWheel.alone') : t('screen.routWheel.clickHex'), pick([]), { icon: '➜', hint: t('screen.routWheel.clickHexHint') }));
          for (const l of escorts) {
            // Full ASL: a leader carrying more than his IPC routs on fewer MF, and the two keep to them (ASLRB A10.711, A4.42).
            const escortMf = env.query('rout.escortMf', { leader: l }, null);
            const short = (escortMf ?? env.query('rout.mf', { unit: l }, 6)) < env.query('rout.mf', { unit: b.id }, 6);
            children.push(
              action(t('screen.routWheel.withLeader', { leader: pieceLabel(env, state.pieces[l]).replace(/^\S+ /, '') }), pick([l]), {
                icon: '➜',
                hint: short ? (escortMf === null ? t('screen.routWheel.withLeaderWoundedHint') : t('screen.routWheel.withLeaderShortHint')) : t('screen.routWheel.withLeaderHint'),
              }),
            );
          }
          // A leader stacked with it who may not rout along for a reason of his own (full ASL: more than two PP, A4.42).
          for (const p of Object.values(state.pieces)) {
            if (p.side !== b.side || p.id === b.id || escorts.includes(p.id) || defOf(env, p).kind !== 'leader' || p.tags['broken'] || locOf(state, p) !== locOf(state, b)) continue;
            const why = env.query('rout.escortIllegal', { leader: p.id }, null);
            if (why) children.push(action(t('screen.routWheel.withLeaderBarred', { leader: pieceLabel(env, p).replace(/^\S+ /, '') }), () => {}, { icon: '➜', disabled: true, hint: why }));
          }
        }
        items.push(group(r?.must ? t('screen.routWheel.mustRoutUnit', { unit: pieceLabel(env, b).replace(/^\S+ /, '') }) : pieceLabel(env, b).replace(/^\S+ /, ''), children, { icon: '☠', hint: r?.must && r.reason ? t('screen.routWheel.mustRout', { reason: routReason(r.reason) }) : r?.cannot ? t('screen.routWheel.cannotRout', { why: ROUT_BAR_TEXT[r.cannot] }) : t('screen.routWheel.mayRout') }));
      }
      // The click-to-rout Low Crawl toggle, only where a broken unit here may Low Crawl now.
      if (broken.some((b) => legal.some((a) => a.type === 'rout.step' && a['unit'] === b.id && a['lowCrawl'])))
        items.push(action(t('screen.routWheel.lowCrawl'), () => setLowCrawl(!lowCrawl), { icon: '↓', active: lowCrawl, hint: t('screen.routWheel.lowCrawlHint') }));
      // Full ASL: a Disrupted unit that routs never Low Crawls (ASLRB A19.12): the toggle greyed with why.
      else if (broken.some((b) => isDisrupted(b) && legal.some((a) => a.type === 'rout.step' && a['unit'] === b.id)))
        items.push(action(t('screen.routWheel.lowCrawl'), () => {}, { icon: '↓', disabled: true, hint: DISRUPTED_NO_LOW_CRAWL }));
      if (broken.length) items.push({ ...selectAll, label: t('screen.routWheel.select'), hint: t('screen.routWheel.selectHint') } as WheelItem);
    }

    // Full ASL Voluntary Break (ASLRB A10.41): the side's step at the start of its rout step. Each of its unbroken units here
    // gets the entry, greyed with the engine's reason where it may not break; the HUD's button ends the step.
    if (decision.kind === VOL_BREAK_DECISION && decision.owner === owner) {
      for (const p of unitsHere.filter((u) => u.side === owner && !u.tags['broken'] && (defOf(env, u).kind === 'leader' || defOf(env, u).kind === 'squad' || defOf(env, u).kind === 'hs' || defOf(env, u).kind === 'crew'))) {
        const why = plain(session.check({ type: 'rout.volBreak', unit: p.id }));
        items.push(
          action(t('screen.volBreak.label', { unit: pieceLabel(env, p).replace(/^\S+ /, '') }), () => run({ type: 'rout.volBreak', unit: p.id }), {
            icon: '⇣',
            disabled: !!why,
            hint: why ?? t('screen.volBreak.hint'),
          }),
        );
      }
    }

    // Full ASL Prisoners (ASLRB A20): a surrender's receiving units in its own Location (A20.21), its refusal (A20.3) and the
    // excess freed; the Guard's actions (A20.5, A20.51); Massacre (A20.4), confirmed in the Modal. Greyed with the reason.
    if (surrender && surrender.hex === hex)
      for (const r of surrender.receivers.filter((x) => x.hex === hex)) {
        const a = { type: 'surrender.accept', to: r.unit, units: r.fit };
        const why = r.fit.length ? plain(session.check(a)) : t('screen.prisoner.noRoom');
        items.push(action(t('screen.prisoner.take', { unit: r.text }), () => run(a), { icon: '⛓', disabled: !!why, hint: why ?? t('screen.prisoner.takeHint') }));
      }
    for (const en of prisonerEntries(env, decision, owner, hex)) {
      const why = plain(session.check(en.action));
      items.push(action(en.label, () => (en.confirm ? setPrisonerAsk(en) : run(en.action)), { icon: en.icon, disabled: !!why, hint: why ?? en.hint }));
    }
    // Full ASL Heat of Battle: Battle Hardening accepted or refused on the unit's wheel (ASLRB A15.3); a wounded man carried
    // by a Good Order MMC of his Location (A17.2). Greyed with the engine's reason.
    for (const en of [...hardenEntries(env, decision, owner, hex, (a) => plain(session.check(a as never))), ...carryEntries(env, decision, owner, hex, (a) => plain(session.check(a as never)))])
      items.push(action(en.label, () => run(en.action as never), { icon: en.icon, disabled: !!en.why, hint: en.why ?? en.hint }));
    // The berserk charge: the 1-PP SW kept within its IPC, with their counters (ASLRB A15.431); Battle Hardening instead of
    // a charge with no route (A15.45, A15.44). Greyed with the engine's reason.
    for (const en of [...keepEntries(env, decision, owner, hex, (a) => plain(session.check(a as never))), ...chargeHardenEntries(env, decision, owner, hex, (a) => plain(session.check(a as never)))])
      items.push(action(en.label, () => run(en.action as never), { icon: en.icon, disabled: !!en.why, hint: en.why ?? en.hint, ...(en.images ? { images: en.images } : {}) }));

    // Full ASL: Wall Advantage over the wall hexsides (a roadblock) of the hex (ASLRB B9.32, B9.322); a mandatory one is the engine's.
    // In the RPh the claims wait for the end-of-RPh step, the ATTACKER first (B9.322).
    if ((decision.kind === 'phase' || decision.kind === WA_RPH_DECISION) && fullAslRules) {
      for (const p of waUnitsHere(env, unitsHere, owner)) {
        const forfeit = hasWa(env, p);
        const type = forfeit ? 'wa.forfeit' : 'wa.claim';
        const why = plain(session.check({ type, unit: p.id }));
        items.push(
          action(t(forfeit ? 'screen.wa.forfeit' : 'screen.wa.claim', { unit: pieceLabel(env, p).replace(/^\S+ /, '') }), () => run({ type, unit: p.id }), {
            icon: '▥',
            disabled: !!why,
            hint: why ?? (forfeit ? t('screen.wa.forfeitHint') : t('screen.wa.claimHint')),
          }),
        );
      }
    }
    // Full ASL: designate Opportunity Firers in the PFPh (ASLRB A7.25); each refusal is the engine's reason.
    if (decision.kind === 'phase' && phase === 'PFPh' && fullAslRules) {
      const opps = oppEntries(env, owner, unitsHere, (x) => plain(session.check(x as never)));
      if (opps.length === 1) {
        const e = opps[0]!;
        items.push(action(e.label, () => run({ type: 'fire.opportunity', units: e.units }), { icon: '◎', disabled: e.disabled, hint: e.hint }));
      } else if (opps.length > 1) {
        items.push(
          group(
            'Opportunity Fire…',
            opps.map((e) =>
              action(e.label.replace(/^Opportunity Fire \(A7\.25\): /, ''), () => run({ type: 'fire.opportunity', units: e.units }), {
                icon: '◎',
                disabled: e.disabled,
                hint: e.hint,
              }),
            ),
            { icon: '◎', hint: 'Designate Opportunity Firers in the PFPh: no Prep Fire or movement now; full FP in the AFPh (ASLRB A7.25)' },
          ),
        );
      }
    }
    // A stack none of whose units may advance keeps the entry, greyed, with the reason (manhandlers may not advance, SK4 6.5).
    if (decision.kind === 'phase' && phase === 'APh' && !units.length) {
      const stuck = unitsHere.filter((p) => p.side === owner && !isWeaponDef(defOf(env, p))).map((p) => p.id);
      const why = stuck.length ? statics.map.neighbors(hex).map((to) => plain(session.check({ type: 'advance', units: stuck, to }))).find((m) => m) : null;
      if (why) items.push(action(t('screen.advanceWheel.advance'), () => {}, { icon: '➜', disabled: true, hint: why }));
    }
    if (decision.kind === 'phase' && phase === 'APh' && units.length) {
      // Hexes are picked on the map, never from a list: the entry selects the units, the hexes they may
      // advance into light up green, and a click on one advances them.
      // On the map, or off it from an exit hex (ASLRB A2.6: units leave the map "using normal MPh/APh capabilities").
      const offboard = statics.map.offboard('N,E,S,W').filter((o) => statics.map.offboardNeighbors(o.id).onboard.includes(hex)).map((o) => o.id);
      // Upstairs, a hex beside stands for its same floor (ASLRB A4.7, B23.422).
      const tos = advanceTos(legal, units);
      const targets = [...statics.map.neighbors(hex), ...offboard].map((h) => clickLoc(tos, h, hex)).filter((to) => session.check({ type: 'advance', units, to }) === null);
      if (targets.length)
        items.push(action(t('screen.advanceWheel.clickHex'), () => { setSelectedHex(hex); setSelected(new Set(units)); }, { icon: '➜', hint: targets.some((to) => offboard.includes(to)) ? t('screen.advanceWheel.clickHexExitHint') : t('screen.advanceWheel.clickHexHint') }));

      // Full ASL: up or down the stairs of this hex, one Location (ASLRB A4.7, B23.422).
      const at = state.pieces[units[0]!] ? locOf(state, state.pieces[units[0]!]!) : null;
      for (const to of statics.map.hex(hex) ? locationsOf(env, hex) : []) {
        if (!at || to === at) continue;
        const why = plain(session.check({ type: 'advance', units, to }));
        if (why === 'Advance is one hex') continue;
        // Full ASL: into the pillbox of this hex as its one Location, or out of it into this hex (B30.42, B30.44, B30.6).
        if (isPillboxLoc(to) || isPillboxLoc(at)) {
          const into = isPillboxLoc(to);
          items.push(action(into ? t('screen.advanceWheel.intoPillbox') : t('screen.advanceWheel.outOfPillbox'), () => run({ type: 'advance', units, to }), { icon: into ? '⌂' : '⬆', disabled: !!why, hint: why ?? (into ? t('screen.advanceWheel.intoPillboxHint') : t('screen.advanceWheel.outOfPillboxHint')) }));
          continue;
        }
        const roof = isRoofLoc(to);
        const up = roof || levelOfLoc(to) > levelOfLoc(at);
        // Down names the Location reached: from level 2 the stairs lead to level 1, not the ground.
        items.push(action(roof ? 'Advance onto the rooftop' : up ? t('screen.advanceWheel.up', { level: levelOfLoc(to) }) : levelOfLoc(to) ? t('screen.advanceWheel.downTo', { level: levelOfLoc(to) }) : t('screen.advanceWheel.down'), () => run({ type: 'advance', units, to }), { icon: up ? '▲' : '▼', disabled: !!why, hint: why ?? (roof ? 'Onto the rooftop of this building: an advance of one Location (ASLRB B23.8)' : t('screen.advanceWheel.stairsHint')) }));
      }
      // Full ASL: from beneath a trench into the bunker of the next hex, along the trench (ASLRB B30.8).
      for (const to of at && fullAslRules ? adjacentLocs(env, at).filter((l) => isPillboxLoc(l) && hexOfLoc(l) !== hex) : []) {
        const why = plain(session.check({ type: 'advance', units, to }));
        items.push(action(t('screen.advanceWheel.bunker', { hex: hexLabel(hexOfLoc(to)) }), () => run({ type: 'advance', units, to }), { icon: '⌂', disabled: !!why, hint: why ?? t('screen.advanceWheel.bunkerHint') }));
      }
      // S70 caves: into an adjacent cave, or between a cave and the Connection Location (SSR 2).
      for (const to of at ? adjacentLocs(env, at).filter((l) => isCaveLoc(l) || l === connection) : []) {
        const why = plain(session.check({ type: 'advance', units, to }));
        items.push(action(t('screen.connection.advance', { loc: locName(to) }), () => run({ type: 'advance', units, to }), { icon: '◒', disabled: !!why, hint: why ?? (to === connection ? t('screen.advanceWheel.connectionHint') : t('screen.advanceWheel.caveHint')) }));
      }
      if (own.length > 1) items.push(selectAll);
    }
    if (decision.kind === 'phase' && phase === 'APh') {
      // Full ASL Sewer Movement (ASLRB B8.42): units in a Sewer Location may emerge into the Manhole Location in the APh.
      if (sewersParams(env) && owner) {
        const sewerHere = unitsHere.filter((p) => p.side === owner && p.loc.kind === 'hex' && p.loc.sub === 'sewer' && (mmc(env, p) || smc(env, p))).map((p) => p.id);
        const sewerSelected = chosen.filter((id) => sewerHere.includes(id));
        const sewerUnits = sewerSelected.length ? sewerSelected : sewerHere;
        if (sewerUnits.length > 0) {
          const why = plain(sewerEmergeIllegal(env, sewerUnits, owner));
          items.push(
            action('Emerge from Sewer (B8.41)', () => run({ type: 'sewer.emerge', units: sewerUnits }, true), {
              icon: '⬆',
              disabled: !!why,
              hint: why ?? 'Advance out of the Sewer Location into the Manhole Location (ASLRB B8.42)',
            }),
          );
        }
      }
      // Full ASL Crest status (ASLRB B20.9) and Tunnels (ASLRB B8.61) in the APh.
      if (fullAslRules && owner) {
        const checkFn = (a: Record<string, unknown>) => plain(session.check(a as never));
        const toItem = (e: SimpleWheelOption | GroupedWheelOption): WheelItem =>
          'items' in e
            ? group(e.label, e.items.map((x) => action(x.label, () => run(x.action as never, true), { icon: x.icon, disabled: x.disabled, hint: x.hint })), { icon: e.icon, hint: e.hint })
            : action(e.label, () => run(e.action as never, true), { icon: e.icon, disabled: e.disabled, hint: e.hint });
        for (const e of crestEntries(env, hex, units, checkFn)) items.push(toItem(e));
        for (const e of tunnelEntries(env, hex, owner, units, phase, checkFn)) items.push(toItem(e));
      }
      // A vehicle may still Button Up or go CE in the APh (SK4 3.7, ASLRB D5.33).
      const vehiclesHere = vehiclesIn(hex).filter((v) => v.loc.kind === 'hex');
      const chooser = vehicleChooser(hex, vehiclesHere);
      if (chooser) items.push(chooser);
      const v = chosenVehicle(vehiclesHere);
      if (v) items.push(ceEntry(v, vehiclesHere.length > 1));
    }

    // The Close Combat itself (arranging leaders, declaring, the dice) happens in the overlay.
    if (decision.kind === 'ccHex') {
      const here = legal.find((x) => x['hex'] === hex);
      if (here) items.push(action(t('screen.ccWheel.begin'), () => run(here), { icon: '⚔', hint: t('screen.ccWheel.beginHint') }));
    }
    // Full ASL: Gurkhas may make the CC Location's Close Combat Hand-to-Hand at their declaration (ASLRB A25.43, J2.31).
    const hth = gurkhaHthEntry(env, decision, hex, legal);
    if (hth) items.push(action(hth.label, () => (hth.action ? run(hth.action) : undefined), { icon: '⚔', disabled: !!hth.disabled, hint: hth.hint }));

    // Items carried by our units here: pass, drop, repair — each only as the rules allow.
    const carried = unitsHere.filter((p) => p.side === owner).flatMap((u) => swHeldBy(state, u.id)).filter((sw) => !isFixedWeapon(env, sw));
    if (carried.length) {
      const pass = carried.map((sw) => passItem(sw, unitsHere)).filter((x): x is WheelItem => x !== null);
      if (pass.length) items.push(group(t('screen.sw.pass'), pass, { icon: '⇄', hint: t('screen.sw.passHint') }));
      const drops = carried.filter((sw) => session.check({ type: 'move.drop', sw: sw.id }) === null);
      if (drops.length) items.push(group(t('screen.sw.drop'), drops.map((sw) => action(pieceLabel(env, sw), () => run({ type: 'move.drop', sw: sw.id }, true))), { icon: '⤓' }));
      // A weapon that entered disassembled (S66 SSR 2): its MMC puts it together in the PFPh/DFPh, as a SW use.
      for (const sw of carried.filter((w) => w.tags['disassembled'] === true)) {
        const err = plain(session.check({ type: 'sw.assemble', sw: sw.id }));
        items.push(action(t('screen.sw.assemble', { sw: pieceLabel(env, sw).replace(/^\S+ /, '') }), () => run({ type: 'sw.assemble', sw: sw.id }, true), { icon: '⚙', disabled: !!err, hint: err ?? t('screen.sw.assembleHint') }));
      }
      const destroys = carried.filter((sw) => session.check({ type: 'sw.destroy', sw: sw.id }) === null);
      if (destroys.length)
        items.push(
          group(t('screen.sw.destroy'), destroys.map((sw) => action(pieceLabel(env, sw), () => run({ type: 'sw.destroy', sw: sw.id }, true))), {
            icon: '✖',
            hint: t('screen.sw.destroyHint'),
          }),
        );
    }
    // Repairs: SW carried by our units here, and our vehicles' MA and MGs (SK4 3.1 c). Only ever in the Rally Phase (SK1
    // 3.1, SK4 3.1 c), so not offered in the others; in the RPh a greyed entry says why (already tried, say).
    const swRepairs = (phase === 'RPh' ? carried : [])
      .filter((sw) => sw.tags['malf'])
      .map((sw) => {
        const err = plain(session.check({ type: 'rally.repair', unit: (sw.loc as { by: string }).by, sw: sw.id }));
        return action(pieceLabel(env, sw), () => run({ type: 'rally.repair', unit: (sw.loc as { by: string }).by, sw: sw.id }, true), { disabled: !!err, hint: err ?? undefined });
      });
    const vehicleRepairs = phase === 'RPh' ? unitsHere.filter((p) => p.side === owner && isVehiclePiece(p.id)).flatMap((p) => vehicleRepairItems(p)) : [];
    const repairs = [...swRepairs, ...vehicleRepairs];
    if (repairs.length) items.push(group(t('screen.sw.repair'), repairs, { icon: '🔧' }));

    // Attacks a card gives the side against a hex (S35: a Sniper in the Russian DFPh, a Stuka in the German one).
    if (decision.kind === 'phase')
      for (const s of ssrHexAttacks(env, owner)) {
        const a = { type: s.type, hex };
        if (session.check(a) === null) items.push(action(s.label, () => run(a, true), { icon: '✸', hint: s.hint }));
      }
    // Off-board artillery (SSR): at the start of the PFPh, a leader calls a fire mission on a hex. His LOS to it is checked
    // once the call is made (ASLRB A6.11), so every leader who may observe is offered at every hex.
    const oba = decision.kind === 'phase' && phase === 'PFPh' ? artilleryMissions(env, owner) : null;
    if (oba) {
      const spotters = artilleryObservers(env, owner, hex);
      const label = t('screen.obaCall.label', { mission: oba.label, left: oba.left });
      const hint = t('screen.obaCall.hint', { contact: String(scenario.ssr.find((r) => r.module === 'offboard-artillery' && (r.params as { side?: string } | undefined)?.side === owner)?.params?.['contact'] ?? '?') });
      const call = (observer: PieceId) => run({ type: 'ssr.oba', hex, observer }, true);
      if (spotters.length === 1) items.push(action(t('screen.obaCall.oneObserver', { label, observer: pieceLabel(env, spotters[0]!) }), () => call(spotters[0]!.id), { icon: '✸', hint }));
      else if (spotters.length > 1) items.push(group(label, spotters.map((l) => action(t('screen.obaCall.observer', { observer: pieceLabel(env, l) }), () => call(l.id), { hint })), { icon: '✸', hint }));
    }
    // Full ASL Offboard Artillery (ASLRB C1.1–C1.7): Radio/Phone Contact, Battery Access, AR/SR/FFE placement, correction, conversion, advance, and cancel.
    if (decision.kind === 'phase' && fullAslRules && owner && (phase === 'PFPh' || phase === 'DFPh')) {
      const checkFn = (a: Record<string, unknown>) => plain(session.check(a as never));
      for (const e of obaWheelEntries(env, hex, owner, phase, checkFn)) {
        if ('items' in e) items.push(group(e.label, e.items.map((x) => action(x.label, () => run(x.action as never, true), { icon: x.icon, disabled: x.disabled, hint: x.hint })), { icon: e.icon, hint: e.hint }));
        else items.push(action(e.label, () => run(e.action as never, true), { icon: e.icon, disabled: e.disabled, hint: e.hint }));
      }
    }
    return items;
  }

  /** "Pass <sw> to…": the units here the rules let it go to; null when none can take it now. */
  function passItem(sw: Piece, unitsHere: Piece[]): WheelItem | null {
    const holder = sw.loc.kind === 'held' ? sw.loc.by : null;
    const options = unitsHere
      .filter((u) => u.side === owner && u.id !== holder && !isWeaponDef(defOf(env, u)))
      .map((u) => ({ u, err: plain(session.check({ type: 'rally.transfer', sw: sw.id, to: u.id })) }));
    const ok = options.filter((o) => o.err === null);
    const label = holder ? t('screen.pass.held', { sw: pieceLabel(env, sw), holder: pieceLabel(env, state.pieces[holder]).replace(/^\S+ /, '') }) : pieceLabel(env, sw);
    if (ok.length === 0) {
      // Greyed with the reason when no unit here may take it in a phase a SW changes hands (a broken holder keeps it).
      const why = passRefusal(phase, decision?.kind, decision?.owner === owner, options.map((o) => o.err));
      return why ? action(label, () => {}, { disabled: true, hint: why }) : null;
    }
    // Each unit with what it already carries, so two alike squads can be told apart (one with an LMG, one with none).
    const to = (u: Piece) => {
      const has = swHeldBy(state, u.id).map((w) => pieceLabel(env, w).replace(/^\S+ /, ''));
      const unit = pieceLabel(env, u).replace(/^\S+ /, '');
      return has.length ? t('screen.pass.toHas', { unit, has: has.join(', ') }) : ok.length > 1 ? t('screen.pass.toNoSw', { unit }) : t('screen.pass.to', { unit });
    };
    return group(label, ok.map((o) => action(to(o.u), () => run({ type: 'rally.transfer', sw: sw.id, to: o.u.id }, true))));
  }

  /** The wheel for one chit in the stack card. */
  function chitItems(p: Piece): WheelItem[] {
    const items: WheelItem[] = [];
    if (!owner) return items;
    const scenarioItems = pendingScenarioItems();
    if (scenarioItems) return scenarioItems;
    const hex = p.loc.kind === 'hex' || p.loc.kind === 'offboard' ? p.loc.hex : p.loc.kind === 'held' ? hexOfId(state, p.loc.by) : undefined;
    const unitsHere = hex ? stackIn(shownEnv, hex).map((e) => e.piece) : [];
    const mine = p.side === owner;
    const d = defOf(env, p);
    if (mine) items.push(action(selected.has(p.id) ? t('screen.chit.deselect') : t('screen.chit.select'), () => togglePiece(p.id), { icon: selected.has(p.id) ? '☐' : '☑' }));
    // The second SMC to fire a lined-up SMC's Gun with him, of several who may (ASLRB A21.13): lit on the map once picked.
    if (mine && gunShot && (gunShot.helpers?.length ?? 0) > 1 && gunShot.helpers!.includes(p.id)) {
      const gunName = pieceLabel(env, state.pieces[gunShot.gun]!).replace(/^\S+ /, '');
      items.push(action(`Fires the ${gunName} with him (Non-Qualified)`, () => setSelected((sel) => new Set([...[...sel].filter((x) => !gunShot.helpers!.includes(x)), p.id])), { icon: '✦', active: selected.has(p.id), hint: 'Two SMC fire a crew-served weapon as a non-qualified MMC (ASLRB A21.13)' }));
    }
    if (mine && isWeaponDef(d) && p.loc.kind === 'held' && !isFixedWeapon(env, p)) {
      const by = p.loc.by;
      const pass = passItem(p, unitsHere);
      if (pass) items.push({ ...pass, label: t('screen.chit.passTo'), icon: '⇄' });
      const dropErr = plain(session.check({ type: 'move.drop', sw: p.id }));
      items.push(action(t('screen.chit.drop'), () => run({ type: 'move.drop', sw: p.id }, true), { icon: '⤓', disabled: !!dropErr, hint: dropErr ?? t('screen.chit.dropHint') }));
      if ((phase === 'PFPh' || phase === 'DFPh') && fullAsl) {
        // Full ASL: dismantle/assemble (ASLRB A9.8) and deliberate malfunction (A9.73), each greyed with the engine's reason.
        for (const e of weaponEntries(env, p.id, pieceLabel(env, p).replace(/^\S+ /, ''), (a) => plain(session.check(a)))) {
          items.push(action(e.label, () => run({ type: e.type, sw: p.id }, true), { icon: e.type === 'sw.malfunction' ? '⚠' : '⚙', disabled: e.disabled, hint: e.hint }));
        }
      }
      if (phase === 'PFPh' || phase === 'DFPh') {
        const destroyErr = plain(session.check({ type: 'sw.destroy', sw: p.id }));
        items.push(
          action(t('screen.chit.destroy'), () => run({ type: 'sw.destroy', sw: p.id }, true), {
            icon: '✖',
            disabled: !!destroyErr,
            hint: destroyErr ?? t('screen.chit.destroyHint'),
          }),
        );
      }
      if (p.tags['malf'] && phase === 'RPh') {
        const err = plain(session.check({ type: 'rally.repair', unit: by, sw: p.id }));
        items.push(action(t('screen.chit.repair'), () => run({ type: 'rally.repair', unit: by, sw: p.id }, true), { icon: '🔧', disabled: !!err, hint: err ?? undefined }));
      }
    }
    if (mine && !isWeaponDef(d)) {
      const held = swHeldBy(state, p.id);
      const passes = held.map((sw) => passItem(sw, unitsHere)).filter((x): x is WheelItem => x !== null);
      if (passes.length) items.push(group(t('screen.sw.pass'), passes, { icon: '⇄' }));
      if (decision?.kind === 'phase' && phase === 'RPh') {
        const rallies = legal.filter((a) => (a.type === 'rally.selfRally' || a.type === 'rally.rally') && a['unit'] === p.id);
        for (const a of rallies)
          items.push(
            // Full ASL: a broken Commissar must Self-Rally (ASLRB A25.221).
            fullAslRules && a.type === 'rally.selfRally' && isCommissarCounter(env, p)
              ? action(t('screen.chit.selfRallyMust'), () => run(a), { icon: '♥', hint: t('screen.chit.selfRallyMustHint') })
              : action(a.type === 'rally.selfRally' ? t('screen.chit.selfRally') : t('screen.chit.ralliedBy', { leader: pieceLabel(env, state.pieces[a['leader'] as string]).replace(/^\S+ /, '') }), () => run(a), { icon: '♥' }),
          );
        // A leader here who may not rally it (in Melee he is not in Good Order, SK1 3.1 f): greyed, with why.
        for (const r of rallyRefusals(env, owner, unitsHere.filter((u) => u.id === p.id || !!smc(env, u)), (leader) => rallies.some((a) => a['leader'] === leader), (leader, unit) => plain(session.check({ type: 'rally.rally', leader, unit }))))
          items.push(action(t('screen.chit.ralliedBy', { leader: pieceLabel(env, state.pieces[r.leader]).replace(/^\S+ /, '') }), () => {}, { icon: '♥', disabled: true, hint: r.reason }));
        // No rally on offer for it: a greyed "Self-rally" with why (only the ATTACKER self-rallies a MMC, one per RPh; SK1 3.1 e).
        for (const r of selfRallyRefusals(env, owner, [p], () => rallies.length > 0, (unit) => plain(session.check({ type: 'rally.selfRally', unit }))))
          items.push(action(t('screen.chit.selfRally'), () => {}, { icon: '♥', disabled: true, hint: r.reason }));
        // DM (SK1 3.1 g): out of woods and buildings a broken unit keeps it unless its owner has it removed.
        for (const c of dmChoices(env, owner!, [p])) items.push(dmItem(c));
        if (isVehiclePiece(p.id)) for (const it of vehicleRepairItems(p, true)) items.push(it);
      }
      if (decision?.kind === 'phase' && phase === 'RtPh' && p.tags['broken']) {
        const r = routInfo(p.id);
        // A unit that has routed (or stayed) is done for the phase: say so rather than offer a greyed choice with no reason.
        if (r?.done) items.push(action(t('screen.chit.routed'), () => {}, { icon: '⌂', disabled: true, hint: plain(endBlocked) ?? t('screen.chit.routedHint') }));
        else
          items.push(
            action(t('screen.chit.stays'), () => run({ type: 'rout.stay', unit: p.id }), {
              icon: '⌂',
              disabled: !!r?.must || !!routing,
              hint: r?.must && r.reason ? t('screen.routWheel.mustRout', { reason: routReason(r.reason) }) : undefined,
            }),
          );
      }
    }
    return items;
  }

  /**
   * The Recover entry for the loose weapons in a hex. With one unit picked (ticked) it is that unit's try; else each
   * weapon offers every unit of the stack, those the engine refuses greyed out with the reason (a Gun needs a MMC, a
   * unit may have acted already...). No default: the top of the stack is often a leader, not the one to carry it.
   */
  function recoverMenu(type: 'rally.recover' | 'move.recover', loose: Piece[], units: Piece[], picked?: Piece): WheelItem | null {
    const why = (u: Piece, s: Piece) => plain(session.check({ type, unit: u.id, sw: s.id }));
    const name = (p: Piece) => pieceLabel(env, p).replace(/^\S+ /, '');
    const entries = loose.flatMap((s): WheelItem[] => {
      // No unit here may take it: greyed, with the engine's reasons (a SMC may never carry more than 2 PP, SK4 4.0).
      const refused = recoverRefusal((picked ? [picked] : units).map((u) => why(u, s)));
      if (refused) return [action(pieceLabel(env, s), () => {}, { disabled: true, hint: refused })];
      if (picked) {
        const no = why(picked, s);
        return [action(pieceLabel(env, s), () => run({ type, unit: picked.id, sw: s.id }, true), { disabled: !!no, hint: no ?? t('screen.recover.byHint', { unit: name(picked) }) })];
      }
      const by = units.map((u) => {
        const no = why(u, s);
        return action(t('screen.recover.by', { unit: name(u) }), () => run({ type, unit: u.id, sw: s.id }, true), { disabled: !!no, hint: no ?? undefined });
      });
      return [units.length === 1 ? { ...by[0]!, label: pieceLabel(env, s) } : group(pieceLabel(env, s), by, { hint: t('screen.recover.pickHint') })];
    });
    return entries.length ? group(t('screen.recover.group'), entries, { icon: '⚙' }) : null;
  }

  /**
   * Full ASL Human Wave entries on a hex's wheel in the side's MPh (ASLRB A25.23-A25.234, D14.31): "Human Wave…" on each
   * unmoved Good Order Russian leader there (greyed with the engine's reason); with a draft open, "Declare Human Wave (n MMC,
   * n hexes)" and "Cancel" on its leader's hex; during an Impulse, the HW Units' actions in their own hex and their drops.
   */
  function hwItems(hex: HexId, own: PieceId[]): WheelItem[] {
    if (!owner || !fullAslRules) return [];
    const out: WheelItem[] = [];
    const entry = (e: { label: string; hint: string; action: Action | null; disabled: string | null }, icon: string, onPick?: () => void) =>
      action(e.label, () => (onPick ? onPick() : e.action ? run(e.action, true) : undefined), { icon, disabled: !!e.disabled, hint: e.hint });
    const st = humanWaveState(env);
    if (hwDraft) {
      if (own.includes(hwDraft.leader)) {
        out.push(entry(hwDeclareEntry(env, owner, hwDraft), '⚑', () => {
          const e = hwDeclareEntry(env, owner, hwDraft);
          if (!e.action) return;
          setHwDraft(null);
          run(e.action, true);
        }));
        out.push(action(t('screen.hw.cancelDraft'), () => setHwDraft(null), { icon: '✕', hint: t('screen.hw.cancelDraftHint') }));
      }
      return out;
    }
    if (st) {
      for (const u of st.units.filter((x) => own.includes(x)))
        for (const e of hwUnitEntries(env, u, hex)) out.push(entry(e, e.action?.type === 'hw.drop' ? '⇣' : '⚑'));
      return out;
    }
    for (const l of own) {
      const p = state.pieces[l];
      if (!p || !offersHumanWave(env, owner, p)) continue;
      const e = hwOpenEntry(env, owner, l);
      const name = pieceLabel(env, p).replace(/^\S+ /, '');
      out.push(
        action(own.filter((id) => state.pieces[id] && offersHumanWave(env, owner, state.pieces[id]!)).length > 1 ? t('screen.hw.openBy', { label: e.label, leader: name }) : e.label, () => {
          // The leader's own hex starts ticked: the units there that may take part.
          const start = toggleHwHex(env, owner, { leader: l, units: [l], target: null, grain: null }, hex);
          setHwDraft(start && 'draft' in start ? start.draft : { leader: l, units: [l], target: null, grain: null });
          setError(null);
        }, { icon: '⚑', disabled: !!e.disabled, hint: e.hint }),
      );
    }
    return out;
  }

  /**
   * Full ASL Deploy and Recombine wheel entries for a stack in the RPh (`deployEntries`: ASLRB A1.31, A1.32, A2.52). A squad
   * holding two or more weapons asks how they are shared first (A1.31 "freely rearranged").
   */
  function aslDeployItems(unitsHere: Piece[], side: string): WheelItem[] {
    const send = (o: DeployOption) => {
      if (o.askSplit) setDeploySplit({ unit: o.action['unit'] as string, leader: o.action['leader'] as string, second: o.action['second'] as string[] });
      else run(o.action as never, true);
    };
    const entries = deployEntries(env, state, legal, (a) => plain(session.check(a as never)), unitsHere, side);
    const item = (e: DeployEntry): WheelItem => {
      const icon = e.kind === 'deploy' ? '⇉' : '⇇';
      if (e.disabled) return action(e.label, () => {}, { icon, disabled: true, hint: e.hint });
      if (e.options.length === 1) return action(e.label, () => send(e.options[0]!), { icon, hint: e.hint });
      return group(e.label, e.options.map((o) => action(o.label, () => send(o), { hint: o.hint })), { icon, hint: e.hint });
    };
    const deploys = entries.filter((e) => e.kind === 'deploy').map(item);
    const recombines = entries.filter((e) => e.kind === 'recombine').map(item);
    return [...(deploys.length > 1 ? [group(t('screen.deploy.group'), deploys, { icon: '⇉' })] : deploys), ...(recombines.length > 1 ? [group(t('screen.deploy.recombineGroup'), recombines, { icon: '⇇' })] : recombines)];
  }

  const togglePiece = (id: PieceId) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else {
        // One vehicle at a time: ticking another vehicle swaps it in.
        if (isVehiclePiece(id)) for (const v of n) if (isVehiclePiece(v)) n.delete(v);
        n.add(id);
      }
      return n;
    });

  const leadersHere = (hex: HexId | null) =>
    hex ? personnelAt(env, hex, owner).filter((p) => defOf(env, p).kind === 'leader') : [];
  /** "Directed by" wheel entry for a leader: greyed out, with the reason, when he cannot direct (SK1 3.2). */
  const directBy = (l: Piece, ids: PieceId[], run: () => void) => {
    const carriers = swCarriers(env, ids);
    const firers = ids.filter((id) => state.pieces[id] && !['leader', 'sw', 'gun'].includes(defOf(env, state.pieces[id]).kind) && !carriers.includes(id));
    const sws = ids.filter((id) => state.pieces[id] && defOf(env, state.pieces[id]).kind === 'sw');
    const why = directorIllegal(env, l.id, fireModeFor({ units: firers, sw: [], target: '' }), [...firers, ...sws], isRofShot(env, { units: firers, sw: sws }));
    return action(t('screen.fireWheel.directedBy', { leader: pieceLabel(env, l).replace(/^\S+ /, '') }), run, why ? { disabled: true, hint: why } : {});
  };

  // A line names a unit out of sight now as the seat last saw it (full ASL: the last-seen book, A12.16).
  const sections = useMemo(() => phaseSections(describeEvents(env, present.log, viewer, lastSeen?.pieces).slice(-200)), [env, present.log, viewer, lastSeen]);
  // The log reads oldest first, like the dice log, and follows the newest line: it stays pinned to the bottom unless
  // the player has scrolled up to read back, and pins again once they scroll down to the end.
  const logRef = useRef<HTMLElement | null>(null);
  const logPinned = useRef(true);
  const logResize = useRef<ResizeObserver | null>(null);
  const pinLog = () => {
    const el = logRef.current;
    if (el && logPinned.current) el.scrollTop = el.scrollHeight;
  };
  useLayoutEffect(pinLog, [sections]);
  // The panel also changes height (the stack card above it grows, a folded panel opens): keep the end in view.
  const attachLog = useCallback((el: HTMLElement | null) => {
    logRef.current = el;
    logResize.current?.disconnect();
    logResize.current = null;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    if (typeof ResizeObserver === 'undefined') return;
    logResize.current = new ResizeObserver(() => {
      if (logPinned.current) el.scrollTop = el.scrollHeight;
    });
    logResize.current.observe(el);
  }, []);
  // A shot picked in the log has its LOS drawn on the map as the shot found it: clear for a shot that resolved, red for one
  // that found no LOS. Only a blocked one is traced again (over the map as it stands) to show where: re-tracing any shot
  // would be a free LOS check between those hexes now, with whatever Smoke or wrecks lie there today (ASLRB A6.11).
  const [losReview, setLosReview] = useState<number | null>(null);
  const losThreads = useMemo(() => {
    const line = losReview === null ? undefined : sections.flatMap((s) => s.lines).find((l) => l.seq === losReview);
    if (!line?.los) return null;
    const { from, to } = line.los;
    // The ends are Locations (full ASL: an upper level is traced from its height); the map draws them by hex.
    // A Snap Shot (full ASL): each firing Location's LOS went to both corners of the hexside crossed (ASLRB A8.15, B9.42).
    const snap = line.los.snap;
    const snapK = snap ? sideToward(statics.map, snap[0], snap[1]) : null;
    const ends = from.flatMap((loc) => (snapK !== null ? [snapK, (snapK + 1) % 6].map((v) => ({ loc, v })) : [{ loc, v: null as number | null }]));
    return ends.map(({ loc, v }) => {
      // Fire at a stack in Bypass (full ASL): this firing hex's LOS went to the corner it chose (ASLRB A4.34).
      const pt = line.los!.at?.[hexOfLoc(loc)];
      const vertex = v ?? (pt ? cornerBetween(statics.map, hexOfLoc(to), pt[0], pt[1]) : null);
      const blocked = !!line.los!.blocked;
      const tr = blocked ? env.query('los.trace', { from: loc, to, ...(vertex !== null ? { toAt: { vertex } } : {}), ...(v !== null ? { noBlind: true, noTargetSmoke: true } : {}) }, { clear: true, hindrance: 0, parts: [] }) : null;
      const [fromLevel, toLevel] = [levelOfLoc(loc), levelOfLoc(to)];
      return {
        from: hexOfLoc(loc),
        to: hexOfLoc(to),
        ...(vertex !== null ? { toVertex: vertex } : {}),
        clear: !blocked,
        ...(tr?.blockedAt ? { blockedAt: tr.blockedAt } : {}),
        ...(fromLevel ? { fromLevel } : {}),
        ...(toLevel ? { toLevel } : {}),
      };
    });
  }, [losReview, sections, env]);
  const theirHex = theirFocus?.hex ?? null;
  const theirColor = theirFocus?.color ?? 0;
  const ssMarks = ss?.marks;
  const boardOverlay = useMemo(() => {
    const o = losThreads ? { ...overlay, los: losThreads } : overlay;
    const t = theirHex ? { ...o, theirSelection: { hex: theirHex, color: theirColor } } : o;
    // A commentator's check lights its hexes (the firers, the target) over anything the screen lit.
    return ssMarks?.size ? { ...t, highlights: new Map([...(t.highlights ?? []), ...ssMarks]) } : t;
  }, [overlay, losThreads, theirHex, theirColor, ssMarks]);
  const result = state.result;
  const sideName = (s?: string) => (s ? (scenario.sides.find((x) => x.side === s)?.name ?? NATION[s] ?? s) : '');
  const gameOver = useMemo(() => gameOverText(env, scenario, state, sideName), [env, scenario, state.result]);
  // Each side's tally when its victory conditions turn on one (exit VP, or CVP), else nothing.
  const tally = useMemo(() => Object.fromEntries(scenario.sides.map((s) => [s.side, sideTally(env, scenario, s.side)])), [env, scenario]);
  // Panzerfaust shots left, for the sides that have them (public information, SK4 4.4.2).
  const pfLeft = useMemo(
    () =>
      Object.fromEntries(
        scenario.sides.map((s) => {
          const cap = pfCap(env, s.side);
          return [s.side, cap === null ? null : { left: Math.max(0, cap - pfUsed(env, s.side)), cap }];
        }),
      ),
    [env, scenario],
  );
  const weather = useMemo(() => weatherOf(env), [env]);
  const windAngle = windScreenAngle(scenario, weather, rotation);
  const northAngle = northScreenAngle(scenario, rotation);
  // Dev only: the live game for a DevTools-protocol driver (the browser smoke test, screenshot
  // scripts) to read, so it can pick legal moves and targets the way a player would see them.
  if (import.meta.env.DEV) {
    (window as unknown as { aslGame: unknown }).aslGame = {
      state,
      /** The state as drawn: setup placements not yet confirmed are in their hexes. */
      shown,
      env,
      legal,
      owner,
      phase,
      decision,
      /** Results still being revealed: actions are refused until it clears (or `skip()` it). */
      resolving,
      skip: () => fx.skip(),
      /** Ping a hex (at a map point, else its centre) as Ctrl+click would. */
      ping: (hex: HexId, at?: MapPoint) => pingHex(hex, at),
      /** Online play: the hex the other player has selected, as this board rings it. */
      theirFocus: theirFocus?.hex ?? null,
      /** Online setup: the other player's placements as this board receives them (piece id → hex). */
      theirDraft,
      selectedHex,
      selected: [...selected],
      kindOf: (id: PieceId) => (state.pieces[id] ? defOf(env, state.pieces[id]!).kind : null),
      /** The fire group as declared so far (the orders panel's), or null. */
      fireDecl,
      fireIllegal: (decl: FireDeclaration) => (owner ? plain(env.query('fire.illegal', { decl, mode: fireModeFor(decl), side: owner, ...(ms ? { moving: ms.units } : {}) }, null)) : 'no owner'),
      ordnanceIllegal: (shot: OrdnanceShot) => (owner ? plain(env.query('ordnance.illegal', { shot, mode: decision?.kind === 'firstFire' ? gunFirstFireMode(env, shot) : FIRE_MODE[phase]!, side: owner, ...(ms ? { moving: ms.units } : {}) }, null)) : 'no owner'),
      gunHexOf: (id: PieceId) => gunHexOf(env, id),
      gunHeldBy: (unit: PieceId) => gunHeldBy(env, unit)?.id ?? null,
      /** Why an action would be refused, or null (drivers only). */
      check: (a: Omit<Action, 'side' | 'decisionId'>) => plain(session.check(a)),
      /** Submit an action as the acting side (drivers only). */
      act: (a: Omit<Action, 'side' | 'decisionId'>) => run(a),
      /** Select these units of one hex, as ticking them in the stack card does (drivers only). */
      select: (hex: HexId, ids: PieceId[]) => {
        setSelectedHex(hex);
        setSelected(new Set(ids));
      },
      /** Load a dev fixture (`@asl/content` fixtures.ts) into this local game before its first action; the error, or null. */
      loadFixture: (id: string) => {
        if (!session.applyActions) return 'Not a local game';
        if (session.actionCount > 0) return 'The game has already begun';
        try {
          return session.applyActions(fixtureActions(session.engine, session.state, id));
        } catch (e) {
          return (e as Error).message;
        }
      },
    };
  }

  /** What an empty action wheel tells the player to do instead. */
  const wheelEmptyHint = state.result
    ? t('screen.wheelEmpty.over')
    : !decision
      ? undefined
      : resolving
        ? t('screen.wheelEmpty.resolving')
        : !owner
          ? t('screen.wheelEmpty.waiting', { side: sideName(decision.owner) })
          : decision.kind === 'phase'
            ? // A phase that cannot end yet (units still to rout) says what holds it up, naming the units.
              (plain(endBlocked) ?? t('screen.wheelEmpty.endPhase', { label: endLabel }))
            : t('screen.wheelEmpty.answer');

  // The held Sniper toast and its card keep clear of the sequence they tell (ASLRB A14.2-A14.4): the tray moves to the other
  // side of the pane when the Sniper counters, the line, the target ring, the words or the choice handles lie under it.
  const sniperToastUp = fx.toasts.some((t) => !!t.sniper);
  useLayoutEffect(() => {
    if (!sniperToastUp) {
      if (trayDock !== 'left') setTrayDock('left');
      return;
    }
    const tray = trayRef.current?.getBoundingClientRect();
    const pane = paneRef.current?.getBoundingClientRect();
    const toClient = hexToClient.current;
    if (!tray || !pane || !toClient) return;
    const sides = (shownEnv.state.ext[SNIPER_EXT] as SniperState | undefined)?.sides ?? {};
    const hexes = sniperAvoidHexes({ sniperHexes: Object.values(sides).map((r) => r.hex), boardFx: fx.boardFx, controls: boardOverlay.controls ?? [], highlights: boardOverlay.highlights?.keys() });
    // The words on the board reach out on both sides of their hex: their ends count too.
    const ends = sniperAvoidWords(fx.boardFx).flatMap((w) => [toClient(w.hex, -w.half, -w.rise), toClient(w.hex, w.half, -w.rise)]);
    const points = [...hexes.map((h) => toClient(h)), ...ends].filter((p): p is { x: number; y: number } => !!p);
    const next = chooseTrayDock(trayDock, tray, pane, points);
    if (next !== trayDock) setTrayDock(next);
  });

  // ------------------------------------------------------------------ render
  return (
    <div className={`game ${aside ? 'with-rail' : ''}`}>
      <div
        className={`board-pane${ss ? ` ss-${ss.status}` : ''}`}
        ref={paneRef}
        // A LOS shown from the log goes away at any click or touch on the map (pan included); the log line hides it too.
        onPointerDownCapture={(e) => {
          if (losReview !== null && (e.target as Element).closest?.('.board-host')) setLosReview(null);
        }}
      >
        <BoardView
          state={shown}
          statics={statics}
          placements={placements}
          rotation={rotation}
          offboard={offboardShown}
          overlay={boardOverlay}
          onHexClick={onHexClick}
          onHexHover={onHexHover}
          onHexContextMenu={(hex, at) => {
            // A right-click lets go of a chosen Fire Lane placement instead of opening the wheel.
            if (laneSel) {
              setLaneSel(null);
              return;
            }
            setPeek(null);
            setSelectedHex(hex);
            setWheel({ hex, at });
          }}
          onDropPiece={(hex, id) => (ss?.drag ? ss.drag.drop(hex, id) : placing && trayTodo.some((p) => p.id === id) && place(id, hex))}
          draggablePiece={(hex, e) => (ss?.drag ? ss.drag.piece(hex, e) : placing ? (picked && trayPending[picked] === hex ? picked : placedAt(hex)) : null)}
          onReturnPiece={(id) => pending[id] && unplace(id, false)}
          fx={fx.boardFx}
          animate={fxLevel !== 'off'}
          holdFades={!!fx.wheel}
          hexToClient={hexToClient}
          {...(followAction && session.mySide !== undefined ? { follow: (side: SideId) => side !== session.mySide } : {})}
          holdFace={fx.holdsFace}
          objectives={objectives}
          control={control}
          fortified={fortifiedShown}
          fires={fireHexes}
          rubble={rubbleHexes}
          fortifications={fortHexesShown}
          outOfPlay={outOfPlay}
          hidePieces={unitsHidden || peekTerrain || !!ss?.hideUnits}
          hideMarkers={markersHidden || peekBare || !!ss?.hideMarkers}
          hideObjectives={objectivesHidden}
          hideControlMarkers={controlMarkersHidden}
          weather={weatherFx && fxLevel !== 'off' ? { kind: weatherFxKind(weather), windAngle } : null}
          ink={ss?.ink}
          pen={ss?.pen ?? null}
          onInk={ss?.onInk}
          checkLos={ss?.checkLos ?? null}
          heat={ss?.heat ?? null}
        />
        {ss?.banner}
        <ErrorBoundary what={t('screen.errorBoundary.topBar')} inline>
          <Hud
            length={gameTurns(env)}
            scenario={scenario}
            phases={phases}
            phase={phase}
            turn={state.turn}
            attacker={state.attacker}
            acting={decision?.owner}
            sideName={sideName}
            players={players}
            tally={tally}
            onTally={setLedger}
            pf={pfLeft}
            oba={Object.fromEntries(obaShown.map((o) => [o.side, o.missions]))}
            weather={weather}
            ammoShort={Object.fromEntries(scenario.sides.map((s) => [s.side, ammoShortage(env, s.side)]))}
            noQuarter={Object.fromEntries(noQuarterBadges(env).map((b) => [b.side, { image: markerImage(b.marker), tip: b.tip }]))}
            elrNow={Object.fromEntries(scenario.sides.map((s) => [s.side, Object.fromEntries(elrShown(env, s.side).map((e) => [e.nationality, e.current]))]))}
            integrity={Object.fromEntries(scenario.sides.map((s) => [s.side, integrityCell(env, s.side)]))}
            sanNow={Object.fromEntries(scenario.sides.map((s) => [s.side, currentSan(shownEnv, s.side)]))}
            {...(fullAslRules ? { sniperMarks: Object.fromEntries(scenario.sides.map((s) => [s.side, sniperHudMark(shownEnv, s.side)])) } : {})}
            windAngle={aslWind && aslWind.force !== 'none' && aslWind.dir !== undefined ? hexsideScreenAngle(aslWind.dir, rotation) : aslWind?.gusts && aslWind.gustDir !== undefined ? hexsideScreenAngle(aslWind.gustDir, rotation) : windAngle}
            aslWind={aslWind}
            fx={fxLevel}
            onFx={setFxLevel}
            onSettings={() => setSettings(true)}
            onShortcuts={() => setShortcuts(true)}
            onCharts={() => setCharts((o) => !o)}
            onBriefing={() => setBriefing((o) => !o)}
            diceLog={diceLog}
            onToggleDiceLog={() => setDiceLog((o) => !o)}
            unitsHidden={unitsHidden || peekTerrain}
            onToggleUnits={() => setUnitsHidden((h) => !h)}
            objectivesHidden={objectivesHidden}
            onToggleObjectives={() => setObjectivesHidden((h) => !h)}
            controlMarkersHidden={controlMarkersHidden}
            onToggleControlMarkers={() => setControlMarkersHidden((h) => !h)}
            markersHidden={markersHidden || peekBare}
            onToggleMarkers={() => setMarkersHidden((h) => !h)}
            onRotate={(dir) => setQuarterTurns((q) => q + dir)}
            // Not on a commentator's board: a bug report posts its picture of the board publicly, and that board may show
            // either side's hidden units in a match still being played.
            tools={
              ss ? null : <HudTools
                game={{
                  ...(matchId ? { matchId } : {}),
                  scenarioId: scenario.id,
                  scenarioTitle: scenario.title,
                  turn: session.state.turn,
                  phase: session.state.phase,
                  actionCount: session.actionCount,
                  ...(session.mySide !== undefined ? { mySide: session.mySide } : {}),
                  ruleset: engine.ruleset.versionHash,
                  ui: { decision: decision?.kind ?? null, resolving, wheel: !!wheel || !!chitWheel, phaseWheel: showingWheel, sideCollapsed },
                }}
              />
            }
            endPhase={
              !owner
                ? null
                : decision?.kind === 'phase'
                ? { label: endLabel, blocked: endBlocked, onClick: endPhase, attention: !!yourCall }
                : decision?.kind === VOL_BREAK_DECISION && decision.owner === owner
                ? { label: t('screen.volBreak.done'), icon: '✓', blocked: null, onClick: () => run({ type: 'rout.volBreakDone' }), hint: t('screen.volBreak.doneHint'), attention: true }
                : canPass
                ? { label: passLabel, icon: '—', blocked: null, onClick: passFirstFire, hint: passHint, attention: true }
                : facingDone
                ? { label: t('screen.motionFacing.done'), icon: '✓', blocked: null, onClick: facingDone, hint: t('screen.motionFacing.doneHint') }
                : scatterUi.confirm ?? entryUi.confirm ?? turnsUi.confirm ?? lengthUi.confirm ?? stretchUi.confirm ?? confirmFortify ?? confirmSetup
            }
          />
        </ErrorBoundary>
        <CompassRose north={northAngle} onRotate={(dir) => setQuarterTurns((q) => q + dir)} />
        {rofChoiceUi.length > 0 && (
          <RofChoice
            choices={rofChoiceUi}
            onDecline={(sw) => run({ type: 'defRofDecline', sw })}
            onFire={(c) => declareFire(c.at, [c.sw], '')}
            onKeep={decision?.kind === 'rofResidual' ? passFirstFire : null}
          />
        )}
        {hoverHex && (
          <div className="hex-readout">
            <b>{hexLabel(hoverHex)}</b>
            {statics.map.hex(hoverHex)?.terrain ?? (statics.map.offboardHex(hoverHex) ? t('screen.readout.offboard') : '')}
            {statics.map.hex(hoverHex)?.features.length ? ` · ${statics.map.hex(hoverHex)!.features.join(', ')}` : ''}
            {control[hoverHex] && <span className={`ctl side-${control[hoverHex]}`}> · {t('screen.readout.control', { side: sideName(control[hoverHex]) })}</span>}
            {routHover && <span className={`rout-why ${routHover.barred ? 'barred' : 'end'}`}>{routHover.text}</span>}
            {moveHover && <span className={`rout-why ${moveHover.barred ? 'barred' : 'end'}`}>{moveHover.text}</span>}
            {laneStepPills.map((t) => (
              // Full ASL: a step into a Fire Lane Location is attacked by it as by Residual FP (ASLRB A9.222).
              <span key={t} className="rout-why lane-pill">{t}</span>
            ))}
          </div>
        )}
        {peek && peekDrawn && (
          <StackPeek
            env={shownEnv}
            lastSeen={lastSeen}
            hex={peek.hex}
            at={peek.at}
            bounds={{ w: paneRef.current?.clientWidth ?? 1e9, h: paneRef.current?.clientHeight ?? 1e9 }}
            placements={placements}
            rotation={rotation}
            interactive={
              stackCardHold
                ? {
                  selected,
                  selectable: (p) => p.side === owner,
                  onToggle: togglePiece,
                  onChitContextMenu: (p, at) => {
                    hover.current.pinned = true;
                    setChitWheel({ piece: p.id, at });
                  },
                  onEnter: cardEnter,
                  onLeave: cardLeave,
                  onClose: closePeek,
                }
                : undefined
            }
          />
        )}
        {wheel && <ActionWheel at={wheel.at} title={wheel.title ?? hexLabel(wheel.hex)} items={plainWheel(wheel.items ?? wheelItems(wheel.hex))} onClose={() => setWheel(null)} emptyHint={wheelEmptyHint} />}
        {bypassPick && (
          <div className="bypass-confirm" role="dialog" aria-label={t('screen.bypassConfirm.label')}>
            <span>{bypassPick.text}</span>
            <button
              className="primary"
              onClick={() => {
                run(bypassPick.action, true);
                setBypassPick(null);
              }}
            >
              {t('screen.bypassConfirm.bypass')}
            </button>
            <button onClick={() => setBypassPick(null)}>{t('screen.dialog.cancel')}</button>
          </div>
        )}
        {pointPick && !wheel && (
          <div className="bypass-confirm" role="dialog" aria-label={t('screen.pointPick.label')}>
            <span>
              {t('screen.pointPick.text', { hex: short(pointPick.hexes[pointPick.i]!) })}
            </span>
            <button onClick={() => choosePoint(null)}>{t('screen.pointPick.centre')}</button>
            <button onClick={() => setPointPick(null)}>{t('screen.dialog.cancel')}</button>
          </div>
        )}
        {chitWheel && state.pieces[chitWheel.piece] && (
          <ActionWheel at={chitWheel.at} title={pieceLabel(env, state.pieces[chitWheel.piece]).replace(/^\S+ /, '')} items={plainWheel(chitItems(state.pieces[chitWheel.piece]!))} onClose={closeChitWheel} emptyHint={wheelEmptyHint} />
        )}
        {diceLog ? <DiceLog toasts={fx.history} limit={DICE_LOG_LIMIT} onClose={() => setDiceLog(false)} /> : <DiceTray toasts={fx.toasts} dock={trayDock} trayRef={trayRef} />}
        <CloseCombat
          env={env}
          log={present.log}
          resolving={resolving}
          decision={decision ?? undefined}
          owner={owner}
          waitingOn={waitingOn}
          sideName={sideName}
          run={(a) => runRef.current(a)}
          check={session.check}
          plain={plain}
          animate={fxLevel !== 'off'}
          linger={slow ? CC_LINGER_SLOW : undefined}
          onShown={setCcShown}
          onLinger={setCcLingering}
          picking={ccPick?.unit ?? null}
          onPick={(unit, keep) => setCcPick(unit && decision ? { unit, decisionId: decision.id, ...(keep ? { keep } : {}) } : null)}
        />
        {mgArcAsk && mgArcAsk.state === state && mgArcAsk.owner === owner && (
          <FieldOfFireDialog
            decl={mgArcAsk.action['decl'] as FireDeclaration}
            choices={fieldOfFireChoices(env, mgArcAsk.action['decl'] as FireDeclaration)}
            name={(id) => pieceLabel(env, state.pieces[id])}
            hexName={hexLabel}
            onCancel={() => setMgArcAsk(null)}
            onFire={(decl) => { const pending = mgArcAsk; setMgArcAsk(null); run({ ...pending.action, decl }, pending.keepSelection); }}
          />
        )}
        {yourCall && owner && (
          <>
            <div className={`board-glow side-${owner}`} aria-hidden="true" />
            {callStrip && callHiddenIn !== phaseKey && (
              <YourCall
                side={owner}
                who={session.mySide === undefined ? sideName(owner) : null}
                title={yourCall.title}
                text={yourCall.text}
                action={
                  canPass
                    ? { label: passLabel, onClick: passFirstFire, hint: passHint }
                    : facingDone
                      ? { label: t('screen.motionFacing.done'), onClick: facingDone, hint: t('screen.motionFacing.doneHint') }
                      : decision?.kind === 'phase' && !endBlocked
                        ? { label: endLabel, onClick: endPhase, hint: t('screen.yourCall.endHint') }
                        : null
                }
                onDismiss={() => setCallHiddenIn(phaseKey)}
              />
            )}
          </>
        )}
        {fx.callout && <CalloutBanner callout={fx.callout} />}
        {/* The next phase is announced once a finished Close Combat's results are put away (Close, or the linger ends). */}
        {fx.wheel && !ccLingering && <PhaseWheel key={fx.wheel.id} cue={fx.wheel} phases={phases} sideName={sideName} level={fxLevel} onDone={fx.dismissWheel} />}
        {result && !reviewing && !ccShown && !resolving && (
          <GameOver winner={result.winner} reason={gameOver?.reason ?? result.reason} decidedBy={gameOver?.decidedBy} sideName={sideName} onLobby={onQuit} lobbyLabel={quitLabel} onReview={() => setReviewing(true)} aar={aar} awards={awards} />
        )}
        {settings && <SettingsPanel fx={fxLevel} onFx={setFxLevel} weatherFx={weatherFx} onWeatherFx={setWeatherFx} callStrip={callStrip} onCallStrip={setCallStrip} stackCard={stackCard} onStackCard={setStackCard} followAction={followAction} onFollowAction={setFollowAction} extra={<>{fullAslRules && czMySides.length > 0 && (
          <section>
            <h3>{t('screen.czSettings.title')}</h3>
            <div className="set-row toggle">
              <span className="set-label">{t('screen.czSettings.ask')}</span>
              <label className="switch">
                <input type="checkbox" aria-label={t('screen.czSettings.ask')} checked={czMySides.every((sd) => czModeOf(sd) === 'ask')} onChange={(e) => czMySides.forEach((sd) => cz.setMode(sd, e.target.checked ? 'ask' : 'auto'))} />
                <span className="knob" />
              </label>
            </div>
            <p className="muted small">
              {t('screen.czSettings.askHelp')}
            </p>
            <div className="set-row toggle">
              <span className="set-label">{t('screen.czSettings.searchCasualty')}</span>
              <label className="switch">
                <input type="checkbox" aria-label={t('screen.czSettings.searchCasualty')} checked={czMySides.every((sd) => cz.prefs(sd).orders?.[CZ_SIDE_KEY]?.searchCasualty ?? true)} onChange={(e) => czMySides.forEach((sd) => cz.setOrder(sd, CZ_SIDE_KEY, { searchCasualty: e.target.checked }))} />
                <span className="knob" />
              </label>
            </div>
            <p className="muted small">
              {t('screen.czSettings.searchCasualtyHelp')}
            </p>
          </section>
        )}{settingsExtra}</>} onClose={() => setSettings(false)} />}
        {shortcuts && <ShortcutsDialog onClose={() => setShortcuts(false)} />}
        {charts && <ChartsDialog nationalities={scenario.sides.flatMap((s) => s.nationalities ?? [s.nationality])} fullAsl={scenario.ruleset === 'full-asl'} onClose={() => setCharts(false)} />}
        {prisonerAsk && (
          // Full ASL Massacre (ASLRB A20.4): its lasting consequences listed before it is done.
          <Modal title={prisonerAsk.confirm!.title} kicker={PHASE_NAME[phase] ?? phase}>
            {prisonerAsk.confirm!.lines.map((l) => (
              <p key={l}>{l}</p>
            ))}
            <div className="row">
              <button className="danger" onClick={() => { const a = prisonerAsk.action; setPrisonerAsk(null); run(a); }}>
                {t('screen.prisoner.massacre')}
              </button>{' '}
              <button className="ghost" onClick={() => setPrisonerAsk(null)}>
                {t('screen.dialog.cancel')}
              </button>
            </div>
          </Modal>
        )}
        {(() => {
          // Full ASL Battlefield Integrity (ASLRB A16.3): the attempt to regain ELR, asked at once; Attempt or Decline.
          const ask = regainAsk(env, decision, owner ?? null);
          if (!ask) return null;
          return (
            <Modal title={ask.title} kicker={PHASE_NAME[phase] ?? phase}>
              {ask.lines.map((l) => (
                <p key={l}>{l}</p>
              ))}
              <div className="row">
                <button className="primary" onClick={() => run({ type: 'integrity.regain', attempt: true })}>
                  {t('screen.integrity.attempt')}
                </button>{' '}
                <button className="ghost" onClick={() => run({ type: 'integrity.regain', attempt: false })}>
                  {t('screen.integrity.decline')}
                </button>
              </div>
            </Modal>
          );
        })()}
        {wreckAsk && wreckLater !== state && (
          // Only one non-wrecked vehicle per side in a hex at the end of the MPh: the owner flips one (SK4 3.3.2).
          <Modal title={t('screen.wreckAsk.title', { hex: hexLabel(wreckAsk.hex) })} kicker={PHASE_NAME[phase] ?? phase}>
            <p>{t('screen.wreckAsk.text')}</p>
            {wreckAsk.canMoveOn && <p className="muted">{t('screen.wreckAsk.moveOnText')}</p>}
            <div className="buttons end">
              {wreckAsk.choices.map((id, _i, all) => {
                const name = (v: PieceId) => pieceLabel(env, state.pieces[v]).replace(/^\S+ /, '');
                // Two of the same type: say which one moved this phase.
                const twin = all.some((o) => o !== id && name(o) === name(id));
                return (
                  <button key={id} className="danger" onClick={() => run({ type: 'vmove.wreck', vehicle: id }, true)}>
                    {twin ? t(state.pieces[id]?.tags['moved'] ? 'screen.wreckAsk.wreckMoved' : 'screen.wreckAsk.wreckThere', { vehicle: name(id) }) : t('screen.wreckAsk.wreck', { vehicle: name(id) })}
                  </button>
                );
              })}
              {wreckAsk.canMoveOn && (
                <button className="ghost" onClick={() => setWreckLater(state)}>
                  {t('screen.wreckAsk.moveOn')}
                </button>
              )}
            </div>
          </Modal>
        )}
        {decision?.kind === BLAZE_ESCAPE_DECISION && decision.owner === owner && (
          // Units in a Blaze at the start of the RtPh (ASLRB B25.4): break and rout out, stay (and die at the phase's end), or move out when they cannot break.
          <Modal title={t('screen.blaze.title')} kicker={PHASE_NAME[phase] ?? phase}>
            <p>{t('screen.blaze.text')}</p>
            <ul className="end-ask-units">
              {((decision.data?.['units'] as string[] | undefined) ?? []).map((id) => {
                const p = state.pieces[id];
                const at = (decision.data?.['locs'] as Record<string, string> | undefined)?.[id] ?? (p?.loc.kind === 'hex' ? p.loc.hex : '');
                const canBreak = !!legal.find((a) => a.type === 'blaze.break' && a['unit'] === id);
                const outs = legal.filter((a) => a.type === 'blaze.moveOut' && a['unit'] === id);
                return (
                  <li key={id}>
                    {pieceLabel(env, p)}
                    <span className="muted"> · {levelOfLoc(at) ? t('screen.blaze.atLevel', { hex: hexLabel(hexOfLoc(at)), level: levelOfLoc(at) }) : t('screen.blaze.at', { hex: hexLabel(hexOfLoc(at)) })}</span>{' '}
                    {canBreak && (
                      <button className="primary small" onClick={() => run({ type: 'blaze.break', unit: id })}>
                        {t('screen.blaze.break')}
                      </button>
                    )}{' '}
                    {outs.map((a) => (
                      <button key={String(a['to'])} className="primary small" onClick={() => run(a)}>
                        {t('screen.blaze.moveOut', { hex: hexLabel(hexOfLoc(String(a['to']))) })}
                      </button>
                    ))}{' '}
                    <button className="ghost small" onClick={() => run({ type: 'blaze.stay', unit: id })}>
                      {t('screen.blaze.stay')}
                    </button>
                  </li>
                );
              })}
            </ul>
          </Modal>
        )}
        {deploySplit && state.pieces[deploySplit.unit] && (
          <Modal title={t('screen.deploySplit.title', { unit: pieceLabel(env, state.pieces[deploySplit.unit]).replace(/^\S+ /, '') })} kicker={t('screen.deploySplit.kicker')} onClose={() => setDeploySplit(null)}>
            <p>{t('screen.deploySplit.text')}</p>
            <ul className="end-ask-units">
              {swHeldBy(state, deploySplit.unit)
                .sort((x, y) => (x.id < y.id ? -1 : 1))
                .map((w) => {
                  const second = deploySplit.second.includes(w.id);
                  const put = (toSecond: boolean) => setDeploySplit({ ...deploySplit, second: toSecond ? [...deploySplit.second.filter((x) => x !== w.id), w.id] : deploySplit.second.filter((x) => x !== w.id) });
                  return (
                    <li key={w.id}>
                      {pieceLabel(env, w)}{' '}
                      <button className={second ? 'ghost small' : 'primary small'} onClick={() => put(false)}>
                        {t('screen.deploySplit.first')}
                      </button>{' '}
                      <button className={second ? 'primary small' : 'ghost small'} onClick={() => put(true)}>
                        {t('screen.deploySplit.second')}
                      </button>
                    </li>
                  );
                })}
            </ul>
            <div className="buttons">
              <button
                className="primary"
                autoFocus
                onClick={() => {
                  const d = deploySplit;
                  setDeploySplit(null);
                  run({ type: 'rally.deploy', unit: d.unit, leader: d.leader, second: d.second }, true);
                }}
              >
                {t('screen.deploySplit.roll')}
              </button>
              <button className="ghost" onClick={() => setDeploySplit(null)}>
                {t('screen.dialog.cancel')}
              </button>
            </div>
          </Modal>
        )}
        {fortConfirm && (
          <Modal title={t('screen.fortConfirm.title')} kicker={t('screen.fortConfirm.kicker')} onClose={() => setFortConfirm(null)}>
            <p>{t('screen.fortConfirm.text', { rule: fortRule?.rule ?? t('screen.setupHide.ssr') })}</p>
            <ul className="end-ask-units">
              {fortConfirm.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
            <div className="buttons">
              <button className="primary" onClick={() => { setFortConfirm(null); sendSetup(); }}>
                {t('screen.fortConfirm.confirm')}
              </button>
              <button className="ghost" onClick={() => setFortConfirm(null)}>
                {t('screen.fortConfirm.back')}
              </button>
            </div>
          </Modal>
        )}
        {routAsk && state.pieces[routAsk.unit] && (
          <Modal title={t('screen.routAsk.title', { hex: hexLabel(routAsk.to) })} kicker={PHASE_NAME[phase] ?? phase} onClose={() => setRoutAsk(null)}>
            <p className="warn">
              {state.pieces[routAsk.enemy]?.loc.kind === 'hex'
                ? t('screen.routAsk.warnIn', { unit: pieceLabel(env, state.pieces[routAsk.unit]), hex: hexLabel(routAsk.to), enemy: pieceLabel(env, state.pieces[routAsk.enemy]), enemyHex: hexLabel((state.pieces[routAsk.enemy]!.loc as { hex: HexId }).hex) })
                : t('screen.routAsk.warn', { unit: pieceLabel(env, state.pieces[routAsk.unit]), hex: hexLabel(routAsk.to), enemy: pieceLabel(env, state.pieces[routAsk.enemy]) })}
            </p>
            <p>{t('screen.routAsk.rule')}</p>
            <div className="buttons end">
              <button className="primary" autoFocus onClick={() => setRoutAsk(null)}>
                {t('screen.dialog.goBack')}
              </button>
              <button
                className="danger"
                onClick={() => {
                  const a = routAsk;
                  setRoutAsk(null);
                  const err = routStep(a.unit, a.to, a.leaders, a.woods, true);
                  if (err) setError(err);
                }}
              >
                {t('screen.routAsk.confirm')}
              </button>
            </div>
          </Modal>
        )}
        {endAsk && (
          <Modal title={endAsk.title} kicker={PHASE_NAME[phase] ?? phase} onClose={() => setEndAsk(null)}>
            {endAsk.lines.map((l, i) => (
              <p key={i} className={endAsk.severe && i === 0 ? 'warn' : undefined}>
                {l}
              </p>
            ))}
            <ul className="end-ask-units">
              {endAsk.units.map((id) => {
                const p = state.pieces[id];
                const at = p?.loc.kind === 'hex' ? hexLabel(p.loc.hex) : p?.loc.kind === 'offboard' ? t('screen.endAsk.offBoard') : '';
                return (
                  <li key={id}>
                    {pieceLabel(env, p)}
                    {at && <span className="muted"> · {at}</span>}
                  </li>
                );
              })}
            </ul>
            <div className="buttons end">
              <button className="primary" autoFocus onClick={() => setEndAsk(null)}>
                {t('screen.dialog.goBack')}
              </button>
              <button className={endAsk.severe ? 'danger' : 'ghost'} onClick={() => { setEndAsk(null); run({ type: 'endPhase' }); }}>
                {t('screen.endAsk.anyway', { label: endLabel })}
              </button>
            </div>
          </Modal>
        )}
        {briefing && <BriefingDialog scenario={scenario} onClose={() => setBriefing(false)} />}
        {ledger && <CasualtyLedger env={env} scenario={scenario} first={ledger} sideName={sideName} onClose={() => setLedger(null)} />}
      </div>

      {aside}

      <aside className={`side ${sideCollapsed ? 'collapsed' : ''}`}>
        <button className={`side-expand ${owner ? 'attention' : ''}`} onClick={() => setSideCollapsed(false)} title={owner ? t('screen.side.showWaiting') : t('screen.side.show')} aria-label={t('screen.side.show')}>
          <span aria-hidden="true">‹</span>
          <span className="side-expand-label">{t('screen.side.orders')}</span>
        </button>
        <div className="side-head">
          <button className="ghost" onClick={onQuit}>{t('screen.side.lobby')}</button>
          <span className="spacer" />
          <button className="ghost" onClick={runAudit} title="Check engine invariants, legal actions, and UI wheels on the current match state">Audit</button>
          {session.mySide === undefined && (
            <button disabled={!session.canUndo} onClick={() => { session.undo(); reset(); }}>{t('screen.side.undo')}</button>
          )}
          {session.askUndo && (
            <button disabled={!session.canUndo} onClick={session.askUndo} title={t('screen.side.askUndo')}>{t('screen.side.undo')}</button>
          )}
          <button className="ghost side-collapse" onClick={() => setSideCollapsed(true)} title={t('screen.side.hideHint')} aria-label={t('screen.side.hide')}>
            ›
          </button>
        </div>
        <VictoryPanel scenario={scenario} rolled={forceChartResult(env)} />
        {auditReport && (
          <section className="panel">
            <div className="who">LIVE AUDIT · TURN {auditReport.turn} {auditReport.phase}</div>
            <h2>{auditReport.anomalies.length === 0 ? '✓ 0 issues found' : `⚠ ${auditReport.anomalies.length} issue${auditReport.anomalies.length === 1 ? '' : 's'} found`}</h2>
            <p className="hint">
              Checked {auditReport.actionCount} actions, {auditReport.legalActionCount} legal actions, {auditReport.hexesChecked} occupied hexes.
            </p>
            {auditReport.anomalies.length > 0 && (
              <ul className="result-decided">
                {auditReport.anomalies.slice(0, 8).map((a, i) => (
                  <li key={`${a.category}-${i}`}>
                    <b>[{a.category}]</b> {a.detail}
                  </li>
                ))}
              </ul>
            )}
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}>
              <button
                className="ghost small"
                onClick={() => {
                  const text = formatAuditReport(auditReport);
                  void navigator.clipboard?.writeText(text).then(() => setAuditCopied(true));
                }}
              >
                {auditCopied ? 'Copied' : 'Copy report'}
              </button>
              <button className="ghost small" onClick={runAudit}>Re-run</button>
              <button className="ghost small" onClick={() => setAuditReport(null)}>Dismiss</button>
            </div>
          </section>
        )}

        {result ? (
          <section className="panel result">
            <h2>{result.winner ? t('screen.result.win', { side: sideName(result.winner) }) : t('screen.result.draw')}</h2>
            <p className="hint">{gameOver?.reason ?? result.reason}</p>
            {!!gameOver?.decidedBy.length && (
              <ul className="result-decided">
                {gameOver.decidedBy.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            )}
          </section>
        ) : resolving ? (
          <section className="panel decision resolving">
            <div className="who">{t('screen.resolving.who')}</div>
            <h2>{t('screen.resolving.title')}</h2>
            <p className="hint">{t('screen.resolving.hint')}</p>
            <button className="ghost small" onClick={fx.skip} title={t('screen.resolving.skipHint')}>{t('screen.resolving.skip')}</button>
          </section>
        ) : waitingOn ? (
          <section className={`panel decision waiting side-${waitingOn}`}>
            <div className="who">{t(session.mySide === null ? 'screen.panel.theirOrders' : 'screen.panel.waitingOrders', { side: sideName(waitingOn) })}</div>
            <h2>{(fullAslRules ? hwPanel(env, decision!.kind, session.mySide ?? null)?.title : undefined) ?? decisionTitle(decision!.kind, phase, fortOpen, decision!.data?.['ending'] === true && !banzaiState(env)?.dff, fortByLoc, appearing)}</h2>
            {theirPlacing ? (
              <>
                <p className="hint">
                  {tx('screen.panel.theirPlaced', { placed: <b>{Object.keys(theirDraft).length}/{theirTodo.length}</b> })}
                </p>
                <div className="composer">
                  <SetupTray
                    env={env}
                    readOnly
                    title={t('screen.panel.theirTray')}
                    hint={t('screen.panel.theirTrayHint')}
                    todo={theirTray}
                    groups={theirTrayGroups}
                    pending={theirTrayPending}
                    picked={null}
                    onPick={() => {}}
                    onUnplace={() => {}}
                  />
                </div>
              </>
            ) : sniperUi && !sniperUi.mine ? (
              <p className="hint">{sniperUi.note}</p>
            ) : sniperChoice && !sniperChoice.mine ? (
              <p className="hint">{sniperChoice.note}</p>
            ) : decision?.kind === FORTIFY_DECISION && !fortOpen ? (
              <p className="hint">{fortByLoc ? t('screen.panel.theirFortifyLocations') : t('screen.panel.theirFortifyBuildings')}</p>
            ) : fullAslRules && hwPanel(env, decision!.kind, session.mySide ?? null)?.text ? (
              <p className="hint">{hwPanel(env, decision!.kind, session.mySide ?? null)!.text}</p>
            ) : (
              <p className="hint">{session.mySide === null ? t('screen.panel.watching') : t('screen.panel.theyAct')}</p>
            )}
          </section>
        ) : (
          decision && (
            <section className={`panel decision side-${decision.owner}`}>
              <div className="who">{t('screen.panel.yourOrders', { side: sideName(decision.owner) })}</div>
              <h2>{(fullAslRules ? hwPanel(env, decision.kind, decision.owner)?.title : undefined) ?? decisionTitle(decision.kind, phase, fortOpen, decision.data?.['ending'] === true && !banzaiState(env)?.dff, fortByLoc, appearing)}</h2>
              {error && <div className="error">{error}</div>}
              {sniperUi?.mine && <p className="hint wheel-hint">{sniperUi.note}</p>}
              {sniperChoice?.mine && <p className="hint wheel-hint">{sniperChoice.note}</p>}
              {(() => {
                const q = hardenQuestion(env, decision, decision.owner);
                return q && <p className="hint wheel-hint">{hardenCauseText(env, q)} Accept or refuse on its wheel.</p>;
              })()}
              {resumedNow && !goingOn && decision.kind === 'phase' && phase === 'MPh' && (
                <p className="hint">
                  {t('screen.panel.nowMoving', { units: resumedNow.units.map((u) => pieceLabel(env, state.pieces[u])).join(', '), hex: hexLabel(resumedNow.hex) })}
                </p>
              )}
              {goingOn && ms?.hex && decision.kind === 'phase' && (
                <p className="hint">
                  {t('screen.panel.goingOn', { units: goingOn.map((u) => pieceLabel(env, state.pieces[u])).join(', '), waiting: ms.units.filter((u) => !goingOn.includes(u)).map((u) => pieceLabel(env, state.pieces[u])).join(', '), hex: hexLabel(ms.hex) })}
                </p>
              )}

              {scatterUi.panel}
              {entryUi.panel}
              {turnsUi.panel}
              {lengthUi.panel}
              {stretchUi.panel}
              {fullAslRules && hwDraft && decision.kind === 'phase' && phase === 'MPh' && owner && (() => {
                // Full ASL: the Human Wave draft, read-only: the map takes the clicks, the leader's wheel declares (ASLRB A25.23).
                const v = hwDraftView(env, owner, hwDraft);
                const byHex = v.hexes.map((h) => ({ h, units: hwDraft.units.filter((u) => (state.pieces[u]?.loc as { hex?: string } | undefined)?.hex === h) }));
                return (
                  <div className="composer">
                    <h3>{t('screen.hwDraft.title')}</h3>
                    <p className="hint">
                      {t('screen.hwDraft.hint', { leader: pieceLabel(env, state.pieces[hwDraft.leader]) })}
                    </p>
                    <ul className="pieces">
                      {byHex.map(({ h, units }) => (
                        <li key={h} className="piece">
                          {hexLabel(h)}: {units.map((u) => pieceLabel(env, state.pieces[u]).replace(/^\S+ /, '')).join(', ')}
                        </li>
                      ))}
                    </ul>
                    <p className="hint">
                      {t('screen.hwDraft.mmc', { mmc: v.mmcCount, count: v.hexes.length, average: v.hexes.length ? (v.mmcCount / v.hexes.length).toFixed(1) : '0' })} {hwDraft.target ? t('screen.hwDraft.target', { hex: hexLabel(hwDraft.target) }) : t('screen.hwDraft.noTarget')} {hwDraft.grain ? t('screen.hwDraft.grainChosen', { count: v.grains.length }) : v.grains.length ? t('screen.hwDraft.grainDrawn', { count: v.grains.length }) : t('screen.hwDraft.noGrain')}
                    </p>
                    {v.why && <p className="hint">{v.why}</p>}
                  </div>
                );
              })()}
              {fullAslRules && (() => {
                // Full ASL: the Human Wave under way, read-only (ASLRB A25.23-A25.234).
                const st = humanWaveState(env);
                const units = hwPanelUnits(env, decision.owner);
                if (!st || !units) return null;
                const pending = hwPending(env);
                const stepper = owner === st.side && !st.dff ? hwStepper(env, hwUnit) : null;
                return (
                  <div className="composer">
                    <h3>{t('screen.hwImpulse.title', { n: st.impulse })}</h3>
                    <p className="hint">
                      {t('screen.hwImpulse.hint', { hex: hexLabel(st.target) })}
                    </p>
                    <p className="hint">
                      {stepper ? t('screen.hwImpulse.progressNow', { done: units.length - pending.length, total: units.length, unit: pieceLabel(env, state.pieces[stepper]) }) : t('screen.hwImpulse.progress', { done: units.length - pending.length, total: units.length })}
                    </p>
                    <ul className="pieces">
                      {units.map((u) => (
                        <li key={u} className="piece">
                          {pieceLabel(env, state.pieces[u])} <span className="muted small">{hexLabel((state.pieces[u]?.loc as { hex?: string } | undefined)?.hex ?? '')} · {t('screen.hwImpulse.mfLeft', { mf: (st.allowance[u] ?? 0) - (st.spent[u] ?? 0) })}{st.moved.includes(u) ? ` · ${t('screen.hwImpulse.done')}` : ''}{st.stays.includes(u) ? ` · ${t('screen.hwImpulse.stays')}` : ''}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })()}
              {banzaiDraft && decision.kind === 'phase' && phase === 'MPh' && (() => {
                // Checked as it is drawn up without the LOS to the target, which is checked when the charge is declared (A6.11).
                const err = banzaiDraft.target ? plain(banzaiIllegal(env, owner!, banzaiDraft.leader, banzaiDraft.target, banzaiDraft.units, undefined, { skipLos: true })) : t('screen.banzaiDraft.clickTarget');
                const candidates = banzaiCandidates(env, owner!);
                const toggle = (id: PieceId) => setBanzaiDraft({ ...banzaiDraft, units: banzaiDraft.units.includes(id) ? banzaiDraft.units.filter((u) => u !== id) : [...banzaiDraft.units, id] });
                return (
                  <div className="composer">
                    <h3>{t('screen.banzaiDraft.title')}</h3>
                    <p className="hint">
                      {banzaiDraft.target ? t('screen.banzaiDraft.hint', { leader: pieceLabel(env, state.pieces[banzaiDraft.leader]), hex: hexLabel(banzaiDraft.target) }) : t('screen.banzaiDraft.hintNoTarget', { leader: pieceLabel(env, state.pieces[banzaiDraft.leader]) })}
                    </p>
                    <ul className="pieces">
                      {candidates.map((c) => (
                        <li key={c.id} className="piece" title={c.why ?? undefined}>
                          <label>
                            <input type="checkbox" checked={banzaiDraft.units.includes(c.id)} disabled={c.id === banzaiDraft.leader || (c.why !== null && !banzaiDraft.units.includes(c.id))} onChange={() => toggle(c.id)} />
                            {c.label} <span className="muted small">{hexLabel(c.hex)}</span>
                            {c.why && <span className="muted small"> · {c.why}</span>}
                          </label>
                        </li>
                      ))}
                    </ul>
                    {err && <p className="hint">{err}</p>}
                    <div className="buttons">
                      <button className="ghost" onClick={() => setBanzaiDraft(null)}>
                        {t('screen.dialog.cancel')}
                      </button>
                      <button className="primary" disabled={!!err} onClick={() => { const d = banzaiDraft; setBanzaiDraft(null); run({ type: 'banzai.declare', leader: d.leader, target: d.target!, units: d.units }, true); }}>
                        {t('screen.banzaiDraft.declare')}
                      </button>
                    </div>
                  </div>
                );
              })()}
              {(() => {
                const bz = banzaiState(env);
                if (!bz || decision.kind !== 'phase' || phase !== 'MPh' || owner !== bz.side) return null;
                const stepper = banzaiUnit && bz.units.includes(banzaiUnit) && !bz.moved.includes(banzaiUnit) ? banzaiUnit : bz.units.find((u) => !bz.moved.includes(u) && banzaiSteps(env, u).length > 0);
                return (
                  <div className="composer">
                    <h3>{t('screen.banzaiImpulse.title', { n: bz.impulse })}</h3>
                    <p className="hint">
                      {stepper ? t('screen.banzaiImpulse.hint', { hex: hexLabel(bz.target), moved: bz.moved.length, total: bz.units.length, unit: pieceLabel(env, state.pieces[stepper]) }) : t('screen.banzaiImpulse.hintNext', { hex: hexLabel(bz.target), moved: bz.moved.length, total: bz.units.length })}
                    </p>
                    <ul className="pieces">
                      {bz.units.map((u) => {
                        const p = state.pieces[u];
                        if (!p) return null;
                        const moved = bz.moved.includes(u);
                        const endErr = plain(session.check({ type: 'banzai.end', unit: u }));
                        return (
                          <li key={u} className={`piece ${u === stepper ? 'sel' : ''}`}>
                            <label>
                              <input type="radio" name="banzai-unit" checked={u === stepper} disabled={moved} onChange={() => setBanzaiUnit(u)} />
                              {pieceLabel(env, p)} <span className="muted small">{p.loc.kind === 'hex' ? hexLabel(p.loc.hex) : ''} · {t('screen.banzaiImpulse.mf', { spent: bz.spent[u] ?? 0, allowance: bz.allowance[u] ?? 0 })}{moved ? ` · ${t('screen.banzaiImpulse.moved')}` : ''}</span>
                            </label>
                            {!moved && !endErr && (
                              <button className="ghost small" onClick={() => run({ type: 'banzai.end', unit: u }, true)} title={t('screen.banzaiImpulse.endHint')}>
                                {t('screen.banzaiImpulse.end')}
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })()}
              {decision.kind === SEWER_LOST_DECISION && decision.owner === owner && (() => {
                const dests = (decision.data?.['destinations'] as HexId[] | undefined) ?? [];
                const lostUnits = (decision.data?.['units'] as PieceId[] | undefined) ?? [];
                const fromHex = decision.data?.['fromHex'] ? hexLabel(String(decision.data['fromHex'])) : '';
                return (
                  <div className="composer">
                    <h3>Lost in Sewer (B8.41) — choose destination Sewer Location</h3>
                    <p className="hint">
                      {lostUnits.length ? lostUnits.map((u) => pieceLabel(env, state.pieces[u])).join(', ') : 'The enemy stack'} got lost moving in the sewer{fromHex ? ` from ${fromHex}` : ''}. Click an amber hex on the map or pick a destination Sewer Location below; Emergence is rolled there with +1 lost DRM (ASLRB B8.41, B8.42).
                    </p>
                    <div className="buttons">
                      {dests.map((h) => (
                        <button key={h} className="primary" onClick={() => run({ type: 'sewer.placeLost', to: h })}>
                          {hexLabel(h)}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}
              {decision.kind === 'phase' && fullAslRules && owner && (phase === 'PFPh' || phase === 'DFPh') && (() => {
                const obaMods = obaHudModules(env, owner, phase, (a) => plain(session.check(a as never)));
                if (obaMods.length === 0) return null;
                return (
                  <div className="composer">
                    <h3>Offboard Artillery (C1)</h3>
                    {obaMods.map((m) => (
                      <div key={m.id} style={{ marginTop: 6 }}>
                        <p className="hint" style={{ margin: '2px 0' }}>
                          <b>{m.title}</b> ({m.fp} FP · {m.blacksLeft}B/{m.redsLeft}R{m.redDrawn ? `, ${m.redDrawn} red drawn` : ''}) — {m.statusText}
                          {m.preRegHex ? ` · Pre-Reg ${hexLabel(m.preRegHex)}` : ''}
                        </p>
                        {m.quickActions.length > 0 && (
                          <div className="buttons">
                            {m.quickActions.map((qa) => (
                              <button
                                key={qa.label}
                                className={qa.primary ? 'primary' : 'ghost'}
                                disabled={qa.disabled}
                                title={qa.hint}
                                onClick={() => run(qa.action as never, true)}
                              >
                                {qa.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })()}
              {decision.kind === ONCE_DR_DECISION &&
                (() => {
                  // A card's once-per-game dr at the start of a phase (S64 SSR 2, 3): make it now, or keep it for a later turn.
                  const index = decision.data?.['index'] as number;
                  const r = scenario.ssr[index];
                  const q = onceDrRules(env).find((x) => x.index === index)?.q;
                  return (
                    <div className="composer">
                      <h3>{t('screen.onceDr.title', { rule: q?.rule ?? t('screen.scenarioChoice.fallback') })}</h3>
                      <p className="hint">{t('screen.onceDr.answerFirst')}</p>
                      <p className="hint">
                        <b>{q?.rule ?? t('screen.setupHide.ssr')}</b>: {r?.text}
                      </p>
                      <p className="hint">
                        {t('screen.onceDr.rule', { turn: state.turn })}
                      </p>
                      <div className="buttons">
                        <button className="ghost" onClick={() => run({ type: 'onceDr.skip', index })}>
                          {t('screen.onceDr.skip')}
                        </button>
                        <button className="primary" onClick={() => run({ type: 'onceDr.roll', index })}>
                          {t('screen.onceDr.roll')}
                        </button>
                      </div>
                    </div>
                  );
                })()}
              {decision.kind === LEADER_PTC_DECISION && (
                // A leader's PTC as the side's first action in its RPh (S68 SSR 3).
                <div className="composer">
                  <p className="hint">{scenario.ssr[decision.data?.['index'] as number]?.text}</p>
                  <p className="hint">
                    {t('screen.leaderPtc.hint', { leader: pieceLabel(env, state.pieces[decision.data?.['unit'] as string]) })}
                  </p>
                  <div className="buttons">
                    <button className="primary" onClick={() => run({ type: 'leaderPtc.take' })}>
                      {t('screen.leaderPtc.take')}
                    </button>
                  </div>
                </div>
              )}
              {decision.kind === ACQ_CHOICE_DECISION && (
                // The Gun's acquired stack scattered (SK4 6.10): its owner picks the one hex that keeps the counter.
                <div className="composer">
                  <p className="hint">
                    {t('screen.acq.hint', { gun: pieceLabel(env, state.pieces[decision.data?.['gun'] as string]) })}
                  </p>
                  <div className="buttons">
                    {legal
                      .filter((a) => a.type === 'acq.choose')
                      .map((a) => (
                        <button key={a['hex'] as string} className="primary" onClick={() => run(a)}>
                          {t('screen.acq.keep', { hex: hexLabel(a['hex'] as string), units: enemyNames(a['hex'] as string) })}
                        </button>
                      ))}
                  </div>
                </div>
              )}
              {decision.kind === CONCEAL_RTPH_DECISION && (
                <div className="composer">
                  <p className="hint">
                    {t('screen.czRtph.hint', { units: concealRtphUnits(decision).map((id) => pieceLabel(env, state.pieces[id])).join(', '), count: concealRtphUnits(decision).length })}
                  </p>
                  <div className="buttons">
                    <button className="ghost" onClick={() => run({ type: 'conceal.keep' })}>
                      {t('screen.czRtph.keep')}
                    </button>
                    <button className="primary" onClick={() => run({ type: 'conceal.drop', units: concealRtphUnits(decision) })}>
                      {t('screen.czRtph.drop')}
                    </button>
                  </div>
                </div>
              )}
              {fortifying && (
                <div className="composer fortify">
                  <p className="hint">
                    {tx('screen.fortifyPanel.intro', { step: <b>{fortByLoc ? t('screen.fortifyPanel.stepLocations') : t('screen.fortifyPanel.stepBuildings')}</b> })}
                  </p>
                  <p className="hint">
                    {scenario.ssr.find((r) => r.module === 'fortified-buildings')?.text}
                  </p>
                  {fortByLoc ? (
                    <p className="hint">
                      {t('screen.fortifyPanel.locHowTo')} {tx(fortExact ? 'screen.fortifyPanel.exactly' : 'screen.fortifyPanel.upTo', { count: fortMax, chosen: <b>{t('screen.fortifyPanel.chosen', { n: fortPicks.length, max: fortMax })}</b> })} {tx('screen.fortifyPanel.then', { label: <b>{confirmFortify?.label}</b> })} {fortOpen ? t('screen.fortifyPanel.open') : t('screen.fortifyPanel.secret')}
                    </p>
                  ) : (
                    <p className="hint">
                      {tx('screen.fortifyPanel.buildings', { count: fortMax, max: <b>{fortMax}</b>, label: <b>{confirmFortify?.label}</b> })} {fortOpen ? t('screen.fortifyPanel.open') : t('screen.fortifyPanel.secret')}
                    </p>
                  )}
                  <ul className="setup-rules small">
                    {fortPicks.map((b) => (
                      <li key={b}>
                        {fortByLoc ? t('screen.fortifyPanel.pickLoc', { loc: fortLocLabel(b) }) : t('screen.fortifyPanel.pickBuilding', { building: buildingLabel(b) })}{' '}
                        <button className="ghost small" title={t('screen.fortifyPanel.undo')} onClick={() => setFortPicks(fortPicks.filter((x) => x !== b && !(fortByLoc && hexOfLoc(x) === hexOfLoc(b) && levelOfLoc(x) > levelOfLoc(b))))}>
                          ×
                        </button>
                      </li>
                    ))}
                    {fortPicks.length === 0 && <li className="muted">{fortByLoc ? t('screen.fortifyPanel.noLoc') : t('screen.fortifyPanel.noBuilding')}</li>}
                  </ul>
                </div>
              )}
              {kindle && decision.kind === 'phase' && phase === 'PFPh' && decision.owner === owner && (() => {
                // A Kindling attempt (ASLRB B25.11): the MMC attempting (each its own DR, the leader directing), or a SMC alone.
                const loc = kindle.loc;
                const n = fireNumbers(env, loc);
                const { leaders, smcs, mmcs } = kindlers(env, loc, owner!);
                const director = leaders.find((l) => l.id !== kindle.self) ?? null;
                // A MOL Check first on the rows ticked "with a MOL" (ASLRB A22.613): +2 to that unit's Kindling DR if it passes.
                const molOn = (u: string) => (kindle.mol ?? []).includes(u);
                const withMol = (u: string) => (molOn(u) ? { mol: true as const } : {});
                const attempts = [...kindle.picks.filter((u) => director).map((u) => ({ unit: u, director: director!.id, ...withMol(u) })), ...(kindle.self ? [{ unit: kindle.self, ...withMol(kindle.self) }] : [])];
                const err = attempts.length ? plain(session.check({ type: 'fire.kindle', loc, attempts })) : t('screen.taskDialog.tickOne');
                const chance = (need: number) => `${Math.round((need <= 2 ? 36 : need > 12 ? 0 : [36, 36, 35, 33, 30, 26, 21, 15, 10, 6, 3, 1][need - 1]!) / 0.36)}%`;
                const mols = !!owner && molCapable(env, owner);
                const row = (p: Piece, dir: Piece | null, on: boolean, toggle: () => void) => {
                  const { drm, explain } = kindlingDrm(env, loc, p.id, dir?.id);
                  const need = (n?.kindle ?? 0) - drm;
                  const molWhy = mols ? plain(env.query('fire.kindleMolIllegal', { unit: p.id, loc, side: owner! }, null)) : null;
                  const molNeedDr = molNeed(molCheckDrm(env, p.id, false).drm);
                  const toggleMol = () => setKindle({ ...kindle, mol: molOn(p.id) ? (kindle.mol ?? []).filter((x) => x !== p.id) : [...(kindle.mol ?? []), p.id] });
                  return (
                    <li key={p.id}>
                      <label>
                        <input type="checkbox" checked={on} onChange={toggle} /> {pieceLabel(env, p)} <span className="muted">{explain.length ? t('screen.kindleDialog.needDrm', { need, drms: explain.join(', ') }) : t('screen.kindleDialog.need', { need })} · {chance(need)}</span>
                      </label>
                      {mols && (
                        <label className={molWhy ? 'muted' : undefined} title={molWhy ?? t('screen.kindleDialog.molHint')}>
                          {' '}
                          <input type="checkbox" checked={on && molOn(p.id) && !molWhy} disabled={!on || !!molWhy} onChange={toggleMol} /> {t('screen.kindleDialog.withMol')}{' '}
                          <span className="muted">{kindleMolNote(molWhy, molNeedDr, need, chance)}</span>
                        </label>
                      )}
                    </li>
                  );
                };
                return (
                  <div className="composer">
                    <p className="hint">
                      {tx('screen.kindleDialog.terrain', { title: <b>{levelOfLoc(loc) ? t('screen.kindleDialog.titleLevel', { hex: hexLabel(hexOfLoc(loc)), level: levelOfLoc(loc) }) : t('screen.kindleDialog.title', { hex: hexLabel(hexOfLoc(loc)) })}</b>, terrain: terrainOf(env, loc).name, n: n?.kindle ?? '' })}
                      {director ? ` ${t('screen.kindleDialog.director', { leader: pieceLabel(env, director) })}` : ''} {t('screen.kindleDialog.prepFire')}
                    </p>
                    <ul className="setup-rules small">
                      {director && mmcs.map((m) => row(m, director, kindle.picks.includes(m.id), () => setKindle({ ...kindle, picks: kindle.picks.includes(m.id) ? kindle.picks.filter((x) => x !== m.id) : [...kindle.picks, m.id] })))}
                      {smcs.map((sm) => row(sm, null, kindle.self === sm.id, () => setKindle({ ...kindle, self: kindle.self === sm.id ? null : sm.id, picks: sm.id === director?.id ? [] : kindle.picks })))}
                    </ul>
                    {err && <p className="hint warn">{err}</p>}
                    <div className="buttons">
                      <button className="ghost" onClick={() => setKindle(null)}>
                        {t('screen.dialog.cancel')}
                      </button>
                      <button className="primary" disabled={!!err} onClick={() => { run({ type: 'fire.kindle', loc, attempts }); setKindle(null); }}>
                        {t('screen.integrity.attempt')}
                      </button>
                    </div>
                  </div>
                );
              })()}
              {entrench && decision.kind === 'phase' && phase === 'PFPh' && decision.owner === owner && (() => {
                // An Entrenching Attempt (ASLRB B27.11): each MMC ticked rolls its own DR; a leader may direct every DR in the Location.
                const loc = entrench.loc;
                const hex = hexOfLoc(loc);
                const { mmcs, leaders } = entrenchers(env, loc, owner!);
                const director = entrench.director && leaders.some((l) => l.id === entrench.director) ? entrench.director : null;
                const attempts = entrench.picks.filter((u) => mmcs.some((m) => m.id === u)).map((unit) => ({ unit, ...(director ? { director } : {}) }));
                const err = attempts.length ? plain(session.check({ type: 'entrench.attempt', loc, attempts })) : t('screen.taskDialog.tickOne');
                const ent = entrenchmentKnownTo(env, hex, owner!);
                const room = ent ? entrenchmentRoom(env, hex, owner!) : null;
                const chance = (need: number) => `${Math.round((need >= 12 ? 36 : need < 2 ? 0 : [1, 3, 6, 10, 15, 21, 26, 30, 33, 35, 36][need - 2]!) / 0.36)}%`;
                return (
                  <div className="composer">
                    <p className="hint">
                      {ent ? (room && room.se > 0 ? tx('screen.entrenchDialog.terrainRoom', { title: <b>{t('screen.entrenchDialog.title', { hex: hexLabel(hex) })}</b>, terrain: terrainOf(env, loc).name, name: entrenchmentName(ent), count: room.se }) : tx('screen.entrenchDialog.terrainEnt', { title: <b>{t('screen.entrenchDialog.title', { hex: hexLabel(hex) })}</b>, terrain: terrainOf(env, loc).name, name: entrenchmentName(ent) })) : tx('screen.entrenchDialog.terrain', { title: <b>{t('screen.entrenchDialog.title', { hex: hexLabel(hex) })}</b>, terrain: terrainOf(env, loc).name })} {ent ? t('screen.entrenchDialog.digGrow') : t('screen.entrenchDialog.dig')}
                      {director ? ` ${t('screen.entrenchDialog.director', { leader: pieceLabel(env, state.pieces[director]!) })}` : ''} {t('screen.entrenchDialog.ti')}
                    </p>
                    <ul className="setup-rules small">
                      {mmcs.map((m) => {
                        // A Labor counter applies to every unit ticked with its holder (ASLRB B24.8 "even if joined by new units").
                        const { drm, explain } = entrenchDrm(env, loc, m.id, director ?? undefined, attempts.map((x) => x.unit));
                        const need = 5 - drm;
                        const on = entrench.picks.includes(m.id);
                        return (
                          <li key={m.id}>
                            <label>
                              <input type="checkbox" checked={on} onChange={() => setEntrench({ ...entrench, picks: on ? entrench.picks.filter((x) => x !== m.id) : [...entrench.picks, m.id] })} /> {pieceLabel(env, m)}{' '}
                              <span className="muted">{explain.length ? t('screen.entrenchDialog.needDrm', { need, drms: explain.join(', ') }) : t('screen.entrenchDialog.need', { need })} · {chance(need)}</span>
                            </label>
                          </li>
                        );
                      })}
                      {leaders.map((l) => (
                        <li key={l.id}>
                          <label>
                            <input type="checkbox" checked={director === l.id} onChange={() => setEntrench({ ...entrench, director: director === l.id ? null : l.id })} /> {pieceLabel(env, l)}{' '}
                            <span className="muted">{t('screen.entrenchDialog.directs', { drm: smc(env, l)?.leadership ?? 0 })}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                    {err && <p className="hint warn">{err}</p>}
                    <div className="buttons">
                      <button className="ghost" onClick={() => setEntrench(null)}>
                        {t('screen.dialog.cancel')}
                      </button>
                      <button className="primary" disabled={!!err} onClick={() => { run({ type: 'entrench.attempt', loc, attempts }); setEntrench(null); }}>
                        {t('screen.integrity.attempt')}
                      </button>
                    </div>
                  </div>
                );
              })()}
              {douse && decision.kind === 'phase' && (phase === 'MPh' || phase === 'DFPh') && decision.owner === owner && (() => {
                // Fighting a Flame (ASLRB B24.72, B24.7): one DR for every unit joining; a leader among them directs.
                const loc = douse.loc;
                // Each Flame of the Location is fought with its own DR, and the same units may try each once (ASLRB B24.72).
                const flames = flamesAt(env, loc);
                const flame = flames.find((f) => f.id === douse.flame) ?? flames.find((f) => clearers(env, loc, owner!, f.id).length > 0) ?? flames[0];
                const candidates = flame ? clearers(env, loc, owner!, flame.id) : [];
                const picked = candidates.filter((p) => douse.picks.includes(p.id));
                const director = picked.find((p) => defOf(env, p).kind === 'leader');
                const units = picked.filter((p) => p.id !== director?.id).map((p) => p.id);
                const { drm, explain } = clearanceDrm(env, loc, units, director?.id);
                const a = flame ? { type: 'fire.extinguish', loc, flame: flame.id, units, ...(director ? { director: director.id } : {}) } : null;
                const err = !a ? t('screen.douse.noFlame') : plain(session.check(a));
                const douseTitle = <b>{levelOfLoc(loc) ? t('screen.douse.titleLevel', { hex: hexLabel(hexOfLoc(loc)), level: levelOfLoc(loc) }) : t('screen.douse.title', { hex: hexLabel(hexOfLoc(loc)) })}</b>;
                const douseDrm = drm ? `${drm > 0 ? '+' : ''}${drm}` : '±0';
                return (
                  <div className="composer">
                    <p className="hint">
                      {explain.length ? tx('screen.douse.hintDrms', { title: douseTitle, drm: douseDrm, drms: explain.join(', ') }) : tx('screen.douse.hint', { title: douseTitle, drm: douseDrm })}
                    </p>
                    {flames.length > 1 && (
                      <ul className="setup-rules small">
                        {flames.map((f, i) => {
                          const able = clearers(env, loc, owner!, f.id).length > 0;
                          return (
                            <li key={f.id}>
                              <label title={able ? undefined : t('screen.douse.foughtHint')}>
                                <input type="radio" name="douse-flame" disabled={!able} checked={flame?.id === f.id} onChange={() => setDouse({ ...douse, flame: f.id, picks: clearers(env, loc, owner!, f.id).map((p) => p.id) })} /> {t('screen.douse.flame', { n: i + 1 })}
                                {f.hampered ? <span className="muted"> {t('screen.douse.hampered')}</span> : null}
                                {!able && <span className="muted"> {t('screen.douse.fought')}</span>}
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    <ul className="setup-rules small">
                      {candidates.map((p) => (
                        <li key={p.id}>
                          <label>
                            <input type="checkbox" checked={douse.picks.includes(p.id)} onChange={() => setDouse({ ...douse, picks: douse.picks.includes(p.id) ? douse.picks.filter((x) => x !== p.id) : [...douse.picks, p.id] })} /> {pieceLabel(env, p)}
                            {defOf(env, p).kind === 'leader' && <span className="muted"> {t('screen.taskDialog.directs')}</span>}
                          </label>
                        </li>
                      ))}
                    </ul>
                    {err && <p className="hint warn">{err}</p>}
                    <div className="buttons">
                      <button className="ghost" onClick={() => setDouse(null)}>
                        {t('screen.dialog.cancel')}
                      </button>
                      <button className="primary" disabled={!!err || !a} onClick={() => { if (a) run(a); setDouse(null); }} title={err ?? undefined}>
                        {t('screen.taskDialog.declare')}
                      </button>
                    </div>
                  </div>
                );
              })()}
              {clearing && decision.kind === 'phase' && (phase === 'MPh' || phase === 'DFPh') && decision.owner === owner && (() => {
                // A Clearance Task (ASLRB B24.7, B24.73, B24.76): the MMC ticked, a leader among them directs; the DR comes at the end of the CCPh.
                const { kind, counter, loc } = clearing;
                const { mmcs, leaders, heroes } = clearanceCandidates(env, kind, loc, owner!);
                // A hero ticked takes part (-1, ASLRB A15.24, B24.7); a heroic leader ticked twice is refused (A15.21).
                const units = [...mmcs.filter((p) => clearing.picks.includes(p.id)), ...heroes.filter((p) => clearing.picks.includes(`hero:${p.id}`))].map((p) => p.id);
                const director = leaders.find((p) => clearing.picks.includes(p.id))?.id;
                const { drm, explain } = taskDrm(env, { kind, loc, units, ...(director ? { director } : {}) });
                const a = { type: 'clearance.declare', kind, counter, loc, units, ...(director ? { director } : {}), ...(clearing.hexsides ? { hexsides: clearing.hexsides } : {}) };
                const sideName = (k: number) => {
                  const nb = acrossSide(statics.map, hexOfLoc(loc), k);
                  return nb ? t('screen.clearance.toward', { hex: hexLabel(nb) }) : t('screen.clearance.hexside', { k });
                };
                const err = plain(session.check(a));
                const pick = (id: string) => setClearing({ ...clearing, picks: clearing.picks.includes(id) ? clearing.picks.filter((x) => x !== id) : [...clearing.picks, id] });
                return (
                  <div className="composer">
                    <p className="hint">
                      {(() => {
                        const hexName = hexLabel(hexOfLoc(loc));
                        const title = <b>{kind === 'wire' ? t('screen.clearance.wire', { hex: hexName }) : kind === 'rubble' ? t('screen.clearance.rubble', { hex: hexName }) : kind === 'mines' ? t('screen.clearance.mines', { hex: hexName }) : kind === 'setDc' ? t('screen.clearance.setDc', { loc: locWords(env, loc) }) : t('screen.clearance.roadblock', { hex: hexName })}</b>;
                        const drmText = drm ? `${drm > 0 ? '+' : ''}${drm}` : '±0';
                        const rule = CLEARANCE_RULE[kind];
                        return (
                          <>
                            {explain.length ? tx('screen.clearance.dieDrms', { title, drm: drmText, drms: explain.join(', '), max: 2 - drm }) : tx('screen.clearance.die', { title, drm: drmText, max: 2 - drm })} {kind === 'mines' ? t('screen.clearance.tiMines', { rule }) : kind === 'rubble' ? t('screen.clearance.tiRubble', { rule }) : kind === 'wire' || kind === 'setDc' ? t('screen.clearance.ti', { rule }) : t('screen.clearance.tiHazardous', { rule })}
                          </>
                        );
                      })()}
                    </p>
                    {clearing.hexsides && (
                      <p className="hint">
                        {t('screen.clearance.trailAcross')}{' '}
                        {[0, 1].map((i) => (
                          <select
                            key={i}
                            value={clearing.hexsides![i]}
                            onChange={(e) => {
                              const hs: [number, number] = [...clearing.hexsides!] as [number, number];
                              hs[i] = Number(e.target.value);
                              setClearing({ ...clearing, hexsides: hs });
                            }}
                          >
                            {[0, 1, 2, 3, 4, 5].map((k) => (
                              <option key={k} value={k}>
                                {sideName(k)}
                              </option>
                            ))}
                          </select>
                        ))}
                      </p>
                    )}
                    <ul className="setup-rules small">
                      {[...mmcs, ...leaders].map((p) => (
                        <li key={p.id}>
                          <label>
                            <input type="checkbox" checked={clearing.picks.includes(p.id)} onChange={() => pick(p.id)} /> {pieceLabel(env, p)}
                            {defOf(env, p).kind === 'leader' && <span className="muted"> {t('screen.taskDialog.directs')}</span>}
                          </label>
                        </li>
                      ))}
                      {heroes.map((p) => (
                        <li key={`hero:${p.id}`}>
                          <label>
                            <input type="checkbox" checked={clearing.picks.includes(`hero:${p.id}`)} onChange={() => pick(`hero:${p.id}`)} /> {pieceLabel(env, p)}
                            <span className="muted"> {t('screen.clearance.hero')}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                    {err && <p className="hint warn">{err}</p>}
                    <div className="buttons">
                      <button className="ghost" onClick={() => setClearing(null)}>
                        {t('screen.dialog.cancel')}
                      </button>
                      <button className="primary" disabled={!!err} onClick={() => { run(a); setClearing(null); }} title={err ?? undefined}>
                        {t('screen.taskDialog.declare')}
                      </button>
                    </div>
                  </div>
                );
              })()}
              {decision.kind === HD_CHOICE_DECISION && decision.owner === owner && (
                // Full ASL: a Direct Fire ordnance shot declared at a vehicle Hull Down to it in a hex with TEM: its owner
                // takes HD or the in-hex TEM before the To Hit DR (ASLRB B9.36, D4.2).
                <div className="composer">
                  <p className="hint">
                    {t('screen.hdChoice.hint', { firer: pieceLabel(env, state.pieces[decision.data?.['firer'] as string]), vehicle: pieceLabel(env, state.pieces[decision.data?.['vehicle'] as string]), label: String(decision.data?.['label'] ?? t('screen.hdChoice.hullDown')), terrain: String(decision.data?.['terrain'] ?? t('screen.hdChoice.inHex')), tem: String(decision.data?.['tem']) })}
                  </p>
                  <div className="buttons">
                    {/* Full ASL: a 5/8" Dummy stack or a Gun beneath a 5/8" "?" is asked too, and may only take the TEM (Q&A to ASLRB A12.11 & D4.2). */}
                    <button className="primary" disabled={!!plain(session.check({ type: 'hd.choose', choice: 'hd' } as never))} onClick={() => run({ type: 'hd.choose', choice: 'hd' })} title={plain(session.check({ type: 'hd.choose', choice: 'hd' } as never)) ?? t('screen.hdChoice.hdHint')}>
                      {typeof decision.data?.['needHd'] === 'number' ? t('screen.hdChoice.hdNeed', { need: decision.data['needHd'] }) : t('screen.hdChoice.hullDown')}
                    </button>
                    <button onClick={() => run({ type: 'hd.choose', choice: 'tem' })} title={t('screen.hdChoice.temHint')}>
                      {typeof decision.data?.['needTem'] === 'number'
                        ? t('screen.hdChoice.temNeed', { terrain: String(decision.data?.['terrain'] ?? t('screen.hdChoice.inHexCap')), tem: String(decision.data?.['tem']), need: decision.data['needTem'] })
                        : t('screen.hdChoice.tem', { terrain: String(decision.data?.['terrain'] ?? t('screen.hdChoice.inHexCap')), tem: String(decision.data?.['tem']) })}
                    </button>
                  </div>
                </div>
              )}
              {decision.kind === WA_RPH_DECISION && decision.owner === owner && (
                // The end of the RPh (ASLRB B9.322, ASOP 1.32B): Wall Advantage may be claimed or forfeited now, the ATTACKER first.
                <div className="composer">
                  <p className="hint">{decision.owner === state.attacker ? t('screen.waRph.hintAttacker') : t('screen.waRph.hintDefender')}</p>
                  <div className="buttons">
                    <button className="primary" onClick={() => run({ type: 'wa.done' })}>
                      {t('screen.waRph.done')}
                    </button>
                  </div>
                </div>
              )}
              {decision.kind === OVR_EVADE && decision.owner === owner && (() => {
                // Full ASL Infantry OVR (ASLRB A4.151): the SMC stays (mandatory TPBF if armed, then CC) or slips away.
                const smcId = decision.data?.['smc'] as string;
                const ev = evadeEntries(env, smcId);
                return (
                  <div className="composer">
                    <p className="hint">{t('screen.ovrEvade.hint', { smc: moveShortName(env, smcId), hex: hexLabel(String(decision.data?.['hex'] ?? '')), units: ((decision.data?.['units'] as string[] | undefined) ?? []).map((u) => moveShortName(env, u)).join(', ') })}</p>
                    <div className="buttons">
                      <button className="primary" onClick={() => run({ type: 'ovr.stay' })}>{ev.stay}</button>
                      <button disabled={!!ev.slipDisabled} title={ev.slipDisabled ?? undefined} onClick={() => run({ type: 'ovr.slip' })}>{ev.slip}</button>
                    </div>
                  </div>
                );
              })()}
              {decision.kind === CZ_OVR_DECISION && decision.owner === owner && (
                <p className="hint wheel-hint">{t('screen.czOvr.hint', { who: (() => { const d = statics.counters[String(decision.data?.['def'] ?? '')]; return d ? defLabel(d) : t('screen.cz.smc'); })(), hex: hexLabel(String(decision.data?.['loc'] ?? '')) })}</p>
              )}
              {decision.kind === OVR_PLACE && decision.owner === owner && (
                <p className="hint wheel-hint">{t('screen.ovrPlace.hint', { smc: moveShortName(env, decision.data?.['smc'] as string) })}</p>
              )}
              {decision.kind === MANDATORY_TPBF && decision.owner === owner && (() => {
                const panel = tpbfPanel(env, String(decision.data?.['hex'] ?? ''));
                const shots = legal.filter((a) => a.type === 'tpbf.fire');
                return (
                  <div className="composer">
                    <p className="hint">{panel?.text ?? t('screen.tpbf.fallback')}</p>
                    <div className="buttons">
                      {shots.map((a, i) => (
                        <button key={i} className={i === 0 ? 'primary' : undefined} onClick={() => run({ type: 'tpbf.fire', decl: a['decl'] })}>
                          {i === 0 ? t('screen.tpbf.fire') : t('screen.tpbf.fireSw', { sw: ((a['decl'] as { sw: string[] }).sw).map((w) => moveShortName(env, w)).join(', ') })}
                        </button>
                      ))}
                    </div>
                    <p className="hint">{t('screen.tpbf.rule')}</p>
                  </div>
                );
              })()}
              {decision.kind === WIRE_DROP_DECISION && (
                // A unit that started the turn on the Wire rolled more than its MF: it may leave excess PP on top (ASLRB B26.4).
                <div className="composer">
                  <p className="hint">
                    {t('screen.wireDrop.hint', { unit: pieceLabel(env, state.pieces[decision.data?.['unit'] as string]), dr: String(decision.data?.['dr']), mf: String(decision.data?.['mf']) })}
                  </p>
                  <div className="buttons">
                    {legal
                      .filter((a) => a.type === 'wire.drop')
                      .map((a) => (
                        <button key={(a['sw'] as string[]).join()} className="primary" onClick={() => run({ type: 'wire.drop', unit: a['unit'], sw: a['sw'] })}>
                          {t('screen.wireDrop.leave', { sw: (a['sw'] as string[]).map((id) => pieceLabel(env, state.pieces[id])).join(', ') })}
                        </button>
                      ))}
                    <button onClick={() => run({ type: 'wire.keep', unit: decision.data?.['unit'] })}>{t('screen.wireDrop.keep')}</button>
                  </div>
                </div>
              )}
              {decision.kind === BREACH_SIDE_DECISION && (
                // A HE KIA along a hexspine: the firer picks which of the two hexsides at that corner is Breached (ASLRB B23.9221).
                <div className="composer">
                  <p className="hint">
                    {t(decision.data?.['known'] === false ? 'screen.breach.hintUnknown' : 'screen.breach.hint', { hex: hexLabel(hexOfLoc(decision.data?.['loc'] as string)) })}
                  </p>
                  <div className="buttons">
                    {((decision.data?.['options'] as string[] | undefined) ?? []).map((toward) => (
                      <button key={toward} className="primary" onClick={() => run({ type: 'breach.choose', toward })}>
                        {t('screen.breach.side', { hex: hexLabel(toward) })}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {placing && (
                <div className="composer">
                  <SetupTray
                    env={env}
                    title={t('screen.setupTray.title')}
                    hint={
                      placing.kind === 'setup'
                        ? (gunTodo.length ? t('screen.setupTray.setupGunHint') : t('screen.setupTray.setupHint'))
                        : appearing === 'all'
                          ? t('screen.setupTray.appearHint')
                          : [
                              appearing === 'some' ? t('screen.setupTray.appearSome') : null,
                              t('screen.setupTray.enterHint'),
                              reserve
                                ? (() => {
                                    const params = { mmc: reserve.mmc, smc: reserve.smc, sw: reserve.sw, turn: reserve.turn, edges: reserve.edges.map((e) => EDGE_NAME[e] ?? e).join(t('screen.dcHover.or')) };
                                    return reserve.label ? t('screen.setupTray.reserveLabel', { ...params, label: reserve.label }) : t('screen.setupTray.reserve', params);
                                  })()
                                : null,
                            ]
                              .filter((x) => x !== null)
                              .join(' ')
                    }
                    todo={trayTodo}
                    groups={trayGroups}
                    pending={trayPending}
                    picked={picked}
                    onPick={setPicked}
                    note={(id) => (swAssign[id] ? t('screen.setupTray.with', { unit: pieceLabel(env, state.pieces[swAssign[id]!]).replace(/^\S+ /, '') }) : null)}
                    onUnplace={(id) => unplace(id, false)}
                  />
                  <SetupWeaponAssignments
                    env={env}
                    side={placing.owner}
                    units={todo}
                    weapons={swTodo}
                    placements={pending}
                    assignments={swAssign}
                    onAssign={(weapon, holder) => holder ? assignSw(weapon, holder) : unplaceSw(weapon, false)}
                  />
                  {fortRule && placing.kind === 'setup' && (
                    <FortTray
                      env={env}
                      side={placing.owner}
                      params={fortRule}
                      placed={fortLocked ? fortCounters(env).filter((c) => c.side === placing.owner) : pendingForts}
                      locked={fortLocked}
                      picked={pickedFort}
                      onPick={(spec) => { setPickedFort(spec); if (spec) { setPicked(null); setBeltTool(null); } }}
                      onUnplace={unplaceFort}
                      onChange={changeFort}
                      belt={beltTool}
                      onBelt={() => { setBeltTool(beltTool ? null : {}); setPickedFort(null); setPicked(null); }}
                      onGrain={(grain) => beltTool?.from && beltTool.to && layBelt(beltTool.from, beltTool.to, grain)}
                    />
                  )}
                  {setDcRule && placing.kind === 'setup' && (() => {
                    // Full ASL Set DC by special rule (ASLRB A23.7, A23.72): each DC to a Location of the area, hidden where the rule
                    // allows, its detonator by a handle on the map; sent on its own, before the units.
                    const owner = placing.owner;
                    const name = (id: PieceId) => (state.pieces[id] ? pieceLabel(env, state.pieces[id]!).replace(/^\S+ /, '') : id);
                    const err = setDcDraft.some((x) => !x.detonator)
                      ? (setDcDetonators().length ? t('screen.setDcSetup.chooseDetonator') : t('screen.setDcSetup.chooseDetonatorPlace'))
                      : plain(setDcPlaceIllegal(env, owner, setDcDraft));
                    const placed = setDcRecords(env).filter((r) => r.side === owner && !r.setIn);
                    return (
                      <div className="setup-deploy">
                        <p className="hint">
                          {tx(setDcRule.hidden ? 'screen.setDcSetup.hintHidden' : 'screen.setDcSetup.hint', { title: <b>{t('screen.setDcSetup.title')}</b>, rule: setDcRule.rule ?? t('screen.setDcSetup.specialRule'), count: setDcRule.count })}
                        </p>
                        {setDcLocked ? (
                          <ul className="setup-rules small">
                            {placed.map((r) => (
                              <li key={r.dc}>
                                {t(r.hidden ? 'screen.setDcSetup.placedHidden' : 'screen.setDcSetup.placed', { loc: locWords(env, r.loc), detonator: r.detonator ? name(r.detonator) : '—' })}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <>
                            <ul className="setup-rules small">
                              {setDcPool(env, owner).map((w) => {
                                const i = setDcDraft.findIndex((x) => x.dc === w.id);
                                const x = setDcDraft[i];
                                const img = counterImage(w.defId, true);
                                return (
                                  <li key={w.id}>
                                    {img && <img src={img} alt={t('screen.setDcSetup.title')} width={26} height={26} style={{ verticalAlign: 'middle', marginRight: 4 }} />}
                                    {w.loc.kind === 'held' && state.pieces[w.loc.by] ? t('screen.setDcSetup.unitDc', { unit: name(w.loc.by) }) : t('screen.setDcSetup.dc')}{' '}
                                    {x ? (
                                      <>
                                        {t('screen.setDcSetup.inLoc', { loc: locWords(env, x.loc), detonator: x.detonator ? name(x.detonator) : '—' })}{' '}
                                        <button className={setDcDetFor === i ? 'primary small' : 'ghost small'} onClick={() => setSetDcDetFor(i)} title={t('screen.setDcSetup.detonatorHint')}>
                                          {t('screen.setDcSetup.detonator')}
                                        </button>
                                        {setDcRule.hidden && (
                                          <label>
                                            <input type="checkbox" checked={!!x.hidden} onChange={() => setSetDcDraft(setDcDraft.map((y, k) => (k === i ? { ...y, hidden: !y.hidden } : y)))} /> {t('screen.setDcSetup.hidden')}
                                          </label>
                                        )}{' '}
                                        <button className="ghost small" onClick={() => { setSetDcDraft(setDcDraft.filter((_, k) => k !== i)); setSetDcDetFor(null); }}>
                                          {t('screen.setDcSetup.takeBack')}
                                        </button>
                                      </>
                                    ) : (
                                      <button className={setDcHand === w.id ? 'primary small' : 'ghost small'} disabled={setDcDraft.length >= setDcRule.count && setDcHand !== w.id} onClick={() => { setSetDcHand(setDcHand === w.id ? null : w.id); setSetDcDetFor(null); setPicked(null); setPickedFort(null); }} title={t('screen.setDcSetup.setHint')}>
                                        {setDcHand === w.id ? t('screen.setDcSetup.clickHex') : t('screen.setDcSetup.set')}
                                      </button>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                            {setDcDraft.length > 0 && err && <p className="hint warn">{err}</p>}
                            <div className="buttons">
                              <button className="primary" disabled={!setDcDraft.length || !!err} title={err ?? t('screen.setDcSetup.sendHint')} onClick={() => { if (!run({ type: 'dcSet.place', placements: setDcDraft }, true)) { setSetDcDraft([]); setSetDcDetFor(null); } }}>
                                {t('screen.setDcSetup.send')}
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })()}
                  <SetupRules env={env} todo={todo} rulesShownInTray={!!trayGroups} anchors={anchors} />
                  {fullAslRules && aslSetupQuota && (placing.kind === 'setup' || placing.kind === 'offboardSetup') && (
                    <div className="setup-deploy">
                      {aslSetupQuota.quota.refused ? (
                        <p className="hint">{t('screen.setupDeploy.refused', { why: aslSetupQuota.quota.refused })}</p>
                      ) : (
                        <>
                          <p className="hint">
                            {tx('screen.setupDeploy.quota', { rule: aslSetupQuota.quota.rule, max: <b>{aslSetupQuota.quota.max}</b>, total: aslSetupQuota.squads.length + aslSetupQuota.quota.used, used: aslSetupQuota.quota.used })}
                          </p>
                          <ul className="setup-rules small">
                            {aslSetupQuota.squads.map((p) => {
                              const why = plain(session.check({ type: 'setup.deploy', unit: p.id }));
                              return (
                                <li key={p.id}>
                                  {pending[p.id] ? t('screen.setupDeploy.unitIn', { unit: pieceLabel(env, p), hex: hexLabel(pending[p.id]!) }) : pieceLabel(env, p)}{' '}
                                  <button className="ghost small" disabled={!!why} onClick={() => run({ type: 'setup.deploy', unit: p.id }, true)} title={why ?? t('screen.setupDeploy.aslHint')}>
                                    {t('screen.setupDeploy.asl')}
                                  </button>
                                  {why && <span className="muted"> {why}</span>}
                                </li>
                              );
                            })}
                          </ul>
                        </>
                      )}
                    </div>
                  )}
                  {!fullAslRules && (deployRule || deployableSquads(env, placing.owner).length > 0) && (placing.kind === 'setup' || placing.kind === 'offboardSetup') && (
                    <div className="setup-deploy">
                      <p className="hint">
                        {deployRule ? (
                          <>
                            {tx('screen.setupDeploy.rule', { rule: deployRule.rule ?? t('screen.setupHide.ssr'), max: <b>{deployRule.squads}</b>, used: squadsDeployed(env, placing.owner), total: deployRule.squads })}
                          </>
                        ) : (
                          <>{t('screen.setupDeploy.usmc')}</>
                        )}
                      </p>
                      {deployableSquads(env, placing.owner).length > 0 && (
                        <ul className="setup-rules small">
                          {deployableSquads(env, placing.owner).map((p) => (
                            <li key={p.id}>
                              {pending[p.id] ? t('screen.setupDeploy.unitIn', { unit: pieceLabel(env, p), hex: hexLabel(pending[p.id]!) }) : pieceLabel(env, p)}{' '}
                              <button className="ghost small" onClick={() => run({ type: 'setup.deploy', unit: p.id }, true)} title={t('screen.setupDeploy.skHint')}>
                                {t('screen.setupDeploy.sk')}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                  {setupError && Object.keys(pending).length === todo.length && <div className="error">{setupError}</div>}
                  {caFor && facingHexOf(caFor) && (
                    <p className="hint">
                      {tx(caTurret ? 'screen.caFacing.turret' : 'screen.caFacing.hint', { unit: <b>{pieceLabel(env, state.pieces[caFor])}</b>, hex: hexLabel(facingHexOf(caFor)!) })} <a onClick={() => setCaFor(null)}>{t('screen.caFacing.later')}</a>
                    </p>
                  )}
                  {vehicleTodo.filter((v) => pending[v.id]).length > 0 && (
                    <ul className="setup-rules small">
                      {vehicleTodo.filter((v) => pending[v.id]).map((v) => (
                        <li key={v.id}>
                          {t('screen.setupVehicles.faces', { vehicle: pieceLabel(env, v), hex: hexLabel(pending[v.id]!), spine: spineLabel(env, pending[v.id]!, pendingCa[v.id] ?? defaultVca(env, pending[v.id]!)) })}
                          {` · ${pendingCe.has(v.id) ? t('screen.vehicle.ceIcon') : t('screen.vehicle.buIcon')}`}
                          {(pendingDugIn.has(v.id) && canDigIn(v.id)) || digInRule?.defs?.includes(v.defId) ? ` · ${t('screen.setupVehicles.dugIn')}` : ''}{' '}
                          <button className="ghost small" onClick={() => setCaFor(v.id)}>{t('screen.setupVehicles.face')}</button>{' '}
                          <button className="ghost small" onClick={() => toggleCe(v.id)}>{pendingCe.has(v.id) ? t('screen.setupVehicles.makeBu') : t('screen.setupVehicles.makeCe')}</button>
                          {canDigIn(v.id) && (
                            <>
                              {' '}
                              <button className="ghost small" onClick={() => toggleDugIn(v.id)}>{pendingDugIn.has(v.id) ? t('screen.vehicleSetup.notDugIn') : t('screen.setupVehicles.digIn')}</button>
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {gunTodo.filter((g) => swAssign[g.id]).length > 0 && (
                    <ul className="setup-rules small">
                      {gunTodo.filter((g) => swAssign[g.id]).map((g) => (
                        <li key={g.id}>
                          {tx('screen.setupGuns.entry', { gun: pieceLabel(env, g), hex: hexLabel(swHexes[g.id]!), arc: pendingCa[g.id] !== undefined ? t('screen.setupGuns.ca', { spine: spineLabel(env, swHexes[g.id]!, pendingCa[g.id]!) }) : <span className="must">{t('screen.setupGuns.needsCa')}</span> })}
                          {pendingHip.has(g.id) ? ` · ${t('screen.setupGuns.hip')}` : ''}{' '}
                          <button className="ghost small" onClick={() => setCaFor(g.id)}>{t('screen.setupVehicles.face')}</button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {hiddenRule && placing.owner === hiddenRule.side && !!hiddenRule.forces?.length && (
                    <p className="hint">
                      {t(hiddenRule.inConcealmentTerrain ? 'screen.hiddenSetup.forcesTerrain' : 'screen.hiddenSetup.forces', {
                        rule: hiddenRule.rule ?? t('screen.setupHide.ssr'),
                        groups: hiddenRule.forces
                          .map((id) => (env.statics as Statics).scenario.forces.find((f) => f.id === id)?.group ?? id)
                          .filter((g, i, all) => all.indexOf(g) === i)
                          .join(', '),
                      })}
                      {hiddenByRule.length > 0 && (
                        <>
                          {' '}{tx('screen.hiddenSetup.list', { units: <b>{hiddenByRule.map((id) => `${pieceLabel(env, state.pieces[id])} (${hexLabel(pending[id]!)})`).join(', ')}</b> })}
                        </>
                      )}
                    </p>
                  )}
                  {hiddenRule && placing.owner === hiddenRule.side && !hiddenRule.forces?.length && (
                    <p className="hint">
                      {(() => {
                        const rule = hiddenRule.rule ?? t('screen.setupHide.ssr');
                        const how = hiddenByDefault
                          ? tx(hiddenRule.notOpenGround ? 'screen.hiddenSetup.byDefaultOutside' : 'screen.hiddenSetup.byDefault', { label: <b>{t('screen.setup.inTheOpen')}</b> })
                          : tx(hiddenRule.notOpenGround ? 'screen.hiddenSetup.onRequestOutside' : 'screen.hiddenSetup.onRequest', { label: <b>{t('screen.setup.hidden')}</b> });
                        return hiddenRule.quota !== undefined
                          ? tx('screen.hiddenSetup.leadQuota', { rule, quota: tx('screen.hiddenSetup.quota', { se: <b>{t('screen.hiddenSetup.se', { count: hiddenRule.quota })}</b>, used: hiddenSe }), how })
                          : tx('screen.hiddenSetup.lead', { rule, how });
                      })()}
                      {hiddenField.length > 0 && (
                        <>
                          {' '}{tx('screen.hiddenSetup.list', { units: <b>{hiddenField.map((id) => `${pieceLabel(env, state.pieces[id])} (${hexLabel(pending[id]!)})`).join(', ')}</b> })}
                        </>
                      )}
                    </p>
                  )}
                  {concealmentOn && obConceal.total > 0 && (
                    <p className="hint">
                      {fullAsl ? (
                        <>
                          {tx('screen.concealSetup.asl', { counters: <b>{t('screen.concealSetup.counters', { count: obConceal.total })}</b>, used: obConceal.used + concealedStacks, label: <b>{t('screen.concealSetup.conceal')}</b> })}
                        </>
                      ) : (
                        <>
                          {tx('screen.concealSetup.sk', { counters: <b>{t('screen.concealSetup.counters', { count: obConceal.total })}</b>, used: obConceal.used + concealedStacks, label: <b>{t('screen.concealSetup.conceal')}</b> })}
                        </>
                      )}
                    </p>
                  )}
                  <p className="hint wheel-hint">
                    {tx(reserve ? 'screen.setupProgress.hintReserve' : 'screen.setupProgress.hint', { placed: <b>{Object.keys(pending).length}/{todo.length}</b>, confirm: <b>{t('screen.setup.confirm')}</b> })}
                  </p>
                  {Object.keys(pending).length < todo.length && (
                    <div className="buttons" style={{ marginTop: 6 }}>
                      <button className="ghost" onClick={autoPlace} title="Put the remaining units in legal setup hexes">
                        ⚡ Auto-place the rest
                      </button>
                    </div>
                  )}
                </div>
              )}

              {decision.kind === 'firstFire' && (
                <div className="first-fire">
                  <p className="hint">
                    {fullAslRules && humanWaveState(env)?.dff
                      ? (hwWindowsPending(env).some((l) => !hwWindowIllegal(env, l))
                        ? t('screen.firstFire.hwOverOthers', { hex: hexLabel(String(decision.data?.['hex'] ?? '')), hexes: hwWindowsPending(env).filter((l) => !hwWindowIllegal(env, l)).map(hexLabel).join(', ') })
                        : t('screen.firstFire.hwOver', { hex: hexLabel(String(decision.data?.['hex'] ?? '')) }))
                      : banzaiState(env)?.dff
                      ? (banzaiWindowsPending(env).length
                        ? t('screen.firstFire.banzaiOverOthers', { hex: hexLabel(String(decision.data?.['hex'] ?? '')), hexes: banzaiWindowsPending(env).map(hexLabel).join(', ') })
                        : t('screen.firstFire.banzaiOver', { hex: hexLabel(String(decision.data?.['hex'] ?? '')) }))
                      : decision.data?.['ending']
                      ? tx('screen.firstFire.ending', { hex: hexLabel(String(decision.data?.['hex'] ?? '')), fire: <b>{t('screen.firstFire.fire')}</b> })
                      : <>{firstFireMoveText(hexLabel(String(decision.data?.['hex'] ?? '')))} {tx('screen.firstFire.select', { fire: <b>{t('screen.firstFire.fire')}</b> })}</>}
                  </p>
                  {ms?.dcPending && state.pieces[ms.dcPending.placer] && (
                    // The DC goes in only if its placer is still unbroken and unpinned once all Defensive First Fire is done (SK4 4.3).
                    <p className="hint">
                      <b>{t('screen.dcPending.title')}</b>{' '}
                      {(() => {
                        const placer = pieceLabel(env, state.pieces[ms.dcPending.placer]);
                        const loc = locName(ms.dcPending.target);
                        const vehicle = ms.dcPending.vehicle && state.pieces[ms.dcPending.vehicle] ? pieceLabel(env, state.pieces[ms.dcPending.vehicle]) : null;
                        const breach = ms.dcPending.breach ? hexLabel(ms.dcPending.breach) : null;
                        if (breach) return vehicle ? t('screen.dcPending.breachVehicle', { placer, hex: breach, loc, vehicle }) : t('screen.dcPending.breach', { placer, hex: breach, loc });
                        return vehicle ? t('screen.dcPending.intoVehicle', { placer, loc, vehicle }) : t('screen.dcPending.into', { placer, loc });
                      })()}{' '}
                      {t('screen.dcPending.rule')}
                    </p>
                  )}
                  {motionAttempts.length > 0 && (
                    <p className="hint">
                      {t('screen.firstFire.motionHint')}
                    </p>
                  )}
                  {motionAttempts.map((m) => (
                    <button key={m.vehicle} className="pass-btn" onClick={() => run({ type: 'defMotion', vehicle: m.vehicle })} title={m.hint}>
                      {tx('screen.firstFire.motionAttempt', { vehicle: m.label, arrow: <span aria-hidden="true">➜</span>, mp: m.mp })}
                    </button>
                  ))}
                  {rofChoiceUi.length > 0 && (
                    <p className="hint">
                      {t('screen.firstFire.rofChoice', { weapons: rofChoiceUi.map((c) => c.label).join(', '), hex: hexLabel(rofChoiceUi[0]!.target) })}
                    </p>
                  )}
                  {laneSnapChoices(env, hexLabel).map((c) => (
                    // An Alternate Hex Grain lane's Snap Shot or its in-hex attack (ASLRB A9.221); passing takes the in-hex attack.
                    <button key={`${c.type}-${c.lane}`} className="pass-btn" onClick={() => run({ type: c.type, lane: c.lane })} title={c.hint}>
                      {c.label}
                    </button>
                  ))}
                  <button className="pass-btn" onClick={passFirstFire} title={passHint}>
                    {t('screen.pass.pass')} <span aria-hidden="true">—</span>
                  </button>
                </div>
              )}

              {decision.kind === FIRE_LANE_ORDER_DECISION && (
                // Intersecting Fire Lanes (ASLRB A9.222): the owner orders their attacks on the map.
                <div className="first-fire">
                  <p className="hint">
                    {owner === decision.owner
                      ? `Fire Lanes ${((decision.data?.['lanes'] as string[] | undefined) ?? []).join(' and ')} cross in ${hexLabel(String(decision.data?.['loc'] ?? ''))}: each attacks the moving stack separately, in the order you choose. Click the lit lane to attack next on the map; the last one follows (ASLRB A9.222).`
                      : `Fire Lanes: ${sideNameOf(env, decision.owner)} choosing the order of the lanes crossing ${hexLabel(String(decision.data?.['loc'] ?? ''))} (ASLRB A9.222).`}
                  </p>
                </div>
              )}

              {decision.kind === 'fireLane' && owner === decision.owner && (
                // Placing a Fire Lane after its attack's result (ASLRB A9.22, A9.221): done on the map.
                <div className="first-fire">
                  <p className="hint">
                    {t('screen.fireLane.hint', { mg: pieceLabel(env, state.pieces[String(decision.data?.['mg'] ?? '')]).replace(/^\S+ /, '') })}
                  </p>
                </div>
              )}

              {decision.kind === 'rofResidual' && (
                <div className="first-fire">
                  <p className="hint">
                    {rofChoiceUi.length ? t('screen.rofResidual.hint', { weapons: rofChoiceUi.map((c) => c.label).join(', '), hex: hexLabel(String(decision.data?.['hex'] ?? '')) }) : t('screen.rofResidual.hintYours', { hex: hexLabel(String(decision.data?.['hex'] ?? '')) })}
                  </p>
                  <button className="pass-btn" onClick={passFirstFire} title={passHint}>
                    {t('screen.pass.keepRof')} <span aria-hidden="true">—</span>
                  </button>
                </div>
              )}

              {decision.kind === 'motionFacing' && turnable && (
                <div className="first-fire">
                  <p className="hint wheel-hint">
                    {t('screen.motionFacing.hint', { vehicle: pieceLabel(env, turnable.v) })}
                  </p>
                  <button className="pass-btn" onClick={facingDone ?? undefined} title={t('screen.motionFacing.doneHint')}>
                    {t('screen.motionFacing.done')} <span aria-hidden="true">✓</span>
                  </button>
                </div>
              )}

              {(isFireDecision || (phase === 'MPh' && !!ms?.vehicle)) && gunShot && (
                <GunComposer
                  gunLabel={pieceLabel(env, state.pieces[gunShot.gun])}
                  mannedBy={state.pieces[gunShot.gun]?.loc.kind === 'held' ? pieceLabel(env, state.pieces[(state.pieces[gunShot.gun]!.loc as { by: PieceId }).by]) : null}
                  targetType={gunShot.targetType}
                  {...gunAmmoInfo(gunShot)}
                  intensive={gunShot.intensive}
                  light={!!(state.pieces[gunShot.gun] && (shotWeaponOf(env, state.pieces[gunShot.gun]!)?.light || env.query('ordnance.asLightMortar', { weapon: gunShot.gun, ...(gunSmcHelper() !== undefined ? { helper: gunSmcHelper()! } : {}), ...(gunShot.asHero ? { asHero: true as const } : {}) }, false)))}
                  {...(gunShot.helpers?.length ? { secondSmc: gunSmcHelper() !== undefined ? pieceLabel(env, state.pieces[gunSmcHelper()!]!) : null } : {})}
                  chOnOriginal2={!!(state.pieces[gunShot.gun] && ordnanceOf(env, state.pieces[gunShot.gun]!)?.latw)}
                  target={target ? hexLabel(target) : null}
                  preview={gunPreview}
                  ife={gunIfePreview}
                  onCancel={() => { setDeclared(false); setTarget(null); setGunShot(null); setSelected(new Set()); }}
                  {...(gunShot.targetType === 'ATT' && target ? { onFire: () => fireGunAt(target) } : {})}
                  leaders={gunLeaders}
                  {...(gunShot.director ? { director: gunShot.director } : {})}
                  onDirector={(id) => {
                    const { director: _was, ...rest } = gunShot;
                    setGunShot(id ? { ...rest, director: id } : rest);
                  }}
                />
              )}
              {isFireDecision && pfShot && owner && (() => {
                const pfMode = decision.kind === 'firstFire' ? 'first' : FIRE_MODE[phase]!;
                const { drm, notes } = pfCheckDrm(env, pfShot.unit, pfShot.targetType === 'VTT');
                const cap = pfCap(env, owner) ?? 0;
                const left = Math.max(0, cap - pfUsed(env, owner));
                const max = pfMaxRange(env);
                const atHex = target ?? (decision.kind === 'firstFire' ? ms?.hex ?? null : null);
                const why = atHex ? plain(pfIllegal(env, owner, { ...pfShot, target: atHex }, pfMode, decision.kind === 'firstFire' ? ms?.units : undefined)) : null;
                const loc = state.pieces[pfShot.unit]?.loc;
                const inBuilding = loc?.kind === 'hex' && !!statics.map.hex(loc.hex)?.buildingId;
                return (
                  <div className="composer pf-composer">
                    <div className="row">
                      <span>{t('screen.pfPanel.title')}</span>
                      <b>{pieceLabel(env, state.pieces[pfShot.unit])}</b>
                    </div>
                    <div className="row">
                      <span>{t('screen.pfPanel.aimingAt')}</span>
                      <b>{pfShot.targetType === 'VTT' ? t('screen.pfPanel.aimVehicle') : t('screen.pfPanel.aimInfantry')}</b>
                    </div>
                    {inBuilding && (
                      <div className="row">
                        <span>{t('screen.pfPanel.fromBuilding')}</span>
                        <b>{pfShot.backblast ? t('screen.pfPanel.backblast') : t('screen.pfPanel.noBackblast')}</b>
                      </div>
                    )}
                    <div className="row">
                      <span>{t('screen.pfPanel.check')}</span>
                      <b>{t('screen.pfPanel.needs', { need: pfCheckNeedText(drm, []) })}</b>
                    </div>
                    {notes.length > 0 && <div className="muted small">{notes.join(' · ')}</div>}
                    <div className="row">
                      <span>{t('screen.pfPanel.toHit')}</span>
                      <b>{[10, 8, 6, 4].slice(0, max + 1).map((th, r) => t('screen.pf.toHitAt', { th, range: r })).join(' · ')}</b>
                    </div>
                    <DirectorPicker
                      leaders={(() => {
                        const at = loc?.kind === 'hex' ? loc.hex : null;
                        if (!at) return [];
                        return personnelAt(env, at, owner)
                          .filter((p) => defOf(env, p).kind === 'leader')
                          .map((l) => ({ id: l.id, label: pieceLabel(env, l).replace(/^\S+ /, ''), why: plain(swDirectorIllegal(env, l.id, owner, at, pfShot.unit)) }));
                      })()}
                      {...(pfShot.director ? { director: pfShot.director } : {})}
                      onDirector={(id) => {
                        const { director: _was, ...rest } = pfShot;
                        setPfShot(id ? { ...rest, director: id } : rest);
                      }}
                    />
                    <div className="row">
                      <span>{t('screen.pfPanel.shotsLeft')}</span>
                      <b>
                        {t('screen.pfPanel.shotsOf', { left, cap })}
                      </b>
                    </div>
                    {atHex && (
                      <div className="row">
                        <span>{t('screen.composer.target')}</span>
                        <b>{hexLabel(atHex)}</b>
                      </div>
                    )}
                    {why && <div className="error">{why}</div>}
                    <p className="hint wheel-hint">
                      {tx(decision.kind === 'firstFire' ? 'screen.pfPanel.hintMoving' : 'screen.pfPanel.hintTarget', { label: <b>{t('screen.pf.fireAtHex')}</b> })}
                    </p>
                    <button className="pass-btn" onClick={() => { setPfShot(null); setDeclared(false); setTarget(null); setSelected(new Set()); }}>
                      {t('screen.pf.cancel')} <span aria-hidden="true">✕</span>
                    </button>
                  </div>
                );
              })()}
              {isFireDecision && !gunShot && !pfShot && (
                <div className="composer">
                  {declared ? (
                    <>
                      <div className="row">
                        <span>{t('screen.composer.firing')}</span>
                        <b>{[...selected].map((id) => pieceLabel(env, state.pieces[id])).join(', ')}</b>
                      </div>
                      <div className="row">
                        <span>{t('screen.composer.directedBy')}</span>
                        <b>{directors.length ? directors.map((d) => pieceLabel(env, state.pieces[d])).join(', ') : t('screen.composer.noLeader')}</b>
                      </div>
                    </>
                  ) : null}
                  {target && (
                    <div className="row">
                      <span>{t('screen.composer.target')}</span>
                      <b>{sprayWith ? t('screen.composer.spray', { hex: hexLabel(target), other: hexLabel(sprayWith) }) : hexLabel(target)}</b>
                    </div>
                  )}
                  {fullAsl && fireDecl && fireDecl.sw.map((w) => arcNote(env, w)).filter(Boolean).map((n) => <div key={n!} className="muted">{n}</div>)}
                  {firePreview && (
                    <div className="preview">
                      {'spray' in firePreview && firePreview.spray ? (
                        // Full ASL Spraying Fire: each Location's own numbers; one DR resolves both (ASLRB A9.5).
                        firePreview.spray.map((x) => (
                          <div key={x.loc} className="spray-loc">
                            <div className="big">
                              {tx('screen.preview.sprayLoc', { hex: hexLabel(x.loc), fp: x.fp, column: <b>{x.column ?? '—'}</b>, drm: `${x.drm >= 0 ? '+' : ''}${x.drm}` })}
                            </div>
                            <div className="muted">{[...x.notes, ...(x.residualOnly ? [t('screen.preview.residualOnly')] : [])].join(' · ')}</div>
                          </div>
                        ))
                      ) : (
                        <div className="big">
                          {tx('screen.preview.headline', { fp: firePreview.fp, column: <b>{firePreview.column ?? '—'}</b>, drm: drmHeadline('drmRange' in firePreview && firePreview.drmRange ? firePreview.drmRange : { lo: firePreview.drm, hi: firePreview.drm }) })}
                        </div>
                      )}
                      {firePreview.parts.length > 0 && <div className="muted">{firePreview.parts.join(' · ')}</div>}
                      {'leftOut' in firePreview && firePreview.leftOut?.map((l) => <div key={l} className="muted">{l}</div>)}
                      {firePreview.illegal && <div className="error">{firePreview.illegal}</div>}
                    </div>
                  )}
                  <p className="hint wheel-hint">
                    {declared ? (
                      <>{t(decision.kind === 'firstFire' ? 'screen.composer.readyMoving' : 'screen.composer.readyEnemy')}</>
                    ) : (
                      <>{tx('screen.composer.howToFire', { fire: <b>{t('screen.fireWheel.fire')}</b>, gun: <b>{t('screen.composer.fireGun')}</b> })}{decision.kind === 'firstFire' ? ` ${t('screen.composer.orPass')}` : ''}</>
                    )}
                  </p>
                </div>
              )}

              {decision.kind === 'phase' && phase === 'MPh' && !(fullAslRules && humanWaveState(env)) && (
                <div className="composer">
                  {!ms ? (
                    <p className="hint wheel-hint">
                      {tx('screen.moveComposer.start', { move: <b>{t('screen.infantryMove.move')}</b>, moveAs: <b>{t('screen.infantryMove.moveAs')}</b> })}{owner && exitHexes(env, owner)?.size ? ` ${t('screen.moveComposer.exitHint')}` : ''}
                    </p>
                  ) : ms.vehicle ? (
                    <>
                      <div className="row">
                        <span>{t('screen.moveComposer.moving')}</span>
                        <b>{pieceLabel(env, state.pieces[ms.units[0]!])}</b>
                      </div>
                      <div className="row">
                        <span>{t('screen.moveComposer.mpLeft')}</span>
                        <b>{ms.spent[ms.units[0]!]! > 0 ? t('screen.moveComposer.leftOfSpent', { left: mfLeft(ms.units[0]!), allowance: ms.allowance[ms.units[0]!] ?? '', spent: ms.spent[ms.units[0]!]! }) : t('screen.moveComposer.leftOf', { left: mfLeft(ms.units[0]!), allowance: ms.allowance[ms.units[0]!] ?? '' })}</b>
                      </div>
                      <div className="row">
                        <span>{t('screen.moveComposer.status')}</span>
                        <b>
                          {ms.vehicle.stopped ? t('screen.moveComposer.stopped') : ms.vehicle.started ? t('screen.moveComposer.started') : t('screen.moveComposer.notStarted')}
                          {ms.czAs ? ` · ${t('screen.moveComposer.dummyAs', { name: (statics.counters[ms.czAs] as { name?: string } | undefined)?.name ?? ms.czAs })}` : ` · ${state.pieces[ms.units[0]!]!.tags['ce'] ? t('screen.vehicle.ceIcon') : t('screen.vehicle.buIcon')}`}
                          {ms.hex ? ` · ${t('screen.moveComposer.vca', { spine: spineLabel(env, ms.hex, moverVca(env, state.pieces[ms.units[0]!]!)) })}` : ''}
                          {ms.hex && moverDef(env, state.pieces[ms.units[0]!]!)!.turret !== 'NT' && state.pieces[ms.units[0]!]!.tags['ca'] !== state.pieces[ms.units[0]!]!.tags['vca'] ? ` · ${t('screen.moveComposer.turret', { spine: spineLabel(env, ms.hex, Number(state.pieces[ms.units[0]!]!.tags['ca'])) })}` : ''}
                        </b>
                      </div>
                      {!ms.vehicle.stopped && owner && decision.owner === owner && mode === 'normal' && (() => {
                        const left = mfLeft(ms.units[0]!);
                        const destinations = new Map<HexId, number>();
                        for (const a of legal) {
                          const to = a['to'];
                          // Woods and buildings have their own entry costs (SK4 1.1.1; ASLRB B13.41, B23.41): the wheel offers them.
                          if (a.type !== 'move.step' || typeof to !== 'string' || a['bypass'] || a['beneath'] || a['noTb'] || vehicleEntryTerrain(env, ms, to)) continue;
                          const minimum = env.query('move.stepCost', { ms, to }, 0);
                          if (minimum + 0.5 <= left && session.check({ type: 'move.step', to, declared: minimum + 0.5 }) === null)
                            destinations.set(to, minimum);
                        }
                        return destinations.size > 0 && (
                          <VehicleEntryMp key={`${ms.units[0]}:${ms.hex ?? ms.off}:${left}`} hexLabel={hexLabel} destinations={destinations} left={left} check={session.check} enter={(step) => run(step, true)} />
                        );
                      })()}
                      {ms.vehicle.stopped && owner && decision.owner === owner && !plain(session.check({ type: 'vmove.delay', mp: 1 })) && (() => {
                        // Delay any number of MP in one go (SK4 3.3.2): quick picks, or a typed amount.
                        const left = mfLeft(ms.units[0]!);
                        const typed = Number(delayMp);
                        const ok = Number.isInteger(typed) && typed >= 1 && typed <= left;
                        const go = (mp: number) => {
                          if (!run({ type: 'vmove.delay', mp }, true)) setDelayMp('');
                        };
                        return (
                          <div className="row">
                            <span>{t('screen.moveComposer.delay')}</span>
                            <span className="mp-ctl" title={t('screen.moveComposer.delayHint')}>
                              {[1, 2, 5, 10].filter((n) => n < left).map((n) => (
                                <button key={n} onClick={() => go(n)}>{n}</button>
                              ))}
                              <button onClick={() => go(left)} title={t('screen.moveComposer.delayAllHint')}>{t('screen.moveComposer.delayAll', { left })}</button>
                              <input type="number" min={1} max={left} placeholder={t('screen.moveComposer.mp')} value={delayMp} onChange={(e) => setDelayMp(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && ok) go(typed); }} />
                              <button disabled={!ok} onClick={() => go(typed)}>{t('screen.moveComposer.go')}</button>
                            </span>
                          </div>
                        );
                      })()}
                      {mode === 'bffMg' ? (
                        <p className="hint">
                          {t('screen.moveComposer.bffMg')} <a onClick={() => { setMode('normal'); setBffMgs([]); }}>{t('screen.dialog.cancel')}</a>
                        </p>
                      ) : (
                        <p className="hint wheel-hint">
                          {ms?.vehicle?.stopped && !ms.vehicle.started && (
                            <>
                              {tx('screen.moveComposer.stoppedHint', { title: <b>{t('screen.moveComposer.stoppedTitle')}</b>, start: <b>{t('screen.vehicleMove.startAgain')}</b> })}{' '}
                            </>
                          )}
                          {t('screen.moveComposer.drive')}{' '}
                          {tx('screen.moveComposer.enterHex', { enterHex: <b>{t('screen.entryMp.enterHex')}</b> })}{' '}
                          {tx('screen.moveComposer.turn', { hull: <b>{t('screen.moveComposer.hullHandles')}</b>, turret: <b>{t('screen.moveComposer.turretHandles')}</b>, q: <b>Q</b>, e: <b>E</b>, a: <b>A</b>, d: <b>D</b> })}{' '}
                          {tx('screen.moveComposer.vehicleMenu', { stop: <b>{t('screen.moveComposer.stop')}</b>, ceBu: <b>{t('screen.moveComposer.ceBu')}</b>, bff: <b>{t('screen.moveComposer.bff')}</b>, end: <b>{t('screen.moveComposer.endTheMove')}</b> })}{' '}
                          {tx('screen.moveComposer.delayHow', { delay: <b>{t('screen.moveComposer.delay')}</b>, s: <b>S</b> })}
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="row">
                        <span>{t('screen.moveComposer.moving')}</span>
                        <b>{ms.units.map((u) => pieceLabel(env, state.pieces[u])).join(', ')}</b>
                      </div>
                      {(ms.assault || ms.doubleTime || !!ms.dtUnits?.length) && (
                        <div className="row">
                          <span>{t('screen.moveComposer.mode')}</span>
                          <b title={ms.assault ? t('screen.moveComposer.assaultHint') : t('screen.moveComposer.doubleTimeHint')}>
                            {ms.assault ? t('screen.moveComposer.assault') : ms.dtUnits?.length ? `Double Time: ${ms.dtUnits.map((u) => pieceLabel(env, state.pieces[u])).join(', ')} (+2 MF, CX)` : t('screen.moveComposer.doubleTime')}
                          </b>
                        </div>
                      )}
                      <div className="row">
                        <span>{t('screen.moveComposer.mfLeft')}</span>
                        <b>
                          {previewMs!.units.length === 1
                            ? previewMfLeft(previewMs!.units[0]!)
                            : previewMs!.units.map((u) => `${pieceLabel(env, state.pieces[u])}: ${previewMfLeft(u)}`).join(' · ')}
                          {roadBonusEarned(ms) ? ` ${t('screen.moveComposer.roadBonus')}` : ''}
                        </b>
                      </div>
                      {(() => {
                        // Smoke grenades: one attempt per unit per MPh (SK1 3.3), whatever came of it.
                        const smokers = ms.units.filter((u) => state.pieces[u] && env.query('unit.smoke', { unit: u }, 0) > 0);
                        if (!smokers.length) return null;
                        const tried = smokers.filter((u) => ms.smokeTriedBy?.includes(u));
                        const name = (u: PieceId) => pieceLabel(env, state.pieces[u]).replace(/^\S+ /, '');
                        return (
                          <div className="row">
                            <span>{t('screen.moveComposer.smoke')}</span>
                            <b>
                              {tried.length === 0
                                ? t('screen.moveComposer.smokeNotTried')
                                : tried.length === smokers.length
                                  ? t('screen.moveComposer.smokeTried')
                                  : t('screen.moveComposer.smokeTriedBy', { tried: tried.map(name).join(', '), rest: smokers.filter((u) => !tried.includes(u)).map(name).join(', ') })}
                            </b>
                          </div>
                        );
                      })()}
                      {ms.hex && isWoodsRoad(env, ms.hex) && (
                        <div className="row">
                          <span>{t('screen.moveComposer.woodsRoad')}</span>
                          <b>{ms.viaRoad ? t('screen.moveComposer.woodsRoadRoad') : t('screen.moveComposer.woodsRoadWoods')}</b>
                        </div>
                      )}
                      {ms.hex && isOrchardRoad(env, ms.hex) && (
                        <div className="row">
                          <span>{t('screen.moveComposer.orchardRoad')}</span>
                          <b>{ms.viaRoad ? t('screen.moveComposer.orchardRoadRoad') : t('screen.moveComposer.orchardRoadOrchard')}</b>
                        </div>
                      )}
                      {ms.bypass &&
                        (() => {
                          const b = ms.bypass;
                          const n = b.sides.length;
                          const cost = n > 2 ? 2 * b.base : b.base;
                          const exits = legal.filter((a) => a.type === 'move.step' && !a['bypass'] && a['to'] !== b.hex).map((a) => short(a['to'] as string));
                          const enter = env.query('move.stepCost', { ms, to: b.hex }, 0);
                          return (
                            <>
                              <div className="row bypass-row">
                                <span>{t('screen.bypassConfirm.bypass')}</span>
                                <b>
                                  {t('screen.moveComposer.bypass', { hex: short(b.hex), sides: b.sides.map((k) => `${short(b.hex)}-${short(acrossSideOf(b.hex, k))}`).join(', '), count: n, cost })}
                                </b>
                              </div>
                              <div className="row bypass-row">
                                <span>{t('screen.moveComposer.nextIn', { hex: short(b.hex) })}</span>
                                <b>
                                  {n === 1
                                    ? t('screen.moveComposer.bypass2nd')
                                    : n === 2
                                      ? t('screen.moveComposer.bypass3rd', { hex: short(b.hex), mf: 2 * b.base, base: b.base })
                                      : t('screen.moveComposer.bypassMore')}
                                </b>
                              </div>
                              <div className="row bypass-row">
                                <span>{t('screen.moveComposer.mustLeave')}</span>
                                <b>
                                  {exits.length ? t('screen.moveComposer.mustLeaveOr', { hex: short(b.hex), mf: enter, exits: exits.join(t('screen.dcHover.or')) }) : t('screen.moveComposer.mustLeaveEnter', { hex: short(b.hex), mf: enter })}
                                </b>
                              </div>
                            </>
                          );
                        })()}
                      {stuck && (
                        <div className="stuck">
                          <span className="muted">
                            {t('screen.moveComposer.stuck', { units: stuck.spent.map((u) => pieceLabel(env, state.pieces[u])).join(', '), count: stuck.spent.length })}
                          </span>
                          <button onClick={() => run({ type: 'move.stopUnits', units: stuck.spent })}>
                            {t('screen.moveComposer.leaveStuck', { rest: stuck.rest.map((u) => pieceLabel(env, state.pieces[u])).join(', '), count: stuck.spent.length })}
                          </button>
                        </div>
                      )}
                      {(() => {
                        // Leaving the map: one button per unit that may step off here; on an exit hex it may not, why.
                        const exits = legal.filter((a) => a.type === 'move.exit' && ms.units.includes(a['unit'] as string));
                        if (exits.length)
                          return (
                            <div className="row">
                              <span>{t('screen.vehicleMove.exit')}</span>
                              <span className="mp-ctl">
                                {exits.map((a) => (
                                  <button key={a['unit'] as string} onClick={() => run(a)} title={t('screen.moveComposer.exitUnitHint')}>
                                    {pieceLabel(env, state.pieces[a['unit'] as string])}
                                  </button>
                                ))}
                              </span>
                            </div>
                          );
                        const err = ms.hex && owner && exitHexes(env, owner)?.has(ms.hex) ? plain(session.check({ type: 'move.exit', unit: ms.units[0]! })) : null;
                        return err ? (
                          <div className="row">
                            <span>{t('screen.vehicleMove.exit')}</span>
                            <span className="muted">{err}</span>
                          </div>
                        ) : null;
                      })()}
                      {ms.manhandle ? (
                        <p className="hint wheel-hint">
                          {tx('screen.moveComposer.manhandle', { gun: <b>{pieceLabel(env, state.pieces[ms.manhandle.gun])}</b>, m: gunDef(env, state.pieces[ms.manhandle.gun]!)?.m ?? '', end: <b>{t('screen.moveComposer.endItsMove')}</b> })}
                          {(() => {
                            // Full ASL: the DRM every push of this stack takes whatever the hex (Labor, B24.8; CX, A4.51), and the roadblock's.
                            if (!ms.hex) return null;
                            const standing = env
                              .explain('manhandle.drm', { gun: ms.manhandle!.gun, units: ms.units, from: ms.hex, to: ms.hex, cost: 0 }, 0)
                              .trace.filter((t) => !t.suppressedBy && t.label && /^asl\.manhandle\.(labor|cx)$/.test(t.id))
                              .map((t) => t.label!);
                            const roadblock = fullAslRules ? ` ${t('screen.moveComposer.pushRoadblock')}` : '';
                            return standing.length || roadblock ? <> {t('screen.moveComposer.everyPush', { drms: standing.length ? standing.join(', ') : t('screen.moveComposer.noLaborCx') })}{roadblock}</> : null;
                          })()}
                        </p>
                      ) : mode === 'dash' ? (
                        dashTo ? (
                          <p className="hint wheel-hint">{t('screen.moveComposer.dashTo', { hex: hexLabel(dashTo) })}</p>
                        ) : (
                          <p className="hint wheel-hint">{t('screen.moveComposer.dash')}</p>
                        )
                      ) : mode === 'normal' ? (
                        <p className="hint wheel-hint">{owner && exitHexes(env, owner)?.size ? t('screen.moveComposer.clickExit') : t('screen.moveComposer.click')} {tx(ms.units.length > 1 ? 'screen.moveComposer.menuLeave' : 'screen.moveComposer.menu', { end: <b>{t('screen.moveComposer.endItsMove')}</b> })}</p>
                      ) : mode === 'smoke' ? (
                        (() => {
                          const name = (u: PieceId) => pieceLabel(env, state.pieces[u]).replace(/^\S+ /, '');
                          const next = smokeThrower();
                          const others = smokeThrowers();
                          const cost = smokePlan.some((x) => x.target !== ms.hex) ? 2 : 1;
                          return (
                            <div className="hint smoke-plan">
                              {smokePlan.length > 0 && (
                                <p>
                                  Throwing together, {cost} MF for the whole stack:{' '}
                                  {smokePlan.map((x, i) => (
                                    <span key={x.unit}>
                                      {i ? ' · ' : ''}
                                      {name(x.unit)} → {hexLabel(x.target)}
                                    </span>
                                  ))}
                                  . The defender may fire at the stack once all are rolled.
                                </p>
                              )}
                              {next && (
                                <p>
                                  Click the Smoke target hex (amber) for{' '}
                                  {others.length > 1 ? (
                                    <select value={next} onChange={(e) => setSmokeNext(e.target.value)}>
                                      {others.map((u) => (
                                        <option key={u} value={u}>
                                          {name(u)} (Smoke {env.query('unit.smoke', { unit: u }, 0)})
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <b>{name(next)}</b>
                                  )}
                                  : 1 MF in this hex, 2 MF next to it, for the whole stack.
                                  {smokePlan.length === 0 && others.length > 1 ? ' Other units may then throw for the same MF (ASLRB A4.2).' : ''}
                                  {' '}A hex the grenades cannot reach says why; Esc or Cancel goes back to moving.
                                </p>
                              )}
                              <p>
                                {smokePlan.length > 0 && (
                                  <>
                                    <button type="button" onClick={() => throwSmoke(smokePlan)}>
                                      Throw
                                    </button>{' '}
                                  </>
                                )}
                                <a onClick={() => setMode('normal')}>{t('screen.dialog.cancel')}</a>
                              </p>
                            </div>
                          );
                        })()
                      ) : (
                        <p className="hint">
                          {t('screen.moveComposer.dcTarget')} <a onClick={() => setMode('normal')}>{t('screen.dialog.cancel')}</a>
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}

              {decision.kind === 'phase' && phase === 'RPh' && (
                <div className="composer">
                  <p className="hint wheel-hint">{t('screen.rallyComposer.hint')}</p>
                  <ul className="rally-list">
                    {/* A Commissar's rallies are owed, not optional (ASLRB A25.221, A25.222). */}
                    {fullAslRules && commissarDutyLines(env, decision.owner).map((line, i) => <li key={`c${i}`}>{line}</li>)}
                    {legal
                      .filter((a) => a.type === 'rally.selfRally' || a.type === 'rally.rally')
                      .filter((a) => !fullAslRules || !commissarOwes(env, decision.owner, a['unit'] as string))
                      .map((a, i) => (
                        <li key={i}>
                          {a.type === 'rally.selfRally'
                            ? t('screen.rallyComposer.selfRally', { unit: rallyName(a['unit'] as string, true) })
                            : t('screen.rallyComposer.rally', { leader: pieceLabel(env, state.pieces[a['leader'] as string]), unit: rallyName(a['unit'] as string, true) })}
                        </li>
                      ))}
                  </ul>
                </div>
              )}

              {decision.kind === 'phase' && phase === 'RtPh' && (
                <div className="composer">
                  {routing ? (
                    <>
                      <div className="row">
                        <span>{t('screen.routComposer.routing')}</span>
                        <b>{[routing.unit, ...routing.escort].map((u) => pieceLabel(env, state.pieces[u])).join(', ')}</b>
                      </div>
                      <div className="row">
                        <span>{t('screen.moveComposer.mfLeft')}</span>
                        <b>{routMfLeft(env, routing.unit)}</b>
                      </div>
                      <div className="stuck">
                        <span className="muted">
                          {routChoosing
                            ? t('screen.routComposer.refigured')
                            : canStopRout
                            ? t('screen.routComposer.mayStop')
                            : !routing.sheltered
                              ? t(NO_SHELTER)
                              : routStopWhy
                                ? t('screen.routComposer.stopWhy', { why: routStopWhy })
                                : routEndNames
                                  ? t('screen.routComposer.notReachedEnds', { ends: routEndNames })
                                  : t('screen.routComposer.notReached')}
                        </span>
                        {canStopRout && <button onClick={() => run({ type: 'rout.stop', unit: routing.unit })}>{t('screen.routComposer.stopHere')}</button>}
                        {legal.some((x) => x.type === 'rout.endHere' && x['unit'] === routing.unit) && (
                          <button title={t('screen.routComposer.endHereHint')} onClick={() => run({ type: 'rout.endHere', unit: routing.unit })}>
                            {t('screen.routComposer.endHere')}
                          </button>
                        )}
                      </div>
                    </>
                  ) : routChoosing ? (
                    <p className="hint wheel-hint">
                      {t('screen.routComposer.designate')}
                    </p>
                  ) : routShown && !routShown.ends ? (
                    <p className="hint wheel-hint">{t(NO_SHELTER)}</p>
                  ) : (
                    <p className="hint wheel-hint">
                      {tx('screen.routComposer.hint', { must: <b className="must">{t('screen.routComposer.mustRout')}</b> })}
                      {[...selected].filter((id) => routs.some((r) => r.unit === id && !r.done) && defOf(env, state.pieces[id]!).kind !== 'leader').length > 1 && (
                        <> {tx('screen.routComposer.oneAtATime', { title: <b>{t('screen.routComposer.oneAtATimeTitle')}</b> })}</>
                      )}
                    </p>
                  )}
                  <ul className="rout-list">
                    {routs.map((r) => (
                      <li key={r.unit} className={`${r.done || r.cannot ? 'done' : r.must ? 'must' : ''} ${selected.has(r.unit) ? 'sel' : ''}`} title={r.cannot ? ROUT_BAR_TEXT[r.cannot] : (!r.done && routWaitHint(env, r.unit)) || undefined}>
                        <button className="link" onClick={() => { setSelected(new Set([r.unit])); setSelectedHex(hexOfId(state, r.unit) as HexId); }} disabled={r.done}>
                          {pieceLabel(env, state.pieces[r.unit])} <span className="muted">({hexLabel(hexOfId(state, r.unit) ?? '')})</span>
                        </button>
                        <span className="rout-status">
                          {r.done ? t('screen.routComposer.done') : routing?.unit === r.unit ? t('screen.routComposer.notOver') : r.must && r.reason ? t('screen.routComposer.mustRoutReason', { reason: routReason(r.reason) }) : r.cannot ? (r.cannot === 'noDm' ? t('screen.routComposer.staysNoDm') : t('screen.routComposer.staysMelee')) : t('screen.routComposer.mayRout')}
                        </span>
                        {!r.done && !routing && selected.has(r.unit) && routEscorts(env, r.unit).length > 0 && (
                          <span className="escorts">
                            {routEscorts(env, r.unit).map((l) => (
                              <label key={l} className="check" title={t('screen.routComposer.escortHint')}>
                                <input type="checkbox" checked={selected.has(l)} onChange={() => togglePiece(l)} /> {t('screen.routComposer.goesAlong', { leader: pieceLabel(env, state.pieces[l]) })}
                              </label>
                            ))}
                          </span>
                        )}
                      </li>
                    ))}
                    {routs.length === 0 && <li className="muted">{t('screen.routComposer.noBroken')}</li>}
                  </ul>
                  {!routing && legal.some((a) => a.type === 'rout.step' && a['lowCrawl'] && (selected.size === 0 || selected.has(a['unit'] as string))) && (
                    <label className="check" title={t('screen.routComposer.lowCrawlHint')}>
                      <input type="checkbox" checked={lowCrawl} onChange={() => setLowCrawl(!lowCrawl)} /> {t('screen.routComposer.lowCrawl')}
                      {lowCrawl && <span className="muted"> {t('screen.routComposer.lowCrawlOn')}</span>}
                    </label>
                  )}
                </div>
              )}

              {decision.kind === 'phase' && phase === 'APh' && (
                <p className="hint wheel-hint">{tx('screen.advanceComposer.hint', { label: <b>{t('screen.advanceWheel.advance')}</b> })}</p>
              )}

              {decision.kind === 'ccHex' && (
                <p className="hint wheel-hint">
                  {tx('screen.ccComposer.hex', { label: <b>{t('screen.ccWheel.begin')}</b>, hexes: legal.filter((a) => a['hex']).map((a) => hexLabel(a['hex'] as string)).join(', ') })}
                </p>
              )}

              {decision.kind === 'ccAnnounce' && (
                <p className="hint wheel-hint">
                  {t('screen.ccComposer.announce', { hex: hexLabel(String(decision.data?.['hex'] ?? '')) })}
                </p>
              )}

              {decision.kind === 'ccWithdraw' && (
                <p className="hint wheel-hint">
                  {decision.data?.['reason'] === 'infiltration' ? t('screen.ccComposer.withdrawInfiltration') : t('screen.ccComposer.withdraw')}
                </p>
              )}

              {decision.kind === 'ccArrange' && (
                <p className="hint wheel-hint">
                  {t('screen.ccComposer.arrange', { hex: hexLabel(String(decision.data?.['hex'] ?? '')) })}
                </p>
              )}

              {decision.kind === 'ccDeclare' && (
                <p className="hint wheel-hint">
                  {ccStateOf(env)?.mph ? tx('screen.ccComposer.declareOvr', { title: <b>{t('screen.ccComposer.ovrTitle')}</b> }) : t('screen.ccComposer.declare')}
                  {pillboxCcNote() && <> {pillboxCcNote()}</>}
                </p>
              )}

              {decision.kind === 'phase' && (
                <p className="hint end-hint">
                  {endBlocked ? <span className="must">{endBlocked}</span> : tx('screen.endHint.press', { label: <b>{phase === 'RPh' || phase === 'RtPh' ? t('screen.phase.done') : t('screen.phase.end')}</b> })}
                </p>
              )}
            </section>
          )
        )}

        <Reinforcements env={env} viewer={session.mySide ?? null} sideName={sideName} />
        {secretFortList && (
          <details className="panel small fortified-list" open>
            <summary>
              {secretFortList.locations
                ? tx('screen.fortList.locations', { side: <b className={`nat nat-${secretFortList.side}`}>{sideName(secretFortList.side)}</b>, count: secretFortList.locations.length })
                : tx('screen.fortList.buildings', { side: <b className={`nat nat-${secretFortList.side}`}>{sideName(secretFortList.side)}</b>, count: secretFortList.buildings.length })}{' '}
              <span className="muted">{fortOpen ? t('screen.fortList.ssr') : t('screen.fortList.secret')}</span>
            </summary>
            <ul>
              {secretFortList.locations
                ? secretFortList.locations.map((loc) => (
                    <li key={loc}>
                      {fortLocLabel(loc)}{!fortOpen && <span className="muted">{` · ${(secretFortList.revealedLocs ?? []).includes(loc) ? t('screen.fortList.revealed') : t('screen.fortList.hidden')}`}</span>}
                    </li>
                  ))
                : secretFortList.buildings.map((b) => (
                    <li key={b}>
                      {t('screen.fortList.building', { building: buildingLabel(b) })}{!fortOpen && <span className="muted">{` · ${secretFortList.revealed.includes(b) ? t('screen.fortList.revealed') : t('screen.fortList.hidden')}`}</span>}
                    </li>
                  ))}
            </ul>
          </details>
        )}

        {connection && caves && viewer === caves.side && (
          <ConnectionBox
            units={Object.values(shown.pieces).filter((p) => p.loc.kind === 'hex' && p.loc.hex === connection && !isWeaponDef(defOf(env, p))).map((p) => ({ id: p.id, label: pieceLabel(shownEnv, p) }))}
            selected={selectedHex === connection}
            onSelect={() => { setSelectedHex(connection); setSelected(new Set()); }}
            actions={[
              ...(placing && picked && !isSw(picked) ? [{ label: t('screen.connection.setUpHere', { unit: pieceLabel(env, state.pieces[picked]) }), run: () => place(picked, connection) }] : []),
              ...connectionActions(),
            ]}
          />
        )}
        <StackInspector
          env={shownEnv}
          lastSeen={lastSeen}
          hex={selectedHex ?? hoverHex}
          selected={selected}
          onToggle={togglePiece}
          actingSide={owner}
          swWithHolder={!isFireDecision}
          fortified={fortifiedLocs}
        />

        <section
          className="panel log"
          ref={attachLog}
          onScroll={(e) => {
            const el = e.currentTarget;
            logPinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
          }}
        >
          <h3>{t('screen.log.title')}</h3>
          <LogSections sections={sections} sideName={sideName} losReview={losReview} onLosReview={setLosReview} />
        </section>
      </aside>
    </div>
  );
}

function hexOfId(state: { pieces: Record<string, Piece> }, id: string) {
  const p = state.pieces[id];
  return p?.loc.kind === 'hex' ? p.loc.hex : '';
}

function decisionTitle(kind: string, phase: string, fortifyOpen = false, endingMove = false, fortifyByLoc = false, appear: 'all' | 'some' | 'none' = 'none') {
  switch (kind) {
    case 'firstFire':
      return endingMove ? t('screen.decisionTitle.firstFireEnding') : t('screen.decisionTitle.firstFire');
    case 'rofResidual':
      return t('screen.decisionTitle.rofResidual');
    case 'concealRtPh':
      return t('screen.decisionTitle.concealRtph');
    case 'motionFacing':
      return t('screen.decisionTitle.motionFacing');
    case 'setup':
      return t('screen.decisionTitle.setup');
    case 'offboardSetup':
      // Units that appear on map hexes (ASLRB A2.51) are set up on the map, not offboard.
      return appear === 'all' ? t('screen.decisionTitle.appearAll') : appear === 'some' ? t('screen.decisionTitle.appearSome') : t('screen.decisionTitle.offboard');
    case 'fortify':
      if (fortifyByLoc) return fortifyOpen ? t('screen.decisionTitle.fortifyLocs') : t('screen.decisionTitle.fortifyLocsSecret');
      return fortifyOpen ? t('screen.decisionTitle.fortifyBuilding') : t('screen.decisionTitle.fortifyBuildingsSecret');
    case BREACH_SIDE_DECISION:
      return t('screen.decisionTitle.breach');
    case WIRE_DROP_DECISION:
      return t('screen.decisionTitle.wire');
    case CZ_OVR_DECISION:
      return t('screen.decisionTitle.czOvr');
    case OVR_EVADE:
      return t('screen.decisionTitle.ovrEvade');
    case OVR_PLACE:
      return t('screen.decisionTitle.ovrPlace');
    case SEWER_LOST_DECISION:
      return 'Lost in Sewer: choose destination (B8.41)';
    case SNIPER_PLACE_DECISION:
      return t('screen.decisionTitle.sniperPlace');
    case SNIPER_REPOSITION_DECISION:
      return t('screen.decisionTitle.sniperReposition');
    case SNIPER_CHOICE_DECISION:
      return t('screen.decisionTitle.sniperChoice');
    case MANDATORY_TPBF:
      return t('screen.decisionTitle.tpbf');
    case FIRE_LANE_ORDER_DECISION:
      return 'Fire Lanes: which attacks next? (A9.222)';
    case BLAZE_ESCAPE_DECISION:
      return t('screen.decisionTitle.blaze');
    case VOL_BREAK_DECISION:
      return t('screen.decisionTitle.volBreak');
    case 'scatterPlan':
      return t('screen.decisionTitle.scatterPlan');
    case 'scatterRoll':
      return t('screen.decisionTitle.scatterRoll');
    case 'entryGroups':
      return t('screen.decisionTitle.entryGroups');
    case 'entryTurns':
      return t('screen.decisionTitle.entryTurns');
    case 'secretLength':
      return t('screen.decisionTitle.secretLength');
    case 'entryStretch':
      return t('screen.decisionTitle.entryStretch');
    case 'ccHex':
      return t('screen.decisionTitle.ccHex');
    case 'acqChoice':
      return t('screen.decisionTitle.acq');
    case 'ccAnnounce':
      return t('screen.decisionTitle.ccAnnounce');
    case 'ccWithdraw':
      return t('screen.decisionTitle.ccWithdraw');
    case 'ccArrange':
      return t('screen.decisionTitle.ccArrange');
    case 'ccDeclare':
      return t('screen.decisionTitle.ccDeclare');
    case 'asl.surrender':
      return t('screen.decisionTitle.surrender');
    case 'asl.hobHarden':
      return t('screen.decisionTitle.hobHarden');
    case 'asl.integrityRegain':
      return t('screen.decisionTitle.integrity');
    case 'asl.berserkKeep':
      return t('screen.decisionTitle.berserkKeep');
    case 'asl.captureChoice':
      return t('screen.decisionTitle.capture');
    case 'asl.escape':
      return t('screen.decisionTitle.escape');
    case 'asl.guardChoice':
      return t('screen.decisionTitle.guard');
    case 'asl.rearmChoice':
      return t('screen.decisionTitle.rearm');
    default:
      return PHASE_NAME[phase] ?? phase;
  }
}


/** "2 on Turn 2, 4 on Turn 3, 6 on Turn 4": the circled entry numbers a provisional force rolls against. */
function provisionalChart(env: QueryEnv, p: Piece): string | null {
  const force = (env.statics as Statics).scenario.forces[p.tags['force'] as number];
  const prov = force?.setup.kind === 'enter' ? force.setup.provisional : undefined;
  if (!prov || typeof prov === 'string' || !('drAtMost' in prov)) return null;
  return Object.entries(prov.drAtMost)
    .map(([turn, dr]) => t('screen.reinf.drOnTurn', { dr, turn }))
    .join(', ');
}

/** The multiple of the turn a provisional force's entry dr must be under ("less than twice the turn", LMA7 SSR 4). */
function provisionalTimes(env: QueryEnv, p: Piece): number | null {
  const force = (env.statics as Statics).scenario.forces[p.tags['force'] as number];
  const prov = force?.setup.kind === 'enter' ? force.setup.provisional : undefined;
  return prov && typeof prov !== 'string' && 'drBelowTurnTimes' in prov ? prov.drBelowTurnTimes : null;
}

/** Reinforcements still to come (not yet set up offboard, nor exited), by side, turn and edge. */
function Reinforcements({ env, sideName, viewer }: { env: QueryEnv; sideName(s?: string): string; viewer: SideId | null }) {
  const due = Object.values(env.state.pieces)
    .filter((p) => p.loc.kind === 'offboard' && !p.loc.hex && !hasLeftMap(p) && p.tags['entryTurn'] !== undefined)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  // Groups whose turn and edge are a secret (SSR) are only counted, by side.
  const waiting = due.filter((p) => isVisibleTo(env, p, viewer));
  const secret = new Map<string, number>();
  for (const p of due) if (!waiting.includes(p) && !isWeaponDef(defOf(env, p))) secret.set(p.side, (secret.get(p.side) ?? 0) + 1);
  // Reinforcements a dr has still to count out (SSR): shown as a range until the roll.
  const variable = pendingVariableReinforcements(env);
  // An order of battle a chart roll still has to count out (SSR): shown as ranges until the roll.
  const chart = forceChartResult(env) ? null : forceChartParams(env);
  const chartForce = chart ? (env.statics as Statics).scenario.forces.find((f) => f.id === chart.force) : undefined;
  const counters = (env.statics as Statics).counters;
  if (waiting.length === 0 && variable.length === 0 && !chart && secret.size === 0) return null;
  // Groups whose entry turn a dr has still to decide (SSR) are listed apart, the turn unknown.
  const ordered = entryOrderDrPending(env);
  const orderRule = ordered.length ? entryOrderDrParams(env) : null;
  const forceIdOf = (p: Piece) => (env.statics as Statics).scenario.forces[p.tags['force'] as number]?.id;
  const groups = new Map<string, Piece[]>();
  for (const p of waiting) {
    const pending = ordered.includes(forceIdOf(p) ?? '');
    // A unit that appears on map hexes (ASLRB A2.51) has no edge: its hexes stand in for one, marked '@'.
    const where = p.tags['appearHexes'] !== undefined ? `@${p.tags['appearHexes']}` : p.tags['entryEdge'];
    const k = `${pending ? 'dr' : p.tags['entryTurn']}|${p.side}|${where}${pending ? `|${p.tags['force']}` : ''}`;
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  return (
    <section className="panel reinforcements">
      <h3>{t('screen.reinf.title')}</h3>
      {[...groups].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, list]) => {
        const [turn, side, edge] = k.split('|');
        const counts = new Map<string, number>();
        for (const p of list) counts.set(pieceLabel(env, p), (counts.get(pieceLabel(env, p)) ?? 0) + 1);
        // Provisional reinforcements wait on a Rally Phase dr (SK1 3.1 a) rather than a fixed turn.
        const roll = list[0]!.tags['entryRoll'];
        const provisional = (roll === 'drBelowTurn' || roll === 'drAtMost' || roll === 'drBelowTurnTimes') && turn === '0';
        const orderTurns = turn === 'dr' && orderRule ? [...new Set(orderRule.outcomes.map((o) => o.turns[forceIdOf(list[0]!) ?? ''] ?? 0))].sort((a, b) => a - b) : null;
        // Due only when a special rule brings it in (LMA5 SSR 4's replacement leader).
        const bySsr = roll === 'ssr' && turn === '0';
        const from = list[0]!.tags['entryFrom'];
        const chart = roll === 'drAtMost' ? provisionalChart(env, list[0]!) : null;
        const times = roll === 'drBelowTurnTimes' ? provisionalTimes(env, list[0]!) : null;
        // Waiting on an event of play (SSR): the turn after the side's first fire attack.
        const afterFire = entryAfterFireParams(env);
        const waitsOnFire = !provisional && turn === '0' && !!afterFire && (env.statics as Statics).scenario.forces[list[0]!.tags['force'] as number]?.id === afterFire.force;
        return (
          <div key={k} className="small row">
            <span
              className="when"
              title={
                bySsr
                  ? t('screen.reinf.bySsrHint')
                  : orderTurns
                    ? t('screen.reinf.orderHint', { rule: orderRule?.rule ?? t('screen.setupHide.ssr') })
                    : provisional
                      ? chart
                        ? t('screen.reinf.chartDrHint', { chart })
                        : times
                          ? t('screen.reinf.timesHint', { from: String(from), times })
                          : t('screen.reinf.turnHint', { from: String(from) })
                      : waitsOnFire
                        ? t('screen.reinf.afterFireHint', { rule: afterFire!.rule ?? t('screen.setupHide.ssr'), side: sideName(afterFire!.firedBy) })
                        : undefined
              }
            >
              {bySsr ? t('screen.setupHide.ssr') : orderTurns ? t('screen.reinf.turnDr', { turn: orderTurns.join('/') }) : provisional ? t('screen.reinf.fromDr', { from: String(from) }) : waitsOnFire ? t('screen.reinf.afterFire') : t('screen.reinf.turn', { turn: turn ?? '' })}
            </span>
            <span>
              <b className={`nat nat-${side}`}>{sideName(side)}</b> · {edge!.startsWith('@') ? appearWords(edge!.slice(1)) : edgeWords(edge!) === 'any' ? t('screen.reinf.anyEdge') : t('screen.reinf.edge', { edge: edgeWords(edge!) })}:{' '}
              <span className="muted">{[...counts].map(([l, n]) => (n > 1 ? `${n}× ${l}` : l)).join(', ')}</span>
            </span>
          </div>
        );
      })}
      {[...secret].map(([side, n]) => (
        <div key={`secret-${side}`} className="small row">
          <span className="when" title={t('screen.reinf.secretHint')}>?</span>
          <span>
            <b className={`nat nat-${side}`}>{sideName(side)}</b> · <span className="muted">{t((env.statics as Statics).scenario.ssr.some((r) => r.module === 'secret-entry-turns') ? 'screen.reinf.secretTurn' : 'screen.reinf.secretTurnPlace', { count: n })}</span>
          </span>
        </div>
      ))}
      {chart && (
        <div className="small row">
          <span className="when" title={chart.chart ? t('screen.reinf.chartHint', { rule: chart.rule ?? t('screen.setupHide.ssr'), chart: chart.chart, side: sideName(chart.afterSetupOf) }) : t('screen.reinf.chartHintAny', { rule: chart.rule ?? t('screen.setupHide.ssr'), side: sideName(chart.afterSetupOf) })}>
            {chartForce?.setup.kind === 'enter' ? t('screen.reinf.turnDr', { turn: chartForce.setup.turn }) : t('screen.reinf.dr')}
          </span>
          <span>
            <b className={`nat nat-${chart.side}`}>{sideName(chart.side)}</b> · {chartForce?.setup.kind === 'enter' ? t('screen.reinf.edge', { edge: EDGE_NAME[chartForce.setup.edge] ?? chartForce.setup.edge }) : t('screen.reinf.setup')}:{' '}
            <span className="muted">
              {chart.defs
                .map((d, i) => {
                  const n = chart.rows.map((r) => r.counts[i] ?? 0);
                  const lo = Math.min(...n);
                  const hi = Math.max(...n);
                  return `${lo === hi ? lo : `${lo}–${hi}`}× ${counters[d] ? defLabel(counters[d]!) : d}`;
                })
                .join(', ')}{' '}
              ({chart.rule ?? t('screen.setupHide.ssr')}: {chart.chart ?? t('screen.reinf.chart')})
            </span>
          </span>
        </div>
      )}
      {variable.map((v) => {
        const d = counters[v.def];
        return (
          <div key={`v${v.turn}`} className="small row">
            <span className="when" title={t('screen.reinf.variableHint', { rule: v.rule, chart: chartLabel(v.table) })}>
              {t('screen.reinf.turnDr', { turn: v.turn })}
            </span>
            <span>
              <b className={`nat nat-${v.side}`}>{sideName(v.side)}</b> · {v.edge ? t('screen.reinf.edge', { edge: EDGE_NAME[v.edge] ?? v.edge }) : t('screen.reinf.enter')}:{' '}
              <span className="muted">
                {v.min === v.max ? v.min : `${v.min}–${v.max}`}× {d ? defLabel(d) : v.def} ({v.rule}: {chartLabel(v.table)})
              </span>
            </span>
          </div>
        );
      })}
    </section>
  );
}

/**
 * The setup restrictions that apply to the units being placed (from the scenario data).
 * When the tray already shows each group's own rule, only the general stacking note remains.
 */
function SetupRules({ env, todo, rulesShownInTray, anchors = [] }: { env: QueryEnv; todo: Piece[]; rulesShownInTray: boolean; anchors?: { anchor: HexId; range: number; counts: { label: string; need: number; have: number }[] }[] }) {
  const hexLabel = hexNamer(env);
  const sc = (env.statics as Statics).scenario;
  const forces = [...new Set(todo.map((p) => p.tags['force'] as number))].map((i) => sc.forces[i]!);
  const lines = rulesShownInTray ? [] : forces.map((f) => setupRule(f, sc));
  return (
    <ul className="setup-rules small">
      {[...new Set(lines)].map((l) => (
        <li key={l}>{l}</li>
      ))}
      {/* Deployment hexes with minimums by each (LMA9 SSR 1), counted as the counters go down. */}
      {anchors.map((a) => {
        const met = a.counts.every((c) => c.have >= c.need);
        return (
          <li key={a.anchor} className={met ? '' : 'warn'}>
            {met ? '✓' : '⚑'} {t('screen.setupRules.within', { range: a.range, hex: hexLabel(a.anchor), counts: a.counts.map((c) => `${c.label} ${c.have}/${c.need}`).join(', ') })}
          </li>
        );
      })}
      <li className="muted">
        {sc.ruleset === 'full-asl' ? t('screen.setupRules.stackingAsl') : t('screen.setupRules.stacking')}
      </li>
    </ul>
  );
}
