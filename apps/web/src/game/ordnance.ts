import type { HexId, PieceId, QueryEnv, SideId } from '@asl/engine';
import {
  AMMO_NAME,
  hexName,
  ammoColumn,
  ammoKinds,
  ammoStatus,
  ammoUseIllegal,
  arcNeighbours,
  arcSpine,
  caOfSpine,
  defaultAmmo,
  isMgOrdnance,
  ordnanceOf,
  coveredArc,
  defOf,
  gun,
  hexOf,
  hexOfLoc,
  locOf,
  humanize,
  ordnanceDirectorIllegal,
  personnelAt,
  pieceLabel,
  inCoveredArc,
  latwBackblast,
  nearestSpine,
  shotOutlook,
  shotWeaponOf,
  statics,
  smcGunHelpers,
  smcGunHolder,
  smcGunShotIllegal,
  heroChoice,
  heroWayIllegal,
  smallMortar,
  isHeroLike,
  vehicle,
  attackFp,
  buildAttack,
  firstFireView,
  ifeDeclaration,
  iftColumn,
  moveState,
  movingInfo,
  shotContext,
  withoutSecrets,
  type AmmoKind,
  type FireMode,
  type HexGridMap,
  type OrdnanceShot,
  type ShotOutlook,
  type TargetType,
} from '@asl/rules';
import { latwToHit } from './counterNotes';
import { targetDrmRange, targetOwnDrms } from './targetDrm';

/** What an original To Hit DR can cost a LATW: a BAZ/PSK is removed on its X# (SK4 4.4.1), a PIAT malfunctions on its B10 (4.4.5), a PF fires once (4.4.2). */
function latwRemoval(d: { type: string; b?: number; latw?: { x?: number } }): string {
  if (d.latw?.x !== undefined) return `X${d.latw.x}: removed on an original TH DR ≥ ${d.latw.x}`;
  if (d.type === 'PF') return 'one shot';
  return `B${d.b ?? 12}: malfunctions on an original TH DR ≥ ${d.b ?? 12}`;
}

/**
 * The ammunition an unannounced shot fires, as the engine reads it (`shotContext`): AP on the Vehicle Target Type where the
 * weapon has it, else its default (HE where it has unlimited HE).
 */
export function shotAmmo(env: QueryEnv, gunId: PieceId, targetType: TargetType, ammo?: AmmoKind): AmmoKind | null {
  const g = env.state.pieces[gunId];
  const d = g ? shotWeaponOf(env, g) : null;
  if (!g || !d) return null;
  return ammo ?? (targetType === 'VTT' && d.ammo.ap && !d.latw ? 'AP' : defaultAmmo(env, g, d));
}

/** The hex a Gun stands in (its manning unit's when held). */
export function gunHexOf(env: QueryEnv, gunId: PieceId): HexId | null {
  const g = env.state.pieces[gunId];
  if (!g) return null;
  if (g.loc.kind === 'hex') return g.loc.hex;
  if (g.loc.kind === 'held') {
    const h = env.state.pieces[g.loc.by];
    return h?.loc.kind === 'hex' ? h.loc.hex : null;
  }
  return null;
}

/** The hexspine a Gun in `gunHex` would point at to cover `target`, changing least from `current`; null when none does (the Gun's own hex). */
export function spineToward(env: QueryEnv, gunHex: HexId, target: HexId, current = 0): number | null {
  const map = statics(env).map;
  // A target named by its Location (a cave, an upper level) stands for its hex.
  const a = map.hex(hexOfLoc(gunHex));
  const b = map.hex(hexOfLoc(target));
  if (!a || !b || a.id === b.id) return null;
  return nearestSpine(a.cube, current, b.cube);
}

