'use client';
// Live 30fps Remotion Player preview for the right-hand editor. Renders every chapter (rendered MP4 or live themed
// motion preview when unrendered), 18-frame crossfade handovers, end-of-chapter holds, live captions, voice tracks,
// and auto-ducked background music in sync with the multi-track timeline.
import React, {useEffect, useMemo} from 'react';
import {Player, type PlayerRef} from '@remotion/player';
import {AbsoluteFill, Audio, Easing, Html5Video, Img, Sequence, interpolate, useCurrentFrame} from 'remotion';
import {
  bgmVolumeAtFrame,
  captionAtFrame,
  evaluateOverlay,
  FPS,
  HANDOVER_FRAMES,
  overlayMediaUrl,
  type OverlayItem,
  type TimelineChapter,
  type TimelineModel,
} from '../../lib/timeline';
import {
  LiveSceneRenderer,
  type KitTheme,
  type LiveStage,
  liveStage,
  type LiveSceneEntry,
  type LiveScenesBundle,
} from './LiveSceneRenderer';
import {handoverStyle} from '../../../../packages/scene-themes/src/backdrop';

export type PreviewTheme = {
  background: string;
  surface: string;
  foreground: string;
  accent: string;
  dark: boolean;
};

const DEFAULT_THEME: PreviewTheme = {
  background: '#0d1117',
  surface: '#161b22',
  foreground: '#f0f6fc',
  accent: '#38bdf8',
  dark: true,
};

function fallbackKitTheme(theme: PreviewTheme): KitTheme {
  return {
    background: theme.background,
    surface: theme.surface,
    surface2: theme.surface,
    foreground: theme.foreground,
    muted: theme.dark ? '#8b949e' : '#475569',
    faint: theme.dark ? '#484f58' : '#94a3b8',
    rule: theme.dark ? '#21262d' : '#cbd5e1',
    accent: theme.accent,
    accentSoft: `${theme.accent}1f`,
    secondary: '#a78bfa',
    positive: '#34d399',
    negative: '#fb7185',
    fontDisplay: '"Noto Sans SC", sans-serif',
    fontBody: '"Noto Sans SC", sans-serif',
    fontMono: '"JetBrains Mono", "Noto Sans SC", monospace',
    radius: 12,
    ruleWidth: 2,
    ruleDash: 'none',
    dark: theme.dark,
  };
}

export function shouldPreferLiveScene(chapter: TimelineChapter, entry: LiveSceneEntry | undefined): boolean {
  if (!chapter.videoUrl) return true;
  // When the Agent writes or updates a custom scenes/chapter-N.tsx after the last MP4 render, preview live code immediately.
  if (entry?.source_kind === 'workspace' && entry.mtime) {
    const renderedAt = chapter.job?.created_at ? Date.parse(chapter.job.created_at) / 1000 : 0;
    if (!renderedAt || entry.mtime > renderedAt + 1) return true;
  }
  return false;
}

function splitCaptionLines(text: string): string[] {
  const explicit = text.split(/\r?\n/).filter(Boolean);
  if (explicit.length > 1) return explicit.slice(0, 2);
  const chars = Array.from(text.trim());
  if (chars.length <= 22) return [text.trim()];
  const mid = Math.ceil(chars.length / 2);
  return [chars.slice(0, mid).join(''), chars.slice(mid).join('')];
}

