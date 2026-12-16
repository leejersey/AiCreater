// Pure timeline model for the Remotion live preview and multi-track editor: computes exact 30fps frame ranges for
// chapters, holds, transitions, captions (measured, overridden, or estimated), voice audio, and ducked BGM.
import type {Caption, Project, SceneRow} from './editor';
import type {LayoutPlan} from './layouts';
import {layoutName} from './layouts';
import {chapterStatus, estimatedSeconds, latestAgentJob, measuredReady, sameLook, visualFileUrl, type VisualJob} from './visual-workbench';
import {
  evaluateOverlay,
  MAX_KEYFRAMES,
  MIN_OVERLAY_FRAMES,
  type CalloutShape,
  type OverlayEnter,
  type OverlayItem,
  type OverlayKeyframe,
  type OverlayKind,
} from '../../../packages/custom-scenes/src/overlays';
const DEFAULT_THEME = 'blueprint';  // services/themes.py DEFAULT_THEME

export {evaluateOverlay, MAX_KEYFRAMES, MIN_OVERLAY_FRAMES};
export type {CalloutShape, OverlayEnter, OverlayItem, OverlayKeyframe, OverlayKind};

export const FPS = 30;
export const HANDOVER_FRAMES = 18;
export const MIN_CAPTION_FRAMES = 6;
export const MAX_HOLD_SECONDS = 3;

export type ChapterEditConfig = {
  hold_seconds?: number;
  transition?: 'crossfade' | 'cut';
  captions?: Caption[];
  voice_volume?: number;
};

export type BgmEditConfig = {
  file: string;
  sha256?: string;
  volume: number;
  duck: number;
  fade?: number;
};

export type CaptionStyleConfig = {
  position: 'bottom' | 'raised';
  size: number;
};

export type EditConfig = {
  chapters?: Record<string, ChapterEditConfig>;
  bgm?: BgmEditConfig;
  caption?: CaptionStyleConfig;
  overlays?: OverlayItem[];
};

export type TimelineCaption = Caption & {
  index: number;
  globalStart: number;
  globalEnd: number;
  estimated: boolean;
};

export type TimelineChapter = {
  index: number;
  id: string;
  row: SceneRow;
  from: number;
  durationFrames: number;
  holdFrames: number;
  totalFrames: number;
  audioStartFrame: number;
  transition: 'crossfade' | 'cut';
  voiceVolume: number;
  measured: boolean;
  audioUrl: string | null;
  videoUrl: string | null;
  job?: VisualJob;
  statusKey: string;
  statusLabel: string;
  label: string;
  layoutId?: string;
  layoutTitle?: string;
  contentSummary?: string;
  captions: TimelineCaption[];
  hasCustomCaptions: boolean;
};

export type TimelineBgm = {
  url: string;
  file: string;
  volume: number;
  duck: number;
  fadeFrames: number;
  fadeSeconds: number;
};

export type TimelineModel = {
  projectId: string;
  fps: number;
  totalFrames: number;
  chapters: TimelineChapter[];
  bgm: TimelineBgm | null;
  captionStyle: CaptionStyleConfig;
  overlays: OverlayItem[];
};

const SOURCE_LABEL: Record<string, string> = {layout: '版式', edit: '改字', custom: '定制', agent: 'Agent'};

/** Splits narration text into readable draft caption slices when voice timing is not measured yet. */
export function estimateCaptions(narration: string, durationFrames: number): Caption[] {
  const clean = narration.trim();
  if (!clean || durationFrames <= 0) return [];
  const rawParts = clean
    .split(/(?<=[。！？!?；;，,])\s*/)
    .map(s => s.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  for (const part of rawParts) {
    if (chunks.length && (chunks[chunks.length - 1] + part).length <= 18 && !/[。！？!?]$/.test(chunks[chunks.length - 1])) {
      chunks[chunks.length - 1] += part;
    } else if (part.length > 26) {
      for (let i = 0; i < part.length; i += 20) chunks.push(part.slice(i, i + 20));
    } else {
      chunks.push(part);
    }
  }
  if (!chunks.length) return [{text: clean.slice(0, 40), start_frame: 0, end_frame: durationFrames}];
  const totalChars = chunks.reduce((n, c) => n + Math.max(1, c.length), 0);
  const out: Caption[] = [];
  let cursor = 0;
  chunks.forEach((text, idx) => {
    const share = idx === chunks.length - 1
      ? durationFrames - cursor
      : Math.max(MIN_CAPTION_FRAMES, Math.round((Math.max(1, text.length) / totalChars) * durationFrames));
    const end = idx === chunks.length - 1 ? durationFrames : Math.min(durationFrames - MIN_CAPTION_FRAMES * (chunks.length - 1 - idx), cursor + share);
    if (end > cursor) {
      out.push({text, start_frame: cursor, end_frame: end});
      cursor = end;
    }
  });
  return out;
}

function summarizeContent(content: Record<string, unknown> | undefined): string {
  if (!content) return '';
  for (const key of ['title', 'quote', 'question', 'headline', 'claim', 'heading', 'number', 'myth', 'leftTitle']) {
    const v = content[key];
    if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 42);
  }
  for (const v of Object.values(content)) {
    if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 42);
  }
  return '';
}

