'use client';
// Shows compiled Scene components (17 built-in layouts + custom workspace Scene.tsx) at 30fps inside @remotion/player.
// The scene code itself runs in a sandboxed iframe (apps/web/live-runtime), never in this page.
import React from 'react';
import * as Remotion from 'remotion';
import type {KitTheme} from '../../../../packages/scene-kit/kit';

export type {KitTheme};

export type LiveSceneDecoration = 'none' | 'grid' | 'grain' | 'scanlines';

export type LiveSceneEntry = {
  scene_id: string;
  source_kind: 'workspace' | 'layout' | 'auto';
  layout_id: string | null;
  label: string;
  source_path: string | null;
  mtime: number | null;
  sha256: string;
  code: string | null;
  error: string | null;
};

export type LiveScenesBundle = {
  theme: KitTheme;
  decoration: LiveSceneDecoration;
  caption: {background: string; foreground: string};
  theme_id: string;
  theme_name: string;
  chapters: Record<string, LiveSceneEntry>;
};

export type SceneTiming = {
  durationInFrames: number;
  cues: {start: number; end: number}[];
};

/** Runs one compiled Scene in a sandboxed iframe (opaque origin: no cookies, no storage, no access to this page or the
 *  API), sized 1920×1080 like the composition; the frame and props are posted on every frame. Errors come back as
 *  messages and are shown here. Agent-written code never runs in this page. */
function SandboxedScene({entry, props, onError}: {entry: LiveSceneEntry; props: Omit<SceneProps, 'width' | 'height'>; onError: (message: string) => void}) {
  const frameRef = React.useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow) return;
      const data = event.data as {type?: string; sha256?: string; message?: string};
      if (data?.type === 'ready') setReady(true);
      else if (data?.type === 'error' && data.sha256 === entry.sha256 && typeof data.message === 'string') onError(data.message);
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [entry.sha256, onError]);
  React.useEffect(() => {
    if (ready) frameRef.current?.contentWindow?.postMessage({type: 'scene', sha256: entry.sha256, code: entry.code}, '*');
  }, [ready, entry.sha256, entry.code]);
  React.useEffect(() => {
    if (ready) frameRef.current?.contentWindow?.postMessage({type: 'frame', props}, '*');
  });
  return <iframe ref={frameRef} title="实时画面" src="/live-runtime/frame.html" sandbox="allow-scripts"
    // The same color-scheme on both sides: otherwise Chrome paints an opaque backdrop behind a cross-origin frame.
    style={{position: 'absolute', left: 0, top: 0, width: 1920, height: 1080, border: 0, background: 'transparent', colorScheme: 'normal', pointerEvents: 'none'}}/>;
}

type SceneProps = {frame: number; fps: number; width: number; height: number; theme: KitTheme; timing: SceneTiming};

const CAPTION_TOP = 980;

function ThemeDecoration({decoration, rule}: {decoration: LiveSceneDecoration; rule: string}) {
  if (decoration === 'none') return null;
  const area: React.CSSProperties = {position: 'absolute', left: 0, top: 0, width: 1920, height: CAPTION_TOP, pointerEvents: 'none'};
  if (decoration === 'grid') {
    return (
      <div
        style={{
          ...area,
          opacity: 0.5,
          backgroundImage: `linear-gradient(${rule} 1px, transparent 1px), linear-gradient(90deg, ${rule} 1px, transparent 1px)`,
          backgroundSize: '64px 64px',
        }}
      />
    );
  }
  if (decoration === 'scanlines') {
    return (
      <div
        style={{
          ...area,
          height: 1080,
          opacity: 0.35,
          backgroundImage: 'repeating-linear-gradient(0deg, rgba(0,0,0,0.55) 0px, rgba(0,0,0,0.55) 1px, transparent 1px, transparent 4px)',
        }}
      />
    );
  }
  return (
    <svg style={area} width={1920} height={CAPTION_TOP}>
      <filter id="live-theme-grain">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={2} seed={7} stitchTiles="stitch" />
        <feColorMatrix type="saturate" values="0" />
      </filter>
      <rect width="100%" height="100%" filter="url(#live-theme-grain)" opacity={0.07} />
    </svg>
  );
}

