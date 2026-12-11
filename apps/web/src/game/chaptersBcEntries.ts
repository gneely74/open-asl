import type { HexId, Piece, PieceId, QueryEnv, SideId } from '@asl/engine';
import {
  canThrowWpGrenade,
  crestCaOf,
  crestClaimIllegal,
  crestDropIllegal,
  defOf,
  hexOfLoc,
  inCrest,
  isDepression,
  obaAccessIllegal,
  obaAdvanceIllegal,
  obaArIllegal,
  obaCancelIllegal,
  obaContactIllegal,
  obaCorrectIllegal,
  obaFfeFp,
  obaFireIllegal,
  obaParams,
  obaState,
  pieceLabel,
  statics,
  tunnelEmergeIllegal,
  tunnelEnterIllegal,
  tunnelLoc,
  tunnelState,
  wpGrenadeIllegal,
  type MoveState,
  type ObaMission,
  type ObaModuleConfig,
  type ObaState,
} from '@asl/rules';

/*
 * Pure UI models for Full ASL Chapters A, B, and C player actions:
 * - White Phosphorus Grenades (A24.3, A25.34, A25.46)
 * - Crest Status in Depressions (B20.9)
 * - Tunnels (B8.6)
 * - Offboard Artillery (C1.1–C1.7)
 *
 * Every disabled option carries the rule reason so the wheel and HUD follow CONTRIBUTING.md §4.
 */

export type ActionCheck = (action: Record<string, unknown>) => string | null;

export interface SimpleWheelOption {
  label: string;
  action: Record<string, unknown>;
  icon: string;
  disabled: boolean;
  hint: string;
}

export interface GroupedWheelOption {
  label: string;
  icon: string;
  hint: string;
  items: SimpleWheelOption[];
}

const CA_LABELS = ['N', 'NE', 'SE', 'S', 'SW', 'NW'] as const;

const shortUnit = (env: QueryEnv, id: PieceId): string => {
  const p = env.state.pieces[id];
  return p ? pieceLabel(env, p).replace(/^\S+ /, '') : id;
};

const hLabel = (hex: HexId): string => hexOfLoc(hex).replace(/^[a-z]/, '');

// ------------------------------------------------------------------ White Phosphorus Grenades (A24.3, A25.34, A25.46)

/** WP grenade throw options for the currently moving infantry stack in the MPh. */
export function wpGrenadeEntries(env: QueryEnv, ms: MoveState | null, check: ActionCheck): GroupedWheelOption | null {
  if (!ms || ms.vehicle || !ms.hex) return null;
  const throwers = ms.units
    .map((id) => env.state.pieces[id])
    .filter((p): p is Piece => !!p && canThrowWpGrenade(env, p));
  if (throwers.length === 0) return null;
  const unit = throwers[0]!;
  const targets = [ms.hex, ...statics(env).map.neighbors(ms.hex)];
  const items: SimpleWheelOption[] = targets.map((to) => {
    const action = { type: 'move.wp', unit: unit.id, to };
    const why = check(action) ?? wpGrenadeIllegal(env, unit.id, to);
    const same = to === ms.hex;
    return {
      label: same ? `Here (${hLabel(to)}) · 1 MF` : `→ ${hLabel(to)} · 2 MF`,
      action,
      icon: '☁',
      disabled: !!why,
      hint:
        why ??
        `${shortUnit(env, unit.id)} throws WP grenades into ${hLabel(to)} (${same ? '1 MF' : '2 MF'}; dr ≤ Smoke exponent − 1 places WP +2 and triggers a WP NMC, ASLRB A24.3, A25.34)`,
    };
  });
  return {
    label: 'WP Grenades…',
    icon: '☁',
    hint: 'US/British Infantry may attempt White Phosphorus grenades during the MPh (1 MF in-hex, 2 MF adjacent; ASLRB A24.3, A25.34, A25.46)',
    items,
  };
}

// ------------------------------------------------------------------ Crest Status (B20.9)

