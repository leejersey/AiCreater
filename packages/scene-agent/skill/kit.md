# Scene kit

Tested parts you can import into Scene.tsx, so you spend turns on the idea instead of on arrowheads and audit markers:

```tsx
import {
  Box, Arrow, Doc, Cross, Check, Strike, Bar, Counter, Spotlight, Camera,
  Badge, MetricCard, Terminal, Timeline, CompareCard, QuoteCard, SpeechBubble,
  ease, win, at, listOpacity, beats, textWidth, fitSize, wrapLines,
  // theme motion: entrances, emphasis, cards, titles and motion parts that follow the theme
  pace, curve, enter, stagger, emphasis, card, heading, titleSize, Enter, Surface, Title,
  TypeOn, MaskReveal, KineticTitle, Marker, RollingNumber, CameraMove, Wipe, wipeMid, Pop, Shake, Glow, SplitSlide
} from './kit';
```

The full source sits beside your scene as `scene/kit.tsx` (`read_file scene/kit.tsx`); it cannot be edited. You do not need
to read it: the tables below list every part and prop.

**Build with the kit first.** Each part is already audit-marked, themed and tested, so a scene built from parts needs
fewer fix-up turns than hand-drawn rectangles. Hand-draw only what no part covers (a custom object, a route, a scene
detail). Parts are building blocks, not the idea: a scene made only of boxes and arrows is still a diagram, so give each
cue its own action (something crossed out, filling up, moving, lighting up).

## Which part for what

| You want to show | Use |
| --- | --- |
| a component, stage, store, person or concept | `Box` (lit while it is spoken) |
| a flow, a request, a dependency | `Arrow` (draws itself; `dashed` for optional or weak links) |
| a document, a page, a file, a knowledge-base entry | `Doc` |
| wrong / rejected, right / accepted, removed | `Cross`, `Check`, `Strike` |
| a quantity growing, a before/after amount | `Bar`, `MetricCard` (only numbers the brief gives) |
| a single number counting up | `Counter` |
| steps over time, an evolution, a process with stages | `Timeline` |
| two ways side by side, old vs new, A vs B | `CompareCard` |
| a command, code, a log | `Terminal` |
| a user's question, a myth, a comment | `SpeechBubble` |
| the takeaway, a key sentence | `QuoteCard` |
| a status or category label on something | `Badge` |
| focus on one part, pushing in on a detail | `Spotlight`, `Camera` |

## How the parts work

- Every part is a pure function of its props: pass `theme` and a `progress` from 0 to 1. You decide **when** it moves
  from `timing.cues` (with `win` / `ease` / `at`); the part decides **how** it looks at that progress.
- Colors and fonts come from `theme`; parts already carry `data-object`, `data-obstacle` and `data-route`, so the audit
  still checks your labels against them. Give every part a unique `id`: findings name it.
- Positions are in the 1920×1080 canvas; boxes, documents, marks and counters are centred on `(x, y)`.

## Timing helpers

| Helper | Returns |
| --- | --- |
| `ease(frame, a, b, curve?)` | 0→1 from frame a to b; default curve settle (`Easing.out(Easing.cubic)`) |
| `win(frame, a, dur, cueEnd, curve?)` | 0→1 from a over dur frames, always done 2 frames before `cueEnd` |
| `at(cue, f)` | the frame at fraction f of a cue (0 start, 1 end): phases that stretch with the sentence |
| `listOpacity(frame, cues, k, dim?)` | opacity of an item spoken in cue k: hidden before, 1 while spoken, `dim` (0.4) after |
| `beats(timing.cues, timing.durationInFrames, n)` | n `{start, end}` windows spread over the cues, for n items whatever the number of sentences |

## Text helpers

| Helper | Returns |
| --- | --- |
| `textWidth(s, size)` | rough width of `s` at `size` (CJK one em, others 0.6 em) |
| `fitSize(s, width, max, min?)` | the largest font size up to `max` at which `s` fits in `width` on one line |
| `wrapLines(s, width, size, maxLines?)` | `s` broken into lines no wider than `width`; the last one ends in … if it overflows |

Keep a scene's words in one top-level `const content = {…}` (plain strings, numbers and lists, typed:
`const content: Content = {…}`), and read them from there: the person can then edit the words without a new run.

## Parts

