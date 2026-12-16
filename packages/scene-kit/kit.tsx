// Scene kit: tested building blocks for Scene.tsx. `import {Box, Arrow, ease} from './kit';`
// Every part takes the theme and a 0..1 progress; timing stays in the scene (from timing.cues). Parts carry the
// data attributes the geometry audit reads, so overlaps are still measured. Pure functions of their props.
import React from 'react';
import {interpolate, Easing} from 'remotion';

export type KitTheme = {
  background: string; surface: string; surface2: string; foreground: string; muted: string; faint: string; rule: string;
  accent: string; accentSoft: string; secondary: string; positive: string; negative: string;
  fontDisplay: string; fontBody: string; fontMono: string; radius: number; ruleWidth: number; ruleDash: string; dark: boolean;
  // Theme v2 (optional: scenes and themes from before v2 get the v1 look). Read them through enter / emphasis / Surface /
  // Title instead of hard-coding a fade, a card or a weight, so the same scene changes character with the theme.
  surfaceKind?: string; displayWeight?: number; titleScale?: number; tracking?: number;
  motionPace?: string; motionEasing?: string; motionEntrance?: string; motionEmphasis?: string;
};
type Point = {x: number; y: number};
const CLAMP = {extrapolateLeft: 'clamp' as const, extrapolateRight: 'clamp' as const};
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

// ---- timing helpers ------------------------------------------------------------------------------------------------

/** 0→1 between frames a and b with an easing (default: settle). */
export function ease(frame: number, a: number, b: number, curve: (t: number) => number = Easing.out(Easing.cubic)): number {
  return interpolate(frame, [a, Math.max(a + 1, b)], [0, 1], {...CLAMP, easing: curve});
}
/** 0→1 starting at frame a, lasting dur frames, but always finished 2 frames before cueEnd. */
export function win(frame: number, a: number, dur: number, cueEnd: number, curve?: (t: number) => number): number {
  return ease(frame, a, Math.min(a + dur, cueEnd - 2), curve);
}
/** A frame at fraction f of a cue (0 = its start, 1 = its end): phases that stretch with the sentence. */
export function at(cue: {start: number; end: number}, f: number): number {
  return cue.start + (cue.end - cue.start) * f;
}
/** Opacity of a listed item spoken in cue k: hidden before, 1 while spoken, `dim` once the next item is spoken. */
export function listOpacity(frame: number, cues: {start: number; end: number}[], k: number, dim = 0.4): number {
  const shown = win(frame, cues[k].start, 12, cues[k].end);
  const next = cues[k + 1];
  return next ? shown * (1 - (1 - dim) * win(frame, next.start, 10, next.end)) : shown;
}

/** n beats spread over the narrated cues (pass `timing.cues` and `timing.durationInFrames`): beat k is the moment the
 * k-th item appears and lasts until the next one. More cues than beats: each beat starts on a cue; fewer: cues are split
 * evenly. Without cues the chapter is split evenly. */
export function beats(cues: {start: number; end: number}[], duration: number, n: number): {start: number; end: number}[] {
  const count = Math.max(1, Math.floor(n));
  const first = cues.length ? cues[0].start : 0, last = cues.length ? cues[cues.length - 1].end : duration;
  if (cues.length >= count) {
    const starts = Array.from({length: count}, (_, k) => cues[Math.floor((k * cues.length) / count)].start);
    return starts.map((start, k) => ({start, end: k + 1 < count ? starts[k + 1] : last}));
  }
  // Fewer cues than beats: cue i carries its share of beats, evenly spaced inside it.
  const spans = cues.length ? cues : [{start: first, end: last}];
  const out: {start: number; end: number}[] = [];
  spans.forEach((cue, i) => {
    const share = Math.floor((count * (i + 1)) / spans.length) - Math.floor((count * i) / spans.length);
    for (let j = 0; j < share; j++) out.push({start: Math.round(cue.start + ((cue.end - cue.start) * j) / share), end: 0});
  });
  return out.map((b, k) => ({start: b.start, end: k + 1 < out.length ? out[k + 1].start : last}));
}

