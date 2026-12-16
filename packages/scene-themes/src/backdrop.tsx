// The stage behind every scene and the way one chapter hands over to the next, drawn by the hosts (the export and the
// live preview), never by scenes. Pure functions of the frame: the same frame always draws the same picture. Browser-safe
// (no node imports), so the web page uses the same code as the renderer.
import React from 'react';
import type {ThemeBackground,ThemeMotion} from './index';

const CAPTION_TOP = 980; // textures stay above the caption area (scan lines cover the whole screen, like a monitor)
const area = (height = CAPTION_TOP): React.CSSProperties => ({position: 'absolute', left: 0, top: 0, width: 1920, height, pointerEvents: 'none'});

/** Alpha-scaled color: '#rrggbb' or '#rrggbbaa' times k, as #rrggbbaa. */
export function fade(color: string, k: number): string {
  const alpha = color.length === 9 ? parseInt(color.slice(7, 9), 16) / 255 : 1;
  return color.slice(0, 7) + Math.round(Math.max(0, Math.min(1, alpha * k)) * 255).toString(16).padStart(2, '0');
}

/** Whether this background draws over the scene (scan lines) rather than under it. */
export function backdropOver(background: ThemeBackground): boolean {
  return background.kind === 'scanlines';
}

/** The theme's stage texture at `frame`. `rule` and `accent` are the theme colors used when the background names none.
 * v1 textures (grid, grain, scanlines at intensity 1, no colors, no drift) draw exactly as they did before v2. */
export function ThemeBackdrop({background, rule, accent, frame = 0, id = 'theme'}: {
  background: ThemeBackground; rule: string; accent: string; frame?: number; id?: string;
}) {
  const {kind, colors, intensity, drift} = background;
  const t = drift ? frame : 0;
  if (kind === 'solid') return null;
  if (kind === 'grid') {
    const color = colors[0] ?? rule, shift = (t * 0.4) % 64;
    return <div style={{...area(), opacity: 0.5 * intensity, backgroundImage: `linear-gradient(${color} 1px, transparent 1px),linear-gradient(90deg, ${color} 1px, transparent 1px)`,
      backgroundSize: '64px 64px', ...(drift ? {backgroundPosition: `${shift}px ${shift}px`} : {})}}/>;
  }
  if (kind === 'dots') {
    const color = colors[0] ?? rule, shift = (t * 0.3) % 40;
    return <div style={{...area(), opacity: 0.6 * intensity, backgroundImage: `radial-gradient(${color} 1.6px, transparent 1.8px)`, backgroundSize: '40px 40px',
      backgroundPosition: `${shift}px ${shift / 2}px`}}/>;
  }
  if (kind === 'scanlines') {
    return <div style={{...area(1080), opacity: 0.35 * intensity, backgroundImage: 'repeating-linear-gradient(0deg, rgba(0,0,0,0.55) 0px, rgba(0,0,0,0.55) 1px, transparent 1px, transparent 4px)',
      ...(drift ? {backgroundPosition: `0 ${(t * 0.5) % 4}px`} : {})}}/>;
  }
  if (kind === 'gradient') {
    const angle = 135 + (drift ? 12 * Math.sin(t / 90) : 0);
    return <div style={{...area(1080), backgroundImage: `linear-gradient(${angle.toFixed(2)}deg, ${colors.join(', ')})`}}/>;
  }
  if (kind === 'glow') {
    // Soft light spots at fixed places, drifting slowly on small circles when `drift` is set.
    const spots = [[22, 28], [78, 68], [62, 16]];
    const layers = colors.map((color, i) => {
      const [x, y] = spots[i], dx = drift ? 6 * Math.sin(t / 80 + i * 2.1) : 0, dy = drift ? 5 * Math.cos(t / 95 + i * 1.7) : 0;
      return `radial-gradient(circle at ${(x + dx).toFixed(2)}% ${(y + dy).toFixed(2)}%, ${fade(color, intensity)} 0%, transparent 46%)`;
    });
    return <div style={{...area(1080), backgroundImage: layers.join(',')}}/>;
  }
  if (kind === 'paper') {
    const tint = colors[0];
    return <svg style={area()} width={1920} height={CAPTION_TOP}>
      <filter id={`${id}-paper`}><feTurbulence type="fractalNoise" baseFrequency="0.035 0.6" numOctaves={3} seed={11} stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter>
      <radialGradient id={`${id}-vignette`} cx="50%" cy="45%" r="75%"><stop offset="60%" stopColor="#000000" stopOpacity={0}/><stop offset="100%" stopColor="#000000" stopOpacity={0.18 * intensity}/></radialGradient>
      {tint && <rect width="100%" height="100%" fill={fade(tint, 0.5 * intensity)}/>}
      <rect width="100%" height="100%" filter={`url(#${id}-paper)`} opacity={0.09 * intensity}/>
      <rect width="100%" height="100%" fill={`url(#${id}-vignette)`}/>
    </svg>;
  }
  // grain
  return <svg style={area()} width={1920} height={CAPTION_TOP}><filter id={`${id}-grain`}><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={2} seed={drift ? 7 + (Math.floor(t / 3) % 5) : 7} stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter><rect width="100%" height="100%" filter={`url(#${id}-grain)`} opacity={0.07 * intensity}/></svg>;
}

/** The frames a chapter handover lasts. */
export const HANDOVER = 18;

/** How the previous chapter's last frame leaves while the next chapter builds up underneath, at progress p (0→1).
 * `crossfade` is the original fade; the others move or cut the outgoing picture. */
export function handoverStyle(kind: ThemeMotion['transition'], p: number): React.CSSProperties {
  const k = Math.max(0, Math.min(1, p));
  if (kind === 'slide') return {transform: `translateX(${(-1920 * k).toFixed(1)}px)`, opacity: 1 - 0.3 * k};
  if (kind === 'wipe') return {clipPath: `inset(0 0 0 ${(k * 100).toFixed(2)}%)`};
  if (kind === 'zoom') return {transform: `scale(${(1 + 0.12 * k).toFixed(4)})`, transformOrigin: '50% 45%', opacity: 1 - k};
  return {opacity: 1 - k};
}
