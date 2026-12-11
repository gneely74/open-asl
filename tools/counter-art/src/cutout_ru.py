#!/usr/bin/env python3
"""Convert generated Russian SW, Gun, Tank Hull, Split Turret, and Wreck illustrations into transparent WebPs."""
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

def save_cropped(pattern, out_names, max_w=900):
    src = latest(pattern)
    if not src:
        print("SKIP", pattern)
        return
    im = remove_white_bg(src)
    bbox = im.getbbox()
    if bbox:
        im = im.crop(bbox)
    if im.width > max_w:
        im = im.resize((max_w, int(im.height * max_w / im.width)), Image.Resampling.LANCZOS)
    if isinstance(out_names, str):
        out_names = [out_names]
    for name in out_names:
        dst = os.path.join(OUT_DIR, name)
        im.save(dst, "WEBP", quality=92, method=6)
        print("OK", name, im.size)

def save_tank_hull(pattern, out_names):
    src = latest(pattern)
    if not src:
        print("SKIP", pattern)
        return
    im = remove_white_bg(src).resize((1024, 1024), Image.Resampling.LANCZOS)
    for name in out_names:
        dst = os.path.join(OUT_DIR, name)
        im.save(dst, "WEBP", quality=92, method=6)
        print("OK hull", name)

def save_tank_turret(pattern, out_name, scale, pivot_y):
    src = latest(pattern)
    if not src:
        print("SKIP", pattern)
        return
    im = remove_white_bg(src)
    bbox = im.getbbox()
    if bbox:
        im = im.crop(bbox)
    # Place scaled turret on a 1024x1024 canvas with its turret-body center aligned to (512, pivot_y)
    tw = int(im.width * scale)
    th = int(im.height * scale)
    im = im.resize((tw, th), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    # Turret ring sits roughly 68% down from top of cropped turret+barrel
    ring_y_in_crop = int(th * 0.72)
    paste_x = 512 - tw // 2
    paste_y = pivot_y - ring_y_in_crop
    canvas.alpha_composite(im, (max(0, paste_x), max(0, paste_y)))
    dst = os.path.join(OUT_DIR, out_name)
    canvas.save(dst, "WEBP", quality=92, method=6)
    meta_dst = dst.replace(".turret.webp", ".turret.json")
    with open(meta_dst, "w") as f:
        json.dump({"pivot": [512, pivot_y], "size": 900, "manual": True}, f)
    print("OK turret", out_name, "pivot", [512, pivot_y])

# 1. Russian SW
save_cropped("ru_svg_ruhmg_1*.jpg", "ru_svg_ruHMG.webp", 800)
save_cropped("ru_svg_ruhmg50_*.jpg", "ru_svg_ruHMG50.webp", 800)
save_cropped("ru_svg_rummg_*.jpg", "ru_svg_ruMMG.webp", 800)
save_cropped("ru_svg_rulmg_*.jpg", "ru_svg_ruLMG.webp", 800)
save_cropped("ru_svg_ruatr_*.jpg", "ru_svg_ruATR.webp", 800)
save_cropped("ru_svg_rumtr_*.jpg", "ru_svg_ruMTR.webp", 800)
save_cropped("ru_svg_rudc_*.jpg", "ru_svg_ruDC.webp", 700)
save_cropped("ru_svg_ruft_*.jpg", "ru_svg_ruFT.webp", 700)

# 2. Russian Guns (deployed + limbered)
save_cropped("ru_gun_aa85l_*.jpg", "ru_gun_svg_ruAA85L.webp", 820)
save_cropped("ru_gun_ar122l_*.jpg", "ru_gun_svg_ruAR122L.webp", 820)
save_cropped("ru_gun_ar152s_*.jpg", "ru_gun_svg_ruAR152s.webp", 820)
save_cropped("ru_gun_ar76l_*.jpg", "ru_gun_svg_ruAR76L.webp", 820)
save_cropped("ru_gun_ar85l_*.jpg", "ru_gun_svg_ruAR85L.webp", 820)
save_cropped("ru_gun_at45l_*.jpg", "ru_gun_svg_ruAT45L.webp", 820)
save_cropped("ru_gun_at57ll_*.jpg", "ru_gun_svg_ruAT57LL.webp", 820)
save_cropped("ru_gun_inf76s_*.jpg", ["ru_gun_svg_ruINF76s.webp", "ru_gun_svg_ruAR76s.webp"], 820)
save_cropped("ru_gun_mtr82s_*.jpg", "ru_gun_svg_ruMTR82s.webp", 820)
save_cropped("ru_gun_limbered_*.jpg", ["ru_gun_svg_ruAA85L-l.webp", "ru_gun_svg_ruAR122L-l.webp", "ru_gun_svg_ruAR152s-l.webp"], 820)

# 3. Russian Tanks (hulls + split turrets + turret.json + wrecks)
save_tank_hull("ru_veh_t3485_hull_*.jpg", ["ru_veh_svg_T3485.hull.webp", "ru_veh_svg_T34M43.hull.webp", "ru_veh_svg_T34M41.hull.webp"])
save_tank_turret("ru_veh_t3485_turret_*.jpg", "ru_veh_svg_T3485.turret.webp", 0.72, 456)
save_tank_turret("ru_veh_t34m43_turret_*.jpg", "ru_veh_svg_T34M43.turret.webp", 0.66, 456)
save_tank_turret("ru_veh_t34m41_turret_*.jpg", "ru_veh_svg_T34M41.turret.webp", 0.64, 456)

save_tank_hull("ru_veh_is2_hull_*.jpg", ["ru_veh_svg_IS2.hull.webp"])
save_tank_turret("ru_veh_is2_turret_*.jpg", "ru_veh_svg_IS2.turret.webp", 0.76, 440)

save_tank_hull("ru_veh_kv_hull_*.jpg", ["ru_veh_svg_KV1M41.hull.webp", "ru_veh_svg_KV2.hull.webp"])
save_tank_turret("ru_veh_kv1_turret_*.jpg", "ru_veh_svg_KV1M41.turret.webp", 0.70, 466)
save_tank_turret("ru_veh_kv2_turret_*.jpg", "ru_veh_svg_KV2.turret.webp", 0.72, 466)

save_tank_hull("ru_veh_bt7_hull_*.jpg", ["ru_veh_svg_BT7M37.hull.webp"])
save_tank_turret("ru_veh_bt7_turret_*.jpg", "ru_veh_svg_BT7M37.turret.webp", 0.62, 444)

# 4. Russian Wrecks (charred top-down wreck)
save_cropped("ru_veh_t34_wreck_*.jpg", [
    "ru_veh_T3485b.webp", "ru_veh_T34M43b.webp", "ru_veh_T34M41b.webp",
    "ru_veh_IS2b.webp", "ru_veh_KV1M41b.webp", "ru_veh_KV2b.webp",
    "ru_veh_BT7M37b.webp", "ru_veh_sheriiiab.webp",
], 820)
