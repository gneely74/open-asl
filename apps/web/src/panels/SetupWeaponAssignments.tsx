import type { Piece, PieceId, QueryEnv, SideId } from '@asl/engine';
import { hexName, mmc, pieceLabel, smc, weaponDropIllegal } from '@asl/rules';
import { humanize } from '../game/describe';
import { t } from '../i18n';

interface Props {
  env: QueryEnv;
  side: SideId;
  units: Piece[];
  weapons: Piece[];
  placements: Record<PieceId, string>;
  assignments: Record<PieceId, PieceId>;
  onAssign(weapon: PieceId, holder: PieceId | null): void;
}

/** Explicit carrier choices also distinguish identical squads sharing a setup hex (#376). */
export function SetupWeaponAssignments({ env, side, units, weapons, placements, assignments, onAssign }: Props) {
  if (!weapons.length) return null;
  const name = (p: Piece, peers: Piece[]) => {
    const same = peers.filter((x) => x.defId === p.defId && x.tags['force'] === p.tags['force']);
    return same.length > 1 ? t('panels.setupWeaponAssignments.nth', { name: pieceLabel(env, p), n: same.findIndex((x) => x.id === p.id) + 1 }) : pieceLabel(env, p);
  };
  return (
    <div className="setup-weapon-assignments">
      <h4>{t('panels.setupWeaponAssignments.title')}</h4>
      <p className="hint">{t('panels.setupWeaponAssignments.hint')}</p>
      {weapons.map((w) => {
        const original = w.loc.kind === 'held' ? env.state.pieces[w.loc.by] : undefined;
        const carriers = units.filter((p) => p.side === side && p.tags['force'] === original?.tags['force'] && (mmc(env, p) || smc(env, p)));
        return (
          <label className="row" key={w.id}>
            <span>{name(w, weapons)}</span>
            <select aria-label={t('panels.setupWeaponAssignments.carrierFor', { weapon: name(w, weapons) })} value={assignments[w.id] ?? ''} onChange={(e) => onAssign(w.id, e.target.value || null)}>
              <option value="">{t('panels.setupWeaponAssignments.inTray')}</option>
              {carriers.map((p) => {
                const at = placements[p.id];
                const why = !at ? t('panels.setupWeaponAssignments.placeFirst') : weaponDropIllegal(env, side, units, placements, assignments, w.id, p.id);
                return <option key={p.id} value={p.id} disabled={!!why}>{name(p, carriers)}{at ? ` — ${hexName(env, at)}` : ''}{why ? ` (${humanize(env, why)})` : ''}</option>;
              })}
            </select>
          </label>
        );
      })}
    </div>
  );
}
