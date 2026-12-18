import { useState, type PointerEvent, type ReactNode } from 'react';
import type { AarFire, AarLuck, AarRace, AarStrength } from '@asl/platform';
import { t } from '../i18n';

/*
 * The report's charts, drawn to scale as inline SVG with the app's tokens: 2px lines, a 10%
 * wash under an area, 4px markers ringed in the surface colour, hairline grid, direct labels at
 * the line ends and a hover tooltip. Series are coloured by side through the `.side-xx` tokens.
 */

const W = 680;
const H = 250;

interface Tip {
  x: number;
  y: number;
  html: ReactNode;
}

/** A tooltip that follows the pointer over a chart's hit targets. */
function useTip() {
  const [tip, setTip] = useState<Tip | null>(null);
  const at = (e: PointerEvent, html: ReactNode) => setTip({ x: Math.min(e.clientX + 14, window.innerWidth - 250), y: e.clientY + 14, html });
  const bind = (html: ReactNode) => ({
    onPointerEnter: (e: PointerEvent) => at(e, html),
    onPointerMove: (e: PointerEvent) => at(e, html),
    onPointerLeave: () => setTip(null),
  });
  const node = tip ? <div className="aar-tip" style={{ left: tip.x, top: tip.y }}>{tip.html}</div> : null;
  return { bind, node };
}

const niceCeil = (v: number, step: number) => Math.max(step, Math.ceil(v / step) * step);

/**
 * Baselines for the labels at a chart's right edge, each as near its line's end as it can be with at least `gap`
 * between neighbours, so two sides that finish level (or a side ending on its goal line) are still both readable.
 * Order follows the wanted heights; ties keep the input order. The block stays within [lo, hi] where it fits.
 */
export function spreadLabels(want: number[], gap = 14, lo = -Infinity, hi = Infinity): number[] {
  const order = want.map((v, i) => i).sort((a, b) => want[a]! - want[b]! || a - b);
  const ys = order.map((i) => want[i]!);
  // Merge clusters closer than `gap` into evenly spaced blocks centred on their mean, until none overlap.
  const blocks = ys.map((v) => ({ start: v, n: 1, sum: v }));
  for (let merged = true; merged; ) {
    merged = false;
    for (let k = 0; k + 1 < blocks.length; k++) {
      const a = blocks[k]!, b = blocks[k + 1]!;
      if (a.start + (a.n - 1) * gap + gap > b.start) {
        const n = a.n + b.n, sum = a.sum + b.sum;
        blocks.splice(k, 2, { n, sum, start: sum / n - ((n - 1) * gap) / 2 });
        merged = true;
        break;
      }
    }
  }
  const out = blocks.flatMap((b) => Array.from({ length: b.n }, (_, j) => b.start + j * gap));
  const shift = out.length ? Math.max(lo - out[0]!, Math.min(0, hi - out[out.length - 1]!)) : 0;
  const res: number[] = new Array(want.length);
  order.forEach((i, k) => { res[i] = out[k]! + shift; });
  return res;
}

/** Squad-equivalents on the board per player turn, both sides, losses marked. */
export function StrengthChart({ data, sideName }: { data: AarStrength; sideName(side: string): string }) {
  const { bind, node } = useTip();
  const L = 34, R = 64, T = 14, B = 34;
  const n = data.labels.length;
  const sides = Object.keys(data.sides);
  const top = Math.max(1, ...sides.flatMap((s) => data.sides[s] ?? []));
  const ymax = niceCeil(top, 2);
  const step = ymax > 20 ? 5 : 2;
  const x = (i: number) => L + (n > 1 ? (i / (n - 1)) * (W - L - R) : 0);
  const y = (v: number) => T + (1 - v / ymax) * (H - T - B);
  const grid: number[] = [];
  for (let g = 0; g <= ymax; g += step) grid.push(g);
  const labelY = spreadLabels(sides.map((s) => y(data.sides[s]?.[n - 1] ?? 0) + 4), 14, 12, H - B);
  return (
    <div className="aar-chart-wrap">
      <svg className="aar-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('aar.charts.strengthLabel')}>
        {grid.map((g) => (
          <g key={g}>
            <line x1={L} x2={W - R} y1={y(g)} y2={y(g)} className={g === 0 ? 'axis' : 'grid'} />
            <text x={L - 6} y={y(g) + 4} textAnchor="end">{g}</text>
          </g>
        ))}
        {data.labels.map((lab, i) => (
          <text key={i} x={x(i)} y={H - B + 16} textAnchor="middle">{lab}</text>
        ))}
        <text x={L} y={H - 4}>{t('aar.charts.playerTurn')}</text>
        {sides.map((s, si) => {
          const ys = data.sides[s] ?? [];
          const pts = ys.map((v, i) => `${x(i)},${y(v)}`);
          const last = ys[n - 1] ?? 0;
          return (
            <g key={s} className={`side-${s}`}>
              <path d={`M${x(0)},${y(0)} L${pts.join(' L')} L${x(n - 1)},${y(0)} Z`} fill="var(--side)" opacity={0.1} />
              <polyline points={pts.join(' ')} fill="none" stroke="var(--side)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {(data.losses[s] ?? []).map((i) => (
                <circle key={i} cx={x(i)} cy={y(ys[i] ?? 0)} r={4} fill="var(--side)" stroke="var(--panel)" strokeWidth={2} />
              ))}
              <text x={x(n - 1) + 10} y={labelY[si]} className="lbl">{sideName(s)} {last}</text>
              {ys.map((v, i) => (
                <rect key={i} x={x(i) - 12} y={y(v) - 12} width={24} height={24} className="hit" {...bind(<><b>{data.labels[i]}</b><br />{t('aar.charts.strengthTip', { side: sideName(s), n: v })}</>)} />
              ))}
            </g>
          );
        })}
      </svg>
      {node}
    </div>
  );
}

