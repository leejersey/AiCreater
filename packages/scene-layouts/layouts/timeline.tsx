import React from 'react';
import {beats, Enter, fitSize, heading, Timeline, titleSize, win, wrapLines, type KitTheme} from './kit';

type Props = {frame: number; fps: number; width: number; height: number; theme: KitTheme; timing: {durationInFrames: number; cues: {start: number; end: number}[]}};
type Content = {title: string; events: {label: string; note?: string}[]; takeaway?: string};

const content: Content = {
  "title": "AI 编程工具的四年",
  "events": [
    {"label": "2021", "note": "代码补全"},
    {"label": "2023", "note": "对话写代码"},
    {"label": "2024", "note": "能改整个项目"},
    {"label": "2025", "note": "自己跑测试修 bug"}
  ],
  "takeaway": "每一步都是把更多的循环交给 AI"
};

export default function Scene({frame, theme, timing}: Props) {
  const n = content.events.length;
  const s = beats(timing.cues, timing.durationInFrames, n + (content.takeaway ? 2 : 1));
  const title = win(frame, s[0].start, 14, s[0].end);
  // Node i of the kit timeline is fully shown once progress reaches 0.3 + 0.7·i/(n-1): step progress up beat by beat.
  const target = (i: number) => (n > 1 ? 0.3 + (0.7 * i) / (n - 1) : 1);
  let progress = 0, active = -1;
  for (let i = 0; i < n; i++) {
    const b = s[i + 1], t = win(frame, b.start, 20, b.end);
    if (t > 0) { progress = (i ? target(i - 1) : 0) + (target(i) - (i ? target(i - 1) : 0)) * t; active = i; }
  }
  // The current event's line fades out completely before the takeaway takes its place.
  const out = content.takeaway ? win(frame, s[n + 1].start, 8, s[n + 1].end) : 0;
  const take = content.takeaway ? win(frame, s[n + 1].start + 10, 16, s[n + 1].end) : 0;
  const steps = content.events.map(e => ({label: e.label, note: e.note}));
  const takeLines = content.takeaway ? wrapLines(content.takeaway, 1400, 44, 2) : [];
  const current = active >= 0 ? content.events[active] : undefined;
  return <svg width={1920} height={1080} viewBox="0 0 1920 1080">
    <Enter id="title-in" frame={frame} start={s[0].start} end={s[0].end} theme={theme} cx={960} cy={180} box={{x: 210, y: 120, w: 1500, h: 110}}><text id="title" x={960} y={200} textAnchor="middle" fill={theme.foreground} {...heading(theme, 700)} fontSize={fitSize(content.title, 1500, titleSize(theme, 60), 36)}>{content.title}</text></Enter>
    <rect x={160} y={360} width={1600} height={260} rx={theme.radius} fill={theme.surface} fillOpacity={0.6} opacity={title}/>
    <Timeline id="timeline" x={260} y={500} length={1400} steps={steps} activeIndex={active} theme={theme} progress={progress}/>
    {current && <text id="current" x={960} y={760} textAnchor="middle" fill={theme.accent} fontFamily={theme.fontDisplay} fontSize={fitSize(current.label + (current.note ? '  ' + current.note : ''), 1500, 56, 32)} fontWeight={700} opacity={1 - out}>{current.label}{current.note ? '  ' + current.note : ''}</text>}
    {takeLines.map((line, i) => <text key={i} id={`takeaway-${i}`} x={960} y={740 + i * 62} textAnchor="middle" fill={theme.foreground} fontFamily={theme.fontDisplay} fontSize={44} fontWeight={600} opacity={take}>{line}</text>)}
  </svg>;
}
