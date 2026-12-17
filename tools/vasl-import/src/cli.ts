/**
 * VASL import.
 *
 *   pnpm --filter @asl/vasl-import import -- --vmod <path|url> --board y=<path|url> --board z=<path|url>
 *
 * Writes art (counters, markers, boards as webp) to apps/web/art/ and derived data (counter
 * defs, asset manifest, board terrain + LOS rasters) to packages/content/src/generated/. Both
 * are committed and redistributed under the LGPL-2.1, like the VASL sources they come from
 * (see NOTICE.md).
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { unzipSync } from 'fflate';
import { TO_HIT, toHitKey } from '@asl/content';
import { buildCounters, gunSlots, pieceInfos, pieceSlots } from './counters';
import { parseVehicleSvg, vehicleSlots } from './vehicles';
import type { MmcDef, VehicleDef } from '@asl/rules';
import { decodeLosData, deriveBoard } from './boards';
import { layeredMarker, layeredSvgMarker, offsetLayeredMarker, rasterizeCounter, skCaveMarker, toWebp } from './raster';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const cacheDir = join(root, 'tools/vasl-import/cache');
const artDir = join(root, 'apps/web/art');
const genDir = join(root, 'packages/content/src/generated');

const DEFAULTS = {
  vmod: 'https://github.com/vasl-developers/vasl/releases/download/v6.7.3/vasl-6.7.3.vmod',
  board: (b: string) => `https://raw.githubusercontent.com/vasl-developers/vasl/develop/boards/bdFiles/bd${b}`,
};

/** SK1 + SK2 nationalities (British, Allied Minor, Italian), the Guns and the markers the client needs. */
const NATIONALITIES = ['ge', 'ru', 'am', 'br', 'al', 'it', 'ja'];
/**
 * Guns to import: every Gun of these nationalities with a row on the ASLSK To Hit Chart (`TO_HIT`),
 * where a mortar row (Area Target Type only) only fits a Mortar and a Gun row only a non-Mortar.
 */
const keepGun = (def: import('@asl/rules').GunDef) => {
  const row = TO_HIT[toHitKey(def)];
  if (!row) return false;
  return (row.fp.itt === undefined) === (def.type === 'MTR');
};
/** Light Mortar SW (SK4 4.5) with a row on the ASLSK To Hit Chart: German and Russian 50*, American 60*, British 51, Italian 45*, Allied Minor 46*. */
const MORTARS = ['geMTR', 'ruMTR', 'amMTR', 'brMTR', 'itMTR', 'alMTR46', 'jaMTR'];
/** Light Anti-Tank Weapons (SK4 4.4) with their own To Hit Table on the counter back: the American Bazookas and the German Panzerschreck. */
const LATW = ['amBAZ43', 'amBAZ44', 'amBAZ45', 'gePSK', 'brPIAT', 'gePF'];
/** Vehicles to import (SK3), by VASL piece name; add a card's vehicles here as scenarios are encoded. */
/** Boards whose committed art is the asl-players.net high-resolution redraw, not VASL's: the import leaves it alone. */
const REDRAWN_BOARDS = new Set(['m', 'n', 'o', 't', 'u', 'v', 'w', 'x', 'y', 'z']);

