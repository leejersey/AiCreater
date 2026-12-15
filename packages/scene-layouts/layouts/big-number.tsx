import React from 'react';
import {beats, ease, fitSize, Spotlight, win, wrapLines, type KitTheme} from './kit';

type Props = {frame: number; fps: number; width: number; height: number; theme: KitTheme; timing: {durationInFrames: number; cues: {start: number; end: number}[]}};
type Content = {label: string; value: number; suffix?: string; context?: string; source?: string};

const content: Content = {
  "label": "开发者每天花在调试上的时间",
  "value": 42,
  "suffix": "%",
  "context": "比写新代码的时间还多，而且大部分花在重复的问题上",
  "source": "示例数据"
};

export default function Scene({frame, theme, timing}: Props) {
  const s = beats(timing.cues, timing.durationInFrames, 3);
  const label = win(frame, s[0].start, 14, s[0].end);
  const count = ease(frame, s[0].start + 6, Math.max(s[0].start + 8, Math.min(s[0].start + 50, s[1].start)));
  const context = win(frame, s[1].start, 16, s[1].end), source = win(frame, s[2].start, 14, s[2].end);
  const decimals = Number.isInteger(content.value) ? 0 : 1;
  const shown = (content.value * count).toFixed(decimals) + (content.suffix ?? '');
  const size = fitSize(content.value.toFixed(decimals) + (content.suffix ?? ''), 1400, 240, 96);
  const lines = content.context ? wrapLines(content.context, 1400, 44, 2) : [];
  return <svg width={1920} height={1080} viewBox="0 0 1920 1080">
    <Spotlight x={960} y={440} w={1500} h={size * 1.25} theme={theme} progress={count}/>
    <text id="label" x={960} y={250} textAnchor="middle" fill={theme.muted} fontFamily={theme.fontBody} fontSize={fitSize(content.label, 1500, 52, 28)} opacity={label}>{content.label}</text>
    <text id="value" x={960} y={440 + size * 0.36} textAnchor="middle" fill={theme.accent} fontFamily={theme.fontMono} fontSize={size} fontWeight={800} opacity={count > 0 ? 1 : 0}>{shown}</text>
    {lines.map((line, i) => <text key={i} id={`context-${i}`} x={960} y={660 + i * 62} textAnchor="middle" fill={theme.foreground} fontFamily={theme.fontDisplay} fontSize={44} opacity={context}>{line}</text>)}
    {content.source && <text id="source" x={960} y={880} textAnchor="middle" fill={theme.faint} fontFamily={theme.fontBody} fontSize={26} opacity={source}>来源：{content.source}</text>}
  </svg>;
}
