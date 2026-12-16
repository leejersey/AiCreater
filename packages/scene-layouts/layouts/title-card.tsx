import React from 'react';
import {beats, Enter, fitSize, heading, textWidth, titleSize, win, type KitTheme} from './kit';

type Props = {frame: number; fps: number; width: number; height: number; theme: KitTheme; timing: {durationInFrames: number; cues: {start: number; end: number}[]}};
type Content = {index?: string; kicker?: string; title: string; subtitle?: string};

const content: Content = {
  "index": "01",
  "kicker": "第一部分",
  "title": "为什么 Agent 总是半途而废",
  "subtitle": "从一次失败的自动化任务说起"
};

export default function Scene({frame, theme, timing}: Props) {
  const s = beats(timing.cues, timing.durationInFrames, 3);
  const enter = win(frame, s[0].start, 16, s[0].end), title = win(frame, s[0].start + 6, 18, s[0].end);
  const sub = win(frame, s[1].start, 16, s[1].end), rule = win(frame, s[2].start, 24, s[2].end);
  const index = content.index ?? '';
  const size = fitSize(content.title, 1120, titleSize(theme, 96), 48);
  return <svg width={1920} height={1080} viewBox="0 0 1920 1080">
    {index
      ? <text id="index" x={150} y={640} fill={theme.accent} fillOpacity={0.22} fontFamily={theme.fontDisplay} fontSize={fitSize(index, 400, 300, 160)} fontWeight={800} opacity={enter}>{index}</text>
      : <g id="rings" opacity={enter * 0.5}>{[0, 1, 2].map(k => <circle key={k} cx={340} cy={520} r={90 + k * 70} fill="none" stroke={theme.accent} strokeWidth={theme.ruleWidth * 2} strokeOpacity={0.6 - k * 0.18}/>)}</g>}
    <rect id="bar" x={610} y={320 + 40 * (1 - enter)} width={10} height={380} rx={5} fill={theme.accent} opacity={enter}/>
    {content.kicker && <text id="kicker" x={680} y={385} fill={theme.accent} {...heading(theme, 600)} fontSize={fitSize(content.kicker, 1120, 40, 24)} opacity={enter}>{content.kicker}</text>}
    <Enter id="title-in" frame={frame} start={s[0].start + 6} end={s[0].end} theme={theme} cx={680 + textWidth(content.title, size) / 2} cy={480} box={{x: 680, y: 505 - size, w: textWidth(content.title, size), h: size * 1.3}}>
      <text id="title" x={680} y={505} fill={theme.foreground} {...heading(theme, 800)} fontSize={size}>{content.title}</text>
    </Enter>
    {content.subtitle && <text id="subtitle" x={680} y={600} fill={theme.muted} fontFamily={theme.fontBody} fontSize={fitSize(content.subtitle, 1120, 44, 26)} opacity={sub}>{content.subtitle}</text>}
    <line id="underline" x1={680} y1={660} x2={680 + 600 * rule} y2={660} stroke={theme.accent} strokeWidth={theme.ruleWidth * 3} strokeLinecap="round" opacity={rule > 0 ? 1 : 0}/>
  </svg>;
}
