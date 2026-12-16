import React from 'react';
import {Badge, Bar, beats, Enter, fitSize, heading, titleSize, win, type KitTheme} from './kit';

type Props = {frame: number; fps: number; width: number; height: number; theme: KitTheme; timing: {durationInFrames: number; cues: {start: number; end: number}[]}};
type Content = {title: string; unit?: string; bars: {label: string; value: number}[]; note?: string};

const content: Content = {
  "title": "同一个任务，三种做法的完成率",
  "unit": "%",
  "bars": [
    {"label": "直接提问", "value": 31},
    {"label": "加提示词", "value": 48},
    {"label": "Agent 循环", "value": 86}
  ],
  "note": "示例数据"
};

export default function Scene({frame, theme, timing}: Props) {
  const n = content.bars.length;
  const s = beats(timing.cues, timing.durationInFrames, n + 1);
  const title = win(frame, s[0].start, 14, s[0].end);
  const max = Math.max(...content.bars.map(b => Math.abs(b.value)), 1e-9);
  const top = content.bars.reduce((k, b, i) => (b.value > content.bars[k].value ? i : k), 0);
  const base = 800, room = 470, slot = 1500 / n, w = Math.min(220, slot - 90);
  const note = win(frame, s[n].start, 14, s[n].end);
  return <svg width={1920} height={1080} viewBox="0 0 1920 1080">
    <Enter id="title-in" frame={frame} start={s[0].start} end={s[0].end} theme={theme} cx={960} cy={150} box={{x: 210, y: 90, w: 1500, h: 110}}><text id="title" x={960} y={170} textAnchor="middle" fill={theme.foreground} {...heading(theme, 700)} fontSize={fitSize(content.title, 1500, titleSize(theme, 60), 36)}>{content.title}</text></Enter>
    <line x1={170} y1={base} x2={1750} y2={base} stroke={theme.rule} strokeWidth={theme.ruleWidth * 2} opacity={title}/>
    {content.bars.map((bar, i) => {
      const p = win(frame, s[i].start + (i === 0 ? 10 : 0), 24, s[i + 1].end), x = 210 + slot * i + slot / 2;
      const h = Math.max(6, (Math.abs(bar.value) / max) * room), lit = i === top;
      const decimals = Number.isInteger(bar.value) ? 0 : 1;
      return <g key={i}>
        <Bar id={`bar-${i}`} x={x} base={base} w={w} h={h} theme={theme} progress={p} lit={lit}/>
        <text id={`bar-${i}-label`} x={x} y={base + 52} textAnchor="middle" fill={lit ? theme.foreground : theme.muted} fontFamily={theme.fontBody} fontSize={fitSize(bar.label, slot - 30, 32, 20)} opacity={p > 0 ? 1 : 0}>{bar.label}</text>
        <text id={`bar-${i}-value`} x={x} y={base - h * p - 24} textAnchor="middle" fill={lit ? theme.accent : theme.foreground} fontFamily={theme.fontMono} fontSize={fitSize((bar.value).toFixed(decimals) + (content.unit ?? ''), slot - 30, 48, 24)} fontWeight={700} opacity={p}>{(bar.value * p).toFixed(decimals)}{content.unit ?? ''}</text>
      </g>;
    })}
    {content.note && <Badge id="note" x={960} y={920} text={content.note} tone="muted" fontSize={24} theme={theme} progress={note}/>}
  </svg>;
}
