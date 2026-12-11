import fs from 'node:fs';
import path from 'node:path';

const dataUriCache = new Map();

export function toDataUri(absPath) {
  let uri = dataUriCache.get(absPath);
  if (uri) return uri;
  const buf = fs.readFileSync(absPath);
  const ext = path.extname(absPath).slice(1).toLowerCase();
  const mime = ext === 'webp' ? 'image/webp' : ext === 'png' ? 'image/png' : 'image/svg+xml';
  uri = `data:${mime};base64,${buf.toString('base64')}`;
  dataUriCache.set(absPath, uri);
  return uri;
}

/**
 * Resolves existing HD illustrations in tools/counter-art/art/ (and optional extraDirs)
 * for any counter, back, limbered gun, split-turret vehicle, or marker.
 */
export function createArtResolver(artDirs) {
  const files = new Map();
  for (const dir of artDirs) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (!files.has(name)) files.set(name, path.join(dir, name));
    }
  }

  const get = (name) => files.get(name) ?? null;

  function resolveInfantry(def, face) {
    const n = def.nationality;
    const isEng = def.id.endsWith('.ae') || def.id.includes('ae');
    if (face === 'back') {
      if (def.kind === 'leader' || def.kind === 'hero') return get(`${n}_role_leader-broken.webp`);
      if (def.kind === 'hs') return get(`${n}_role_broken-hs.webp`);
      if (def.kind === 'crew') return get(`${n}_role_broken-hs.webp`);
      return get(`${n}_role_broken-squad.webp`);
    }
    if (def.kind === 'leader') {
      const id = def.id;
      const isElite = /L10[123]$/.test(id);
      const isNco = /L8[01]$|ja\.L90$/.test(id);
      const isJunior = /L70$|L61$|ja\.L8p1$/.test(id);
      if (isElite && get(`${n}_role_leader-elite.webp`)) return get(`${n}_role_leader-elite.webp`);
      if (isNco && get(`${n}_role_leader-nco.webp`)) return get(`${n}_role_leader-nco.webp`);
      if (isJunior && get(`${n}_role_leader-junior.webp`)) return get(`${n}_role_leader-junior.webp`);
      return get(`${n}_role_leader.webp`);
    }
    if (def.kind === 'hero') return get(`${n}_role_leader-elite.webp`) || get(`${n}_role_leader.webp`);
    if (def.kind === 'crew') return get(`${n}_role_crew.webp`);
    if (def.kind === 'hs') return (isEng && get(`${n}_role_hs-eng.webp`)) || get(`${n}_role_hs.webp`);
    return (isEng && get(`${n}_role_squad-eng.webp`)) || get(`${n}_role_squad.webp`);
  }

  function resolveSw(def, assetFile, face) {
    const base = path.basename(assetFile, path.extname(assetFile));
    const n = def.nationality;
    const direct = get(`${n}_svg_${base}.webp`) || (face === 'back' ? get(`${n}_svg_${n}${def.type}b.webp`) : get(`${n}_svg_${n}${def.type}.webp`));
    if (direct) return direct;
    if (face === 'back' && base.endsWith('b')) {
      return get(`${n}_svg_${base.slice(0, -1)}.webp`) || get(`${n}_svg_${n}${def.type}.webp`);
    }
    return null;
  }

  function resolveGun(def, assetFile) {
    const base = path.basename(assetFile, path.extname(assetFile));
    const n = def.nationality;
    const direct = get(`${n}_gun_svg_${base}.webp`);
    if (direct) return direct;
    if (base.endsWith('b')) {
      return get(`${n}_gun_svg_${base.slice(0, -1)}.webp`);
    }
    return null;
  }

  function resolveVehicle(def, assetFile, face) {
    const base = path.basename(assetFile, path.extname(assetFile));
    const n = def.nationality;
    if (face === 'back') {
      return { wreck: get(`${n}_veh_${base}.webp`) };
    }
    const hull = get(`${n}_veh_svg_${base}.hull.webp`);
    const turret = get(`${n}_veh_svg_${base}.turret.webp`);
    const turretJson = get(`${n}_veh_svg_${base}.turret.json`);
    if (hull && turret && turretJson) {
      return { split: { hull, turret, turretMeta: JSON.parse(fs.readFileSync(turretJson, 'utf8')) } };
    }
    if (def.id === 'ru.ShermanIII') {
      const shHull = get('am_veh_svg_M4A3.hull.webp');
      const shTurret = get('am_veh_svg_M4A3.turret.webp');
      const shJson = get('am_veh_svg_M4A3.turret.json');
      if (shHull && shTurret && shJson) {
        return { split: { hull: shHull, turret: shTurret, turretMeta: JSON.parse(fs.readFileSync(shJson, 'utf8')) } };
      }
    }
    const single = get(`${n}_veh_svg_${base}.webp`);
    if (single) return { single };
    return {};
  }

  function resolveMarker(name) {
    if (name === 'cx') return get('MS_svg_cx.webp');
    if (name.startsWith('cx-')) return get(`MS_svg_${name}.webp`);
    const mTur = name.match(/^(turret-)?(ce|bu)-(ge|ru)$/);
    if (mTur) {
      const [, isTur, state, nat] = mTur;
      const suffix = isTur ? '3' : 'nt';
      return get(`${nat}_svg_${nat}${state.toUpperCase()}${suffix}.webp`);
    }
    return null;
  }

  return { get, resolveInfantry, resolveSw, resolveGun, resolveVehicle, resolveMarker };
}
