import React from 'react';
import {Badge, beats, Enter, fitSize, heading, SpeechBubble, titleSize, win, wrapLines, type KitTheme} from './kit';

type Props = {frame: number; fps: number; width: number; height: number; theme: KitTheme; timing: {durationInFrames: number; cues: {start: number; end: number}[]}};
type Content = {question: string; answers: string[]; reveal?: string};

const content: Content = {
  "question": "给 AI 一个任务，它为什么做到一半就停了？",
  "answers": ["模型不够聪明？", "提示词没写好？", "任务太复杂？"],
  "reveal": "其实都不是"
};

export default function Scene({frame, theme, timing}: Props) {
  const n = content.answers.length;
  const s = beats(timing.cues, timing.durationInFrames, n + 2);
  const q = win(frame, s[0].start, 16, s[0].end);
  const lines = wrapLines(content.question, 1560, 68, 2);
  const w = n === 2 ? 620 : 500, gap = 60, left = 960 - ((n * w + (n - 1) * gap) / 2) + w / 2;
  const reveal = win(frame, s[n + 1].start, 14, s[n + 1].end);
  return <svg width={1920} height={1080} viewBox="0 0 1920 1080">
    <g id="mark" opacity={q}>{[0, 1].map(k => <circle key={k} cx={960} cy={250} r={220 + k * 90} fill="none" stroke={theme.accent} strokeOpacity={0.18 - k * 0.08} strokeWidth={theme.ruleWidth * 3}/>)}</g>
    <Enter id="question-in" frame={frame} start={s[0].start} end={s[0].end} theme={theme} cx={960} cy={240} box={{x: 180, y: 150, w: 1560, h: 200}}>
      {lines.map((line, i) => <text key={i} id={`question-${i}`} x={960} y={(lines.length > 1 ? 220 : 260) + i * 90} textAnchor="middle" fill={theme.foreground} {...heading(theme, 700)} fontSize={fitSize(line, 1560, titleSize(theme, 68), 48)}>{line}</text>)}
    </Enter>
    {content.answers.map((answer, i) => {
      const p = win(frame, s[i + 1].start, 14, s[i + 1].end);
      return <SpeechBubble key={i} id={`answer-${i}`} x={left + i * (w + gap)} y={590} w={w} h={150} lines={wrapLines(answer, w - 60, 30, 2)} side={i % 2 ? 'right' : 'left'} tone="surface" theme={theme} progress={p}/>;
    })}
    {content.reveal && <Badge id="reveal" x={960} y={850} text={content.reveal} tone="accent" fontSize={44} theme={theme} progress={reveal}/>}
  </svg>;
}
