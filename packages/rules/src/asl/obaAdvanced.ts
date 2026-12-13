import {
  cubeNeighbors,
  type Action,
  type Cube,
  type Ctx,
  type HexId,
  type PieceId,
  type QueryEnv,
  type RuleModule,
  type SideId,
} from '@asl/engine';
import { locId, locKey, type LocId } from '../common/location';
import { byId, statics } from '../common/pieces';
import { PHASE_DECISION, askPhaseOwner } from '../common/turn';
import { FP, iftColumn, type ApplyResultFn, type FireAttackCtx } from '../sk1/fire';
import { phaseOwner } from '../sk1/firePhases';
import { P as MP, type FlushFn } from '../sk1/morale';
import { northIndex } from '../sk1/scatterSetup';
import { isGoodOrder, mmc, smc } from '../sk1/status';
import { type LosTrace } from '../sk1/terrain';
import { levelOf } from '../sk2/elevation';
import { blastHexes, obaConfig, obaParams, obaState, type ObaState } from './oba';

/*
 * Full ASL Advanced Offboard Artillery (ASLRB C1.22–C1.23, C1.63, C1.72, C1.9).
 *
 * - **Radio / Field Phone Repair (C1.22–C1.23, A9.72):** During the friendly RPh, a malfunctioning
 *   OBA radio/field phone gets at most one repair dr per RPh (`oba.repairRadio`). A dr ≤ 1 repairs
 *   it (clearing `malfunctioned` on the OBA module); a dr of 6 permanently disables/eliminates it.
 * - **Offboard Observers (C1.63):** Configured at a specified board-edge hex and elevation level
 *   (even if the hex lacks that level). LOS is traced from that point with normal hindrances; Radio
 *   Contact/Maintenance is automatic (never malfunctions), the Observer cannot be attacked, and
 *   Final Accuracy dr is ≤ 1 (except Pre-Registered Fire).
 * - **Harassing Fire Blast Template (C1.72):** Center hex plus all onboard hexes within 2 hexes
 *   (up to 19 hexes), resolved at reduced FP and +1 DRM.
 * - **Rocket OBA (C1.9):** No Spotting Round is placed and no Accuracy dr is made; Error scatter
 *   (1–6 hexes, halved FRU on Pre-Registered Hex) is automatic, affecting a 7-hex blast area with
 *   full HE FP (and possible rubble/flame on an Original 2). Battery is depleted after 1–2 missions.
 */

export const OBA_ADVANCED_EXT = 'asl.obaAdvanced';

export interface OffboardObserverConfig {
  /** On-board hex (typically on a board edge) from which the Offboard Observer traces LOS (C1.63). */
  hex: HexId;
  /** Effective elevation level for LOS (even if the hex has no such level; C1.63). */
  level: number;
  /** Optional board edge indicator ('N' | 'S' | 'E' | 'W'). */
  boardEdge?: 'N' | 'S' | 'E' | 'W';
  /** Optional OBA module ID controlled by this Offboard Observer. */
  moduleId?: string;
}

export interface OffboardObserverLosResult {
  clear: boolean;
  hindrance: number;
  blockedBy?: string;
  /** Effective elevation level from which LOS was traced (C1.63). */
  effectiveLevel: number;
  /** C1.63: Offboard Observer never suffers radio malfunction; Contact/Maintenance are automatic. */
  autoContact: true;
  /** C1.63: Offboard Observer is not physically in the hex and cannot be attacked. */
  immuneToAttack: true;
  /** C1.63: Offboard Observer Final Accuracy dr is always ≤ 1 (exc. Pre-Registered Fire). */
  accuracyNeed: 1;
}

export interface ObaAdvancedState {
  /** RPh stamp (`${turn}:${attacker}:RPh`) of last radio repair attempt per moduleId (1/RPh). */
  repairTriedStamp: Record<string, string>;
  /** OBA moduleIds whose radio/phone was permanently disabled on a repair dr of 6 (A9.72, C1.22). */
  disabledRadios: string[];
  /** Number of Rocket OBA fire missions fired per moduleId (C1.9). */
  rocketMissionsUsed: Record<string, number>;
  /** Optional Offboard Observer configurations keyed by moduleId (C1.63). */
  offboardObservers?: Record<string, OffboardObserverConfig>;
}

export type RadioRepairAction = Action & {
  type: 'oba.repairRadio';
  moduleId: string;
};

export interface RadioRepairEvent {
  moduleId: string;
  side: SideId;
  dr: number;
  repaired: boolean;
  disabled: boolean;
}

