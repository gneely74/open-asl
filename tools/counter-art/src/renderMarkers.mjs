import { PALETTES, counterShell, escXml } from './palettes.mjs';
import { toDataUri } from './artResolver.mjs';

const FONT = 'Liberation Sans, Arial, sans-serif';

const M_BLACK = { top: '#26292e', mid: '#181a1e', bot: '#0e1012', ink: '#ffffff', edgeLight: '#5a6069', edgeDark: '#000000' };
const M_BLUE = { top: '#78b8e6', mid: '#5ca3d6', bot: '#468dc2', ink: '#101418', edgeLight: '#bfe0f7', edgeDark: '#234a69' };
const M_LAVENDER = { top: '#c4b5fd', mid: '#a78bfa', bot: '#8b5cf6', ink: '#141024', edgeLight: '#ede9fe', edgeDark: '#4c1d95' };
const M_LIME = { top: '#d2df55', mid: '#bfd03c', bot: '#a6b828', ink: '#141708', edgeLight: '#eef5a6', edgeDark: '#4e590e' };
const M_STONE = { top: '#d8d9db', mid: '#c4c6ca', bot: '#aeb1b6', ink: '#141618', edgeLight: '#f3f4f6', edgeDark: '#52555a' };

function multiLine(pal, rows, opts = {}) {
  const { size = 100, border = null, graphic = '' } = opts;
  const { defs, body, clipId } = counterShell(pal, { size });
  const cx = size / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">
    <defs>${defs}</defs>
    ${body}
    <g clip-path="url(#${clipId})" font-family="${FONT}">
      ${border ? `<rect x="5" y="5" width="${size - 10}" height="${size - 10}" rx="4" fill="none" stroke="${border}" stroke-width="2.6"/>` : ''}
      ${graphic}
      ${rows.map((r) => `<text x="${r.x ?? cx}" y="${r.y}" text-anchor="${r.anchor ?? 'middle'}" font-weight="${r.weight ?? 800}" font-size="${r.size}" fill="${r.color ?? pal.ink}"${r.rot ? ` transform="rotate(${r.rot} ${r.x ?? cx} ${r.y})"` : ''}>${escXml(r.text)}</text>`).join('')}
    </g>
  </svg>`;
}

function starburst(cx, cy, rOuter, rInner, color, fill = '#ffffff') {
  const pts = [];
  const spikes = 10;
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? rOuter : rInner;
    const a = (i * Math.PI) / spikes - Math.PI / 2;
    pts.push(`${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`);
  }
  return `<polygon points="${pts.join(' ')}" fill="${fill}" stroke="${color}" stroke-width="2.2"/>`;
}

function skullIcon(cx, cy, scale = 1) {
  return `<g transform="translate(${cx} ${cy}) scale(${scale})" fill="#181818" stroke="#181818">
    <line x1="-13" y1="-9" x2="13" y2="9" stroke-width="2.6" stroke-linecap="round"/>
    <line x1="13" y1="-9" x2="-13" y2="9" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="0" cy="-2" r="6.5" fill="#fdfbf6" stroke-width="1.8"/>
    <rect x="-3.5" y="3" width="7" height="4" rx="1" fill="#fdfbf6" stroke-width="1.5"/>
    <circle cx="-2.4" cy="-2.5" r="1.4" stroke="none"/>
    <circle cx="2.4" cy="-2.5" r="1.4" stroke="none"/>
  </g>`;
}

function flameIcon(cx, cy, scale = 1, outer = '#e86a17', inner = '#fde047') {
  return `<g transform="translate(${cx} ${cy}) scale(${scale})">
    <path d="M-16,14 C-20,4 -16,-7 -9,-12 C-11,-4 -7,-2 -4,-18 C-1,-11 1,-22 5,-24 C6,-14 12,-10 11,-2 C15,-6 18,-10 17,-15 C22,-4 19,10 12,16 C6,20 -8,20 -16,14 Z" fill="${outer}" stroke="#991b1b" stroke-width="0.9"/>
    <path d="M-9,13 C-12,6 -8,-2 -3,-6 C-3,-1 0,-11 3,-14 C5,-7 9,-3 8,5 C10,2 12,5 10,12 C6,16 -4,16 -9,13 Z" fill="${inner}"/>
  </g>`;
}

function smokeCloud(cx, cy, fill = '#cbd5e1', stroke = '#475569') {
  return `<g fill="${fill}" stroke="${stroke}" stroke-width="1.8">
    <path d="M${cx - 34},${cy + 14} C${cx - 38},${cy + 2} ${cx - 26},${cy - 8} ${cx - 16},${cy - 4} C${cx - 12},${cy - 17} ${cx + 8},${cy - 17} ${cx + 12},${cy - 4} C${cx + 24},${cy - 10} ${cx + 38},${cy + 2} ${cx + 34},${cy + 14} Z"/>
    <path d="M${cx - 24},${cy + 10} Q${cx - 12},${cy + 1} ${cx},${cy + 8} Q${cx + 14},${cy + 1} ${cx + 24},${cy + 10}" fill="none" stroke="${stroke}" stroke-width="1.2" opacity="0.65"/>
  </g>`;
}

/**
 * Pure-data SVG renderer for all 161 markers in assets.json.
 * Faithfully matches original background colors, text colors, full rules text, and iconography.
 */
export function renderMarker(name, resolver) {
  const hdArt = resolver.resolveMarker(name);

  // CX markers
  if (name === 'cx' || name.startsWith('cx-')) {
    const pal = PALETTES.markerWarm;
    const { defs, body, clipId } = counterShell(pal);
    const ink = pal.ink;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
      <defs>${defs}</defs>${body}
      <g clip-path="url(#${clipId})" font-family="${FONT}">
        <text x="10" y="29" text-anchor="start" font-weight="900" font-size="24" fill="${ink}">CX</text>
        ${hdArt ? `<image href="${toDataUri(hdArt)}" x="48" y="5" width="46" height="54" preserveAspectRatio="xMidYMid meet"/>` : ''}
        <text x="50" y="74" text-anchor="middle" font-weight="800" font-size="14.5" fill="${ink}">IPC: -1</text>
        <text x="50" y="91" text-anchor="middle" font-weight="800" font-size="14.5" fill="${ink}">CC: +1/-1</text>
      </g>
    </svg>`;
    return { svg, mode: hdArt ? 'hd' : 'procedural' };
  }

  // CE / BU / Turret CE / BU markers
  const mCeBu = name.match(/^(turret-)?(ce|bu)-(ge|ru)$/);
  if (mCeBu) {
    const [, isTur, state, nat] = mCeBu;
    const pal = PALETTES[nat];
    const { defs, body, clipId } = counterShell(pal);
    const ink = pal.ink;
    const inner = `${body}
      <g clip-path="url(#${clipId})" font-family="${FONT}">
        ${isTur ? `<circle cx="50" cy="50" r="42" fill="none" stroke="#ffffff" stroke-width="3.5" opacity="0.9"/>` : ''}
        ${hdArt ? (isTur
          ? `<g transform="rotate(150 50 50)"><image href="${toDataUri(hdArt)}" x="16" y="10" width="68" height="76" preserveAspectRatio="xMidYMid meet"/></g>`
          : `<image href="${toDataUri(hdArt)}" x="14" y="22" width="72" height="64" preserveAspectRatio="xMidYMid meet"/>`)
        : ''}
        <text x="10" y="${isTur ? 90 : 24}" text-anchor="start" font-weight="900" font-size="21" fill="${ink}">${state.toUpperCase()}</text>
      </g>`;
    // ORIG turret-ce/bu are 144x144 counters padded inside a 204x204 transparent canvas (offset 24,24 -> 17,17 on 142x142)
    const svg = isTur
      ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 142 142"><defs>${defs}</defs><g transform="translate(17 17)">${inner}</g></svg>`
      : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs>${defs}</defs>${inner}</svg>`;
    return { svg, mode: hdArt ? 'hd' : 'procedural' };
  }

  // Concealment "?" markers: include "7 morale" on qmark-* and qmark58-*; small corner badge on qmarkme-*
  const mQ = name.match(/^qmark(58|me)?-(ge|ru|am|br|it|al|ja)$/);
  if (mQ) {
    const [, variant, nat] = mQ;
    const pal = PALETTES[nat];
    if (variant === 'me') {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <rect x="6" y="6" width="38" height="38" rx="4" fill="${pal.mid}" stroke="${pal.edgeDark}" stroke-width="2.5"/>
        <text x="25" y="34" text-anchor="middle" font-family="${FONT}" font-weight="900" font-size="28" fill="${pal.ink}">?</text>
      </svg>`;
      return { svg, mode: 'procedural' };
    }
    const size = variant === '58' ? 120 : 100;
    const { defs, body, clipId } = counterShell(pal, { size });
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">
      <defs>${defs}</defs>${body}
      <g clip-path="url(#${clipId})" font-family="${FONT}" fill="${pal.ink}">
        <text x="${size / 2}" y="${size * 0.65}" text-anchor="middle" font-weight="900" font-size="${size * 0.56}">?</text>
        <text x="${size / 2}" y="${size * 0.89}" text-anchor="middle" font-weight="800" font-size="${size * 0.165}">7 morale</text>
      </g>
    </svg>`;
    return { svg, mode: 'procedural' };
  }

  // Sniper markers (flat-top hex + HD ghillie sniper in center + 1-6 directional numbers matching original)
  const mSn = name.match(/^sniper-(ge|ru|am|br|it|al|ja)$/);
  if (mSn) {
    const pal = PALETTES[mSn[1]];
    const { defs, body, clipId } = counterShell(pal, { size: 120 });
    const ink = pal.ink;
    const sniperArt = resolver.get('MS_sniper_ghillie.webp');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
      <defs>${defs}</defs>${body}
      <g clip-path="url(#${clipId})" font-family="${FONT}" fill="${ink}">
        <polygon points="34,14 86,14 112,60 86,106 34,106 8,60" fill="none" stroke="${ink}" stroke-width="3.2"/>
        ${sniperArt
          ? `<image href="${toDataUri(sniperArt)}" x="24" y="34" width="72" height="52" preserveAspectRatio="xMidYMid meet"/>`
          : `<circle cx="60" cy="60" r="18" fill="none" stroke="${ink}" stroke-width="2.5"/>`
        }
        <text x="60" y="34" text-anchor="middle" font-weight="900" font-size="20">1</text>
        <text x="106" y="32" text-anchor="middle" font-weight="900" font-size="20">2</text>
        <text x="106" y="102" text-anchor="middle" font-weight="900" font-size="20">3</text>
        <text x="60" y="100" text-anchor="middle" font-weight="900" font-size="20">4</text>
        <text x="14" y="102" text-anchor="middle" font-weight="900" font-size="20">5</text>
        <text x="14" y="32" text-anchor="middle" font-weight="900" font-size="20">6</text>
      </g>
    </svg>`;
    return { svg, mode: sniperArt ? 'hd' : 'procedural' };
  }

  // SAN counters (transparent with white circle, black border, big number)
  const mSan = name.match(/^SAN(\d)$/);
  if (mSan) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
      <circle cx="50" cy="50" r="42" fill="#ffffff" stroke="#111111" stroke-width="5"/>
      <text x="50" y="67" text-anchor="middle" font-family="${FONT}" font-weight="900" font-size="48" fill="#111111">${mSan[1]}</text>
    </svg>`;
    return { svg, mode: 'procedural' };
  }

  // Acquisition markers (black or white circle with crosshair & -1 / -2)
  const mAcq = name.match(/^acq(\d)(wh|tr)$/);
  if (mAcq) {
    const isBlack = mAcq[2] === 'tr';
    const bg = isBlack ? '#141619' : '#ffffff';
    const fg = isBlack ? '#ffffff' : '#141619';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
      <circle cx="50" cy="50" r="40" fill="${bg}" stroke="#111111" stroke-width="3.5"/>
      <circle cx="50" cy="50" r="18" fill="none" stroke="${fg}" stroke-width="2.5"/>
      <line x1="50" y1="22" x2="50" y2="78" stroke="${fg}" stroke-width="2.5"/>
      <line x1="22" y1="50" x2="78" y2="50" stroke="${fg}" stroke-width="2.5"/>
      <circle cx="50" cy="50" r="3.5" fill="${fg}"/>
      <text x="27" y="34" text-anchor="middle" font-family="${FONT}" font-weight="900" font-size="22" fill="${fg}">-${mAcq[1]}</text>
    </svg>`;
    return { svg, mode: 'procedural' };
  }

  // Fire phase markers (matching original colors + phase text + burst graphics)
  if (name === 'FirePrep') {
    const orange = '#d95b16';
    return {
      svg: multiLine(PALETTES.markerWarm, [
        { text: 'PREP', y: 31, size: 25, color: orange, weight: 900 },
        { text: 'FIRE', y: 56, size: 25, color: orange, weight: 900 },
      ], {
        graphic: `${starburst(31, 77, 13, 5, orange, '#fdfbf6')}${starburst(69, 77, 13, 5, orange, '#fdfbf6')}`,
      }),
      mode: 'procedural',
    };
  }
  if (name === 'FireAdv') {
    return {
      svg: multiLine(PALETTES.markerWarm, [
        { text: 'ADV', y: 29, size: 22, color: '#c82820', weight: 900 },
        { text: 'FIRED', y: 52, size: 22, color: '#c82820', weight: 900 },
        { text: 'AFPh', y: 84, x: 64, size: 15, color: '#c82820', weight: 800 },
      ], { graphic: starburst(26, 76, 13, 5, '#c82820', '#fde047') }),
      mode: 'procedural',
    };
  }
  if (name === 'FireBnd') {
    const orange = '#d95b16';
    return {
      svg: multiLine(PALETTES.markerWarm, [
        { text: 'BOUNDING', y: 24, size: 15.5, color: orange, weight: 900 },
        { text: 'FIRE', y: 45, size: 21, color: orange, weight: 900 },
        { text: 'Case C', y: 69, x: 35, size: 14, color: orange, weight: 800 },
        { text: 'TH', y: 87, x: 28, size: 16, color: orange, weight: 900 },
      ], { graphic: starburst(74, 78, 12, 5, orange, '#fdfbf6') }),
      mode: 'procedural',
    };
  }
  if (name === 'First') {
    const purple = '#9333ea';
    return {
      svg: multiLine(PALETTES.markerWarm, [
        { text: 'FIRST', y: 29, size: 23, color: purple, weight: 900 },
        { text: 'FIRE', y: 53, size: 23, color: purple, weight: 900 },
        { text: 'MPh', y: 85, x: 66, size: 16, color: purple, weight: 800 },
      ], { graphic: starburst(27, 78, 13, 5, purple, '#f3e8ff') }),
      mode: 'procedural',
    };
  }
  if (name === 'Final') {
    const purple = '#9333ea';
    return {
      svg: multiLine(PALETTES.markerWarm, [
        { text: 'FINAL', y: 29, size: 23, color: purple, weight: 900 },
        { text: 'FIRE', y: 53, size: 23, color: purple, weight: 900 },
        { text: 'DFPh', y: 85, x: 64, size: 16, color: purple, weight: 800 },
      ], { graphic: starburst(25, 78, 12, 5, purple, '#f3e8ff') }),
      mode: 'procedural',
    };
  }

  // Residual FP (white stock + green starburst + big green number)
  const mRfp = name.match(/^RFP(\d+)$/);
  if (mRfp) {
    const val = String(Number(mRfp[1]));
    return {
      svg: multiLine(PALETTES.markerWarm, [
        { text: val, y: 60, size: val.length > 1 ? 24 : 28, color: '#15803d', weight: 900 },
      ], { graphic: starburst(50, 50, 38, 22, '#15803d', '#ffffff') }),
      mode: 'procedural',
    };
  }

  // Fire Lanes (white stock + green "Firelane" + green arrow + green starburst + number)
  const mFl = name.match(/^FireLane(\d)(A?)$/);
  if (mFl) {
    return {
      svg: multiLine(PALETTES.markerWarm, [
        { text: 'Firelane', x: 8, y: 20, anchor: 'start', size: 13.5, color: '#15803d', weight: 900 },
        { text: mFl[1], y: 66, size: 28, color: '#15803d', weight: 900 },
      ], { graphic: `<polygon points="88,15 76,8 76,22" fill="#15803d"/>${starburst(50, 58, 30, 17, '#15803d', '#ffffff')}` }),
      mode: 'procedural',
    };
  }

  // Smoke & WP (HD billowing battlefield smoke & rising WP burst plume matching original layout)
  if (name === 'Smk12') {
    const smkArt = resolver.get('MS_smoke_cloud.webp');
    const graphic = smkArt
      ? `<image href="${toDataUri(smkArt)}" x="4" y="51" width="92" height="44" preserveAspectRatio="xMidYMid meet"/>`
      : smokeCloud(50, 74, '#94a3b8', '#334155');
    return {
      svg: multiLine(PALETTES.markerWarm, [
        { text: 'Smoke', y: 24, size: 21, color: '#15803d', weight: 900 },
        { text: '+2', x: 26, y: 47, size: 22, color: '#15803d', weight: 900 },
        { text: 'level 2', x: 69, y: 45, size: 12.5, color: '#15803d', weight: 800 },
      ], { graphic }),
      mode: smkArt ? 'hd' : 'procedural',
    };
  }
  if (name === 'Smk2' || name === 'Smk2gr') {
    const pal = name === 'Smk2gr' ? PALETTES.markerSmoke : PALETTES.markerWarm;
    const smkArt = resolver.get('MS_smoke_cloud.webp');
    const graphic = smkArt
      ? `<image href="${toDataUri(smkArt)}" x="4" y="60" width="112" height="54" opacity="0.86" preserveAspectRatio="xMidYMid meet"/>`
      : smokeCloud(60, 88, '#94a3b8', '#334155');
    return {
      svg: multiLine(pal, [
        { text: 'Dispersed', y: 26, size: 20, color: '#181818', weight: 900 },
        { text: '+2', x: 30, y: 52, size: 24, color: '#181818', weight: 900 },
        { text: 'level 2', x: 82, y: 50, size: 14.5, color: '#181818', weight: 800 },
      ], { size: 120, graphic }),
      mode: smkArt ? 'hd' : 'procedural',
    };
  }
  if (name === 'Smk3') {
    const smkArt = resolver.get('MS_smoke_cloud.webp');
    const graphic = smkArt
      ? `<image href="${toDataUri(smkArt)}" x="3" y="57" width="114" height="57" preserveAspectRatio="xMidYMid meet"/>`
      : smokeCloud(60, 88, '#94a3b8', '#334155');
    return {
      svg: multiLine(PALETTES.markerWarm, [
        { text: 'Smoke', y: 26, size: 23, color: '#181818', weight: 900 },
        { text: '+3', x: 30, y: 52, size: 24, color: '#181818', weight: 900 },
        { text: 'level 2', x: 82, y: 50, size: 14.5, color: '#181818', weight: 800 },
      ], { size: 120, graphic }),
      mode: smkArt ? 'hd' : 'procedural',
    };
  }
  if (name === 'WP1' || name === 'WP2') {
    const isDisp = name === 'WP1';
    const wpArt = resolver.get('MS_wp_plume.webp');
    const plume = wpArt
      ? `<image href="${toDataUri(wpArt)}" x="20" y="${isDisp ? 22 : 6}" width="78" height="${isDisp ? 78 : 94}" opacity="${isDisp ? 0.88 : 1}" preserveAspectRatio="xMidYMid meet"/>`
      : `<path d="M52,102 L48,68 L36,42 L58,52 L60,26 L74,48 L84,38 L70,70 L68,102 Z" fill="#e2e8f0" stroke="#334155" stroke-width="2"/>`;
    return {
      svg: multiLine(PALETTES.markerWarm, [
        ...(isDisp ? [{ text: 'Dispersed', y: 23, size: 18, color: '#181818', weight: 900 }] : []),
        { text: 'level 4', x: 16, y: 66, size: 13.5, color: '#181818', weight: 800, rot: -90 },
        { text: 'NMC', x: 103, y: 54, size: 13, color: '#181818', weight: 900, rot: 90 },
        { text: '+1', x: 103, y: 94, size: 16, color: '#181818', weight: 900 },
        { text: isDisp ? 'WP +1' : 'WP +2', x: 54, y: 112, size: 18, color: '#181818', weight: 900 },
      ], { size: 120, graphic: plume }),
      mode: wpArt ? 'hd' : 'procedural',
    };
  }

  // Pillboxes (wooden = brown, stone *57 = grey-white, with pillbox graphic + X+Y+Z + red CA arrow where original has it)
  const mPb = name.match(/^Pillbox(\d)(\d)(\d)$/);
  if (mPb) {
    const isStone = mPb[3] === '7';
    const hasRedArrow = name !== 'Pillbox146';
    const pal = isStone ? M_STONE : PALETTES.markerFort;
    const redArrow = hasRedArrow
      ? `<g transform="translate(80 102) rotate(-32)"><polygon points="-8,-6 14,-6 14,-13 28,0 14,13 14,6 -8,6" fill="#dc2626"/></g>`
      : '';
    const pbArt = `<g fill="#4a3721" stroke="#181818" stroke-width="2">
      <polygon points="18,62 32,34 88,34 102,62" fill="${isStone ? '#6b7280' : '#7c5a34'}"/>
      <rect x="44" y="44" width="32" height="9" fill="#111111"/>
      <line x1="12" y1="62" x2="108" y2="62" stroke-width="2.5"/>
    </g>${redArrow}`;
    return {
      svg: multiLine(pal, [
        { text: `${mPb[1]}+${mPb[2]}+${mPb[3]}`, y: 92, size: 25, color: '#181818', weight: 900 },
      ], { size: 120, graphic: pbArt }),
      mode: 'procedural',
    };
  }

  // Foxholes (brown stock + foxhole graphic + exact 5 1S/2S/3S + OVR/OBA +4 / Other +2 text)
  const mFh = name.match(/^Foxhole(\d)S$/);
  if (mFh) {
    const fhArt = `<g stroke="#181818" stroke-width="2" fill="#6b4f2d">
      <ellipse cx="60" cy="46" rx="24" ry="10"/>
      <ellipse cx="60" cy="46" rx="15" ry="5.5" fill="#2e2012"/>
    </g>`;
    return {
      svg: multiLine(PALETTES.markerFort, [
        { text: 'Foxhole', y: 22, size: 19, weight: 900 },
        { text: '5', x: 20, y: 58, size: 17, weight: 900 },
        { text: `${mFh[1]}S`, x: 96, y: 58, anchor: 'end', size: 17, weight: 900 },
        { text: 'OVR, OBA: +4', y: 84, size: 14, weight: 800 },
        { text: 'Other: +2', y: 103, size: 14, weight: 800 },
      ], { size: 120, graphic: fhArt }),
      mode: 'procedural',
    };
  }

  // Minefields (white stock + ACHTUNG MINEN + skull/AT icons + exact factor)
  if (name.startsWith('MineAP')) {
    const val = String(Number(name.slice(6)));
    return {
      svg: multiLine(PALETTES.markerWarm, [
        { text: 'Minefield', y: 18, size: 15, weight: 900 },
        { text: 'ACHTUNG', y: 31, size: 10, weight: 800 },
        { text: 'MINEN!', y: 66, size: 10.5, weight: 800 },
        { text: val, y: 90, size: 22, weight: 900 },
      ], { graphic: skullIcon(50, 46, 0.9) }),
      mode: 'procedural',
    };
  }
  if (name.startsWith('MineAT')) {
    const val = name.slice(6);
    const n = Number(val) || 1;
    const mineAt = (x, y) => `<g transform="translate(${x} ${y})"><ellipse cx="0" cy="2" rx="11" ry="5.5" fill="#4b5563" stroke="#111" stroke-width="1.5"/><ellipse cx="0" cy="0" rx="5" ry="2.2" fill="#9ca3af" stroke="#111" stroke-width="1"/></g>`;
    const layouts = {
      1: [[50, 54]],
      2: [[33, 54], [67, 54]],
      3: [[32, 46], [68, 46], [50, 64]],
      4: [[32, 45], [68, 45], [32, 65], [68, 65]],
      5: [[50, 38], [28, 53], [72, 53], [36, 69], [64, 69]],
    };
    const mines = (layouts[n] ?? layouts[3]).map(([x, y]) => mineAt(x, y)).join('');
    return {
      svg: multiLine(PALETTES.markerWarm, [
        { text: val, x: 18, y: 24, size: 20, weight: 900 },
        { text: 'AT', x: 78, y: 24, size: 18, weight: 900 },
        { text: 'Mines', y: 90, size: 15, weight: 800 },
      ], { graphic: mines }),
      mode: 'procedural',
    };
  }
  if (name === 'Mine' || name === 'MineD' || name === 'KnownMineleft' || name === 'KnownMineright') {
    const isDummy = name === 'MineD';
    const isLeft = name === 'KnownMineleft';
    const isRight = name === 'KnownMineright';
    const arrow = isLeft ? '<polygon points="12,84 28,74 28,80 48,80 48,88 28,88 28,94" fill="#181818"/>'
      : isRight ? '<polygon points="88,84 72,74 72,80 52,80 52,88 72,88 72,94" fill="#181818"/>' : '';
    return {
      svg: multiLine(PALETTES.markerWarm, [
        { text: isDummy ? 'Dummy' : 'Minefield', y: 18, size: 15, weight: 900 },
        ...(isDummy ? [{ text: 'Minefield', y: 31, size: 12.5, weight: 800 }] : [{ text: 'ACHTUNG', y: 31, size: 10, weight: 800 }]),
        { text: 'MINEN!', y: 70, size: 11, weight: 800 },
      ], { graphic: `${skullIcon(50, 49, 0.95)}${arrow}` }),
      mode: 'procedural',
    };
  }

  // Malf / Disabled markers (exact original color coding + R1 / weapon / Malf / X6)
  const mDis = name.match(/^Dis(AAMG|BMG|CMG|MA|RMG)$/);
  if (mDis) {
    return {
      svg: multiLine(PALETTES.markerWarm, [
        { text: mDis[1], y: 42, size: 22, weight: 900 },
        { text: 'Disabled', y: 68, size: 18, weight: 800 },
      ]),
      mode: 'procedural',
    };
  }
  const mMalf = name.match(/^Malf(.+)$/);
  if (mMalf) {
    const w = mMalf[1];
    const palMap = {
      AAMG: M_LIME,
      BMG: M_LAVENDER,
      CMG: PALETTES.markerOrange,
      Gun: M_BLUE,
      MA: PALETTES.markerRed,
      RMG: PALETTES.markerFort,
    };
    const pal = palMap[w] ?? PALETTES.markerWarm;
    const fg = w === 'BMG' || w === 'Gun' || w === 'MA' ? '#ffffff' : '#141414';
    return {
      svg: multiLine(pal, [
        { text: 'R1', x: 10, y: 22, anchor: 'start', size: 16, color: fg, weight: 900 },
        { text: w, y: 46, size: w.length > 3 ? 20 : 23, color: fg, weight: 900 },
        { text: 'Malf', y: 69, size: 20, color: fg, weight: 800 },
        { text: 'X6', y: 91, size: 18, color: fg, weight: 900 },
      ]),
      mode: 'procedural',
    };
  }

  // Wind directional markers (transparent with red arrow + rotating Wind + DRM numbers)
  const mWindDir = name.match(/^Wind([1-6])$/);
  if (mWindDir) {
    const dir = Number(mWindDir[1]);
    const angle = (dir - 1) * 60;
    const lbl = (x, y, txt, sz = 12) =>
      `<text x="${x}" y="${y}" text-anchor="middle" font-weight="900" font-size="${sz}" fill="#111111" stroke="#ffffff" stroke-width="2.4" paint-order="stroke">${txt}</text>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" font-family="${FONT}">
      <g transform="rotate(${angle} 50 50)">
        <polygon points="50,21 61,39 54,39 54,67 46,67 46,39 39,39" fill="#cc2222" stroke="#ffffff" stroke-width="1.2"/>
        ${lbl(50, 56, 'Wind', 12.5)}
        ${lbl(50, 15, '+2')}
        ${lbl(84, 34, '+1')}
        ${lbl(84, 73, '0')}
        ${lbl(50, 93, '-1')}
        ${lbl(16, 73, '0')}
        ${lbl(16, 34, '+1')}
      </g>
    </svg>`;
    return { svg, mode: 'procedural' };
  }

  // Exact individual marker specs matching original colors, text, and graphics
  switch (name) {
    case 'pin':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'PIN', y: 27, size: 24, color: '#cc2222', weight: 900 },
        { text: 'Half FP', y: 49, size: 16.5, color: '#cc2222', weight: 800 },
        { text: 'No Move', y: 69, size: 16.5, color: '#cc2222', weight: 800 },
        { text: 'No Adv', y: 89, size: 16.5, color: '#cc2222', weight: 800 },
      ]), mode: 'procedural' };
    case 'dm':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'DM', y: 50, size: 36, color: '#1d4ed8', weight: 900 },
        { text: 'Rally: +4', y: 84, size: 17, color: '#1d4ed8', weight: 800 },
      ]), mode: 'procedural' };
    case 'Wound':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'WOUND', y: 22, size: 19, weight: 900 },
        { text: 'dr: 1-4', y: 40, size: 14, weight: 800 },
        { text: '3 MF', y: 57, size: 14, weight: 800 },
        { text: '0 IPC', y: 74, size: 14, weight: 800 },
        { text: 'ML/LD: -1', y: 91, size: 14, weight: 800 },
      ]), mode: 'procedural' };
    case 'Melee':
      return { svg: multiLine(PALETTES.markerRed, [
        { text: 'MELEE', y: 56, size: 22, color: '#ffffff', weight: 900, rot: -45 },
      ]), mode: 'procedural' };
    case 'CC':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'CC', y: 62, size: 38, color: '#cc2222', weight: 900 },
      ]), mode: 'procedural' };
    case 'Bog':
      return { svg: multiLine(M_BLACK, [
        { text: 'BOG', y: 44, size: 28, color: '#ffffff', weight: 900 },
        { text: 'DR ≤ 12', y: 78, size: 18, color: '#ffffff', weight: 800 },
      ]), mode: 'procedural' };
    case 'Mired':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'MIRED', y: 44, size: 24, weight: 900 },
        { text: '+1 Bog cdr', y: 76, size: 15, weight: 800 },
      ]), mode: 'procedural' };
    case 'Immob':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'TC', x: 18, y: 22, size: 15, weight: 900 },
        { text: 'Immobile', y: 56, size: 18, weight: 900, rot: -40 },
        { text: 'D5.5', x: 76, y: 90, size: 15, weight: 900 },
      ]), mode: 'procedural' };
    case 'Motion':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'MOTION', y: 23, size: 19, weight: 900 },
        { text: '+2 TH', y: 44, size: 15, weight: 800 },
        { text: '½ FP', y: 65, size: 15, weight: 800 },
        { text: 'TH: 2×↓dr', y: 87, size: 14.5, weight: 800 },
      ]), mode: 'procedural' };
    case 'Shock':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'SHOCK', y: 26, size: 20, color: '#1d4ed8', weight: 900 },
        { text: 'BU', y: 48, size: 16, color: '#1d4ed8', weight: 800 },
        { text: '1-2: OK', y: 69, size: 15.5, color: '#1d4ed8', weight: 800 },
        { text: '3-6: flip', y: 89, size: 15.5, color: '#1d4ed8', weight: 800 },
      ]), mode: 'procedural' };
    case 'UK':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'UK', y: 28, size: 24, color: '#1d4ed8', weight: 900 },
        { text: 'BU', y: 49, size: 16, color: '#1d4ed8', weight: 800 },
        { text: '1-3: OK', y: 70, size: 15.5, color: '#1d4ed8', weight: 800 },
        { text: '4-6: elim', y: 90, size: 15.5, color: '#1d4ed8', weight: 800 },
      ]), mode: 'procedural' };
    case 'Stun':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'stun', y: 28, size: 25, color: '#cc2222', weight: 900 },
        { text: 'BU', y: 50, size: 16, color: '#cc2222', weight: 800 },
        { text: 'No Repair/', y: 70, size: 14.5, color: '#cc2222', weight: 800 },
        { text: 'Fire/Move', y: 89, size: 14.5, color: '#cc2222', weight: 800 },
      ]), mode: 'procedural' };
    case 'StunPlus1':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: '+1', y: 31, size: 26, weight: 900 },
        { text: 'TH/MC', y: 52, size: 15, weight: 800 },
        { text: 'TC/IFT', y: 71, size: 15, weight: 800 },
        { text: 'CC/OVR', y: 90, size: 15, weight: 800 },
      ]), mode: 'procedural' };
    case 'STUNR':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'STUN', y: 28, size: 24, color: '#cc2222', weight: 900 },
        { text: 'BU', y: 50, size: 16, color: '#cc2222', weight: 800 },
        { text: 'No Repair/', y: 70, size: 14.5, color: '#cc2222', weight: 800 },
        { text: 'Fire/Move', y: 89, size: 14.5, color: '#cc2222', weight: 800 },
      ]), mode: 'procedural' };
    case 'Recall':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'RECALL', y: 22, size: 19, weight: 900 },
        { text: '+1', y: 40, size: 16, weight: 900 },
        { text: 'TH/MC', y: 57, size: 14, weight: 800 },
        { text: 'TC/IFT', y: 74, size: 14, weight: 800 },
        { text: 'CC/OVR', y: 91, size: 14, weight: 800 },
      ]), mode: 'procedural' };
    case 'LowAmmo':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'Low', y: 28, size: 22, color: '#141414', weight: 900 },
        { text: 'Ammo', y: 54, size: 22, color: '#141414', weight: 900 },
        { text: 'B# -1', y: 84, size: 20, color: '#141414', weight: 900 },
      ]), mode: 'procedural' };
    case 'Limbered':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'Limbered', y: 56, size: 19, weight: 900, rot: -40 },
      ]), mode: 'procedural' };
    case 'Disrupted':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'DISRUPT', y: 24, size: 18, weight: 900 },
        { text: 'No:', y: 46, size: 16, weight: 800 },
        { text: 'Nml Rout', y: 67, size: 15.5, weight: 800 },
        { text: 'Self Rally', y: 88, size: 15.5, weight: 800 },
      ]), mode: 'procedural' };
    case 'Encircled':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'Encircled', y: 22, size: 17, weight: 900 },
      ], { graphic: '<polygon points="50,30 74,44 74,72 50,86 26,72 26,44" fill="none" stroke="#181818" stroke-width="2.5"/><polygon points="50,74 44,64 56,64" fill="#cc2222"/><line x1="50" y1="42" x2="50" y2="66" stroke="#cc2222" stroke-width="3"/>' }), mode: 'procedural' };
    case 'UpperEncircled':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'Encircled', y: 22, size: 16.5, weight: 900 },
        { text: 'UPPER', y: 64, size: 19, color: '#1d4ed8', weight: 900 },
      ], { graphic: '<polygon points="50,28 43,39 57,39" fill="#1d4ed8"/><polygon points="50,88 43,77 57,77" fill="#1d4ed8"/>' }), mode: 'procedural' };
    case 'Fanatic':
      return { svg: multiLine(M_BLACK, [
        { text: 'FANATIC', y: 46, size: 18, color: '#ffffff', weight: 900, rot: -42 },
        { text: '+1 ML', y: 68, size: 15, color: '#ffffff', weight: 800, rot: -42 },
      ]), mode: 'procedural' };
    case 'Banzai':
      return { svg: multiLine(PALETTES.markerRed, [
        { text: 'BANZAI', y: 25, size: 20, color: '#141414', weight: 900 },
        { text: 'ML: +1', y: 47, size: 15, color: '#141414', weight: 800 },
        { text: '8 MF', y: 67, size: 15, color: '#141414', weight: 800 },
        { text: 'Pin,HoB NA', y: 88, size: 13.5, color: '#141414', weight: 800 },
      ]), mode: 'procedural' };
    case 'Berserk':
      return { svg: multiLine(PALETTES.markerOrange, [
        { text: 'BERSERK', y: 28, size: 18, color: '#ffffff', weight: 900 },
        { text: '8 MF', y: 56, size: 19, color: '#ffffff', weight: 900 },
        { text: 'X-X-10', y: 84, size: 20, color: '#ffffff', weight: 900 },
      ]), mode: 'procedural' };
    case 'Heroic':
      return { svg: multiLine(PALETTES.markerOrange, [
        { text: 'HERO', y: 28, size: 22, color: '#ffffff', weight: 900 },
        { text: '-1 DRM', y: 55, size: 18, color: '#ffffff', weight: 900 },
        { text: '1-4-9X', y: 84, size: 21, color: '#ffffff', weight: 900 },
      ]), mode: 'procedural' };
    case 'HeroicB':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'Hero', y: 24, size: 20, weight: 900 },
        { text: '-1 DRM', y: 45, size: 15, weight: 800 },
        { text: '3 MF', y: 65, size: 15, weight: 800 },
        { text: '1-3-8X', y: 88, size: 19, weight: 900 },
      ]), mode: 'procedural' };
    case 'Flame':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'FLAME', y: 62, size: 18, color: '#d95b16', weight: 900 },
        { text: '<3 Clear', y: 78, size: 13, color: '#d95b16', weight: 800 },
        { text: '<7 Hamper', y: 93, size: 13, color: '#d95b16', weight: 800 },
      ], { graphic: flameIcon(50, 26, 0.95) }), mode: 'procedural' };
    case 'Blaze':
      return { svg: multiLine(PALETTES.markerRed, [
        { text: 'Blaze', x: 10, y: 24, anchor: 'start', size: 20, color: '#ffffff', weight: 900 },
      ], { graphic: flameIcon(55, 62, 1.7, '#ffffff', '#fde047') }), mode: 'procedural' };
    case 'Trench':
      return { svg: multiLine(PALETTES.markerFort, [
        { text: 'Trench', y: 24, size: 20, weight: 900 },
        { text: 'OVR, OBA: +4', y: 46, size: 14, weight: 800 },
        { text: 'Other: +2', y: 64, size: 14, weight: 800 },
      ], { size: 120, graphic: '<rect x="16" y="76" width="88" height="26" rx="4" fill="#4a3721" stroke="#181818" stroke-width="2"/><line x1="22" y1="89" x2="98" y2="89" stroke="#181818" stroke-width="4"/>' }), mode: 'procedural' };
    case 'Wire':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'MPh/RtPh:', y: 63, size: 14.5, weight: 800 },
        { text: 'dr=MF', y: 78, size: 14.5, weight: 800 },
        { text: 'CC: +1/-1', y: 93, size: 14.5, weight: 800 },
      ], { graphic: '<g fill="none" stroke="#181818" stroke-width="2"><circle cx="24" cy="28" r="12"/><circle cx="42" cy="28" r="12"/><circle cx="60" cy="28" r="12"/><circle cx="76" cy="28" r="12"/></g>' }), mode: 'procedural' };
    case 'Roadblock':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'Roadblock', y: 54, size: 16.5, weight: 900 },
      ], { graphic: '<polygon points="50,92 32,72 42,72 42,62 58,62 58,72 68,72" fill="#cc2222"/><rect x="12" y="16" width="76" height="16" fill="#181818"/>' }), mode: 'procedural' };
    case 'ATditch':
      return { svg: multiLine(PALETTES.markerFort, [
        { text: 'A-T Ditch', y: 24, size: 17, weight: 900 },
      ], { graphic: '<polygon points="12,38 88,38 78,84 22,84" fill="#4a3721" stroke="#181818" stroke-width="2.2"/>' }), mode: 'procedural' };
    case 'Cave':
      return { svg: multiLine(PALETTES.markerFort, [
        { text: 'CAVE', x: 10, y: 22, anchor: 'start', size: 17, weight: 900 },
        { text: '+2 TEM', y: 90, size: 15, weight: 800 },
      ], { graphic: '<path d="M24,72 A26,26 0 0,1 76,72 Z" fill="#181818"/>' }), mode: 'procedural' };
    case 'CaveOG':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'Open', y: 44, size: 22, weight: 900 },
        { text: 'Ground', y: 72, size: 20, weight: 900 },
      ]), mode: 'procedural' };
    case 'TI':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'TI', x: 26, y: 31, size: 26, color: '#cc2222', weight: 900 },
        { text: 'No: Adv,', y: 55, size: 14, color: '#cc2222', weight: 800 },
        { text: 'Move, Fire', y: 72, size: 14, color: '#cc2222', weight: 800 },
        { text: 'CC: +1/-1', y: 90, size: 14, color: '#cc2222', weight: 800 },
      ], { graphic: '<g stroke="#cc2222" stroke-width="3" fill="none"><line x1="60" y1="14" x2="80" y2="34"/><polygon points="78,32 86,24 88,36" fill="#cc2222"/></g>' }), mode: 'procedural' };
    case 'Labor1':
    case 'Labor2': {
      const n = name.slice(-1);
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'LABOR', y: 25, size: 20, weight: 900 },
        { text: `-${n}`, x: 70, y: 78, size: 28, weight: 900 },
      ], { graphic: '<g stroke="#181818" stroke-width="3.5" stroke-linecap="round"><line x1="16" y1="78" x2="46" y2="48"/><line x1="18" y1="50" x2="46" y2="78"/></g>' }), mode: 'procedural' };
    }
    case 'Lev1': {
      const stripes = Array.from({ length: 12 }, (_, i) => `<rect x="${6 + i * 8}" y="5" width="3.5" height="90" fill="#475569" opacity="0.38"/>`).join('');
      const box = `<g transform="rotate(-42 50 50)"><rect x="10" y="37" width="80" height="24" rx="3" fill="#ffffff" stroke="#181818" stroke-width="1.8"/></g>`;
      return { svg: multiLine(M_STONE, [
        { text: 'Level 1', y: 56, size: 19, weight: 900, rot: -42 },
      ], { border: '#475569', graphic: `${stripes}${box}` }), mode: 'procedural' };
    }
    case 'Lev2': {
      const stripes = Array.from({ length: 12 }, (_, i) => `<rect x="${6 + i * 8}" y="5" width="3.5" height="90" fill="#854d0e" opacity="0.35"/>`).join('');
      const box = `<g transform="rotate(-42 50 50)"><rect x="10" y="37" width="80" height="24" rx="3" fill="#fef08a" stroke="#181818" stroke-width="1.8"/></g>`;
      return { svg: multiLine(PALETTES.markerYellow, [
        { text: 'Level 2', y: 56, size: 19, weight: 900, rot: -42 },
      ], { border: '#854d0e', graphic: `${stripes}${box}` }), mode: 'procedural' };
    }
    case 'Rubble': {
      const darkStone = { top: '#6b7280', mid: '#525864', bot: '#3f444e', ink: '#ffffff', edgeLight: '#9ca3af', edgeDark: '#1f232a' };
      const rocks = `<g fill="#374151" stroke="#111827" stroke-width="1.5" opacity="0.75">
        <polygon points="8,88 18,68 32,76 26,92"/><polygon points="28,92 40,72 58,78 52,94"/>
        <polygon points="54,94 68,70 84,78 78,94"/><polygon points="74,92 86,66 95,80 92,94"/>
      </g>`;
      return { svg: multiLine(darkStone, [
        { text: 'Rubble', y: 34, size: 21, color: '#ffffff', weight: 900 },
        { text: '3MF', y: 58, size: 18, color: '#f3f4f6', weight: 900 },
        { text: '+3 TEM', y: 80, size: 14.5, color: '#e5e7eb', weight: 800 },
      ], { graphic: rocks }), mode: 'procedural' };
    }
    case 'SniperBS':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'Pin: 3DR', y: 31, size: 16.5, color: '#cc2222', weight: 900 },
        { text: 'K: ≤2DR', y: 56, size: 16.5, color: '#cc2222', weight: 900 },
        { text: 'No Attack', y: 81, size: 16.5, color: '#cc2222', weight: 900 },
      ]), mode: 'procedural' };
    case 'PrisL':
      return { svg: multiLine(PALETTES.x, [
        { text: 'POW', x: 74, y: 54, size: 18, weight: 900, rot: -90 },
      ], { graphic: '<g fill="#181818"><circle cx="34" cy="24" r="7"/><path d="M23 34 Q34 30 45 34 L48 58 L41 58 L39 84 L31 84 L31 60 L27 84 L20 84 L23 56 Z"/></g>' }), mode: 'procedural' };
    case 'NoQuarter-ge':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'No', y: 48, size: 20, color: '#cc2222', weight: 900 },
        { text: 'Quarter', y: 69, size: 20, color: '#cc2222', weight: 900 },
        { text: 'Declared', y: 89, size: 19, color: '#cc2222', weight: 900 },
      ], { graphic: '<g transform="translate(76 22)"><rect x="-12" y="-4" width="24" height="8" fill="#181818"/><rect x="-4" y="-12" width="8" height="24" fill="#181818"/></g>' }), mode: 'procedural' };
    case 'NoQuarter-ru':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'No', y: 48, size: 20, color: '#cc2222', weight: 900 },
        { text: 'Quarter', y: 69, size: 20, color: '#cc2222', weight: 900 },
        { text: 'Declared', y: 89, size: 19, color: '#cc2222', weight: 900 },
      ], { graphic: '<polygon points="24,10 27,19 36,19 29,24 32,33 24,28 16,33 19,24 12,19 21,19" fill="#cc2222"/>' }), mode: 'procedural' };
    case 'WindB':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: '2: Change', y: 22, size: 14, weight: 900 },
        { text: '12: Gust', y: 38, size: 14, weight: 900 },
        { text: '1:1cw 4:2ccw', y: 57, size: 11.5, weight: 800 },
        { text: '2:2cw 5: F+1', y: 73, size: 11.5, weight: 800 },
        { text: '3:1ccw 6: F-1', y: 89, size: 11.5, weight: 800 },
      ]), mode: 'procedural' };
    case 'WindHW':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'Heavy', y: 44, size: 24, weight: 900 },
        { text: 'Winds', y: 74, size: 24, weight: 900 },
      ]), mode: 'procedural' };
    case 'WindMB':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'Mild', y: 44, size: 24, weight: 900 },
        { text: 'Breeze', y: 74, size: 23, weight: 900 },
      ]), mode: 'procedural' };
    case 'WindNo':
      return { svg: multiLine(PALETTES.markerWarm, [
        { text: 'No', y: 44, size: 26, weight: 900 },
        { text: 'Wind', y: 74, size: 25, weight: 900 },
      ]), mode: 'procedural' };
    default:
      return { svg: multiLine(PALETTES.markerWarm, [{ text: name, y: 56, size: 15, weight: 800 }]), mode: 'procedural' };
  }
}