function CaptionBar({
  text,
  style,
  theme,
  captionColors,
  opaqueMask,
}: {
  text: string;
  style: {position: 'bottom' | 'raised'; size: number};
  theme: PreviewTheme;
  captionColors?: {background: string; foreground: string};
  opaqueMask: boolean;
}) {
  const size = style.size ?? 30;
  const bottom = style.position === 'raised' ? 64 : 4;
  const bg = opaqueMask
    ? theme.background
    : captionColors?.background || (theme.dark ? 'rgba(9, 12, 18, 0.84)' : 'rgba(255, 255, 255, 0.88)');
  const fg = captionColors?.foreground || theme.foreground;
  const lines = splitCaptionLines(text);
  return (
    <div
      style={{
        position: 'absolute',
        left: opaqueMask ? 0 : 80,
        right: opaqueMask ? 0 : 80,
        bottom: opaqueMask ? 0 : bottom,
        paddingBottom: opaqueMask ? bottom : 0,
        minHeight: Math.round(size * 3.2),
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        fontSize: size,
        lineHeight: `${Math.round(size * 1.5)}px`,
        color: fg,
        background: bg,
        fontFamily: '"Noto Sans SC", system-ui, sans-serif',
        fontWeight: 500,
        pointerEvents: 'none',
      }}
    >
      <div style={{padding: '0 48px'}}>
        {lines.map((line, idx) => (
          <div key={idx} style={{whiteSpace: 'pre'}}>
            {line}
          </div>
        ))}
      </div>
    </div>
  );
}

function ChapterVisual({
  chapter,
  theme,
  kitTheme,
  stage,
  captionColors,
  liveEntry,
  captionStyle,
  showCaptionOverlay,
  mutedVoice,
  onAskAgent,
}: {
  chapter: TimelineChapter;
  theme: PreviewTheme;
  kitTheme: KitTheme;
  stage: LiveStage;
  captionColors?: {background: string; foreground: string};
  liveEntry?: LiveSceneEntry;
  captionStyle: {position: 'bottom' | 'raised'; size: number};
  showCaptionOverlay: boolean;
  mutedVoice: boolean;
  onAskAgent?: (prompt: string) => void;
}) {
  const now = useCurrentFrame();
  const clamped = Math.min(now, Math.max(0, chapter.durationFrames - 1));
  const activeCue = captionAtFrame(chapter, now);
  const useLive = shouldPreferLiveScene(chapter, liveEntry);
  // Rendered chapter videos already burn in original measured captions. Draw live overlay when rendering live scene,
  // when user overrode captions/style on the timeline, or when caption track is toggled on for live editing feedback.
  const drawCaption = Boolean(activeCue) && (useLive || chapter.hasCustomCaptions || showCaptionOverlay);
  // Mute the <Video> audio whenever we play the dedicated voice <Audio> track or when voice track is muted.
  const muteVideo = mutedVoice || Boolean(chapter.audioUrl);
  const timing = useMemo(
    () => ({
      durationInFrames: chapter.durationFrames,
      cues: chapter.captions.map(c => ({start: c.start_frame, end: c.end_frame})),
    }),
    [chapter.durationFrames, chapter.captions],
  );

  return (
    <AbsoluteFill>
      {!useLive && chapter.videoUrl ? (
        <Html5Video
          src={chapter.videoUrl}
          muted={muteVideo}
          volume={muteVideo ? 0 : chapter.voiceVolume}
          style={{width: '100%', height: '100%', objectFit: 'contain', background: theme.background}}
        />
      ) : (
        <LiveSceneRenderer
          entry={liveEntry}
          chapterIndex={chapter.index}
          frame={clamped}
          fps={FPS}
          theme={kitTheme}
          stage={stage}
          timing={timing}
          onAskAgent={onAskAgent}
        />
      )}
      {chapter.audioUrl && !mutedVoice && chapter.voiceVolume > 0 && (
        <Sequence
          from={chapter.audioStartFrame}
          durationInFrames={Math.max(1, chapter.durationFrames - chapter.audioStartFrame)}
          layout="none"
        >
          <Audio src={chapter.audioUrl} volume={chapter.voiceVolume} />
        </Sequence>
      )}
      {drawCaption && activeCue && (
        <CaptionBar
          text={activeCue.text}
          style={captionStyle}
          theme={theme}
          captionColors={captionColors}
          opaqueMask={Boolean(!useLive && chapter.videoUrl && (chapter.hasCustomCaptions || showCaptionOverlay))}
        />
      )}
      {now >= chapter.durationFrames && chapter.holdFrames > 0 && (
        <div
          style={{
            position: 'absolute',
            top: 28,
            right: 32,
            padding: '8px 16px',
            borderRadius: 999,
            background: 'rgba(15, 23, 42, 0.72)',
            border: '1px solid rgba(255, 255, 255, 0.16)',
            color: '#e2e8f0',
            fontSize: 22,
            fontFamily: 'monospace',
          }}
        >
          章末停留 +{(chapter.holdFrames / FPS).toFixed(1)}s
        </div>
      )}
    </AbsoluteFill>
  );
}

