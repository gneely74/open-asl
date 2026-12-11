---
name: counter-art
description: Generate, modify, preview, and export HD Open ASL game counter and marker artwork using the pure-data SVG + illustration pipeline in tools/counter-art/. Use when adding new nationalities/units, regenerating or tweaking counter illustrations, adjusting ASL counter layout/markers, rendering ORIG vs NEW contact sheets, or exporting final WebPs to apps/web/art/.
---

# Open ASL Counter Art Pipeline

This skill covers the pure-data counter and marker rendering pipeline in `tools/counter-art/`.

## Key Files
- `tools/counter-art/prompts.json` — Versioned manifest of all 119 HD illustration prompts, 8 reusable `styleTemplates`, orientation `conventions`, `turretMeta` (`scale`, `pivot`), and exact output filenames.
- `tools/counter-art/PROMPTS.md` — Human-readable orientation and regeneration guide.
- `tools/counter-art/art/` — Transparent HD `.webp` center illustrations and `.turret.json` split-turret metadata.
- `tools/counter-art/src/palettes.mjs` — Muted nationality stock gradients closely anchored to original VASL colors.
- `tools/counter-art/src/artResolver.mjs` — Resolves HD illustrations (reusing front art on gun/SW malf backs when no `*b.webp` exists).
- `tools/counter-art/src/renderCounters.mjs` — Pure-data SVG templates for infantry, half-squads, crews, leaders, heroes, unarmed, SW, guns (front, malf, limbered), vehicles (split rotating turrets + wrecks).
- `tools/counter-art/src/renderMarkers.mjs` — Pure-data SVG templates for all 161 markers.
- `tools/counter-art/src/contactSheets.mjs` — Renders 15 labeled 4-column `ORIG → NEW` comparison PNGs via headless Chrome (`/usr/bin/google-chrome`).
- `tools/counter-art/src/cutout_ru.py` & `cutout_allies_axis.py` — Flood-fill `#FFFFFF` background cutout + alpha edge de-fringing + `1024×1024` split-turret pivot alignment.

---

## 1. Generating or Modifying HD Illustrations

1. **Reuse `styleTemplates` in `tools/counter-art/prompts.json`** so new or regenerated art matches the existing gouache/technical-ink house style.
2. **Always generate `1:1` on a pure solid flat white background (`#FFFFFF`)** with no text, numbers, borders, or ground shadows.
3. **Follow canonical raw image orientations** (do **not** pre-rotate):
   - **Guns (deployed & limbered):** Strictly top-down 90° orthographic, barrel pointing **straight UP** (12 o'clock), trails extending **DOWN** (6 o'clock). Limbered guns must show split trails **swung closed and locked tightly together**.
   - **Tank hulls, split turrets & wrecks:** Strictly top-down 90° orthographic, front/barrel pointing **straight UP** (12 o'clock). Hulls must show an empty circular turret ring with no turret.
   - **Support Weapons (SW):** Crisp side profile pointing **left** (mortars angled up-left).
   - **Infantry / Leaders / Crews / Heroes:** Three-quarter action pose, muted uniform colors, bold ink outlines.
4. **Record every new or modified prompt in `tools/counter-art/prompts.json`** (including `outputs` and `turretMeta` for split turrets).

## 2. Background Cutout & Split-Turret Alignment

Run the Python Pillow cutout pipeline (flood-fill `#FFFFFF` removal, inner-white cleanup, edge halo de-fringing, WebP export into `tools/counter-art/art/`):

```bash
python3 tools/counter-art/src/cutout_allies_axis.py <raw-images-dir> tools/counter-art/art
```

For split-turret vehicles:
- Hull is saved at `1024×1024` (`<nat>_veh_svg_<id>.hull.webp`).
- Turret is scaled (`scale` ~ `0.54–0.76`) and composited onto a `1024×1024` transparent canvas with its turret ring aligned to `[512, pivot_y]` (`<nat>_veh_svg_<id>.turret.webp` + `<nat>_veh_svg_<id>.turret.json`).
- `renderCounters.mjs` rotates all guns (except `MTR`), tank hulls, split turrets, wrecks, and `turret-bu`/`turret-ce` markers to **`150°` (down-right Covered Arc)**, and mortars (`type === 'MTR'`) to **`-30°` (up-left)**.

## 3. ASL Counter & Marker Fidelity Checklist

Before approving any change, verify against `ORIG`:
- **Colors:** Nationality colors closely match originals in muted modern stock; **broken and malf backs use the exact same nationality color as the front** (never red-tinted).
- **No lost text:** Every stat, PP, ROF, B#/X#, special ammo (`H5[9]`, `H6[9]`, `[75]`), concealment `7 morale`, CX `IPC: -1` / `CC: +1/-1`, and marker rules text is preserved and not clipped at the counter bevel.
- **Guns:**
  - `m <= 7 && !qsu` → outlined circle around `M#`.
  - `qsu: true` → white-filled circle behind `M#`.
  - Non-firing limbered guns omit circle frame, type, ROF, and caliber; trails are swung together.
- **Vehicles (`D1.61`):**
  - `turret AF < hull AF` → circle around AF; `turret AF > hull AF` → square around AF (including `ru.KV2`); equal → plain.
  - `lowAmmo: true` → circle around `B#` (e.g. `ru.IS2`).
  - Russian radio-less/slow-turret tanks (`BT7M37`, `IS2`, `KV1M41`, `T3485`, `T34M41`, `T34M43`) use a white **square** turret frame; `ru.KV2` uses no frame.
- **Markers:**
  - `Pillbox*`: red CA arrow on all except `Pillbox146`; stone (`*57`) grey, wooden brown.
  - `MineAT1`–`MineAT5`: exact 1–5 AT mine icons.
  - `LowAmmo`: white background, black text.
  - `sniper-*`: flat-top hex with HD ghillie sniper (`MS_sniper_ghillie.webp`).
  - `Wind1`–`Wind6`: red arrow + rotating `+2/+1/0/-1` DRM ring.

## 4. Dry-Run Contact Sheets & Visual Verification (Required!)

**NEVER modify `apps/web/art/` without explicit user approval.**

1. Render all 15 contact sheets (`1400px` wide, 4 columns) using a **new cache-busting filename prefix** (`v10_`, `v11_`, ...) so the artifact viewer never serves stale cached PNGs:
   ```bash
   node tools/counter-art/src/contactSheets.mjs <artifact-dir> "" v10_
   ```
2. Visually inspect every modified sheet with `view_file` to verify orientation, borders, turret pivot alignment, and right-edge margins.
3. Update `counter_contact_sheets.md` to point to the new `vN_` PNGs.

## 5. Cutting Over to `apps/web/art/` (Only When Approved)

1. Archive the original VASL artwork first on a git tag/branch (e.g. `git tag art/vasl-original`).
2. Export final WebPs (`counters/*.webp`, `markers/*.webp`, `counters/turrets.json`, `markers/extra.json`) at the requested scale (`--scale 2|3|4`).
3. Run existing content/art verification tests (e.g. `packages/content/test/counterArt.test.ts`).
