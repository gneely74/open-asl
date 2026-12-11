#!/usr/bin/env node
/**
 * Export all Open ASL counters and markers from the pure-data SVG pipeline
 * into apps/web/art/counters/*.webp and apps/web/art/markers/*.webp.
 *
 * Usage:
 *   node tools/counter-art/src/exportArt.mjs [--scale 2|3|4] [--out apps/web/art]
 *
 * Defaults: --scale 3 (300x300 for 1/2" counters, 360x360 for 5/8" counters).
 * Uses headless Chrome (transparent background) + Python Pillow batch slicing.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createArtResolver } from './artResolver.mjs';
import { renderCounter } from './renderCounters.mjs';
import { renderMarker } from './renderMarkers.mjs';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
const ASSETS = JSON.parse(fs.readFileSync(path.join(REPO, 'packages/content/src/generated/assets.json'), 'utf8'));
const COUNTERS = JSON.parse(fs.readFileSync(path.join(REPO, 'packages/content/src/generated/counters.json'), 'utf8'));
const CHROME = fs.existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : '/usr/bin/google-chrome';

const args = process.argv.slice(2);
const getArg = (flag, fallback) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const SCALE = Math.max(1, Math.min(6, Number(getArg('--scale', '3')) || 3));
const OUT_ROOT = path.resolve(REPO, getArg('--out', 'apps/web/art'));

const resolver = createArtResolver([path.join(REPO, 'tools/counter-art/art')]);

function svgViewBoxSize(svg) {
  const m = svg.match(/viewBox="0 0 (\d+) (\d+)"/);
  return m ? Number(m[1]) : 100;
}

// 1. Collect all unique counter faces (634) + markers (161) + extra per-nationality CX markers
const jobs = new Map(); // relPath -> { relPath, svg, baseSize }
const stats = { hd: 0, procedural: 0, fallback: 0 };

for (const [id, entry] of Object.entries(ASSETS.counters)) {
  const def = COUNTERS[id];
  for (const face of ['front', 'back', 'limbered']) {
    const relPath = entry[face];
    if (!relPath || jobs.has(relPath)) continue;
    const { svg, mode } = renderCounter(def, relPath, face, resolver);
    stats[mode] = (stats[mode] || 0) + 1;
    jobs.set(relPath, { relPath, svg, baseSize: svgViewBoxSize(svg) });
  }
}

for (const [name, relPath] of Object.entries(ASSETS.markers)) {
  if (!relPath || jobs.has(relPath)) continue;
  const { svg, mode } = renderMarker(name, resolver);
  stats[mode] = (stats[mode] || 0) + 1;
  jobs.set(relPath, { relPath, svg, baseSize: svgViewBoxSize(svg) });
}
console.log('Render modes:', JSON.stringify(stats));

const extraMarkers = {};
for (const nat of ['ge', 'ru', 'am', 'br', 'it', 'al']) {
  const name = `cx-${nat}`;
  const relPath = `markers/${name}.webp`;
  extraMarkers[name] = relPath;
  if (!jobs.has(relPath)) {
    const { svg } = renderMarker(name, resolver);
    jobs.set(relPath, { relPath, svg, baseSize: svgViewBoxSize(svg) });
  }
}

// Group jobs by baseSize (100 vs 120) so each batch grid has uniform tile dimensions
const bySize = new Map();
for (const job of jobs.values()) {
  if (!bySize.has(job.baseSize)) bySize.set(job.baseSize, []);
  bySize.get(job.baseSize).push(job);
}

fs.mkdirSync(path.join(OUT_ROOT, 'counters'), { recursive: true });
fs.mkdirSync(path.join(OUT_ROOT, 'markers'), { recursive: true });

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-asl-export-'));
const manifest = [];
const COLS = 10;
const BATCH_MAX = 80; // 10x8 tiles per transparent PNG

console.log(`Exporting ${jobs.size} HD WebPs at ${SCALE}x scale into ${OUT_ROOT}...`);

let batchIdx = 0;
for (const [baseSize, list] of bySize.entries()) {
  const tilePx = baseSize * SCALE;
  for (let start = 0; start < list.length; start += BATCH_MAX) {
    const chunk = list.slice(start, start + BATCH_MAX);
    const cols = Math.min(COLS, chunk.length);
    const rows = Math.ceil(chunk.length / cols);
    const width = cols * tilePx;
    const height = rows * tilePx;

    const tilesHtml = chunk.map((item) =>
      `<div class="t" style="width:${tilePx}px;height:${tilePx}px">${item.svg}</div>`
    ).join('');

    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      html, body { width: ${width}px; height: ${height}px; background: transparent; overflow: hidden; }
      .g { display: grid; grid-template-columns: repeat(${cols}, ${tilePx}px); grid-auto-rows: ${tilePx}px; }
      .t { width: ${tilePx}px; height: ${tilePx}px; overflow: hidden; }
      .t svg { width: 100%; height: 100%; display: block; }
    </style></head><body><div class="g">${tilesHtml}</div></body></html>`;

    const htmlPath = path.join(tmpDir, `batch_${batchIdx}.html`);
    const pngPath = path.join(tmpDir, `batch_${batchIdx}.png`);
    fs.writeFileSync(htmlPath, html);

    execFileSync(CHROME, [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--hide-scrollbars',
      '--default-background-color=00000000',
      `--window-size=${width},${height}`,
      `--screenshot=${pngPath}`,
      `file://${htmlPath}`,
    ], { stdio: 'pipe' });

    manifest.push({
      png: pngPath,
      cols,
      tilePx,
      outputs: chunk.map((c) => path.join(OUT_ROOT, c.relPath)),
    });
    console.log(`  Batch ${batchIdx + 1}: ${chunk.length} tiles (${tilePx}x${tilePx} each, ${width}x${height} sheet)`);
    batchIdx++;
  }
}

// Slice all transparent batch PNGs into individual RGBA WebPs via Pillow
const manifestPath = path.join(tmpDir, 'manifest.json');
fs.writeFileSync(manifestPath, JSON.stringify(manifest));

execFileSync('python3', ['-c', `
import json, os, sys
from PIL import Image

batches = json.load(open(sys.argv[1]))
total = 0
for b in batches:
    im = Image.open(b["png"]).convert("RGBA")
    cols = b["cols"]
    sz = b["tilePx"]
    for idx, out_path in enumerate(b["outputs"]):
        c = idx % cols
        r = idx // cols
        tile = im.crop((c * sz, r * sz, (c + 1) * sz, (r + 1) * sz))
        os.makedirs(os.path.dirname(out_path), exist_ok=True)
        tile.save(out_path, "WEBP", quality=92, method=4)
        total += 1
print(f"Wrote {total} WebP files successfully.")
`, manifestPath], { stdio: 'inherit' });

// Write manifests
fs.writeFileSync(path.join(OUT_ROOT, 'counters/turrets.json'), '{}\n');
fs.writeFileSync(path.join(OUT_ROOT, 'markers/extra.json'), JSON.stringify(extraMarkers, null, 2) + '\n');

fs.rmSync(tmpDir, { recursive: true, force: true });
console.log(`Done! Exported ${jobs.size} assets (${SCALE}x scale) + turrets.json + extra.json.`);
