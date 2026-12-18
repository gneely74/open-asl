import { CounterPortrait } from '../game/CounterPortrait';
import { useState, type CSSProperties } from 'react';
import { woundedHeroFace } from '../game/heatOfBattle';
import { controlLine } from '../game/victory';
import type { HexId, Piece, PieceId, QueryEnv } from '@asl/engine';
import { isCz, leaderName, czAt, entrenchmentAt, entrenchmentName, entrenchmentRoom, hexName, isEntrenched, locKey, realConcealedAt, stunLabel } from '@asl/rules';
import { AMMO_NAME, haltedUnits, hexOfLoc, isCaveLoc, ppOf, terrainOf, acquisitionsAt, ammoOut, coveredArc, defOf, fireMarker, gunIdent, isWeaponDef, levelOfLoc, locOf, locationsOf, moveState, shownFireMarker, smokeDrm, smokeGrenades, stackOrder, swHeldBy, unitsInHex, unpossessedWeaponsAt, unpossessedWeaponsInHex, type Statics } from '@asl/rules';
import { counterImage, hasBack, markerImage } from '../game/assets';
import { ownCzNote, qmarkArt, standInNote } from '../game/cz58Entries';
import { counterNotes, latwToHit } from '../game/counterNotes';
import { defLabel, nationName, pieceLabel } from '../game/describe';
import { smoke58Chits } from '../game/smoke';
import { StunCase } from '../game/StunCase';
import { isUninspectedStandIn, type LastSeenBook } from '../game/lastSeen';
import { UninspectedRow } from './UninspectedCard';
import { sniperCounters } from '../game/sniper';
import { t, tx, type MessageKey } from '../i18n';

interface Props {
  env: QueryEnv;
  hex: HexId | null;
  selected: Set<PieceId>;
  onToggle(id: PieceId): void;
  actingSide?: string;
  /**
   * A carried SW goes wherever its holder goes (movement, advance, rout), so its row shows the holder's tick;
   * only when firing is it ticked on its own (fired with its holder's FP or held back).
   */
  swWithHolder?: boolean;
  /** The fortified Locations this viewer may know of, with the hexes their Breaches face (ASLRB B23.9, B23.9221). */
  fortified?: { loc: string; breached: string[] }[];
  /** What this seat was last shown of the enemy stacks it may not inspect (full ASL A12.16). */
  lastSeen?: LastSeenBook;
}

