import React from 'react';
import {Arrow, beats, Box, fitSize, win, wrapLines, type KitTheme} from './kit';

type Props = {frame: number; fps: number; width: number; height: number; theme: KitTheme; timing: {durationInFrames: number; cues: {start: number; end: number}[]}};
type Content = {term: string; definition: string; parts: string[]};

const content: Content = {
  "term": "Agent",
  "definition": "一个能自己决定下一步、调用工具、检查结果，直到把任务做完的程序",
  "parts": ["模型", "工具", "记忆", "循环"]
};

export default function Scene({frame, theme, timing}: Props) {
  const n = content.parts.length;
  const s = beats(timing.cues, timing.durationInFrames, n + 2);
  const term = win(frame, s[0].start, 16, s[0].end), def = win(frame, s[1].start, 16, s[1].end);
  const lines = wrapLines(content.definition, 700, 38, 3);
  const step = Math.min(170, 640 / n), top = 470 - (step * (n - 1)) / 2;
  return <svg width={1920} height={1080} viewBox="0 0 1920 1080">
    <Box id="term" x={540} y={330} w={760} h={200} theme={theme} title={content.term} titleSize={fitSize(content.term, 700, 80, 40)} lit progress={term}/>
    {lines.map((line, i) => <text key={i} id={`definition-${i}`} x={160} y={540 + i * 56} fill={theme.foreground} fontFamily={theme.fontBody} fontSize={38} opacity={def}>{line}</text>)}
    {content.parts.map((part, i) => {
      const p = win(frame, s[i + 2].start, 16, s[i + 2].end), y = top + i * step;
      return <g key={i}>
        <Arrow id={`link-${i}`} from={{x: 930, y: 330}} to={{x: 1180, y}} bend={i < n / 2 ? -20 : 20} theme={theme} progress={p}/>
        <Box id={`part-${i}`} x={1460} y={y} w={520} h={Math.min(120, step - 30)} theme={theme} title={part} titleSize={fitSize(part, 460, 44, 26)} progress={p}/>
      </g>;
    })}
  </svg>;
}
