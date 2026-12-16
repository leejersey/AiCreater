import React from 'react';
import {Badge, beats, CompareCard, ease, Enter, fitSize, heading, titleSize, win, type KitTheme} from './kit';

type Props = {frame: number; fps: number; width: number; height: number; theme: KitTheme; timing: {durationInFrames: number; cues: {start: number; end: number}[]}};
type Content = {headline?: string; left_title: string; left_items: string[]; right_title: string; right_items: string[]; verdict?: string};

const content: Content = {
  "headline": "两种让 AI 干活的方式",
  "left_title": "一问一答",
  "left_items": ["每一步都要人来推", "出错了自己不知道", "上下文越聊越乱"],
  "right_title": "Agent 循环",
  "right_items": ["自己规划下一步", "调用工具检查结果", "失败了会重试"],
  "verdict": "差别不在模型，在循环"
};

export default function Scene({frame, theme, timing}: Props) {
  const s = beats(timing.cues, timing.durationInFrames, 3);
  // The card's items appear one after another as its progress grows: spread it over the first two beats.
  const card = ease(frame, s[0].start + 4, Math.max(s[0].start + 6, Math.round((s[1].start + s[1].end) / 2)));
  const verdict = win(frame, s[2].start, 14, s[2].end);
  const rows = Math.max(content.left_items.length, content.right_items.length);
  const h = 150 + rows * 70, top = content.headline ? 250 : 220;
  return <svg width={1920} height={1080} viewBox="0 0 1920 1080">
    {content.headline && <Enter id="headline-in" frame={frame} start={s[0].start} end={s[0].end} theme={theme} cx={960} cy={150} box={{x: 210, y: 90, w: 1500, h: 110}}><text id="headline" x={960} y={170} textAnchor="middle" fill={theme.foreground} {...heading(theme, 700)} fontSize={fitSize(content.headline, 1500, titleSize(theme, 60), 36)}>{content.headline}</text></Enter>}
    <CompareCard id="compare" x={960} y={top + h / 2} w={1520} h={h} leftTitle={content.left_title} leftItems={content.left_items}
      rightTitle={content.right_title} rightItems={content.right_items} leftTone="negative" rightTone="positive" theme={theme} progress={card}/>
    {content.verdict && <Badge id="verdict" x={960} y={Math.min(900, top + h + 90)} text={content.verdict} tone="accent" fontSize={40} theme={theme} progress={verdict}/>}
  </svg>;
}
