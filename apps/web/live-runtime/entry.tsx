// The live preview's sandbox: runs one compiled Scene inside an iframe with an opaque origin (sandbox="allow-scripts",
// no allow-same-origin), so agent-written scene code has no cookies, no storage and no access to the page or the API.
// The parent page sends {type:'scene', sha256, code} once and {type:'frame', ...} on every frame; this side reports
// {type:'ready'} and {type:'error', sha256, message}. Built by scripts/build-live-runtime.mjs into public/live-runtime/.
import React from 'react';
import {createRoot} from 'react-dom/client';
import * as Remotion from 'remotion';
import * as SceneKit from '../../../packages/scene-kit/kit';
// The same font files the export renders with (packages/scene-themes FONTS), so the preview matches the video.
// Every bundled theme font (packages/scene-themes/fonts.json, extras included), as the export loads them.
import '@fontsource/noto-sans-sc/400.css';
import '@fontsource/noto-sans-sc/700.css';
import '@fontsource/noto-sans-sc/900.css';
import '@fontsource/noto-serif-sc/400.css';
import '@fontsource/noto-serif-sc/700.css';
import '@fontsource/lxgw-wenkai/500.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/smiley-sans/index.css';
import '@fontsource/zcool-qingke-huangyou/400.css';
import '@fontsource/zcool-kuaile/400.css';
import '@fontsource/ma-shan-zheng/400.css';
import '@fontsource/zcool-xiaowei/400.css';

type SceneProps = {frame: number; fps: number; width: number; height: number; theme: SceneKit.KitTheme; timing: {durationInFrames: number; cues: {start: number; end: number}[]}};
type SceneComponent = React.ComponentType<SceneProps>;

const modules = new Map<string, SceneComponent | string>();
function require_(id: string): unknown {
  if (id === 'react') return React;
  if (id === 'remotion') return Remotion;
  if (id === './kit') return SceneKit;
  throw new Error(`实时预览不允许导入模块「${id}」（仅允许 react / remotion / ./kit）`);
}
function load(sha256: string, code: string): SceneComponent | string {
  const cached = modules.get(sha256);
  if (cached) return cached;
  let value: SceneComponent | string;
  try {
    const module_ = {exports: {} as Record<string, unknown>};
    new Function('require', 'exports', 'module', 'React', code)(require_, module_.exports, module_, React);
    const mod = module_.exports as unknown as SceneComponent | {default?: SceneComponent};
    const candidate = typeof mod === 'function' ? mod : mod?.default;
    value = typeof candidate === 'function' ? candidate : '场景文件必须默认导出一个 React 组件（export default function Scene）';
  } catch (error) { value = error instanceof Error ? error.message : String(error); }
  if (modules.size > 64) modules.clear();
  modules.set(sha256, value);
  return value;
}

const report = (sha256: string, message: string) => window.parent.postMessage({type: 'error', sha256, message: message.slice(0, 600)}, '*');

class Boundary extends React.Component<{sha256: string; children: React.ReactNode}, {failed: boolean}> {
  state = {failed: false};
  static getDerivedStateFromError() { return {failed: true}; }
  componentDidCatch(error: Error) { report(this.props.sha256, error?.message || String(error)); }
  componentDidUpdate(prev: {sha256: string}) { if (prev.sha256 !== this.props.sha256 && this.state.failed) this.setState({failed: false}); }
  render() { return this.state.failed ? null : this.props.children; }
}

const root = createRoot(document.getElementById('scene')!);
let scene: {sha256: string; code: string} | null = null;
window.addEventListener('message', event => {
  if (event.source !== window.parent) return;  // only the page that embeds this frame
  const data = event.data as {type?: string; sha256?: string; code?: string; props?: SceneProps};
  if (data?.type === 'scene' && typeof data.sha256 === 'string' && typeof data.code === 'string') { scene = {sha256: data.sha256, code: data.code}; return; }
  if (data?.type !== 'frame' || !scene || !data.props) return;
  document.getElementById('scene')!.dataset.frame = String(data.props.frame);  // which frame is shown (for checks)
  const Scene = load(scene.sha256, scene.code);
  if (typeof Scene === 'string') { report(scene.sha256, Scene); root.render(null); return; }
  root.render(<Boundary sha256={scene.sha256}><Scene {...data.props} width={1920} height={1080}/></Boundary>);
});
window.parent.postMessage({type: 'ready'}, '*');