/** The Covered Arc change a shot at `target` needs: the new spine, or null when the target is already covered. */
export function caChangeFor(env: QueryEnv, gunId: PieceId, target: HexId, helper?: PieceId): number | null {
  const map = statics(env).map;
  const at = gunHexOf(env, gunId);
  const g = env.state.pieces[gunId];
  // A target named by its Location (a cave, ASLRB G11; an upper level) is turned to as its hex.
  const from = at ? map.hex(hexOfLoc(at)) : undefined;
  const to = map.hex(hexOfLoc(target));
  if (!from || !g || !to) return null;
  // A Light Mortar or other SW has no Covered Arc to turn (SK4 4.5); nor a mortar a lone SMC fires as a light mortar (C9.2).
  if (shotWeaponOf(env, g)?.light || env.query('ordnance.asLightMortar', { weapon: gunId, ...(helper !== undefined ? { helper } : {}) }, false)) return null;
  if (inCoveredArc(from.cube, coveredArc(g), to.cube)) return null;
  return nearestSpine(from.cube, coveredArc(g), to.cube);
}

/** "N5 / O5": the two hexes a Gun's hexspine points between, for naming a Covered Arc. */
export function spineLabel(env: QueryEnv, gunHex: HexId, spine: number): string {
  const map = statics(env).map as HexGridMap;
  const h = map.hex(gunHex) ?? map.offboardHex(gunHex);
  if (!h) return `spine ${spine}`;
  const [a, b] = arcNeighbours(h.cube, spine);
  const name = (c: { q: number; r: number; s: number }) => {
    const id = map.atCube(c)?.id;
    return id ? hexName(env, id) : 'off';
  };
  const label = `${name(a)} / ${name(b)}`;
  // From an offboard hex only the map side has names: say which way it points instead.
  return label === 'off / off' ? `${['N', 'NE', 'SE', 'S', 'SW', 'NW'][spine]! }-ish (away from the map)` : label;
}

/**
 * "N5 / O5": the two hexes a pillbox's Covered Arc hexspine points between (ASLRB B30.1). A fortification's `ca` is a
 * hex corner (0 east, clockwise), not a Gun's spine: `arcSpine` gives the spine of the same hexspine.
 */
export const pillboxArcLabel = (env: QueryEnv, hex: HexId, ca: number): string => spineLabel(env, hex, arcSpine(ca));

/**
 * The Covered Arc corner (`FortPlacement.ca`) a pillbox in `hex` starts with when placed: facing `target` (the map's
 * middle), so that hex is in its arc (B30.1, C3.2). Corner 0 when `target` is its own hex.
 */
export function pillboxCaToward(env: QueryEnv, hex: HexId, target: HexId): number {
  const spine = spineToward(env, hex, target);
  return spine === null ? 0 : caOfSpine(spine);
}

export interface ShotOption {
  type: TargetType;
  /** The ammunition announced; undefined fires the default (HE, or AP for a Gun without unlimited HE). */
  ammo?: AmmoKind;
  /** A LATW fired from inside a building: take the Backblast (true) or the +2 To Hit DRM (false), SK4 4.4.3. */
  backblast?: boolean;
  label: string;
  hint: string;
  available: boolean;
  /** The leader whose leadership DRM modifies this shot's To Hit DR (`directedShotOptions`). */
  director?: PieceId;
}

/**
 * The shots again, each directed by every leader in the weapon's hex: ordnance SW only (a Light Mortar, SK4 4.5 "with normal
 * leadership To Hit modification"; a LATW, SK4 4.4; ASLRB A7.531), or a Gun a special rule lets a leader direct. A leader who
 * may not direct now is listed greyed with the reason; a Gun's leaders and IFE (never leader-modified) add nothing.
 */
export function directedShotOptions(env: QueryEnv, gunId: PieceId, options: ShotOption[]): ShotOption[] {
  const g = env.state.pieces[gunId];
  const at = gunHexOf(env, gunId);
  if (!g || !at) return options;
  const leaders = personnelAt(env, at, g.side).filter((p) => defOf(env, p).kind === 'leader');
  const out: ShotOption[] = [];
  for (const o of options) {
    out.push(o);
    if (o.type === 'IFE') continue;
    for (const l of leaders) {
      const why = ordnanceDirectorIllegal(env, gunId, l.id, g.side, o.type);
      if (why && /never a Gun/.test(why)) continue;
      const name = pieceLabel(env, l).replace(/^\S+ /, '');
      out.push({
        ...o,
        director: l.id,
        label: `${o.label} · directed by ${name}`,
        hint: !o.available ? o.hint : why ? humanize(env, why) : `${o.hint}; the ${name}'s leadership DRM modifies the To Hit DR, and he directs no other fire this phase`,
        available: o.available && !why,
      });
    }
  }
  return out;
}

