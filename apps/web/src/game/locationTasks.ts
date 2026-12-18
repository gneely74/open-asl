import type { HexId, Piece, QueryEnv, SideId } from '@asl/engine';
import {
  CLEARANCE_RULE,
  clearanceCandidates,
  clearanceSideFor,
  clearanceTargets,
  clearanceUnitIllegal,
  clearers,
  defaultTbHexsides,
  defOf,
  fireAt,
  hexNamer,
  hexOfLoc,
  isWeaponDef,
  partialTbsAt,
  roadblockObstacles,
  type ClearanceKind,
  type LocId,
  type MoveState,
} from '@asl/rules';
import { locWords } from './demolition';
import { t } from '../i18n';

/*
 * The Location tasks of the MPh and DFPh on a hex's wheel (full ASL): fighting a Flame (ASLRB B24.72) and the Clearance
 * Tasks for Wire, roadblocks, rubble, minefields and a Set DC (B24.71, B24.73–B24.76). Each Location of the hex gets each of
 * them on its own conditions: a Clearance needs no Flame there, and a Flame no Clearance target. Pure functions of the
 * engine's view, so the app and its tests read the same answers.
 */

/** "Fight the fire…": the units joining the one Clearance DR, or the reason it may not be fought. */
export interface FlameTask {
  task: 'flame';
  label: string;
  loc: LocId;
  picks: string[];
  why: string | null;
  hint: string;
}

/** A Clearance Task: its counter, the units ticked (a hero as `hero:<id>`), the Trail Break hexsides, or the reason. */
export interface ClearanceTask {
  task: 'clearance';
  kind: ClearanceKind;
  counter: string;
  label: string;
  loc: LocId;
  picks: string[];
  hexsides?: [number, number];
  why: string | null;
  hint: string;
}

export type LocationTask = FlameTask | ClearanceTask;

interface TaskOpts {
  phase: string;
  /** The stack moving now, if any. */
  ms: MoveState | null | undefined;
  /** " (level 1)" after the label for an upper level Location, else "". */
  where: string;
  /** The engine's verdict on a Clearance declaration, made readable (null: allowed). */
  check: (action: Record<string, unknown>) => string | null;
}

/** Every task of `owner` in `loc` in the MPh or DFPh: the Flame there, then each Clearance target there. */
export function locationTasks(env: QueryEnv, loc: LocId, owner: SideId, o: TaskOpts): LocationTask[] {
  if (o.phase !== 'MPh' && o.phase !== 'DFPh') return [];
  const flame = flameTask(env, loc, owner, o);
  return [...(flame ? [flame] : []), ...clearanceTasks(env, loc, owner, o)];
}

/** "Fight the fire…" in `loc` (B24.72), or null without a Flame there. */
function flameTask(env: QueryEnv, loc: LocId, owner: SideId, o: TaskOpts): FlameTask | null {
  const f = fireAt(env, loc);
  if (!f) return null;
  const units = clearers(env, loc, owner);
  const why = f.blaze
    ? t('game.locationTasks.blaze')
    : o.phase === 'MPh' && o.ms
      ? t('game.locationTasks.flameBeforeMove')
      : !units.some((p) => !isWeaponDef(defOf(env, p)) && defOf(env, p).kind !== 'leader')
        ? t('game.locationTasks.flameNeedsMmc')
        : null;
  return {
    task: 'flame',
    label: t('game.locationTasks.fightFire', { where: o.where }),
    loc,
    picks: units.map((p) => p.id),
    why,
    hint: why ?? t('game.locationTasks.fightFireHint'),
  };
}

