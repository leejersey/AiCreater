import React from 'react';
import {beats, Enter, fitSize, heading, MetricCard, titleSize, win, wrapLines, type KitTheme} from './kit';

type Props = {frame: number; fps: number; width: number; height: number; theme: KitTheme; timing: {durationInFrames: number; cues: {start: number; end: number}[]}};
type Content = {title: string; metrics: {label: string; value: number; suffix?: string; delta?: string}[]; note?: string};

const content: Content = {
  "title": "接入 Agent 之后的一个月",
  "metrics": [
    {"label": "每周交付功能", "value": 12, "suffix": "个", "delta": "+50%"},
    {"label": "平均修复时间", "value": 3.5, "suffix": "小时", "delta": "-40%"},
    {"label": "回归缺陷", "value": 2, "suffix": "个", "delta": "持平"}
  ],
  "note": "示例数据：一个 5 人团队的记录"
};

export default function Scene({frame, theme, timing}: Props) {
  const n = content.metrics.length;
  const s = beats(timing.cues, timing.durationInFrames, n + 1);
  const gap = 60, w = Math.min(520, (1600 - gap * (n - 1)) / n), h = 340, x0 = 960 - ((n - 1) * (w + gap)) / 2;
  const note = win(frame, s[n].start, 14, s[n].end);
  const noteLines = content.note ? wrapLines(content.note, 1400, 34, 2) : [];
  return <svg width={1920} height={1080} viewBox="0 0 1920 1080">
    <Enter id="title-in" frame={frame} start={s[0].start} end={s[0].end} theme={theme} cx={960} cy={180} box={{x: 210, y: 120, w: 1500, h: 110}}><text id="title" x={960} y={200} textAnchor="middle" fill={theme.foreground} {...heading(theme, 700)} fontSize={fitSize(content.title, 1500, titleSize(theme, 60), 36)}>{content.title}</text></Enter>
    {content.metrics.map((m, i) => {
      const p = win(frame, s[i].start + (i === 0 ? 8 : 0), 30, s[i + 1].end);
      const tone = m.delta?.startsWith('-') ? 'negative' : m.delta?.startsWith('+') ? 'positive' : 'accent';
      return <MetricCard key={i} id={`metric-${i}`} x={x0 + i * (w + gap)} y={520} w={w} h={h} label={m.label} value={m.value} suffix={m.suffix ?? ''} delta={m.delta} deltaTone={tone} theme={theme} progress={p}/>;
    })}
    {noteLines.map((line, i) => <text key={i} id={`note-${i}`} x={960} y={820 + i * 48} textAnchor="middle" fill={theme.muted} fontFamily={theme.fontBody} fontSize={34} opacity={note}>{line}</text>)}
  </svg>;
}