const VEHICLES = ['T-34 M43', 'T-34 M41', 'PzKw VIE', 'PzKw IVF2', 'PzKw IVH', 'PSW 234/1', 'StuH 42', 'StuG IIIG (L)', 'PzKw IIIN', 'Sherman III(a)@ru', 'PzKw VIE (L)', 'PzKw IVD', 'PzKw 35t', 'PzKw IIF', 'KV-2', 'BT-7 M37', 'IS-2', 'T-34/85', 'PzKw VG', 'PzKw VIB', 'PzKw IVJ', 'Mark VIB', 'JgdPz 38(t)', 'M4A2(L)@am', 'M4A3@am', 'M4A3E2@am', 'PzKw IIA', 'M5A1@am', 'PzKw IIIG', 'KV-1 M41', 'StuG IIIG', 'PSW 234/2', 'Cromwell IV', 'Sherman IIA(a)@br', 'Daimler AC', 'Type 97B CHI-HA', 'Type 89B CHI-RO', 'Type 95 HA-GO', 'M8 AC@am', 'StuG IIIB', 'T-70', 'SPW 251/1', 'Opel 6700', 'PSW 222 (L)', 'M4A1@am', 'Mark VIC', 'Daimler SC', 'PzKw IIIF', 'PzKw IIIL', 'Cromwell VI', 'Cromwell VII', 'Sherman IIC(a)@br'];
const MARKERS = [
  'MS/pin', 'MS/dm', 'MS/cx', 'MS/FirePrep', 'MS/FireAdv', 'MS/First', 'MS/Final', 'MS/Melee', 'MS/CC', 'MS/Wound',
  'MS/RFP01', 'MS/RFP02', 'MS/RFP04', 'MS/RFP06', 'MS/RFP08', 'MS/RFP12', 'ML/Smk2', 'ML/Smk3', 'ML/WP1', 'ML/WP2',
  // SK2 ordnance: Acquired Target -1/-2, malfunctioned and limbered Guns, the "?" of a hidden Gun.
  'MS/acq1wh', 'MS/acq2wh', 'MS/MalfGun', 'MS/Limbered', 'br/brqmark=qmark-br', 'al/alqmark=qmark-al', 'ge/geqmark=qmark-ge',
  'ru/ruqmark=qmark-ru', 'am/amqmark=qmark-am', 'it/itqmark=qmark-it',
  // SK4 Pacific: the Japanese "?" and the Banzai counter (front "Banzai", back "+1 Ambush").
  'ja/jaqmark=qmark-ja', 'MS/Banzai',
  // Full ASL Human Wave (ASLRB A25.23-A25.2321): the Human Wave counter (its back once a unit is no longer a HW Unit), the
  // HW Direction arrow along the Hex Grain and the Range counter ("HW Range"); the Lax counter (A11.18).
  'MS/HumanWave', 'MS/HumanWaveB', 'MS/HumanDir', 'MS/Hexgrain', 'MS/Lax',
  // Full ASL Hand-to-Hand CC (ASLRB J2.31, A25.43): the H-t-H CC counter, and the H-t-H Melee counter once it continues.
  'MS/H2HCC', 'MS/H2H',
  // Full ASL concealment (ASLRB A12.1): the owner's own-view mark on his concealed units ("obscured to me").
  'ge/geqmarkme=qmarkme-ge', 'ru/ruqmarkme=qmarkme-ru', 'am/amqmarkme=qmarkme-am', 'br/brqmarkme=qmarkme-br', 'it/itqmarkme=qmarkme-it', 'al/alqmarkme=qmarkme-al', 'ja/jaqmarkme=qmarkme-ja',
  // Full ASL: the 5/8" "?" of a stack holding a vehicle or Gun, and of a 5/8" Dummy stack (ASLRB A12.2, A12.11).
  'ge/geqmark58=qmark58-ge', 'ru/ruqmark58=qmark58-ru', 'am/amqmark58=qmark58-am', 'br/brqmark58=qmark58-br', 'it/itqmark58=qmark58-it', 'al/alqmark58=qmark58-al', 'ja/jaqmark58=qmark58-ja',
  // Full ASL: the Level counters an upper building level's units sit on (ASLRB B23.421).
  'ML/Lev1', 'ML/Lev2',
  // Full ASL Fire and rubble (ASLRB B25, B24): Flame and Blaze, rubble, the Wind Direction counter in its six directions and
  // its force faces, the Gust/Change face, TI and Labor (B24.7, B24.8), grey drifting Smoke.
  'MS/Flame', 'MS/Blaze', 'ML/Rubble', 'ML/Wind1', 'ML/Wind2', 'ML/Wind3', 'ML/Wind4', 'ML/Wind5', 'ML/Wind6', 'ML/WindNo', 'ML/WindMB', 'ML/WindHW', 'ML/WindB',
  'MS/ti=TI', 'MS/Labor1', 'MS/Labor2', 'ML/Smk2gr',
  // The ½" Smoke grenade counter (SK4 3.3.1; ASLRB A24.1): +2, gone at the end of the Player Turn.
  'MS/Smk12',
  // Full ASL Encirclement (ASLRB A7.7, A7.72): the Encircled counter and the Upper Level Encirclement counter.
  'MS/Encirc=Encircled', 'MS/UpperEncircled',
  // Full ASL Morale (ASLRB A19.12, A10.8): the Disrupt counter and the Fanatic counter (its back, FanaticB, unused).
  'MS/Disrupt=Disrupted', 'MS/Fanatic',
  // Full ASL minefields (ASLRB B28): the blank Known/revealed-presence counter, the A-P strengths, the A-T factors, the
  // Dummy face and the arrowed Known Minefield counters (B28.46).
  'MS/Mine', 'MS/MineD', 'MS/MineAP06', 'MS/MineAP08', 'MS/MineAP12', 'MS/KnownMineleft', 'MS/KnownMineright',
  // SK3 vehicles: Motion, Bog/Mired/Immobilized, Shock/UK, Stun (+1 side), STUN/Recall, Low Ammo, vehicle
  // acquisition, Bounding Fire, malfunctioned/disabled MA and MGs, and the CE/BU turret counters (one
  // orientation each; the client turns them to the Turret Covered Arc) and the non-turreted CE/BU markers.
  'MS/Motion', 'MS/Bog', 'MS/Mired', 'MS/Immob', 'MS/Shock', 'MS/UK', 'MS/stun=Stun', 'MS/StunB=StunPlus1', 'MS/STUNR', 'MS/STUNRB=Recall',
  'MS/LowAmmo', 'MS/acq1tr', 'MS/acq2tr', 'MS/FireBnd', 'MS/MalfMA', 'MS/DisMA', 'MS/MalfBMG', 'MS/MalfCMG', 'MS/MalfAAMG', 'MS/MalfRMG',
  'MS/DisBMG', 'MS/DisCMG', 'MS/DisAAMG', 'MS/DisRMG',
  // Full ASL Snipers (ASLRB A14.2, A14.31): each army's Sniper counter (numbered 1-6 around its hexsides, its own Directional
  // Aid), the pinned red-on-white face, and the SAN counters (VASL has no SAN 1: a SAN below 2 removes the Sniper, A14.1).
  'ge/geSniper=sniper-ge', 'ru/ruSniper=sniper-ru', 'am/amSniper=sniper-am', 'br/brSniper=sniper-br', 'it/itSniper=sniper-it', 'al/alSniper=sniper-al', 'ja/jaSniper=sniper-ja', 'MS/SniperBS',
  'ML/SAN0', 'ML/SAN2', 'ML/SAN3', 'ML/SAN4', 'ML/SAN5', 'ML/SAN6', 'ML/SAN7',
  'ge/geCE3=turret-ce-ge', 'ge/geBU3=turret-bu-ge', 'ru/ruCE3=turret-ce-ru', 'ru/ruBU3=turret-bu-ru', 'ge/geCEnt=ce-ge', 'ge/geBUnt=bu-ge', 'ru/ruCEnt=ce-ru', 'ru/ruBUnt=bu-ru',
];