const TYPE_NAME: Record<TargetType, string> = { ITT: 'Infantry', ATT: 'Area', IFE: 'IFE', VTT: 'Vehicle' };

/**
 * The ways a Gun can fire (SK4 3.2.4, 6.2, 6.8): each Target Type with each ammunition its counter
 * allows, then IFE. Options the Gun cannot use now stay listed, disabled, with the reason as hint:
 * AP-only Guns on the ATT, Special Ammo out of date or depleted, Smoke outside the PFPh/DFPh.
 */
export function shotOptions(env: QueryEnv, gunId: PieceId, mode: FireMode): ShotOption[] {
  const g = env.state.pieces[gunId];
  const d = g ? shotWeaponOf(env, g) : null;
  if (!g || !d) return [];
  const t = statics(env).tables;
  const dflt = defaultAmmo(env, g, d);
  const out: ShotOption[] = [];
  // A vehicle's Main Armament may be barred outright (CE with an RST/1MT turret, Shock, Stun, disabled ...): every option says why.
  const at = hexOf(env.state, g);
  const maWhy: string | null = d.vehicle && at ? env.query('ordnance.maIllegal', { shot: { weapon: gunId, target: at, targetType: 'ITT' }, mode, side: g.side }, null) : null;
  // The Vehicle Target Type needs an enemy vehicle the side can see, or (full ASL) an enemy 5/8" "?" stack, which may hold one
  // (C3.31 "even if HIP/concealed"; A12.2): the rules then say at which target it may be declared.
  const noVehicle = Object.values(env.state.pieces).some(
    (p) =>
      p.side !== g.side &&
      p.loc.kind === 'hex' &&
      ((vehicle(env, p) && p.tags['wreck'] !== true && env.query('piece.visibleTo', { piece: p.id, viewer: g.side }, true)) || (p.loc.kind === 'hex' && env.query('ordnance.vttStack', { target: locOf(env.state, p)!, side: g.side }, null) !== null)),
  )
    ? null
    : 'No enemy vehicle in sight to aim at';
  if (d.latw) {
    // A Bazooka: HEAT on its own To Hit Table, only at Infantry in a building or a Gun (SK4 4.4). From inside a building it
    // takes the Backblast or the +2 To Hit DRM; a PIAT has no Backblast, nor does a PTO hut (SK4 4.4.3, 8.2.1).
    const inBuilding = latwBackblast(env, gunId);
    const why = ammoUseIllegal(env, g, d, 'HEAT', 'ITT', mode);
    const effect = `${latwToHit(d.latw.th)}; a hit on Infantry in a building attacks on the ${d.latw.fp} column (${d.latw.fp * 2} on a Critical Hit, an original 2); ${latwRemoval(d)}`;
    if (!inBuilding) out.push({ type: 'ITT', label: `HEAT · ${d.type} To Hit Table`, hint: why ?? effect, available: !why });
    else {
      out.push({ type: 'ITT', backblast: false, label: `HEAT · +2 To Hit (no Backblast)`, hint: why ?? `Firing from a building: +2 To Hit DRM; ${effect}`, available: !why });
      out.push({ type: 'ITT', backblast: true, label: `HEAT · take the Backblast`, hint: why ?? `Firing from a building: everyone in this hex takes a 1 FP attack on the colored dr, no TEM; ${effect}`, available: !why });
    }
    // At a vehicle: the same To Hit Table, then HEAT To Kill against the Armor Factor struck (SK4 4.4).
    const vWhy = ammoUseIllegal(env, g, d, 'HEAT', 'VTT', mode) ?? noVehicle;
    const vEffect = `${latwToHit(d.latw.th)}; aim at one enemy vehicle: a hit rolls To Kill (HEAT TK ${t.toKill(d, 'HEAT', 1) ?? '—'}) less the Armor Factor struck; Critical Hit on an original 2`;
    if (!inBuilding) out.push({ type: 'VTT', label: `Vehicle · HEAT`, hint: vWhy ?? vEffect, available: !vWhy });
    else {
      out.push({ type: 'VTT', backblast: false, label: `Vehicle · HEAT · +2 To Hit (no Backblast)`, hint: vWhy ?? `Firing from a building: +2 To Hit DRM; ${vEffect}`, available: !vWhy });
      out.push({ type: 'VTT', backblast: true, label: `Vehicle · HEAT · take the Backblast`, hint: vWhy ?? `Firing from a building: everyone in this hex takes a 1 FP attack on the colored dr, no TEM; ${vEffect}`, available: !vWhy });
    }
    return out;
  }
  // Who takes the WP NMC: the units hit (SK4); in full ASL every unit in the Location, friendly ones too, but a non-CE CT AFV
  // (ASLRB A24.31 "All units (including friendly ones) except a non-CE, CT AFV in a Location with a WP counter").
  const wpWho = statics(env).scenario.ruleset === 'full-asl' ? 'every unit in the Location, friendly ones too, takes a NMC (not a buttoned-up CT AFV)' : 'units hit take a NMC';
  for (const type of ['ITT', 'ATT'] as const) {
    // An ATR fires as ordnance at vehicles only; at Infantry it is a 1 FP SW on the IFT (SK4 4.4.4).
    if (d.type === 'ATR') continue;
    // So does an Infantry MG: at anything but an AFV it fires on the IFT with its unit (SK4 4.1).
    if (isMgOrdnance(d)) continue;
    // The chart has no row for this Target Type (a Mortar on the ITT, an AP-only Gun on the ATT).
    if (t.gunColumn(d, type) === null && !(type === 'ATT' && d.ammo.ap && !d.ammo.he)) continue;
    if (d.type === 'MTR' && type === 'ITT') continue;
    for (const ammo of ammoKinds(d)) {
      const smoke = ammo === 'SMOKE' || ammo === 'WP';
      if (type === 'ITT' && smoke) continue;
      if (type === 'ATT' && !smoke && ammo !== 'HE' && !(ammo === 'AP' && dflt === 'AP')) continue;
      const why = maWhy ?? ammoUseIllegal(env, g, d, ammo, type, mode);
      const st = ammoStatus(env, g, d, ammo);
      const dep = st.depletion !== undefined ? ` (depl. ${st.depletion})` : '';
      const col = smoke ? null : ammoColumn(env, d, ammo, type, false);
      const effect = smoke
        ? `places ${ammo === 'WP' ? `WP (+2, Dispersed +1); ${wpWho}` : 'Smoke (+3 in the PFPh, Dispersed +2 in the DFPh)'}`
        : `a hit attacks on the ${col ?? '—'} column${type === 'ATT' && d.type !== 'MTR' ? '; no ROF' : ''}`;
      const depNote = st.depletion !== undefined ? `; Depletion Number ${st.depletion}: the Gun has it on an original TH DR below ${st.depletion}, this shot only on ${st.depletion}, never above (and then has not fired)` : '';
      out.push({
        type,
        ...(ammo !== dflt ? { ammo } : {}),
        label: `${TYPE_NAME[type]} · ${AMMO_NAME[ammo]}${dep}`,
        hint: why ?? `${type === 'ITT' ? 'Infantry Target Type: TEM on the To Hit DR' : smoke ? 'Area Target Type: red To Hit numbers' : 'Area Target Type: red To Hit numbers, TEM on the IFT'}; ${effect}${depNote}`,
        available: !why,
      });
    }
  }
  // The Vehicle Target Type (SK4 3.2.4): AP first, then the other rounds the weapon has; never a Mortar.
  if (d.type !== 'MTR' && t.toHit(d, 'VTT', 1)) {
    const vttDflt: AmmoKind = d.ammo.ap ? 'AP' : dflt;
    for (const ammo of [...new Set<AmmoKind>([vttDflt, ...ammoKinds(d)])]) {
      if (ammo === 'SMOKE' || ammo === 'WP') continue;
      const why = maWhy ?? ammoUseIllegal(env, g, d, ammo, 'VTT', mode) ?? noVehicle;
      const st = ammoStatus(env, g, d, ammo);
      const dep = st.depletion !== undefined ? ` (depl. ${st.depletion})` : '';
      const tk = (r: number) => t.toKill(d, ammo as 'AP' | 'APCR' | 'APDS' | 'HEAT' | 'HE', r);
      out.push({
        type: 'VTT',
        ...(ammo !== vttDflt ? { ammo } : {}),
        label: `Vehicle · ${AMMO_NAME[ammo]}${dep}`,
        hint:
          why ??
          (isMgOrdnance(d)
            ? `Aim at one enemy AFV on the All MG To Hit row, within the MG's normal range (${d.maxRange} hexes) and without halved FP (SK4 4.1): a hit rolls To Kill (TK ${tk(1) ?? '—'} at 1 hex, ${tk(6) ?? '—'} at 6) less the Armor Factor struck; no Critical Hit`
            : `Aim at one enemy vehicle: a hit rolls To Kill (${AMMO_NAME[ammo]} TK ${tk(1) ?? '—'} at 1 hex, ${tk(6) ?? '—'} at 6, ${tk(12) ?? '—'} at 12) less the Armor Factor struck; Critical Hit on an original 2`),
        available: !why,
      });
    }
  }
  if (d.ife) out.push({ type: 'IFE', label: `IFE (${d.ife} FP)`, hint: maWhy ?? 'On the IFT like a machine gun: no To Hit roll, ROF one lower', available: !maWhy });
  return out;
}

