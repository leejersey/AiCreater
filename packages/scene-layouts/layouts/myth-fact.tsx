import React from 'react';
import {Badge, beats, Check, Cross, fitSize, Strike, textWidth, win, type KitTheme} from './kit';

type Props = {frame: number; fps: number; width: number; height: number; theme: KitTheme; timing: {durationInFrames: number; cues: {start: number; end: number}[]}};
type Content = {title?: string; pairs: {myth: string; fact: string}[]};

const content: Content = {
  "title": "关于 Agent 的三个误区",
  "pairs": [
    {"myth": "模型越大越会干活", "fact": "会干活靠的是循环和工具"},
    {"myth": "提示词写长一点就行", "fact": "关键是让它能检查结果"},
    {"myth": "全自动最好", "fact": "关键步骤留给人确认"}
  ]
};

export default function Scene({frame, theme, timing}: Props) {
  const n = content.pairs.length;
  const s = beats(timing.cues, timing.durationInFrames, n * 2 + 1);
  const title = win(frame, s[0].start, 14, s[0].end);
  // Rows are centred in the space under the title; fewer pairs get taller cards and larger text.
  const area = content.title ? 250 : 190, span = 920 - area, rowH = Math.min(n === 1 ? 300 : 230, span / n), cardH = Math.min(n === 1 ? 220 : 170, rowH - 36);
  const top = area + (span - rowH * n) / 2, big = n === 1 ? 52 : 40;
  return <svg width={1920} height={1080} viewBox="0 0 1920 1080">
    {content.title && <text id="title" x={960} y={150} textAnchor="middle" fill={theme.foreground} fontFamily={theme.fontDisplay} fontSize={fitSize(content.title, 1500, 60, 36)} fontWeight={700} opacity={title}>{content.title}</text>}
    {content.pairs.map((pair, i) => {
      const y = top + rowH * i + rowH / 2;
      const myth = win(frame, s[i * 2].start + (i === 0 ? 8 : 0), 14, s[i * 2].end), fix = s[i * 2 + 1];
      const strike = win(frame, fix.start, 16, fix.end), fact = win(frame, fix.start + 8, 16, fix.end);
      const mythSize = fitSize(pair.myth, 640, big, 24), factSize = fitSize(pair.fact, 640, big, 24);
      const mythWidth = textWidth(pair.myth, mythSize);
      return <g key={i}>
        <g data-object id={`myth-${i}`} opacity={myth}>
          <rect data-obstacle x={120} y={y - cardH / 2} width={800} height={cardH} rx={theme.radius} fill={theme.surface} stroke={theme.negative} strokeOpacity={0.6} strokeWidth={theme.ruleWidth * 1.5}/>
          <text id={`myth-${i}-text`} x={170} y={y + mythSize * 0.35} fill={theme.foreground} fillOpacity={1 - 0.45 * strike} fontFamily={theme.fontDisplay} fontSize={mythSize} fontWeight={600}>{pair.myth}</text>
        </g>
        <Badge id={`myth-${i}-tag`} x={200} y={y - cardH / 2} text="误区" tone="negative" fontSize={22} theme={theme} progress={myth}/>
        <Strike id={`myth-${i}-strike`} x1={160} x2={180 + mythWidth} y={y} theme={theme} progress={strike}/>
        <Cross id={`myth-${i}-cross`} x={860} y={y} size={44} theme={theme} progress={strike}/>
        <g data-object id={`fact-${i}`} opacity={fact} transform={`translate(${30 * (1 - fact)} 0)`}>
          <rect data-obstacle x={1000} y={y - cardH / 2} width={800} height={cardH} rx={theme.radius} fill={theme.accentSoft} stroke={theme.positive} strokeWidth={theme.ruleWidth * 2}/>
          <text id={`fact-${i}-text`} x={1050} y={y + factSize * 0.35} fill={theme.foreground} fontFamily={theme.fontDisplay} fontSize={factSize} fontWeight={700}>{pair.fact}</text>
        </g>
        <Badge id={`fact-${i}-tag`} x={1080} y={y - cardH / 2} text="事实" tone="positive" fontSize={22} theme={theme} progress={fact}/>
        <Check id={`fact-${i}-check`} x={1740} y={y} size={44} theme={theme} progress={fact}/>
      </g>;
    })}
  </svg>;
}