/** Rough rendered width of `s` at font size `size`: CJK glyphs one em, others about 0.6 em. */
export function textWidth(s: string, size: number): number {
  return Array.from(s).reduce((n, ch) => n + (ch.charCodeAt(0) > 0x2e80 ? size : size * 0.6), 0);
}
/** The largest font size up to `max` (and not below `min`) at which `s` fits in `width` px on one line. */
export function fitSize(s: string, width: number, max: number, min = 20): number {
  const w = textWidth(s, max);
  return w <= width ? max : Math.max(min, Math.floor((max * width) / w));
}
/** `s` broken into at most `maxLines` lines no wider than `width` at `size` (the last line ends in … if it overflows). */
export function wrapLines(s: string, width: number, size: number, maxLines = 2): string[] {
  const lines: string[] = [];
  let line = '';
  for (const ch of Array.from(s)) {
    if (textWidth(line + ch, size) > width && line) {
      lines.push(line);
      line = ch === ' ' ? '' : ch;
    } else line += ch;
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let tail = kept[maxLines - 1];
  while (tail && textWidth(tail + '…', size) > width) tail = Array.from(tail).slice(0, -1).join('');
  kept[maxLines - 1] = tail + '…';
  return kept;
}

// ---- parts ---------------------------------------------------------------------------------------------------------

/** How a part centred at (x, y) shows its entrance at progress p, in the theme's entrance style: rise by `rise` px
 * (the v1 look), fade, scale, blur, or a left-to-right reveal of its w × h box (mask). Returns props for its <g> and
 * the definitions (blur filter, clip) to draw first inside it. */
function partMotion(id: string, theme: KitTheme, p: number, x: number, y: number, rise: number, w = 0, h = 0, opacity = p) {
  const kind = theme.motionEntrance ?? 'rise';
  if (kind === 'scale') return {opacity, transform: `translate(${x} ${y}) scale(${0.84 + 0.16 * p})`, defs: null};
  if (kind === 'fade' || kind === 'type') return {opacity, transform: `translate(${x} ${y})`, defs: null};
  if (kind === 'blur') {
    const blur = 14 * (1 - p);
    return {opacity, transform: `translate(${x} ${y}) scale(${1.04 - 0.04 * p})`, filter: blur > 0.05 ? `url(#${id}-in)` : undefined,
      defs: blur > 0.05 ? <filter id={`${id}-in`} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation={blur.toFixed(2)}/></filter> : null};
  }
  if (kind === 'mask' && w > 0) return {opacity: p > 0 ? 1 : 0, transform: `translate(${x} ${y})`, clipPath: `url(#${id}-reveal)`,
    defs: <clipPath id={`${id}-reveal`}><rect x={-w / 2 - 8} y={-h / 2 - 8} width={(w + 16) * p} height={h + 40}/></clipPath>};
  return {opacity, transform: `translate(${x} ${y + rise * (1 - p)})`, defs: null};
}

/** A card or node: surface, outline (accent when lit), title and optional subtitle, centred at (x, y). */
export function Box({id, x, y, w, h, theme, title, subtitle, lit = false, progress = 1, titleSize = 40}: {
  id: string; x: number; y: number; w: number; h: number; theme: KitTheme; title?: string; subtitle?: string;
  lit?: boolean; progress?: number; titleSize?: number;
}) {
  const p = Math.max(0, Math.min(1, progress));
  const {defs, ...motion} = partMotion(id, theme, p, x, y, 24, w, h);
  return <g data-object id={id} {...motion}>{defs}
    <rect data-obstacle id={`${id}-shape`} x={-w / 2} y={-h / 2} width={w} height={h} rx={theme.radius}
      {...card(theme, lit)}/>
    {title && <text id={`${id}-title`} x={0} y={subtitle ? -6 : titleSize * 0.35} textAnchor="middle" fill={theme.foreground}
      fontFamily={theme.fontDisplay} fontSize={titleSize}>{title}</text>}
    {subtitle && <text id={`${id}-subtitle`} x={0} y={titleSize * 0.35 + 30} textAnchor="middle" fill={theme.muted}
      fontFamily={theme.fontBody} fontSize={Math.round(titleSize * 0.65)}>{subtitle}</text>}
  </g>;
}

/** A connector that draws itself from `from` to `to` (straight, or curved by `bend` px), with an arrowhead. */
export function Arrow({id, from, to, theme, progress = 1, bend = 0, dashed = false, color}: {
  id: string; from: Point; to: Point; theme: KitTheme; progress?: number; bend?: number; dashed?: boolean; color?: string;
}) {
  const p = Math.max(0, Math.min(1, progress));
  const mx = (from.x + to.x) / 2, my = (from.y + to.y) / 2;
  const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const cx = mx - ((to.y - from.y) / len) * bend, cy = my + ((to.x - from.x) / len) * bend;
  const d = `M ${from.x} ${from.y} Q ${cx} ${cy} ${to.x} ${to.y}`;
  const stroke = color ?? theme.muted;
  // Arrowhead along the curve's final direction (control point → end).
  const ang = Math.atan2(to.y - cy, to.x - cx), s = 12 + theme.ruleWidth * 2;
  const head = `M ${to.x} ${to.y} L ${to.x - s * Math.cos(ang - 0.45)} ${to.y - s * Math.sin(ang - 0.45)} L ${to.x - s * Math.cos(ang + 0.45)} ${to.y - s * Math.sin(ang + 0.45)} Z`;
  return <g id={id} opacity={p > 0 ? 1 : 0}>
    <path id={`${id}-route`} data-route d={d} pathLength={1} fill="none" stroke={stroke} strokeWidth={theme.ruleWidth * 2}
      strokeLinecap="round" strokeDasharray={dashed ? "0.06 0.04" : 1} strokeDashoffset={dashed ? 0 : 1 - p}
      opacity={dashed ? p : 1}/>
    <path d={head} fill={stroke} opacity={p > 0.92 ? (p - 0.92) / 0.08 : 0}/>
  </g>;
}

/** A document glyph (page with text lines), centred at (x, y). */
export function Doc({id, x, y, theme, scale = 1, progress = 1, highlight = false}: {
  id: string; x: number; y: number; theme: KitTheme; scale?: number; progress?: number; highlight?: boolean;
}) {
  const p = Math.max(0, Math.min(1, progress));
  return <g data-object id={id} opacity={p} transform={`translate(${x} ${y}) scale(${scale * (0.9 + 0.1 * p)})`}>
    <rect data-obstacle x={-40} y={-52} width={80} height={104} rx={Math.min(theme.radius, 8)} fill={highlight ? theme.accentSoft : theme.surface}
      stroke={highlight ? theme.accent : theme.rule} strokeWidth={theme.ruleWidth * 1.5}/>
    {[-24, -6, 12, 30].map((ly, k) => <line key={k} x1={-24} y1={ly} x2={k === 3 ? 6 : 24} y2={ly} stroke={theme.muted} strokeWidth={4} strokeLinecap="round"/>)}
  </g>;
}

/** A cross that draws itself (wrong, rejected), in theme.negative. */
export function Cross({id, x, y, size = 56, theme, progress = 1}: {id: string; x: number; y: number; size?: number; theme: KitTheme; progress?: number}) {
  const a = Math.max(0, Math.min(1, progress * 2)), b = Math.max(0, Math.min(1, progress * 2 - 1)), h = size / 2;
  return <g id={id} transform={`translate(${x} ${y})`} stroke={theme.negative} strokeWidth={Math.max(5, size / 9)} strokeLinecap="round">
    <line x1={-h} y1={-h} x2={-h + size * a} y2={-h + size * a} opacity={a > 0 ? 1 : 0}/>
    <line x1={h} y1={-h} x2={h - size * b} y2={-h + size * b} opacity={b > 0 ? 1 : 0}/>
  </g>;
}

/** A check mark that draws itself (right, accepted), in theme.positive. */
export function Check({id, x, y, size = 56, theme, progress = 1}: {id: string; x: number; y: number; size?: number; theme: KitTheme; progress?: number}) {
  const p = Math.max(0, Math.min(1, progress)), s = size / 56;
  return <path id={id} transform={`translate(${x} ${y}) scale(${s})`} d="M -26 2 L -8 20 L 28 -18" pathLength={1}
    strokeDasharray={1} strokeDashoffset={1 - p} fill="none" stroke={theme.positive} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round"/>;
}

/** A line struck through something (x1..x2 at y), drawn left to right. */
export function Strike({id, x1, x2, y, theme, progress = 1}: {id: string; x1: number; x2: number; y: number; theme: KitTheme; progress?: number}) {
  const p = Math.max(0, Math.min(1, progress));
  return <line id={id} x1={x1} y1={y} x2={x1 + (x2 - x1) * p} y2={y} stroke={theme.negative} strokeWidth={6} strokeLinecap="round" opacity={p > 0 ? 1 : 0}/>;
}

/** A bar growing up from its baseline (x is the bar's centre), with an optional label under it. */
export function Bar({id, x, base, w, h, theme, progress = 1, label, lit = false}: {
  id: string; x: number; base: number; w: number; h: number; theme: KitTheme; progress?: number; label?: string; lit?: boolean;
}) {
  const p = Math.max(0, Math.min(1, progress));
  return <g data-object id={id}>
    <rect data-obstacle x={x - w / 2} y={base - h * p} width={w} height={Math.max(0.001, h * p)} rx={Math.min(theme.radius, w / 4)}
      fill={lit ? theme.accent : theme.muted} fillOpacity={lit ? 0.9 : 0.55}/>
    {label && <text x={x} y={base + 40} textAnchor="middle" fill={theme.muted} fontFamily={theme.fontBody} fontSize={28}>{label}</text>}
  </g>;
}

/** A number counting up to `value` (only values the brief gives), in the theme's monospace font. */
export function Counter({id, x, y, value, theme, progress = 1, size = 88, suffix = '', anchor = 'middle'}: {
  id: string; x: number; y: number; value: number; theme: KitTheme; progress?: number; size?: number; suffix?: string; anchor?: 'start' | 'middle' | 'end';
}) {
  const p = Math.max(0, Math.min(1, progress));
  const decimals = Number.isInteger(value) ? 0 : 1;
  return <text id={id} x={x} y={y} textAnchor={anchor} fill={theme.foreground} fontFamily={theme.fontMono} fontSize={size}
    opacity={p > 0 ? 1 : 0}>{(value * p).toFixed(decimals)}{suffix}</text>;
}

/** A soft accent area behind the focus (draw it before the focused part). */
export function Spotlight({x, y, w, h, theme, progress = 1}: {x: number; y: number; w: number; h: number; theme: KitTheme; progress?: number}) {
  return <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={theme.radius + 8} fill={theme.accentSoft} opacity={Math.max(0, Math.min(1, progress))}/>;
}

/** Camera: scales its children by k around (cx, cy). Push in on a detail with k up to 1.6. */
export function Camera({k = 1, cx = 960, cy = 490, children}: {k?: number; cx?: number; cy?: number; children?: React.ReactNode}) {
  return <g transform={`translate(${cx * (1 - k)} ${cy * (1 - k)}) scale(${k})`}>{children}</g>;
}

const badgeWidth = (s: string, size: number) => Array.from(s).reduce((n, ch) => n + (ch.charCodeAt(0) > 127 ? size : size * 0.6), 0);

/** A compact pill badge centred at (x, y) for tags like "旧方案", "实测", "推荐". */
export function Badge({id, x, y, text, theme, tone = 'accent', progress = 1, fontSize = 24}: {
  id: string; x: number; y: number; text: string; theme: KitTheme; tone?: 'accent' | 'positive' | 'negative' | 'muted'; progress?: number; fontSize?: number;
}) {
  const p = clamp01(progress);
  const w = Math.max(84, Math.ceil(badgeWidth(text, fontSize) + fontSize * 1.4));
  const h = Math.round(fontSize * 1.75);
  const color = tone === 'positive' ? theme.positive : tone === 'negative' ? theme.negative : tone === 'muted' ? theme.muted : theme.accent;
  const fill = tone === 'accent' ? theme.accentSoft : theme.surface2;
  const {defs, ...motion} = partMotion(id, theme, p, x, y, 10, w, h);
  return <g data-object id={id} {...motion}>{defs}
    <rect data-obstacle id={`${id}-pill`} x={-w / 2} y={-h / 2} width={w} height={h} rx={h / 2} fill={fill} stroke={color} strokeWidth={theme.ruleWidth * 1.5}/>
    <text id={`${id}-text`} x={0} y={fontSize * 0.36} textAnchor="middle" fill={color} fontFamily={theme.fontDisplay} fontSize={fontSize} fontWeight={600}>{text}</text>
  </g>;
}

/** A KPI / metric highlight card centred at (x, y) with animated number count-up and optional delta tag. */
export function MetricCard({id, x, y, w, h, label, value, suffix = '', delta, deltaTone = 'positive', theme, lit = false, progress = 1}: {
  id: string; x: number; y: number; w: number; h: number; label: string; value: number; suffix?: string; delta?: string;
  deltaTone?: 'positive' | 'negative' | 'accent'; theme: KitTheme; lit?: boolean; progress?: number;
}) {
  const p = clamp01(progress);
  const decimals = Number.isInteger(value) ? 0 : 1;
  const valSize = Math.min(82, Math.max(44, Math.round(h * 0.34)));
  const deltaColor = deltaTone === 'negative' ? theme.negative : deltaTone === 'accent' ? theme.accent : theme.positive;
  const {defs, ...motion} = partMotion(id, theme, p, x, y, 22, w, h);
  return <g data-object id={id} {...motion}>{defs}
    <rect data-obstacle id={`${id}-shape`} x={-w / 2} y={-h / 2} width={w} height={h} rx={theme.radius}
      {...card(theme, lit)}/>
    <text id={`${id}-label`} x={0} y={-h / 2 + 44} textAnchor="middle" fill={theme.muted} fontFamily={theme.fontBody} fontSize={26}>{label}</text>
    <text id={`${id}-value`} x={0} y={delta ? 16 : 26} textAnchor="middle" fill={lit ? theme.accent : theme.foreground}
      fontFamily={theme.fontMono} fontSize={valSize} fontWeight={700}>{(value * p).toFixed(decimals)}{suffix}</text>
    {delta && <text id={`${id}-delta`} x={0} y={h / 2 - 26} textAnchor="middle" fill={deltaColor}
      fontFamily={theme.fontMono} fontSize={24} fontWeight={600} opacity={clamp01((p - 0.5) * 2)}>{delta}</text>}
  </g>;
}

/** A code / command terminal window centred at (x, y) with typewriter progress and optional highlighted line. */
export function Terminal({id, x, y, w, h, title = 'terminal', lines, theme, progress = 1, fontSize = 24, highlightLine}: {
  id: string; x: number; y: number; w: number; h: number; title?: string; lines: string[]; theme: KitTheme;
  progress?: number; fontSize?: number; highlightLine?: number;
}) {
  const p = clamp01(progress);
  const topH = 44;
  const lineH = Math.round(fontSize * 1.55);
  // A monospace glyph is about 0.6em wide (a CJK one about 1em): longer lines end in … instead of leaving the window.
  const room = w - 52, fit = (line: string) => {
    let width = 0, out = '';
    for (const c of Array.from(line)) {
      const cw = (c.charCodeAt(0) > 0x2e80 ? 1 : 0.6) * fontSize;
      if (width + cw > room - fontSize * 0.6) return out + '…';
      width += cw; out += c;
    }
    return out;
  };
  const fitted = lines.map(fit);
  const totalChars = fitted.reduce((n, l) => n + Array.from(l).length, 0) || 1;
  let budget = Math.ceil(totalChars * p);
  const shown = fitted.map(line => {
    const chars = Array.from(line);
    const take = Math.max(0, Math.min(chars.length, budget));
    budget -= take;
    return chars.slice(0, take).join('');
  });
  return <g data-object id={id} opacity={Math.min(1, p * 4)} transform={`translate(${x} ${y + 18 * (1 - p)})`}>
    <rect data-obstacle id={`${id}-frame`} x={-w / 2} y={-h / 2} width={w} height={h} rx={theme.radius}
      fill={theme.surface} stroke={theme.rule} strokeWidth={theme.ruleWidth * 1.5}/>
    <rect x={-w / 2} y={-h / 2} width={w} height={topH} rx={theme.radius} fill={theme.surface2}/>
    <line x1={-w / 2} y1={-h / 2 + topH} x2={w / 2} y2={-h / 2 + topH} stroke={theme.rule} strokeWidth={theme.ruleWidth}/>
    {[0, 1, 2].map(i => <circle key={i} cx={-w / 2 + 24 + i * 22} cy={-h / 2 + topH / 2} r={6}
      fill={i === 0 ? theme.negative : i === 1 ? theme.secondary : theme.positive} opacity={0.85}/>)}
    <text id={`${id}-title`} x={0} y={-h / 2 + 29} textAnchor="middle" fill={theme.muted} fontFamily={theme.fontMono} fontSize={20}>{title}</text>
    {shown.map((line, i) => {
      const ly = -h / 2 + topH + 34 + i * lineH;
      if (ly > h / 2 - 14) return null;
      const isLit = highlightLine === i;
      return <g key={i}>
        {isLit && <rect x={-w / 2 + 12} y={ly - fontSize} width={w - 24} height={lineH} rx={6} fill={theme.accentSoft}/>}
        <text id={`${id}-line-${i}`} x={-w / 2 + 26} y={ly} textAnchor="start"
          fill={isLit ? theme.accent : theme.foreground} fontFamily={theme.fontMono} fontSize={fontSize}>{line}</text>
      </g>;
    })}
  </g>;
}

/** A horizontal or vertical timeline starting at (x, y) over `length` px; highlights `activeIndex`. */
export function Timeline({id, x, y, length, steps, activeIndex = -1, theme, progress = 1, vertical = false}: {
  id: string; x: number; y: number; length: number; steps: {label: string; note?: string}[]; activeIndex?: number;
  theme: KitTheme; progress?: number; vertical?: boolean;
}) {
  const p = clamp01(progress);
  const count = Math.max(1, steps.length);
  const gap = count > 1 ? length / (count - 1) : 0;
  const x2 = vertical ? x : x + length, y2 = vertical ? y + length : y;
  return <g data-object id={id} opacity={p > 0 ? 1 : 0}>
    <line data-route id={`${id}-track`} x1={x} y1={y} x2={x2} y2={y2} stroke={theme.rule} strokeWidth={theme.ruleWidth * 2} strokeLinecap="round"/>
    <line id={`${id}-fill`} x1={x} y1={y} x2={x + (x2 - x) * p} y2={y + (y2 - y) * p} stroke={theme.accent} strokeWidth={theme.ruleWidth * 2.5} strokeLinecap="round"/>
    {steps.map((step, i) => {
      const ratio = count > 1 ? i / (count - 1) : 0;
      const nodeP = clamp01((p - ratio * 0.7) / 0.3);
      const nx = vertical ? x : x + i * gap;
      const ny = vertical ? y + i * gap : y;
      const isActive = i === activeIndex;
      const isDone = activeIndex >= 0 && i < activeIndex;
      const dotColor = isActive ? theme.accent : isDone ? theme.positive : theme.muted;
      return <g key={i} id={`${id}-step-${i}`} opacity={nodeP}>
        {isActive && <circle cx={nx} cy={ny} r={22} fill={theme.accentSoft}/>}
        <circle data-obstacle cx={nx} cy={ny} r={12} fill={theme.surface} stroke={dotColor} strokeWidth={theme.ruleWidth * 2.2}/>
        <text id={`${id}-label-${i}`} x={vertical ? nx + 34 : nx} y={vertical ? ny + 8 : ny - 28}
          textAnchor={vertical ? 'start' : 'middle'} fill={isActive ? theme.accent : theme.foreground}
          fontFamily={theme.fontDisplay} fontSize={28} fontWeight={isActive ? 700 : 600}>{step.label}</text>
        {step.note && <text id={`${id}-note-${i}`} x={vertical ? nx + 34 : nx} y={vertical ? ny + 38 : ny + 44}
          textAnchor={vertical ? 'start' : 'middle'} fill={theme.muted} fontFamily={theme.fontBody} fontSize={22}>{step.note}</text>}
      </g>;
    })}
  </g>;
}

/** Side-by-side A vs B comparison panel centred at (x, y) with a central VS badge. */
export function CompareCard({id, x, y, w, h, leftTitle, leftItems, rightTitle, rightItems, leftTone = 'negative', rightTone = 'positive', theme, progress = 1}: {
  id: string; x: number; y: number; w: number; h: number; leftTitle: string; leftItems: string[]; rightTitle: string; rightItems: string[];
  leftTone?: 'negative' | 'muted'; rightTone?: 'positive' | 'accent'; theme: KitTheme; progress?: number;
}) {
  const p = clamp01(progress);
  const gap = 36;
  const colW = (w - gap) / 2;
  const leftColor = leftTone === 'negative' ? theme.negative : theme.muted;
  const rightColor = rightTone === 'positive' ? theme.positive : theme.accent;
  const drawCol = (side: 'left' | 'right', cx: number, title: string, items: string[], color: string, lit: boolean) => {
    const startY = -h / 2 + 104;
    const stepY = Math.min(64, Math.max(42, Math.floor((h - 130) / Math.max(1, items.length))));
    return <g key={side} id={`${id}-${side}`}>
      <rect data-obstacle id={`${id}-${side}-box`} x={cx - colW / 2} y={-h / 2} width={colW} height={h} rx={theme.radius}
        fill={theme.surfaceKind ? card(theme, lit).fill : lit ? theme.accentSoft : theme.surface} style={theme.surfaceKind ? card(theme, lit).style : undefined}
        stroke={color} strokeWidth={theme.ruleWidth * (lit ? 2 : 1.3)}/>
      <text id={`${id}-${side}-title`} x={cx} y={-h / 2 + 52} textAnchor="middle" fill={color}
        fontFamily={theme.fontDisplay} fontSize={34} fontWeight={700}>{title}</text>
      <line x1={cx - colW / 2 + 28} y1={-h / 2 + 74} x2={cx + colW / 2 - 28} y2={-h / 2 + 74} stroke={theme.rule} strokeWidth={theme.ruleWidth}/>
      {items.map((item, i) => {
        const ip = clamp01((p - 0.15 - i * 0.15) / 0.3);
        return <text key={i} id={`${id}-${side}-item-${i}`} x={cx - colW / 2 + 34} y={startY + i * stepY} textAnchor="start"
          fill={theme.foreground} fontFamily={theme.fontBody} fontSize={26} opacity={ip}>• {item}</text>;
      })}
    </g>;
  };
  const {defs, ...motion} = partMotion(id, theme, p, x, y, 20, w, h, Math.min(1, p * 3));
  return <g data-object id={id} {...motion}>{defs}
    {drawCol('left', -(colW + gap) / 2, leftTitle, leftItems, leftColor, false)}
    {drawCol('right', (colW + gap) / 2, rightTitle, rightItems, rightColor, true)}
    <circle cx={0} cy={0} r={30} fill={theme.background} stroke={theme.accent} strokeWidth={theme.ruleWidth * 2}/>
    <text x={0} y={10} textAnchor="middle" fill={theme.accent} fontFamily={theme.fontDisplay} fontSize={24} fontWeight={700}>VS</text>
  </g>;
}

/** A quote / takeaway callout card centred at (x, y) with an accent left bar and multi-line text. */
export function QuoteCard({id, x, y, w, h, lines, author, theme, progress = 1, fontSize = 36}: {
  id: string; x: number; y: number; w: number; h: number; lines: string[]; author?: string; theme: KitTheme; progress?: number; fontSize?: number;
}) {
  const p = clamp01(progress);
  const lineH = Math.round(fontSize * 1.45);
  const totalH = lines.length * lineH;
  const startY = -totalH / 2 + fontSize * 0.75 - (author ? 14 : 0);
  const {defs, ...motion} = partMotion(id, theme, p, x, y, 20, w, h);
  return <g data-object id={id} {...motion}>{defs}
    <rect data-obstacle id={`${id}-box`} x={-w / 2} y={-h / 2} width={w} height={h} rx={theme.radius}
      {...(theme.surfaceKind ? card(theme) : {fill: theme.surface, stroke: theme.rule, strokeWidth: theme.ruleWidth * 1.5})}/>
    <rect x={-w / 2} y={-h / 2 + 16} width={8} height={h - 32} rx={4} fill={theme.accent}/>
    {/* The opening quote is drawn, not typed: as text the audit would measure it as a label overlapping the first line. */}
    <g opacity={0.35} fill={theme.accent} transform={`translate(${-w / 2 + 30} ${-h / 2 + 22})`}>
      {[0, 22].map(dx => <path key={dx} d={`M ${dx} 18 a 8 8 0 1 0 16 0 a 8 8 0 1 0 -16 0 Z M ${dx} 18 Q ${dx} 4 ${dx + 14} 0 L ${dx + 14} 5 Q ${dx + 6} 8 ${dx + 5} 16 Z`}/>)}
    </g>
    {lines.map((line, i) => <text key={i} id={`${id}-line-${i}`} x={-w / 2 + 54} y={startY + i * lineH} textAnchor="start"
      fill={theme.foreground} fontFamily={theme.fontDisplay} fontSize={fontSize} fontWeight={600}>{line}</text>)}
    {author && <text id={`${id}-author`} x={w / 2 - 36} y={h / 2 - 28} textAnchor="end" fill={theme.muted}
      fontFamily={theme.fontBody} fontSize={24}>— {author}</text>}
  </g>;
}

/** A dialogue / audience-comment speech bubble centred at (x, y) with a left or right pointer tail. */
export function SpeechBubble({id, x, y, w, h, speaker, lines, side = 'left', tone = 'surface', theme, progress = 1}: {
  id: string; x: number; y: number; w: number; h: number; speaker?: string; lines: string[];
  side?: 'left' | 'right'; tone?: 'surface' | 'accent' | 'negative'; theme: KitTheme; progress?: number;
}) {
  const p = clamp01(progress);
  const fill = tone === 'accent' ? theme.accentSoft : theme.surface;
  const stroke = tone === 'negative' ? theme.negative : tone === 'accent' ? theme.accent : theme.rule;
  const tailX = side === 'left' ? -w / 2 + 44 : w / 2 - 44;
  const tail = `M ${tailX - 14} ${h / 2 - 1} L ${tailX + (side === 'left' ? -18 : 18)} ${h / 2 + 22} L ${tailX + 16} ${h / 2 - 1} Z`;
  const fontSize = 28;
  const lineH = 40;
  const startY = speaker ? -h / 2 + 78 : -((lines.length - 1) * lineH) / 2 + 10;
  const {defs, ...motion} = partMotion(id, theme, p, x, y, 16, w, h);
  return <g data-object id={id} {...motion}>{defs}
    <rect data-obstacle id={`${id}-box`} x={-w / 2} y={-h / 2} width={w} height={h} rx={Math.max(14, theme.radius)}
      fill={fill} stroke={stroke} strokeWidth={theme.ruleWidth * 1.6}/>
    <path d={tail} fill={fill} stroke={stroke} strokeWidth={theme.ruleWidth * 1.4} strokeLinejoin="round"/>
    {speaker && <text id={`${id}-speaker`} x={-w / 2 + 28} y={-h / 2 + 38} textAnchor="start" fill={stroke === theme.rule ? theme.accent : stroke}
      fontFamily={theme.fontDisplay} fontSize={22} fontWeight={600}>{speaker}</text>}
    {lines.map((line, i) => <text key={i} id={`${id}-line-${i}`} x={-w / 2 + 28} y={startY + i * lineH} textAnchor="start"
      fill={theme.foreground} fontFamily={theme.fontBody} fontSize={fontSize}>{line}</text>)}
  </g>;
}

// ---- theme motion (v2): entrances, emphasis, cards and motion parts --------------------------------------------------------------------------------------------------

/** Frames a movement of `base` frames lasts at the theme's pace (calm ×1.5, normal ×1, snappy ×0.6). */
export function pace(theme: KitTheme, base = 16): number {
  return Math.max(4, Math.round(base * (theme.motionPace === 'calm' ? 1.5 : theme.motionPace === 'snappy' ? 0.6 : 1)));
}
/** The theme's easing: smooth (settle), spring (overshoot and back), sharp (fast start, hard stop). */
export function curve(theme: KitTheme): (t: number) => number {
  if (theme.motionEasing === 'spring') return Easing.out(Easing.back(1.7));
  if (theme.motionEasing === 'sharp') return Easing.out(Easing.exp);
  return Easing.out(Easing.cubic);
}
export type Entrance = {p: number; opacity: number; dx: number; dy: number; scale: number; blur: number; reveal: number};
/** How something enters at `start` (until `end`, default the theme's pace), in the theme's entrance style:
 * fade, rise (default; the v1 look), scale, mask (reveal 0→1 for a clip), blur, or type (fade; text parts type it).
 * Apply it with <Enter> or read the numbers yourself. */
export function enter(frame: number, start: number, theme: KitTheme, end?: number): Entrance {
  const length = pace(theme);
  const raw = ease(frame, start, end !== undefined ? Math.min(start + length, end - 2) : start + length, curve(theme));
  const p = clamp01(raw), kind = theme.motionEntrance ?? 'rise';
  const base = {p, opacity: p, dx: 0, dy: 0, scale: 1, blur: 0, reveal: 1};
  if (kind === 'rise') return {...base, dy: 30 * (1 - raw)};
  if (kind === 'scale') return {...base, scale: 0.84 + 0.16 * raw};
  if (kind === 'blur') return {...base, blur: 14 * (1 - p), scale: 1.04 - 0.04 * p};
  if (kind === 'mask') return {...base, opacity: p > 0 ? 1 : 0, reveal: p};
  return base;
}
/** Start frame of item i of a group entering one after another (gap in frames at the theme's pace). */
export function stagger(start: number, i: number, theme: KitTheme, gap = 6): number {
  return start + i * pace(theme, gap);
}
export type Emphasis = {scale: number; glow: number; dx: number; line: number};
/** An emphasis from frame `at` in the theme's style: pop (scale up and settle), glow (light pulse), shake (a short
 * decaying shake), underline / marker (line 0→1 drawn under or behind). */
export function emphasis(frame: number, at: number, theme: KitTheme): Emphasis {
  const kind = theme.motionEmphasis ?? 'glow', t = frame - at, d = pace(theme, 18);
  const none = {scale: 1, glow: 0, dx: 0, line: 0};
  if (t < 0) return none;
  if (kind === 'pop') return {...none, scale: 1 + 0.12 * Math.sin(Math.PI * clamp01(t / d)) * (t < d ? 1 : 0)};
  if (kind === 'shake') return {...none, dx: t < d ? 10 * Math.sin(t * 1.9) * (1 - t / d) : 0};
  if (kind === 'underline' || kind === 'marker') return {...none, line: ease(frame, at, at + d, curve(theme))};
  return {...none, glow: 0.35 + 0.65 * Math.abs(Math.sin((t / (d * 2)) * Math.PI))};
}

/** Applies an entrance to its children around (cx, cy): fade, move, scale, blur, or a left-to-right reveal of the box
 * {x, y, w, h} for the mask style (without a box, mask falls back to a fade). */
export function Enter({id, frame, start, end, theme, cx = 960, cy = 540, box, children}: {
  id: string; frame: number; start: number; end?: number; theme: KitTheme; cx?: number; cy?: number;
  box?: {x: number; y: number; w: number; h: number}; children?: React.ReactNode;
}) {
  const e = enter(frame, start, theme, end);
  const transform = `translate(${e.dx} ${e.dy}) translate(${cx} ${cy}) scale(${e.scale}) translate(${-cx} ${-cy})`;
  const masked = theme.motionEntrance === 'mask' && box;
  return <g id={id} opacity={masked ? (e.p > 0 ? 1 : 0) : e.opacity} transform={transform}
    filter={e.blur > 0.05 ? `url(#${id}-blur)` : undefined} clipPath={masked ? `url(#${id}-clip)` : undefined}>
    {e.blur > 0.05 && <filter id={`${id}-blur`} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation={e.blur.toFixed(2)}/></filter>}
    {masked && <clipPath id={`${id}-clip`}><rect x={box.x - 4} y={box.y - 4} width={(box.w + 8) * e.reveal} height={box.h + 8}/></clipPath>}
    {children}
  </g>;
}

/** The fill, outline and shadow of a card in the theme's surface style (flat is the v1 look). Spread it on a card's
 * <rect>: `<rect … {...card(theme, lit)}/>`. */
export function card(theme: KitTheme, lit = false): {fill: string; stroke: string; strokeWidth: number; style?: React.CSSProperties} {
  const kind = theme.surfaceKind ?? 'flat';
  const stroke = lit ? theme.accent : theme.rule, strokeWidth = theme.ruleWidth * (lit ? 2 : 1);
  const fill = lit ? theme.accentSoft : theme.surface;
  if (kind === 'outline') return {fill: lit ? theme.accentSoft : 'transparent', stroke, strokeWidth: strokeWidth * 1.5};
  if (kind === 'shadow') return {fill, stroke: lit ? theme.accent : 'none', strokeWidth, style: {filter: `drop-shadow(0 14px 22px ${theme.dark ? 'rgba(0,0,0,0.55)' : 'rgba(15,23,42,0.16)'})`}};
  if (kind === 'glass') return {fill: lit ? theme.accentSoft : theme.surface + 'b8', stroke: lit ? theme.accent : theme.foreground + '2e', strokeWidth};
  if (kind === 'none') return {fill: lit ? theme.accentSoft : 'transparent', stroke: lit ? theme.accent : 'none', strokeWidth};
  return {fill, stroke, strokeWidth};
}
/** A card rectangle at (x, y) (top-left), w × h, in the theme's surface style: flat, outline, shadow, glass, paper or
 * none (no visible card; content stands on the stage). Measured by the audit like any card. */
export function Surface({id, x, y, w, h, theme, lit = false, radius, opacity = 1}: {
  id: string; x: number; y: number; w: number; h: number; theme: KitTheme; lit?: boolean; radius?: number; opacity?: number;
}) {
  const kind = theme.surfaceKind ?? 'flat', rx = radius ?? theme.radius;
  return <g id={id} opacity={opacity}>
    {kind === 'paper' && <rect x={x + 8} y={y + 10} width={w} height={h} rx={rx} fill={theme.rule} opacity={0.6}/>}
    <rect data-obstacle id={`${id}-shape`} x={x} y={y} width={w} height={h} rx={rx} {...card(theme, lit)}/>
    {kind === 'glass' && <line x1={x + rx} y1={y + 1.5} x2={x + w - rx} y2={y + 1.5} stroke={theme.foreground} strokeOpacity={0.35} strokeWidth={1.5}/>}
  </g>;
}

/** A title in the theme's display font, weight, scale and letter spacing, entering in the theme's style. `size` is the
 * size before the theme's title scale; it shrinks to fit `maxWidth`. */
export function Title({id, x, y, text, theme, frame, start = 0, end, size = 64, anchor = 'middle', maxWidth = 1600, color}: {
  id: string; x: number; y: number; text: string; theme: KitTheme; frame: number; start?: number; end?: number; size?: number;
  anchor?: 'start' | 'middle' | 'end'; maxWidth?: number; color?: string;
}) {
  const fontSize = fitSize(text, maxWidth, Math.round(size * (theme.titleScale ?? 1)), 28);
  const cx = anchor === 'start' ? x + textWidth(text, fontSize) / 2 : anchor === 'end' ? x - textWidth(text, fontSize) / 2 : x;
  const box = {x: cx - textWidth(text, fontSize) / 2, y: y - fontSize, w: textWidth(text, fontSize), h: fontSize * 1.3};
  return <Enter id={`${id}-enter`} frame={frame} start={start} end={end} theme={theme} cx={cx} cy={y - fontSize * 0.35} box={box}>
    <text id={id} x={x} y={y} textAnchor={anchor} fill={color ?? theme.foreground} fontFamily={theme.fontDisplay} fontSize={fontSize}
      fontWeight={theme.displayWeight ?? 700} letterSpacing={theme.tracking ? `${theme.tracking}em` : undefined}>{text}</text>
  </Enter>;
}

/** Text typed out character by character from `start` (about 18 characters a second at normal pace, always done by
 * `end`), with an optional blinking cursor. */
export function TypeOn({id, x, y, text, theme, frame, start, end, size = 40, anchor = 'start', color, font, weight, cursor = false}: {
  id: string; x: number; y: number; text: string; theme: KitTheme; frame: number; start: number; end?: number; size?: number;
  anchor?: 'start' | 'middle' | 'end'; color?: string; font?: string; weight?: number; cursor?: boolean;
}) {
  const chars = Array.from(text), perChar = 30 / 18 * (theme.motionPace === 'calm' ? 1.4 : theme.motionPace === 'snappy' ? 0.7 : 1);
  const stop = end !== undefined ? Math.min(start + chars.length * perChar, end - 2) : start + chars.length * perChar;
  const shown = Math.round(chars.length * clamp01((frame - start) / Math.max(1, stop - start)));
  const visible = chars.slice(0, shown).join(''), typing = shown < chars.length;
  const blink = cursor && (typing || Math.floor((frame - stop) / 15) % 2 === 0) && frame >= start;
  return <text id={id} x={x} y={y} textAnchor={anchor} fill={color ?? theme.foreground} fontFamily={font ?? theme.fontBody} fontSize={size}
    fontWeight={weight} opacity={frame >= start ? 1 : 0}>{visible}{blink ? <tspan fill={theme.accent}>▍</tspan> : null}</text>;
}

/** Reveals its children through a growing window over {x, y, w, h}: from the left, right, top, bottom, or a circle
 * opening from the centre. */
export function MaskReveal({id, x, y, w, h, frame, start, end, theme, direction = 'left', children}: {
  id: string; x: number; y: number; w: number; h: number; frame: number; start: number; end?: number; theme: KitTheme;
  direction?: 'left' | 'right' | 'up' | 'down' | 'circle'; children?: React.ReactNode;
}) {
  const p = ease(frame, start, end !== undefined ? Math.min(start + pace(theme, 20), end - 2) : start + pace(theme, 20), Easing.inOut(Easing.cubic));
  const shape = direction === 'circle'
    ? <circle cx={x + w / 2} cy={y + h / 2} r={Math.hypot(w, h) / 2 * p}/>
    : direction === 'right' ? <rect x={x + w * (1 - p)} y={y} width={w * p} height={h}/>
    : direction === 'up' ? <rect x={x} y={y + h * (1 - p)} width={w} height={h * p}/>
    : direction === 'down' ? <rect x={x} y={y} width={w} height={h * p}/>
    : <rect x={x} y={y} width={w * p} height={h}/>;
  return <g id={id} opacity={p > 0 ? 1 : 0} clipPath={`url(#${id}-clip)`}><clipPath id={`${id}-clip`}>{shape}</clipPath>{children}</g>;
}

/** A big impact title: lands from larger and blurred to sharp, with the theme's easing (spring overshoots). */
export function KineticTitle({id, x, y, text, theme, frame, start, size = 120, anchor = 'middle', color, maxWidth = 1700}: {
  id: string; x: number; y: number; text: string; theme: KitTheme; frame: number; start: number; size?: number;
  anchor?: 'start' | 'middle' | 'end'; color?: string; maxWidth?: number;
}) {
  const fontSize = fitSize(text, maxWidth, Math.round(size * (theme.titleScale ?? 1)), 40);
  const raw = ease(frame, start, start + pace(theme, 14), curve(theme)), p = clamp01(raw);
  const k = 1.35 - 0.35 * raw, blur = 10 * (1 - p), cy = y - fontSize * 0.35;
  return <g id={`${id}-impact`} opacity={clamp01(p * 2)} transform={`translate(${x} ${cy}) scale(${k}) translate(${-x} ${-cy})`}
    filter={blur > 0.05 ? `url(#${id}-blur)` : undefined}>
    {blur > 0.05 && <filter id={`${id}-blur`} x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation={blur.toFixed(2)}/></filter>}
    <text id={id} x={x} y={y} textAnchor={anchor} fill={color ?? theme.foreground} fontFamily={theme.fontDisplay} fontSize={fontSize}
      fontWeight={theme.displayWeight ?? 900} letterSpacing={theme.tracking ? `${theme.tracking}em` : undefined}>{text}</text>
  </g>;
}

/** A highlighter stroke behind (marker) or a line under (underline) the span {x, y, w} of some text at baseline y,
 * swept left to right from `start`. Draw it before the text for the marker style. */
export function Marker({id, x, y, w, size = 40, theme, frame, start, style = 'marker', color}: {
  id: string; x: number; y: number; w: number; size?: number; theme: KitTheme; frame: number; start: number;
  style?: 'marker' | 'underline'; color?: string;
}) {
  const p = ease(frame, start, start + pace(theme, 14), Easing.inOut(Easing.cubic));
  if (style === 'underline') return <line id={id} x1={x} y1={y + size * 0.22} x2={x + w * p} y2={y + size * 0.22} stroke={color ?? theme.accent}
    strokeWidth={Math.max(4, size / 10)} strokeLinecap="round" opacity={p > 0 ? 1 : 0}/>;
  return <rect id={id} x={x - 6} y={y - size * 0.62} width={(w + 12) * p} height={size * 0.78} rx={6} fill={color ?? theme.accent} fillOpacity={color ? 1 : 0.3}
    transform={`translate(${x} ${y}) skewX(-8) translate(${-x} ${-y})`} opacity={p > 0 ? 1 : 0}/>;
}

/** A number rolling from `from` to `value` (only values the brief gives) with the theme's easing, then a small pop. */
export function RollingNumber({id, x, y, value, from = 0, theme, frame, start, end, size = 96, decimals, prefix = '', suffix = '', anchor = 'middle', color}: {
  id: string; x: number; y: number; value: number; from?: number; theme: KitTheme; frame: number; start: number; end?: number;
  size?: number; decimals?: number; prefix?: string; suffix?: string; anchor?: 'start' | 'middle' | 'end'; color?: string;
}) {
  const length = pace(theme, 36), stop = end !== undefined ? Math.min(start + length, end - 2) : start + length;
  const p = ease(frame, start, stop, Easing.out(Easing.cubic));
  const places = decimals ?? (Number.isInteger(value) && Number.isInteger(from) ? 0 : 1);
  const settle = frame >= stop ? 1 + 0.08 * Math.sin(Math.PI * clamp01((frame - stop) / pace(theme, 10))) : 1;
  return <text id={id} x={x} y={y} textAnchor={anchor} fill={color ?? theme.foreground} fontFamily={theme.fontMono} fontSize={size * settle}
    fontWeight={700} opacity={frame >= start ? 1 : 0} style={{fontVariantNumeric: 'tabular-nums'}}>{prefix}{(from + (value - from) * p).toFixed(places)}{suffix}</text>;
}

/** A camera move through keyframes [{at: frame, k: zoom, cx, cy}]: eases from one framing to the next. */
export function CameraMove({frame, keys, children}: {
  frame: number; keys: {at: number; k: number; cx?: number; cy?: number}[]; children?: React.ReactNode;
}) {
  const sorted = [...keys].sort((a, b) => a.at - b.at);
  if (!sorted.length) return <>{children}</>;
  let k = sorted[0].k, cx = sorted[0].cx ?? 960, cy = sorted[0].cy ?? 490;
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1], b = sorted[i];
    if (frame < a.at) break;
    const t = interpolate(frame, [a.at, Math.max(a.at + 1, b.at)], [0, 1], {...CLAMP, easing: Easing.inOut(Easing.cubic)});
    k = a.k + (b.k - a.k) * t; cx = (a.cx ?? 960) + ((b.cx ?? 960) - (a.cx ?? 960)) * t; cy = (a.cy ?? 490) + ((b.cy ?? 490) - (a.cy ?? 490)) * t;
  }
  return <Camera k={k} cx={cx} cy={cy}>{children}</Camera>;
}

