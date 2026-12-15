import React from 'react';
import {Arrow, beats, fitSize, win, wrapLines, type KitTheme} from './kit';

type Props = {frame: number; fps: number; width: number; height: number; theme: KitTheme; timing: {durationInFrames: number; cues: {start: number; end: number}[]}};
type Content = {title: string; steps: {label: string; note?: string}[]};

const content: Content = {
  "title": "让 Agent 稳定完成任务的四步",
  "steps": [
    {"label": "拆任务", "note": "大目标拆成能检查的小步"},
    {"label": "给工具", "note": "能读文件、能跑命令"},
    {"label": "做检查", "note": "每一步都验证结果"},
    {"label": "留确认", "note": "关键操作先问人"}
  ]
};

export default function Scene({frame, theme, timing}: Props) {
  const n = content.steps.length;
  const s = beats(timing.cues, timing.durationInFrames, n + 1);
  const title = win(frame, s[0].start, 14, s[0].end);
  const gap = 70, w = (1680 - gap * (n - 1)) / n, h = 340, y = 560;
  const x0 = 120 + w / 2;
  const active = s.reduce((k, b, i) => (i > 0 && frame >= b.start ? i - 1 : k), -1);
  return <svg width={1920} height={1080} viewBox="0 0 1920 1080">
    <text id="title" x={960} y={220} textAnchor="middle" fill={theme.foreground} fontFamily={theme.fontDisplay} fontSize={fitSize(content.title, 1500, 60, 36)} fontWeight={700} opacity={title}>{content.title}</text>
    {content.steps.map((step, i) => {
      const b = s[i + 1], p = win(frame, b.start, 16, b.end), x = x0 + i * (w + gap), lit = i === active;
      const labelSize = fitSize(step.label, w - 48, 44, 24);
      const note = step.note ? wrapLines(step.note, w - 48, 28, 2) : [];
      return <g key={i}>
        <g data-object id={`step-${i}`} opacity={p} transform={`translate(${x} ${y + 30 * (1 - p)})`}>
          <rect data-obstacle x={-w / 2} y={-h / 2} width={w} height={h} rx={theme.radius} fill={lit ? theme.accentSoft : theme.surface} stroke={lit ? theme.accent : theme.rule} strokeWidth={theme.ruleWidth * (lit ? 2 : 1)}/>
          <circle cx={0} cy={-h / 2 + 70} r={36} fill={lit ? theme.accent : theme.surface2} stroke={theme.accent} strokeWidth={theme.ruleWidth * 2}/>
          <text id={`step-${i}-number`} x={0} y={-h / 2 + 84} textAnchor="middle" fill={lit ? theme.background : theme.accent} fontFamily={theme.fontMono} fontSize={38} fontWeight={700}>{i + 1}</text>
          <text id={`step-${i}-label`} x={0} y={-h / 2 + 175} textAnchor="middle" fill={theme.foreground} fontFamily={theme.fontDisplay} fontSize={labelSize} fontWeight={700}>{step.label}</text>
          {note.map((line, k) => <text key={k} id={`step-${i}-note-${k}`} x={0} y={-h / 2 + 235 + k * 40} textAnchor="middle" fill={theme.muted} fontFamily={theme.fontBody} fontSize={28}>{line}</text>)}
        </g>
        {i > 0 && <Arrow id={`arrow-${i}`} from={{x: x - w / 2 - gap + 10, y}} to={{x: x - w / 2 - 10, y}} theme={theme} progress={p}/>}
      </g>;
    })}
  </svg>;
}
