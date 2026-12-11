import { PALETTES, counterShell, escXml } from './palettes.mjs';
import { toDataUri } from './artResolver.mjs';

const FONT = 'Liberation Sans, Arial, sans-serif';

function fallbackInfantry(kind, face, ink) {
  if (face === 'back') {
    return `<g opacity="0.62" fill="${ink}">
      <ellipse cx="32" cy="48" rx="14" ry="7"/>
      <circle cx="17" cy="46" r="5"/>
      ${kind === 'squad' ? '<ellipse cx="60" cy="60" rx="14" ry="7"/><circle cx="45" cy="58" r="5"/><ellipse cx="62" cy="30" rx="11" ry="6"/><circle cx="74" cy="28" r="4.5"/>' : ''}
    </g>`;
  }
  if (kind === 'leader' || kind === 'hero') {
    return `<g opacity="0.68" fill="${ink}">
      <circle cx="34" cy="24" r="7"/>
      <path d="M23 34 Q34 30 45 34 L48 58 L41 58 L39 84 L31 84 L31 60 L27 84 L20 84 L23 56 Z"/>
    </g>`;
  }
  const count = kind === 'squad' ? 3 : 2;
  const xs = count === 3 ? [22, 50, 76] : [34, 66];
  return `<g opacity="0.65" fill="${ink}">
    ${xs.map((x) => `<circle cx="${x}" cy="24" r="6"/><path d="M${x - 9} 33 Q${x} 30 ${x + 9} 33 L${x + 11} 58 L${x - 11} 58 Z"/>`).join('')}
  </g>`;
}

function fallbackWeapon(type, ink) {
  if (type === 'DC') {
    return `<g opacity="0.72" fill="${ink}"><rect x="14" y="34" width="28" height="24" rx="3"/><path d="M20 34 Q28 22 36 34" fill="none" stroke="${ink}" stroke-width="3"/></g>`;
  }
  if (type === 'FT') {
    return `<g opacity="0.72" fill="${ink}"><rect x="12" y="32" width="12" height="32" rx="5"/><rect x="26" y="32" width="12" height="32" rx="5"/><line x1="25" y1="64" x2="44" y2="54" stroke="${ink}" stroke-width="4"/></g>`;
  }
  if (type === 'MTR') {
    return `<g opacity="0.72" stroke="${ink}" stroke-width="4" stroke-linecap="round"><line x1="16" y1="74" x2="36" y2="30"/><line x1="28" y1="48" x2="38" y2="74"/><line x1="10" y1="74" x2="22" y2="74"/></g>`;
  }
  return `<g opacity="0.72" stroke="${ink}" stroke-width="3.5" stroke-linecap="round">
    <line x1="8" y1="48" x2="44" y2="48"/>
    <line x1="26" y1="48" x2="14" y2="78"/>
    <line x1="26" y1="48" x2="38" y2="78"/>
    <line x1="26" y1="48" x2="26" y2="74"/>
  </g>`;
}

function fallbackGun(ink, angle = -30, limbered = false) {
  if (limbered) {
    // Limbered towing configuration: wheels + split trail legs swung together into a closed towing beam with lunette ring
    return `<g transform="rotate(${angle} 60 60)" opacity="0.72" fill="${ink}" stroke="${ink}" stroke-width="3" stroke-linecap="round">
      <line x1="60" y1="16" x2="60" y2="56"/>
      <rect x="47" y="42" width="26" height="12" rx="2"/>
      <rect x="41" y="40" width="5" height="16" rx="1.5"/>
      <rect x="74" y="40" width="5" height="16" rx="1.5"/>
      <line x1="57" y1="54" x2="58.5" y2="96"/>
      <line x1="63" y1="54" x2="61.5" y2="96"/>
      <circle cx="60" cy="99" r="3" fill="none" stroke-width="2.2"/>
    </g>`;
  }
  return `<g transform="rotate(${angle} 60 60)" opacity="0.65" fill="${ink}" stroke="${ink}" stroke-width="3.5" stroke-linecap="round">
    <line x1="60" y1="22" x2="60" y2="68"/>
    <rect x="44" y="46" width="32" height="14" rx="2"/>
    <line x1="52" y1="60" x2="32" y2="96"/>
    <line x1="68" y1="60" x2="88" y2="96"/>
  </g>`;
}

function fallbackVehicle(tracked, turreted, ink) {
  return `<g transform="rotate(150 60 60)" opacity="0.65" fill="${ink}">
    <rect x="40" y="26" width="40" height="68" rx="${tracked ? 4 : 8}"/>
    ${tracked ? '<rect x="35" y="28" width="6" height="64" rx="2"/><rect x="79" y="28" width="6" height="64" rx="2"/>' : '<circle cx="38" cy="40" r="6"/><circle cx="82" cy="40" r="6"/><circle cx="38" cy="80" r="6"/><circle cx="82" cy="80" r="6"/>'}
    ${turreted ? '<circle cx="60" cy="56" r="13" fill="#ffffff" fill-opacity="0.22" stroke="#111" stroke-width="2"/><rect x="57.5" y="14" width="5" height="32" rx="1.5"/>' : '<rect x="57.5" y="14" width="5" height="24" rx="1.5"/>'}
  </g>`;
}