const WAYS = [1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1];

/** Share of each side's DRs by result, against the 2d6 curve. */
export function DiceChart({ hist, sideName }: { hist: Record<string, { hist: number[]; drs: number }>; sideName(side: string): string }) {
  const { bind, node } = useTip();
  const L = 34, R = 12, T = 14, B = 34;
  const sides = Object.keys(hist);
  const pct = (s: string, i: number) => { const d = hist[s]!; return d.drs ? ((d.hist[i] ?? 0) / d.drs) * 100 : 0; };
  const top = Math.max(20, ...sides.flatMap((s) => WAYS.map((_, i) => pct(s, i))));
  const ymax = niceCeil(top, 5);
  const slot = (W - L - R) / 11, bw = 12, gap = 2;
  const x = (i: number) => L + slot * i + slot / 2;
  const y = (v: number) => T + (1 - v / ymax) * (H - T - B);
  const grid: number[] = [];
  for (let g = 0; g <= ymax; g += 5) grid.push(g);
  const groupW = sides.length * bw + (sides.length - 1) * gap;
  return (
    <div className="aar-chart-wrap">
      <svg className="aar-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('aar.charts.diceLabel')}>
        {grid.map((g) => (
          <g key={g}>
            <line x1={L} x2={W - R} y1={y(g)} y2={y(g)} className={g === 0 ? 'axis' : 'grid'} />
            <text x={L - 6} y={y(g) + 4} textAnchor="end">{g}%</text>
          </g>
        ))}
        {WAYS.map((_, i) => (
          <text key={i} x={x(i)} y={H - B + 16} textAnchor="middle" className="lbl">{i + 2}</text>
        ))}
        {WAYS.map((_, i) =>
          sides.map((s, k) => {
            const p = pct(s, i);
            const bx = x(i) - groupW / 2 + k * (bw + gap);
            const h = Math.max(0, y(0) - y(p));
            const d = h > 4 ? `M${bx},${y(0)} v${-(h - 4)} a4,4 0 0 1 4,-4 h${bw - 8} a4,4 0 0 1 4,4 v${h - 4} z` : `M${bx},${y(0)} v${-h} h${bw} v${h} z`;
            return (
              <g key={`${s}${i}`} className={`side-${s}`}>
                <path d={d} fill="var(--side)" {...bind(<><b>{t('aar.charts.diceTipTitle', { side: sideName(s), result: i + 2 })}</b><br />{t('aar.charts.diceTipCount', { n: hist[s]!.hist[i] ?? 0, drs: hist[s]!.drs, percent: p.toFixed(1) })}<br />{t('aar.charts.diceTipExpected', { percent: ((WAYS[i]! / 36) * 100).toFixed(1) })}</>)} />
              </g>
            );
          }),
        )}
        <polyline points={WAYS.map((w, i) => `${x(i)},${y((w / 36) * 100)}`).join(' ')} className="expected" strokeLinejoin="round" />
        {WAYS.map((w, i) => (
          <circle key={i} cx={x(i)} cy={y((w / 36) * 100)} r={2.5} fill="var(--line-hi)" />
        ))}
        <text x={W - R} y={H - 4} textAnchor="end">{t('aar.charts.diceResult')}</text>
      </svg>
      {node}
    </div>
  );
}

/**
 * Fire attacks per player turn, one bar per side: the attacks that had an effect (solid) under those that had none
 * (faded), so the height is how much a side fired and the solid part how much of it told.
 */
