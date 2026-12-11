import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createArtResolver, toDataUri } from './artResolver.mjs';
import { renderCounter } from './renderCounters.mjs';
import { renderMarker } from './renderMarkers.mjs';
import { escXml } from './palettes.mjs';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
const OUT_DIR = process.argv[2] || path.join(REPO, 'tools/counter-art/preview');
const EXTRA_ART_DIR = process.argv[3] || '';
const SCRATCH_DIR = path.join(OUT_DIR, '_html');

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(SCRATCH_DIR, { recursive: true });

const assets = JSON.parse(fs.readFileSync(path.join(REPO, 'packages/content/src/generated/assets.json'), 'utf8'));
const counters = JSON.parse(fs.readFileSync(path.join(REPO, 'packages/content/src/generated/counters.json'), 'utf8'));

const artDirs = [path.join(REPO, 'tools/counter-art/art')];
if (EXTRA_ART_DIR && fs.existsSync(EXTRA_ART_DIR)) artDirs.unshift(EXTRA_ART_DIR);
const resolver = createArtResolver(artDirs);

const NAT_LABELS = {
  ge: 'German (ge)',
  ru: 'Russian (ru)',
  am: 'American (am)',
  br: 'British (br)',
  it: 'Italian (it)',
  al: 'Allied Minor (al)',
  ja: 'Japanese (ja)',
  x: 'Unarmed / Special (x)',
};

const KIND_ORDER = ['squad', 'hs', 'crew', 'leader', 'hero', 'unarmed', 'sw', 'gun', 'vehicle'];

function inferKind(id, def) {
  if (def?.kind) return def.kind;
  if (id.endsWith('.hero')) return 'hero';
  if (id.startsWith('x.')) return 'unarmed';
  return 'other';
}

function oldDataUri(relArtPath) {
  const abs = path.join(REPO, 'apps/web/art', relArtPath);
  if (!fs.existsSync(abs)) return null;
  return toDataUri(abs);
}

// Build tile entries grouped by nationality, deduplicating identical shared back files per nationality
const byNat = {};
const stats = { counters: { hd: 0, fallback: 0, procedural: 0 }, markers: { hd: 0, fallback: 0, procedural: 0 } };

for (const [id, art] of Object.entries(assets.counters)) {
  const def = counters[id];
  const nat = def?.nationality ?? id.split('.')[0];
  const kind = inferKind(id, def);
  const bucket = (byNat[nat] ??= { items: [], seenBacks: new Set() });

  // Front face
  const frontFile = path.basename(art.front, '.webp');
  const frontRes = renderCounter(def, art.front, 'front', resolver);
  stats.counters[frontRes.mode] += 1;
  bucket.items.push({
    kind,
    label: id,
    file: frontFile,
    oldUri: oldDataUri(art.front),
    newSvg: frontRes.svg,
    mode: frontRes.mode,
    big: kind === 'gun' || kind === 'vehicle',
  });

  // Back face (deduplicated per nationality if shared like ges7b)
  if (art.back && !bucket.seenBacks.has(art.back)) {
    bucket.seenBacks.add(art.back);
    const backFile = path.basename(art.back, '.webp');
    const backRes = renderCounter(def, art.back, 'back', resolver);
    stats.counters[backRes.mode] += 1;
    bucket.items.push({
      kind,
      label: `${id} (back)`,
      file: backFile,
      oldUri: oldDataUri(art.back),
      newSvg: backRes.svg,
      mode: backRes.mode,
      big: kind === 'gun' || kind === 'vehicle',
    });
  }

  // Limbered face (guns)
  if (art.limbered && !bucket.seenBacks.has(art.limbered)) {
    bucket.seenBacks.add(art.limbered);
    const limbFile = path.basename(art.limbered, '.webp');
    const limbRes = renderCounter(def, art.limbered, 'limbered', resolver);
    stats.counters[limbRes.mode] += 1;
    bucket.items.push({
      kind,
      label: `${id} (limbered)`,
      file: limbFile,
      oldUri: oldDataUri(art.limbered),
      newSvg: limbRes.svg,
      mode: limbRes.mode,
      big: true,
    });
  }
}

