// Shared overlay track model, validator, and keyframe evaluator used by both the live Remotion Player preview,
// the interactive 16:9 canvas gizmo, and the headless MP4 export renderer (100% WYSIWYG parity).

export type OverlayKind = 'text' | 'callout' | 'image' | 'sfx';
export type OverlayEnter = 'none' | 'fade' | 'pop' | 'slide-up';
export type CalloutShape = 'box' | 'arrow-right' | 'arrow-down' | 'badge';

export type OverlayKeyframe = {
  frame: number; // relative to overlay `from` (0..duration)
  x?: number;
  y?: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
};

export type OverlayItem = {
  id: string;
  kind: OverlayKind;
  track?: number;
  from: number;
  duration: number;
  x: number; // percentage 0..100 of 1920 width (center)
  y: number; // percentage 0..100 of 1080 height (center)
  width: number; // percentage 4..100 of 1920 width
  height?: number; // percentage 4..100 of 1080 height
  scale?: number; // 0.1..4
  rotation?: number; // -360..360 deg
  opacity?: number; // 0..1
  enter?: OverlayEnter;
  text?: string;
  color?: string;
  bg?: string;
  fontSize?: number; // 18..96 (1920x1080 reference pixels)
  shape?: CalloutShape;
  file?: string;
  sha256?: string;
  volume?: number; // 0..1 for sfx
  keyframes?: OverlayKeyframe[];
};

export type EvaluatedOverlay = {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  translateY: number; // px offset from enter animation
  base: {x: number; y: number; scale: number; rotation: number; opacity: number};
};

export const MAX_OVERLAYS = 60;
export const MAX_KEYFRAMES = 12;
export const MIN_OVERLAY_FRAMES = 6;
const ENTER_FRAMES = 12;

const KINDS: OverlayKind[] = ['text', 'callout', 'image', 'sfx'];
const ENTERS: OverlayEnter[] = ['none', 'fade', 'pop', 'slide-up'];
const SHAPES: CalloutShape[] = ['box', 'arrow-right', 'arrow-down', 'badge'];

function num(v: unknown, fallback: number, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - (1 - c) ** 3;
}

function easeInOutQuad(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 2 * c * c : 1 - ((-2 * c + 2) ** 2) / 2;
}

function interpolateProp(
  kfs: OverlayKeyframe[],
  prop: 'x' | 'y' | 'scale' | 'rotation' | 'opacity',
  localFrame: number,
  base: number,
): number {
  const pts = kfs.filter(k => typeof k[prop] === 'number');
  if (!pts.length) return base;
  if (localFrame <= pts[0].frame) return pts[0][prop] as number;
  const last = pts[pts.length - 1];
  if (localFrame >= last.frame) return last[prop] as number;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (localFrame >= a.frame && localFrame <= b.frame) {
      const span = Math.max(1, b.frame - a.frame);
      const t = easeInOutQuad((localFrame - a.frame) / span);
      return (a[prop] as number) + ((b[prop] as number) - (a[prop] as number)) * t;
    }
  }
  return base;
}

/** Evaluates an overlay's spatial transform and opacity at `localFrame` (0..item.duration-1). */
export function evaluateOverlay(item: OverlayItem, localFrame: number): EvaluatedOverlay {
  const f = Math.max(0, Math.min(Math.max(0, item.duration - 1), localFrame));
  const kfs = (item.keyframes ?? []).slice().sort((a, b) => a.frame - b.frame);
  const x = interpolateProp(kfs, 'x', f, item.x);
  const y = interpolateProp(kfs, 'y', f, item.y);
  const baseScale = interpolateProp(kfs, 'scale', f, item.scale ?? 1);
  const rotation = interpolateProp(kfs, 'rotation', f, item.rotation ?? 0);
  const baseOpacity = interpolateProp(kfs, 'opacity', f, item.opacity ?? 1);
  let scale = baseScale;
  let opacity = baseOpacity;
  let translateY = 0;

  const enter = item.enter ?? 'fade';
  if (enter !== 'none' && item.duration >= ENTER_FRAMES) {
    const inP = easeOutCubic(f / ENTER_FRAMES);
    const outRem = item.duration - 1 - f;
    const outP = outRem < 8 ? Math.max(0, outRem / 8) : 1;
    if (enter === 'fade') {
      opacity *= inP * outP;
    } else if (enter === 'pop') {
      opacity *= Math.min(1, inP * 1.4) * outP;
      scale *= 0.72 + 0.28 * inP;
    } else if (enter === 'slide-up') {
      opacity *= inP * outP;
      translateY = (1 - inP) * 34;
    }
  }

  return {x, y, scale, rotation, opacity, translateY, base: {x, y, scale: baseScale, rotation, opacity: baseOpacity}};
}