export function buildTimeline(project: Project, jobs: VisualJob[], plan: LayoutPlan | null, edit: EditConfig): TimelineModel {
  let cursor = 0;
  const chapters: TimelineChapter[] = project.scenes.map((row, index) => {
    const chEdit = edit.chapters?.[row.id];
    const measured = measuredReady(row) && Boolean(row.scene.duration_frames);
    const durationFrames = measured && row.scene.duration_frames
      ? Math.max(FPS, row.scene.duration_frames)
      : Math.max(FPS * 2, Math.round(estimatedSeconds(row.scene.narration.text) * FPS));
    const holdSeconds = Math.max(0, Math.min(MAX_HOLD_SECONDS, chEdit?.hold_seconds ?? 0));
    const holdFrames = Math.round(holdSeconds * FPS);
    const totalFrames = durationFrames + holdFrames;
    const transition: 'crossfade' | 'cut' = chEdit?.transition === 'cut' ? 'cut' : 'crossfade';
    const voiceVolume = chEdit?.voice_volume ?? 1;
    const audioStartFrame = Math.max(0, Math.min(durationFrames - 1, (row.scene.narration as {audio_start_frame?: number}).audio_start_frame ?? 0));
    const job = latestAgentJob(jobs.filter(j => j.scene_id === row.id));
    const st = chapterStatus(row, jobs);
    const planEntry = plan?.chapters.find(c => c.scene_id === row.id);
    const layoutId = job?.agent?.layoutId ?? planEntry?.layout ?? undefined;
    const layoutTitle = layoutId && plan ? layoutName(plan.layouts, layoutId) : undefined;
    const label = layoutTitle ?? (job?.agent ? SOURCE_LABEL[job.agent.source] ?? 'Agent' : st.label);
    const audioAssetId = row.scene.narration.audio_asset_id;
    const audioUrl = audioAssetId ? `/api/projects/${encodeURIComponent(project.id)}/assets/${encodeURIComponent(audioAssetId)}` : null;
    // A chapter rendered in another theme or accent is previewed live in the current one (the export re-renders it).
    const current = project.theme_id ?? DEFAULT_THEME;
    const videoUrl = job?.state === 'succeeded' && job.result?.video && sameLook(job, DEFAULT_THEME, current, project.theme_accent)
      ? visualFileUrl(project.id, job.id, job.result.video) : null;

    const hasCustomCaptions = Boolean(chEdit?.captions?.length);
    const rawCaptions = hasCustomCaptions
      ? chEdit!.captions!
      : (row.scene.captions?.length ? row.scene.captions : estimateCaptions(row.scene.narration.text, durationFrames));
    const estimated = !hasCustomCaptions && !(row.scene.captions?.length);
    const captions: TimelineCaption[] = rawCaptions
      .filter(c => c.end_frame > c.start_frame)
      .map((c, ci) => {
        const sf = Math.max(0, Math.min(durationFrames - 1, c.start_frame));
        const ef = Math.max(sf + 1, Math.min(durationFrames, c.end_frame));
        return {
          text: c.text,
          start_frame: sf,
          end_frame: ef,
          index: ci,
          globalStart: cursor + sf,
          globalEnd: cursor + ef,
          estimated,
        };
      });

    const chapter: TimelineChapter = {
      index,
      id: row.id,
      row,
      from: cursor,
      durationFrames,
      holdFrames,
      totalFrames,
      audioStartFrame,
      transition,
      voiceVolume,
      measured,
      audioUrl,
      videoUrl,
      job,
      statusKey: st.key,
      statusLabel: st.label,
      label,
      layoutId,
      layoutTitle,
      contentSummary: summarizeContent((job?.result?.content ?? planEntry?.content) as Record<string, unknown> | undefined),
      captions,
      hasCustomCaptions,
    };
    cursor += totalFrames;
    return chapter;
  });

  const bgmEdit = edit.bgm;
  const bgm: TimelineBgm | null = bgmEdit?.file
    ? {
        url: `/api/projects/${encodeURIComponent(project.id)}/visual/music?v=${encodeURIComponent(bgmEdit.sha256 ?? bgmEdit.file)}`,
        file: bgmEdit.file,
        volume: bgmEdit.volume,
        duck: bgmEdit.duck,
        fadeSeconds: bgmEdit.fade ?? 1.5,
        fadeFrames: Math.round((bgmEdit.fade ?? 1.5) * FPS),
      }
    : null;

  return {
    projectId: project.id,
    fps: FPS,
    totalFrames: Math.max(FPS, cursor),
    chapters,
    bgm,
    captionStyle: {position: edit.caption?.position ?? 'bottom', size: edit.caption?.size ?? 30},
    overlays: (edit.overlays ?? []).map(o => ({...o, keyframes: o.keyframes ? o.keyframes.map(k => ({...k})) : undefined})),
  };
}

