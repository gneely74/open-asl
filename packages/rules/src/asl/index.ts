import type { RuleModule } from '@asl/engine';
import { aslBypassModule } from './bypass';
import { aslFreshIdModule } from './freshId';
import { aslCommissarModule } from './commissar';
import { aslHumanWaveModule } from './humanWave';
import { aslNationalityModule } from './nationality';
import { aslFieldPromotionModule } from './fieldPromotion';
import { aslFireModule } from './fire';
import { aslFortifiedModule } from './fortified';
import { aslFortificationsModule } from './fortifications';
import { aslEntrenchmentsModule } from './entrenchments';
import { aslLaborModule } from './labor';
import { aslLeaderCreationModule } from './leaderCreation';
import { aslLevelsModule } from './levels';
import { aslLocationsModule } from './locations';
import { aslLosModule } from './los';
import { aslRandomSelectionModule } from './randomSelection';
import { aslRubbleModule } from './rubble';
import { aslSnapShotModule } from './snapShot';
import { aslSwRepairModule } from './swRepair';
import { aslTerrainModule } from './terrain';
import { aslTpbfModule } from './tpbf';
import { aslWindModule } from './wind';
import { aslWireModule } from './wire';
import { aslWallAdvantageModule } from './wallAdvantage';
import { aslRoadblocksModule } from './roadblocks';
import { aslClearanceModule } from './clearance';
import { aslVoluntaryRoutModule } from './voluntaryRout';
import { aslMinesModule } from './mines';
import { aslPillboxesModule } from './pillboxes';
import { aslHullDownModule } from './hullDown';
import { aslHullDownChoiceModule } from './hullDownChoice';
import { aslManhandleModule } from './manhandle';
import { aslDeployModule } from './deploy';
import { aslMinimumMoveModule } from './minimumMove';
import { aslDoubleTimeModule } from './doubleTime';
import { aslAfphLimitsModule } from './afphLimits';
import { aslDashModule } from './dash';
import { aslInfantryOvrModule } from './infantryOvr';
import { aslOverstackingModule } from './overstacking';
import { aslAdvanceDifficultModule } from './advanceDifficult';
import { aslOpportunityFireModule } from './opportunityFire';
import { aslFollowUpModule } from './followUp';
import { aslSprayingFireModule } from './sprayingFire';
import { aslMgDirectionModule } from './mgDirection';
import { aslMgVehiclesModule } from './mgVehicles';
import { aslSwSelfDestructionModule } from './swSelfDestruction';
import { aslDismantledModule } from './dismantled';
import { aslFieldOfFireModule } from './fieldOfFire';
import { aslFireLanesModule } from './fireLanes';
import { aslCoweringModule } from './cowering';
import { aslFpfModule } from './fpf';
import { aslEncirclementModule } from './encirclement';
import { aslLeaderLossModule } from './leaderLoss';
import { aslDesperationMoraleModule } from './desperationMorale';
import { aslDisruptionModule } from './disruption';
import { aslVolBreakModule } from './volBreak';
import { aslPrisonersModule } from './prisoners';
import { aslSurrenderModule } from './surrender';
import { aslCaptureModule } from './capture';
import { aslGuardsModule } from './guards';
import { aslEscapeModule } from './escape';
import { aslFanaticModule } from './fanatic';
import { aslAmmoShortageModule } from './ammoShortage';
import { setupDeployModule } from '../sk1/setupDeploy';
import { aslStealthModule } from './stealth';
import { aslCloseCombatModule } from './closeCombat';
import { aslWithdrawalModule } from './withdrawal';
import { aslStreetFightingModule } from './streetFighting';
import { aslHeatOfBattleModule } from './heatOfBattle';
import { aslHeroesModule } from './heroes';
import { aslBerserkModule } from './berserk';
import { aslChargeModule } from './charge';
import { aslWoundsModule } from './wounds';
import { aslSniperModule } from './sniper';
import { aslSniperTargetModule } from './sniperTarget';
import { aslSniperResolveModule } from './sniperResolve';
import { aslSniperCheckModule } from './sniperCheck';
import { aslDrNeededModule } from './drNeeded';
import { aslSewersModule } from './sewers';
import { aslWpModule } from './wp';
import { aslNationalitiesModule } from './nationalities';
import { aslAccountingModule } from './accounting';
import { aslDepressionsModule } from './depressions';
import { aslBridgesModule } from './bridges';
import { aslTerrainPackModule } from './terrainPack';
import { aslRooftopsModule } from './rooftops';
import { aslFactoriesModule } from './factories';
import { aslTunnelsAndStreetsModule } from './tunnelsAndStreets';
import { aslOrdnanceFullModule } from './ordnanceFull';
import { aslSpecialAmmoModule } from './specialAmmo';
import { aslMortarsAndGunsModule } from './mortarsAndGuns';
import { aslObaModule } from './oba';
import { aslVbmModule } from './vbm';
import { aslMotionAttemptModule } from './motionAttempt';
import { aslEsbAndBogModule } from './esbAndBog';
import { aslOverrunModule } from './overrun';
import { aslReactionFireModule } from './reactionFire';
import { aslGunDuelModule } from './gunDuel';
import { aslCrewSurvivalModule } from './crewSurvival';
import { aslArmoredAssaultModule } from './armoredAssault';
import { aslPrcModule } from './prc';
import { aslPlatoonMoveModule } from './platoonMove';
import { aslCavalryModule } from './cavalry';
import { aslCapturedEquipmentModule } from './capturedEquipment';
import { aslNationalityExtrasModule } from './nationalityExtras';
import { aslVictoryAccountingModule } from './victoryAccounting';
import { aslWaterObstaclesModule } from './waterObstacles';
import { aslRoadsAndCliffsModule } from './roadsAndCliffs';
import { aslUrbanSpecialtyModule } from './urbanAndSpecialtyTerrain';
import { aslObaAdvancedModule } from './obaAdvanced';
import { aslOrdnanceAdvancedModule } from './ordnanceAdvanced';
import { aslLatwRclModule } from './latwAndRcl';
import { aslAfvSpecialSystemsModule } from './afvSpecialSystems';
import { aslVehicleCombatExtrasModule } from './vehicleCombatExtras';
import { aslSpecialtyVehiclesModule } from './specialtyVehicles';
import { aslNightModule } from './night';
import { aslWeatherMiscEModule } from './weatherAndMiscE';
import { aslAirSupportModule } from './airSupport';
import { aslAirborneBoatsModule } from './airborneAndBoats';
import { aslLogisticsBarrageModule } from './logisticsAndBarrage';
import { aslDesertTerrainModule } from './desertTerrain';
import { aslDesertClimateModule } from './desertClimate';
import { aslPtoNationalitiesModule } from './ptoNationalities';
import { aslPtoTerrainModule } from './ptoTerrain';
import { aslCavesDozersModule } from './cavesAndDozers';
import { aslSeaborneAssaultModule } from './seaborneAssault';
import { aslVictoryModule } from './victory';
import { aslEscortModule } from './escort';
import { aslControlArmedModule } from './controlArmed';
import { aslSmcGunsModule } from './smcGuns';