export function renderCounter(def, assetFile, face, resolver) {
  if (!def) {
    return renderSpecialCounter(assetFile, face, resolver);
  }
  if (def.kind === 'squad' || def.kind === 'hs' || def.kind === 'crew') {
    return face === 'back' ? renderInfantryBack(def, resolver) : renderInfantryFront(def, resolver);
  }
  if (def.kind === 'leader') {
    return renderLeader(def, face, resolver);
  }
  if (def.kind === 'sw') {
    return renderSw(def, assetFile, face, resolver);
  }
  if (def.kind === 'gun') {
    return renderGun(def, assetFile, face, resolver);
  }
  if (def.kind === 'vehicle') {
    return face === 'back' ? renderVehicleWreck(def, assetFile, resolver) : renderVehicleFront(def, assetFile, resolver);
  }
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#888"/></svg>`, mode: 'fallback' };
}

function renderSpecialCounter(assetFile, face, resolver) {
  const base = assetFile.split('/').pop().replace(/\.webp$/, '');
  if (base.startsWith('Pris106')) {
    const pal = PALETTES.x;
    const { defs, body, clipId } = counterShell(pal);
    const isHs = base.includes('H');
    const isPrisoner = !base.endsWith('E');
    const ink = pal.ink;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
      <defs>${defs}</defs>
      ${body}
      <g clip-path="url(#${clipId})">
        ${fallbackInfantry(isHs ? 'hs' : 'squad', 'front', ink)}
        <text x="50" y="18" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="11" fill="${ink}">${isPrisoner ? 'PRISONER' : 'UNARMED'}</text>
        <text x="50" y="90" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="22" fill="${ink}">(1)-0-6</text>
      </g>
    </svg>`;
    return { svg, mode: 'procedural' };
  }
  const m = base.match(/^(ge|ru|am|br|it|al)Hero(b?)$/);
  if (m) {
    const [, nat, isBack] = m;
    const pal = PALETTES[nat] ?? PALETTES.ge;
    const { defs, body, clipId } = counterShell(pal);
    const ink = pal.ink;
    const art = isBack
      ? (resolver.get(`${nat}_role_hero-wounded.webp`) || resolver.get(`${nat}_role_hero.webp`) || resolver.get(`${nat}_role_leader.webp`))
      : (resolver.get(`${nat}_role_hero.webp`) || resolver.get(`${nat}_role_leader.webp`));
    const stats = isBack ? '1-3-8' : '1-4-9';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
      <defs>${defs}</defs>
      ${body}
      <g clip-path="url(#${clipId})">
        ${art ? `<image href="${toDataUri(art)}" x="2" y="5" width="66" height="90" preserveAspectRatio="xMidYMid meet"/>` : fallbackInfantry('hero', 'front', ink)}
        ${isBack ? `<text x="77" y="19" text-anchor="middle" font-family="${FONT}" font-weight="900" font-size="14" fill="${ink}">3MF</text>` : ''}
        <text x="82" y="${isBack ? 61 : 54}" text-anchor="middle" font-family="${FONT}" font-weight="900" font-size="21" fill="${ink}" transform="rotate(-90 82 ${isBack ? 61 : 54})">${stats}</text>
      </g>
    </svg>`;
    return { svg, mode: art ? 'hd' : 'fallback' };
  }
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#666"/><text x="50" y="55" text-anchor="middle" fill="#fff" font-size="12">${escXml(base)}</text></svg>`, mode: 'fallback' };
}

/** Exact ASL top-right class badge matching original VASL counters. */
function renderClassBadge(def, ink) {
  if (def.kind === 'crew') return '';
  const id = def.id;
  // German SS, para, and 228/128h print no class letter
  if (def.nationality === 'ge' && (id === 'ge.228' || id === 'ge.128h' || id.endsWith('.p') || id.endsWith('.s') || id.endsWith('.sae'))) {
    return '';
  }
  // German 468 / 248h: boxed [E]; their .ae variants print "A"
  if (id === 'ge.468' || id === 'ge.248h') {
    return `<rect x="74" y="6" width="18" height="19" fill="none" stroke="${ink}" stroke-width="1.8"/>
      <text x="83" y="21" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="15.5" fill="${ink}">E</text>`;
  }
  if (id === 'ge.468.ae' || id === 'ge.248h.ae') {
    return `<text x="91" y="21" text-anchor="end" font-family="${FONT}" font-weight="800" font-size="15.5" fill="${ink}">A</text>`;
  }
  // German 548 / 238h: circled (E)
  if (id === 'ge.548' || id === 'ge.238h') {
    return `<circle cx="83" cy="15.5" r="9.5" fill="none" stroke="${ink}" stroke-width="1.8"/>
      <text x="83" y="21" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="14.5" fill="${ink}">E</text>`;
  }
  // Russian 628.ae / 328h.ae: circled (E); 628 / 328h: plain E
  if (id === 'ru.628.ae' || id === 'ru.328h.ae') {
    return `<circle cx="83" cy="15.5" r="9.5" fill="none" stroke="${ink}" stroke-width="1.8"/>
      <text x="83" y="21" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="14.5" fill="${ink}">E</text>`;
  }
  if (id === 'ru.628' || id === 'ru.328h') {
    return `<text x="91" y="21" text-anchor="end" font-family="${FONT}" font-weight="800" font-size="15.5" fill="${ink}">E</text>`;
  }
  // Assault Engineer (.ae) prints "AE" top-right (replaces quality)
  if (id.endsWith('.ae')) {
    return `<text x="92" y="20" text-anchor="end" font-family="${FONT}" font-weight="800" font-size="14" fill="${ink}">AE</text>`;
  }
  if (!def.quality) return '';
  // Russian class letters and Italian 347/137h [1] are boxed
  if (def.nationality === 'ru' || id === 'it.347' || id === 'it.137h') {
    return `<rect x="74" y="6" width="18" height="19" fill="none" stroke="${ink}" stroke-width="1.8"/>
      <text x="83" y="21" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="15.5" fill="${ink}">${escXml(def.quality)}</text>`;
  }
  return `<text x="91" y="21" text-anchor="end" font-family="${FONT}" font-weight="800" font-size="15.5" fill="${ink}">${escXml(def.quality)}</text>`;
}