for (const bucket of Object.values(byNat)) {
  bucket.items.sort((a, b) => {
    const ka = KIND_ORDER.indexOf(a.kind);
    const kb = KIND_ORDER.indexOf(b.kind);
    if (ka !== kb) return ka - kb;
    return a.label.localeCompare(b.label);
  });
}

// Build all 161 markers
const markerItems = [];
for (const [name, relPath] of Object.entries(assets.markers).sort(([a], [b]) => a.localeCompare(b))) {
  const res = renderMarker(name, resolver);
  stats.markers[res.mode] += 1;
  markerItems.push({
    label: name,
    file: path.basename(relPath, '.webp'),
    oldUri: oldDataUri(relPath),
    newSvg: res.svg,
    mode: res.mode,
    big: false,
  });
}

function tileHtml(t) {
  const px = t.big ? 124 : 112;
  const badgeClass = t.mode === 'hd' ? 'b-hd' : t.mode === 'procedural' ? 'b-proc' : 'b-fb';
  const badgeText = t.mode === 'hd' ? 'HD' : t.mode === 'procedural' ? 'SVG' : 'FB';
  return `<div class="tile">
    <div class="head">
      <div>
        <div class="id">${escXml(t.label)}</div>
        <div class="fn">${escXml(t.file)}</div>
      </div>
      <span class="badge ${badgeClass}">${badgeText}</span>
    </div>
    <div class="pair">
      <div class="side">
        <div class="chip" style="width:${px}px;height:${px}px">${t.oldUri ? `<img src="${t.oldUri}" width="${px}" height="${px}"/>` : ''}</div>
        <div class="cap">ORIG</div>
      </div>
      <div class="arrow">→</div>
      <div class="side">
        <div class="chip" style="width:${px}px;height:${px}px">${t.newSvg}</div>
        <div class="cap newcap">NEW</div>
      </div>
    </div>
  </div>`;
}

function buildContactSheetHtml(title, subtitle, items) {
  return `<!doctype html>
<html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 20px 24px 28px; background: #14171c; color: #f1f5f9; font-family: "Liberation Sans", Arial, sans-serif; }
  header { margin-bottom: 16px; border-bottom: 1px solid #2b323d; padding-bottom: 10px; display: flex; justify-content: space-between; align-items: baseline; }
  h1 { margin: 0; font-size: 20px; color: #f8fafc; }
  .lead { font-size: 12.5px; color: #94a3b8; margin-top: 2px; }
  .legend { display: flex; gap: 10px; align-items: center; font-size: 11.5px; color: #cbd5e1; }
  .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
  .tile { background: #1c2128; border: 1px solid #2f3744; border-radius: 10px; padding: 10px 12px 10px; display: flex; flex-direction: column; gap: 8px; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 6px; border-bottom: 1px solid #28303c; padding-bottom: 6px; }
  .id { font-size: 13px; font-weight: 800; color: #f8fafc; }
  .fn { font-size: 10.5px; color: #94a3b8; font-family: monospace; margin-top: 1px; }
  .pair { display: flex; justify-content: center; align-items: center; gap: 10px; }
  .side { display: flex; flex-direction: column; align-items: center; gap: 4px; }
  .chip { filter: drop-shadow(0 3px 6px rgba(0,0,0,0.48)); }
  .chip img, .chip svg { width: 100%; height: 100%; display: block; }
  .arrow { font-size: 18px; color: #64748b; font-weight: 800; margin-bottom: 16px; }
  .cap { font-size: 10.5px; color: #94a3b8; font-weight: 700; letter-spacing: 0.4px; }
  .newcap { color: #7dd3fc; }
  .badge { font-size: 9.5px; font-weight: 800; padding: 2px 5px; border-radius: 4px; letter-spacing: 0.3px; flex-shrink: 0; }
  .b-hd { background: #0c4a6e; color: #7dd3fc; }
  .b-proc { background: #14532d; color: #86efac; }
  .b-fb { background: #78350f; color: #fde68a; }
</style></head>
<body>
  <header>
    <div>
      <h1>${escXml(title)}</h1>
      <div class="lead">${escXml(subtitle)} · ORIG (Left) → NEW Pure-Data (Right)</div>
    </div>
    <div class="legend">
      <span class="badge b-hd">HD</span> Illustrated
      <span class="badge b-proc">SVG</span> Procedural
      <span class="badge b-fb">FB</span> Needs HD Art
    </div>
  </header>
  <div class="grid">${items.map(tileHtml).join('')}</div>
</body></html>`;
}