function HandoverFade({
  chapter,
  theme,
  kitTheme,
  stage,
  liveEntry,
}: {
  chapter: TimelineChapter;
  theme: PreviewTheme;
  kitTheme: KitTheme;
  stage: LiveStage;
  liveEntry?: LiveSceneEntry;
}) {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [0, HANDOVER_FRAMES], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.inOut(Easing.sin),
  });
  const useLive = shouldPreferLiveScene(chapter, liveEntry);
  const timing = useMemo(
    () => ({
      durationInFrames: chapter.durationFrames,
      cues: chapter.captions.map(c => ({start: c.start_frame, end: c.end_frame})),
    }),
    [chapter.durationFrames, chapter.captions],
  );
  return (
    <AbsoluteFill style={{...handoverStyle(stage.transition, p), pointerEvents: 'none'}}>
      {!useLive && chapter.videoUrl ? (
        <Html5Video
          src={chapter.videoUrl}
          muted
          startFrom={Math.max(0, chapter.durationFrames - 2)}
          style={{width: '100%', height: '100%', objectFit: 'contain', background: theme.background}}
        />
      ) : (
        <LiveSceneRenderer
          entry={liveEntry}
          chapterIndex={chapter.index}
          frame={Math.max(0, chapter.durationFrames - 1)}
          fps={FPS}
          theme={kitTheme}
          stage={stage}
          timing={timing}
        />
      )}
    </AbsoluteFill>
  );
}