/** A bar of color sweeping across the stage from `start` (a cut between two states inside a scene): it covers the
 * stage at its midpoint, so swap what is shown at `wipeMid(start, theme)`. */
export function Wipe({id, frame, start, theme, color, direction = 'right'}: {
  id: string; frame: number; start: number; theme: KitTheme; color?: string; direction?: 'right' | 'left';
}) {
  const d = pace(theme, 20), t = clamp01((frame - start) / d);
  if (t <= 0 || t >= 1) return null;
  const lead = Easing.inOut(Easing.cubic)(clamp01(t * 2)), trail = Easing.inOut(Easing.cubic)(clamp01(t * 2 - 1));
  const x1 = 1920 * trail, x2 = 1920 * lead;
  return <rect id={id} x={direction === 'right' ? x1 : 1920 - x2} y={0} width={Math.max(0, x2 - x1)} height={1080} fill={color ?? theme.accent}/>;
}
/** The frame a Wipe from `start` covers the whole stage. */
export function wipeMid(start: number, theme: KitTheme): number {
  return start + Math.round(pace(theme, 20) / 2);
}

/** Scales its children up and back around (cx, cy) from frame `at` (pop), or shakes them (shake). */
export function Pop({frame, at, theme, cx, cy, shake = false, children}: {
  frame: number; at: number; theme: KitTheme; cx: number; cy: number; shake?: boolean; children?: React.ReactNode;
}) {
  const e = emphasis(frame, at, {...theme, motionEmphasis: shake ? 'shake' : 'pop'});
  return <g transform={`translate(${e.dx} 0) translate(${cx} ${cy}) scale(${e.scale}) translate(${-cx} ${-cy})`}>{children}</g>;
}
/** A short decaying shake of its children from frame `at` (something wrong, a jolt). */
export function Shake({frame, at, theme, children}: {frame: number; at: number; theme: KitTheme; children?: React.ReactNode}) {
  return <Pop frame={frame} at={at} theme={theme} cx={0} cy={0} shake>{children}</Pop>;
}