/**
 * Full ASL Prisoners (ASLRB A20.5, A20.51): VASL's "POW / Unarmed" PieceSlot (panel "Prisoners"), the white "(1)-0-6"
 * counters of both sizes. The Unarmed face (the figures running) is the front, the Prisoner face its back: a prisoner is
 * the same unit turned over. A crew becomes an Unarmed HS (A20.51), so there is no Unarmed crew.
 */
const PRISONER_COUNTERS: Record<string, { front: string; back: string }> = {
  'x.unarmed': { front: 'Pris106SE', back: 'Pris106S' },
  'x.unarmedh': { front: 'Pris106HE', back: 'Pris106H' },
};
/**
 * Full ASL heroes (ASLRB A15.2, A17.1): each nationality's "Hero" PieceSlot, the 1-4-9 front and the wounded 1-3-8 back.
 * The SS use the German hero (A25.11).
 */
const HERO_COUNTERS: Record<string, { front: string; back: string; dir: string }> = Object.fromEntries(
  ['ge', 'ru', 'am', 'br', 'it', 'al'].map((n) => [`${n}.hero`, { front: `${n}Hero`, back: `${n}Herob`, dir: n }]),
);
/**
 * Heat of Battle markers (ASLRB A15.21, A15.4), the "HoB" panel: the generic Hero counter a heroic leader is marked with
 * ("HERO -1 DRM 1-4-9X") and its wounded face, and the Berserk counter (its orange face).
 */
const HOB_MARKERS = ['MS/Heroic', 'MS/HeroicB', 'MS/Berserk'];
/** The "POW Leader" piece (a captured SMC keeps his own Morale and leadership, A20.5) and the "No Quarter Declared" counter (A20.3). */
const PRISONER_MARKERS = ['sh/PrisL=PrisL'];
/**
 * VASL's "No Quarter Declared" PieceSlot draws the counter with an Allied emblem layer offset (-18, -18) and an Axis one
 * offset (18, -18): one marker per side's emblem, composited as the module places them.
 */
