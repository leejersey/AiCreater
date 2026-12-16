import React from 'react';
import {beats, Check, Enter, fitSize, heading, titleSize, win, type KitTheme} from './kit';

type Props = {frame: number; fps: number; width: number; height: number; theme: KitTheme; timing: {durationInFrames: number; cues: {start: number; end: number}[]}};
type Content = {title: string; items: string[]};

const content: Content = {
  "title": "上线前检查这五件事",
  "items": [
    "任务能拆成可检查的小步",
    "每个工具都有权限边界",
    "失败时有明确的报错",
    "关键操作要人确认",
    "保留完整的运行记录"
  ]
};

export default function Scene({frame, theme, timing}: Props) {
  const n = content.items.length;
  const s = beats(timing.cues, timing.durationInFrames, n + 1);
  const title = win(frame, s[0].start, 14, s[0].end);
  const step = Math.min(118, 620 / n), top = 300 + (620 - step * n) / 2;
  const current = s.reduce((k, b, i) => (i > 0 && frame >= b.start ? i - 1 : k), -1);
  return <svg width={1920} height={1080} viewBox="0 0 1920 1080">
    <Enter id="title-in" frame={frame} start={s[0].start} end={s[0].end} theme={theme} cx={960} cy={170} box={{x: 210, y: 110, w: 1500, h: 110}}><text id="title" x={960} y={190} textAnchor="middle" fill={theme.foreground} {...heading(theme, 700)} fontSize={fitSize(content.title, 1500, titleSize(theme, 60), 36)}>{content.title}</text></Enter>
    <rect x={300} y={top - 30} width={1320} height={step * n + 40} rx={theme.radius} fill={theme.surface} fillOpacity={0.55} opacity={title}/>
    {content.items.map((item, i) => {
      const b = s[i + 1], shown = win(frame, b.start, 12, b.end), tick = win(frame, b.start + 8, 16, b.end);
      const y = top + step * i + step / 2 - 10, lit = i === current;
      return <g key={i} opacity={i <= current ? 1 : 0.35 + 0.65 * shown}>
        <g data-object id={`box-${i}`}>
          <rect data-obstacle x={380} y={y - 30} width={60} height={60} rx={Math.min(theme.radius, 12)} fill={tick > 0 ? theme.accentSoft : 'none'} stroke={tick > 0 ? theme.positive : theme.muted} strokeWidth={theme.ruleWidth * 2}/>
        </g>
        <Check id={`check-${i}`} x={410} y={y} size={40} theme={theme} progress={tick}/>
        <text id={`item-${i}`} x={490} y={y + 15} fill={lit ? theme.foreground : theme.muted} fontFamily={theme.fontDisplay} fontSize={fitSize(item, 1060, 44, 26)} fontWeight={lit ? 700 : 500}>{item}</text>
      </g>;
    })}
  </svg>;
}