| Part | Props (besides `id`, `theme`, `progress`) | Use for |
| --- | --- | --- |
| `Box` | `x, y, w, h, title?, subtitle?, lit?, titleSize?` (40) | a node, stage, store, a concept; `lit` gives the accent outline and soft fill; rises and fades in with progress |
| `Arrow` | `from, to` (`{x,y}`), `bend?` (px, curves it), `dashed?`, `color?` | a connection or flow that draws itself, arrowhead at the end |
| `Doc` | `x, y, scale?, highlight?` | a document or page |
| `Cross` / `Check` | `x, y, size?` (56) | rejected / accepted, drawn stroke by stroke |
| `Strike` | `x1, x2, y` | a line struck through a label or an item |
| `Bar` | `x` (centre), `base` (baseline y), `w, h, label?, lit?` | a quantity growing from its baseline |
| `Counter` | `x, y, value, size?` (88), `suffix?`, `anchor?` | a number counting up; only numbers the brief gives |
| `Spotlight` | `x, y, w, h` (no id) | a soft accent area behind the focus; draw it before the focused part |
| `Camera` | `k` (scale, ≤ 1.6), `cx, cy`, children | push in on a detail: wrap the world in it |
| `Badge` | `x, y, text, tone?` (`'accent'\|'positive'\|'negative'\|'muted'`), `fontSize?` (24) | a compact status/category pill above a card or node ("旧方案", "实测", "痛点") |
| `MetricCard` | `x, y, w, h, label, value, suffix?, delta?, deltaTone?, lit?` | a KPI / data card with animated number count-up and optional delta ("+62%"); only use numbers from the brief |
| `Terminal` | `x, y, w, h, title?, lines, fontSize?` (24), `highlightLine?` | a code/CLI window with typewriter reveal and optional highlighted line; lines too long for `w` end in … (keep commands short) |
| `Timeline` | `x, y, length, steps` (`{label, note?}[]`), `activeIndex?, vertical?` | a multi-step flow or evolution track starting at `(x, y)` that draws along the track and lights the active step |
| `CompareCard` | `x, y, w, h, leftTitle, leftItems, rightTitle, rightItems, leftTone?, rightTone?` | side-by-side A vs B comparison with a central VS badge and staggered bullet reveals |
| `QuoteCard` | `x, y, w, h, lines, author?, fontSize?` (36) | a punchy takeaway, hook, or contrarian quote card with an accent bar |
| `SpeechBubble` | `x, y, w, h, speaker?, lines, side?` (`'left'\|'right'`), `tone?` | a viewer question, common myth, or hot-comment bubble |

## Theme motion: let the theme decide how things move and look

A theme carries more than colors: its card style (`theme.surfaceKind`: flat, outline, shadow, glass, paper, none), title
type (`displayWeight`, `titleScale`, `tracking`) and motion (`motionPace`: calm / normal / snappy, `motionEasing`: smooth /
spring / sharp, `motionEntrance`: fade / rise / scale / mask / blur / type, `motionEmphasis`: glow / underline / pop /
marker / shake). **Do not hard-code a fade, a card fill or a font weight**: use the helpers below, and the same scene
gets a different character in every theme. A theme without these fields gets the original look (rise, flat cards, 700).

| Helper | Returns / does |
| --- | --- |
| `pace(theme, base?)` | frames a movement of `base` (16) frames lasts at the theme's pace (calm ×1.5, snappy ×0.6) |
| `curve(theme)` | the theme's easing function |
| `enter(frame, start, theme, end?)` | `{p, opacity, dx, dy, scale, blur, reveal}` for something entering at `start` in the theme's style |
| `stagger(start, i, theme, gap?)` | start frame of item i in a group entering one after another |
| `emphasis(frame, at, theme)` | `{scale, glow, dx, line}` for an emphasis from frame `at` in the theme's style |
| `card(theme, lit?)` | `{fill, stroke, strokeWidth, style?}` to spread on a card's `<rect>` in the theme's surface style |
| `heading(theme, weight?)` | `{fontFamily, fontWeight, letterSpacing?}` to spread on a heading `<text>` in the theme's title type |
| `titleSize(theme, size)` | a heading size scaled by the theme's title scale (use it as the `max` of `fitSize`) |