const NO_QUARTER: Record<string, { emblem: string; dx: number; dy: number }> = {
  'NoQuarter-ru': { emblem: 'RussianStar', dx: -18, dy: -18 },
  'NoQuarter-ge': { emblem: 'GermanCross', dx: 18, dy: -18 },
};

/**
 * Fortification counters VASL builds from layers (ASLRB B26, B27, B29, B30): a colour square under the drawing and,
 * for a foxhole or pillbox, the size or strength layer; composited as the module stacks them (`layeredMarker`).
 */
const LAYERED_MARKERS: Record<string, string[]> = {
  Foxhole1S: ['ML/_brownd58', 'ML/Foxhole', 'ML/Fox1'],
  Foxhole2S: ['ML/_brownd58', 'ML/Foxhole', 'ML/Fox2'],
  Foxhole3S: ['ML/_brownd58', 'ML/Foxhole', 'ML/Fox3'],
  Trench: ['ML/_brownd58', 'ML/Trench'],
  ATditch: ['ML/_brownd58', 'ML/ATditch'],
  Wire: ['ML/_white58', 'ML/Wire'],
  Roadblock: ['ML/_white58', 'ML/Rdblk'],
  // The A-T mine SVGs embed a picture the module no longer ships, so their GIF faces are used, on the white square.
  ...Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`MineAT${n}`, ['MS/_white12', `MS/MineAT${n}`]])),
  ...Object.fromEntries(
    [1, 2, 3].flatMap((cap) => [
      [`Pillbox${cap}35`, ['ML/_brownd58', `ML/PillNCap${cap}`, 'ML/PillN35']],
      [`Pillbox${cap}46`, ['ML/_brownd58', `ML/PillNCap${cap}`, 'ML/PillN46']],
      [`Pillbox${cap}57`, ['ML/_gray58', `ML/PillNCap${cap}`, 'ML/PillN57']],
    ]),
  ),
};

/**
 * The Fire Lane Residual FP counter (ASLRB A9.22), as VASL's "Firelane" PieceSlot stacks it: the white square, the FP layer
 * (1, 2, 4 or 6 FP: the FP column left of a SW MG's, and no SW MG has more than 8 FP) and the arrow, along a Hex Grain
 * (`FL1`) or an Alternate Hex Grain (`FL1A`). The module turns it in 12 facings; the client turns it toward the MG.
 */
const SVG_LAYERED_MARKERS: Record<string, string[]> = Object.fromEntries(
  [1, 2, 4, 6].flatMap((fp) => [
    [`FireLane${fp}`, ['MS/_white12', `MS/FL-${fp}`, 'MS/FL1']],
    [`FireLane${fp}A`, ['MS/_white12', `MS/FL-${fp}`, 'MS/FL1A']],
  ]),
);

function args() {
  const out: { vmod?: string; boards: Record<string, string>; skipArt: boolean; onlyMarkers: boolean; onlyCounters: boolean; onlyBoards: boolean } = { boards: {}, skipArt: false, onlyMarkers: false, onlyCounters: false, onlyBoards: false };
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--vmod') out.vmod = a[++i];
    else if (a[i] === '--board') {
      const [b, p] = a[++i]!.split('=');
      out.boards[b!] = p ?? DEFAULTS.board(b!);
    } else if (a[i] === '--skip-art') out.skipArt = true;
    // Markers only: the counters and boards of the committed manifest are kept as they are (the HD counter art is not re-rendered).
    else if (a[i] === '--only-markers') out.onlyMarkers = true;
    // Counters only: merge new counters into counters.json and assets.json without overwriting existing HD art, markers, or boards.
    else if (a[i] === '--only-counters') out.onlyCounters = true;
    // Boards only: merge new boards into boards.json and assets.json without touching counters, markers, or existing boards.
    else if (a[i] === '--only-boards') out.onlyBoards = true;
  }
  if (Object.keys(out.boards).length === 0) for (const b of ['y', 'z', 'x']) out.boards[b] = DEFAULTS.board(b);
  return out;
}