export { BYPASS_CZ, aslBypassModule, bypassable, bypassCorners, plan as bypassPlan, type BypassCzFn } from './bypass';
export { aslFieldPromotionModule } from './fieldPromotion';
export { aslEntrenchmentsModule, ENTRENCH_EXT, entrenchedVehiclesAt, isEntrenchedVehicle, ENTRENCH_KINDS, beneathIllegal, connectedTrenches, entrenchDirectorIllegal, entrenchDrm, entrenchHexIllegal, entrenchLabor, entrenchIllegal, entrenchUnitIllegal, entrenchedAt, entrenchers, entrenchmentKnownTo, entrenchmentMf, entrenchmentMoveIllegal, entrenchmentName, entrenchmentRoom, isEntrenched, stackEntrenchment, type EntKind, type EntrenchAction, type EntrenchAttempt, type EntrenchmentMoveAction } from './entrenchments';
export { aslLaborModule, isTi, laborLoc, tiIllegal, tiUnits } from './labor';
export { aslFireModule, BLAZE_ESCAPE_DECISION, FIRE_EXT, FIRE_PROC, blazeAt, blazeLocations, blazeSmokeLevels, inBlazeSmoke, burnable, clearanceDrm, clearers, directlyAttached, escapeDestinations, extinguishIllegal, fireAt, fireLocations, fireNumbers, fireState, fireView, flamesAt, forfeitControl, isAblaze, kindleIllegal, kindlers, kindlingDrm, laborTag, parseLabor, placeBlaze, placeFlame, removeFlames, spreadDrm, spreadTargets, type BlazeRecord, type FireLoc, type FireSource, type FlameRecord, type KindleAction, type KindleAttempt, type KindleMolFn, type TryFlameFn, type TryFlameOpts } from './fire';
export { aslRubbleModule, RUBBLE_EXT, fallingRubble, isBuildingLoc, isRubbled, rubbleAt, rubbleLocation, rubbleState, rubbleView, rubbledHeights, rubbleClearable, tbThrough, trailBreaks, trailBreaksAt, TB_EXT, type RubbleRecord } from './rubble';
export { aslWindModule, EC_DRM, EC_EXT, EC_NAME, WIND_EXT, WIND_NAME, applyChange, downwind, ecDrm, ecForDr, ecMonthDrm, ecState, gustDir, gustSmoke, hexsideForDr, windAt, windDirectionDrm, windOf, windOffset, type EcState, type WindState, type WindForce as AslWindForce } from './wind';
export { aslFortifiedModule, BREACH_SIDE_DECISION, breachIllegal, breachedToward, breaches, breachesKnownTo, fortifiedPossibleTo, shownUnfortified, fortifiedEntryBarred, fortifiedView, heldBySquad, lofSides, type Breach } from './fortified';
export { FORTIFICATIONS_MODULE, FORT_EXT, concealmentTerrainAt, counterTerrainIllegal, defaultFortPlacement, entrenchmentAt, fortArea, beltHexes, beltsIllegal, fortCounters, fortHiddenAt, fortKindName, fortLocationsKnownTo, fortPlaceIllegal, fortPools, fortSetupIllegal, fortState, fortificationView, fortificationsAt, aslFortificationsModule, fortificationsModule, fortificationsParams, hipIllegal, isPillboxLoc, minefieldAt, pillboxAt, pillboxCaHexsides, pillboxGray, pillboxKnownTo, pillboxLoc, removeFortification, revealFortification, roadblockExtension, roadblockExtensionAt, roadblocks, seenByEnemy, shownCounter, wireAt, type FortKind, type FortPlaceAction, type FortPlacement, type FortRecord, type FortState, type FortificationsParams, type MineBelt, type MineFactors, type PillboxFactors } from './fortifications';
export { aslLeaderCreationModule } from './leaderCreation';
export { aslLevelsModule, interiorBuildingHex } from './levels';
export { aslLocationsModule } from './locations';
export { aslLosModule } from './los';
export { aslRandomSelectionModule } from './randomSelection';
export { aslSnapShotModule, snapCorners, snapSide, snapWhyNot, SNAP } from './snapShot';
export { aslSwRepairModule } from './swRepair';
export { aslTerrainModule } from './terrain';
export { MANDATORY_TPBF, aslTpbfModule, mandatoryTpbfDecl, mandatoryTpbfDue, mandatoryTpbfIllegal, mandatoryTpbfOf, openMandatoryTpbf, type MandatoryTpbfAction } from './tpbf';
export { OVR_EVADE, OVR_FAILED, OVR_PLACE, aslInfantryOvrModule, ovrIllegal, ovrNtcDrm, ovrTarget, slipAwayHexes, slipAwayIllegal, type OvrNtcEvent, type OvrPlaceAction, type OvrSlipAction, type OvrStayAction } from './infantryOvr';
export { aslWallAdvantageModule, WA_CONTEST, forfeitWa, waUnseenAcross, type WaContestFn, WA_TAG, WA_RPH_DECISION, acrossObstacle, hasWa, hasWaOver, mandatoryWa, waClaimIllegal, waDeniers, waForfeitIllegal, waIneligible, waUnits, wallSidesOf, type WaAction } from './wallAdvantage';
export { aslClearanceModule, CLEARANCE_EXT, CLEARANCE_RULE, clearanceSideFor, defaultTbHexsides, clearanceCandidates, clearanceIllegal, clearanceLaborKey, clearanceSide, clearanceTargets, clearanceTasks, clearanceUnitIllegal, pendingTasksAt, taskDrm, type ClearanceDeclare, type ClearanceKind, type ClearanceTask } from './clearance';
export { aslRoadblocksModule, roadblockBetween, roadblockBlocksEnemyLos, roadblockObstacles, wallTemDelta, entrenchedWallBlock, heRoadblocks, roadblockLineCrosses, roadblockThDrm, vehicleWallTem } from './roadblocks';
export { aslVoluntaryRoutModule } from './voluntaryRout';
export { BOOBY_TRAPS_MODULE, boobyTrapCheck, boobyTrapParams, boobyTrapTriggered, boobyTrapsAt, boobyTrapsModule, type BoobyTrapParams } from './boobyTraps';
export { aslMinesModule, AERIAL_AF, MINES_LAST_EXT, MINES_ROUT_EXT, lastMineAttacks, type MineLast, REMOVAL_EXT, aerialAf, buildingHexside, knownMinefieldThreat, mineAttack, mineExitExempt, mineStepChoices, mineStepIllegal, mineVehicle, minefieldKnownTo, onBoard as mineOnBoard, openAtMines, removeMinesIllegal, revealMines, type MineAttackEvent, type MineBy, type MineVehicleEvent, type MineWay, type RemoveMinesAction, type RoutEndHereAction } from './mines';
export { PARTIAL_EXT, TRAIL_BREAKS_MODULE, trailBreaksSsrModule, type TrailBreaksParams, mineClearable, mineTbThrough, partialTbs, partialTbsAt, type PartialTb } from './mineTb';
export { PB_DC_FROM, arcSpine, aslPillboxesModule, caOfSpine, bunkerMove, bunkerTrenches, contentsKnownTo, dcDm, eliminatePillbox, enemyInside, enemyOutside, firedThroughCa, inPillbox, inPillboxCa, naThroughNca, pillboxAdjacentFor, pillboxCaVertices, pillboxCapacity, pillboxCcUnits, pillboxEntryIllegal, pillboxExitIllegal, pillboxHidden, pillboxKnownToSide, pillboxMf, pillboxOf, pillboxOrdnanceDm, pillboxUnitIllegal, possiblePillbox } from './pillboxes';
export { PILLBOX_TERRAIN } from './pillboxTerrain';
export { HD_CHOICE_EXT, aslHullDownModule, bmgHullDownIllegal, hdHitLocation, hullDownLabel, hullDownTo, hullDownToFirer, hullDownToLoc, shotHullDown, type HdChoiceState, type HullDown } from './hullDown';
export { aslManhandleModule, manhandleLabor } from './manhandle';
export { ASL_DEPLOY_MODULE, DEPLOYED_AT, actedIllegal, aslDeployModule, defaultDeploySplit, deployIncapable, deployLeaders, recombineIllegal as aslRecombineIllegal, rphDeployIllegal as aslRphDeployIllegal, squadDefIncapable, squadOf, type AslDeployAction, type AslDeployEvent, type AslRecombineAction, type AslRecombinedEvent } from './deploy';
export { HD_CHOICE_DECISION, aslHullDownChoiceModule, hdQuestion, type HdChooseAction, type HdQuestion } from './hullDownChoice';
export { MINIMUM_EVENT, aslMinimumMoveModule, minimumMoveIllegal, minimumMovers, noMfSpent } from './minimumMove';
export { aslDoubleTimeModule, lateDoubleTimeIllegal, type LateDoubleTimeAction } from './doubleTime';
export { MF_HELD, aslAfphLimitsModule } from './afphLimits';
export { DASH_EVENT, aslDashModule, dashAt, dashGeometryIllegal, dashHalves, dashIllegal, dashOptions, dashQualifiesFor, dashShot, roadSidesOf, type DashAction } from './dash';
export { aslAdvanceDifficultModule } from './advanceDifficult';
export { aslFollowUpModule } from './followUp';
export { SQUAD_SPRAY_RANGE, aslSprayingFireModule, sprayIllegal, sprayOptions, sprayPairIllegal, sprayPartners, unitSprayIllegal, weaponSprayIllegal } from './sprayingFire';
export { OPP_EVENT, OPP_TAG, aslOpportunityFireModule, inEnemyView as oppInEnemyView, isOpportunityFirer, oppCandidates, oppIllegal, type OppAction, type OppEvent } from './opportunityFire';
export { aslMgDirectionModule } from './mgDirection';
export { FIRE_LANE_DECISION, FIRE_LANE_EXT, FIRE_LANE_ORDER_DECISION, aslFireLanesModule, computeLane, fireLanes, laneGrains, laneHindrances, laneIllegal, lanePlacements, laneState, mgLaneIllegal, type FireLane, type FireLaneOrderAction, type FireLanePlaceAction, type LaneOrder, type FireLaneSnapAction, type LaneGrain, type LaneLoc, type LaneState, type PendingLane, type SnapOffer } from './fireLanes';
export { MG_CA_TAG, aslFieldOfFireModule, arcsFor, fieldOfFireIllegal, fieldOfFireWeapon, inMgCa, mgCaOf, type MgCa } from './fieldOfFire';
export { DM_EVENT, DM_TAG, aslDismantledModule, dmCandidates, dmCapable, dmConvertIllegal, dmPp, type DmAction } from './dismantled';
export { SW_MALFED, SW_MALFUNCTION_EVENT, aslSwSelfDestructionModule, malfunctionCandidates, selfDestructIllegal, weaponsHandled, type SwMalfunctionAction } from './swSelfDestruction';
export { WRECK_BURNING_EVENT, WRECK_BURNING_TAG, aslMgVehiclesModule } from './mgVehicles';
export { STRAY_HIT_EVENT, aslOverstackingModule, attackPenalty, firerPenalty, overstackBy, overstackEntryMf, stackingEquivalents, targetPenalty, type StrayHitEvent } from './overstacking';
export { DC_ENCIRCLED, ENCIRCLED_EVENT, ENCIRCLE_ENDED_EVENT, ENCIRCLE_SHOWN_EVENT, ENC_CHAIN_EXT, ENC_EXT, aslEncirclementModule, encircleChain, encircledLoc, encirclementState, encircles, entryDir, entryName, isEncircled, pathDown, type ChainEntry, type EncircleChain, type EncircleEndedEvent, type EncircledEvent, type EncircledLoc, type EncirclementState, type EntryDir } from './encirclement';
export { aslFpfModule, fpfCapabilityIllegal, usableMgIfe } from './fpf';
export { aslLeaderLossModule } from './leaderLoss';
export { HUMAN_WAVE, HW_MF, HW_MF_WOUNDED, HW_RANGE_TAG, HW_TAG, aslHumanWaveModule, humanWaveState, hwCandidates, hwChoice, hwDeclareIllegal, hwForwardSide, hwGrainHexes, hwGrainRange, hwGrains, hwOptions, hwPending, hwStepIllegal, hwTargetsIn, hwTpbfDue, hwTpbfPossible, hwUnitIllegal, hwWindowIllegal, hwWindowState, hwWindowsPending, isHwActive, isHwUnit, parseGrain, type HumanWaveAction, type HumanWaveState, type HwChoice, type HwDeclaration, type HwOption, type HwOptionKind } from './humanWave';
export { ANZAC, ANZAC_MODULE, EARLY_WAR_DOCTRINE_MODULE, ELITE_FORMATION_MODULE, EWD_AFV_FIRST, GURKHA, GURKHA_HTH, GURKHA_HTH_EVENT, GURKHA_MODULE, HTH_MARKER, LATE_WAR_SS_MODULE, allItalianOb, aslNationalityModule, earlyWarDoctrine, eliteFormationOf, ewdAfvIllegal, ewdAfvsWaiting, gurkhaCommando, gurkhaHth, gurkhaHthIllegal, infantryMoved, isAnzac, isAssaultEngineer, isGreen, isGurkha, isItalianNonElite, isRussianSide, isSsUnit, isVolksgrenadier, lateWarSs, minorNationOf, minorVsItalians, opposesRussians, ssAssaultFire, type EliteFormationParams, type GurkhaHthEvent, type NationalitySsrParams, type TroopSsrParams } from './nationality';
export { COMMISSAR_MUST_RALLY, COMMISSAR_SUBSTITUTES, aslCommissarModule, commissarCandidates, commissarDateOk, commissarDue, commissarMustRally, commissarSetupIllegal, commissarSubIllegal, isCommissar, isCommissarCounter, presidingCommissar, type CommissarSetupAction } from './commissar';
export { aslDesperationMoraleModule } from './desperationMorale';
export { AMMO_SHORTAGE_EVENT, AMMO_SHORTAGE_MODULE, NO_LANE_SHORTAGE, aslAmmoShortageModule, ammoShortage, type AmmoShortageEvent, type AmmoShortageParams } from './ammoShortage';
export { FANATIC, FANATIC_MODULE, aslFanaticModule, fanaticBySsr, isFanatic, type FanaticParams } from './fanatic';
export { VB_BLAZE, VB_FAILURE_TO_ROUT, VB_SURRENDER, VB_MELEE, VB_NO_BROKEN_SIDE, VB_NO_ENEMY, VOL_BREAK_DECISION, VOL_BREAK_EVENT, VOL_BREAK_EXT, aslVolBreakModule, normalRange, volBreakEnabler, volBreakIllegal, volBreakStep, volBreakers, type VolBreakAction, type VolBreakEvent, type VolBreakState } from './volBreak';
export { DISRUPTED, DISRUPTED_EVENT, DISRUPTED_NO_LOW_CRAWL, DISRUPTED_NO_SELF_RALLY, DISRUPTED_ROUT, ELR_SPLIT_EVENT, NOT_DISRUPTED_EVENT, aslDisruptionModule, aslElr, massacreBonus, withMassacre, disruptedMayRout, isDisrupted, underlined, type DisruptedEvent, type ElrSplitEvent, type NotDisruptedEvent } from './disruption';
export * from './prisoners';
export * from './surrender';
export * from './capture';
export * from './guards';
export * from './flamethrower';
export * from './molotov';
export * from './molotovAfv';
export * from './dcSet';
export * from './dcPosition';
export * from './dcThrown';
export * from './dcDetonate';
export * from './escape';
export { LOW_CRAWL_ENEMY_LOCATION, aslRoutModule, isArmed, openGroundBy } from './rout';
export { COWER_EVENT, aslCoweringModule, cowerCandidates, cowerExempt, type CowerMarkedEvent } from './cowering';
export { LAX, LAX_MODULE, STEALTHY, STEALTHY_MODULE, aslStealthModule, isLax, isStealthy, type StealthParams } from './stealth';
export { aslCloseCombatModule, ambushLeadership, ccHoldings, ccSwLoss, coveringUnits, escortDrm, soloMustAnnounce, withdrawalDrm, type CcSwLossEvent } from './closeCombat';
export { ASL_CC, CC_ANNOUNCE, CC_WITHDRAW, announceIllegal, announceOptions, aslCcState, aslWithdrawalModule, candidateDestinations, endCandidates, engagedInMelee, isSoloAnnounced, isWithdrawing, keepOptions, refusedWithdrawals, withdrawCandidates, withdrawDestinations, withdrawIllegal, withdrawalIneligible, type AnnounceOption, type AslCcState, type CcAnnouncedEvent, type CcAnnouncement, type CcPending, type CcWithdrewEvent, type WithdrawCandidate, type WithdrawReason } from './withdrawal';
export * from './heatOfBattle';
export * from './heroes';
export * from './berserk';
export * from './charge';
export * from './wp';
export {
  NAT_SSR,
  NAT_TAG,
  aslNationalitiesModule,
  battleHardeningOverride,
  earlyWarDoctrineActive,
  isAirborne,
  isAlliedMinor,
  isCombatEngineer,
  isItalian,
  isLateWarSs,
  isNonEliteItalian,
  isPre1941WithoutSmg,
  isSs,
  nationalityYear,
  type ForkNationalitySsrParams,
} from './nationalities';
export * from './accounting';
export * from './depressions';
export * from './bridges';
export * from './terrainPack';
export * from './rooftops';
export * from './factories';
export * from './tunnelsAndStreets';
export * from './ordnanceFull';
export * from './specialAmmo';
export * from './mortarsAndGuns';
export * from './oba';
export * from './vbm';
export * from './motionAttempt';
export * from './esbAndBog';
export { OVR_EXT, aslOverrunModule, ovrDrm, ovrFp, ovrIllegal as vehicleOvrIllegal, ovrMpCost, ovrState, type OvrAction, type OvrPending, type OvrRecord, type OvrState } from './overrun';
export * from './reactionFire';
export * from './gunDuel';
export { ABANDONED_TAG, CREW_SURVIVAL_EXT, aslCrewSurvivalModule, abandonIllegal as abandonAfvIllegal, crewDefFor, crewSurvivalNumber, isAbandoned, recrewIllegal, scuttleIllegal, type AbandonAfvAction, type RecrewAfvAction, type ScuttleAfvAction } from './crewSurvival';
export * from './armoredAssault';
export * from './prc';
export * from './platoonMove';
export * from './cavalry';
export * from './capturedEquipment';
export { NATIONALITY_EXTRAS_EXT, NAT_EXTRA_SSR, NAT_EXTRA_TAG, aslNationalityExtrasModule, finnishCapabilities, isAxisMinor, isEritrean, isFinnish, isFreeFrench, isFrench, isPartisan, italianCapabilities, minorNationalityCapabilities, nationalityIsStealthy, nationalitySelfRallyDrm, partisanCapabilities, type FinnishCapabilities, type ItalianCapabilities, type MinorNationalityCapabilities, type NationalityExtrasSsrParams, type PartisanCapabilities } from './nationalityExtras';
export * from './victoryAccounting';
export * from './waterObstacles';
export * from './roadsAndCliffs';
export * from './urbanAndSpecialtyTerrain';
export * from './obaAdvanced';
export { DELIBERATE_IMMOB_MAX_RANGE, DELIBERATE_IMMOB_TH_DRM, ORDNANCE_ADVANCED_EXT, aslOrdnanceAdvancedModule, canisterConeHexes, canisterIllegal, criticalHitEffect, deliberateImmobIllegal, deliberateImmobThDrm, gunshieldTem as advancedGunshieldTem, isCriticalHit, isDudRoll, ovrPreventionIllegal, type CanisterEvent, type CriticalHitEffect, type CriticalHitTargetKind, type OrdnanceAdvancedState } from './ordnanceAdvanced';
export * from './latwAndRcl';
export * from './afvSpecialSystems';
export * from './vehicleCombatExtras';
export * from './specialtyVehicles';
export * from './night';
export * from './weatherAndMiscE';
export * from './airSupport';
export * from './airborneAndBoats';
export * from './logisticsAndBarrage';
export * from './desertTerrain';
export * from './desertClimate';
export * from './ptoNationalities';
export * from './ptoTerrain';
export * from './cavesAndDozers';
export * from './seaborneAssault';
export * from './sewers';
export * from './fullView';
export * from './wounds';
export * from './sniper';
export * from './sniperTarget';
export * from './sniperResolve';
export * from './sniperCheck';
export * from './sniperTiming';
export * from './drNeeded';
export * from './integrity';
export * from './victory';
export * from './escort';
export * from './controlArmed';
export * from './smcGuns';
export * from './controlView';
export * from './concealment';
export { HIDDEN_ACTS, HIDDEN_LOSSES, aslHipFullModule, comeOutIllegal, comeOutUnits, gunHipIllegal, type ComeOutAction } from './hipFull';
export { aslCz58Module, movesAsIllegal, type CzMovesAsAction } from './cz58';
export * from './search';
export * from './mopUp';
export * from './czWindow';
export { aslFreshIdModule, freshId, freshNumber } from './freshId';
export * from './inspection';
export { STREET_FROM, aslStreetFightingModule, streetBuildings, streetFromOf, streetReactionIllegal, streetReactors } from './streetFighting';
export { aslWireModule, WIRE_DROP_DECISION, WIRE_EXT, WIRE_LAST_EXT, lastWireExit, onWire, ownHiddenWire, removeWire, setWirePos, stackWire, wireExitIllegal, wireKnownTo, type RoutWireAction, type WireDropAction, type WireExitAction, type WireExitResult, type WireRoll } from './wire';