/** The shot composer's reading of a shot: the rules' own `shotOutlook`. */
export type ThPreview = ShotOutlook;

/** What a shot would need: the To Hit number, the DRM the engine would apply (hindrance apart) and the DR to beat. */
export const thPreview = (env: QueryEnv, shot: OrdnanceShot, mode: FireMode, side: SideId, moving?: PieceId[]): ThPreview => shotOutlook(env, shot, mode, side, moving);

/**
 * The hints of a lined-up Gun's "Fire at this hex" and "Preview shot" entries. An IFE shot makes no To Hit DR: it attacks on
 * the IFT like a MG (C2.29), and a Covered Arc change is a DRM on that IFT DR.
 */
export function gunShotHints(targetType: TargetType, turns: boolean): { fire: string; preview: string } {
  if (targetType === 'IFE')
    return {
      fire: turns ? 'The target is outside the Covered Arc: the Gun turns first (a DRM on the IFT)' : "Attack this hex on the IFT with the Gun's IFE: no To Hit DR",
      preview: 'Show FP, column and DRM in the panel first',
    };
  return { fire: turns ? 'The target is outside the Covered Arc: the Gun turns first (To Hit DRM)' : 'Roll To Hit against this hex', preview: 'Show the To Hit number and DRM in the panel first' };
}