const STATUS = [
  ['broken', 'panels.stackInspector.statusBroken'],
  ['dm', 'panels.stackInspector.statusDm'],
  // Full ASL (ASLRB A19.12, A10.8).
  ['disrupted', 'panels.stackInspector.statusDisrupted'],
  ['fanatic', 'panels.stackInspector.statusFanatic'],
  ['pinned', 'panels.stackInspector.statusPinned'],
  ['cx', 'panels.stackInspector.statusCx'],
  ['wounds', 'panels.stackInspector.statusWounded'],
  // SSR (LMA5 SSR 4): a leader pinned for the rest of the game.
  ['relieved', 'panels.stackInspector.statusRelieved'],
  ['malf', 'panels.stackInspector.statusMalf'],
  ['intensive', 'panels.stackInspector.statusIntensive'],
  ['emplaced', 'panels.stackInspector.statusEmplaced'],
  ['hip', 'panels.stackInspector.statusHip'],
  ['concealed', 'panels.stackInspector.statusConcealed'],
  ['banzai', 'panels.stackInspector.statusBanzai'],
  // Full ASL Human Wave (ASLRB A25.23, A25.2321).
  ['humanWave', 'panels.stackInspector.statusHumanWave'],
  ['hwRange', 'panels.stackInspector.statusHwRange'],
  ['caLocked', 'panels.stackInspector.statusCaLocked'],
  ['hazardous', 'panels.stackInspector.statusHazardous'],
  // Full ASL: Temporarily Immobilized for the Player Turn (ASLRB A4.8).
  ['ti', 'panels.stackInspector.statusTi'],
  ['wa', 'panels.stackInspector.statusWa'],
  ['manhandled', 'panels.stackInspector.statusManhandled'],
  // Full ASL: what a unit or leader did this RPh, so his other RPh actions are closed (ASLRB A1.31, A1.32, A3.1, A10.7).
  ['rphAction', 'panels.stackInspector.statusRphAction'],
  // SK3 vehicles.
  ['ce', 'panels.stackInspector.statusCe'],
  ['motion', 'panels.stackInspector.statusMotion'],
  ['bog', 'panels.stackInspector.statusBog'],
  ['immob', 'panels.stackInspector.statusImmob'],
  ['dugIn', 'panels.stackInspector.statusDugIn'],
  ['shock', 'panels.stackInspector.statusShock'],
  ['stun', 'panels.stackInspector.statusStun'],
  ['recall', 'panels.stackInspector.statusRecall'],
  ['wreck', 'panels.stackInspector.statusWreck'],
  ['bff', 'panels.stackInspector.statusBff'],
  ['lowAmmo', 'panels.stackInspector.statusLowAmmo'],
  ['maDisabled', 'panels.stackInspector.statusMaDisabled'],
  ['stalled', 'panels.stackInspector.statusStalled'],
] as const satisfies readonly (readonly [string, MessageKey])[];
/** A vehicular MG piece: part of its vehicle, not a counter of its own. */
const isFixedMg = (d: { kind: string; fixed?: boolean }) => d.kind === 'sw' && !!d.fixed;
/** The hexspines' compass names, clockwise from the north-east: a Covered Arc's direction. */
const SPINE_NAME = [
  'panels.stackInspector.spineNe',
  'panels.stackInspector.spineE',
  'panels.stackInspector.spineSe',
  'panels.stackInspector.spineSw',
  'panels.stackInspector.spineW',
  'panels.stackInspector.spineNw',
] as const satisfies readonly MessageKey[];
/** A hexspine's compass name ("undefined", as before, for a direction out of range). */
const spineName = (i: number) => {
  const key = SPINE_NAME[i];
  return key ? t(key) : String(key);
};
/** The chit colour of each nationality's own markers (CE, the hidden "?"), as the board draws them (art/markers). */
const CHIT: Record<string, string> = { ge: '#97d0f5', ru: '#d78f1e', am: '#cad842', br: '#e5d0a5', it: '#aab0b5', al: '#8aefc2' };
/** Where the board's marker for a status says something more particular (Mired, not Bogged; Unconfirmed Kill, not Shocked). */
const VALUE_LABEL = {
  'rphAction-rally': 'panels.stackInspector.rallied',
  'rphAction-transfer': 'panels.stackInspector.transferred',
  'rphAction-deploy': 'panels.stackInspector.deployed',
  'rphAction-recombine': 'panels.stackInspector.recombined',
  'bog-mired': 'panels.stackInspector.mired', 'shock-uk': 'panels.stackInspector.unconfirmedKill' } as const satisfies Record<string, MessageKey>;
/** A status tag's text: the status's own, or the more particular one its value has (`VALUE_LABEL`). */
const tagLabel = <L extends MessageKey>(k: string, value: unknown, label: L) => {
  const key = `${k}-${String(value)}`;
  return key in VALUE_LABEL ? VALUE_LABEL[key as keyof typeof VALUE_LABEL] : label;
};
// 'opp': full ASL's Bounding Fire counter on an Opportunity Firer (ASLRB A7.25).
const FIRE_LABEL = { prep: 'panels.stackInspector.prepFire', adv: 'panels.stackInspector.advancingFire', first: 'panels.stackInspector.firstFire', final: 'panels.stackInspector.finalFire', opp: 'panels.stackInspector.opportunityFire' } as const satisfies Record<string, MessageKey>;

const NONE: ReadonlySet<PieceId> = new Set();

