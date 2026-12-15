import React from 'react';
import {beats, fitSize, win, wrapLines, type KitTheme} from './kit';

type Props = {frame: number; fps: number; width: number; height: number; theme: KitTheme; timing: {durationInFrames: number; cues: {start: number; end: number}[]}};
type Content = {title: string; points: {head: string; text?: string}[]};

const content: Content = {
  "title": "这期讲了什么",
  "points": [
    {"head": "循环比模型重要", "text": "能检查、能重试，才会把事做完"},
    {"head": "工具决定上限", "text": "它能做的事，取决于你给它什么工具"},
    {"head": "人要守住关口", "text": "删除、付款、上线这类操作先确认"}
  ]
};

export default function Scene({frame, theme, timing}: Props) {
  const n = content.points.length;
  const s = beats(timing.cues, timing.durationInFrames, n + 1);
  const title = win(frame, s[0].start, 14, s[0].end);
  // One row for up to three points, a 2×2 grid for four.
  const cols = n === 4 ? 2 : n, rows = n === 4 ? 2 : 1, gap = 50;
  const w = (1640 - gap * (cols - 1)) / cols;
  // Cards as tall as their text needs (number, heading, up to 3 lines), centred under the title.
  const lines = Math.max(0, ...content.points.map(p => (p.text ? wrapLines(p.text, w - 80, 30, rows === 1 ? 3 : 2).length : 0)));
  const h = (rows === 1 ? 230 : 190) + lines * 44, top = 270 + (660 - (rows * h + (rows - 1) * 40)) / 2;
  return <svg width={1920} height={1080} viewBox="0 0 1920 1080">
    <text id="title" x={960} y={190} textAnchor="middle" fill={theme.foreground} fontFamily={theme.fontDisplay} fontSize={fitSize(content.title, 1500, 60, 36)} fontWeight={700} opacity={title}>{content.title}</text>
    {content.points.map((pt, i) => {
      const b = s[i + 1], p = win(frame, b.start, 16, b.end);
      const col = i % cols, row = Math.floor(i / cols), x = 140 + col * (w + gap), y = top + row * (h + 40);
      const text = pt.text ? wrapLines(pt.text, w - 80, 30, rows === 1 ? 3 : 2) : [];
      return <g key={i} data-object id={`point-${i}`} opacity={p} transform={`translate(0 ${24 * (1 - p)})`}>
        <rect data-obstacle x={x} y={y} width={w} height={h} rx={theme.radius} fill={theme.surface} stroke={theme.rule} strokeWidth={theme.ruleWidth}/>
        <rect x={x} y={y} width={w} height={8} rx={4} fill={theme.accent}/>
        <text id={`point-${i}-number`} x={x + 40} y={y + 90} fill={theme.accent} fontFamily={theme.fontMono} fontSize={52} fontWeight={800}>{String(i + 1).padStart(2, '0')}</text>
        <text id={`point-${i}-head`} x={x + 40} y={y + (rows === 1 ? 180 : 160)} fill={theme.foreground} fontFamily={theme.fontDisplay} fontSize={fitSize(pt.head, w - 80, 42, 26)} fontWeight={700}>{pt.head}</text>
        {text.map((line, k) => <text key={k} id={`point-${i}-text-${k}`} x={x + 40} y={y + (rows === 1 ? 250 : 215) + k * 44} fill={theme.muted} fontFamily={theme.fontBody} fontSize={30}>{line}</text>)}
      </g>;
    })}
  </svg>;
}
