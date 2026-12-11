# Open ASL Counter Art Prompt & Regeneration Guide

All HD illustration prompts used to generate the counter artwork in `tools/counter-art/art/` are stored in [prompts.json](file:///home/antigravity/gneely74/open-asl/tools/counter-art/prompts.json).

## Structure of `prompts.json`
- **`conventions`**: Orientation, background (`#FFFFFF`), and aspect ratio (`1:1`) rules so every regenerated asset drops straight into the SVG templates without manual rotation tweaks.
- **`styleTemplates`**: Reusable base templates for each category (`infantry_role`, `sw`, `gun_deployed`, `gun_limbered`, `tank_hull`, `tank_turret`, `tank_wreck`) so you can add new units/nationalities in a consistent house style.
- **`assets[]`**: Every generated illustration with:
  - `id` — base filename prefix (e.g. `am_gun_ar105`, `br_veh_cromiv_turret`)
  - `nationality` / `category` / `aspectRatio`
  - `outputs` — exact `.webp` files in `tools/counter-art/art/` produced from that illustration
  - `turretMeta` (for split turrets) — `{ "scale", "pivot": [512, y] }` matching the hull's turret ring on a `1024×1024` canvas
  - `prompt` — the exact copy-pasteable prompt string

## Orientation Rules (Important!)
When regenerating or adding new assets, always keep the **raw generated image** in its canonical orientation so [renderCounters.mjs](file:///home/antigravity/gneely74/open-asl/tools/counter-art/src/renderCounters.mjs) rotates everything uniformly:
- **Guns (deployed & limbered):** Barrel pointing **straight UP** (12 o'clock), split trails extending **DOWN** (6 o'clock). `renderCounters.mjs` rotates guns by `150°` (down-right Covered Arc) and mortars (`type === 'MTR'`) by `-30°` (up-left).
- **Tank Hulls, Split Turrets & Wrecks:** Front/barrel pointing **straight UP** (12 o'clock). `renderCounters.mjs` rotates them by `150°` (down-right Covered Arc).
- **Support Weapons (SW):** Side profile pointing **left** (mortars angled up-left).
- **Infantry / Leaders / Crews / Heroes:** Three-quarter action pose, no ground shadow.

## How to Regenerate or Modify an Image
1. Edit the asset's `prompt` in [prompts.json](file:///home/antigravity/gneely74/open-asl/tools/counter-art/prompts.json) (or add a new entry using `styleTemplates`).
2. Generate the replacement `1:1` image on a pure `#FFFFFF` background and save it as `<id>_<timestamp>.jpg` (or `.png`).
3. Cut out the white background and export transparent WebPs into `tools/counter-art/art/` using:
   - [cutout_ru.py](file:///home/antigravity/gneely74/open-asl/tools/counter-art/src/cutout_ru.py) (Russian SW, guns, tanks)
   - [cutout_allies_axis.py](file:///home/antigravity/gneely74/open-asl/tools/counter-art/src/cutout_allies_axis.py) (American, British, Japanese, Italian, Allied Minor)
4. Re-render contact sheets to visually verify:
   ```bash
   node tools/counter-art/src/contactSheets.mjs <output-dir> "" v10_
   ```
