import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  bgmVolumeAtFrame,
  buildTimeline,
  captionAtFrame,
  chapterAtFrame,
  clampCaptionResize,
  createDefaultOverlay,
  evaluateOverlay,
  formatTimecode,
  removeOverlayKeyframe,
  snapFrame,
  splitOverlayAtFrame,
  upsertOverlayKeyframe,
} from '../lib/timeline';
import {checkEdit} from '../../../packages/custom-scenes/src/workbench';
import type {Project} from '../lib/editor';

function sampleProject(): Project {
  return {
    id: 'p1',
    title: '测试视频',
    revision: 1,
    source_text: '测试',
    scenes: [
      {
        id: 's1',
        revision: 1,
        state: 'ready',
        scene: {
          duration_frames: 150,
          narration: {text: '第一句开场。第二句展开。', audio_asset_id: 'a1'},
          captions: [
            {text: '第一句开场。', start_frame: 0, end_frame: 70},
            {text: '第二句展开。', start_frame: 75, end_frame: 145},
          ],
        },
      },
      {
        id: 's2',
        revision: 1,
        state: 'needs_voice',
        scene: {
          narration: {text: '第二章还没有配音，应该自动估算占位字幕。'},
        },
      },
    ],
  };
}

test('buildTimeline calculates frame ranges, hold padding, custom captions, and ducked BGM volume', () => {
  const model = buildTimeline(sampleProject(), [], null, {
    chapters: {
      s1: {
        hold_seconds: 1.5,
        transition: 'crossfade',
        captions: [{text: '手动改过的字幕', start_frame: 10, end_frame: 120}],
        voice_volume: 0.8,
      },
      s2: {transition: 'cut'},
    },
    bgm: {file: 'music-abc.mp3', sha256: 'abc', volume: 0.4, duck: 0.25, fade: 1},
    caption: {position: 'raised', size: 34},
  });

  assert.equal(model.chapters.length, 2);
  assert.equal(model.chapters[0].from, 0);
  assert.equal(model.chapters[0].durationFrames, 150);
  assert.equal(model.chapters[0].holdFrames, 45);
  assert.equal(model.chapters[0].totalFrames, 195);
  assert.equal(model.chapters[0].hasCustomCaptions, true);
  assert.equal(model.chapters[0].voiceVolume, 0.8);
  assert.equal(model.chapters[1].from, 195);
  assert.equal(model.chapters[1].transition, 'cut');
  assert.ok(model.chapters[1].captions.length >= 1 && model.chapters[1].captions[0].estimated);

  assert.equal(formatTimecode(0), '00:00:00');
  assert.equal(formatTimecode(195), '00:06:15');

  const hit = chapterAtFrame(model, 50);
  assert.equal(hit.chapter?.id, 's1');
  assert.equal(captionAtFrame(hit.chapter, hit.localFrame)?.text, '手动改过的字幕');
  // During hold frames captions stay hidden
  assert.equal(captionAtFrame(model.chapters[0], 160), null);

  // During s1 narration (frame 60, after 30-frame fade-in): ducked = 0.4 * 0.25 = 0.10
  assert.ok(Math.abs(bgmVolumeAtFrame(model, 60) - 0.1) < 1e-6);
  // During s1 hold (frame 170): not talking = full 0.40
  assert.ok(Math.abs(bgmVolumeAtFrame(model, 170) - 0.4) < 1e-6);
});

test('clampCaptionResize prevents overlap and respects chapter duration, snapFrame snaps within threshold', () => {
  const caps = [
    {text: '一', start_frame: 0, end_frame: 50},
    {text: '二', start_frame: 60, end_frame: 110},
  ];
  const r1 = clampCaptionResize(caps, 0, 'end', 80, 150);
  assert.equal(r1[0].end_frame, 60);
  const r2 = clampCaptionResize(caps, 1, 'start', 20, 150);
  assert.equal(r2[1].start_frame, 50);
  const r3 = clampCaptionResize(caps, 1, 'end', 999, 150);
  assert.equal(r3[1].end_frame, 150);

  assert.equal(snapFrame(98, [0, 100, 200], 5), 100);
  assert.equal(snapFrame(80, [0, 100, 200], 5), 80);
});