export type RocketObaFireAction = Action & {
  type: 'oba.rocketFire';
  moduleId: string;
  centerHex: HexId;
  /** Maximum missions for this Rocket OBA battery before depletion (default 1 per C1.9; SSR may allow 2). */
  maxMissions?: number;
};

export interface RocketObaEvent {
  moduleId: string;
  side: SideId;
  targetHex: HexId;
  scatterDir: number;
  scatterDist: number;
  impactHex?: HexId;
  blastHexes: HexId[];
  fp: number;
  missionsUsed: number;
  depleted: boolean;
  rubbleHexes: HexId[];
  flameHexes: HexId[];
}

const NO_LOS: LosTrace = { clear: true, hindrance: 0, parts: [] };

const rphStamp = (env: QueryEnv): string => `${env.state.turn}:${env.state.attacker}:RPh`;

const isObaPhase = (env: QueryEnv, side: SideId): boolean =>
  (env.state.phase === 'PFPh' || env.state.phase === 'DFPh') && phaseOwner(env) === side;

function stepCube(env: QueryEnv, from: Cube, dir: number, n: number): Cube {
  const normDir = (((dir - 1) % 6) + 6) % 6;
  const idx = (northIndex(env) + normDir) % 6;
  let cur = from;
  for (let i = 0; i < n; i++) cur = cubeNeighbors(cur)[idx]!;
  return cur;
}

function hexAtCube(env: QueryEnv, c: Cube): HexId | null {
  for (const h of statics(env).map.hexes()) {
    if (h.cube.q === c.q && h.cube.r === c.r) return h.id;
  }
  return null;
}

// ---------------------------------------------------------------- Pure Helpers

/** Read the runtime Advanced OBA extension state (with empty defaults). */
export function obaAdvancedState(env: QueryEnv): ObaAdvancedState {
  const existing = env.state.ext[OBA_ADVANCED_EXT] as ObaAdvancedState | undefined;
  return (
    existing ?? {
      repairTriedStamp: {},
      disabledRadios: [],
      rocketMissionsUsed: {},
    }
  );
}

/**
 * Why `side` cannot attempt Radio/Field Phone Repair for `moduleId` right now, or null (ASLRB A9.72, C1.22–C1.23).
 * Allowed only in the RPh, on a malfunctioning radio/field phone, at most once per RPh.
 */
export function radioRepairIllegal(env: QueryEnv, moduleId: string, side: SideId): string | null {
  if (env.state.phase !== 'RPh') {
    return 'Radio/Field Phone repair may only be attempted during the Rally Phase (ASLRB A9.72, C1.22)';
  }
  const dec = env.state.decisions[env.state.decisions.length - 1];
  const activeRphSide = (dec?.data?.['side'] as SideId | undefined) ?? dec?.owner;
  if (activeRphSide && activeRphSide !== side) {
    return 'Not your Rally Phase segment (ASLRB A9.72)';
  }
  const cfg = obaConfig(env, moduleId);
  if (!cfg) return `Unknown OBA module "${moduleId}"`;
  if (cfg.side !== side) return 'OBA module belongs to the other side';

  const adv = obaAdvancedState(env);
  if (adv.offboardObservers?.[moduleId]) {
    return 'Offboard Observer has no radio to repair (ASLRB C1.63)';
  }
  if (adv.disabledRadios.includes(moduleId)) {
    return 'Radio/Field Phone is permanently disabled (ASLRB A9.72, C1.22)';
  }

  const st = obaState(env, moduleId);
  if (st.cancelled) return 'OBA module is permanently cancelled (ASLRB C1.21)';
  if (!st.malfunctioned) return 'Radio/Field Phone is not malfunctioned (ASLRB C1.22)';

  if (adv.repairTriedStamp[moduleId] === rphStamp(env)) {
    return 'Radio/Field Phone repair was already attempted this Rally Phase (ASLRB A9.72, C1.22)';
  }

  if (st.observer) {
    const obs = env.state.pieces[st.observer];
    if (!obs || obs.side !== side || obs.loc.kind !== 'hex' || !isGoodOrder(env, obs)) {
      return 'Observer must be Good Order to attempt radio repair (ASLRB A9.72, C1.22)';
    }
  }
  return null;
}

/**
 * Trace LOS from an Offboard Observer at its configured board-edge hex & elevation level (ASLRB C1.63).
 * Offboard Observers never suffer radio malfunction (automatic Contact/Maintenance), cannot be attacked,
 * and require a Final Accuracy dr ≤ 1 (exc. Pre-Registered Fire).
 */
