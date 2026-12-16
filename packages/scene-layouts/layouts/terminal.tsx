import React from 'react';
import {Badge, beats, Enter, fitSize, heading, Terminal, titleSize, win, type KitTheme} from './kit';

type Props = {frame: number; fps: number; width: number; height: number; theme: KitTheme; timing: {durationInFrames: number; cues: {start: number; end: number}[]}};
type Content = {title: string; window_title?: string; lines: string[]; highlight?: number; note?: string};

const content: Content = {
  "title": "一行命令让它自己修测试",
  "window_title": "terminal",
  "lines": [
    "$ agent run \"修复失败的测试\"",
    "> 读取 tests/test_api.py",
    "> 运行 pytest：2 个失败",
    "> 修改 services/api/app.py",
    "> 再次运行 pytest：全部通过",
    "完成，用时 3 分 12 秒"
  ],
  "highlight": 4,
  "note": "失败时它会读报错、改代码、再跑一遍"
};

export default function Scene({frame, theme, timing}: Props) {
  const n = content.lines.length;
  const s = beats(timing.cues, timing.durationInFrames, n + 1);
  // Type the lines out beat by beat: line k is complete by the end of its beat.
  const chars = content.lines.map(l => Array.from(l).length), total = chars.reduce((a, b) => a + b, 0) || 1;
  let typed = 0;
  for (let k = 0; k < n; k++) typed += chars[k] * win(frame, s[k].start + (k === 0 ? 8 : 0), Math.max(8, chars[k] * 1.5), s[k].end);
  // The highlighted line lights up once the beat after it has started.
  const next = s.findIndex(b => frame < b.start), beat = next === -1 ? s.length - 1 : next - 1;
  const highlight = content.highlight !== undefined && content.highlight <= Math.min(n, beat) ? content.highlight - 1 : undefined;
  const note = win(frame, s[n].start, 14, s[n].end);
  const lineH = Math.round(30 * 1.55), h = Math.min(600, 44 + 34 + n * lineH + 30);
  return <svg width={1920} height={1080} viewBox="0 0 1920 1080">
    <Enter id="title-in" frame={frame} start={s[0].start} end={s[0].end} theme={theme} cx={960} cy={150} box={{x: 210, y: 90, w: 1500, h: 110}}><text id="title" x={960} y={170} textAnchor="middle" fill={theme.foreground} {...heading(theme, 700)} fontSize={fitSize(content.title, 1500, titleSize(theme, 60), 36)}>{content.title}</text></Enter>
    <Terminal id="terminal" x={960} y={250 + h / 2} w={1480} h={h} title={content.window_title || 'terminal'} lines={content.lines} theme={theme} progress={typed / total} fontSize={30} highlightLine={highlight}/>
    {content.note && <Badge id="note" x={960} y={Math.max(860, 250 + h + 60)} text={content.note} tone="accent" fontSize={32} theme={theme} progress={note}/>}
  </svg>;
}
