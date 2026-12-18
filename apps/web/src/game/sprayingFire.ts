import type { QueryEnv } from '@asl/engine';
import { sprayPartners, type FireDeclaration } from '@asl/rules';
import { action, group, type WheelItem } from '../board/ActionWheel';

/*
 * Full ASL Spraying Fire in the app (ASLRB A9.5, A9.52, A7.34): the wheel entries that spray the declared group at the
 * chosen target and a second Location, each enabled or disabled with the engine's reason, and the words of the log line.
 * The rules decide every refusal; these only word what the engine says.
 */

export interface SprayEntry {
  /** The second Location. */
  spray: string;
  label: string;
  disabled: boolean;
  hint: string;
}

const ENABLED_HINT =
  'One Original DR attacks both Locations: each at half FP (always Area Fire), with its own range, TEM and Hindrance; breakdown, ROF and the fire markers once (ASLRB A9.5, A7.34)';

/**
 * The Spraying Fire entries for the declaration `base` (the declared group at its target): one per Location that may pair
 * with the target (A9.5: sharing a hexside, two levels of one building hex, a pillbox and its hex), disabled with the
 * engine's reason (`check`: null when legal). `name` words a Location, `occupants` what the viewer sees in it.
 */
export function sprayEntries(env: QueryEnv, base: FireDeclaration, name: (loc: string) => string, occupants: (loc: string) => string, check: (d: FireDeclaration) => string | null): SprayEntry[] {
  if (base.spray !== undefined || base.snap || base.vsVehicle) return [];
  return sprayPartners(env, base.target).map((spray) => {
    const why = check({ ...base, spray });
    const who = occupants(spray);
    return {
      spray,
      label: `Spray ${name(base.target)} and ${name(spray)}${who ? `: ${who}` : ''}`,
      disabled: !!why,
      hint: why ?? ENABLED_HINT,
    };
  });
}

/**
 * The one reason every entry is disabled for, when they all share it (the group cannot spray at all: "the 4-4-7 cannot use
 * Spraying Fire (no underlined Range ...)"), so the wheel shows one disabled entry instead of a list; null otherwise.
 */
export function sprayRefusal(entries: SprayEntry[]): string | null {
  if (entries.length === 0) return 'No Location next to the target may be sprayed with it (ASLRB A9.5)';
  if (entries.some((e) => !e.disabled)) return null;
  const reasons = new Set(entries.map((e) => e.hint));
  return reasons.size === 1 ? entries[0]!.hint : null;
}

/** The log's words for a Spraying Fire attack: " (Spraying Fire at K5 and K6)", or nothing for any other attack. */
export const sprayText = (spray: string[] | undefined, label: (loc: string) => string): string =>
  spray && spray.length === 2 ? ` (Spraying Fire at ${label(spray[0]!)} and ${label(spray[1]!)})` : '';

/** A spray's Fire Lane entry ("Spray R6 and R5 + Fire Lane (HMG)"), as `sprayLaneEntries` words it. */
export interface SprayLaneItem {
  label: string;
  disabled: boolean;
  hint: string;
}

/**
 * The children of the wheel's Spraying Fire group: the sprays themselves at its top level, then a "+ Fire Lane (HMG)…"
 * subgroup per MG (and helper) holding the spray variants that lay its lane (ASLRB A9.22; Q&A to A9.5), shown only when a
 * lane may be declared, then a "Preview…" subgroup with each enabled spray's preview. Every disabled entry keeps its reason.
 */
export function sprayGroupItems<L extends SprayLaneItem>(
  entries: SprayEntry[],
  lanes: L[],
  on: { fire(e: SprayEntry): void; lane(l: L): void; preview(e: SprayEntry): void; previewing(e: SprayEntry): boolean },
): WheelItem[] {
  const byLane = new Map<string, L[]>();
  for (const l of lanes) {
    const i = l.label.indexOf(' + ');
    const key = i < 0 ? l.label : l.label.slice(i + 3);
    byLane.set(key, [...(byLane.get(key) ?? []), l]);
  }
  const live = entries.filter((e) => !e.disabled);
  return [
    ...entries.map((e) => action(e.label, () => on.fire(e), { icon: '⁂', disabled: e.disabled, hint: e.hint })),
    ...[...byLane].map(([what, ls]) =>
      group(`+ ${what}…`, ls.map((l) => action(l.label, () => on.lane(l), { icon: '⇶', disabled: l.disabled, hint: l.hint })), {
        icon: '⇶',
        hint: `Spray and lay a ${what} with the same attack (ASLRB A9.22; Q&A to A9.5)`,
      }),
    ),
    ...(live.length
      ? [
          group(
            'Preview…',
            live.map((e) => action(e.label, () => on.preview(e), { icon: '◎', active: on.previewing(e), hint: "Show each Location's FP, column and DRM in the panel first" })),
            { icon: '◎', hint: "Show a spray's FP, column and DRM for each Location in the panel first" },
          ),
        ]
      : []),
  ];
}