export function offboardObserverLos(
  env: QueryEnv,
  obsConfig: OffboardObserverConfig,
  targetHex: HexId,
): OffboardObserverLosResult {
  const map = statics(env).map;
  const baseLevel = levelOf(env, obsConfig.hex);
  const effectiveLevel = Math.max(baseLevel, obsConfig.level);

  if (!map.hex(obsConfig.hex) || !map.hex(targetHex)) {
    return {
      clear: false,
      hindrance: 0,
      blockedBy: 'Hex is not on the map',
      effectiveLevel,
      autoContact: true,
      immuneToAttack: true,
      accuracyNeed: 1,
    };
  }

  const relLevel = Math.max(0, effectiveLevel - baseLevel);
  const fromLoc: LocId = locId(obsConfig.hex, relLevel);
  const trace = env.query('los.trace', { from: fromLoc, to: targetHex }, NO_LOS);

  return {
    clear: trace.clear,
    hindrance: trace.hindrance,
    ...(trace.blockedBy ? { blockedBy: trace.blockedBy } : {}),
    effectiveLevel,
    autoContact: true,
    immuneToAttack: true,
    accuracyNeed: 1,
  };
}

/**
 * Harassing Fire Blast Area (ASLRB C1.72): `centerHex` plus all onboard hexes within 2 hexes
 * (up to a 19-hex radius-2 template, resolved at reduced FP and +1 DRM).
 */
export function harassingFireHexes(env: QueryEnv, centerHex: HexId): HexId[] {
  const map = statics(env).map;
  if (!map.hex(centerHex)) return [];
  const seen = new Set<HexId>([centerHex]);
  const ring1: HexId[] = [];
  for (const n of map.neighbors(centerHex)) {
    if (map.hex(n) && !seen.has(n)) {
      seen.add(n);
      ring1.push(n);
    }
  }
  for (const h of ring1) {
    for (const n of map.neighbors(h)) {
      if (map.hex(n) && !seen.has(n)) {
        seen.add(n);
      }
    }
  }
  return [...seen];
}

/**
 * Rocket OBA scatter & 7-hex blast pattern (ASLRB C1.9).
 * Scatters `centerHex` by `scatterDist` (1–6) hexes in direction `scatterDir` (1–6, 1 = north clockwise),
 * returning the 7-hex blast area centered on the impact hex (`result[0]` is the impact hex; `[]` if off-map).
 */
export function rocketObaPatternHexes(
  env: QueryEnv,
  centerHex: HexId,
  scatterDir: number,
  scatterDist: number,
): HexId[] {
  const map = statics(env).map;
  const origin = map.hex(centerHex);
  if (!origin) return [];
  const dist = Math.max(0, Math.floor(scatterDist));
  const landedCube = stepCube(env, origin.cube, scatterDir, dist);
  const impactHex = hexAtCube(env, landedCube);
  if (!impactHex) return [];
  return blastHexes(env, impactHex);
}

/** Why `side` cannot execute a Rocket OBA fire mission for `moduleId` on `centerHex` now, or null (ASLRB C1.9). */
function rocketObaIllegal(
  env: QueryEnv,
  moduleId: string,
  side: SideId,
  centerHex: HexId,
  maxMissions = 1,
): string | null {
  if (!isObaPhase(env, side)) {
    return 'Rocket OBA may only be fired during your PFPh or DFPh (ASLRB C1.9)';
  }
  const cfg = obaConfig(env, moduleId);
  if (!cfg) return `Unknown OBA module "${moduleId}"`;
  if (cfg.side !== side) return 'OBA module belongs to the other side';
  const st = obaState(env, moduleId);
  if (st.cancelled) return 'OBA module is permanently cancelled or depleted (ASLRB C1.21, C1.9)';
  const adv = obaAdvancedState(env);
  const used = adv.rocketMissionsUsed[moduleId] ?? 0;
  if (used >= maxMissions) {
    return `Rocket OBA battery is depleted after ${used} mission(s) (ASLRB C1.9)`;
  }
  const hasOffboardObs = !!adv.offboardObservers?.[moduleId];
  if (!st.contact && !hasOffboardObs) {
    return 'Radio/Phone Contact is required to fire Rocket OBA (ASLRB C1.9)';
  }
  if (!st.access) {
    return 'Battery Access is required to fire Rocket OBA (ASLRB C1.9)';
  }
  if (st.actedThisPhase) {
    return 'OBA module has already acted this phase';
  }
  if (!statics(env).map.hex(centerHex)) {
    return 'Target hex is not on the map';
  }
  return null;
}