function renderInfantryFront(def, resolver) {
  const pal = PALETTES[def.nationality] ?? PALETTES.ge;
  const isJaReduced = def.nationality === 'ja' && /r(\.|$)/.test(def.id);
  const { defs, body, clipId } = counterShell(pal, { redBottomStripe: isJaReduced });
  const ink = pal.ink;
  const art = resolver.resolveInfantry(def, 'front');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <defs>${defs}</defs>
    ${body}
    <g clip-path="url(#${clipId})">
      ${art ? `<image href="${toDataUri(art)}" x="4" y="8" width="92" height="58" preserveAspectRatio="xMidYMax meet"/>` : fallbackInfantry(def.kind, 'front', ink)}
      ${renderClassBadge(def, ink)}
      <g font-family="${FONT}" font-weight="800" fill="${ink}">
        <text x="22" y="89" text-anchor="middle" font-size="25">${def.fp}</text>
        ${def.assaultFire ? `<line x1="14" y1="92.5" x2="30" y2="92.5" stroke="${ink}" stroke-width="2.6"/>` : ''}
        ${def.smoke ? `<text x="36" y="79" text-anchor="middle" font-size="12.5">${def.smoke}</text>` : ''}
        <rect x="32.5" y="81" width="7" height="2.8" fill="${ink}"/>
        <text x="50" y="89" text-anchor="middle" font-size="25">${def.range}</text>
        ${def.sprayingFire ? `<line x1="42" y1="92.5" x2="58" y2="92.5" stroke="${ink}" stroke-width="2.6"/>` : ''}
        <rect x="60.5" y="81" width="7" height="2.8" fill="${ink}"/>
        <text x="78" y="89" text-anchor="middle" font-size="25">${def.morale}</text>
        ${def.elrExempt ? `<line x1="70" y1="92.5" x2="86" y2="92.5" stroke="${ink}" stroke-width="2.6"/>` : ''}
      </g>
    </g>
  </svg>`;
  return { svg, mode: art ? 'hd' : 'fallback' };
}

function renderInfantryBack(def, resolver) {
  const pal = PALETTES[def.nationality] ?? PALETTES.ge;
  const { defs, body, clipId } = counterShell(pal);
  const ink = pal.ink;
  const art = resolver.resolveInfantry(def, 'back');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <defs>${defs}</defs>
    ${body}
    <g clip-path="url(#${clipId})">
      ${art ? `<image href="${toDataUri(art)}" x="4" y="10" width="82" height="72" preserveAspectRatio="xMidYMid meet"/>` : fallbackInfantry(def.kind, 'back', ink)}
      ${def.selfRally
        ? `<rect x="68" y="68" width="24" height="25" fill="${pal.mid}" fill-opacity="0.75" stroke="${ink}" stroke-width="2.2"/>
           <text x="80" y="88" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="22" fill="${ink}">${def.brokenMorale}</text>`
        : `<text x="83" y="91" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="27" fill="${ink}">${def.brokenMorale}</text>`
      }
    </g>
  </svg>`;
  return { svg, mode: art ? 'hd' : 'fallback' };
}