function LiveOverlayVisual({
  item,
  projectId,
  mutedSfx,
}: {
  item: OverlayItem;
  projectId: string;
  mutedSfx: boolean;
}) {
  const frame = useCurrentFrame();
  if (item.kind === 'sfx') {
    if (!item.file || mutedSfx) return null;
    return <Audio src={overlayMediaUrl(projectId, item.file)} volume={item.volume ?? 0.85} />;
  }
  const ev = evaluateOverlay(item, frame);
  const color = item.color || '#38bdf8';
  const wPx = Math.round((item.width / 100) * 1920);
  const hPx = item.height ? Math.round((item.height / 100) * 1080) : undefined;
  const style: React.CSSProperties = {
    position: 'absolute',
    left: `${ev.x}%`,
    top: `${ev.y}%`,
    width: wPx,
    ...(hPx ? {height: hPx} : {}),
    transform: `translate(-50%, -50%) translateY(${ev.translateY}px) rotate(${ev.rotation}deg) scale(${ev.scale})`,
    opacity: ev.opacity,
    pointerEvents: 'none',
    fontFamily: '"Noto Sans SC", system-ui, sans-serif',
  };
  if (item.kind === 'image' && item.file) {
    return (
      <div style={{...style, borderRadius: 16, overflow: 'hidden', boxShadow: '0 16px 40px rgba(0,0,0,0.45)'}}>
        <Img src={overlayMediaUrl(projectId, item.file)} style={{width: '100%', height: hPx ? '100%' : 'auto', objectFit: 'cover', display: 'block'}} />
      </div>
    );
  }
  if (item.kind === 'callout') {
    const shape = item.shape ?? 'box';
    if (shape === 'arrow-right' || shape === 'arrow-down') {
      const down = shape === 'arrow-down';
      return (
        <div style={{...style, display: 'flex', flexDirection: down ? 'column' : 'row', alignItems: 'center', justifyContent: 'center', gap: 14}}>
          {item.text && (
            <span
              style={{
                padding: '10px 18px',
                borderRadius: 10,
                background: item.bg || 'rgba(15,23,42,0.88)',
                color: '#f8fafc',
                border: `2px solid ${color}`,
                fontSize: item.fontSize ?? 32,
                fontWeight: 700,
                whiteSpace: 'nowrap',
              }}
            >
              {item.text}
            </span>
          )}
          <svg width={down ? 60 : 140} height={down ? 120 : 60} viewBox={down ? '0 0 60 120' : '0 0 140 60'}>
            {down ? (
              <path d="M30 8 L30 98 M12 80 L30 104 L48 80" stroke={color} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            ) : (
              <path d="M8 30 L120 30 M102 12 L126 30 L102 48" stroke={color} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            )}
          </svg>
        </div>
      );
    }
    if (shape === 'badge') {
      return (
        <div
          style={{
            ...style,
            width: 'auto',
            maxWidth: wPx,
            padding: '12px 26px',
            borderRadius: 999,
            background: item.bg || color,
            color: '#09090b',
            fontSize: item.fontSize ?? 32,
            fontWeight: 800,
            textAlign: 'center',
            boxShadow: '0 12px 28px rgba(0,0,0,0.35)',
          }}
        >
          {item.text || '重点'}
        </div>
      );
    }
    return (
      <div
        style={{
          ...style,
          height: hPx ?? 180,
          borderRadius: 16,
          border: `4px solid ${color}`,
          background: item.bg || 'rgba(56,189,248,0.12)',
          boxSizing: 'border-box',
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'flex-start',
          padding: '10px 16px',
        }}
      >
        {item.text && (
          <span style={{padding: '4px 12px', borderRadius: 8, background: color, color: '#09090b', fontSize: Math.max(22, (item.fontSize ?? 30) - 4), fontWeight: 700}}>
            {item.text}
          </span>
        )}
      </div>
    );
  }
  return (
    <div
      style={{
        ...style,
        padding: '16px 24px',
        borderRadius: 14,
        background: item.bg || 'rgba(15,23,42,0.84)',
        border: `1px solid ${color}66`,
        color: item.color || '#f8fafc',
        fontSize: item.fontSize ?? 42,
        fontWeight: 700,
        lineHeight: 1.35,
        textAlign: 'center',
        boxSizing: 'border-box',
        boxShadow: '0 14px 36px rgba(0,0,0,0.4)',
      }}
    >
      {item.text || '文字贴片'}
    </div>
  );
}

export type CompositionProps = {
  model: TimelineModel;
  theme: PreviewTheme;
  liveScenes: LiveScenesBundle | null;
  mutedVoice: boolean;
  mutedBgm: boolean;
  mutedSfx: boolean;
  showCaptions: boolean;
  showOverlays: boolean;
  forceLiveCaptionMask: boolean;
  onAskAgent?: (prompt: string) => void;
};

export const CoursePreviewComposition: React.FC<CompositionProps> = ({
  model,
  theme,
  liveScenes,
  mutedVoice,
  mutedBgm,
  mutedSfx,
  showCaptions,
  showOverlays,
  forceLiveCaptionMask,
  onAskAgent,
}) => {
  const kitTheme = useMemo(() => liveScenes?.theme ?? fallbackKitTheme(theme), [liveScenes, theme]);
  const stage = useMemo(() => liveStage(liveScenes), [liveScenes]);
  const captionColors = liveScenes?.caption;

  return (
    <AbsoluteFill style={{background: kitTheme.background, overflow: 'hidden'}}>
      {model.chapters.map((chapter, i) => (
        <React.Fragment key={chapter.id}>
          {i > 0 && chapter.transition !== 'cut' && stage.transition !== 'cut' && (
            <Sequence from={chapter.from} durationInFrames={Math.min(HANDOVER_FRAMES, chapter.durationFrames)} layout="none">
              <HandoverFade
                chapter={model.chapters[i - 1]}
                theme={theme}
                kitTheme={kitTheme}
                stage={stage}
                liveEntry={liveScenes?.chapters?.[model.chapters[i - 1].id]}
              />
            </Sequence>
          )}
          <Sequence from={chapter.from} durationInFrames={chapter.totalFrames}>
            <ChapterVisual
              chapter={chapter}
              theme={theme}
              kitTheme={kitTheme}
              stage={stage}
              captionColors={captionColors}
              liveEntry={liveScenes?.chapters?.[chapter.id]}
              captionStyle={model.captionStyle}
              showCaptionOverlay={showCaptions && forceLiveCaptionMask}
              mutedVoice={mutedVoice}
              onAskAgent={onAskAgent}
            />
          </Sequence>
        </React.Fragment>
      ))}
      {model.overlays.map(item => {
        if (item.kind !== 'sfx' && !showOverlays) return null;
        return (
          <Sequence key={item.id} from={item.from} durationInFrames={Math.max(1, item.duration)} layout="none">
            <LiveOverlayVisual item={item} projectId={model.projectId} mutedSfx={mutedSfx} />
          </Sequence>
        );
      })}
      {model.bgm && !mutedBgm && (
        <Audio src={model.bgm.url} volume={f => bgmVolumeAtFrame(model, f)} loop />
      )}
    </AbsoluteFill>
  );
};