function SceneErrorCard({
  chapterIndex,
  sourcePath,
  message,
  theme,
  onAskFix,
}: {
  chapterIndex: number;
  sourcePath: string | null;
  message: string;
  theme: KitTheme;
  onAskFix?: () => void;
}) {
  return (
    <Remotion.AbsoluteFill
      style={{
        background: theme.background,
        color: theme.foreground,
        fontFamily: theme.fontBody,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 96,
      }}
    >
      <div
        style={{
          maxWidth: 1200,
          width: '100%',
          padding: '44px 52px',
          borderRadius: 20,
          background: theme.surface,
          border: `2px solid ${theme.negative}`,
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.45)',
          display: 'flex',
          flexDirection: 'column',
          gap: 24,
        }}
      >
        <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16}}>
          <span
            style={{
              padding: '8px 18px',
              borderRadius: 999,
              background: `${theme.negative}24`,
              color: theme.negative,
              fontSize: 26,
              fontWeight: 700,
            }}
          >
            第 {chapterIndex + 1} 章实时画面报错{sourcePath ? ` · ${sourcePath}` : ''}
          </span>
          {onAskFix && (
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                onAskFix();
              }}
              style={{
                padding: '12px 26px',
                borderRadius: 12,
                border: `2px solid ${theme.accent}`,
                background: theme.accent,
                color: '#09090b',
                fontSize: 26,
                fontWeight: 700,
                cursor: 'pointer',
                pointerEvents: 'auto',
              }}
            >
              ✦ 发给 Agent 修复
            </button>
          )}
        </div>
        <pre
          style={{
            margin: 0,
            padding: '24px 28px',
            borderRadius: 12,
            background: theme.background,
            border: `1px solid ${theme.rule}`,
            color: theme.foreground,
            fontFamily: theme.fontMono,
            fontSize: 24,
            lineHeight: 1.55,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            maxHeight: 340,
            overflow: 'hidden',
          }}
        >
          {message.slice(0, 420)}
        </pre>
      </div>
    </Remotion.AbsoluteFill>
  );
}

export function LiveSceneRenderer({
  entry,
  chapterIndex,
  frame,
  fps,
  theme,
  decoration,
  timing,
  onAskAgent,
}: {
  entry: LiveSceneEntry | undefined;
  chapterIndex: number;
  frame: number;
  fps: number;
  theme: KitTheme;
  decoration: LiveSceneDecoration;
  timing: SceneTiming;
  onAskAgent?: (prompt: string) => void;
}) {
  const buildFixPrompt = (errMsg: string) => {
    const loc = entry?.source_path ? `（文件 ${entry.source_path}）` : '';
    return `第 ${chapterIndex + 1} 章的实时预览画面${loc}渲染报错，请帮我修复：\n\`\`\`\n${errMsg.slice(0, 320)}\n\`\`\``;
  };
  // An error the sandbox reported for this version of the scene (cleared when the scene changes).
  const [failure, setFailure] = React.useState<{sha256: string; message: string} | null>(null);
  const onError = React.useCallback((message: string) => setFailure({sha256: entry?.sha256 ?? '', message}), [entry?.sha256]);

  if (!entry) {
    return (
      <Remotion.AbsoluteFill style={{background: theme.background}}>
        <ThemeDecoration decoration={decoration} rule={theme.rule} />
      </Remotion.AbsoluteFill>
    );
  }
  const errMsg = entry.error || (!entry.code ? '实时场景编译结果为空' : failure?.sha256 === entry.sha256 ? failure.message : null);
  if (errMsg) {
    return (
      <SceneErrorCard
        chapterIndex={chapterIndex}
        sourcePath={entry.source_path}
        message={errMsg}
        theme={theme}
        onAskFix={onAskAgent ? () => onAskAgent(buildFixPrompt(errMsg)) : undefined}
      />
    );
  }
  const over = decoration === 'scanlines';
  return (
    <Remotion.AbsoluteFill style={{background: theme.background, overflow: 'hidden'}}>
      {!over && <ThemeDecoration decoration={decoration} rule={theme.rule} />}
      <SandboxedScene entry={entry} props={{frame, fps, theme, timing}} onError={onError} />
      {over && <ThemeDecoration decoration={decoration} rule={theme.rule} />}
    </Remotion.AbsoluteFill>
  );
}