/** An IFE shot as the composer shows it: an attack on the IFT, so FP, column and DRM, as the fire preview shows them. */
export interface IfePreview {
  illegal: string | null;
  fp: number;
  column: number | null;
  /** The attack's DRM, and the range over the targets with each one's own (A5.131, A22.4). */
  drm: number;
  drmRange: { lo: number; hi: number };
  parts: string[];
}

/**
 * What an IFE shot would do (ASLRB C2.29; SK4 6.8): it is resolved on the IFT like a MG, through the ordinary fire
 * procedure, with the declaration the engine builds for it (`ifeDeclaration`: the Gun alone, its Covered Arc change, the
 * second SMC firing it with its holder). The same attack the resolution reads, before the LOS is checked (A6.11).
 */
export function ifePreview(env: QueryEnv, shot: OrdnanceShot, mode: FireMode, side: SideId, moving?: PieceId[]): IfePreview {
  const illegal = env.query('ordnance.illegal', { shot, mode, side, ...(moving ? { moving } : {}) }, null);
  const ms = moving ? moveState(env) : null;
  const view = ms ? firstFireView(env, ms, shot.target) : null;
  const sc = shotContext(env, shot, mode, side, moving ? { moving, ...(view ? { movingInfo: movingInfo(env, view) } : {}) } : {});
  const decl = ifeDeclaration(env, shot, sc);
  const attack = { ...buildAttack(env, decl, mode, side, moving, view ? movingInfo(env, view) : undefined), hindrance: 0, losBlind: true };
  const fp = attackFp(env, attack);
  // A secret DRM (an unrevealed fortified building) is never previewed, as for any fire.
  const drm = withoutSecrets(env.explain('fire.drm', { attack }, 0));
  return {
    illegal,
    fp,
    column: iftColumn(env, fp),
    drm: drm.value,
    drmRange: targetDrmRange(env, attack, drm.value),
    parts: [...drm.trace.filter((t) => !t.suppressedBy && t.label).map((t) => t.label!), ...targetOwnDrms(env, attack, drm.value)],
  };
}

