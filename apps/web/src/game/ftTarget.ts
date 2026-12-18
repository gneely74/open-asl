import type { HexId, PieceId, QueryEnv, SideId } from '@asl/engine';
import { FT_CONCEALED_VEHICLE, FT_HIDDEN_VEHICLE, FT_TK, defOf, ftVehicleTargets, hexOfLoc, isCe, isPersonnelDef, isVehicleDef, locOf, statics, vehicle, weaponRange, type Facing, type FireDeclaration } from '@asl/rules';
import { facingsFrom, tkForFacings } from './molotov';
import { t } from '../i18n';

/** A declaration that fires one Flamethrower and nothing else: the only attack that may predesignate an AFV (SK4 4.2). */
export function isLoneFt(env: QueryEnv, decl: FireDeclaration | null): boolean {
  if (!decl || decl.units.length !== 0 || decl.sw.length !== 1) return false;
  const ft = env.state.pieces[decl.sw[0]!];
  return !!ft && (defOf(env, ft) as { type?: string }).type === 'FT';
}

/**
 * The AFVs a lone Flamethrower may predesignate in `hex` when they are all the enemy there that the firing side sees: an
 * attack on the IFT never harms a Buttoned Up AFV, and against one the FT "must predesignate the AFV as the target before
 * making the attack" to roll on the HE & Flame To Kill table (SK4 4.2). Empty when the declaration is not a lone FT or
 * enemy personnel are seen in the hex too (then an IFT attack on them is a real choice). `env` is the firing side's view.
 */
export function ftAfvTargets(env: QueryEnv, decl: FireDeclaration | null, hex: HexId, side: SideId): PieceId[] {
  if (!isLoneFt(env, decl)) return [];
  // Weapons a vehicle or unit holds are `held`, not in the hex; only what stands there counts.
  const enemy = Object.values(env.state.pieces).filter((p) => p.side !== side && p.loc.kind === 'hex' && p.loc.hex === hex);
  if (enemy.some((p) => isPersonnelDef(defOf(env, p)))) return [];
  return enemy.filter((p) => isVehicleDef(defOf(env, p)) && p.tags['wreck'] !== true).map((p) => p.id);
}

/**
 * What a lone Flamethrower may predesignate at `at` that the firing side cannot see (full ASL): the 5/8" "?" there (Q&A [K33]
 * to A22.34: "a concealed AFV" may be predesignated) and a possible hidden vehicle where the card could still let the enemy
 * hold one, within the FT's Long Range (Q&A to A22.34). Each a wheel entry, offered on public conditions only (A12.1 footnote
 * 18), whatever lies beneath; the engine's refusal greys it. `env` is the firing side's view.
 */
export function ftUnseenTargets(env: QueryEnv, decl: FireDeclaration | null, at: HexId, side: SideId): { vsVehicle: PieceId; label: string; hint: string }[] {
  if (!isLoneFt(env, decl)) return [];
  const ft = env.state.pieces[decl!.sw[0]!]!;
  const holder = ft.loc.kind === 'held' ? env.state.pieces[ft.loc.by] : undefined;
  const from = holder?.loc.kind === 'hex' ? holder.loc.hex : undefined;
  const out: { vsVehicle: PieceId; label: string; hint: string }[] = [];
  if (ftVehicleTargets(env, at, side).includes(FT_CONCEALED_VEHICLE))
    out.push({
      vsVehicle: FT_CONCEALED_VEHICLE,
      label: t('game.ftTarget.concealed'),
      hint: t('game.ftTarget.concealedHint'),
    });
  const reach = from && statics(env).map.distance(from, hexOfLoc(at)) <= weaponRange(env, ft.id) * 2;
  if (reach && env.query('fire.vsVehicleTarget', { piece: FT_HIDDEN_VEHICLE, target: at, side }, false))
    out.push({
      vsVehicle: FT_HIDDEN_VEHICLE,
      label: t('game.ftTarget.hidden'),
      hint: t('game.ftTarget.hiddenHint'),
    });
  return out;
}

/**
 * The declaration a hex's wheel offers its lone-FT and MOL entries for: the declared Fire Group aimed at that hex, built as a
 * right-click there would fire it. It never waits for a previewed target: a player who fires straight from the wheel is offered
 * "Flamethrower at <AFV>", the unseen-vehicle entries (Q&A to A22.34) and the MOL entries (ASLRB A22.611, A22.612) as one who
 * previewed first. None before the group is declared, while a Gun or Panzerfaust shot is lined up, or with nothing selected.
 */
export function wheelDecl(o: { fireDecision: boolean; declared: boolean; selected: number; lined: boolean }, build: (at: HexId) => FireDeclaration, at: HexId): FireDeclaration | null {
  return o.fireDecision && o.declared && o.selected > 0 && !o.lined ? build(at) : null;
}

/**
 * The Final TK# a lone FT gets against the AFV `v` from its holder's hex (full ASL: A22.34, C7.34, C7.344, C7.21; D3.2): TK 8,
 * halved at Long Range, +1 CE, +2 Open-Topped, and +1 against the rear Target Facing that hex meets (the rear from the AFV's own
 * hex); the hull or turret hit, and so the facing, from the DR (C3.9). Null when the FT or AFV is not on the map.
 */
export function ftAfvTk(env: QueryEnv, ftId: PieceId, v: PieceId): { text: string; mods: string[] } | null {
  const ft = env.state.pieces[ftId];
  const holder = ft?.loc.kind === 'held' ? env.state.pieces[ft.loc.by] : undefined;
  const from = holder ? locOf(env.state, holder) : null;
  const p = env.state.pieces[v];
  const at = p ? locOf(env.state, p) : null;
  if (!from || !p || !at || !vehicle(env, p)) return null;
  const mods: string[] = [];
  let tk = FT_TK;
  if (statics(env).map.distance(hexOfLoc(from), hexOfLoc(at)) > weaponRange(env, ftId)) {
    tk = Math.floor(tk / 2);
    mods.push(t('game.ftTarget.longRange'));
  }
  if (isCe(p)) {
    tk += 1;
    mods.push(t('game.ftTarget.ce'));
  }
  if (vehicle(env, p)!.openTopped) {
    tk += 2;
    mods.push(t('game.ftTarget.openTopped'));
  }
  const final = (facing: Facing) => env.explain('ft.vsAfv.tk', { vehicle: v, location: 'hull', facing }, tk).value;
  return { text: tkForFacings(final, facingsFrom(env, v, hexOfLoc(from)), t('game.ftTarget.ownHexRear')), mods };
}

/** The full ASL hint of "Flamethrower at <AFV>": this target's Final TK# from the FT's hex, then how the attack goes (A22.34). */
export function ftAfvHint(env: QueryEnv, ftId: PieceId, v: PieceId): string {
  const k = ftAfvTk(env, ftId, v);
  if (!k) return t('game.ftTarget.afvHint', { tk: FT_TK });
  return k.mods.length ? t('game.ftTarget.afvHintFinalMods', { final: k.text, tk: FT_TK, mods: k.mods.join(', ') }) : t('game.ftTarget.afvHintFinal', { final: k.text, tk: FT_TK });
}