export function StackInspector({ env, hex, selected, onToggle, actingSide, swWithHolder = false, fortified = [], lastSeen }: Props) {
  // Counters turned over to look at their other side: a view only, never the piece's state, and forgotten with the hex.
  const [turned, setTurned] = useState<{ hex: HexId | null; ids: ReadonlySet<PieceId> }>({ hex, ids: NONE });
  // A new hex starts every counter face up again, and coming back to this one does not turn them over again.
  if (turned.hex !== hex) setTurned({ hex, ids: NONE });
  const turnedHere = turned.hex === hex ? turned.ids : NONE;
  const turnOver = (id: PieceId) =>
    setTurned((t) => {
      const ids = new Set(t.hex === hex ? t.ids : NONE);
      if (!ids.delete(id)) ids.add(id);
      return { hex, ids };
    });
  if (!hex) {
    return (
      <section className="panel inspector">
        <h3>{t('panels.stackInspector.title')}</h3>
        <p className="muted">{t('panels.stackInspector.noHex')}</p>
      </section>
    );
  }
  const map = (env.statics as Statics).map;
  const h = map.hex(hex);
  const off = !h && !!map.offboardHex(hex);
  // Offboard entry hexes hold units waiting to enter.
  const here = off
    ? Object.values(env.state.pieces).filter((p) => p.loc.kind === 'offboard' && p.loc.hex === hex && !isWeaponDef(defOf(env, p)))
    : unitsInHex(env, hex);
  // Read from the top of each side's stack down, as the board stacks it: a vehicle at the bottom, a leader on
  // the MMC he is stacked on (SK1 3.8), and each unit's SW above it (ASLRB A4.43: a SW belongs to the unit beneath it).
  const isVeh = (p: Piece) => defOf(env, p).kind === 'vehicle';
  // Units halted for this Game Turn by a card's once-per-game dr, with the rule's name.
  const halted = haltedUnits(env);
  const units = [...new Set(here.map((p) => p.side))]
    .sort()
    .flatMap((side) => {
      const mine = here.filter((p) => p.side === side);
      return [...mine.filter(isVeh), ...stackOrder(env, mine.filter((p) => !isVeh(p)))].reverse();
    })
    // Full ASL: a Guard's prisoners listed directly above it (ASLRB A20.5), read-only.
    .flatMap((u) => [...Object.values(env.state.pieces).filter((x) => x.loc.kind === 'guarded' && x.loc.by === u.id).sort((a, b) => (a.id < b.id ? -1 : 1)), u]);
  /** A unit's SW, top first: a SW lies above the Gun it is possessed with. */
  const heldTopDown = (u: Piece) =>
    swHeldBy(env.state, u.id)
      .filter((w) => !isFixedMg(defOf(env, w)))
      .sort((a, b) => Number(defOf(env, a).kind === 'gun') - Number(defOf(env, b).kind === 'gun'));
  const loose = off ? [] : unpossessedWeaponsInHex(env, hex);
  // The enemy's concealed stacks (SK4 8.3.2): one "?" counter each, nothing to inspect beneath it.
  // An enemy's "?" stand-ins; a full ASL side's own "?" counters are listed once, with how many are Dummies (A12.11).
  const standIns = off ? [] : Object.values(env.state.pieces).filter((p) => p.loc.kind === 'hex' && p.loc.hex === hex && defOf(env, p).kind === 'unknown' && !isCz(p) && !isUninspectedStandIn(p));
  // Full ASL: an enemy stack this seat may not inspect (A12.16): its top counter is listed, the rest is this one row.
  const uninspected = off ? [] : Object.values(env.state.pieces).filter((p) => p.loc.kind === 'hex' && p.loc.hex === hex && isUninspectedStandIn(p));
  const ownCz = off ? [] : Object.values(env.state.pieces).filter((p) => p.loc.kind === 'hex' && p.loc.hex === hex && isCz(p));
  const ownCzBySide = [...new Set(ownCz.map((p) => p.side))].map((side) => {
    const loc = locKey(ownCz.find((p) => p.side === side)!.loc as never);
    const n = czAt(env, loc, side).length;
    const real = realConcealedAt(env, loc, side).length;
    const dummies = real ? n - 1 : n;
    const dummyWords = t('panels.stackInspector.dummies', { count: dummies });
    const head = real
      ? dummies
        ? t('panels.stackInspector.ownCzDummiesOver', { n, dummies: dummyWords, count: real })
        : t('panels.stackInspector.ownCzOver', { n, count: real })
      : dummies
        ? t('panels.stackInspector.ownCzDummyStack', { n, dummies: dummyWords })
        : t('panels.stackInspector.ownCzEmpty', { n });
    return { side, piece: ownCz.find((p) => p.side === side)!, text: `${head}${ownCzNote(env, loc, side)}` };
  });
  const qmarkOf = (p: Piece) => markerImage(`${qmarkArt(p, (env.statics as Statics).scenario.ruleset === 'full-asl')}-${(env.statics as Statics).scenario.sides.find((x) => x.side === p.side)?.nationality ?? defOf(env, p).nationality}`);
  const markers = env.state.hexMarkers[hex] ?? {};
  // Full ASL: a building hex with upper levels is listed Location by Location, the highest first (ASLRB A2.8).
  const locs = off ? [hex] : [...locationsOf(env, hex)].reverse();
  const acquired = off ? [] : acquisitionsAt(env, hex);
  // No Motion counter on the vehicle while it moves (ASLRB D2.4).
  const moving = moveState(env)?.units[0];

  /**
   * A SW's ROF, and its B# when lowered, for the unit holding it: Inexperienced (SK1 5.4), captured (SK1 5.5), a Japanese
   * MMG/HMG/ATR in a squad's hands (SK4 8.1.8.2). The hover names the reasons.
   */
  const swUse = (p: Piece, printedRof?: number) => {
    const user = p.loc.kind === 'held' ? p.loc.by : undefined;
    const b = env.explain('sw.breakdown', { sw: p.id, ...(user ? { user } : {}) }, null);
    const rof = env.explain('sw.rof', { sw: p.id, ...(user ? { user } : {}) }, 0);
    const why = [...b.trace, ...rof.trace].filter((t) => t.label && !t.suppressedBy && !t.secret && t.before !== t.after).map((t) => `${t.label}${t.ref ? ` (${t.ref})` : ''}`);
    const lowered = why.length > 0;
    const text = `${rof.value ? ` ${t('panels.stackInspector.rof', { n: rof.value })}` : printedRof ? ` ${t('panels.stackInspector.noRof')}` : ''}${lowered && b.value !== null ? ` ${t('panels.stackInspector.breakdown', { n: b.value })}` : ''}`;
    const reasons = [...new Set(why)].join('; ');
    return lowered ? (
      <span className="sw-lowered" title={user ? t('panels.stackInspector.loweredFor', { unit: pieceLabel(env, env.state.pieces[user]), reasons }) : t('panels.stackInspector.loweredWeapon', { reasons })}>
        {text}
      </span>
    ) : (
      text
    );
  };

  const row = (p: Piece, nested = false) => {
    const d = defOf(env, p);
    // A prisoner shows its prisoner face, the back of its white counter (ASLRB A20.5); a Set DC its Set side (A23.7).
    const flipped = p.tags['broken'] === true || (p.tags['malf'] === true && d.kind !== 'vehicle') || p.tags['wreck'] === true || p.loc.kind === 'guarded' || p.tags['prisoner'] === true || woundedHeroFace(p) || p.tags['dcSet'] === true;
    // Turned over, the counter shows its other face: the back of one showing its front, the front of one already flipped.
    const turn = hasBack(p.defId);
    const showsBack = flipped !== (turn && turnedHere.has(p.id));
    const img = counterImage(p.defId, showsBack);
    const fire = shownFireMarker(p);
    const mine = p.side === actingSide;
    const holder = swWithHolder && nested && p.loc.kind === 'held' ? p.loc.by : undefined;
    const ticked = selected.has(holder ?? p.id);
    return (
      <li key={p.id} className={`piece ${nested ? 'nested' : ''} ${ticked ? 'sel' : ''} ${p.tags['broken'] === true ? 'broken' : ''}`} title={holder ? t('panels.stackInspector.carried') : undefined}>
        <label>
          <input type="checkbox" disabled={!mine || !!holder} checked={ticked} onChange={() => onToggle(p.id)} />
          {img && turn ? (
            <button
              type="button"
              className={`turn-over ${turnedHere.has(p.id) ? 'on' : ''}`}
              aria-pressed={turnedHere.has(p.id)}
              title={t(showsBack ? 'panels.stackInspector.showFront' : 'panels.stackInspector.showBack')}
              onClick={(e) => {
                // Inside the row's label: turning the counter over must not tick the unit too.
                e.preventDefault();
                turnOver(p.id);
              }}
            >
              <CounterPortrait env={env} piece={p} src={img} />
            </button>
          ) : img ? (
            <CounterPortrait env={env} piece={p} src={img} />
          ) : (
            <span className="noimg" />
          )}
          <span className="pname" title={d.kind === 'unknown' ? undefined : counterNotes(d).join(' · ')}>
            {/* An Unarmed counter has no nationality of its own: its side's (ASLRB A20.5). */}
            {(() => {
              const nat = d.nationality === 'x' ? ((env.statics as Statics).scenario.sides.find((x) => x.side === p.side)?.nationality ?? d.nationality) : d.nationality;
              return <span className={`nat nat-${nat}`}>{nationName(env, nat)}</span>;
            })()} {defLabel(d)}{leaderName(env, p) && ` (${leaderName(env, p)})`}
            {/* A weapon lies above the unit holding it (A4.43); where its side has several units here, the holder is named. */}
            {nested && p.loc.kind === 'held' && units.filter((u) => u.side === p.side && u.loc.kind !== 'guarded').length > 1 && env.state.pieces[p.loc.by] && (
              <span className="muted small held-by"> · held by the {defLabel(defOf(env, env.state.pieces[p.loc.by]!))}{leaderName(env, env.state.pieces[p.loc.by]!) ? ` (${leaderName(env, env.state.pieces[p.loc.by]!)})` : ''} below</span>
            )}
            {d.kind === 'sw' && <span className="muted small"> {d.fp}-{d.range}{swUse(p, d.rof)} {t('panels.stackInspector.pp', { n: ppOf(env, p) })}{p.tags['disassembled'] ? ` · ${t('panels.stackInspector.disassembled')}` : ''}{d.latw ? ` · ${latwToHit(d.latw.th)}` : ''}</span>}
            {d.kind === 'vehicle' && (
              <span className="muted small">
                {' '}
                {gunIdent(env, p) ? `${gunIdent(env, p)} · ` : ''}{t('panels.stackInspector.mp', { n: d.mp })} · {t('panels.stackInspector.af', { front: d.af.hull.front, side: d.af.hull.side })}{d.ma ? ` · ${d.ma.caliber}${d.ma.barrel ?? ''}${d.ma.rof ? ` ${t('panels.stackInspector.rof', { n: d.ma.rof })}` : ''}` : ''}
                {p.tags['vca'] !== undefined ? ` · ${t('panels.stackInspector.vca', { dir: spineName(Number(p.tags['vca'])) })}` : ''}
                {d.turret !== 'NT' && p.tags['ca'] !== undefined && p.tags['ca'] !== p.tags['vca'] ? ` · ${t('panels.stackInspector.tca', { dir: spineName(Number(p.tags['ca'])) })}` : ''}
                {p.tags['acqHex'] ? ` · ${t('panels.stackInspector.acquiredHex', { hex: hexName(env, String(p.tags['acqHex'])), level: String(p.tags['acqLevel']) })}` : ''}
              </span>
            )}
            {d.kind === 'gun' && (
              <span className="muted small">
                {' '}
                {t('panels.stackInspector.gun', { gun: gunIdent(env, p) })} · {d.rof ? `${t('panels.stackInspector.rof', { n: d.rof })} ` : ''}{d.ife ? `${t('panels.stackInspector.ife', { n: d.ife })} ` : ''}· {t('panels.stackInspector.ca', { dir: spineName(coveredArc(p)) })}{p.tags['acqHex'] ? ` · ${t('panels.stackInspector.acquiredHex', { hex: hexName(env, String(p.tags['acqHex'])), level: String(p.tags['acqLevel']) })}` : ''}
              </span>
            )}
            {p.loc.kind === 'hex' && d.kind !== 'vehicle' && d.kind !== 'sw' && (() => {
              // Full ASL: beneath the foxhole or trench of the hex, or on top of it (ASLRB B27.1, B27.13; the counter as this viewer knows it).
              const ent = entrenchmentAt(env, p.loc.hex);
              if (!ent) return null;
              const room = entrenchmentRoom(env, p.loc.hex, p.side);
              return (
                <span className={`muted small ent ${isEntrenched(p) ? 'beneath' : 'ontop'}`}>
                  {' '}
                  · {isEntrenched(p) ? t('panels.stackInspector.beneath', { name: entrenchmentName(ent) }) : `${t('panels.stackInspector.onTop', { name: entrenchmentName(ent) })} · ${room && room.se > 0 ? t('panels.stackInspector.room', { count: room.se }) : t('panels.stackInspector.full')}`}{typeof p.tags['labor'] === 'string' ? ` · ${t('panels.stackInspector.labor', { labor: String(p.tags['labor']).replace(/^.*@/, '') })}` : ''}
                </span>
              );
            })()}
          </span>
        </label>
        <span className="tags">
          {STATUS.filter(([k]) => p.tags[k] && !(k === 'motion' && p.id === moving) && !(k === 'rphAction' && typeof p.tags[k] !== 'string')).map(([k, label]) => (
            <span
              key={k}
              className={`tag tag-${k}${typeof p.tags[k] === 'string' ? ` tag-${k}-${p.tags[k]}` : ''}${d.kind === 'vehicle' ? ` vehicle-${k}` : ''}`}
              style={k === 'ce' || k === 'hip' ? ({ '--chit': CHIT[d.nationality] } as CSSProperties) : undefined}
            >
              {k === 'stun' ? <StunCase text={stunLabel(p)} /> : k === 'concealed' && (env.statics as Statics).scenario.ruleset === 'full-asl' ? t('panels.stackInspector.concealedFull') : t(tagLabel(k, p.tags[k], label))}
            </span>
          ))}
          {p.loc.kind === 'hex' && p.tags['prepared'] === p.loc.hex && (
            <span className="tag tag-dugIn" title={t('panels.stackInspector.preparedTitle')}>
              {t('panels.stackInspector.statusDugIn')}
            </span>
          )}
          {ammoOut(p).length > 0 && <span className="tag tag-malf">{t('panels.stackInspector.outOf', { ammo: ammoOut(p).map((k) => AMMO_NAME[k]).join(', ') })}</span>}
          {halted.has(p.id) && (
            <span className="tag tag-pinned" title={t('panels.stackInspector.haltedTitle')}>
              {t('panels.stackInspector.halted', { rule: halted.get(p.id) ?? '' })}
            </span>
          )}
          {/* A unit that fired only its SW keeps its own FP until the phase ends (SK4 4.0), when the marker goes on. */}
          {fire && fire !== 'bff' && (fireMarker(p) || d.kind === 'sw' ? <span className={`tag tag-fire-${fire}`}>{t(FIRE_LABEL[fire])}</span> : <span className={`tag tag-fire-${fire}`} title={t('panels.stackInspector.swFiredTitle')}>{t('panels.stackInspector.swFired')}</span>)}
        </span>
      </li>
    );
  };

  // Full ASL Snipers: a Sniper counter is no unit (ASLRB A14.01), but it stands in the hex and is listed with it (A14.2, A14.31).
  const scen = (env.statics as Statics).scenario;
  const snipers = sniperCounters(env.state, scen.sides).filter((c) => c.hex === hex);
  const snipersHere = snipers.map((c) => {
    const san = (env.state.ext['asl.sniper'] as { sides?: Record<string, { san?: number }> } | undefined)?.sides?.[c.side]?.san;
    const nat = scen.sides.find((x) => x.side === c.side)?.nationality ?? '';
    return (
      <li key={`sniper-${c.side}`} className="sniper-row">
        <img src={markerImage(c.art) ?? ''} alt="" width={40} height={40} draggable={false} />
        <span className="label">
          {tx('panels.stackInspector.sniper', { nation: <span className={`nat nat-${nat}`}>{nationName(env, nat)}</span> })}
          <span className="muted small">{` · ${t('panels.stackInspector.san', { san: san ?? '?' })}`}</span>
          {c.pinned && (
            <span className="tag tag-pinned" title={t('panels.stackInspector.sniperPinnedTitle')}>
              {t('panels.stackInspector.statusPinned')}
            </span>
          )}
        </span>
      </li>
    );
  });

  return (
    <section className="panel inspector">
      <h3>
        {hexName(env, hex)} <span className="muted">{off ? t('panels.stackInspector.offboard') : h ? terrainOf(env, h.id).name : ''}{h?.features.length ? ` · ${h.features.join(', ')}` : ''}{h?.elevation ? ` · ${t('panels.stackInspector.hexLevel', { level: h.elevation })}` : ''}{locs.some(isCaveLoc) ? ` · ${t('panels.stackInspector.caveHex')}` : locs.length > 1 ? ` · ${t(h?.building?.upper === 2 ? 'panels.stackInspector.multiStory' : 'panels.stackInspector.twoStory')}` : ''}</span>
      </h3>
      {!off && controlLine(env, hex) && <p className="muted small hex-control">{controlLine(env, hex)}</p>}
      {!!h && fortified.some((f) => hexOfLoc(f.loc) === h.id) && (
        <div className="hexmarkers">
          {fortified
            .filter((f) => hexOfLoc(f.loc) === h.id)
            .map((f) => (
              <span key={f.loc} className="tag tag-fortified">
                {levelOfLoc(f.loc) ? t('panels.stackInspector.fortifiedLevel', { level: levelOfLoc(f.loc) }) : t('panels.stackInspector.fortifiedGround')}{f.breached.length ? ` · ${t('panels.stackInspector.breached', { hexes: f.breached.map((x) => hexName(env, x)).join(', '), count: f.breached.length })}` : ''}
              </span>
            ))}
        </div>
      )}
      {(Object.keys(markers).length > 0 || acquired.length > 0) && (
        <div className="hexmarkers">
          {acquired.map((a) => (
            <span key={a.gun.id} className="tag tag-acq">{t(a.type === 'ATT' ? 'panels.stackInspector.acquiredArea' : 'panels.stackInspector.acquired', { level: a.level, gun: gunIdent(env, a.gun) })}</span>
          ))}
          {smokeGrenades(markers) > 0 ? <span className="tag tag-smoke">{smokeGrenades(markers) > 1 ? `${smokeGrenades(markers)} Smoke grenades (+2 each)` : 'Smoke grenades (+2)'}</span> : null}
          {smoke58Chits(markers).map((c, i) => <span key={`s58-${i}`} className="tag tag-smoke">{c.label}</span>)}
          {smokeGrenades(markers) + smoke58Chits(markers).length > 1 ? <span className="tag tag-smoke">{t('panels.stackInspector.smokeAll', { drm: smokeDrm(env, hex) })}</span> : null}
          {markers['cc'] ? <span className="tag tag-cc">{t('panels.stackInspector.closeCombat')}</span> : null}
          {markers['melee'] ? <span className="tag tag-melee">{t('panels.stackInspector.melee')}</span> : null}
          {markers['residualFp'] ? <span className="tag tag-rfp">{t('panels.stackInspector.residual', { fp: String(markers['residualFp']) })}</span> : null}
        </div>
      )}
      {ownCzBySide.length > 0 && (
        <ul className="pieces">
          {ownCzBySide.map((c) => (
            <li key={`cz-${c.side}`} className="piece unknown" title={t('panels.stackInspector.ownCzTitle')}>
              <label>
                <input type="checkbox" disabled />
                {qmarkOf(c.piece) ? <img src={qmarkOf(c.piece)!} alt="" width={36} height={36} /> : <span className="noimg" />}
                <span className="pname">
                  {c.text}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {uninspected.length > 0 && (
        <ul className="pieces">
          {uninspected.map((p) => (
            <li key={p.id} className="piece unknown" title={t('panels.stackInspector.uninspectedTitle')}>
              <label>
                <input type="checkbox" disabled />
                <UninspectedRow env={env} standIn={p} book={lastSeen} />
              </label>
            </li>
          ))}
        </ul>
      )}
      {standIns.length > 0 && (
        <ul className="pieces">
          {standIns.map((p) => (
            <li key={p.id} className="piece unknown" title={t((env.statics as Statics).scenario.ruleset === 'full-asl' ? 'panels.stackInspector.standInTitleFull' : 'panels.stackInspector.standInTitle')}>
              <label>
                <input type="checkbox" disabled />
                {qmarkOf(p) ? <img src={qmarkOf(p)!} alt="" width={36} height={36} /> : <span className="noimg" />}
                <span className="pname">
                  {tx('panels.stackInspector.concealedStack', { nation: <span className={`nat nat-${(env.statics as Statics).scenario.sides.find((x) => x.side === p.side)?.nationality ?? ''}`}>{nationName(env, (env.statics as Statics).scenario.sides.find((x) => x.side === p.side)?.nationality ?? '')}</span> })}
                  <span className="muted small">
                    {(env.statics as Statics).scenario.ruleset === 'full-asl'
                      ? `${typeof p.tags['counters'] === 'number' ? ` · ${t('panels.stackInspector.countersHigh', { count: p.tags['counters'] })}` : ''}${standInNote(p)} · ${t('panels.stackInspector.notKnown')}`
                      : `${typeof p.tags['counters'] === 'number' ? ` · ${t('panels.stackInspector.oneOver', { count: p.tags['counters'] })}` : ''} · ${t('panels.stackInspector.cannotInspect')}`}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {locs.length < 2 ? (
        <ul className="pieces">
          {units.map((u) => [...heldTopDown(u).map((s) => row(s, true)), row(u)])}
          {/* An unpossessed weapon: its own row (an <li> already). */}
          {loose.map((s) => row(s))}
          {snipersHere}
          {units.length === 0 && loose.length === 0 && standIns.length === 0 && uninspected.length === 0 && ownCzBySide.length === 0 && snipers.length === 0 && <li className="muted">{t('panels.stackInspector.empty')}</li>}
        </ul>
      ) : (
        [
          // The counter is part of every Location of its hex (A14.31): listed once, above them.
          snipers.length > 0 && (
            <ul key="snipers" className="pieces">
              {snipersHere}
            </ul>
          ),
          ...locs.map((loc) => {
          const level = levelOfLoc(loc);
          const inLoc = units.filter((u) => locOf(env.state, u) === loc);
          const looseHere = unpossessedWeaponsAt(env, loc);
          const m = env.state.hexMarkers[loc] ?? {};
          return (
            <div key={loc} className={`loc-section ${level ? 'upper' : 'ground'}`}>
              <h4 className="loc-head">
                {level ? <img src={markerImage(`Lev${level}`) ?? ''} alt="" width={18} height={18} /> : null}
                {isCaveLoc(loc) ? <img src={markerImage('Cave') ?? ''} alt="" width={18} height={18} /> : null}
                {isCaveLoc(loc) ? t('panels.stackInspector.caveLocation') : level ? t('panels.stackInspector.level', { level }) : locs.some(isCaveLoc) ? t('panels.stackInspector.hill', { level: h?.elevation ?? 1 }) : t('panels.stackInspector.groundLevel')}
                {level && m['melee'] ? <span className="tag tag-melee">{t('panels.stackInspector.melee')}</span> : null}
                {level && m['cc'] ? <span className="tag tag-cc">{t('panels.stackInspector.closeCombat')}</span> : null}
              </h4>
              <ul className="pieces">
                {inLoc.map((u) => [...heldTopDown(u).map((s) => row(s, true)), row(u)])}
                {/* An unpossessed weapon: its own row (an <li> already). */}
                {looseHere.map((s) => row(s))}
                {inLoc.length === 0 && looseHere.length === 0 && <li className="muted">{t('panels.stackInspector.empty')}</li>}
              </ul>
            </div>
          );
          }),
        ]
      )}
    </section>
  );
}
