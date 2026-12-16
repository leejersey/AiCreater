import React from 'react';
import {Badge, beats, Enter, fitSize, heading, titleSize, win, wrapLines, type KitTheme} from './kit';

type Props = {frame: number; fps: number; width: number; height: number; theme: KitTheme; timing: {durationInFrames: number; cues: {start: number; end: number}[]}};
type Content = {headline: string; detail?: string; action: string; tags?: string[]};

const content: Content = {
  "headline": "下次让它自己检查一遍",
  "detail": "把这期的五项清单存下来，给你的 Agent 加上第一个检查步骤",
  "action": "收藏 · 关注，下期讲工具权限",
  "tags": ["Agent", "AI 编程", "效率"]
};

export default function Scene({frame, theme, timing}: Props) {
  const s = beats(timing.cues, timing.durationInFrames, 3);
  const head = win(frame, s[0].start, 16, s[0].end), detail = win(frame, s[1].start, 14, s[1].end), action = win(frame, s[2].start, 16, s[2].end);
  const detailLines = content.detail ? wrapLines(content.detail, 1400, 40, 2) : [];
  const tags = content.tags ?? [];
  const pulse = 1 + 0.03 * Math.sin(frame / 9) * action;
  return <svg width={1920} height={1080} viewBox="0 0 1920 1080">
    <g opacity={head * 0.5}>{[0, 1, 2].map(k => <circle key={k} cx={960} cy={420} r={260 + k * 110} fill="none" stroke={theme.accent} strokeOpacity={0.35 - k * 0.1} strokeWidth={theme.ruleWidth * 2}/>)}</g>
    <Enter id="headline-in" frame={frame} start={s[0].start} end={s[0].end} theme={theme} cx={960} cy={300} box={{x: 210, y: 220, w: 1500, h: 140}}>
      <text id="headline" x={960} y={330} textAnchor="middle" fill={theme.foreground} {...heading(theme, 800)} fontSize={fitSize(content.headline, 1500, titleSize(theme, 96), 48)}>{content.headline}</text>
    </Enter>
    {detailLines.map((line, i) => <text key={i} id={`detail-${i}`} x={960} y={450 + i * 58} textAnchor="middle" fill={theme.muted} fontFamily={theme.fontBody} fontSize={40} opacity={detail}>{line}</text>)}
    <g transform={`translate(960 650) scale(${pulse}) translate(-960 -650)`}>
      <Badge id="action" x={960} y={650} text={content.action} tone="accent" fontSize={46} theme={theme} progress={action}/>
    </g>
    {tags.map((tag, i) => <Badge key={i} id={`tag-${i}`} x={960 + (i - (tags.length - 1) / 2) * 300} y={820} text={'#' + tag} tone="muted" fontSize={26} theme={theme} progress={action}/>)}
  </svg>;
}
