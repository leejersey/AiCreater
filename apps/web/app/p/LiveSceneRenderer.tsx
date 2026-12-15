'use client';
// Executes compiled CJS Scene components (17 built-in layouts + custom workspace Scene.tsx) at 30fps inside
// @remotion/player with a strict require allowlist (react, remotion, ./kit) and a React ErrorBoundary.
import React from 'react';
import * as Remotion from 'remotion';
import * as SceneKit from '../../../../packages/scene-kit/kit';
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

type SceneComponent = React.ComponentType<{
  frame: number;
  fps: number;
  width: number;
  height: number;
  theme: KitTheme;
  timing: SceneTiming;
}>;

type CompiledSlot = {Component?: SceneComponent; error?: string};

const MODULE_CACHE = new Map<string, CompiledSlot>();
const CACHE_LIMIT = 256;

function safeRequire(id: string): unknown {
  if (id === 'react') return React;
  if (id === 'remotion') return Remotion;
  if (id === './kit') return SceneKit;
  throw new Error(`实时预览不允许导入模块「${id}」（仅允许 react / remotion / ./kit）`);
}

function loadSceneComponent(sha256: string, code: string): CompiledSlot {
  const cached = MODULE_CACHE.get(sha256);
  if (cached) return cached;
  let slot: CompiledSlot;
  try {
    const exportsObj: Record<string, unknown> = {};
    const moduleObj: {exports: Record<string, unknown>} = {exports: exportsObj};
    const factory = new Function('require', 'exports', 'module', 'React', code);
    factory(safeRequire, exportsObj, moduleObj, React);
    const mod = moduleObj.exports;
    const candidate = (typeof mod === 'function' ? mod : mod?.default) as SceneComponent | undefined;
    if (typeof candidate !== 'function') {
      slot = {error: '场景文件必须默认导出一个 React 组件（export default function Scene）'};
    } else {
      slot = {Component: candidate};
    }
  } catch (err) {
    slot = {error: err instanceof Error ? err.message : String(err)};
  }
  if (MODULE_CACHE.size >= CACHE_LIMIT) MODULE_CACHE.clear();
  MODULE_CACHE.set(sha256, slot);
  return slot;
}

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

class SceneErrorBoundary extends React.Component<
  {
    resetKey: string;
    chapterIndex: number;
    sourcePath: string | null;
    theme: KitTheme;
    onAskFix?: (errorMessage: string) => void;
    children: React.ReactNode;
  },
  {error: string | null}
> {
  constructor(props: {
    resetKey: string;
    chapterIndex: number;
    sourcePath: string | null;
    theme: KitTheme;
    onAskFix?: (errorMessage: string) => void;
    children: React.ReactNode;
  }) {
    super(props);
    this.state = {error: null};
  }

  static getDerivedStateFromError(error: Error): {error: string} {
    return {error: error?.message || String(error)};
  }

  componentDidUpdate(prevProps: {resetKey: string}) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error !== null) {
      this.setState({error: null});
    }
  }

  render() {
    if (this.state.error) {
      const msg = this.state.error;
      return (
        <SceneErrorCard
          chapterIndex={this.props.chapterIndex}
          sourcePath={this.props.sourcePath}
          message={msg}
          theme={this.props.theme}
          onAskFix={this.props.onAskFix ? () => this.props.onAskFix!(msg) : undefined}
        />
      );
    }
    return this.props.children;
  }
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

  if (!entry) {
    return (
      <Remotion.AbsoluteFill style={{background: theme.background}}>
        <ThemeDecoration decoration={decoration} rule={theme.rule} />
      </Remotion.AbsoluteFill>
    );
  }

  if (entry.error || !entry.code) {
    const errMsg = entry.error || '实时场景编译结果为空';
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

  const slot = loadSceneComponent(entry.sha256, entry.code);
  if (slot.error || !slot.Component) {
    const errMsg = slot.error || '无法实例化场景组件';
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

  const Scene = slot.Component;
  const over = decoration === 'scanlines';

  return (
    <Remotion.AbsoluteFill style={{background: theme.background, overflow: 'hidden'}}>
      {!over && <ThemeDecoration decoration={decoration} rule={theme.rule} />}
      <SceneErrorBoundary
        resetKey={entry.sha256}
        chapterIndex={chapterIndex}
        sourcePath={entry.source_path}
        theme={theme}
        onAskFix={onAskAgent ? msg => onAskAgent(buildFixPrompt(msg)) : undefined}
      >
        <Scene frame={frame} fps={fps} width={1920} height={1080} theme={theme} timing={timing} />
      </SceneErrorBoundary>
      {over && <ThemeDecoration decoration={decoration} rule={theme.rule} />}
    </Remotion.AbsoluteFill>
  );
}