export function overlayMediaUrl(projectId: string, file: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/visual/overlay-media/${encodeURIComponent(file)}`;
}

export function createDefaultOverlay(
  kind: OverlayKind,
  from: number,
  totalFrames: number,
  extra?: Partial<OverlayItem>,
): OverlayItem {
  const safeFrom = Math.max(0, Math.min(Math.max(0, totalFrames - MIN_OVERLAY_FRAMES), Math.round(from)));
  const maxDur = Math.max(MIN_OVERLAY_FRAMES, totalFrames - safeFrom);
  const defaultDur = kind === 'sfx' ? Math.min(maxDur, FPS * 2) : Math.min(maxDur, FPS * 3);
  const id = `ov-${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`;
  if (kind === 'callout') {
    return {
      id,
      kind,
      track: 0,
      from: safeFrom,
      duration: Math.max(MIN_OVERLAY_FRAMES, defaultDur),
      x: 52,
      y: 42,
      width: 28,
      height: 22,
      scale: 1,
      rotation: 0,
      opacity: 1,
      enter: 'pop',
      shape: 'box',
      text: '重点标注',
      color: '#38bdf8',
      bg: 'rgba(56,189,248,0.12)',
      fontSize: 30,
      ...extra,
    };
  }
  if (kind === 'image') {
    return {
      id,
      kind,
      track: 0,
      from: safeFrom,
      duration: Math.max(MIN_OVERLAY_FRAMES, defaultDur),
      x: 74,
      y: 34,
      width: 28,
      scale: 1,
      rotation: 0,
      opacity: 1,
      enter: 'fade',
      ...extra,
    };
  }
  if (kind === 'sfx') {
    return {
      id,
      kind,
      track: 0,
      from: safeFrom,
      duration: Math.max(MIN_OVERLAY_FRAMES, defaultDur),
      x: 50,
      y: 50,
      width: 20,
      scale: 1,
      rotation: 0,
      opacity: 1,
      enter: 'none',
      volume: 0.85,
      ...extra,
    };
  }
  return {
    id,
    kind: 'text',
    track: 0,
    from: safeFrom,
    duration: Math.max(MIN_OVERLAY_FRAMES, defaultDur),
    x: 50,
    y: 20,
    width: 34,
    scale: 1,
    rotation: 0,
    opacity: 1,
    enter: 'slide-up',
    text: '核心要点',
    color: '#f8fafc',
    bg: 'rgba(15,23,42,0.84)',
    fontSize: 42,
    ...extra,
  };
}

export function upsertOverlayKeyframe(
  item: OverlayItem,
  localFrame: number,
  patch: Omit<OverlayKeyframe, 'frame'>,
): OverlayItem {
  const f = Math.max(0, Math.min(item.duration, Math.round(localFrame)));
  const current = evaluateOverlay(item, f).base;
  const existing = (item.keyframes ?? []).map(k => ({...k}));
  const idx = existing.findIndex(k => k.frame === f);
  const merged: OverlayKeyframe = {
    frame: f,
    x: Math.round((patch.x ?? (idx >= 0 ? existing[idx].x : undefined) ?? current.x) * 10) / 10,
    y: Math.round((patch.y ?? (idx >= 0 ? existing[idx].y : undefined) ?? current.y) * 10) / 10,
    scale: Math.round((patch.scale ?? (idx >= 0 ? existing[idx].scale : undefined) ?? current.scale) * 100) / 100,
    rotation: Math.round((patch.rotation ?? (idx >= 0 ? existing[idx].rotation : undefined) ?? current.rotation) * 10) / 10,
    opacity: Math.round((patch.opacity ?? (idx >= 0 ? existing[idx].opacity : undefined) ?? current.opacity) * 100) / 100,
  };
  if (idx >= 0) existing[idx] = merged;
  else if (existing.length < MAX_KEYFRAMES) existing.push(merged);
  else existing[existing.length - 1] = merged;
  existing.sort((a, b) => a.frame - b.frame);
  return {...item, keyframes: existing};
}

export function removeOverlayKeyframe(item: OverlayItem, localFrame: number): OverlayItem {
  const next = (item.keyframes ?? []).filter(k => k.frame !== Math.round(localFrame));
  return {...item, keyframes: next.length ? next : undefined};
}

export function splitOverlayAtFrame(item: OverlayItem, globalFrame: number): [OverlayItem, OverlayItem] | null {
  const cut = Math.round(globalFrame) - item.from;
  if (cut < MIN_OVERLAY_FRAMES || item.duration - cut < MIN_OVERLAY_FRAMES) return null;
  const kfs = item.keyframes ?? [];
  const leftKfs = kfs.filter(k => k.frame <= cut);
  const rightKfs = kfs.filter(k => k.frame >= cut).map(k => ({...k, frame: k.frame - cut}));
  const first: OverlayItem = {...item, duration: cut, keyframes: leftKfs.length ? leftKfs : undefined};
  const second: OverlayItem = {
    ...item,
    id: `${item.id.slice(0, 28)}b${Math.random().toString(36).slice(2, 5)}`,
    from: item.from + cut,
    duration: item.duration - cut,
    keyframes: rightKfs.length ? rightKfs : undefined,
  };
  return [first, second];
}

export function formatTimecode(frame: number, fps = FPS): string {
  const safe = Math.max(0, Math.round(frame));
  const totalSec = Math.floor(safe / fps);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const rem = safe % fps;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function chapterAtFrame(model: TimelineModel, frame: number): {chapter: TimelineChapter | null; localFrame: number} {
  if (!model.chapters.length) return {chapter: null, localFrame: 0};
  const clamped = Math.max(0, Math.min(model.totalFrames - 1, Math.round(frame)));
  for (const ch of model.chapters) {
    if (clamped >= ch.from && clamped < ch.from + ch.totalFrames) {
      return {chapter: ch, localFrame: clamped - ch.from};
    }
  }
  const last = model.chapters[model.chapters.length - 1];
  return {chapter: last, localFrame: Math.max(0, last.totalFrames - 1)};
}

export function captionAtFrame(chapter: TimelineChapter | null, localFrame: number): TimelineCaption | null {
  if (!chapter || localFrame >= chapter.durationFrames) return null;
  return chapter.captions.find(c => localFrame >= c.start_frame && localFrame < c.end_frame) ?? null;
}

/** Matches packages/custom-scenes/src/workbench-video.tsx musicVolume() for WYSIWYG preview. */
export function bgmVolumeAtFrame(model: TimelineModel, frame: number): number {
  const bgm = model.bgm;
  if (!bgm) return 0;
  const talking = model.chapters.some(
    ch => ch.audioUrl && ch.voiceVolume > 0 && frame >= ch.from + ch.audioStartFrame && frame < ch.from + ch.durationFrames,
  );
  const fade = Math.max(1, bgm.fadeFrames);
  const edges = Math.min(1, frame / fade, (model.totalFrames - frame) / fade);
  return Math.max(0, bgm.volume * (talking ? bgm.duck : 1) * Math.max(0, edges));
}

export function clampCaptionResize(
  captions: Caption[],
  index: number,
  edge: 'start' | 'end',
  targetFrame: number,
  maxFrames: number,
): Caption[] {
  const next = captions.map(c => ({...c}));
  const cur = next[index];
  if (!cur) return next;
  const prevEnd = index > 0 ? next[index - 1].end_frame : 0;
  const nextStart = index < next.length - 1 ? next[index + 1].start_frame : maxFrames;
  if (edge === 'start') {
    cur.start_frame = Math.max(prevEnd, Math.min(cur.end_frame - MIN_CAPTION_FRAMES, Math.round(targetFrame)));
  } else {
    cur.end_frame = Math.min(nextStart, Math.max(cur.start_frame + MIN_CAPTION_FRAMES, Math.round(targetFrame)));
  }
  return next;
}

export function snapFrame(frame: number, targets: number[], thresholdFrames: number): number {
  let best = frame;
  let bestDist = thresholdFrames + 1;
  for (const t of targets) {
    const dist = Math.abs(frame - t);
    if (dist <= thresholdFrames && dist < bestDist) {
      best = t;
      bestDist = dist;
    }
  }
  return Math.round(best);
}

export function rulerStep(pxPerSec: number): {major: number; minor: number} {
  if (pxPerSec >= 110) return {major: 1, minor: 0.2};
  if (pxPerSec >= 60) return {major: 2, minor: 0.5};
  if (pxPerSec >= 32) return {major: 5, minor: 1};
  if (pxPerSec >= 18) return {major: 10, minor: 2};
  return {major: 15, minor: 5};
}