// ---------------------------------------------------------------- RuleModule

export const aslObaAdvancedModule: RuleModule = {
  id: 'asl.obaAdvanced',
  ref: 'ASLRB C1.22–C1.23, C1.63, C1.72, C1.9',
  summary:
    'Full ASL Advanced OBA: Radio/Field Phone RPh repair (C1.22–C1.23), Offboard Observers (C1.63), Harassing Fire 19-hex blast template (C1.72), and Rocket OBA scatter & blast resolution (C1.9).',
  requires: ['asl.oba', 'sk1.rally', 'sk1.fire', 'sk1.firePhases', 'sk1.morale', 'asl.los'],
  install(r) {
    // ---------------------------------------------------------------- Events
    r.event<RadioRepairEvent>({
      type: 'asl.oba.radioRepaired',
      apply(d, p) {
        const prev = (d.ext[OBA_ADVANCED_EXT] as ObaAdvancedState | undefined) ?? {
          repairTriedStamp: {},
          disabledRadios: [],
          rocketMissionsUsed: {},
        };
        const stamp = `${d.turn}:${d.attacker}:RPh`;
        const disabledRadios =
          p.disabled && !prev.disabledRadios.includes(p.moduleId)
            ? [...prev.disabledRadios, p.moduleId]
            : prev.disabledRadios;
        d.ext[OBA_ADVANCED_EXT] = {
          ...prev,
          repairTriedStamp: { ...prev.repairTriedStamp, [p.moduleId]: stamp },
          disabledRadios,
        };
      },
    });

    r.event<RocketObaEvent>({
      type: 'asl.oba.rocketFired',
      apply(d, p) {
        const prev = (d.ext[OBA_ADVANCED_EXT] as ObaAdvancedState | undefined) ?? {
          repairTriedStamp: {},
          disabledRadios: [],
          rocketMissionsUsed: {},
        };
        d.ext[OBA_ADVANCED_EXT] = {
          ...prev,
          rocketMissionsUsed: { ...prev.rocketMissionsUsed, [p.moduleId]: p.missionsUsed },
        };
      },
    });

    // ---------------------------------------------------------------- Action: oba.repairRadio (C1.22–C1.23, A9.72)
    r.action<RadioRepairAction>({
      type: 'oba.repairRadio',
      decisionKinds: [PHASE_DECISION],
      validate: (env, a) => radioRepairIllegal(env, a.moduleId, a.side),
      legal(env, decision) {
        if (env.state.phase !== 'RPh') return [];
        const side = (decision.data?.['side'] as SideId | undefined) ?? decision.owner;
        const out: Omit<RadioRepairAction, 'side' | 'decisionId'>[] = [];
        for (const cfg of obaParams(env)) {
          if (cfg.side === side && !radioRepairIllegal(env, cfg.id, side)) {
            out.push({ type: 'oba.repairRadio', moduleId: cfg.id });
          }
        }
        return out;
      },
      resolve(ctx, a) {
        const dr = ctx.roll(`OBA ${a.moduleId}: Radio/Phone Repair dr (≤ 1 repairs, 6 disables)`, 1).total;
        const repaired = dr <= 1;
        const disabled = dr === 6;

        ctx.emit('asl.oba.radioRepaired', {
          moduleId: a.moduleId,
          side: a.side,
          dr,
          repaired,
          disabled,
        });

        const st = obaState(ctx, a.moduleId);
        if (repaired) {
          const next: ObaState = { ...st };
          delete next.malfunctioned;
          ctx.emit('asl.oba.state', { moduleId: a.moduleId, state: next });
        } else if (disabled) {
          const next: ObaState = {
            ...st,
            malfunctioned: true,
            cancelled: true,
            contact: false,
            access: false,
          };
          ctx.emit('asl.oba.state', { moduleId: a.moduleId, state: next });
        }

        ctx.popDecision();
        askPhaseOwner(ctx, a.side, { side: a.side });
      },
    });

    // ---------------------------------------------------------------- Action: oba.rocketFire (C1.9)
    r.action<RocketObaFireAction>({
      type: 'oba.rocketFire',
      decisionKinds: [PHASE_DECISION],
      validate: (env, a) => rocketObaIllegal(env, a.moduleId, a.side, a.centerHex, a.maxMissions),
      resolve(ctx, a) {
        const cfg = obaConfig(ctx, a.moduleId)!;
        const st = obaState(ctx, a.moduleId);
        const adv = obaAdvancedState(ctx);
        const maxMissions = a.maxMissions ?? 1;

        // C1.9: No SR and no Accuracy dr; Error scatter is automatic (white = dist 1–6, colored = dir 1–6).
        const errRoll = ctx.roll(`Rocket OBA ${cfg.id}: Scatter DR from ${a.centerHex}`, 2);
        const rawDist = errRoll.dice[0]!;
        const scatterDir = errRoll.dice[1]!;
        const scatterDist = cfg.preRegHex === a.centerHex ? Math.ceil(rawDist / 2) : rawDist;

        const hexes = rocketObaPatternHexes(ctx, a.centerHex, scatterDir, scatterDist);
        const impactHex = hexes[0];
        const rubbleHexes: HexId[] = [];
        const flameHexes: HexId[] = [];

        const column = iftColumn(ctx, cfg.fp);
        if (column !== null && hexes.length > 0) {
          const map = statics(ctx).map;
          for (const hex of hexes) {
            const byLoc = new Map<LocId, PieceId[]>();
            for (const u of Object.values(ctx.state.pieces).sort(byId)) {
              if (u.loc.kind !== 'hex' || u.loc.hex !== hex || !(mmc(ctx, u) || smc(ctx, u))) continue;
              const loc = locKey(u.loc);
              byLoc.set(loc, [...(byLoc.get(loc) ?? []), u.id]);
            }
            let ift: ReturnType<Ctx['roll']> | undefined;
            for (const [loc, units] of [...byLoc].sort(([x], [y]) => (x < y ? -1 : 1))) {
              const targets = units.filter((u) => ctx.state.pieces[u]?.loc.kind === 'hex');
              if (targets.length === 0) continue;
              if (!ctx.query('fire.indirectLocations', { target: loc }, [loc]).includes(loc)) continue;
              const attack: FireAttackCtx = {
                mode: 'final',
                side: cfg.side,
                target: loc,
                parts: [],
                targets,
                hindrance: 0,
                ordnance: { targetType: 'ATT', ch: false, column, indirect: true },
              };
              const drm = ctx.explain('fire.drm', { attack }, 0);
              ift ??= ctx.roll(`Rocket OBA ${cfg.id} (${cfg.caliber}mm HE) on ${hex}: ${column} FP`);
              if (ift.total === 2) {
                const h = map.hex(hex);
                if (h?.terrain.startsWith('building') && !rubbleHexes.includes(hex)) {
                  rubbleHexes.push(hex);
                } else if ((h?.terrain === 'woods' || h?.terrain === 'brush' || h?.terrain === 'grain') && !flameHexes.includes(hex)) {
                  flameHexes.push(hex);
                }
              }
              ctx.emit('sk1.fire.attack', {
                attack: { mode: 'final', target: loc, parts: [] },
                from: [],
                fp: cfg.fp,
                column,
                dr: ift.dice as [number, number],
                drm: drm.value,
                cowered: false,
                explain: [
                  { id: 'asl.obaAdvanced.rocket', label: `Rocket OBA ${cfg.caliber}mm HE: ${column} FP` },
                  ...drm.trace
                    .filter((t) => !t.suppressedBy && t.label && t.before !== t.after)
                    .map((t) => ({ id: t.id, label: t.label! })),
                ],
              });
              ctx.proc<ApplyResultFn>(FP.applyResult)(ctx, attack, column, ift.total + drm.value, {});
              ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
              if (ctx.state.result) break;
            }
            if (ctx.state.result) break;
          }
        }

        const missionsUsed = (adv.rocketMissionsUsed[cfg.id] ?? 0) + 1;
        const depleted = missionsUsed >= maxMissions;

        ctx.emit('asl.oba.rocketFired', {
          moduleId: cfg.id,
          side: a.side,
          targetHex: a.centerHex,
          scatterDir,
          scatterDist,
          ...(impactHex ? { impactHex } : {}),
          blastHexes: hexes,
          fp: cfg.fp,
          missionsUsed,
          depleted,
          rubbleHexes,
          flameHexes,
        });

        const nextOba: ObaState = {
          ...st,
          actedThisPhase: true,
          access: false,
          ...(depleted ? { cancelled: true } : {}),
        };
        delete nextOba.arHex;
        delete nextOba.srHex;
        delete nextOba.ffeHex;
        delete nextOba.ffeStage;
        ctx.emit('asl.oba.state', { moduleId: cfg.id, state: nextOba });

        ctx.popDecision();
        askPhaseOwner(ctx, phaseOwner(ctx));
      },
    });
  },
};