/** Validates and normalizes an overlays array for safe persistence and export. */
export function checkOverlays(value: unknown): OverlayItem[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > MAX_OVERLAYS) throw Error(`edit: overlays must be 0..${MAX_OVERLAYS}`);
  const seen = new Set<string>();
  return value.map((raw, idx) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error(`edit: overlay #${idx + 1} invalid`);
    const o = raw as Record<string, unknown>;
    const id = typeof o.id === 'string' && /^[a-zA-Z0-9_-]{2,40}$/.test(o.id) ? o.id : `ov-${idx + 1}`;
    if (seen.has(id)) throw Error(`edit: duplicate overlay id ${id}`);
    seen.add(id);
    if (typeof o.kind !== 'string' || !KINDS.includes(o.kind as OverlayKind)) throw Error(`edit: overlay ${id} kind`);
    const kind = o.kind as OverlayKind;
    const from = Math.round(num(o.from, 0, 0, 360000));
    const duration = Math.round(num(o.duration, 90, MIN_OVERLAY_FRAMES, 360000));
    const item: OverlayItem = {
      id,
      kind,
      track: Math.round(num(o.track, 0, 0, 4)),
      from,
      duration,
      x: Math.round(num(o.x, 50, 0, 100) * 10) / 10,
      y: Math.round(num(o.y, 24, 0, 100) * 10) / 10,
      width: Math.round(num(o.width, kind === 'text' ? 34 : 24, 4, 100) * 10) / 10,
      scale: Math.round(num(o.scale, 1, 0.1, 4) * 100) / 100,
      rotation: Math.round(num(o.rotation, 0, -360, 360) * 10) / 10,
      opacity: Math.round(num(o.opacity, 1, 0, 1) * 100) / 100,
      enter: typeof o.enter === 'string' && ENTERS.includes(o.enter as OverlayEnter) ? (o.enter as OverlayEnter) : 'fade',
    };
    if (typeof o.height === 'number' && Number.isFinite(o.height)) item.height = Math.round(num(o.height, 20, 4, 100) * 10) / 10;
    if (typeof o.text === 'string') item.text = o.text.slice(0, 200);
    if (typeof o.color === 'string' && o.color.length <= 40) item.color = o.color;
    if (typeof o.bg === 'string' && o.bg.length <= 60) item.bg = o.bg;
    if (typeof o.fontSize === 'number' && Number.isFinite(o.fontSize)) item.fontSize = Math.round(num(o.fontSize, 42, 18, 96));
    if (typeof o.shape === 'string' && SHAPES.includes(o.shape as CalloutShape)) item.shape = o.shape as CalloutShape;
    if (typeof o.file === 'string' && o.file.length <= 260) item.file = o.file;
    if (typeof o.sha256 === 'string' && /^[a-f0-9]{64}$/.test(o.sha256)) item.sha256 = o.sha256;
    if (typeof o.volume === 'number' && Number.isFinite(o.volume)) item.volume = Math.round(num(o.volume, 0.85, 0, 1) * 100) / 100;
    if (Array.isArray(o.keyframes) && o.keyframes.length) {
      if (o.keyframes.length > MAX_KEYFRAMES) throw Error(`edit: overlay ${id} max ${MAX_KEYFRAMES} keyframes`);
      const kfs: OverlayKeyframe[] = [];
      for (const kr of o.keyframes) {
        if (!kr || typeof kr !== 'object' || Array.isArray(kr)) continue;
        const k = kr as Record<string, unknown>;
        const kf: OverlayKeyframe = {frame: Math.round(num(k.frame, 0, 0, duration))};
        if (typeof k.x === 'number' && Number.isFinite(k.x)) kf.x = Math.round(num(k.x, item.x, 0, 100) * 10) / 10;
        if (typeof k.y === 'number' && Number.isFinite(k.y)) kf.y = Math.round(num(k.y, item.y, 0, 100) * 10) / 10;
        if (typeof k.scale === 'number' && Number.isFinite(k.scale)) kf.scale = Math.round(num(k.scale, 1, 0.1, 4) * 100) / 100;
        if (typeof k.rotation === 'number' && Number.isFinite(k.rotation)) kf.rotation = Math.round(num(k.rotation, 0, -360, 360) * 10) / 10;
        if (typeof k.opacity === 'number' && Number.isFinite(k.opacity)) kf.opacity = Math.round(num(k.opacity, 1, 0, 1) * 100) / 100;
        kfs.push(kf);
      }
      kfs.sort((a, b) => a.frame - b.frame);
      // Deduplicate identical frames (last wins)
      const dedup: OverlayKeyframe[] = [];
      for (const kf of kfs) {
        if (dedup.length && dedup[dedup.length - 1].frame === kf.frame) dedup[dedup.length - 1] = kf;
        else dedup.push(kf);
      }
      if (dedup.length) item.keyframes = dedup;
    }
    return item;
  });
}
