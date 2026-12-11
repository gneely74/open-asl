#!/usr/bin/env python3
"""Batch-convert generated white-background illustrations into crisp transparent WebPs in tools/counter-art/art/."""
import glob
import os
import sys
from collections import deque
from PIL import Image

ARTIFACT_DIR = sys.argv[1]
OUT_DIR = sys.argv[2]

MAPPINGS = [
    ("ms_sniper_ghillie_*.jpg", "MS_sniper_ghillie.webp", 720),
    ("it_role_squad_*.jpg", "it_role_squad.webp", 960),
    ("al_role_squad_*.jpg", "al_role_squad.webp", 960),
    ("ja_role_squad_*.jpg", "ja_role_squad.webp", 960),
    ("ru_broken_squad_*.jpg", "ru_role_broken-squad.webp", 960),
    ("am_role_broken_squad_*.jpg", "am_role_broken-squad.webp", 960),
    ("br_role_broken_squad_*.jpg", "br_role_broken-squad.webp", 960),
    ("it_role_broken_squad_*.jpg", "it_role_broken-squad.webp", 960),
    ("al_role_broken_squad_*.jpg", "al_role_broken-squad.webp", 960),
    ("ja_role_broken_hs_*.jpg", "ja_role_broken-hs.webp", 960),
    ("ru_role_leader_1*.jpg", "ru_role_leader.webp", 720),
    ("am_role_leader_1*.jpg", "am_role_leader.webp", 720),
    ("br_role_leader_1*.jpg", "br_role_leader.webp", 720),
    ("it_role_leader_1*.jpg", "it_role_leader.webp", 720),
    ("al_role_leader_1*.jpg", "al_role_leader.webp", 720),
    ("ja_role_leader_1*.jpg", "ja_role_leader.webp", 720),
    ("ru_role_leader_broken_*.jpg", "ru_role_leader-broken.webp", 900),
    ("am_role_leader_broken_*.jpg", "am_role_leader-broken.webp", 900),
    ("br_role_leader_broken_*.jpg", "br_role_leader-broken.webp", 900),
    ("it_role_leader_broken_*.jpg", "it_role_leader-broken.webp", 900),
    ("al_role_leader_broken_*.jpg", "al_role_leader-broken.webp", 900),
    ("ru_role_crew_*.jpg", "ru_role_crew.webp", 960),
    ("am_role_crew_*.jpg", "am_role_crew.webp", 960),
    ("br_role_crew_*.jpg", "br_role_crew.webp", 960),
    ("it_role_crew_*.jpg", "it_role_crew.webp", 960),
    ("al_role_crew_*.jpg", "al_role_crew.webp", 960),
    ("ja_role_crew_*.jpg", "ja_role_crew.webp", 960),
    ("ru_role_hs_*.jpg", "ru_role_hs.webp", 900),
    ("am_role_hs_*.jpg", "am_role_hs.webp", 900),
    ("br_role_hs_*.jpg", "br_role_hs.webp", 900),
    ("it_role_hs_*.jpg", "it_role_hs.webp", 900),
    ("al_role_hs_*.jpg", "al_role_hs.webp", 900),
    ("ja_role_hs_*.jpg", "ja_role_hs.webp", 900),
]

def cutout(src, dst, max_w):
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

    bbox = im.getbbox()
    if bbox:
        im = im.crop(bbox)
    if im.width > max_w:
        im = im.resize((max_w, int(im.height * max_w / im.width)), Image.Resampling.LANCZOS)
    im.save(dst, "WEBP", quality=92, method=6)
    print(f"OK {os.path.basename(dst)} {im.size}")

os.makedirs(OUT_DIR, exist_ok=True)
for pattern, out_name, max_w in MAPPINGS:
    matches = sorted(glob.glob(os.path.join(ARTIFACT_DIR, pattern)))
    if not matches:
        print(f"SKIP missing {pattern}")
        continue
    cutout(matches[-1], os.path.join(OUT_DIR, out_name), max_w)

# Derive clean 2-soldier broken-hs from each nationality's 3-soldier broken-squad (masking out upper-right crawling soldier)
for nat in ("ru", "am", "br", "it", "al"):
    src = os.path.join(OUT_DIR, f"{nat}_role_broken-squad.webp")
    dst = os.path.join(OUT_DIR, f"{nat}_role_broken-hs.webp")
    if os.path.exists(src):
        im = Image.open(src).convert("RGBA")
        w, h = im.size
        px = im.load()
        # Clear upper-right quadrant where the 3rd crawling soldier sits
        for y in range(int(h * 0.44)):
            for x in range(int(w * 0.56), w):
                px[x, y] = (0, 0, 0, 0)
        bbox = im.getbbox()
        if bbox:
            im = im.crop(bbox)
        im.save(dst, "WEBP", quality=92, method=6)
        print(f"OK {os.path.basename(dst)} (derived 2-soldier) {im.size}")
