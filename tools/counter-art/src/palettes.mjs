/**
 * Nationality and marker palettes for Open ASL HD counters.
 * Slightly muted modern gradients anchored closely to the sampled original VASL/ASL hex colors
 * so every army and marker remains immediately identifiable on the board.
 */
export const PALETTES = {
  ge: { top: '#9ecff0', mid: '#89c1e8', bot: '#76b2dc', ink: '#101418', edgeLight: '#dcf0fd', edgeDark: '#355c78' },
  ru: { top: '#dfa445', mid: '#cf8f2a', bot: '#bc7d1c', ink: '#14110c', edgeLight: '#f6d69d', edgeDark: '#66430d' },
  am: { top: '#cfd95e', mid: '#bfc94a', bot: '#adb73a', ink: '#12150a', edgeLight: '#ebf1a8', edgeDark: '#555c18' },
  br: { top: '#e7d4ad', mid: '#d9c295', bot: '#c8ae7e', ink: '#16130e', edgeLight: '#f7edd8', edgeDark: '#6b5b3d' },
  it: { top: '#b4babf', mid: '#a1a8ad', bot: '#8e959a', ink: '#121416', edgeLight: '#dce0e3', edgeDark: '#474c50' },
  al: { top: '#98e6c2', mid: '#7fd9b0', bot: '#69c79d', ink: '#0d1712', edgeLight: '#d2f7e6', edgeDark: '#2e6b50' },
  ja: { top: '#f5d83b', mid: '#e8c825', bot: '#d6b618', ink: '#161308', edgeLight: '#fcf0a4', edgeDark: '#6e5c0a' },
  x:  { top: '#faf8f4', mid: '#efece4', bot: '#e2ddd2', ink: '#181818', edgeLight: '#ffffff', edgeDark: '#706c64' },
  markerWarm: { top: '#fdfbf6', mid: '#f5f1e8', bot: '#e9e2d4', ink: '#1b1916', edgeLight: '#ffffff', edgeDark: '#7c7363' },
  markerYellow: { top: '#f8e68c', mid: '#edd466', bot: '#dec047', ink: '#181408', edgeLight: '#fff6c4', edgeDark: '#7a6618' },
  markerRed: { top: '#e35b4f', mid: '#cc4135', bot: '#b03025', ink: '#ffffff', edgeLight: '#f8a8a0', edgeDark: '#59140e' },
  markerOrange: { top: '#ef9944', mid: '#de7f28', bot: '#c66816', ink: '#1a1108', edgeLight: '#fbd0a2', edgeDark: '#6b3508' },
  markerSmoke: { top: '#e2e5e8', mid: '#cfd4d9', bot: '#bac0c6', ink: '#1b1e22', edgeLight: '#f7f9fa', edgeDark: '#5a6068' },
  markerFort: { top: '#d2b48c', mid: '#c09f74', bot: '#aa885c', ink: '#1b150e', edgeLight: '#edd9bc', edgeDark: '#5c462b' },
  wreck: { top: '#f6f4ef', mid: '#eae6de', bot: '#dcd6cb', ink: '#181818', edgeLight: '#ffffff', edgeDark: '#6b6760' },
};

let uid = 0;
export function nextId(prefix) {
  uid += 1;
  return `${prefix}_${uid}`;
}

export function escXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Shared textured cardboard stock + bevel frame in a logical square coordinate system
 * (100x100 for 1/2" counters, 120x120 for 5/8" counters).
 */
export function counterShell(palette, opts = {}) {
  const { size = 100, redBottomStripe = false } = opts;
  const gId = nextId('bg');
  const cId = nextId('clip');
  const sId = nextId('sheen');
  const r = size * 0.085;

  const defs = `
    <linearGradient id="${gId}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${palette.top}"/>
      <stop offset="55%" stop-color="${palette.mid}"/>
      <stop offset="100%" stop-color="${palette.bot}"/>
    </linearGradient>
    <radialGradient id="${sId}" cx="28%" cy="20%" r="78%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.18"/>
      <stop offset="65%" stop-color="#ffffff" stop-opacity="0"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0.12"/>
    </radialGradient>
    <clipPath id="${cId}">
      <rect x="0" y="0" width="${size}" height="${size}" rx="${r}" ry="${r}"/>
    </clipPath>
  `;

  const body = `
    <g clip-path="url(#${cId})">
      <rect x="0" y="0" width="${size}" height="${size}" fill="url(#${gId})"/>
      <rect x="0" y="0" width="${size}" height="${size}" fill="url(#${sId})"/>
      ${redBottomStripe ? `<rect x="0" y="${size * 0.67}" width="${size}" height="${size * 0.27}" fill="#e02424" opacity="0.95"/>` : ''}
      <rect x="1.2" y="1.2" width="${size - 2.4}" height="${size - 2.4}" rx="${r - 0.8}" ry="${r - 0.8}"
            fill="none" stroke="${palette.edgeLight}" stroke-width="2" stroke-opacity="0.55"/>
      <path d="M ${r} ${size - 1.2} L ${size - r} ${size - 1.2} Q ${size - 1.2} ${size - 1.2} ${size - 1.2} ${size - r} L ${size - 1.2} ${r}"
            fill="none" stroke="${palette.edgeDark}" stroke-width="2.4" stroke-opacity="0.72"/>
    </g>
  `;
  return { defs, body, clipId: cId };
}