function renderLeader(def, face, resolver) {
  const pal = PALETTES[def.nationality] ?? PALETTES.ge;
  const { defs, body, clipId } = counterShell(pal);
  const ink = pal.ink;
  const art = resolver.resolveInfantry(def, face);
  const mod = def.leadership > 0 ? `+${def.leadership}` : def.leadership === 0 ? '-0' : String(def.leadership);

  if (face === 'back') {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
      <defs>${defs}</defs>
      ${body}
      <g clip-path="url(#${clipId})">
        ${art ? `<image href="${toDataUri(art)}" x="4" y="10" width="84" height="62" preserveAspectRatio="xMidYMid meet"/>` : fallbackInfantry('leader', 'back', ink)}
        <rect x="68" y="68" width="24" height="25" fill="${pal.mid}" fill-opacity="0.75" stroke="${ink}" stroke-width="2.2"/>
        <text x="80" y="88" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="${def.brokenMorale >= 10 ? 18 : 22}" fill="${ink}">${def.brokenMorale}</text>
      </g>
    </svg>`;
    return { svg, mode: art ? 'hd' : 'fallback' };
  }

  const mirrorLeader = /L102$|L91$|L80$|L61$|ja\.L101$|ja\.L90$/.test(def.id);
  const leaderImg = art
    ? (mirrorLeader
      ? `<g transform="translate(68 0) scale(-1 1)"><image href="${toDataUri(art)}" x="4" y="8" width="60" height="84" preserveAspectRatio="xMidYMid meet"/></g>`
      : `<image href="${toDataUri(art)}" x="4" y="8" width="60" height="84" preserveAspectRatio="xMidYMid meet"/>`)
    : fallbackInfantry('leader', 'front', ink);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <defs>${defs}</defs>
    ${body}
    <g clip-path="url(#${clipId})">
      ${leaderImg}
      <text x="80" y="54" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="22" fill="${ink}" transform="rotate(-90 80 54)">${def.morale}${mod}</text>
    </g>
  </svg>`;
  return { svg, mode: art ? 'hd' : 'fallback' };
}

function renderSw(def, assetFile, face, resolver) {
  const pal = PALETTES[def.nationality] ?? PALETTES.ge;
  const { defs, body, clipId } = counterShell(pal);
  const ink = pal.ink;
  const art = resolver.resolveSw(def, assetFile, face);
  const is50 = def.id.includes('50');

  if (face === 'back') {
    if (def.type === 'DC') {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <defs>${defs}</defs>${body}
        <g clip-path="url(#${clipId})" font-family="${FONT}" fill="${ink}" text-anchor="middle">
          <rect x="6" y="7" width="88" height="86" rx="4" fill="#ffffff" fill-opacity="0.88" stroke="${ink}" stroke-width="1.6"/>
          <text x="50" y="23" font-weight="800" font-size="11.5">Place MPh</text>
          <text x="50" y="36" font-weight="800" font-size="11.5">Attack AFPh</text>
          <line x1="12" y1="43" x2="88" y2="43" stroke="${ink}" stroke-width="1.2"/>
          <text x="50" y="57" font-weight="800" font-size="11.5">Thrown</text>
          <text x="50" y="70" font-weight="800" font-size="12">+2/+3</text>
          <line x1="12" y1="76" x2="88" y2="76" stroke="${ink}" stroke-width="1.2"/>
          <text x="50" y="89" font-weight="800" font-size="11">Set: 36 FP</text>
        </g>
      </svg>`;
      return { svg, mode: 'procedural' };
    }
    if (def.type === 'FT') {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <defs>${defs}</defs>${body}
        <g clip-path="url(#${clipId})" font-family="${FONT}" fill="${ink}" text-anchor="middle">
          <rect x="6" y="7" width="88" height="86" rx="4" fill="#ffffff" fill-opacity="0.88" stroke="${ink}" stroke-width="1.6"/>
          <text x="50" y="29" font-weight="800" font-size="13">No AFPh</text>
          <text x="50" y="45" font-weight="800" font-size="13">penalty</text>
          <line x1="12" y1="54" x2="88" y2="54" stroke="${ink}" stroke-width="1.2"/>
          <text x="50" y="70" font-weight="800" font-size="13">-1 DRM</text>
          <text x="50" y="86" font-weight="800" font-size="12">vs Owner</text>
        </g>
      </svg>`;
      return { svg, mode: 'procedural' };
    }
    if (def.latw && def.latw.th) {
      const rows = Object.entries(def.latw.th);
      const hasRepair = Boolean(def.repair);
      const startY = hasRepair ? 34 : (rows.length <= 4 ? 26 : 19);
      const step = hasRepair ? 16.5 : (rows.length <= 4 ? 19 : 14.5);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <defs>${defs}</defs>${body}
        <g clip-path="url(#${clipId})" font-family="${FONT}" fill="${ink}">
          ${hasRepair ? `<text x="10" y="20" text-anchor="start" font-weight="900" font-size="16">R${def.repair}</text>` : ''}
          ${hasRepair && def.removeOnRepair6 ? `<text x="90" y="20" text-anchor="end" font-weight="900" font-size="16">X6</text>` : ''}
          <text x="16" y="${hasRepair ? 60 : 52}" text-anchor="middle" font-weight="900" font-size="13.5" transform="rotate(-90 16 ${hasRepair ? 60 : 52})">Range</text>
          <text x="61" y="${hasRepair ? 60 : 52}" text-anchor="middle" font-weight="900" font-size="13.5" transform="rotate(-90 61 ${hasRepair ? 60 : 52})">TH#</text>
          ${rows.map(([rng, th], i) => `
            <text x="38" y="${startY + i * step}" text-anchor="middle" font-weight="900" font-size="13.5">${escXml(rng)}</text>
            <text x="82" y="${startY + i * step}" text-anchor="middle" font-weight="900" font-size="13.5">${escXml(th)}</text>
          `).join('')}
        </g>
      </svg>`;
      return { svg, mode: 'procedural' };
    }
    const isMgBack = def.type === 'HMG' || def.type === 'MMG' || def.type === 'LMG';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
      <defs>${defs}</defs>${body}
      <g clip-path="url(#${clipId})">
        <line x1="12" y1="12" x2="88" y2="88" stroke="#ffffff" stroke-width="6.5" opacity="0.92"/>
        <line x1="88" y1="12" x2="12" y2="88" stroke="#ffffff" stroke-width="6.5" opacity="0.92"/>
        ${art ? `<image href="${toDataUri(art)}" ${isMgBack ? 'x="20" y="8" width="52" height="84"' : 'x="10" y="20" width="62" height="60"'} preserveAspectRatio="xMidYMid meet"/>` : fallbackWeapon(def.type, ink)}
        ${def.repair ? `<text x="8" y="22" text-anchor="start" font-family="${FONT}" font-weight="800" font-size="18" fill="${ink}">R${def.repair}</text>` : ''}
        ${def.pp !== undefined ? `<text x="86" y="50" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="13" fill="${ink}" transform="rotate(-90 86 50)">${def.pp}PP</text>` : ''}
        ${is50 ? `<text x="10" y="90" text-anchor="start" font-family="${FONT}" font-weight="800" font-size="13" fill="${ink}">.50</text>` : ''}
        ${def.removeOnRepair6 ? `<text x="92" y="92" text-anchor="end" font-family="${FONT}" font-weight="800" font-size="18" fill="${ink}">X6</text>` : ''}
      </g>
    </svg>`;
    return { svg, mode: art ? 'hd' : 'fallback' };
  }

  const isMtr = def.type === 'MTR';
  const isMg = def.type === 'HMG' || def.type === 'MMG' || def.type === 'LMG';
  const isJaMtr = def.id === 'ja.MTR';
  const isJaAtr = def.id === 'ja.ATR';
  const title = def.id.startsWith('am.BAZ') ? def.id.slice(3) : def.type;
  let statLine = '';
  if (isMtr && def.ordnance) {
    statLine = `[${def.ordnance.minRange ?? 2}-${def.ordnance.maxRange ?? def.range}]${isJaMtr ? '*' : ''}`;
  } else if (def.fp !== undefined && def.range !== undefined) {
    statLine = `${def.fp}-${def.range}`;
  }
  const tkText = def.latw?.tk ? `${def.latw.tk}TK` : '';
  const wpText = def.id === 'am.BAZ45' ? 'WP6' : '';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <defs>${defs}</defs>${body}
    <g clip-path="url(#${clipId})">
      ${art ? `<image href="${toDataUri(art)}" ${isMg ? 'x="2" y="6" width="42" height="88"' : 'x="3" y="14" width="44" height="72"'} preserveAspectRatio="xMidYMid meet"/>` : fallbackWeapon(def.type, ink)}
      ${def.id === 'am.MTR' ? `<text x="9" y="20" text-anchor="start" font-family="${FONT}" font-weight="800" font-size="13" fill="${ink}">M2</text>` : ''}
      ${isJaAtr ? `<text x="14" y="54" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="10.5" fill="${ink}" transform="rotate(-90 14 54)">20L Type 97</text>` : ''}
      <text x="93" y="21" text-anchor="end" font-family="${FONT}" font-weight="800" font-size="${title.length > 4 ? 15 : title.length > 3 ? 16 : 19}" fill="${ink}">${escXml(title)}</text>
      ${def.pp !== undefined && def.pp > 0 ? `<text x="54" y="50" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="12.5" fill="${ink}" transform="rotate(-90 54 50)">${def.pp}PP</text>` : ''}
      ${is50 ? `<text x="80" y="67" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="12" fill="${ink}">.50</text>` : ''}
      ${def.rof ? `<rect x="68" y="30" width="23" height="23" fill="none" stroke="${ink}" stroke-width="2.2"/><text x="79.5" y="48" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="${isJaMtr ? 14.5 : 17}" fill="${ink}">${def.rof}${isJaMtr ? '*' : ''}</text>` : ''}
      ${wpText ? `<text x="93" y="39" text-anchor="end" font-family="${FONT}" font-weight="800" font-size="11.5" fill="${ink}">${wpText}</text>` : ''}
      ${tkText ? `<text x="93" y="54" text-anchor="end" font-family="${FONT}" font-weight="800" font-size="13" fill="${ink}">${escXml(tkText)}</text>` : ''}
      ${def.b && def.b < 12 ? `<text x="93" y="69" text-anchor="end" font-family="${FONT}" font-weight="800" font-size="12" fill="${ink}">B${def.b}</text>` : ''}
      ${def.x ? `<text x="93" y="69" text-anchor="end" font-family="${FONT}" font-weight="800" font-size="12" fill="${ink}">X${def.x}</text>` : ''}
      ${isMtr && def.ordnance?.caliber ? `<text x="8" y="90" text-anchor="start" font-family="${FONT}" font-weight="900" font-size="17" fill="${ink}">${def.ordnance.caliber}</text>` : ''}
      ${statLine ? `<text x="93" y="90" text-anchor="end" font-family="${FONT}" font-weight="800" font-size="${statLine.length > 6 ? 14 : statLine.length > 5 ? 15.5 : statLine.length > 4 ? 18 : 20.5}" fill="${ink}">${escXml(statLine)}</text>` : ''}
      ${isMg && def.range >= 10 ? `<line x1="65" y1="93.5" x2="93" y2="93.5" stroke="${ink}" stroke-width="2.4"/>` : ''}
    </g>
  </svg>`;
  return { svg, mode: art ? 'hd' : 'fallback' };
}

const FIRES_LIMBERED = new Set(['ge.AA20L4', 'ge.AA20L6', 'ge.AA88L', 'ge.AA88LL41', 'ge.AT88LL', 'br.AA40L', 'br.AR88', 'br.AT40L']);
const RED_M_GUNS = new Set(['ge.AA2020', 'ge.AA3712', 'ge.AA88L', 'ge.AT88NT', 'ru.AA85L', 'ru.AR122L', 'ru.AR152s', 'am.AA76L', 'am.AR155_', 'it.AR105']);
const GUN_SPECIAL_FRONT = {
  'ge.AA37L8': 'H5[9]',
  'ge.AT37L': 'H6[9]',
  'ge.AT50L': '[75]',
};

function renderGun(def, assetFile, face, resolver) {
  const pal = PALETTES[def.nationality] ?? PALETTES.ge;
  const { defs, body, clipId } = counterShell(pal, { size: 120 });
  const ink = pal.ink;
  const art = resolver.resolveGun(def, assetFile);
  const barrelBase = `${def.caliber}${def.barrel ?? ''}`;
  const ifeSuffix = def.ife ? `(${def.ife})` : '';
  const barrel = `${barrelBase}${ifeSuffix}`;
  const isLimbered = face === 'limbered';
  const isMalf = face === 'back';
  const circledM = !def.qsu && def.m !== undefined && def.m <= 7;
  const isRedM = def.targetSize === 'large' || RED_M_GUNS.has(def.id);
  const mColor = isRedM ? '#b91c1c' : ink;
  const gunAngle = def.type === 'MTR' ? -30 : 150;
  const artNode = art
    ? `<g transform="rotate(${gunAngle} 60 60)"><image href="${toDataUri(art)}" x="15" y="15" width="90" height="90" preserveAspectRatio="xMidYMid meet"/></g>`
    : fallbackGun(ink, gunAngle, isLimbered);

  // Classic ASL Gun Malf back: white X, R# top-right, M# below R#, X6 bottom-left
  const renderMBlock = (yBase, color) => {
    if (def.m === undefined) return '';
    if (circledM) {
      return `<text x="86" y="${yBase}" text-anchor="end" font-family="${FONT}" font-weight="800" font-size="13.5" fill="${ink}">M</text>
         <circle cx="96" cy="${yBase - 5}" r="8.5" fill="none" stroke="${color}" stroke-width="1.8"/>
         <text x="96" y="${yBase}" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="13.5" fill="${color}">${def.m}</text>`;
    }
    if (def.qsu) {
      return `<text x="85" y="${yBase}" text-anchor="end" font-family="${FONT}" font-weight="800" font-size="13.5" fill="${ink}">M</text>
         <circle cx="97" cy="${yBase - 5}" r="9.5" fill="#ffffff" opacity="0.96"/>
         <text x="97" y="${yBase}" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="${def.m >= 10 ? 12 : 13.5}" fill="${color}">${def.m}</text>`;
    }
    return `<text x="108" y="${yBase}" text-anchor="end" font-family="${FONT}" font-weight="800" font-size="13.5" fill="${color}">M${def.m}</text>`;
  };

  if (isMalf) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
      <defs>${defs}</defs>${body}
      <g clip-path="url(#${clipId})">
        <line x1="14" y1="14" x2="106" y2="106" stroke="#ffffff" stroke-width="7.5" opacity="0.92"/>
        <line x1="106" y1="14" x2="14" y2="106" stroke="#ffffff" stroke-width="7.5" opacity="0.92"/>
        ${artNode}
        <text x="108" y="24" text-anchor="end" font-family="${FONT}" font-weight="900" font-size="19" fill="${ink}">R${def.repair ?? 1}</text>
        ${renderMBlock(44, mColor)}
        <text x="10" y="110" text-anchor="start" font-family="${FONT}" font-weight="900" font-size="19" fill="${ink}">X6</text>
      </g>
    </svg>`;
    return { svg, mode: art ? 'hd' : 'fallback' };
  }

  const firesLimbered = isLimbered && FIRES_LIMBERED.has(def.id);
  const showCircle = def.mount === '360' && (!isLimbered || firesLimbered);
  const rangeStr = def.minRange !== undefined && def.maxRange !== undefined ? `[${def.minRange}-${def.maxRange}]` : (GUN_SPECIAL_FRONT[def.id] ?? '');
  const limMColor = isLimbered && circledM ? '#b91c1c' : mColor;

  const mBlock = renderMBlock(43, limMColor);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
    <defs>${defs}</defs>${body}
    <g clip-path="url(#${clipId})">
      ${showCircle ? `<circle cx="60" cy="60" r="49" fill="none" stroke="#ffffff" stroke-width="4" opacity="0.92"/>` : ''}
      ${artNode}
      ${isLimbered ? `<text x="8" y="18" text-anchor="start" font-family="${FONT}" font-weight="700" font-size="13" fill="${ink}">Limbered</text>` : ''}
      ${(!isLimbered || firesLimbered) ? `<text x="108" y="22" text-anchor="end" font-family="${FONT}" font-weight="800" font-size="17.5" fill="${ink}">${escXml(def.type)}</text>` : ''}
      ${mBlock}
      ${(!isLimbered || firesLimbered) && def.rof ? `
        <rect x="8" y="${isLimbered ? 46 : 64}" width="21" height="21" fill="none" stroke="${ink}" stroke-width="2"/>
        <text x="18.5" y="${isLimbered ? 62 : 80}" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="15.5" fill="${ink}">${isLimbered ? 1 : def.rof}</text>
      ` : ''}
      ${(!isLimbered || firesLimbered) && def.b && def.b < 12 ? `<text x="9" y="${isLimbered ? 84 : 58}" text-anchor="start" font-family="${FONT}" font-weight="800" font-size="13" fill="${ink}">B${def.b}</text>` : ''}
      ${(!isLimbered || firesLimbered) ? `<text x="8" y="110" text-anchor="start" font-family="${FONT}" font-weight="800" font-size="${barrel.length > 5 ? 16 : 19.5}" fill="${ink}">${escXml(barrel)}</text>` : ''}
      ${!isLimbered && rangeStr ? `<text x="108" y="110" text-anchor="end" font-family="${FONT}" font-weight="800" font-size="12.5" fill="${ink}">${escXml(rangeStr)}</text>` : ''}
    </g>
  </svg>`;
  return { svg, mode: art ? 'hd' : 'fallback' };
}

function formatVehicleMg(mg, maMg) {
  if (!mg && !maMg) return '';
  if (!mg && maMg && typeof maMg === 'object' && maMg.fp !== undefined) {
    return `-/${maMg.fp}`;
  }
  if (!mg) return '';
  const hasB = mg.bmg !== undefined;
  const hasC = mg.cmg !== undefined;
  const hasA = mg.aamg !== undefined;
  const hasR = mg.rmg !== undefined;
  if (!hasB && !hasC && !hasA && !hasR) return '';
  const b = hasB ? String(mg.bmg) : '-';
  const c = hasC ? String(mg.cmg) : '-';
  let out = hasA ? `${b}/${c}/${mg.aamg}` : `${b}/${c}`;
  if (hasR) out += `R${mg.rmg}`;
  return out;
}

/** Exact ASL AF notation (D1.61): turret < hull -> circle; turret > hull -> square; equal -> plain. */
function renderAfFactor(val, hullVal, turretVal, turreted, cx, cy, pal, ink, isRed) {
  const color = isRed ? '#b91c1c' : ink;
  const fontSize = val >= 10 ? 13.5 : 15.5;
  if (turretVal !== undefined && turretVal < hullVal) {
    return `<circle cx="${cx}" cy="${cy}" r="10" fill="${pal.mid}" fill-opacity="0.72" stroke="${color}" stroke-width="1.9"/>
      <text x="${cx}" y="${cy + 5.5}" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="${fontSize}" fill="${color}">${val}</text>`;
  }
  if (turretVal !== undefined && turretVal > hullVal) {
    return `<rect x="${cx - 10}" y="${cy - 9.5}" width="20" height="19" fill="${pal.mid}" fill-opacity="0.72" stroke="${color}" stroke-width="1.9"/>
      <text x="${cx}" y="${cy + 5.5}" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="${fontSize}" fill="${color}">${val}</text>`;
  }
  return `<text x="${cx}" y="${cy + 5.5}" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="${fontSize + 0.5}" fill="${color}">${val}</text>`;
}

function renderVehicleFront(def, assetFile, resolver) {
  const pal = PALETTES[def.nationality] ?? PALETTES.ge;
  const { defs, body, clipId } = counterShell(pal, { size: 120 });
  const ink = pal.ink;
  const resolved = resolver.resolveVehicle(def, assetFile, 'front');
  const turreted = def.turret !== 'NT';

  let vehicleArt = '';
  let mode = 'fallback';
  if (resolved.split) {
    const { hull, turret, turretMeta } = resolved.split;
    const artSize = 86;
    const ox = 60 - artSize / 2;
    const oy = 60 - artSize / 2;
    const px = ox + (turretMeta.pivot[0] / 1024) * artSize;
    const py = oy + (turretMeta.pivot[1] / 1024) * artSize;
    vehicleArt = `<g transform="rotate(150 60 60)">
      <image href="${toDataUri(hull)}" x="${ox}" y="${oy}" width="${artSize}" height="${artSize}" preserveAspectRatio="xMidYMid meet"/>
      <g transform="rotate(0 ${px} ${py})">
        <image href="${toDataUri(turret)}" x="${ox}" y="${oy}" width="${artSize}" height="${artSize}" preserveAspectRatio="xMidYMid meet"/>
      </g>
    </g>`;
    mode = 'hd';
  } else if (resolved.single) {
    vehicleArt = `<g transform="rotate(150 60 60)">
      <image href="${toDataUri(resolved.single)}" x="17" y="17" width="86" height="86" preserveAspectRatio="xMidYMid meet"/>
    </g>`;
    mode = 'hd';
  } else {
    vehicleArt = fallbackVehicle(def.tracked, turreted, ink);
  }

  const maRaw = def.ma ? `${def.ma.caliber}${def.ma.barrel ?? ''}` : (def.maMg ? '*CMG' : '');
  const maBase = def.id === 'ru.KV2' ? '*152' : def.id === 'ru.ShermanIII' ? '*75' : maRaw;
  const maIfe = def.ma?.ife ? `(${def.ma.ife})` : '';
  const ma = `${maBase}${maIfe}`;
  const mgText = formatVehicleMg(def.mg, def.maMg);
  const showMpStar = def.id === 'ge.pzvg' || def.id === 'am.M8AC';
  const mpText = `${showMpStar ? '*' : ''}${def.mp}`;
  const mpColor = def.redMp ? '#b91c1c' : ink;
  const hFront = def.af?.hull?.front ?? 0;
  const hSide = def.af?.hull?.side ?? 0;
  const tFront = def.af?.turret?.front;
  const tSide = def.af?.turret?.side;
  const BLACK_HIGH_FRONT = new Set(['ge.jgpz38', 'ru.IS2', 'ru.T3485', 'ru.T34M41', 'ru.T34M43']);
  const frontRed = (hFront >= 11 && !BLACK_HIGH_FRONT.has(def.id)) || def.id === 'am.M4A3' || def.id === 'ja.ty89Bchiro' || def.id === 'ru.KV2' || def.id === 'ru.ShermanIII';
  const sideRed = hSide >= 8 && def.id !== 'ru.IS2';

  // Russian radio-less / slow-turret tanks use a white SQUARE frame instead of a white circle
  const SQUARE_FRAME_VEH = new Set(['ru.BT7M37', 'ru.IS2', 'ru.KV1M41', 'ru.T3485', 'ru.T34M41', 'ru.T34M43']);
  const NO_FRAME_VEH = new Set(['ru.KV2']);
  const useSquareFrame = SQUARE_FRAME_VEH.has(def.id);
  const frameEl = NO_FRAME_VEH.has(def.id)
    ? ''
    : useSquareFrame
      ? `<rect x="11" y="11" width="98" height="98" rx="4" fill="none" stroke="#ffffff" stroke-width="4" opacity="0.92"/>`
      : turreted
        ? `<circle cx="60" cy="60" r="49" fill="none" stroke="#ffffff" stroke-width="4" opacity="0.92"/>`
        : '';

  // Top-left turret type indicator (ST/1MT = square, RST = circle; omitted on square-frame Russian tanks where the frame itself marks it)
  const turretBadge = useSquareFrame
    ? ''
    : (def.turret === 'ST' || def.turret === '1MT')
      ? `<rect x="8" y="8" width="13" height="13" fill="none" stroke="${ink}" stroke-width="1.8"/>`
      : def.turret === 'RST'
        ? `<circle cx="14.5" cy="14.5" r="7" fill="none" stroke="${ink}" stroke-width="1.8"/>`
        : '';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
    <defs>${defs}</defs>${body}
    <g clip-path="url(#${clipId})">
      ${frameEl}
      ${vehicleArt}
      ${turretBadge}
      <rect x="70" y="6" width="41" height="22" rx="${def.tracked ? 11 : 2.5}" fill="#ffffff" opacity="0.96"/>
      <text x="90.5" y="23" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="${mpText.length > 2 ? 16 : 18.5}" fill="${mpColor}">${escXml(mpText)}</text>
      ${renderAfFactor(hFront, hFront, tFront, turreted, 99, 42, pal, ink, frontRed)}
      ${renderAfFactor(hSide, hSide, tSide, turreted, 99, 65, pal, ink, sideRed)}
      ${def.ma?.b && def.ma.b < 12 ? (def.ma.lowAmmo
        ? `<circle cx="20" cy="55" r="11" fill="${pal.mid}" fill-opacity="0.72" stroke="${ink}" stroke-width="1.6"/><text x="20" y="59" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="10.5" fill="${ink}">B${def.ma.b}</text>`
        : `<text x="8" y="59" text-anchor="start" font-family="${FONT}" font-weight="800" font-size="12" fill="${ink}">B${def.ma.b}</text>`) : ''}
      ${def.ma?.rof ? `<rect x="8" y="64" width="21" height="21" fill="${pal.mid}" fill-opacity="0.72" stroke="${ink}" stroke-width="2"/><text x="18.5" y="80" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="15.5" fill="${ink}">${def.ma.rof}</text>` : ''}
      ${ma ? `<text x="8" y="111" text-anchor="start" font-family="${FONT}" font-weight="800" font-size="${ma.length > 5 ? 15.5 : ma.length > 4 ? 17 : 19}" fill="${ink}">${escXml(ma)}</text>` : ''}
      ${mgText ? `<text x="110" y="111" text-anchor="end" font-family="${FONT}" font-weight="800" font-size="${mgText.length > 5 ? 12.5 : mgText.length > 4 ? 13.5 : 15}" fill="${ink}">${escXml(mgText)}</text>` : ''}
    </g>
  </svg>`;
  return { svg, mode };
}

function renderVehicleWreck(def, assetFile, resolver) {
  const pal = PALETTES.wreck;
  const { defs, body, clipId } = counterShell(pal, { size: 120 });
  const resolved = resolver.resolveVehicle(def, assetFile, 'back');
  const art = resolved.wreck;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
    <defs>${defs}</defs>${body}
    <g clip-path="url(#${clipId})">
      ${art
        ? `<g transform="rotate(150 60 60)"><image href="${toDataUri(art)}" x="18" y="14" width="84" height="92" preserveAspectRatio="xMidYMid meet"/></g>`
        : `${fallbackVehicle(def.tracked, def.turret !== 'NT', '#333')}<line x1="24" y1="24" x2="96" y2="96" stroke="#b91c1c" stroke-width="4" opacity="0.6"/><line x1="96" y1="24" x2="24" y2="96" stroke="#b91c1c" stroke-width="4" opacity="0.6"/>`
      }
    </g>
  </svg>`;
  return { svg, mode: art ? 'hd' : 'fallback' };
}
