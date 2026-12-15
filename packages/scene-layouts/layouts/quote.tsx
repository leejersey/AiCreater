import React from 'react';
import {Badge, beats, QuoteCard, win, wrapLines, type KitTheme} from './kit';

type Props = {frame: number; fps: number; width: number; height: number; theme: KitTheme; timing: {durationInFrames: number; cues: {start: number; end: number}[]}};
type Content = {tag?: string; quote: string; author?: string; comment?: string};

const content: Content = {
  "tag": "一句话记住",
  "quote": "Agent 不是更聪明的模型，是给模型套上了一个会检查自己的循环",
  "author": "本期结论",
  "comment": "下次它半途而废，先看循环，再看模型"
};

export default function Scene({frame, theme, timing}: Props) {
  const s = beats(timing.cues, timing.durationInFrames, 3);
  const tag = win(frame, s[0].start, 14, s[0].end), card = win(frame, s[0].start + 6, 20, s[0].end);
  const comment = win(frame, s[2].start, 14, s[2].end);
  const lines = wrapLines(content.quote, 1300, 56, 3);
  const h = 120 + lines.length * 82 + (content.author ? 50 : 0);
  return <svg width={1920} height={1080} viewBox="0 0 1920 1080">
    {content.tag && <Badge id="tag" x={960} y={200} text={content.tag} tone="accent" fontSize={32} theme={theme} progress={tag}/>}
    <QuoteCard id="quote" x={960} y={290 + h / 2} w={1480} h={h} lines={lines} author={content.author} theme={theme} progress={card} fontSize={56}/>
    {content.comment && <text id="comment" x={960} y={Math.max(820, 290 + h + 110)} textAnchor="middle" fill={theme.muted} fontFamily={theme.fontBody} fontSize={40} opacity={comment}>{content.comment}</text>}
  </svg>;
}
