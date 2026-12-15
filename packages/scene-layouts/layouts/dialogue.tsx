import React from 'react';
import {beats, fitSize, SpeechBubble, win, wrapLines, type KitTheme} from './kit';

type Props = {frame: number; fps: number; width: number; height: number; theme: KitTheme; timing: {durationInFrames: number; cues: {start: number; end: number}[]}};
type Content = {title?: string; messages: {speaker: string; text: string; side: string}[]};

const content: Content = {
  "title": "一次典型的对话",
  "messages": [
    {"speaker": "你", "text": "帮我把这个接口的测试都修好", "side": "right"},
    {"speaker": "AI", "text": "好的，我先看看哪些测试失败了", "side": "left"},
    {"speaker": "你", "text": "怎么改了一半就停了？", "side": "right"},
    {"speaker": "AI", "text": "抱歉，我没有办法运行测试来确认", "side": "left"}
  ]
};

export default function Scene({frame, theme, timing}: Props) {
  const n = content.messages.length;
  const s = beats(timing.cues, timing.durationInFrames, n);
  const title = win(frame, s[0].start, 14, s[0].end);
  const top = content.title ? 240 : 170, step = Math.min(200, (930 - top) / n), h = step - 40;
  return <svg width={1920} height={1080} viewBox="0 0 1920 1080">
    {content.title && <text id="title" x={960} y={150} textAnchor="middle" fill={theme.foreground} fontFamily={theme.fontDisplay} fontSize={fitSize(content.title, 1500, 56, 36)} fontWeight={700} opacity={title}>{content.title}</text>}
    {content.messages.map((m, i) => {
      const right = m.side === 'right', p = win(frame, s[i].start + (i === 0 ? 8 : 0), 14, s[i].end);
      return <SpeechBubble key={i} id={`message-${i}`} x={right ? 1240 : 680} y={top + step * i + h / 2} w={1000} h={h} speaker={m.speaker}
        lines={wrapLines(m.text, 940, 28, 1)} side={right ? 'right' : 'left'} tone={right ? 'accent' : 'surface'} theme={theme} progress={p}/>;
    })}
  </svg>;
}