/**
 * Full ASL (the ASL Rulebook, Chapter A first) on top of the Starter Kit modules.
 *
 * Both rulesets live on one code base. The SK rules are a less detailed version of the same rules,
 * so a full ASL game installs every SK module and then these, which extend, suppress or replace
 * the SK contributions: `r.contribute` adds a DRM, MF or FP term, `r.suppress` switches an SK
 * contribution off by id, a `ReplacementDef` replaces an event, and new procedures and actions are
 * added the same way. Nothing is duplicated.
 *
 * A fix that applies to both rulebooks (the SK text agrees with ASL or is silent) goes into the
 * shared SK module, citing both (`// SK4 5.3; ASLRB A18.11`). Only where the SK text explicitly
 * differs does the ASL reading go into a module here. Where SK legality is hard-coded, the step
 * that needs to change it first turns that spot into a query whose default is the SK answer.
 *
 * One module per topic; `packages/rules/docs/asl-chapter-a.md` tracks which rule is where.
 */
import { aslRoutModule } from './rout';
import { aslControlViewModule } from './controlView';
import { aslInspectionModule } from './inspection';
import { aslFlamethrowerModule } from './flamethrower';
import { aslMolotovModule } from './molotov';
import { aslMolotovAfvModule } from './molotovAfv';
import { aslDcSetModule } from './dcSet';
import { aslDcPositionModule } from './dcPosition';
import { aslDcThrownModule } from './dcThrown';
import { aslDcDetonateModule } from './dcDetonate';
import { aslConcealmentModule, aslCzDetectModule } from './concealment';
import { aslSearchModule } from './search';
import { aslMopUpModule } from './mopUp';
import { aslHipFullModule } from './hipFull';
import { aslCz58Module } from './cz58';
import { czWindowModule } from './czWindow';
import { concealmentModule } from '../sk4/concealment';