export function FireChart({ data, sideName }: { data: AarFire; sideName(side: string): string }) {
  const { bind, node } = useTip();
  const L = 34, R = 12, T = 14, B = 34;
  const sides = Object.keys(data.sides);
  const n = data.labels.length;
  const total = (s: string, i: number) => (data.sides[s]?.effect[i] ?? 0) + (data.sides[s]?.none[i] ?? 0);
  const top = Math.max(4, ...sides.flatMap((s) => data.labels.map((_, i) => total(s, i))));
  const step = top > 20 ? 5 : top > 8 ? 2 : 1;
  const ymax = niceCeil(top, step);
  const slot = (W - L - R) / Math.max(1, n);
  const bw = Math.max(4, Math.min(14, (slot - 6) / Math.max(1, sides.length) - 2)), gap = 2;
  const x = (i: number) => L + slot * i + slot / 2;
  const y = (v: number) => T + (1 - v / ymax) * (H - T - B);
  const grid: number[] = [];
  for (let g = 0; g <= ymax; g += step) grid.push(g);
  const groupW = sides.length * bw + (sides.length - 1) * gap;
  const every = Math.ceil(n / 14);
  return (
    <div className="aar-chart-wrap">
      <svg className="aar-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('aar.charts.fireLabel')}>
        {grid.map((g) => (
          <g key={g}>
            <line x1={L} x2={W - R} y1={y(g)} y2={y(g)} className={g === 0 ? 'axis' : 'grid'} />
            <text x={L - 6} y={y(g) + 4} textAnchor="end">{g}</text>
          </g>
        ))}
        {data.labels.map((lab, i) => (i % every === 0 ? <text key={i} x={x(i)} y={H - B + 16} textAnchor="middle" className="lbl">{lab}</text> : null))}
        {data.labels.map((lab, i) =>
          sides.map((s, k) => {
            const eff = data.sides[s]?.effect[i] ?? 0;
            const none = data.sides[s]?.none[i] ?? 0;
            if (eff + none === 0) return null;
            const bx = x(i) - groupW / 2 + k * (bw + gap);
            const tip = <><b>{sideName(s)} · {lab}</b><br />{t('aar.charts.fireTip', { count: eff + none, effect: eff, none })}</>;
            return (
              <g key={`${s}${i}`} className={`side-${s}`} {...bind(tip)}>
                <rect x={bx} y={y(eff)} width={bw} height={Math.max(0, y(0) - y(eff))} fill="var(--side)" />
                <rect x={bx} y={y(eff + none)} width={bw} height={Math.max(0, y(eff) - y(eff + none))} fill="var(--side)" opacity={0.3} />
              </g>
            );
          }),
        )}
      </svg>
      {node}
    </div>
  );
}

/** Running total of (7 − DR) per player turn; above zero is lucky. Original 2s and 12s are marked. */
export function LuckChart({ data, sideName }: { data: AarLuck; sideName(side: string): string }) {
  const { bind, node } = useTip();
  const L = 34, R = 92, T = 14, B = 34;
  const n = data.labels.length;
  const sides = Object.keys(data.sides);
  const all = sides.flatMap((s) => data.sides[s] ?? [0]);
  const lo = Math.min(0, ...all), hi = Math.max(0, ...all);
  const span = Math.max(10, hi - lo);
  const step = span > 60 ? 20 : span > 30 ? 10 : 5;
  const ymin = Math.min(-step, Math.floor(lo / step) * step - (lo % step === 0 ? 0 : 0));
  const ymax = Math.max(step, Math.ceil(hi / step) * step);
  const x = (i: number) => L + (n > 1 ? (i / (n - 1)) * (W - L - R) : 0);
  const y = (v: number) => T + (1 - (v - ymin) / (ymax - ymin)) * (H - T - B);
  const grid: number[] = [];
  for (let g = ymin; g <= ymax; g += step) grid.push(g);
  const labelY = spreadLabels(sides.map((s) => y(data.sides[s]?.[n - 1] ?? 0) + 4), 14, 12, H - B);
  return (
    <div className="aar-chart-wrap">
      <svg className="aar-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('aar.charts.luckLabel')}>
        {grid.map((g) => (
          <g key={g}>
            <line x1={L} x2={W - R} y1={y(g)} y2={y(g)} className={g === 0 ? 'zero' : 'grid'} />
            <text x={L - 6} y={y(g) + 4} textAnchor="end">{g > 0 ? `+${g}` : g}</text>
          </g>
        ))}
        {data.labels.map((lab, i) => (
          <text key={i} x={x(i)} y={H - B + 16} textAnchor="middle">{lab}</text>
        ))}
        <text x={L + 4} y={T + 10}>{t('aar.charts.lucky')}</text>
        <text x={L + 4} y={H - B - 4}>{t('aar.charts.unlucky')}</text>
        {sides.map((s, si) => {
          const ys = data.sides[s] ?? [];
          const last = ys[n - 1] ?? 0;
          return (
            <g key={s} className={`side-${s}`}>
              <polyline points={ys.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke="var(--side)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {(data.marks[s] ?? []).map((m, k) => (
                <circle key={k} cx={x(m.at)} cy={y(ys[m.at] ?? 0)} r={4.5} fill={m.v === 2 ? 'var(--green)' : 'var(--red-hi)'} stroke="var(--panel)" strokeWidth={2} {...bind(<><b>{sideName(s)} · {data.labels[m.at]}</b><br />{t('aar.charts.luckMark', { n: m.v })}</>)} />
              ))}
              <text x={x(n - 1) + 10} y={labelY[si]} className="lbl">{sideName(s)} {last > 0 ? '+' : ''}{last}</text>
              {ys.map((v, i) => (
                <rect key={i} x={x(i) - 10} y={y(v) - 10} width={20} height={20} className="hit" {...bind(<><b>{data.labels[i]}</b><br />{t('aar.charts.luckTip', { side: sideName(s), value: `${v > 0 ? '+' : ''}${v}` })}</>)} />
              ))}
            </g>
          );
        })}
      </svg>
      {node}
    </div>
  );
}