| Part | Props (besides `id`, `theme`) | Use for |
| --- | --- | --- |
| `Enter` | `frame, start, end?, cx?, cy?, box?` (`{x,y,w,h}` for the mask style), children | wrap anything to bring it in with the theme's entrance |
| `Surface` | `x, y, w, h` (top-left), `lit?, radius?, opacity?` | a card in the theme's surface style (draw content on top); measured like any card |
| `Title` | `x, y, text, frame, start?, end?, size?` (64), `anchor?, maxWidth?, color?` | a heading in the theme's display font, weight, scale and spacing, entering in its style |
| `TypeOn` | `x, y, text, frame, start, end?, size?, anchor?, color?, font?, weight?, cursor?` | text typed out character by character (a command, a quote being written) |
| `MaskReveal` | `x, y, w, h, frame, start, end?, direction?` (`left\|right\|up\|down\|circle`), children | reveal a group through a growing window |
| `KineticTitle` | `x, y, text, frame, start, size?` (120), `anchor?, color?, maxWidth?` | a big impact word or number landing from large and blurred to sharp (hooks, verdicts) |
| `Marker` | `x, y` (baseline), `w, size?, frame, start, style?` (`marker\|underline`), `color?` | highlight a span of text; draw it before the text for `marker` |
| `RollingNumber` | `x, y, value, from?, frame, start, end?, size?, decimals?, prefix?, suffix?, anchor?, color?` | a number rolling to its value, then a small pop; only numbers the brief gives |
| `CameraMove` | `frame, keys` (`[{at, k, cx?, cy?}]`), children | a camera that eases through framings (wide → detail → wide) |
| `Wipe` | `frame, start, color?, direction?`; `wipeMid(start, theme)` | a color bar sweeping across the stage; swap what is shown at `wipeMid` |
| `Pop` / `Shake` | `frame, at, cx, cy` (Pop), children | a pop or a decaying shake from frame `at` |
| `Glow` | `frame, at, color?`, children | a soft pulsing glow around what is spoken now |
| `SplitSlide` | `frame, start, left, right, gap?` | two halves sliding in from both sides (A vs B) |

Motion that reads well: one entrance per item, in the order it is spoken (`stagger` or one cue each); one emphasis at a
time on what is spoken now; a camera move or a wipe at most once or twice a chapter. Everything is a pure function of
`frame`: never use `Math.random` or the clock.

## Example

Four cues: documents arrive, an index is built from them, the old way is crossed out, the new way is accepted.

```tsx
import React from 'react';
import {Easing} from 'remotion';
import {Box, Arrow, Doc, Cross, Check, win, at, listOpacity} from './kit';

export default function Scene({frame, theme, timing}: SceneProps) {
  const s = timing.cues;
  const docs = win(frame, s[0].start, 18, s[0].end);
  const flow = win(frame, at(s[1], 0.1), 24, s[1].end);
  const toOld = win(frame, s[2].start, 18, s[2].end);
  const wrong = win(frame, at(s[2], 0.4), 12, s[2].end, Easing.out(Easing.exp));
  const toNew = win(frame, s[3].start, 18, s[3].end);
  const right = win(frame, at(s[3], 0.4), 14, s[3].end, Easing.out(Easing.exp));
  return <svg width={1920} height={1080} viewBox="0 0 1920 1080">
    {[0, 1, 2].map(i => <Doc key={i} id={`doc-${i}`} x={220 + i * 120} y={500} scale={1.3} theme={theme} progress={docs}/>)}
    <Arrow id="to-index" from={{x: 540, y: 500}} to={{x: 770, y: 500}} theme={theme} progress={flow}/>
    <Box id="index" x={960} y={500} w={360} h={200} title="索引" titleSize={48} theme={theme} progress={flow}
      lit={frame >= s[1].start && frame < s[2].start}/>
    <Arrow id="to-old" from={{x: 1150, y: 440}} to={{x: 1290, y: 340}} theme={theme} progress={toOld} dashed/>
    <Box id="old-way" x={1500} y={320} w={400} h={160} title="逐篇比对" titleSize={44} theme={theme} progress={listOpacity(frame, s, 2)}/>
    <Cross id="old-way-x" x={1760} y={320} theme={theme} progress={wrong}/>
    <Arrow id="to-new" from={{x: 1150, y: 560}} to={{x: 1290, y: 660}} theme={theme} progress={toNew}/>
    <Box id="new-way" x={1500} y={680} w={400} h={160} title="按向量查" titleSize={44} theme={theme} progress={listOpacity(frame, s, 3)} lit={right > 0}/>
    <Check id="new-way-ok" x={1760} y={680} theme={theme} progress={right}/>
  </svg>;
}
```

(`SceneProps` here stands for the props type in `scene-contract`.)
