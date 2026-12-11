#!/usr/bin/env python3
"""Convert AM, BR, JA, IT, AL SW/Gun/Vehicle illustrations to transparent WebPs + fix RU tank 180° orientation."""
import glob
import json
import os
import shutil
import sys
from collections import deque
from PIL import Image

ARTIFACT_DIR = sys.argv[1]
OUT_DIR = sys.argv[2]

def remove_white_bg(src):
    im = Image.open(src).convert("RGBA")
    w, h = im.size
    px = im.load()
    visited = bytearray(w * h)
    q = deque()

    def is_bg(r, g, b):
        return r >= 238 and g >= 238 and b >= 238 and (max(r, g, b) - min(r, g, b)) <= 16

    for x in range(w):
        for y in (0, h - 1):
            r, g, b, _ = px[x, y]
            if is_bg(r, g, b):
                idx = y * w + x
                if not visited[idx]:
                    visited[idx] = 1
                    q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            r, g, b, _ = px[x, y]
            if is_bg(r, g, b):
                idx = y * w + x
                if not visited[idx]:
                    visited[idx] = 1
                    q.append((x, y))

    while q:
        x, y = q.popleft()
        px[x, y] = (0, 0, 0, 0)
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                idx = ny * w + nx
                if not visited[idx]:
                    r, g, b, _ = px[nx, ny]
                    if is_bg(r, g, b):
                        visited[idx] = 1
                        q.append((nx, ny))

    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a > 0 and r >= 246 and g >= 246 and b >= 246 and (max(r, g, b) - min(r, g, b)) <= 10:
                px[x, y] = (0, 0, 0, 0)

    alpha_copy = [px[x, y][3] for y in range(h) for x in range(w)]
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            r, g, b, a = px[x, y]
            if a > 0:
                if (
                    alpha_copy[(y - 1) * w + x] == 0
                    or alpha_copy[(y + 1) * w + x] == 0
                    or alpha_copy[y * w + (x - 1)] == 0
                    or alpha_copy[y * w + (x + 1)] == 0
                ):
                    lum = (r + g + b) / 3
                    if lum > 205:
                        new_a = max(0, int((255 - lum) / 50 * 255))
                        px[x, y] = (max(0, r - 30), max(0, g - 30), max(0, b - 30), new_a)
    return im

def latest(pattern):
    m = sorted(glob.glob(os.path.join(ARTIFACT_DIR, pattern)))
    return m[-1] if m else None

def save_cropped(pattern, out_names, max_w=820, rotate_deg=0):
    src = latest(pattern)
    if not src:
        print("SKIP", pattern, flush=True)
        return
    im = remove_white_bg(src)
    if rotate_deg:
        im = im.rotate(rotate_deg, expand=True)
    bbox = im.getbbox()
    if bbox:
        im = im.crop(bbox)
    if im.width > max_w:
        im = im.resize((max_w, int(im.height * max_w / im.width)), Image.Resampling.LANCZOS)
    if isinstance(out_names, str):
        out_names = [out_names]
    for name in out_names:
        dst = os.path.join(OUT_DIR, name)
        im.save(dst, "WEBP", quality=90, method=4)
        print("OK", name, im.size, flush=True)

def save_tank_hull(pattern, out_names):
    """Source hull points UP; renderVehicleFront's rotate(150) points it DOWN-RIGHT (5 o'clock)."""
    src = latest(pattern)
    if not src:
        print("SKIP", pattern, flush=True)
        return
    im = remove_white_bg(src).resize((1024, 1024), Image.Resampling.LANCZOS)
    for name in out_names:
        dst = os.path.join(OUT_DIR, name)
        im.save(dst, "WEBP", quality=90, method=4)
        print("OK hull", name, flush=True)