/** A race of two tallies per player turn (CVP inflicted, exit VP), with each side's goal line when printed. */
export function RaceChart({ data, sideName }: { data: AarRace; sideName(side: string): string }) {
  const { bind, node } = useTip();
  const L = 34, R = 92, T = 14, B = 34;
  const n = data.labels.length;
  const sides = Object.keys(data.sides);
  const top = Math.max(1, ...sides.flatMap((s) => data.sides[s] ?? []), ...Object.values(data.goal ?? {}));
  const step = top > 40 ? 10 : top > 16 ? 5 : 2;
  const ymax = niceCeil(top, step);
  const x = (i: number) => L + (n > 1 ? (i / (n - 1)) * (W - L - R) : 0);
  const y = (v: number) => T + (1 - v / ymax) * (H - T - B);
  const grid: number[] = [];
  for (let g = 0; g <= ymax; g += step) grid.push(g);
  // Side labels first, then the goal labels of the sides that have one; all share the right-hand column.
  const goalSides = sides.filter((s) => data.goal?.[s] !== undefined);
  const spread = spreadLabels([
    ...sides.map((s) => y(data.sides[s]?.[n - 1] ?? 0) + 4),
    ...goalSides.map((s) => y(data.goal![s]!) + 4),
  ], 14, 12, H - B);
  const labelY = (s: string) => spread[sides.indexOf(s)]!;
  const goalY = (s: string) => spread[sides.length + goalSides.indexOf(s)]!;
  return (
    <div className="aar-chart-wrap">
      <svg className="aar-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('aar.charts.raceLabel', { label: data.label })}>
        {grid.map((g) => (
          <g key={g}>
            <line x1={L} x2={W - R} y1={y(g)} y2={y(g)} className={g === 0 ? 'axis' : 'grid'} />
            <text x={L - 6} y={y(g) + 4} textAnchor="end">{g}</text>
          </g>
        ))}
        {data.labels.map((lab, i) => (
          <text key={i} x={x(i)} y={H - B + 16} textAnchor="middle">{lab}</text>
        ))}
        {sides.map((s) => {
          const ys = data.sides[s] ?? [];
          const last = ys[n - 1] ?? 0;
          const goal = data.goal?.[s];
          return (
            <g key={s} className={`side-${s}`}>
              {goal !== undefined && (
                <>
                  <line x1={L} x2={W - R} y1={y(goal)} y2={y(goal)} stroke="var(--side)" strokeWidth={1} opacity={0.5} />
                  <text x={W - R + 10} y={goalY(s)} className="goal">{t('aar.charts.raceGoal', { side: sideName(s), goal })}</text>
                </>
              )}
              <polyline points={ys.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke="var(--side)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              <circle cx={x(n - 1)} cy={y(last)} r={4} fill="var(--side)" stroke="var(--panel)" strokeWidth={2} />
              <text x={x(n - 1) + 10} y={labelY(s)} className="lbl">{sideName(s)} {last}</text>
              {ys.map((v, i) => (
                <rect key={i} x={x(i) - 10} y={y(v) - 10} width={20} height={20} className="hit" {...bind(<><b>{data.labels[i]}</b><br />{sideName(s)}: {v} {data.label.toLowerCase()}</>)} />
              ))}
            </g>
          );
        })}
      </svg>
      {node}
    </div>
  );
}
