import React from 'react';
import {Arrow, Badge, beats, card, Enter, enter, fitSize, heading, titleSize, win, wrapLines, type KitTheme} from './kit';

type Props = {frame: number; fps: number; width: number; height: number; theme: KitTheme; timing: {durationInFrames: number; cues: {start: number; end: number}[]}};
type Content = {title: string; nodes: {label: string; note?: string}[]; loop?: string};

const content: Content = {
  "title": "Agent 的一轮循环",
  "nodes": [
    {"label": "看目标", "note": "读任务和上下文"},
    {"label": "想下一步", "note": "选一个工具"},
    {"label": "动手", "note": "改文件、跑命令"},
    {"label": "看结果", "note": "对不对？"}
  ],
  "loop": "没做完就回到第一步"
};

export default function Scene({frame, theme, timing}: Props) {
  const n = content.nodes.length;
  const s = beats(timing.cues, timing.durationInFrames, n + (content.loop ? 1 : 0));
  const gap = 110, w = (1640 - gap * (n - 1)) / n, h = 230, y = 470, x0 = 140 + w / 2;
  const active = s.reduce((k, b, i) => (i < n && frame >= b.start ? i : k), 0);
  const loop = content.loop ? win(frame, s[n].start, 30, s[n].end) : 0;
  const first = x0, last = x0 + (n - 1) * (w + gap);
  return <svg width={1920} height={1080} viewBox="0 0 1920 1080">
    <Enter id="title-in" frame={frame} start={s[0].start} end={s[0].end} theme={theme} cx={960} cy={160} box={{x: 210, y: 100, w: 1500, h: 110}}><text id="title" x={960} y={180} textAnchor="middle" fill={theme.foreground} {...heading(theme, 700)} fontSize={fitSize(content.title, 1500, titleSize(theme, 60), 36)}>{content.title}</text></Enter>
    {content.nodes.map((node, i) => {
      const b = s[i], p = win(frame, b.start + (i === 0 ? 8 : 0), 16, b.end), x = x0 + i * (w + gap), lit = i === active && loop === 0;
      const e = enter(frame, b.start + (i === 0 ? 8 : 0), theme, b.end);
      const note = node.note ? wrapLines(node.note, w - 40, 28, 2) : [];
      return <g key={i}>
        <g data-object id={`node-${i}`} opacity={e.opacity} transform={`translate(${x + e.dx} ${y + e.dy * 0.8}) scale(${e.scale})`} filter={e.blur > 0.05 ? `url(#node-${i}-blur)` : undefined}>
          {e.blur > 0.05 && <filter id={`node-${i}-blur`} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation={e.blur}/></filter>}
          <rect data-obstacle x={-w / 2} y={-h / 2} width={w} height={h} rx={theme.radius} {...card(theme, lit)}/>
          <text id={`node-${i}-label`} x={0} y={note.length ? -20 : 16} textAnchor="middle" fill={lit ? theme.accent : theme.foreground} {...heading(theme, 700)} fontSize={fitSize(node.label, w - 40, 46, 26)}>{node.label}</text>
          {note.map((line, k) => <text key={k} id={`node-${i}-note-${k}`} x={0} y={36 + k * 38} textAnchor="middle" fill={theme.muted} fontFamily={theme.fontBody} fontSize={28}>{line}</text>)}
        </g>
        {i > 0 && <Arrow id={`arrow-${i}`} from={{x: x - w / 2 - gap + 12, y}} to={{x: x - w / 2 - 12, y}} theme={theme} progress={p}/>}
      </g>;
    })}
    {content.loop && <g>
      <Arrow id="loop" from={{x: last, y: y + h / 2 + 14}} to={{x: first, y: y + h / 2 + 14}} bend={-150} dashed theme={theme} color={theme.accent} progress={loop}/>
      <Badge id="loop-label" x={960} y={860} text={content.loop} tone="accent" fontSize={34} theme={theme} progress={loop}/>
    </g>}
  </svg>;
}