/** A soft pulsing glow around its children from frame `at` (in the accent, or `color`). */
export function Glow({id, frame, at, theme, color, children}: {
  id: string; frame: number; at: number; theme: KitTheme; color?: string; children?: React.ReactNode;
}) {
  const g = frame < at ? 0 : emphasis(frame, at, {...theme, motionEmphasis: 'glow'}).glow;
  return <g id={id} filter={g > 0.01 ? `url(#${id}-glow)` : undefined}>
    {g > 0.01 && <filter id={`${id}-glow`} x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur in="SourceAlpha" stdDeviation={6 + 8 * g} result="b"/>
      <feFlood floodColor={color ?? theme.accent} floodOpacity={0.55 * g}/><feComposite in2="b" operator="in" result="c"/>
      <feMerge><feMergeNode in="c"/><feMergeNode in="SourceGraphic"/></feMerge></filter>}
    {children}
  </g>;
}

/** Two halves sliding in from opposite sides to meet at the centre line (a split-screen comparison). */
export function SplitSlide({id, frame, start, theme, left, right, gap = 40}: {
  id: string; frame: number; start: number; theme: KitTheme; left: React.ReactNode; right: React.ReactNode; gap?: number;
}) {
  const p = ease(frame, start, start + pace(theme, 22), curve(theme));
  const off = (960 + gap) * (1 - p);
  return <g id={id} opacity={frame >= start ? 1 : 0}>
    <g transform={`translate(${-off} 0)`}>{left}</g>
    <g transform={`translate(${off} 0)`}>{right}</g>
  </g>;
}

/** Font props for a heading in the theme's title type: `<text {...heading(theme)} fontSize={titleSize(theme, 64)}>`.
 * `weight` is the weight when the theme names none. */
export function heading(theme: KitTheme, weight = 700): {fontFamily: string; fontWeight: number; letterSpacing?: string} {
  return {fontFamily: theme.fontDisplay, fontWeight: theme.displayWeight ?? weight, ...(theme.tracking ? {letterSpacing: `${theme.tracking}em`} : {})};
}
/** A heading size scaled by the theme's title scale. */
export function titleSize(theme: KitTheme, size: number): number {
  return Math.round(size * (theme.titleScale ?? 1));
}