test('checkEdit accepts optional caption overrides and voice_volume', () => {
  const checked = checkEdit(
    {
      chapters: [
        {hold: 30, transition: 'cut', voice_volume: 0.7, captions: [{text: '新字幕', start_frame: 0, end_frame: 40}]},
      ],
      bgm: {file: '/tmp/a.mp3', volume: 0.3, duck: 0.4, fade: 30},
    },
    1,
  );
  assert.equal(checked.chapters?.[0].voice_volume, 0.7);
  assert.equal(checked.chapters?.[0].captions?.[0].text, '新字幕');
  assert.equal(checked.bgm?.fade, 30);
});

test('overlay keyframes interpolate smoothly and splitOverlayAtFrame preserves keyframes on both halves', () => {
  let ov = createDefaultOverlay('text', 10, 300, {duration: 60, enter: 'none', x: 20, y: 20, scale: 1, rotation: 0, opacity: 1});
  ov = upsertOverlayKeyframe(ov, 0, {x: 20, y: 20, scale: 1, opacity: 0.5});
  ov = upsertOverlayKeyframe(ov, 60, {x: 80, y: 80, scale: 2, opacity: 1});
  const mid = evaluateOverlay(ov, 30);
  assert.ok(Math.abs(mid.x - 50) < 0.2);
  assert.ok(Math.abs(mid.y - 50) < 0.2);
  assert.ok(Math.abs(mid.scale - 1.5) < 0.05);
  assert.ok(Math.abs(mid.opacity - 0.75) < 0.05);

  const split = splitOverlayAtFrame(ov, 40); // cut at local frame 30
  assert.ok(split);
  assert.equal(split[0].duration, 30);
  assert.equal(split[1].from, 40);
  assert.equal(split[1].duration, 30);
  assert.equal(split[0].keyframes?.[0].frame, 0);
  assert.equal(split[1].keyframes?.[0].frame, 30);

  const removed = removeOverlayKeyframe(ov, 0);
  assert.equal(removed.keyframes?.length, 1);

  const checked = checkEdit({overlays: [ov]}, 1);
  assert.equal(checked.overlays?.length, 1);
  assert.equal(checked.overlays?.[0].keyframes?.length, 2);
});

test('a chapter rendered in another theme or accent is previewed live in the current one', async () => {
  const {parseVisualJobs} = await import('../lib/visual-workbench');
  const jobs = (theme: string, accent?: string) => parseVisualJobs({jobs: [{id: 'l1', project_id: 'p1', scene_id: 's1', kind: 'agent', state: 'succeeded', current: true,
    input_summary: {model: 'layout', max_turns: 0, source: 'layout', layout_id: 'steps', theme_id: theme, ...(accent ? {theme_accent: accent} : {})},
    result: {status: 'passed', turns: 0, requests_dispatched: 0, finish_by: 'harness', usage: {inputTokens: 0, outputTokens: 0, cachedInputTokens: 0},
      sha256: 'a'.repeat(64), frames: ['stills/frame-30.png'], video: 'video.mp4', srt: 'video.srt'}}]}, 'p1');
  const url = (project: Project, theme: string, accent?: string) => buildTimeline(project, jobs(theme, accent), null, {}).chapters[0].videoUrl;
  assert.match(url(sampleProject(), 'blueprint') ?? '', /video\.mp4$/);  // no theme on the project: the default
  assert.equal(url({...sampleProject(), theme_id: 'paper-press'}, 'blueprint'), null);
  assert.match(url({...sampleProject(), theme_id: 'paper-press'}, 'paper-press') ?? '', /video\.mp4$/);
  assert.equal(url({...sampleProject(), theme_id: 'paper-press', theme_accent: '#1f4e9c'}, 'paper-press'), null);
});
