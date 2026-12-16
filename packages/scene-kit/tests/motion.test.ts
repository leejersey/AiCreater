import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement as h} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import * as kit from '../kit';
import type {KitTheme} from '../kit';

const v1: KitTheme = {background: '#0e1a2e', surface: '#16263f', surface2: '#1d3050', foreground: '#d6e5ff', muted: '#6c89b8', faint: '#3d5478',
  rule: '#2a4064', accent: '#4dd2ff', accentSoft: '#4dd2ff24', secondary: '#f2bd64', positive: '#5fd38d', negative: '#ff7a8a',
  fontDisplay: 'Noto Sans SC', fontBody: 'Noto Sans SC', fontMono: 'JetBrains Mono', radius: 8, ruleWidth: 2, ruleDash: '8 6', dark: true};
const snappy: KitTheme = {...v1, motionPace: 'snappy', motionEasing: 'spring', motionEntrance: 'scale', motionEmphasis: 'pop', surfaceKind: 'glass', displayWeight: 900, titleScale: 1.4};
const svg = (el: React.ReactElement) => renderToStaticMarkup(h('svg', null, el));

test('a theme without v2 fields enters, emphasizes and draws cards the original way', () => {
  const e = kit.enter(8, 0, v1);
  assert.equal(kit.pace(v1), 16);
  assert.ok(e.dy > 0 && e.dy < 30 && e.scale === 1 && e.blur === 0, 'rise: moves up, no scale or blur');
  assert.deepEqual(kit.enter(40, 0, v1), {p: 1, opacity: 1, dx: 0, dy: 0, scale: 1, blur: 0, reveal: 1});
  assert.deepEqual(kit.card(v1), {fill: v1.surface, stroke: v1.rule, strokeWidth: 2});
  assert.deepEqual(kit.card(v1, true), {fill: v1.accentSoft, stroke: v1.accent, strokeWidth: 4});
  // Box keeps its v1 rectangle exactly.
  assert.match(svg(h(kit.Box, {id: 'b', x: 100, y: 100, w: 200, h: 100, theme: v1})), /fill="#16263f" stroke="#2a4064" stroke-width="2"/);
});

test('a v2 theme changes the pace, entrance, emphasis, cards and titles', () => {
  assert.equal(kit.pace(snappy), 10);
  const mid = kit.enter(3, 0, snappy);
  assert.ok(mid.scale < 1 && mid.dy === 0, 'scale entrance');
  assert.ok(kit.enter(6, 0, snappy).scale > 1, 'spring overshoots');
  assert.equal(kit.enter(6, 0, {...v1, motionEntrance: 'blur'}).blur > 0, true);
  assert.equal(kit.enter(3, 0, {...v1, motionEntrance: 'mask'}).reveal < 1, true);
  assert.ok(kit.emphasis(5, 0, snappy).scale > 1, 'pop');
  assert.notEqual(kit.emphasis(3, 0, {...v1, motionEmphasis: 'shake'}).dx, 0);
  assert.equal(kit.emphasis(-1, 0, snappy).scale, 1, 'nothing before it starts');
  assert.match(kit.card(snappy).fill, /b8$/, 'glass is see-through');
  assert.equal(kit.card({...v1, surfaceKind: 'none'}).stroke, 'none');
  assert.ok(kit.card({...v1, surfaceKind: 'shadow'}).style?.filter?.includes('drop-shadow'));
  const title = svg(h(kit.Title, {id: 't', x: 960, y: 200, text: '标题', theme: snappy, frame: 30}));
  assert.match(title, /font-weight="900"/);
  assert.match(title, /font-size="90"/, '64 × title scale 1.4');
  assert.equal(kit.stagger(10, 2, snappy), 10 + 2 * kit.pace(snappy, 6));
});

test('every motion part is a pure function of the frame and draws nothing before it starts', () => {
  const parts: [string, (frame: number) => React.ReactElement][] = [
    ['TypeOn', f => h(kit.TypeOn, {id: 'a', x: 0, y: 0, text: '逐字出现的一句话', theme: v1, frame: f, start: 10, cursor: true})],
    ['MaskReveal', f => h(kit.MaskReveal, {id: 'a', x: 0, y: 0, w: 400, h: 100, frame: f, start: 10, theme: v1, direction: 'circle'}, h('rect', {width: 400, height: 100}))],
    ['KineticTitle', f => h(kit.KineticTitle, {id: 'a', x: 960, y: 500, text: '十倍', theme: snappy, frame: f, start: 10})],
    ['Marker', f => h(kit.Marker, {id: 'a', x: 100, y: 300, w: 240, theme: v1, frame: f, start: 10})],
    ['RollingNumber', f => h(kit.RollingNumber, {id: 'a', x: 960, y: 500, value: 42, theme: v1, frame: f, start: 10, suffix: '%'})],
    ['Wipe', f => h(kit.Wipe, {id: 'a', frame: f, start: 10, theme: v1})],
    ['SplitSlide', f => h(kit.SplitSlide, {id: 'a', frame: f, start: 10, theme: v1, left: h('rect', {width: 10, height: 10}), right: h('rect', {width: 10, height: 10})})],
    ['Glow', f => h(kit.Glow, {id: 'a', frame: f, at: 10, theme: v1}, h('rect', {width: 10, height: 10}))],
    ['Enter', f => h(kit.Enter, {id: 'a', frame: f, start: 10, theme: {...v1, motionEntrance: 'blur'}}, h('rect', {width: 10, height: 10}))],
  ];
  for (const [name, at] of parts) {
    for (const f of [0, 14, 20, 60]) assert.equal(svg(at(f)), svg(at(f)), `${name} at frame ${f} is deterministic`);
    assert.notEqual(svg(at(14)), svg(at(60)), `${name} moves`);
  }
  assert.match(svg(parts[0][1](0)), /opacity="0"/, 'TypeOn hidden before start');
  assert.doesNotMatch(svg(parts[0][1](200)), /▍<\/tspan>.*▍/);
  assert.match(svg(parts[0][1](200)), /逐字出现的一句话/, 'TypeOn finishes the text');
  assert.match(svg(parts[4][1](200)), />42%</, 'RollingNumber lands on the value');
  assert.equal(svg(parts[5][1](0)), '<svg></svg>', 'Wipe draws nothing before');
  assert.ok(kit.wipeMid(10, v1) > 10);
});

test('a camera move eases between framings and holds the last one', () => {
  const at = (f: number) => svg(h(kit.CameraMove, {frame: f, keys: [{at: 0, k: 1}, {at: 30, k: 1.5, cx: 600, cy: 400}]}, h('rect', {width: 1, height: 1})));
  assert.match(at(0), /scale\(1\)/);
  assert.match(at(30), /scale\(1.5\)/);
  assert.equal(at(90), at(30));
});