def save_tank_turret(pattern, out_name, scale, pivot_y_up):
    """Source turret points UP; compose on 1024x1024 aligned to pivot_y_up."""
    src = latest(pattern)
    if not src:
        print("SKIP", pattern, flush=True)
        return
    im = remove_white_bg(src)
    bbox = im.getbbox()
    if bbox:
        im = im.crop(bbox)
    tw = int(im.width * scale)
    th = int(im.height * scale)
    im = im.resize((tw, th), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    ring_y_in_crop = int(th * 0.72)
    paste_x = 512 - tw // 2
    paste_y = pivot_y_up - ring_y_in_crop
    canvas.alpha_composite(im, (max(0, paste_x), max(0, paste_y)))
    dst = os.path.join(OUT_DIR, out_name)
    canvas.save(dst, "WEBP", quality=90, method=4)
    meta_dst = dst.replace(".turret.webp", ".turret.json")
    with open(meta_dst, "w") as f:
        json.dump({"pivot": [512, pivot_y_up], "size": 900, "manual": True}, f)
    print("OK turret", out_name, "pivot", [512, pivot_y_up], flush=True)

# 1. American SW
save_cropped("am_svg_amhmg_1*.jpg", ["am_svg_amHMG.webp", "al_svg_alHMG.webp"], 780)
save_cropped("am_svg_amhmg50_*.jpg", ["am_svg_amHMG50.webp", "al_svg_alHMG50.webp"], 780)
save_cropped("am_svg_ammmg_*.jpg", ["am_svg_amMMG.webp", "al_svg_alMMG.webp"], 780)
save_cropped("am_svg_amlmg_*.jpg", ["am_svg_amLMG.webp", "al_svg_alLMG.webp", "it_svg_itLMG.webp"], 780)
save_cropped("am_svg_ambaz_*.jpg", ["am_svg_amBAZ43.webp", "am_svg_amBAZ44.webp", "am_svg_amBAZ45.webp"], 780)
save_cropped("am_svg_ammtr_*.jpg", ["am_svg_amMTR.webp", "al_svg_alMTR46.webp", "it_svg_itMTR.webp"], 780)
save_cropped("am_svg_amdc_*.jpg", ["am_svg_amDC.webp", "br_svg_brDC.webp", "al_svg_alDC.webp", "it_svg_itDC.webp", "ja_svg_jaDC.webp"], 700)
save_cropped("am_svg_amft_*.jpg", ["am_svg_amFT.webp", "al_svg_alFT.webp", "it_svg_itFT.webp", "ja_svg_jaFT.webp"], 700)

# 2. American Guns (all generated pointing UP -> rotate(-30) points UP-LEFT)
save_cropped("am_gun_aa37l_*.jpg", "am_gun_svg_amAA37L.webp", 820)
save_cropped("am_gun_aa76l_*.jpg", "am_gun_svg_amAA76L.webp", 820)
save_cropped("am_gun_ar105_*.jpg", "am_gun_svg_amAR105.webp", 820)
save_cropped("am_gun_ar155_*.jpg", "am_gun_svg_amAR155_.webp", 820)
save_cropped("am_gun_ar75_*.jpg", ["am_gun_svg_amAR75.webp", "br_gun_svg_brAR75.webp"], 820)
save_cropped("am_gun_at37ll_*.jpg", "am_gun_svg_amAT37LL.webp", 820)
save_cropped("am_gun_at57l_*.jpg", "am_gun_svg_amAT57L.webp", 820)
save_cropped("am_gun_at76l_*.jpg", "am_gun_svg_amAT76L.webp", 820)
save_cropped("am_gun_mtr81s_*.jpg", "am_gun_svg_amMTR81s.webp", 820)
save_cropped("am_gun_limbered_*.jpg", [
    "am_gun_svg_amAA37L-l.webp", "am_gun_svg_amAR105-l.webp", "am_gun_svg_amAR155_-l.webp",
    "br_gun_svg_brAA40L-l.webp", "br_gun_svg_brAR88-l.webp", "br_gun_svg_brAT40L-l.webp",
    "br_gun_svg_brAT7625-l.webp", "br_gun_svg_brAT76LL-l.webp", "it_gun_svg_itAR105-l.webp",
], 820)

# 3. American Vehicles
save_tank_hull("am_veh_m5a1_hull_*.jpg", ["am_veh_svg_M5A1.hull.webp"])
save_tank_turret("am_veh_m5a1_turret_*.jpg", "am_veh_svg_M5A1.turret.webp", 0.62, 480)
save_tank_hull("am_veh_m8ac_hull_*.jpg", ["am_veh_svg_M8AC.hull.webp"])
save_tank_turret("am_veh_m8ac_turret_*.jpg", "am_veh_svg_M8AC.turret.webp", 0.58, 490)
# Reuse existing am_veh_svg_M4A3 for M4A2L, M4A3E2, and British Sherman IIA
for tgt in ["am_veh_svg_M4A2L", "am_veh_svg_M4A3E2", "br_veh_svg_sheriiaa"]:
    for suf in [".hull.webp", ".turret.webp", ".turret.json"]:
        src_f = os.path.join(OUT_DIR, "am_veh_svg_M4A3" + suf)
        if os.path.exists(src_f):
            shutil.copy2(src_f, os.path.join(OUT_DIR, tgt + suf))
    print("OK copy M4A3 ->", tgt, flush=True)

# 4. American, British, Japanese Wrecks (pointing UP -> rotate(150) points DOWN-RIGHT like ORIG)
save_cropped("am_veh_wreck_*.jpg", [
    "am_veh_M4A2Lb.webp", "am_veh_M4A3b.webp", "am_veh_M4A3E2b.webp", "am_veh_M5A1b.webp", "am_veh_M8ACb.webp",
    "br_veh_cromivb.webp", "br_veh_daimacb.webp", "br_veh_mkvibb.webp", "br_veh_sheriiaab.webp",
    "ja_veh_ty89Bchirob.webp", "ja_veh_ty95hagob.webp", "ja_veh_ty97Bchihab.webp",
], 820)

# 5. British SW
save_cropped("br_svg_brhmg_*.jpg", ["br_svg_brHMG.webp", "br_svg_brMMG.webp"], 780)
save_cropped("br_svg_brlmg_*.jpg", "br_svg_brLMG.webp", 780)
save_cropped("br_svg_brpiat_*.jpg", "br_svg_brPIAT.webp", 780)
save_cropped("br_svg_brmtr_*.jpg", "br_svg_brMTR.webp", 780)
save_cropped("br_svg_bratr_*.jpg", ["am_svg_amATR.webp", "al_svg_alATR.webp", "it_svg_itATR.webp"], 780)
save_cropped("br_svg_brft_*.jpg", "br_svg_brFT.webp", 700)

# 6. British Guns
save_cropped("br_gun_aa40l_*.jpg", "br_gun_svg_brAA40L.webp", 820)
save_cropped("br_gun_ar88_*.jpg", "br_gun_svg_brAR88.webp", 820)
save_cropped("br_gun_at40l_*.jpg", "br_gun_svg_brAT40L.webp", 820)
save_cropped("br_gun_at57l_*.jpg", "br_gun_svg_brAT57L.webp", 820)
save_cropped("br_gun_at76ll_*.jpg", ["br_gun_svg_brAT76LL.webp", "br_gun_svg_brAT7625.webp"], 820)
save_cropped("br_gun_mtr76_*.jpg", ["br_gun_svg_brMTR76.webp", "br_gun_svg_brMTR76s.webp"], 820)

# 7. British Vehicles
save_tank_hull("br_veh_cromiv_hull_*.jpg", ["br_veh_svg_cromiv.hull.webp"])
save_tank_turret("br_veh_cromiv_turret_*.jpg", "br_veh_svg_cromiv.turret.webp", 0.66, 480)
save_tank_hull("br_veh_daimac_hull_*.jpg", ["br_veh_svg_daimac.hull.webp"])
save_tank_turret("br_veh_daimac_turret_*.jpg", "br_veh_svg_daimac.turret.webp", 0.56, 485)
save_tank_hull("br_veh_mkvib_hull_*.jpg", ["br_veh_svg_mkvib.hull.webp"])
save_tank_turret("br_veh_mkvib_turret_*.jpg", "br_veh_svg_mkvib.turret.webp", 0.56, 490)

# 8. Japanese SW, Guns & Vehicles
save_cropped("ja_svg_jahmg_*.jpg", ["ja_svg_jaHMG.webp", "ja_svg_jaHMG50.webp", "ja_svg_jaMMG.webp"], 780)
save_cropped("ja_svg_jalmg_*.jpg", "ja_svg_jaLMG.webp", 780)
save_cropped("ja_svg_jaatr_*.jpg", "ja_svg_jaATR20.webp", 780)
save_cropped("ja_svg_jamtr_*.jpg", "ja_svg_jaMTR.webp", 780)
save_cropped("ja_gun_at47l_*.jpg", "ja_gun_svg_jaAT47L.webp", 820)
save_cropped("ja_gun_inf70s_*.jpg", "ja_gun_svg_jaINF70s.webp", 820)

save_tank_hull("ja_veh_chiha_hull_*.jpg", ["ja_veh_svg_ty97Bchiha.hull.webp", "ja_veh_svg_ty89Bchiro.hull.webp"])
save_tank_turret("ja_veh_chiha_turret_*.jpg", "ja_veh_svg_ty97Bchiha.turret.webp", 0.62, 465)
save_tank_turret("ja_veh_chiro_turret_*.jpg", "ja_veh_svg_ty89Bchiro.turret.webp", 0.58, 465)
save_tank_hull("ja_veh_hago_hull_*.jpg", ["ja_veh_svg_ty95hago.hull.webp"])
save_tank_turret("ja_veh_hago_turret_*.jpg", "ja_veh_svg_ty95hago.turret.webp", 0.54, 495)

# 9. Italian SW & Guns
save_cropped("it_svg_ithmg_*.jpg", ["it_svg_itHMG.webp", "it_svg_itMMG.webp"], 780)
save_cropped("it_gun_at47_*.jpg", "it_gun_svg_itAT47.webp", 820)
save_cropped("it_gun_ar75_*.jpg", ["it_gun_svg_itAR75s_n8.webp", "it_gun_svg_itAR75s_n9.webp", "it_gun_svg_itAR75s_n10.webp"], 820)
save_cropped("it_gun_ar105_*.jpg", "it_gun_svg_itAR105.webp", 820)

print("ALL DONE!", flush=True)
