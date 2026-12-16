'use client';
// Frame-accurate multi-track timeline paired with RemotionPreview: time ruler, scrubbing playhead, zoom, snap,
// and four synchronised tracks (Visual scenes with drag-reorder/hold-resize/transition toggle, editable Captions
// with in/out edge trimming, Voice waveform track, and BGM waveform + ducking/fade track).
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {Caption} from '../../lib/editor';
import {
  clampCaptionResize,
  formatClock,
  formatTimecode,
  FPS,
  MAX_HOLD_SECONDS,
  MIN_OVERLAY_FRAMES,
  rulerStep,
  snapFrame,
  type OverlayItem,
  type OverlayKind,
  type TimelineCaption,
  type TimelineChapter,
  type TimelineModel,
} from '../../lib/timeline';
import {OverlayInspector} from './OverlayInspector';

const waveformCache = new Map<string, number[]>();

function fallbackBars(seed: string, count: number): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    h = Math.imul(h ^ (i + 17), 16777619);
    const norm = ((h >>> 0) % 1000) / 1000;
    const env = Math.sin(((i + 0.5) / count) * Math.PI);
    out.push(0.18 + norm * 0.72 * (0.45 + 0.55 * env));
  }
  return out;
}

function useWaveform(url: string | null, buckets = 48): number[] | null {
  const key = url ? `${url}#${buckets}` : '';
  const [bars, setBars] = useState<number[] | null>(() => (key ? waveformCache.get(key) ?? null : null));

  useEffect(() => {
    if (!url) {
      setBars(null);
      return;
    }
    const cached = waveformCache.get(key);
    if (cached) {
      setBars(cached);
      return;
    }
    let cancelled = false;
    const ctrl = new AbortController();
    (async () => {
      try {
        const res = await fetch(url, {credentials: 'same-origin', signal: ctrl.signal});
        if (!res.ok) return;
        const buf = await res.arrayBuffer();
        if (cancelled) return;
        const Ctx = window.AudioContext || (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
        if (!Ctx) return;
        const ctx = new Ctx();
        try {
          const decoded = await ctx.decodeAudioData(buf.slice(0));
          const data = decoded.getChannelData(0);
          const step = Math.max(1, Math.floor(data.length / buckets));
          const peaks: number[] = [];
          let max = 0.001;
          for (let i = 0; i < buckets; i++) {
            const start = i * step;
            const end = Math.min(data.length, start + step);
            let peak = 0;
            for (let j = start; j < end; j += Math.max(1, Math.floor((end - start) / 64))) {
              const v = Math.abs(data[j]);
              if (v > peak) peak = v;
            }
            peaks.push(peak);
            if (peak > max) max = peak;
          }
          const normalized = peaks.map(p => Math.max(0.1, Math.min(1, p / max)));
          waveformCache.set(key, normalized);
          if (!cancelled) setBars(normalized);
        } finally {
          void ctx.close().catch(() => {});
        }
      } catch {
        // Offline / unsupported codec: keep fallback bars silently.
      }
    })();
    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, [url, key, buckets]);

  return bars;
}

function WaveformSvg({url, seed, buckets, color}: {url: string | null; seed: string; buckets: number; color: string}) {
  const real = useWaveform(url, buckets);
  const bars = useMemo(() => real ?? fallbackBars(seed, buckets), [real, seed, buckets]);
  return (
    <svg className="tl-wave" viewBox={`0 0 ${bars.length * 4} 28`} preserveAspectRatio="none" aria-hidden="true">
      {bars.map((amp, i) => {
        const h = Math.max(3, amp * 24);
        const y = (28 - h) / 2;
        return <rect key={i} x={i * 4 + 1} y={y} width={2} height={h} rx={1} fill={color} opacity={real ? 0.8 : 0.35} />;
      })}
    </svg>
  );
}

type SelectedCaption = {chapterId: string; index: number};

export function TimelineEditor({
  model,
  frame,
  playing,
  selected,
  selectedOverlayId,
  disabled,
  canUndo,
  canRedo,
  mutedVoice,
  mutedBgm,
  mutedSfx,
  showCaptions,
  showOverlays,
  onTogglePlay,
  onSeek,
  onSelectChapter,
  onSelectOverlay,
  onUndo,
  onRedo,
  onToggleMuteVoice,
  onToggleMuteBgm,
  onToggleMuteSfx,
  onToggleCaptions,
  onToggleOverlays,
  onAddOverlay,
  onUploadOverlayMedia,
  onUpdateOverlay,
  onSplitOverlay,
  onDeleteOverlay,
  onAskAgentOverlay,
  onMoveChapter,
  onChangeHold,
  onToggleTransition,
  onSaveCaptions,
  onResetCaptions,
  onChangeBgm,
  onRemoveBgm,
  onUploadBgm,
}: {
  model: TimelineModel;
  frame: number;
  playing: boolean;
  selected: number;
  selectedOverlayId: string | null;
  disabled: boolean;
  canUndo: boolean;
  canRedo: boolean;
  mutedVoice: boolean;
  mutedBgm: boolean;
  mutedSfx: boolean;
  showCaptions: boolean;
  showOverlays: boolean;
  onTogglePlay: () => void;
  onSeek: (frame: number) => void;
  onSelectChapter: (index: number) => void;
  onSelectOverlay: (id: string | null) => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleMuteVoice: () => void;
  onToggleMuteBgm: () => void;
  onToggleMuteSfx: () => void;
  onToggleCaptions: () => void;
  onToggleOverlays: () => void;
  onAddOverlay: (kind: 'text' | 'callout') => void;
  onUploadOverlayMedia: (file: File, expectedKind: 'image' | 'sfx') => void;
  onUpdateOverlay: (item: OverlayItem) => void;
  onSplitOverlay: (id: string) => void;
  onDeleteOverlay: (id: string) => void;
  onAskAgentOverlay?: (item: OverlayItem) => void;
  onMoveChapter: (fromIndex: number, toIndex: number) => void;
  onChangeHold: (sceneId: string, holdSeconds: number) => void;
  onToggleTransition: (sceneId: string, next: 'crossfade' | 'cut') => void;
  onSaveCaptions: (sceneId: string, captions: Caption[]) => void;
  onResetCaptions: (sceneId: string) => void;
  onChangeBgm: (patch: {volume?: number; duck?: number; fade?: number}) => void;
  onRemoveBgm: () => void;
  onUploadBgm: (file: File) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [pxPerSec, setPxPerSec] = useState(36);
  const [snapOn, setSnapOn] = useState(true);
  const [draggingChapter, setDraggingChapter] = useState<number | null>(null);
  const [holdPreview, setHoldPreview] = useState<{sceneId: string; seconds: number} | null>(null);
  const [captionPreview, setCaptionPreview] = useState<{sceneId: string; captions: Caption[]} | null>(null);
  const [overlayPreview, setOverlayPreview] = useState<OverlayItem | null>(null);
  const [selectedCaption, setSelectedCaption] = useState<SelectedCaption | null>(null);
  const [captionDraft, setCaptionDraft] = useState<{text: string; start: number; end: number} | null>(null);

  const totalSec = model.totalFrames / FPS;
  const trackWidth = Math.max(460, Math.ceil(totalSec * pxPerSec) + 40);
  const pxPerFrame = pxPerSec / FPS;

  const snapTargets = useMemo(() => {
    const pts = new Set<number>([0, model.totalFrames]);
    for (const ch of model.chapters) {
      pts.add(ch.from);
      pts.add(ch.from + ch.durationFrames);
      pts.add(ch.from + ch.totalFrames);
      for (const cap of ch.captions) {
        pts.add(cap.globalStart);
        pts.add(cap.globalEnd);
      }
    }
    return [...pts];
  }, [model]);

  const frameFromClientX = useCallback(
    (clientX: number, allowSnap = true) => {
      const el = scrollRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      const x = Math.max(0, clientX - rect.left + el.scrollLeft);
      let raw = Math.round(x / pxPerFrame);
      raw = Math.max(0, Math.min(model.totalFrames - 1, raw));
      if (allowSnap && snapOn) {
        const threshold = Math.max(3, Math.round(8 / pxPerFrame));
        raw = snapFrame(raw, snapTargets, threshold);
      }
      return Math.max(0, Math.min(model.totalFrames - 1, raw));
    },
    [pxPerFrame, model.totalFrames, snapOn, snapTargets],
  );

  // Auto-fit timeline zoom on first mount or when user clicks "适配"
  const fitAll = useCallback(() => {
    const width = scrollRef.current?.clientWidth ?? 600;
    if (totalSec <= 0) return;
    const ideal = Math.max(12, Math.min(140, Math.floor((width - 36) / totalSec)));
    setPxPerSec(ideal);
  }, [totalSec]);

  useEffect(() => {
    fitAll();
  }, [model.chapters.length]);

  // Keep playhead in view while playing
  useEffect(() => {
    if (!playing) return;
    const el = scrollRef.current;
    if (!el) return;
    const x = frame * pxPerFrame;
    if (x < el.scrollLeft + 24 || x > el.scrollLeft + el.clientWidth - 48) {
      el.scrollLeft = Math.max(0, x - el.clientWidth * 0.25);
    }
  }, [frame, playing, pxPerFrame]);

  // Keyboard shortcuts (Space, Left/Right, Undo/Redo, Delete selected overlay)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement | null)?.isContentEditable) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) onRedo();
        else onUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        onRedo();
      } else if (e.code === 'Space') {
        e.preventDefault();
        onTogglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onSeek(Math.max(0, frame - (e.shiftKey ? 10 : 1)));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onSeek(Math.min(model.totalFrames - 1, frame + (e.shiftKey ? 10 : 1)));
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedOverlayId && !disabled) {
        e.preventDefault();
        onDeleteOverlay(selectedOverlayId);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [frame, model.totalFrames, onSeek, onTogglePlay, onUndo, onRedo, selectedOverlayId, disabled, onDeleteOverlay]);

  // Sync selected caption draft when selection changes
  const activeCaptionChapter = selectedCaption ? model.chapters.find(c => c.id === selectedCaption.chapterId) ?? null : null;
  const activeCaptionItem =
    selectedCaption && activeCaptionChapter ? activeCaptionChapter.captions[selectedCaption.index] ?? null : null;

  useEffect(() => {
    if (!activeCaptionItem) {
      setCaptionDraft(null);
      return;
    }
    setCaptionDraft({text: activeCaptionItem.text, start: activeCaptionItem.start_frame, end: activeCaptionItem.end_frame});
  }, [selectedCaption?.chapterId, selectedCaption?.index, activeCaptionItem?.text, activeCaptionItem?.start_frame, activeCaptionItem?.end_frame]);

  const startScrub = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const target = frameFromClientX(e.clientX, !e.altKey);
    onSeek(target);
    const move = (ev: PointerEvent) => onSeek(frameFromClientX(ev.clientX, !ev.altKey));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const startHoldResize = (e: React.PointerEvent, ch: TimelineChapter) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const baseHold = ch.holdFrames / FPS;
    let latest = baseHold;
    const move = (ev: PointerEvent) => {
      const deltaSec = (ev.clientX - startX) / pxPerSec;
      const raw = Math.max(0, Math.min(MAX_HOLD_SECONDS, baseHold + deltaSec));
      latest = Math.round(raw * 2) / 2; // 0.5s steps matching slider
      setHoldPreview({sceneId: ch.id, seconds: latest});
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setHoldPreview(null);
      if (Math.abs(latest - baseHold) > 0.01) onChangeHold(ch.id, latest);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const startCaptionResize = (e: React.PointerEvent, ch: TimelineChapter, capIndex: number, edge: 'start' | 'end') => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const baseCaptions: Caption[] = ch.captions.map(c => ({text: c.text, start_frame: c.start_frame, end_frame: c.end_frame}));
    const baseFrame = edge === 'start' ? baseCaptions[capIndex].start_frame : baseCaptions[capIndex].end_frame;
    let latest = baseCaptions;
    const move = (ev: PointerEvent) => {
      const deltaFrames = Math.round((ev.clientX - startX) / pxPerFrame);
      latest = clampCaptionResize(baseCaptions, capIndex, edge, baseFrame + deltaFrames, ch.durationFrames);
      setCaptionPreview({sceneId: ch.id, captions: latest});
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setCaptionPreview(null);
      const changed = latest[capIndex].start_frame !== baseCaptions[capIndex].start_frame || latest[capIndex].end_frame !== baseCaptions[capIndex].end_frame;
      if (changed) onSaveCaptions(ch.id, latest);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const commitCaptionDraft = () => {
    if (!activeCaptionChapter || !selectedCaption || !captionDraft) return;
    const trimmed = captionDraft.text.trim();
    if (!trimmed) return;
    const base: Caption[] = activeCaptionChapter.captions.map(c => ({text: c.text, start_frame: c.start_frame, end_frame: c.end_frame}));
    const idx = selectedCaption.index;
    const resizedStart = clampCaptionResize(base, idx, 'start', captionDraft.start, activeCaptionChapter.durationFrames);
    const resized = clampCaptionResize(resizedStart, idx, 'end', captionDraft.end, activeCaptionChapter.durationFrames);
    resized[idx].text = trimmed;
    onSaveCaptions(activeCaptionChapter.id, resized);
  };

  const {major, minor} = rulerStep(pxPerSec);
  const rulerTicks = useMemo(() => {
    const out: {sec: number; x: number; major: boolean}[] = [];
    const maxSec = Math.ceil(totalSec);
    for (let s = 0; s <= maxSec; s = Math.round((s + minor) * 100) / 100) {
      const isMajor = Math.abs(s % major) < 0.001 || Math.abs((s % major) - major) < 0.001;
      out.push({sec: s, x: s * pxPerSec, major: isMajor});
    }
    return out;
  }, [totalSec, major, minor, pxPerSec]);

  const startOverlayDrag = (e: React.PointerEvent, item: OverlayItem, mode: 'move' | 'start' | 'end') => {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    onSelectOverlay(item.id);
    setSelectedCaption(null);
    const startX = e.clientX;
    let latest = item;
    const threshold = Math.max(3, Math.round(8 / pxPerFrame));

    const move = (ev: PointerEvent) => {
      const delta = Math.round((ev.clientX - startX) / pxPerFrame);
      if (mode === 'move') {
        let nextFrom = Math.max(0, Math.min(model.totalFrames - MIN_OVERLAY_FRAMES, item.from + delta));
        if (snapOn && !ev.altKey) nextFrom = snapFrame(nextFrom, snapTargets, threshold);
        nextFrom = Math.max(0, Math.min(model.totalFrames - MIN_OVERLAY_FRAMES, nextFrom));
        latest = {...item, from: nextFrom};
      } else if (mode === 'start') {
        const end = item.from + item.duration;
        let nextFrom = Math.max(0, Math.min(end - MIN_OVERLAY_FRAMES, item.from + delta));
        if (snapOn && !ev.altKey) nextFrom = snapFrame(nextFrom, snapTargets, threshold);
        nextFrom = Math.max(0, Math.min(end - MIN_OVERLAY_FRAMES, nextFrom));
        const shift = nextFrom - item.from;
        const nextDur = end - nextFrom;
        const kfs = item.keyframes?.map(k => ({...k, frame: Math.max(0, Math.min(nextDur, k.frame - shift))}));
        latest = {...item, from: nextFrom, duration: nextDur, ...(kfs?.length ? {keyframes: kfs} : {})};
      } else {
        let nextEnd = Math.max(item.from + MIN_OVERLAY_FRAMES, Math.min(model.totalFrames, item.from + item.duration + delta));
        if (snapOn && !ev.altKey) nextEnd = snapFrame(nextEnd, snapTargets, threshold);
        const nextDur = Math.max(MIN_OVERLAY_FRAMES, nextEnd - item.from);
        const kfs = item.keyframes?.map(k => ({...k, frame: Math.min(nextDur, k.frame)}));
        latest = {...item, duration: nextDur, ...(kfs?.length ? {keyframes: kfs} : {})};
      }
      setOverlayPreview(latest);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setOverlayPreview(null);
      if (latest.from !== item.from || latest.duration !== item.duration) {
        onUpdateOverlay(latest);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const visualOverlays = model.overlays
    .filter(o => o.kind !== 'sfx')
    .map(o => (overlayPreview?.id === o.id ? overlayPreview : o));
  const sfxOverlays = model.overlays
    .filter(o => o.kind === 'sfx')
    .map(o => (overlayPreview?.id === o.id ? overlayPreview : o));
  const selectedOverlay = selectedOverlayId ? model.overlays.find(o => o.id === selectedOverlayId) ?? null : null;
  const canSplitSelected = Boolean(
    selectedOverlay && frame - selectedOverlay.from >= MIN_OVERLAY_FRAMES && selectedOverlay.from + selectedOverlay.duration - frame >= MIN_OVERLAY_FRAMES,
  );

  const playheadX = frame * pxPerFrame;

  return (
    <div className="tl-shell" aria-label="章节时间线">
      <div className="tl-transport">
        <div className="tl-transport-left">
          <button type="button" className="tl-icon-btn" title="回到开头" aria-label="回到开头" onClick={() => onSeek(0)}>
            ⏮
          </button>
          <button type="button" className="tl-icon-btn" title="上一帧 (←)" aria-label="上一帧" onClick={() => onSeek(Math.max(0, frame - 1))}>
            ‹
          </button>
          <button type="button" className="tl-play-btn" title={playing ? '暂停 (Space)' : '播放 (Space)'} aria-label={playing ? '暂停' : '播放'} onClick={onTogglePlay}>
            {playing ? '❚❚' : '▶'}
          </button>
          <button type="button" className="tl-icon-btn" title="下一帧 (→)" aria-label="下一帧" onClick={() => onSeek(Math.min(model.totalFrames - 1, frame + 1))}>
            ›
          </button>
          <span className="tl-timecode" aria-label="当前时间码">
            <b>{formatTimecode(frame)}</b>
            <span> / {formatTimecode(model.totalFrames)}</span>
            <small> · {FPS}fps</small>
          </span>
        </div>
        <div className="tl-transport-right">
          <div className="tl-add-group" role="group" aria-label="添加叠加轨道元素">
            <button type="button" className="tl-chip-btn" disabled={disabled} title="在当前播放头插入文字贴片" onClick={() => onAddOverlay('text')}>
              + 文字
            </button>
            <button type="button" className="tl-chip-btn" disabled={disabled} title="在当前播放头插入高亮框/箭头标注" onClick={() => onAddOverlay('callout')}>
              + 标注
            </button>
            <label className="tl-chip-btn tl-upload-chip" title="上传贴图或 B-roll 图片插入当前位置">
              + 贴图
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                hidden
                disabled={disabled}
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (file) onUploadOverlayMedia(file, 'image');
                  e.target.value = '';
                }}
              />
            </label>
            <label className="tl-chip-btn tl-upload-chip" title="上传短音效 (mp3/wav) 插入当前位置">
              + 音效
              <input
                type="file"
                accept="audio/*"
                hidden
                disabled={disabled}
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (file) onUploadOverlayMedia(file, 'sfx');
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          <div className="tl-history-group">
            <button type="button" className="tl-icon-btn" disabled={disabled || !canUndo} title="撤销 (⌘Z)" aria-label="撤销" onClick={onUndo}>
              ↶
            </button>
            <button type="button" className="tl-icon-btn" disabled={disabled || !canRedo} title="重做 (⌘⇧Z)" aria-label="重做" onClick={onRedo}>
              ↷
            </button>
          </div>
          <button
            type="button"
            className={`tl-chip-btn${snapOn ? ' is-selected' : ''}`}
            title="拖动时自动吸附章节与字幕边界（按住 Alt 临时取消）"
            onClick={() => setSnapOn(v => !v)}
          >
            吸附
          </button>
          <div className="tl-zoom">
            <button type="button" className="tl-icon-btn" aria-label="缩小时间轴" onClick={() => setPxPerSec(p => Math.max(12, Math.round(p * 0.78)))}>
              −
            </button>
            <input
              type="range"
              min={12}
              max={150}
              step={2}
              value={pxPerSec}
              aria-label="时间轴缩放"
              onChange={e => setPxPerSec(Number(e.target.value))}
            />
            <button type="button" className="tl-icon-btn" aria-label="放大时间轴" onClick={() => setPxPerSec(p => Math.min(150, Math.round(p * 1.25)))}>
              +
            </button>
            <button type="button" className="tl-chip-btn" onClick={fitAll}>
              适配
            </button>
          </div>
        </div>
      </div>

      <div className="tl-body">
        <div className="tl-headers">
          <div className="tl-header-cell tl-header-ruler">轨道</div>
          <div className="tl-header-cell tl-h-overlay">
            <span>叠加</span>
            <button
              type="button"
              className={`tl-mini-toggle${showOverlays ? ' is-selected' : ''}`}
              title={showOverlays ? '隐藏叠加轨预览' : '显示叠加轨预览'}
              onClick={onToggleOverlays}
            >
              {showOverlays ? '显' : '隐'}
            </button>
          </div>
          <div className="tl-header-cell tl-h-video">
            <span>画面</span>
            <small>{model.chapters.length} 章</small>
          </div>
          <div className="tl-header-cell tl-h-caption">
            <span>字幕</span>
            <button
              type="button"
              className={`tl-mini-toggle${showCaptions ? ' is-selected' : ''}`}
              title={showCaptions ? '隐藏预览字幕叠加' : '开启预览字幕叠加'}
              onClick={onToggleCaptions}
            >
              {showCaptions ? '显' : '隐'}
            </button>
          </div>
          <div className="tl-header-cell tl-h-voice">
            <span>配音</span>
            <button
              type="button"
              className={`tl-mini-toggle${mutedVoice ? ' is-muted' : ''}`}
              title={mutedVoice ? '取消配音静音' : '静音配音轨'}
              onClick={onToggleMuteVoice}
            >
              {mutedVoice ? '静' : '音'}
            </button>
          </div>
          <div className="tl-header-cell tl-h-sfx">
            <span>音效</span>
            <button
              type="button"
              className={`tl-mini-toggle${mutedSfx ? ' is-muted' : ''}`}
              title={mutedSfx ? '取消音效静音' : '静音音效轨'}
              onClick={onToggleMuteSfx}
            >
              {mutedSfx ? '静' : '音'}
            </button>
          </div>
          <div className="tl-header-cell tl-h-bgm">
            <span>音乐</span>
            {model.bgm && (
              <button
                type="button"
                className={`tl-mini-toggle${mutedBgm ? ' is-muted' : ''}`}
                title={mutedBgm ? '取消音乐静音' : '静音音乐轨'}
                onClick={onToggleMuteBgm}
              >
                {mutedBgm ? '静' : '音'}
              </button>
            )}
          </div>
        </div>

        <div className="tl-scroll" ref={scrollRef}>
          <div className="tl-canvas" style={{width: trackWidth}}>
            {/* Time ruler */}
            <div className="tl-ruler" onPointerDown={startScrub} role="slider" aria-label="时间轴播放头" aria-valuemin={0} aria-valuemax={model.totalFrames} aria-valuenow={frame}>
              {rulerTicks.map(t => (
                <div key={t.sec} className={`tl-tick${t.major ? ' major' : ''}`} style={{left: t.x}}>
                  {t.major && <span>{formatClock(t.sec)}</span>}
                </div>
              ))}
            </div>

            {/* Track 0: Visual Overlays (text, callout, image) with keyframe diamonds */}
            <div className={`tl-lane tl-lane-overlay${showOverlays ? '' : ' is-dim'}`}>
              {visualOverlays.map(ov => {
                const left = ov.from * pxPerFrame;
                const width = Math.max(22, ov.duration * pxPerFrame);
                const isSel = ov.id === selectedOverlayId;
                const tag = ov.kind === 'text' ? 'T' : ov.kind === 'callout' ? '◎' : '🖼';
                return (
                  <div
                    key={ov.id}
                    className={`tl-ov-clip kind-${ov.kind}${isSel ? ' is-selected' : ''}`}
                    style={{left, width}}
                    onPointerDown={e => startOverlayDrag(e, ov, 'move')}
                    onClick={e => {
                      e.stopPropagation();
                      onSelectOverlay(ov.id);
                      setSelectedCaption(null);
                      if (frame < ov.from || frame >= ov.from + ov.duration) onSeek(ov.from);
                    }}
                    title={`${ov.text || ov.file || ov.kind} (${formatTimecode(ov.from)}–${formatTimecode(ov.from + ov.duration)})`}
                  >
                    <div className="tl-ov-edge left" onPointerDown={e => startOverlayDrag(e, ov, 'start')} />
                    <span className="tl-ov-tag">{tag}</span>
                    <span className="tl-ov-text">{ov.text || ov.file || '贴图'}</span>
                    {(ov.keyframes ?? []).map(kf => (
                      <button
                        key={kf.frame}
                        type="button"
                        className="tl-kf-diamond"
                        style={{left: Math.max(4, Math.min(width - 8, kf.frame * pxPerFrame))}}
                        title={`关键帧 +${kf.frame}f`}
                        onPointerDown={e => e.stopPropagation()}
                        onClick={e => {
                          e.stopPropagation();
                          onSelectOverlay(ov.id);
                          onSeek(ov.from + kf.frame);
                        }}
                      />
                    ))}
                    <div className="tl-ov-edge right" onPointerDown={e => startOverlayDrag(e, ov, 'end')} />
                  </div>
                );
              })}
              {!visualOverlays.length && <span className="tl-lane-hint">点击上方「+ 文字 / + 标注 / + 贴图」添加自由叠加层，可在画布上直接拖拽、缩放与打关键帧</span>}
            </div>

            {/* Track 1: Visual scenes */}
            <div className="tl-lane tl-lane-video">
              {model.chapters.map((ch, i) => {
                const effHoldSec = holdPreview?.sceneId === ch.id ? holdPreview.seconds : ch.holdFrames / FPS;
                const effHoldFrames = Math.round(effHoldSec * FPS);
                const left = ch.from * pxPerFrame;
                const width = Math.max(36, (ch.durationFrames + effHoldFrames) * pxPerFrame);
                const holdWidth = effHoldFrames * pxPerFrame;
                const sec = ch.durationFrames / FPS;
                return (
                  <React.Fragment key={ch.id}>
                    {i > 0 && (
                      <button
                        type="button"
                        className={`editor-transition editor-transition-${ch.transition} tl-transition-pin`}
                        style={{left: left - 9}}
                        disabled={disabled}
                        title={ch.transition === 'cut' ? '硬切（点击改为按主题转场）' : '按主题转场（点击改为硬切）'}
                        onClick={e => {
                          e.stopPropagation();
                          onToggleTransition(ch.id, ch.transition === 'cut' ? 'crossfade' : 'cut');
                        }}
                      >
                        {ch.transition === 'cut' ? '|' : '⟋'}
                      </button>
                    )}
                    <div
                      className="tl-scene-slot"
                      style={{left, width}}
                      onDragOver={e => e.preventDefault()}
                      onDrop={e => {
                        e.preventDefault();
                        if (draggingChapter == null || draggingChapter === i) return;
                        onMoveChapter(draggingChapter, i);
                      }}
                    >
                      <button
                        type="button"
                        draggable={!disabled}
                        aria-pressed={i === selected}
                        className="editor-clip tl-scene-clip"
                        data-status={ch.statusKey}
                        onClick={() => {
                          onSelectChapter(i);
                          onSeek(ch.from);
                        }}
                        onDragStart={() => setDraggingChapter(i)}
                        onDragEnd={() => setDraggingChapter(null)}
                      >
                        <div className="tl-scene-top">
                          <b>{i + 1}</b>
                          <span>{ch.label}</span>
                        </div>
                        <small>
                          {sec.toFixed(1)}s{effHoldSec > 0 ? ` +${effHoldSec.toFixed(1)}s` : ''}
                        </small>
                        {holdWidth > 0 && <i className="editor-hold" style={{width: holdWidth}} aria-hidden="true" />}
                      </button>
                      <div
                        className="tl-hold-handle"
                        title="拖动调节章末停留秒数 (0–3s)"
                        onPointerDown={e => startHoldResize(e, ch)}
                      />
                    </div>
                  </React.Fragment>
                );
              })}
            </div>

            {/* Track 2: Captions */}
            <div className={`tl-lane tl-lane-caption${showCaptions ? '' : ' is-dim'}`}>
              {model.chapters.map(ch => {
                const liveList: TimelineCaption[] =
                  captionPreview?.sceneId === ch.id
                    ? captionPreview.captions.map((c, ci) => ({
                        ...c,
                        index: ci,
                        globalStart: ch.from + c.start_frame,
                        globalEnd: ch.from + c.end_frame,
                        estimated: false,
                      }))
                    : ch.captions;
                return liveList.map(cap => {
                  const left = cap.globalStart * pxPerFrame;
                  const width = Math.max(14, (cap.globalEnd - cap.globalStart) * pxPerFrame);
                  const isSel = selectedCaption?.chapterId === ch.id && selectedCaption.index === cap.index;
                  const isActive = frame >= cap.globalStart && frame < cap.globalEnd;
                  return (
                    <div
                      key={`${ch.id}-${cap.index}`}
                      className={`tl-cap-clip${isSel ? ' is-selected' : ''}${isActive ? ' is-playing' : ''}${cap.estimated ? ' is-est' : ''}`}
                      style={{left, width}}
                      title={`${cap.text} (${formatTimecode(cap.globalStart)}–${formatTimecode(cap.globalEnd)})`}
                      onClick={e => {
                        e.stopPropagation();
                        onSelectChapter(ch.index);
                        setSelectedCaption({chapterId: ch.id, index: cap.index});
                        onSeek(cap.globalStart);
                      }}
                    >
                      <div className="tl-cap-edge left" onPointerDown={e => startCaptionResize(e, ch, cap.index, 'start')} />
                      <span className="tl-cap-text">{cap.text}</span>
                      <div className="tl-cap-edge right" onPointerDown={e => startCaptionResize(e, ch, cap.index, 'end')} />
                    </div>
                  );
                });
              })}
            </div>

            {/* Track 3: Voice */}
            <div className={`tl-lane tl-lane-voice${mutedVoice ? ' is-dim' : ''}`}>
              {model.chapters.map(ch => {
                const start = ch.from + ch.audioStartFrame;
                const dur = Math.max(1, ch.durationFrames - ch.audioStartFrame);
                const left = start * pxPerFrame;
                const width = Math.max(20, dur * pxPerFrame);
                return (
                  <div
                    key={ch.id}
                    className={`tl-voice-clip${ch.audioUrl ? '' : ' is-missing'}`}
                    style={{left, width}}
                    title={ch.audioUrl ? `第 ${ch.index + 1} 章配音（${(dur / FPS).toFixed(1)}s）` : `第 ${ch.index + 1} 章尚未配音`}
                    onClick={() => {
                      onSelectChapter(ch.index);
                      onSeek(start);
                    }}
                  >
                    {ch.audioUrl ? (
                      <WaveformSvg url={ch.audioUrl} seed={ch.id} buckets={Math.max(16, Math.min(80, Math.round(width / 5)))} color="#38bdf8" />
                    ) : (
                      <span className="tl-voice-placeholder">待配音</span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Track 4: SFX audio overlays */}
            <div className={`tl-lane tl-lane-sfx${mutedSfx ? ' is-dim' : ''}`}>
              {sfxOverlays.map(ov => {
                const left = ov.from * pxPerFrame;
                const width = Math.max(24, ov.duration * pxPerFrame);
                const isSel = ov.id === selectedOverlayId;
                return (
                  <div
                    key={ov.id}
                    className={`tl-ov-clip kind-sfx${isSel ? ' is-selected' : ''}`}
                    style={{left, width}}
                    onPointerDown={e => startOverlayDrag(e, ov, 'move')}
                    onClick={e => {
                      e.stopPropagation();
                      onSelectOverlay(ov.id);
                      setSelectedCaption(null);
                      onSeek(ov.from);
                    }}
                    title={`音效 ${ov.file ?? ov.id} (${formatTimecode(ov.from)}–${formatTimecode(ov.from + ov.duration)})`}
                  >
                    <div className="tl-ov-edge left" onPointerDown={e => startOverlayDrag(e, ov, 'start')} />
                    <span className="tl-ov-tag">♪</span>
                    <span className="tl-ov-text">{ov.file || '音效'}</span>
                    <div className="tl-ov-edge right" onPointerDown={e => startOverlayDrag(e, ov, 'end')} />
                  </div>
                );
              })}
            </div>

            {/* Track 5: BGM */}
            <div className={`tl-lane tl-lane-bgm${mutedBgm ? ' is-dim' : ''}`}>
              {model.bgm ? (
                <div className="tl-bgm-clip" style={{left: 0, width: Math.max(60, model.totalFrames * pxPerFrame)}}>
                  <WaveformSvg
                    url={model.bgm.url}
                    seed={model.bgm.file}
                    buckets={Math.max(32, Math.min(140, Math.round((model.totalFrames * pxPerFrame) / 6)))}
                    color="#a78bfa"
                  />
                  {model.bgm.fadeFrames > 0 && (
                    <>
                      <i className="tl-bgm-fade left" style={{width: Math.min(80, model.bgm.fadeFrames * pxPerFrame)}} aria-hidden="true" />
                      <i className="tl-bgm-fade right" style={{width: Math.min(80, model.bgm.fadeFrames * pxPerFrame)}} aria-hidden="true" />
                    </>
                  )}
                  <span className="tl-bgm-label">
                    ♪ {model.bgm.file} · 音量 {Math.round(model.bgm.volume * 100)}% · 闪避 {Math.round(model.bgm.duck * 100)}%
                  </span>
                </div>
              ) : (
                <label className="tl-bgm-empty">
                  + 上传背景音乐（mp3 / wav / m4a，≤20MB）
                  <input
                    type="file"
                    accept="audio/*"
                    hidden
                    disabled={disabled}
                    onChange={e => {
                      const file = e.target.files?.[0];
                      if (file) onUploadBgm(file);
                      e.target.value = '';
                    }}
                  />
                </label>
              )}
            </div>

            {/* Global playhead across ruler and all 4 lanes */}
            <div className="tl-playhead" style={{left: playheadX}} onPointerDown={startScrub}>
              <div className="tl-playhead-head" />
              <div className="tl-playhead-line" />
            </div>
          </div>
        </div>
      </div>

      {/* Selected overlay inspector & keyframe bar */}
      {selectedOverlay && (
        <OverlayInspector
          item={selectedOverlay}
          frame={frame}
          disabled={disabled}
          canSplit={canSplitSelected}
          onChange={onUpdateOverlay}
          onSeek={onSeek}
          onSplit={() => onSplitOverlay(selectedOverlay.id)}
          onDelete={() => onDeleteOverlay(selectedOverlay.id)}
          onAskAgent={onAskAgentOverlay ? () => onAskAgentOverlay(selectedOverlay) : undefined}
          onClose={() => onSelectOverlay(null)}
        />
      )}

      {/* Inline selected-caption editor bar */}
      {activeCaptionChapter && selectedCaption && captionDraft && (
        <div className="tl-cap-editor" role="region" aria-label="编辑选中字幕">
          <span className="tl-cap-badge">
            第 {activeCaptionChapter.index + 1} 章 · 字幕 #{selectedCaption.index + 1}
          </span>
          <input
            type="text"
            className="tl-cap-input"
            maxLength={200}
            value={captionDraft.text}
            disabled={disabled}
            aria-label="字幕文字"
            onChange={e => setCaptionDraft(d => (d ? {...d, text: e.target.value} : d))}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitCaptionDraft();
              }
            }}
          />
          <label className="tl-cap-frame">
            入
            <input
              type="number"
              min={0}
              max={activeCaptionChapter.durationFrames - 1}
              value={captionDraft.start}
              disabled={disabled}
              onChange={e => setCaptionDraft(d => (d ? {...d, start: Number(e.target.value)} : d))}
            />
          </label>
          <label className="tl-cap-frame">
            出
            <input
              type="number"
              min={1}
              max={activeCaptionChapter.durationFrames}
              value={captionDraft.end}
              disabled={disabled}
              onChange={e => setCaptionDraft(d => (d ? {...d, end: Number(e.target.value)} : d))}
            />
          </label>
          <button type="button" className="tl-cap-save" disabled={disabled || !captionDraft.text.trim()} onClick={commitCaptionDraft}>
            保存字幕
          </button>
          {activeCaptionChapter.hasCustomCaptions && (
            <button
              type="button"
              className="tl-chip-btn"
              disabled={disabled}
              onClick={() => {
                onResetCaptions(activeCaptionChapter.id);
                setSelectedCaption(null);
              }}
            >
              恢复原稿
            </button>
          )}
          <button type="button" className="tl-icon-btn" aria-label="关闭字幕编辑" onClick={() => setSelectedCaption(null)}>
            ×
          </button>
        </div>
      )}

      {/* BGM quick controls footer */}
      {model.bgm && (
        <div className="editor-music tl-bgm-bar">
          <span>♪ 背景音乐</span>
          <label>
            音量
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              defaultValue={model.bgm.volume}
              disabled={disabled}
              onMouseUp={e => onChangeBgm({volume: Number((e.target as HTMLInputElement).value)})}
              onTouchEnd={e => onChangeBgm({volume: Number((e.target as HTMLInputElement).value)})}
            />
          </label>
          <label>
            说话闪避
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              defaultValue={model.bgm.duck}
              disabled={disabled}
              onMouseUp={e => onChangeBgm({duck: Number((e.target as HTMLInputElement).value)})}
              onTouchEnd={e => onChangeBgm({duck: Number((e.target as HTMLInputElement).value)})}
            />
          </label>
          <label>
            淡入淡出
            <input
              type="range"
              min={0}
              max={5}
              step={0.5}
              defaultValue={model.bgm.fadeSeconds}
              disabled={disabled}
              onMouseUp={e => onChangeBgm({fade: Number((e.target as HTMLInputElement).value)})}
              onTouchEnd={e => onChangeBgm({fade: Number((e.target as HTMLInputElement).value)})}
            />
            <small>{model.bgm.fadeSeconds.toFixed(1)}s</small>
          </label>
          <button type="button" className="link-button" disabled={disabled} onClick={onRemoveBgm}>
            移除
          </button>
        </div>
      )}
    </div>
  );
}