function renderSheet(filename, title, subtitle, items) {
  const htmlPath = path.join(SCRATCH_DIR, filename.replace('.png', '.html'));
  const pngPath = path.join(OUT_DIR, filename);
  fs.writeFileSync(htmlPath, buildContactSheetHtml(title, subtitle, items));

  const width = 1400;
  const cols = 4;
  const rows = Math.ceil(items.length / cols);
  const hasBig = items.some((i) => i.big);
  const rowH = hasBig ? 214 : 202;
  const height = Math.max(360, 110 + rows * rowH);

  execFileSync('/usr/bin/google-chrome', [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--hide-scrollbars',
    `--window-size=${width},${height}`,
    '--force-device-scale-factor=1.5',
    `--screenshot=${pngPath}`,
    `file://${htmlPath}`,
  ], { stdio: 'pipe' });

  console.log(`Rendered ${filename}: ${items.length} pairs (${width}x${height}) -> ${fs.statSync(pngPath).size} bytes`);
  return { filename, count: items.length };
}

function splitHalf(arr) {
  const mid = Math.ceil(arr.length / 2);
  return [arr.slice(0, mid), arr.slice(mid)];
}

const geInf = byNat.ge.items.filter((i) => !i.big);
const geBig = byNat.ge.items.filter((i) => i.big);
const [geInf1, geInf2] = splitHalf(geInf);
const [geBig1, geBig2] = splitHalf(geBig);
const [ru1, ru2] = splitHalf(byNat.ru.items);
const [am1, am2] = splitHalf(byNat.am.items);
const [br1, br2] = splitHalf(byNat.br.items);
const [m1, m2] = splitHalf(markerItems);

const sheetDefs = [
  ['sheet_ge_inf_1.png', 'German (1/4) — Infantry & Leaders', `${geInf1.length} pairs`, geInf1],
  ['sheet_ge_inf_2.png', 'German (2/4) — Leaders & Support Weapons', `${geInf2.length} pairs`, geInf2],
  ['sheet_ge_veh_1.png', 'German (3/4) — Guns', `${geBig1.length} pairs`, geBig1],
  ['sheet_ge_veh_2.png', 'German (4/4) — Vehicles & Wrecks', `${geBig2.length} pairs`, geBig2],
  ['sheet_ru_1.png', 'Russian (1/2) — Infantry, Leaders & SW', `${ru1.length} pairs`, ru1],
  ['sheet_ru_2.png', 'Russian (2/2) — Guns & Vehicles', `${ru2.length} pairs`, ru2],
  ['sheet_am_1.png', 'American (1/2) — Infantry & Leaders', `${am1.length} pairs`, am1],
  ['sheet_am_2.png', 'American (2/2) — SW, Guns & Vehicles', `${am2.length} pairs`, am2],
  ['sheet_br_1.png', 'British (1/2) — Infantry & Leaders', `${br1.length} pairs`, br1],
  ['sheet_br_2.png', 'British (2/2) — SW, Guns & Vehicles', `${br2.length} pairs`, br2],
  ['sheet_it.png', 'Italian (it) — All Counters', `${byNat.it.items.length} pairs`, byNat.it.items],
  ['sheet_al.png', 'Allied Minor (al) — All Counters', `${byNat.al.items.length} pairs`, byNat.al.items],
  ['sheet_ja_x.png', 'Japanese (ja) & Unarmed (x) — All Counters', `${byNat.ja.items.length + byNat.x.items.length} pairs`, [...byNat.ja.items, ...byNat.x.items]],
  ['sheet_markers_1.png', 'Markers (1/2) — A through M', `${m1.length} pairs`, m1],
  ['sheet_markers_2.png', 'Markers (2/2) — N through Z', `${m2.length} pairs`, m2],
];

const PREFIX = process.argv[4] || '';
for (const [fn, title, sub, items] of sheetDefs) {
  renderSheet(`${PREFIX}${fn}`, title, sub, items);
}
console.log('SUMMARY:', JSON.stringify(stats));