/** Crest claim / drop entries for units standing in a depression hex (MPh or APh). */
export function crestEntries(
  env: QueryEnv,
  hex: HexId,
  units: PieceId[],
  check: ActionCheck,
): (SimpleWheelOption | GroupedWheelOption)[] {
  if (!isDepression(env, hex) || units.length === 0) return [];
  const out: (SimpleWheelOption | GroupedWheelOption)[] = [];
  const primary = units[0]!;
  const onCrest = inCrest(env, primary);
  if (onCrest) {
    const ca = crestCaOf(env, primary);
    const action = { type: 'crest.drop', unit: primary };
    const why = check(action) ?? crestDropIllegal(env, primary);
    out.push({
      label: `Drop Crest (${CA_LABELS[ca ?? 0] ?? ca})`,
      action,
      icon: '▼',
      disabled: !!why,
      hint: why ?? 'Return from Crest status into the Depression (ASLRB B20.95)',
    });
  } else {
    const dirs: SimpleWheelOption[] = [0, 1, 2, 3, 4, 5].map((ca) => {
      const action = { type: 'crest.claim', unit: primary, ca };
      const why = check(action) ?? crestClaimIllegal(env, primary, ca);
      return {
        label: `Face ${CA_LABELS[ca]}`,
        action,
        icon: '▲',
        disabled: !!why,
        hint: why ?? `Claim Crest status facing ${CA_LABELS[ca]} (+2 TEM across the 3 frontal hexsides; ASLRB B20.91–B20.92)`,
      };
    });
    out.push({
      label: 'Claim Crest…',
      icon: '▲',
      hint: 'Claim Crest status in this Depression hex (1 MF in MPh or instead of advancing in APh; ASLRB B20.9)',
      items: dirs,
    });
  }
  return out;
}

// ------------------------------------------------------------------ Tunnels (B8.6)

/** Tunnel enter (APh) and emerge (MPh/APh) entries for a hex. */
export function tunnelEntries(
  env: QueryEnv,
  hex: HexId,
  owner: SideId,
  units: PieceId[],
  phase: string,
  check: ActionCheck,
): (SimpleWheelOption | GroupedWheelOption)[] {
  const ts = tunnelState(env);
  const out: (SimpleWheelOption | GroupedWheelOption)[] = [];

  // Emerging from a tunnel transit location in MPh or APh
  if (phase === 'MPh' || phase === 'APh') {
    const tLoc = tunnelLoc(hex);
    const rec = ts.transit[tLoc];
    if (rec && rec.side === owner) {
      const live = rec.units.filter((id) => !!env.state.pieces[id]);
      if (live.length > 0) {
        const action = { type: 'tunnel.emerge', units: live };
        const why = check(action) ?? tunnelEmergeIllegal(env, live, owner);
        out.push({
          label: `Emerge from Tunnel (${live.length})`,
          action,
          icon: '⬆',
          disabled: !!why,
          hint: why ?? `Emerge from the tunnel into ${hLabel(hex)} (ASLRB B8.61)`,
        });
      }
    }
  }

  // Entering a recorded tunnel from this hex in APh
  if (phase === 'APh' && units.length > 0) {
    const tunnelsHere = ts.tunnels.filter(
      (t) => (t.side === owner || t.revealed) && (t.a === hex || t.b === hex),
    );
    if (tunnelsHere.length > 0) {
      const items: SimpleWheelOption[] = tunnelsHere.map((t) => {
        const to = t.a === hex ? t.b : t.a;
        const action = { type: 'tunnel.enter', units, to, tunnelId: t.id };
        const why = check(action) ?? tunnelEnterIllegal(env, units, owner, to, t.id);
        return {
          label: `→ ${hLabel(to)}`,
          action,
          icon: '⬇',
          disabled: !!why,
          hint: why ?? `Enter tunnel to ${hLabel(to)} during the APh; emerge next MPh or APh (ASLRB B8.61)`,
        };
      });
      if (items.length === 1) {
        out.push({ ...items[0]!, label: `Enter Tunnel ${items[0]!.label}` });
      } else {
        out.push({
          label: 'Enter Tunnel…',
          icon: '⬇',
          hint: 'Enter a recorded tunnel during the APh (ASLRB B8.61)',
          items,
        });
      }
    }
  }

  return out;
}

// ------------------------------------------------------------------ Offboard Artillery (C1.1–C1.7)

const OBA_MISSIONS: { mission: ObaMission; label: string }[] = [
  { mission: 'HE', label: 'HE' },
  { mission: 'SMOKE', label: 'Smoke' },
  { mission: 'WP', label: 'WP' },
  { mission: 'HARASSING', label: 'Harassing' },
];

function allowedMissions(cfg: ObaModuleConfig): { mission: ObaMission; label: string }[] {
  return OBA_MISSIONS.filter((m) => {
    if (m.mission === 'SMOKE') return !!cfg.smoke;
    if (m.mission === 'WP') return !!cfg.wp;
    return true;
  });
}

function moduleTitle(cfg: ObaModuleConfig): string {
  return `${cfg.caliber}mm OBA`;
}