/**
 * How a SMC possessing a crew-served weapon may fire it (ASLRB A21.13, C9.2), for the Gun's wheel entries:
 * - `pair`: with a second SMC of his Location as a non-qualified MMC, "Fire (9-1 + 8-1, Non-Qualified)". `helpers` are those
 *   who may; with several the second is picked on the map ("+ …" until then). Greyed with the engine's reason when none may.
 * - `light`: a mortar of 82mm or less fired alone as if a light mortar, "Fire (as a light mortar: no Multiple ROF)".
 * - `hero`: a hero's mortar of 82mm or less fired by him as a hero, beside the light-mortar way (ASLRB A15.23): "Fire (as a
 *   hero: Non-Qualified, ROF less one)".
 * Empty when no SMC possesses it, or a hero possesses any other Gun (he fires it alone as any manning unit, A15.23).
 */
export interface SmcGunWay {
  kind: 'pair' | 'light' | 'hero';
  label: string;
  helpers: PieceId[];
  disabled: boolean;
  hint: string;
}
export function smcGunWays(env: QueryEnv, gunId: PieceId, mode: FireMode, side: SideId, engineWhy: string | null): SmcGunWay[] {
  const holder = smcGunHolder(env, gunId);
  if (!holder) return [];
  const why = engineWhy ? humanize(env, engineWhy) : null;
  // "9-1": the SMC's ratings, as the entry names him.
  const short = (id: PieceId) => pieceLabel(env, env.state.pieces[id]!).replace(/^\S+ /, '').split(' ')[0]!;
  if (isHeroLike(env, holder)) {
    // A hero has two ways with a mortar ≤ 82mm (ASLRB A15.23, A21.13 EXC); any other Gun he fires as its crew would.
    if (!heroChoice(env, gunId)) return [];
    // Fired as a light mortar it is a SW until its fire counter comes off: no Gun shot as a hero (ASLRB C5.6, A21.13, C9.2).
    const heroWhy = heroWayIllegal(env, gunId);
    return [
      { kind: 'light', label: 'Fire (as a light mortar: no Multiple ROF)', helpers: [], disabled: !!why, hint: why ?? `${short(holder.id)} fires it as if a light mortar: no Non-Qualified Use penalty, no Covered Arc, a leader may direct it; no Multiple ROF (ASLRB A21.13, C9.2)` },
      { kind: 'hero', label: 'Fire (as a hero: Non-Qualified, ROF less one)', helpers: [], disabled: !!(why ?? heroWhy), hint: why ?? heroWhy ?? `${short(holder.id)} fires it as a hero, as if captured and fired by an enemy crew: red TH#, +2 To Hit, B# -2, Multiple ROF less one, its Covered Arc; no heroic DRM and no leader directs it (ASLRB A15.23, A21.11)` },
    ];
  }
  const helpers = smcGunHelpers(env, gunId, mode, side);
  const out: SmcGunWay[] = [];
  if (smallMortar(gun(env, env.state.pieces[gunId]!)!))
    out.push({ kind: 'light', label: 'Fire (as a light mortar: no Multiple ROF)', helpers: [], disabled: !!why, hint: why ?? `${short(holder.id)} alone fires it as if a light mortar: no Covered Arc, normal leadership, no Multiple ROF (ASLRB C9.2, A21.13)` });
  const second = helpers.length === 1 ? short(helpers[0]!) : '…';
  const pairWhy = helpers.length ? why : (why ?? (out.length ? 'No other SMC here may fire it with him (ASLRB A21.13)' : null));
  if (helpers.length || !out.length)
    out.push({
      kind: 'pair',
      label: `Fire (${short(holder.id)} + ${second}, Non-Qualified)`,
      helpers,
      disabled: !!pairWhy || !helpers.length,
      hint:
        pairWhy ??
        (helpers.length > 1
          ? `Two SMC fire it as a non-qualified MMC (ASLRB A21.13): then pick the second on the map (right-click his counter in the stack: ${helpers.map(short).join(', ')})`
          : `${short(holder.id)} and ${second} fire it as a non-qualified MMC: non-qualified and captured penalties, no leadership DRM; both have used a SW this phase (ASLRB A21.13, A21.11, A21.12)${gun(env, env.state.pieces[gunId]!)?.ife ? `; its IFE on the IFT too, B# -2 and ROF one less (C2.29)` : ''}`),
    });
  return out;
}

/**
 * The shots of one way a SMC fires his crew-served Gun, for the entry's menu (ASLRB A21.13, A15.23, C9.2): a light mortar's
 * each directed by each leader beside it (C9.2); the pair's and the hero's as the Gun's own, the pair's IFE among them
 * (C2.29 sets no crew condition on IFE). IFE is never Intensive Fire, so `intensive` leaves it out.
 */
export function smcWayShots(env: QueryEnv, gunId: PieceId, w: SmcGunWay, mode: FireMode, intensive: boolean): ShotOption[] {
  if (w.kind === 'light') return directedShotOptions(env, gunId, shotOptions(env, gunId, mode));
  return shotOptions(env, gunId, mode).filter((t) => t.type !== 'IFE' || (w.kind === 'pair' && !intensive));
}

/**
 * The label of the wheel entry that fires a weapon now, for hints that point to it: a SMC's Gun is fired by its first
 * live way ("Fire (9-1 + 8-1, Non-Qualified)", "Fire (as a light mortar: no Multiple ROF)", ASLRB A21.13, C9.2), any other
 * weapon by "Fire <weapon>"; null when nothing fires it now. `engineWhy` is the engine's refusal of the weapon in this phase.
 */
export function fireEntryLabel(env: QueryEnv, weapon: PieceId, mode: FireMode, side: SideId, engineWhy: string | null): string | null {
  if (engineWhy) return null;
  if (smcGunHolder(env, weapon)) return smcGunWays(env, weapon, mode, side, null).find((w) => !w.disabled)?.label ?? null;
  return `Fire ${pieceLabel(env, env.state.pieces[weapon]!).replace(/^\S+ /, '')}`;
}

/**
 * The leaders of a lined-up Gun shot's Location for its "Directed by" picker, each with the engine's reason he may not
 * direct it (null if he may). A SMC's Gun fired by two SMC, or by a hero as a hero, takes no leadership DRM (ASLRB A7.531,
 * A21.13, A15.23), so every leader is greyed with that reason; a light mortar may be directed (C9.2).
 */
export function gunShotDirectors(env: QueryEnv, hex: HexId, shot: { gun: PieceId; targetType: TargetType; helpers?: PieceId[]; asHero?: true }, mode: FireMode, side: SideId): { id: PieceId; label: string; why: string | null }[] {
  const helper = shot.helpers?.length ? shot.helpers[0] : undefined;
  const noDirector = (l: PieceId) =>
    helper !== undefined || shot.asHero ? smcGunShotIllegal(env, { weapon: shot.gun, targetType: shot.targetType, director: l, ...(helper !== undefined ? { helper } : {}), ...(shot.asHero ? { asHero: true as const } : {}) }, mode, side) : null;
  return personnelAt(env, hex, side)
    .filter((p) => defOf(env, p).kind === 'leader')
    .map((l) => ({ id: l.id, label: pieceLabel(env, l).replace(/^\S+ /, ''), why: noDirector(l.id) ?? ordnanceDirectorIllegal(env, shot.gun, l.id, side, shot.targetType) }));
}