export function RemotionPreview({
  playerRef,
  model,
  theme,
  liveScenes,
  mutedVoice,
  mutedBgm,
  mutedSfx,
  showCaptions,
  showOverlays,
  forceLiveCaptionMask,
  onFrame,
  onPlayingChange,
  onAskAgent,
  stageOverlay,
}: {
  playerRef: React.RefObject<PlayerRef | null>;
  model: TimelineModel;
  theme?: PreviewTheme;
  liveScenes?: LiveScenesBundle | null;
  mutedVoice: boolean;
  mutedBgm: boolean;
  mutedSfx: boolean;
  showCaptions: boolean;
  showOverlays: boolean;
  forceLiveCaptionMask: boolean;
  onFrame: (frame: number) => void;
  onPlayingChange: (playing: boolean) => void;
  onAskAgent?: (prompt: string) => void;
  stageOverlay?: React.ReactNode;
}) {
  const safeTheme = theme ?? DEFAULT_THEME;
  const inputProps = useMemo<CompositionProps>(
    () => ({
      model,
      theme: safeTheme,
      liveScenes: liveScenes ?? null,
      mutedVoice,
      mutedBgm,
      mutedSfx,
      showCaptions,
      showOverlays,
      forceLiveCaptionMask,
      onAskAgent,
    }),
    [model, safeTheme, liveScenes, mutedVoice, mutedBgm, mutedSfx, showCaptions, showOverlays, forceLiveCaptionMask, onAskAgent],
  );

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const handleFrame = (e: {detail: {frame: number}}) => onFrame(e.detail.frame);
    const handlePlay = () => onPlayingChange(true);
    const handlePause = () => onPlayingChange(false);
    const handleEnded = () => onPlayingChange(false);
    player.addEventListener('frameupdate', handleFrame);
    player.addEventListener('play', handlePlay);
    player.addEventListener('pause', handlePause);
    player.addEventListener('ended', handleEnded);
    return () => {
      player.removeEventListener('frameupdate', handleFrame);
      player.removeEventListener('play', handlePlay);
      player.removeEventListener('pause', handlePause);
      player.removeEventListener('ended', handleEnded);
    };
  }, [playerRef, onFrame, onPlayingChange]);

  return (
    <div className="rm-player-frame">
      <div className="rm-stage-box">
        <Player
          ref={playerRef}
          component={CoursePreviewComposition}
          inputProps={inputProps}
          durationInFrames={Math.max(1, model.totalFrames)}
          compositionWidth={1920}
          compositionHeight={1080}
          fps={FPS}
          style={{width: '100%', height: '100%', background: safeTheme.background}}
          controls={false}
          clickToPlay
          spaceKeyToPlayOrPause={false}
          acknowledgeRemotionLicense
        />
        {stageOverlay}
      </div>
    </div>
  );
}