/** OBA contextual wheel entries for a hex in PFPh or DFPh. */
export function obaWheelEntries(
  env: QueryEnv,
  hex: HexId,
  owner: SideId,
  phase: string,
  check: ActionCheck,
): (SimpleWheelOption | GroupedWheelOption)[] {
  if (phase !== 'PFPh' && phase !== 'DFPh') return [];
  const mods = obaParams(env).filter((m) => m.side === owner);
  if (mods.length === 0) return [];
  const out: (SimpleWheelOption | GroupedWheelOption)[] = [];

  const leadersHere = Object.values(env.state.pieces).filter(
    (p) => p.side === owner && p.loc.kind === 'hex' && p.loc.hex === hex && defOf(env, p).kind === 'leader',
  );

  for (const cfg of mods) {
    const st = obaState(env, cfg.id);
    if (st.cancelled) continue;
    const title = moduleTitle(cfg);
    const items: SimpleWheelOption[] = [];

    // 1. Radio/Phone Contact (if an observer leader is in this hex)
    const obsHere = cfg.observerId
      ? leadersHere.filter((l) => l.id === cfg.observerId)
      : leadersHere;
    for (const obs of obsHere) {
      const action = { type: 'oba.contact', moduleId: cfg.id, observer: obs.id };
      const why = check(action) ?? obaContactIllegal(env, owner, cfg.id, obs.id);
      const radioLabel = cfg.radioType === 'phone' ? 'Field Phone' : 'Radio';
      const contactNum = cfg.contactNumber ?? (cfg.radioType === 'phone' ? 11 : 7);
      items.push({
        label: st.contact
          ? `Maintain ${radioLabel} (${shortUnit(env, obs.id)})`
          : `${radioLabel} Contact (${shortUnit(env, obs.id)})`,
        action,
        icon: '📡',
        disabled: !!why,
        hint:
          why ??
          `${st.contact ? 'Maintain' : 'Attempt'} ${radioLabel} Contact (DR ≤ ${contactNum}${st.contact ? ' with Maintenance DRM' : ''}; ASLRB C1.2, C1.22)`,
      });
    }

    // 2. Battery Access draw (when observer is here and contact is established)
    if (st.contact && obsHere.length > 0 && !st.access) {
      const action = { type: 'oba.access', moduleId: cfg.id };
      const why = check(action) ?? obaAccessIllegal(env, owner, cfg.id, false);
      const blacks = st.deck.filter((c) => c === 'black').length;
      const reds = st.deck.filter((c) => c === 'red').length;
      items.push({
        label: `Draw Battery Access (${blacks}B/${reds}R)`,
        action,
        icon: '🎴',
        disabled: !!why,
        hint: why ?? `Draw a chit from the ${title} pile (${blacks} black, ${reds} red remaining; 2nd permanent red cancels battery, ASLRB C1.21)`,
      });
    }

    // 3. Place AR here (any hex when battery has access and no SR/FFE active)
    if (st.access && !st.srHex && !st.ffeHex) {
      for (const m of allowedMissions(cfg)) {
        const action = { type: 'oba.placeAr', moduleId: cfg.id, hex, mission: m.mission };
        const why = check(action) ?? obaArIllegal(env, owner, cfg.id, hex, m.mission);
        const fp = obaFfeFp(cfg, m.mission);
        items.push({
          label: `Place AR (${m.label}${fp > 0 ? ` · ${fp} FP` : ''})`,
          action,
          icon: '✸',
          disabled: !!why,
          hint: why ?? `Place ${title} AR in ${hLabel(hex)} for ${m.label} mission (Accuracy dr ≤ ${cfg.preRegHex === hex ? 3 : 2}; ASLRB C1.3)`,
        });
      }
    }

    // 4. Correct SR/FFE here
    if (st.access && (st.srHex || st.ffeHex)) {
      const action = { type: 'oba.correct', moduleId: cfg.id, hex };
      const why = check(action) ?? obaCorrectIllegal(env, owner, cfg.id, hex);
      items.push({
        label: `Correct ${st.ffeHex ? st.ffeStage : 'SR'} here`,
        action,
        icon: '◎',
        disabled: !!why,
        hint: why ?? `Correct ${title} ${st.ffeHex ? st.ffeStage : 'SR'} to ${hLabel(hex)} (ASLRB C1.4)`,
      });
    }

    // 5. Convert SR → FFE:1 (when clicking the SR hex or observer hex)
    if (st.srHex && (st.srHex === hex || obsHere.length > 0)) {
      const action = { type: 'oba.convertFfe', moduleId: cfg.id };
      const why = check(action) ?? obaFireIllegal(env, owner, cfg.id);
      items.push({
        label: `Convert SR → FFE:1 (${st.mission ?? 'HE'})`,
        action,
        icon: '✸',
        disabled: !!why,
        hint: why ?? `Convert Spotting Round at ${hLabel(st.srHex)} to FFE:1 across the 7-hex blast area (ASLRB C1.33, C1.5)`,
      });
    }

    // 6. Advance FFE (when clicking the FFE hex or observer hex)
    if (st.ffeHex && (st.ffeHex === hex || obsHere.length > 0)) {
      const nextStage = st.ffeStage === 'FFE:1' ? 'FFE:2' : st.ffeStage === 'FFE:2' ? 'FFE:C' : 'Remove';
      const action = { type: 'oba.advanceFfe', moduleId: cfg.id };
      const why = check(action) ?? obaAdvanceIllegal(env, owner, cfg.id);
      items.push({
        label: `Advance ${st.ffeStage} → ${nextStage}`,
        action,
        icon: '»',
        disabled: !!why,
        hint: why ?? `Advance ${title} from ${st.ffeStage} to ${nextStage} at ${hLabel(st.ffeHex)} (ASLRB C1.34)`,
      });
    }

    // 7. Cancel SR/FFE (when clicking the SR/FFE hex or observer hex)
    if ((st.srHex || st.ffeHex) && (st.srHex === hex || st.ffeHex === hex || obsHere.length > 0)) {
      const action = { type: 'oba.cancel', moduleId: cfg.id };
      const why = check(action) ?? obaCancelIllegal(env, owner, cfg.id);
      items.push({
        label: `Cancel ${st.ffeHex ? st.ffeStage : 'SR'}`,
        action,
        icon: '✖',
        disabled: !!why,
        hint: why ?? `Cancel ${title} fire mission (ASLRB C1.35)`,
      });
    }

    if (items.length === 1) {
      out.push({ ...items[0]!, label: `${title}: ${items[0]!.label}` });
    } else if (items.length > 1) {
      out.push({
        label: `${title}…`,
        icon: '✸',
        hint: `${title} (${cfg.fp} FP, ${cfg.radioType === 'phone' ? 'Field Phone' : 'Radio'}; ASLRB C1)`,
        items,
      });
    }
  }

  return out;
}