/**
 * Concealment in full ASL (A12): the Starter Kit's module with the full ASL one over it. A full ASL ruleset installs them
 * after the core (`rulesetFor`); a test of another rule may leave them out.
 */
export const aslConcealmentModules: RuleModule[] = [concealmentModule, czWindowModule, aslConcealmentModule, aslSearchModule, aslMopUpModule, aslHipFullModule, aslCz58Module];

export const aslCoreModules: RuleModule[] = [aslFreshIdModule, aslLocationsModule, aslLevelsModule, aslLosModule, aslRandomSelectionModule, aslFieldPromotionModule, aslLeaderCreationModule, aslSwRepairModule, aslTerrainModule, aslBypassModule, aslSnapShotModule, aslTpbfModule, aslFortifiedModule, aslWindModule, aslLaborModule, aslFireModule, aslRubbleModule, aslFortificationsModule, aslEntrenchmentsModule, aslWireModule, aslWallAdvantageModule, aslRoadblocksModule, aslClearanceModule, aslVoluntaryRoutModule, aslCzDetectModule, aslMinesModule, aslPillboxesModule, aslHullDownModule, aslHullDownChoiceModule, aslManhandleModule, setupDeployModule, aslDeployModule, aslMinimumMoveModule, aslDoubleTimeModule, aslAfphLimitsModule, aslDashModule, aslInfantryOvrModule, aslOverstackingModule, aslAdvanceDifficultModule, aslOpportunityFireModule, aslFollowUpModule, aslSprayingFireModule, aslMgDirectionModule, aslMgVehiclesModule, aslSwSelfDestructionModule, aslDismantledModule, aslFieldOfFireModule, aslFireLanesModule, aslCoweringModule, aslFpfModule, aslEncirclementModule, aslLeaderLossModule, aslDesperationMoraleModule, aslDisruptionModule, aslPrisonersModule, aslSurrenderModule, aslVolBreakModule, aslRoutModule, aslFanaticModule, aslAmmoShortageModule, aslStealthModule, aslCloseCombatModule, aslWithdrawalModule, aslStreetFightingModule, aslCaptureModule, aslGuardsModule, aslEscapeModule, aslHeatOfBattleModule, aslHeroesModule, aslBerserkModule, aslChargeModule, aslHumanWaveModule, aslCommissarModule, aslSewersModule, aslWpModule, aslNationalityModule, aslNationalitiesModule, aslAccountingModule, aslDepressionsModule, aslBridgesModule, aslTerrainPackModule, aslRooftopsModule, aslFactoriesModule, aslTunnelsAndStreetsModule, aslOrdnanceFullModule, aslSpecialAmmoModule, aslMortarsAndGunsModule, aslObaModule, aslVbmModule, aslMotionAttemptModule, aslEsbAndBogModule, aslOverrunModule, aslReactionFireModule, aslGunDuelModule, aslCrewSurvivalModule, aslArmoredAssaultModule, aslPrcModule, aslPlatoonMoveModule, aslCavalryModule, aslCapturedEquipmentModule, aslNationalityExtrasModule, aslVictoryAccountingModule, aslWaterObstaclesModule, aslRoadsAndCliffsModule, aslUrbanSpecialtyModule, aslObaAdvancedModule, aslOrdnanceAdvancedModule, aslLatwRclModule, aslAfvSpecialSystemsModule, aslVehicleCombatExtrasModule, aslSpecialtyVehiclesModule, aslNightModule, aslWeatherMiscEModule, aslAirSupportModule, aslAirborneBoatsModule, aslLogisticsBarrageModule, aslDesertTerrainModule, aslDesertClimateModule, aslPtoNationalitiesModule, aslPtoTerrainModule, aslCavesDozersModule, aslSeaborneAssaultModule, aslWoundsModule, aslSniperModule, aslSniperTargetModule, aslSniperResolveModule, aslSniperCheckModule, aslDrNeededModule, aslControlViewModule, aslInspectionModule, aslFlamethrowerModule, aslMolotovAfvModule, aslMolotovModule, aslDcPositionModule, aslDcThrownModule, aslDcSetModule, aslDcDetonateModule, aslVictoryModule, aslEscortModule, aslControlArmedModule, aslSmcGunsModule];