async function load(pathOrUrl: string): Promise<Uint8Array> {
  if (!/^https?:/.test(pathOrUrl)) return readFileSync(pathOrUrl);
  mkdirSync(cacheDir, { recursive: true });
  const file = join(cacheDir, pathOrUrl.split('/').pop()!);
  if (existsSync(file)) return readFileSync(file);
  console.log(`downloading ${pathOrUrl}`);
  const res = await fetch(pathOrUrl);
  if (!res.ok) throw new Error(`${res.status} fetching ${pathOrUrl}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  writeFileSync(file, buf);
  return buf;
}

const write = (file: string, data: string | Uint8Array) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
};

async function main() {
  const opts = args();
  if (opts.onlyBoards) {
    const prevAssets = JSON.parse(readFileSync(join(genDir, 'assets.json'), 'utf8')) as {
      source: { vasl: string };
      counters: Record<string, { front: string; back?: string; limbered?: string }>;
      markers: Record<string, string>;
      boards: Record<string, { image: string; width: number; height: number; hasHills?: boolean }>;
    };
    const prevBoards = JSON.parse(readFileSync(join(genDir, 'boards.json'), 'utf8')) as Record<string, unknown>;
    const imported: string[] = [];
    const failed: string[] = [];
    for (const [b, p] of Object.entries(opts.boards)) {
      try {
        const zip = unzipSync(await load(p));
        const los = zip['LOSData'];
        const pad = /^\d$/.test(b) ? `0${b}` : b;
        const gif = zip[`bd${b}.gif`] ?? zip[`bd${pad}.gif`];
        if (!los || !gif) throw new Error(`board ${b}: missing LOSData or image`);
        const grid = decodeLosData(los);
        const data = deriveBoard(b, grid);
        prevBoards[b] = { hexes: data.hexes, roadHexsides: data.roadHexsides };
        const elev = grid.hasHills
          ? `, elev: '${deflateSync(Uint8Array.from(grid.elevation, (e) => e + 128), { level: 9 }).toString('base64')}'`
          : '';
        write(
          join(genDir, `los-${b}.ts`),
          `// Generated by tools/vasl-import from VASL board ${b} LOSData. Do not edit.\n` +
            `export const LOS_${b.toUpperCase()} = { w: ${grid.w}, h: ${grid.h}, data: '${deflateSync(grid.terrain, { level: 9 }).toString('base64')}'${elev} };\n`,
        );
        const imgOut = `boards/${b}.webp`;
        if (!opts.skipArt && !REDRAWN_BOARDS.has(b)) write(join(artDir, imgOut), await toWebp(gif, { lossless: true }));
        prevAssets.boards[b] = { image: imgOut, width: grid.w, height: grid.h, ...(grid.hasHills ? { hasHills: true } : {}) };
        imported.push(b);
        console.log(`board ${b}: ${Object.keys(data.hexes).length} hexes, ${data.roadHexsides.length} road hexsides`);
      } catch (e) {
        failed.push(`${b}: ${(e as Error).message}`);
        console.log(`  SKIP board ${b}: ${(e as Error).message}`);
      }
    }
    write(join(genDir, 'boards.json'), JSON.stringify(prevBoards) + '\n');
    write(join(genDir, 'assets.json'), JSON.stringify(prevAssets, null, 2) + '\n');
    console.log(`Imported ${imported.length} boards (${failed.length} skipped).`);
    return;
  }
  const vmod = unzipSync(await load(opts.vmod ?? DEFAULTS.vmod));
  const text = (p: string) => (vmod[p] ? new TextDecoder().decode(vmod[p]) : undefined);
  const buildFile = text('buildFile') ?? text('buildFile.xml');
  if (!buildFile) throw new Error('vmod has no buildFile');
  const version = text('moduledata')?.match(/<version>([^<]+)</)?.[1] ?? 'unknown';

  // Fonts for rasterizing counters.
  const fontDir = join(cacheDir, 'fonts');
  const fontFiles: string[] = [];
  for (const [p, data] of Object.entries(vmod)) {
    if (p.startsWith('images/fonts/') && p.endsWith('.ttf')) {
      const f = join(fontDir, p.split('/').pop()!);
      write(f, data);
      fontFiles.push(f);
    }
  }

  // ------------------------------------------------------------ counters
  const svgOf = (img: string) => text(`images/${img.slice(0, 2)}/${img}.svg`);
  const gunSvgOf = (img: string) => text(`images/${img.slice(0, 2)}/gun/${img}.svg`);
  const result = buildCounters({ nationalities: NATIONALITIES, slots: pieceSlots(buildFile), readSvg: svgOf, guns: gunSlots(buildFile), readGunSvg: gunSvgOf, keepGun, mortars: MORTARS, latw: LATW, infos: pieceInfos(buildFile) });
  // Vehicles (SK3): front art is an SVG under images/<nat>/veh/, the wreck side the wreck piece's GIF.
  for (const v of vehicleSlots(buildFile, VEHICLES)) {
    const nat = v.nat;
    const svg = text(`images/${nat}/veh/${v.image}.svg`);
    const parsed = svg ? parseVehicleSvg(svg, v.info) : null;
    if (!parsed) {
      result.warnings.push(`no vehicle values for ${v.name}`);
      continue;
    }
    // "ruShermanIII" → ru.ShermanIII: the art name's own nationality prefix is dropped.
    const id = `${nat}.${v.image.startsWith(nat) ? v.image.slice(nat.length) : v.image}`;
    // The inherent crew's morale is the nationality's best elite Infantry MMC (SK4 7.9).
    const crewMorale = Math.max(...Object.values(result.counters).filter((d): d is MmcDef => d.kind === 'squad' && d.nationality === nat && d.quality === 'E').map((d) => d.morale), 7);
    const def: VehicleDef = { id, nationality: nat, name: v.name, ...parsed, ...(v.openTopped ? { openTopped: true } : {}), ceDrm: 2, crewMorale, cvp: 0 };
    // Russian Vehicle Note M (SK3): early-war Russian tracked AFV with a red MP stall on an 11.
    if (nat === 'ru' && def.redMp && def.tracked) def.stallOn11 = true;
    result.counters[id] = def;
    const wreckDir = `${v.wreckNat ?? nat}/veh`;
    const wreckOk = v.wreck && (vmod[`images/${wreckDir}/${v.wreck}.gif`] || vmod[`images/${wreckDir}/${v.wreck}.svg`]);
    result.images[id] = { front: v.image, ...(wreckOk ? { back: v.wreck! } : {}), dir: `${nat}/veh`, ...(wreckOk && v.wreckNat ? { backDir: wreckDir } : {}) };
    if (!wreckOk) result.warnings.push(`no wreck art for ${v.name}`);
  }
  console.log(`counters: ${Object.keys(result.counters).length} (${result.warnings.length} warnings)`);
  for (const w of result.warnings.filter((x, i) => i < 20 || /vehicle|wreck/.test(x))) console.log(`  warn: ${w}`);

  const manifest: {
    source: { vasl: string };
    counters: Record<string, { front: string; back?: string; limbered?: string }>;
    markers: Record<string, string>;
    boards: Record<string, { image: string; width: number; height: number; hasHills?: boolean }>;
  } = { source: { vasl: version }, counters: {}, markers: {}, boards: {} };

  const src = { read: (p: string) => vmod[`images/${p}`], fontFiles };
  // Markers only: those the committed manifest already has keep their art (the counter-art polish included).
  const prevMarkers: Record<string, string> = opts.onlyMarkers ? (JSON.parse(readFileSync(join(genDir, 'assets.json'), 'utf8')) as { markers: Record<string, string> }).markers : {};
  const rendered = new Set<string>();
  const render = async (img: string, dir: string) => {
    const out = `counters/${img}.webp`;
    if (rendered.has(out) || opts.skipArt || opts.onlyMarkers) return out;
    if (opts.onlyCounters && existsSync(join(artDir, out))) {
      rendered.add(out);
      return out;
    }
    const svg = text(`images/${dir}/${img}.svg`);
    if (svg) write(join(artDir, out), await rasterizeCounter(svg, dir, src));
    else {
      const gif = vmod[`images/${dir}/${img}.gif`];
      if (!gif) throw new Error(`no art for ${img}`);
      write(join(artDir, out), await toWebp(gif, { lossless: true }));
    }
    rendered.add(out);
    return out;
  };
  for (const [id, imgs] of Object.entries(result.images).sort()) {
    const dir = imgs.dir ?? imgs.front.slice(0, 2);
    manifest.counters[id] = {
      front: await render(imgs.front, dir),
      ...(imgs.back ? { back: await render(imgs.back, imgs.backDir ?? dir) } : {}),
      ...(imgs.limbered ? { limbered: await render(imgs.limbered, dir) } : {}),
    };
  }
  for (const [id, faces] of Object.entries(HERO_COUNTERS)) {
    const face = async (img: string) => {
      const out = `counters/${img}.webp`;
      const svg = text(`images/${faces.dir}/${img}.svg`);
      if (!svg) throw new Error(`no art for ${img}`);
      if (!opts.skipArt && !opts.onlyCounters) write(join(artDir, out), await rasterizeCounter(svg, faces.dir, src));
      return out;
    };
    manifest.counters[id] = { front: await face(faces.front), back: await face(faces.back) };
  }
  for (const [id, faces] of Object.entries(PRISONER_COUNTERS)) {
    const face = async (img: string) => {
      const out = `counters/${img}.webp`;
      const svg = text(`images/sh/${img}.svg`);
      if (!svg) throw new Error(`no art for ${img}`);
      if (!opts.skipArt && !opts.onlyCounters) write(join(artDir, out), await rasterizeCounter(svg, 'sh', src));
      return out;
    };
    manifest.counters[id] = { front: await face(faces.front), back: await face(faces.back) };
  }
  if (!opts.onlyCounters) {
  for (const m of [...MARKERS, ...PRISONER_MARKERS, ...HOB_MARKERS]) {
    // "dir/image" or "dir/image=key" when the client's name must differ from VASL's.
    const [path, key] = m.split('=') as [string, string | undefined];
    const [dir, name] = path.split('/') as [string, string];
    const svg = text(`images/${dir}/${name}.svg`);
    const gif = vmod[`images/${dir}/${name}.gif`] ?? vmod[`images/${dir}/${name}.png`];
    const out = `markers/${key ?? name}.webp`;
    if (prevMarkers[key ?? name]) {
      manifest.markers[key ?? name] = prevMarkers[key ?? name]!;
      continue;
    }
    if (!opts.skipArt) {
      if (svg) write(join(artDir, out), await rasterizeCounter(svg, dir, src));
      else if (gif) write(join(artDir, out), await toWebp(gif, { lossless: true }));
      else {
        console.log(`  warn: no marker art for ${m}`);
        continue;
      }
    }
    manifest.markers[key ?? name] = out;
  }
  for (const [key, layers] of Object.entries(LAYERED_MARKERS)) {
    const out = `markers/${key}.webp`;
    if (prevMarkers[key]) {
      manifest.markers[key] = prevMarkers[key]!;
      continue;
    }
    const data = layers.map((l) => vmod[`images/${l}.gif`]);
    if (data.some((d) => !d)) {
      console.log(`  warn: missing layer for ${key}`);
      continue;
    }
    if (!opts.skipArt) write(join(artDir, out), await layeredMarker(data as Uint8Array[]));
    manifest.markers[key] = out;
  }
  for (const [key, layers] of Object.entries(SVG_LAYERED_MARKERS)) {
    const out = `markers/${key}.webp`;
    if (prevMarkers[key]) {
      manifest.markers[key] = prevMarkers[key]!;
      continue;
    }
    const svgs = layers.map((l) => ({ svg: text(`images/${l}.svg`), dir: l.split('/')[0]! }));
    if (svgs.some((l) => !l.svg)) {
      console.log(`  warn: missing layer for ${key}`);
      continue;
    }
    if (!opts.skipArt) write(join(artDir, out), await layeredSvgMarker(svgs as { svg: string; dir: string }[], src));
    manifest.markers[key] = out;
  }
  for (const [key, l] of Object.entries(NO_QUARTER)) {
    const base = vmod['images/NoQuarterDeclared.png'];
    const emblem = vmod[`images/${l.emblem}.png`];
    if (!base || !emblem) {
      console.log(`  warn: missing layer for ${key}`);
      continue;
    }
    const out = `markers/${key}.webp`;
    if (!opts.skipArt) write(join(artDir, out), await offsetLayeredMarker(base, [{ data: emblem, dx: l.dx, dy: l.dy }]));
    manifest.markers[key] = out;
  }
  // The Starter Kit Cave counter and its Open Ground back (S70), composed from VASL's full ASL Cave drawing.
  {
    const gif = vmod['images/ML/Cave.gif'];
    if (gif) {
      for (const [key, side] of [['Cave', 'front'], ['CaveOG', 'back']] as const) {
        const out = `markers/${key}.webp`;
        if (!opts.skipArt) write(join(artDir, out), await skCaveMarker(gif, side));
        manifest.markers[key] = out;
      }
    } else console.log('  warn: no ML/Cave.gif for the Cave counter');
  }
  }

  // ------------------------------------------------------------ boards
  const boardsOut: Record<string, unknown> = {};
  if (opts.onlyCounters) {
    const prevAssets = JSON.parse(readFileSync(join(genDir, 'assets.json'), 'utf8')) as typeof manifest;
    const prevCounters = JSON.parse(readFileSync(join(genDir, 'counters.json'), 'utf8')) as typeof result.counters;
    const mergedCounters = { ...result.counters, ...prevCounters };
    manifest.counters = { ...manifest.counters, ...prevAssets.counters };
    manifest.markers = prevAssets.markers;
    manifest.boards = prevAssets.boards;
    write(join(genDir, 'counters.json'), JSON.stringify(mergedCounters, null, 1) + '\n');
    write(join(genDir, 'assets.json'), JSON.stringify(manifest, null, 2) + '\n');
    console.log(`merged ${Object.keys(mergedCounters).length - Object.keys(prevCounters).length} new counters into ${genDir}/counters.json and assets.json`);
    return;
  }
  if (opts.onlyMarkers) {
    const prev = JSON.parse(readFileSync(join(genDir, 'assets.json'), 'utf8')) as typeof manifest;
    manifest.counters = { ...prev.counters, ...Object.fromEntries([...Object.keys(PRISONER_COUNTERS), ...Object.keys(HERO_COUNTERS)].map((id) => [id, manifest.counters[id]!])) };
    manifest.boards = prev.boards;
    manifest.markers = { ...prev.markers, ...manifest.markers };
    // The committed manifest is two-space indented.
    write(join(genDir, 'assets.json'), JSON.stringify(manifest, null, 2) + '\n');
    console.log(`wrote the markers to ${artDir} and ${genDir}/assets.json`);
    return;
  }
  for (const [b, p] of Object.entries(opts.boards)) {
    const zip = unzipSync(await load(p));
    const los = zip['LOSData'];
    const gif = zip[`bd${b}.gif`];
    if (!los || !gif) throw new Error(`board ${b}: missing LOSData or image`);
    const grid = decodeLosData(los);
    const data = deriveBoard(b, grid);
    for (const w of data.warnings.slice(0, 10)) console.log(`  warn: ${w}`);
    if (data.review.length) console.log(`  ${data.review.length} close calls to check against the art: pnpm --filter @asl/vasl-import run audit`);
    boardsOut[b] = { hexes: data.hexes, roadHexsides: data.roadHexsides };
    // Terrain raster (row-major codes), deflated + base64, for pixel LOS; the elevation raster
    // (int8 + 128) only for boards with hills, so flat boards' files do not change.
    const elev = grid.hasHills
      ? `, elev: '${deflateSync(Uint8Array.from(grid.elevation, (e) => e + 128), { level: 9 }).toString('base64')}'`
      : '';
    write(
      join(genDir, `los-${b}.ts`),
      `// Generated by tools/vasl-import from VASL board ${b} LOSData. Do not edit.\n` +
        `export const LOS_${b.toUpperCase()} = { w: ${grid.w}, h: ${grid.h}, data: '${deflateSync(grid.terrain, { level: 9 }).toString('base64')}'${elev} };\n`,
    );
    const imgOut = `boards/${b}.webp`;
    // Boards whose art is a high-resolution redraw (NOTICE.md) keep it: only the VASL boards get VASL art.
    if (!opts.skipArt && !REDRAWN_BOARDS.has(b)) write(join(artDir, imgOut), await toWebp(gif, { lossless: true }));
    manifest.boards[b] = { image: imgOut, width: grid.w, height: grid.h, ...(grid.hasHills ? { hasHills: true } : {}) };
    console.log(`board ${b}: ${Object.keys(data.hexes).length} hexes, ${data.roadHexsides.length} road hexsides, ${new Set(Object.values(data.hexes).map((h) => h.buildingId).filter(Boolean)).size} buildings`);
  }

  write(join(genDir, 'counters.json'), JSON.stringify(result.counters, null, 1) + '\n');
  write(join(genDir, 'assets.json'), JSON.stringify(manifest, null, 1) + '\n');
  write(join(genDir, 'boards.json'), JSON.stringify(boardsOut) + '\n');
  console.log(`wrote ${genDir} and ${artDir}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