export interface ObaHudQuickAction {
  label: string;
  action: Record<string, unknown>;
  disabled: boolean;
  hint: string;
  primary?: boolean;
}

export interface ObaHudModule {
  id: string;
  title: string;
  caliber: number;
  fp: number;
  radioType: 'radio' | 'phone';
  statusText: string;
  blacksLeft: number;
  redsLeft: number;
  redDrawn: number;
  cancelled: boolean;
  malfunctioned: boolean;
  activeHex?: HexId;
  activeLabel?: string;
  preRegHex?: HexId;
  observerLabel?: string;
  quickActions: ObaHudQuickAction[];
}

/** Status summary and quick actions for the active side's OBA modules in the phase panel. */
export function obaHudModules(
  env: QueryEnv,
  owner: SideId | undefined,
  phase: string,
  check: ActionCheck,
): ObaHudModule[] {
  if (!owner) return [];
  const mods = obaParams(env).filter((m) => m.side === owner);
  if (mods.length === 0) return [];
  const inFirePhase = phase === 'PFPh' || phase === 'DFPh';

  return mods.map((cfg) => {
    const st: ObaState = obaState(env, cfg.id);
    const blacksLeft = st.deck.filter((c) => c === 'black').length;
    const redsLeft = st.deck.filter((c) => c === 'red').length;
    const obsId = st.observer ?? cfg.observerId;
    const observerLabel = obsId ? shortUnit(env, obsId) : undefined;
    const activeHex = st.ffeHex ?? st.srHex ?? st.arHex;
    const activeLabel = st.ffeStage ?? (st.srHex ? 'SR' : st.arHex ? 'AR' : undefined);

    let statusText = 'No contact';
    if (st.cancelled) statusText = 'Battery cancelled (2 Red)';
    else if (st.malfunctioned) statusText = `${cfg.radioType === 'phone' ? 'Phone' : 'Radio'} malfunctioned`;
    else if (st.ffeHex) statusText = `${st.ffeStage} at ${hLabel(st.ffeHex)} (${st.mission ?? 'HE'})`;
    else if (st.srHex) statusText = `SR at ${hLabel(st.srHex)} (${st.mission ?? 'HE'})`;
    else if (st.access) statusText = 'Battery Access — click a hex to place AR';
    else if (st.contact) statusText = 'Contact — draw Battery Access';

    const quickActions: ObaHudQuickAction[] = [];
    if (inFirePhase && !st.cancelled) {
      if (obsId && !st.contact) {
        const action = { type: 'oba.contact', moduleId: cfg.id, observer: obsId };
        const why = check(action) ?? obaContactIllegal(env, owner, cfg.id, obsId);
        quickActions.push({
          label: cfg.radioType === 'phone' ? 'Phone Contact' : 'Radio Contact',
          action,
          disabled: !!why,
          hint: why ?? `Attempt ${cfg.radioType === 'phone' ? 'Field Phone' : 'Radio'} Contact with ${observerLabel} (ASLRB C1.2)`,
          primary: true,
        });
      }
      if (st.contact && !st.access) {
        const action = { type: 'oba.access', moduleId: cfg.id };
        const why = check(action) ?? obaAccessIllegal(env, owner, cfg.id, false);
        quickActions.push({
          label: `Draw Access (${blacksLeft}B/${redsLeft}R)`,
          action,
          disabled: !!why,
          hint: why ?? 'Draw a Battery Access chit (ASLRB C1.21)',
          primary: true,
        });
      }
      if (st.srHex) {
        const action = { type: 'oba.convertFfe', moduleId: cfg.id };
        const why = check(action) ?? obaFireIllegal(env, owner, cfg.id);
        quickActions.push({
          label: 'Convert SR → FFE:1',
          action,
          disabled: !!why,
          hint: why ?? `Convert SR at ${hLabel(st.srHex)} to FFE:1 (ASLRB C1.33)`,
          primary: true,
        });
      }
      if (st.ffeHex) {
        const nextStage = st.ffeStage === 'FFE:1' ? 'FFE:2' : st.ffeStage === 'FFE:2' ? 'FFE:C' : 'Remove';
        const action = { type: 'oba.advanceFfe', moduleId: cfg.id };
        const why = check(action) ?? obaAdvanceIllegal(env, owner, cfg.id);
        quickActions.push({
          label: `${st.ffeStage} → ${nextStage}`,
          action,
          disabled: !!why,
          hint: why ?? `Advance ${st.ffeStage} at ${hLabel(st.ffeHex)} (ASLRB C1.34)`,
          primary: true,
        });
      }
      if (st.srHex || st.ffeHex) {
        const action = { type: 'oba.cancel', moduleId: cfg.id };
        const why = check(action) ?? obaCancelIllegal(env, owner, cfg.id);
        quickActions.push({
          label: 'Cancel',
          action,
          disabled: !!why,
          hint: why ?? 'Cancel this OBA mission (ASLRB C1.35)',
        });
      }
    }

    return {
      id: cfg.id,
      title: moduleTitle(cfg),
      caliber: cfg.caliber,
      fp: cfg.fp,
      radioType: cfg.radioType,
      statusText,
      blacksLeft,
      redsLeft,
      redDrawn: st.redDrawn,
      cancelled: st.cancelled,
      malfunctioned: !!st.malfunctioned,
      activeHex,
      activeLabel,
      preRegHex: cfg.preRegHex,
      observerLabel,
      quickActions,
    };
  });
}