/** The Clearance Tasks of `owner` in `loc` (B24.7): Wire, a roadblock, rubble, a minefield, a Set DC. */
function clearanceTasks(env: QueryEnv, loc: LocId, owner: SideId, o: TaskOpts): ClearanceTask[] {
  const { phase, ms } = o;
  const hexLabel = hexNamer(env);
  const hex: HexId = hexOfLoc(loc);
  const mine = Object.values(env.state.pieces).filter((p: Piece) => p.side === owner && p.loc.kind === 'hex' && p.loc.hex === hex && !isWeaponDef(defOf(env, p)));
  const out: ClearanceTask[] = [];
  for (const target of clearanceTargets(env, loc, owner)) {
    const { mmcs, leaders, heroes } = clearanceCandidates(env, target.kind, loc, owner);
    const first = mine.map((p) => clearanceUnitIllegal(env, p, target.kind, loc)).find((x) => x);
    const moving = target.kind === 'rubble' && ms ? ms.units : null;
    // A hero takes part as `hero:<id>` (-1, ASLRB A15.24, B24.7): a heroic leader directs or takes part, never both.
    const lead = leaders.find((l) => !heroes.includes(l));
    const picks = moving ?? [...mmcs.map((p) => p.id), ...(lead ? [lead.id] : []), ...heroes.map((p) => `hero:${p.id}`)];
    // A minefield's units that entered by a partial TB name its hexside as one of the two (ASLRB B24.74).
    const partialSide = target.kind === 'mines' ? partialTbsAt(env, hex).find((x) => x.units?.some((u) => picks.includes(u)))?.side : undefined;
    const hexsides = target.kind === 'rubble' || target.kind === 'mines' ? defaultTbHexsides(env, hex, partialSide) : undefined;
    const director = leaders.find((l) => picks.includes(l.id));
    const probe = {
      type: 'clearance.declare',
      kind: target.kind,
      counter: target.counter.id,
      loc,
      units: [...picks.filter((id) => mmcs.some((p) => p.id === id)), ...heroes.filter((p) => picks.includes(`hero:${p.id}`)).map((p) => p.id)],
      ...(director ? { director: director.id } : {}),
      ...(hexsides ? { hexsides } : {}),
    };
    const why =
      clearanceSideFor(env, target.kind) !== owner
        ? target.kind === 'rubble' || target.kind === 'mines'
          ? target.kind === 'mines'
            ? phase === 'MPh' && ms
              ? t('game.locationTasks.minesBeforeMove')
              : t('game.locationTasks.minesOwnMph')
            : t('game.locationTasks.rubbleOwnMph')
          : phase === 'MPh' && ms
            ? t('game.locationTasks.clearanceBeforeMove')
            : t('game.locationTasks.notYourPhase')
        : !mmcs.length
          ? (first ?? t('game.locationTasks.clearanceNeedsMmc'))
          : o.check(probe);
    const label =
      target.kind === 'wire'
        ? t('game.locationTasks.clearWire')
        : target.kind === 'rubble'
          ? t('game.locationTasks.clearRubble')
          : target.kind === 'mines'
            ? t('game.locationTasks.clearMines')
            : target.kind === 'setDc'
              ? t('game.locationTasks.clearSetDc', { where: o.where })
              : t('game.locationTasks.removeRoadblock', {
                  hexsides: roadblockObstacles(env)
                    .filter((x) => x.id === target.counter.id)
                    .map((x) => `${hexLabel(x.a)}–${hexLabel(x.b)}`)
                    .join(''),
                });
    const hint =
      why ??
      (target.kind === 'setDc'
        ? t('game.locationTasks.setDcHint', { loc: locWords(env, loc) })
        : target.kind === 'mines'
          ? t('game.locationTasks.minesHint')
          : target.kind === 'rubble'
            ? t('game.locationTasks.rubbleHint')
            : t(target.kind === 'roadblock' ? 'game.locationTasks.roadblockHint' : 'game.locationTasks.clearanceHint', { rule: CLEARANCE_RULE[target.kind] }));
    out.push({ task: 'clearance', kind: target.kind, counter: target.counter.id, label, loc, picks, ...(hexsides ? { hexsides } : {}), why, hint });
  }
  return out;
}
