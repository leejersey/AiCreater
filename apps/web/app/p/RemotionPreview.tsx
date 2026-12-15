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

function splitCaptionLines(text: string): string[] {
  const explicit = text.split(/\r?\n/).filter(Boolean);
  if (explicit.length > 1) return explicit.slice(0, 2);
  const chars = Array.from(text.trim());
  if (chars.length <= 22) return [text.trim()];
  const mid = Math.ceil(chars.length / 2);
  return [chars.slice(0, mid).join(''), chars.slice(mid).join('')];
}

function DraftSceneStage({chapter, theme, frame}: {chapter: TimelineChapter; theme: PreviewTheme; frame: number}) {
  const enter = interpolate(frame, [0, 14], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic)});
  const bodyIn = interpolate(frame, [6, 22], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic)});
  const progress = Math.min(1, frame / Math.max(1, chapter.durationFrames));
  const headline = chapter.contentSummary || chapter.row.scene.narration.text.slice(0, 32);
  const sub = chapter.row.scene.narration.text;
  const muted = theme.dark ? 'rgba(240, 246, 252, 0.65)' : 'rgba(15, 23, 42, 0.65)';
  const rule = theme.dark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.1)';

  return (
    <AbsoluteFill style={{background: theme.background, color: theme.foreground, fontFamily: '"Noto Sans SC", system-ui, sans-serif'}}>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          bottom: 100,
          opacity: 0.45,
          backgroundImage: `linear-gradient(${rule} 1px, transparent 1px), linear-gradient(90deg, ${rule} 1px, transparent 1px)`,
          backgroundSize: '64px 64px',
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 120,
          top: 120,
          right: 120,
          bottom: 180,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          gap: 28,
        }}
      >
        <div style={{display: 'flex', alignItems: 'center', gap: 18, opacity: enter, transform: `translateY(${(1 - enter) * 18}px)`}}>
          <span
            style={{
              padding: '8px 20px',
              borderRadius: 999,
              background: `${theme.accent}22`,
              border: `2px solid ${theme.accent}`,
              color: theme.accent,
              fontSize: 28,
              fontWeight: 700,
              letterSpacing: '0.04em',
            }}
          >
            第 {chapter.index + 1} 章
          </span>
          <span style={{fontSize: 28, color: muted, fontWeight: 500}}>
            {chapter.layoutTitle ? `版式 · ${chapter.layoutTitle}` : chapter.statusLabel}
          </span>
          <span
            style={{
              marginLeft: 'auto',
              fontSize: 24,
              color: muted,
              padding: '6px 16px',
              borderRadius: 8,
              background: theme.surface,
              border: `1px solid ${rule}`,
            }}
          >
            草稿实时预览（渲染后显示成片画面）
          </span>
        </div>

        <div
          style={{
            fontSize: headline.length > 22 ? 56 : 72,
            fontWeight: 800,
            lineHeight: 1.24,
            opacity: enter,
            transform: `translateY(${(1 - enter) * 24}px)`,
          }}
        >
          {headline}
        </div>

        <div
          style={{
            padding: '28px 34px',
            borderRadius: 18,
            background: theme.surface,
            border: `1px solid ${rule}`,
            borderLeft: `6px solid ${theme.accent}`,
            fontSize: 34,
            lineHeight: 1.6,
            color: muted,
            opacity: bodyIn,
            transform: `translateY(${(1 - bodyIn) * 16}px)`,
          }}
        >
          {sub.length > 130 ? `${sub.slice(0, 130)}…` : sub}
        </div>

        <div style={{height: 6, borderRadius: 999, background: rule, overflow: 'hidden', marginTop: 10}}>
          <div style={{width: `${progress * 100}%`, height: '100%', background: theme.accent}} />
        </div>
      </div>
    </AbsoluteFill>
  );
}