export interface ObaHexMarker {
  moduleId: string;
  side: SideId;
  kind: 'AR' | 'SR' | 'FFE:1' | 'FFE:2' | 'FFE:C';
  label: string;
}

/** Active OBA markers (AR, SR, FFE:1/2/C) located at `hex` for StackPeek / Board overlays. */
export function obaMarkersAt(env: QueryEnv, hex: HexId): ObaHexMarker[] {
  const out: ObaHexMarker[] = [];
  for (const cfg of obaParams(env)) {
    const st = obaState(env, cfg.id);
    if (st.cancelled) continue;
    const title = moduleTitle(cfg);
    if (st.ffeHex === hex && st.ffeStage) {
      out.push({
        moduleId: cfg.id,
        side: cfg.side,
        kind: st.ffeStage,
        label: `${st.ffeStage} (${title} ${st.mission ?? 'HE'})`,
      });
    } else if (st.srHex === hex) {
      out.push({
        moduleId: cfg.id,
        side: cfg.side,
        kind: 'SR',
        label: `SR (${title} ${st.mission ?? 'HE'})`,
      });
    } else if (st.arHex === hex) {
      out.push({
        moduleId: cfg.id,
        side: cfg.side,
        kind: 'AR',
        label: `AR (${title} ${st.mission ?? 'HE'})`,
      });
    }
  }
  return out;
}
