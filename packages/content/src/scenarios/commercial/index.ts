import type { ScenarioDef } from '@asl/rules';
import type { SeasonDef } from '../../season';
import { LOCAL_SCENARIOS } from '@asl/scenarios-local';

/** Scenarios supplied by an optional standalone `scenarios-local/` checkout at the repo root. */
export const COMMERCIAL_SCENARIOS: ScenarioDef[] = [...LOCAL_SCENARIOS];

/** The seasons are built on those scenarios. */
export const SEASONS: SeasonDef[] = [];