function CaptionBar({
  text,
  style,
  theme,
  opaqueMask,
}: {
  text: string;
  style: {position: 'bottom' | 'raised'; size: number};
  theme: PreviewTheme;
  opaqueMask: boolean;
}) {
  const size = style.size ?? 30;
  const bottom = style.position === 'raised' ? 64 : 4;
  const bg = opaqueMask ? theme.background : theme.dark ? 'rgba(9, 12, 18, 0.84)' : 'rgba(255, 255, 255, 0.88)';
  const fg = theme.foreground;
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
  captionStyle,
  showCaptionOverlay,
  mutedVoice,
}: {
  chapter: TimelineChapter;
  theme: PreviewTheme;
  captionStyle: {position: 'bottom' | 'raised'; size: number};
  showCaptionOverlay: boolean;
  mutedVoice: boolean;
}) {
  const now = useCurrentFrame();
  const clamped = Math.min(now, Math.max(0, chapter.durationFrames - 1));
  const activeCue = captionAtFrame(chapter, now);
  // Rendered chapter videos already burn in original measured captions. Draw live overlay when unrendered, when user
  // overrode captions/style on the timeline, or when caption track is toggled on for live editing feedback.
  const drawCaption = Boolean(activeCue) && (!chapter.videoUrl || chapter.hasCustomCaptions || showCaptionOverlay);
  // Mute the <Video> audio whenever we play the dedicated voice <Audio> track or when voice track is muted.
  const muteVideo = mutedVoice || Boolean(chapter.audioUrl);

  return (
    <AbsoluteFill>
      {chapter.videoUrl ? (
        <Html5Video
          src={chapter.videoUrl}
          muted={muteVideo}
          volume={muteVideo ? 0 : chapter.voiceVolume}
          style={{width: '100%', height: '100%', objectFit: 'contain', background: theme.background}}
        />
      ) : (
        <DraftSceneStage chapter={chapter} theme={theme} frame={clamped} />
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
          opaqueMask={Boolean(chapter.videoUrl && (chapter.hasCustomCaptions || showCaptionOverlay))}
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

function HandoverFade({chapter, theme}: {chapter: TimelineChapter; theme: PreviewTheme}) {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, HANDOVER_FRAMES], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.inOut(Easing.sin),
  });
  return (
    <AbsoluteFill style={{opacity, pointerEvents: 'none'}}>
      {chapter.videoUrl ? (
        <Html5Video
          src={chapter.videoUrl}
          muted
          startFrom={Math.max(0, chapter.durationFrames - 2)}
          style={{width: '100%', height: '100%', objectFit: 'contain', background: theme.background}}
        />
      ) : (
        <DraftSceneStage chapter={chapter} theme={theme} frame={Math.max(0, chapter.durationFrames - 1)} />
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
  mutedVoice: boolean;
  mutedBgm: boolean;
  mutedSfx: boolean;
  showCaptions: boolean;
  showOverlays: boolean;
  forceLiveCaptionMask: boolean;
};

export const CoursePreviewComposition: React.FC<CompositionProps> = ({
  model,
  theme,
  mutedVoice,
  mutedBgm,
  mutedSfx,
  showCaptions,
  showOverlays,
  forceLiveCaptionMask,
}) => {
  return (
    <AbsoluteFill style={{background: theme.background, overflow: 'hidden'}}>
      {model.chapters.map((chapter, i) => (
        <React.Fragment key={chapter.id}>
          {i > 0 && chapter.transition !== 'cut' && (
            <Sequence from={chapter.from} durationInFrames={Math.min(HANDOVER_FRAMES, chapter.durationFrames)} layout="none">
              <HandoverFade chapter={model.chapters[i - 1]} theme={theme} />
            </Sequence>
          )}
          <Sequence from={chapter.from} durationInFrames={chapter.totalFrames}>
            <ChapterVisual
              chapter={chapter}
              theme={theme}
              captionStyle={model.captionStyle}
              showCaptionOverlay={showCaptions && forceLiveCaptionMask}
              mutedVoice={mutedVoice}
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
  mutedVoice,
  mutedBgm,
  mutedSfx,
  showCaptions,
  showOverlays,
  forceLiveCaptionMask,
  onFrame,
  onPlayingChange,
  stageOverlay,
}: {
  playerRef: React.RefObject<PlayerRef | null>;
  model: TimelineModel;
  theme?: PreviewTheme;
  mutedVoice: boolean;
  mutedBgm: boolean;
  mutedSfx: boolean;
  showCaptions: boolean;
  showOverlays: boolean;
  forceLiveCaptionMask: boolean;
  onFrame: (frame: number) => void;
  onPlayingChange: (playing: boolean) => void;
  stageOverlay?: React.ReactNode;
}) {
  const safeTheme = theme ?? DEFAULT_THEME;
  const inputProps = useMemo<CompositionProps>(
    () => ({model, theme: safeTheme, mutedVoice, mutedBgm, mutedSfx, showCaptions, showOverlays, forceLiveCaptionMask}),
    [model, safeTheme, mutedVoice, mutedBgm, mutedSfx, showCaptions, showOverlays, forceLiveCaptionMask],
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
