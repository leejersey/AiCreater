// The style gallery shown on /templates: one finished frame per theme (packages/scene-themes/previews/<id>.jpg) and a
// two-second loop per motion part (packages/scene-kit/previews/<part>.mp4). Local only, no model calls.
//   tsx scripts/style-gallery.ts [--themes=a,b] [--parts=TypeOn,Marker] [--only=themes|motion]
import {execFileSync} from 'node:child_process';
import {mkdir,readdir,rm} from 'node:fs/promises';
import path from 'node:path';
import {repositoryRoot} from '../packages/custom-scenes/src/files';
import {parseBrief} from '../packages/custom-scenes/src/contract';
import {parseCues} from '../packages/custom-scenes/src/cues';
import {renderCourseStills,type AgentVideoInput} from '../packages/scene-agent/src/render/video';
import {RemotionStillRenderer} from '../packages/scene-agent/src/render/stills';
import {layoutFile} from '../packages/scene-layouts/src/index';
import {builtinThemes,DEFAULT_THEME_ID} from '../packages/scene-themes/src/index';

const THEME_OUT = path.join(repositoryRoot, 'packages/scene-themes/previews');
const MOTION_OUT = path.join(repositoryRoot, 'packages/scene-kit/previews');
const TEMP = path.join(repositoryRoot, 'output/style-gallery');
const LINES = ['主题决定卡片的样子', '也决定标题的字体', '还有动画的节奏', '同一个版式，不同的气质'];

/** A short narration with real words (they show as the caption) and cues one after another. */
function timing(id: string, lines: string[], seconds: number) {
  let at = 6;
  const cues = lines.map((text, i) => {const c = {id: `cue-${i + 1}`, text, startFrame: at, endFrame: at + seconds * 30}; at = c.endFrame + 4; return c;});
  const brief = parseBrief({schemaVersion: 'custom-scene-brief:1', id, title: '风格示例', narration: lines.join(''), visualGoal: '风格示例', facts: [], materials: [],
    width: 1920, height: 1080, fps: 30, durationInFrames: at + 20});
  return {brief, cues: parseCues(cues, brief)};
}

// One small scene per motion part, in the scene contract, drawn with the kit.
const SCENE = (imports: string, body: string) => `import React from 'react';
import {${imports}} from './kit';
export default function Scene({frame, theme}: {frame: number; fps: number; width: number; height: number; theme: any; timing: any}) {
  return <svg width={1920} height={1080} viewBox="0 0 1920 1080">${body}</svg>;
}
`;
const MOTION: Record<string, string> = {
  TypeOn: SCENE('TypeOn', `<TypeOn id="t" x={960} y={560} text="逐字出现，像正在打字" theme={theme} frame={frame} start={4} size={88} anchor="middle" cursor/>`),
  MaskReveal: SCENE('MaskReveal, Surface', `<MaskReveal id="m" x={460} y={340} w={1000} h={400} frame={frame} start={6} theme={theme} direction="circle"><Surface id="s" x={460} y={340} w={1000} h={400} theme={theme} lit/><text id="m-t" x={960} y={570} textAnchor="middle" fill={theme.foreground} fontSize={72}>遮罩揭示</text></MaskReveal>`),
  KineticTitle: SCENE('KineticTitle', `<KineticTitle id="k" x={960} y={600} text="十倍速度" theme={theme} frame={frame} start={6} size={200}/>`),
  Marker: SCENE('Marker', `<Marker id="mk" x={560} y={580} w={800} size={96} theme={theme} frame={frame} start={10}/><text id="mk-t" x={960} y={580} textAnchor="middle" fill={theme.foreground} fontSize={96}>重点在这里</text><Marker id="ul" x={660} y={760} w={600} size={60} theme={theme} frame={frame} start={26} style="underline"/><text id="ul-t" x={960} y={760} textAnchor="middle" fill={theme.muted} fontSize={60}>或者划一条线</text>`),
  RollingNumber: SCENE('RollingNumber', `<RollingNumber id="n" x={960} y={620} value={87.5} theme={theme} frame={frame} start={4} size={240} suffix="%" color={theme.accent}/>`),
  CameraMove: SCENE('CameraMove, Box', `<CameraMove frame={frame} keys={[{at: 6, k: 1}, {at: 36, k: 1.5, cx: 1360, cy: 540}, {at: 56, k: 1.5, cx: 1360, cy: 540}]}>{[0, 1, 2].map(i => <Box key={i} id={\`b\${i}\`} x={560 + i * 400} y={540} w={320} h={180} title={['输入', '处理', '输出'][i]} theme={theme} lit={i === 2}/>)}</CameraMove>`),
  Wipe: SCENE('Wipe, wipeMid', `<text id="w-a" x={960} y={580} textAnchor="middle" fill={theme.foreground} fontSize={110} opacity={frame < wipeMid(10, theme) ? 1 : 0}>以前</text><text id="w-b" x={960} y={580} textAnchor="middle" fill={theme.accent} fontSize={110} opacity={frame >= wipeMid(10, theme) ? 1 : 0}>现在</text><Wipe id="w" frame={frame} start={10} theme={theme}/>`),
  Pop: SCENE('Pop, Badge', `<Pop frame={frame} at={14} theme={theme} cx={960} cy={540}><Badge id="p" x={960} y={540} text="弹出强调" fontSize={80} theme={theme}/></Pop>`),
  Shake: SCENE('Shake, Box, Cross', `<Shake frame={frame} at={12} theme={theme}><Box id="s" x={960} y={540} w={640} h={240} title="这样做不行" titleSize={64} theme={theme}/><Cross id="x" x={1210} y={540} theme={theme} progress={frame >= 12 ? 1 : 0}/></Shake>`),
  Glow: SCENE('Glow, Box', `<Glow id="g" frame={frame} at={6} theme={theme}><Box id="gb" x={960} y={540} w={640} h={240} title="正在讲的这一项" titleSize={56} theme={theme} lit/></Glow>`),
  SplitSlide: SCENE('SplitSlide, Surface', `<SplitSlide id="ss" frame={frame} start={6} theme={theme} left={<g><Surface id="l" x={200} y={320} w={700} h={440} theme={theme}/><text id="lt" x={550} y={560} textAnchor="middle" fill={theme.negative} fontSize={72}>旧做法</text></g>} right={<g><Surface id="r" x={1020} y={320} w={700} h={440} theme={theme} lit/><text id="rt" x={1370} y={560} textAnchor="middle" fill={theme.positive} fontSize={72}>新做法</text></g>}/>`),
  Enter: SCENE('Enter, Surface, stagger', `{[0, 1, 2].map(i => <Enter key={i} id={\`e\${i}\`} frame={frame} start={stagger(6, i, theme, 8)} theme={{...theme, motionEntrance: ['rise', 'scale', 'blur'][i]}} cx={460 + i * 500} cy={540} box={{x: 260 + i * 500, y: 400, w: 400, h: 280}}><Surface id={\`es\${i}\`} x={260 + i * 500} y={400} w={400} h={280} theme={theme}/><text id={\`et\${i}\`} x={460 + i * 500} y={560} textAnchor="middle" fill={theme.foreground} fontSize={56}>{['上浮', '缩放', '模糊'][i]}</text></Enter>)}`),
  Surface: SCENE('Surface', `{(['flat', 'outline', 'shadow', 'glass', 'paper', 'none'] as const).map((kind, i) => <g key={kind}><Surface id={\`s\${i}\`} x={180 + (i % 3) * 560} y={200 + Math.floor(i / 3) * 360} w={440} h={260} theme={{...theme, surfaceKind: kind}}/><text id={\`st\${i}\`} x={400 + (i % 3) * 560} y={350 + Math.floor(i / 3) * 360} textAnchor="middle" fill={theme.foreground} fontSize={48}>{kind}</text></g>)}`),
};

async function themesGallery(ids: string[]) {
  const themes = builtinThemes();
  await mkdir(THEME_OUT, {recursive: true});
  const silence = path.join(TEMP, 'silence.wav');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', '20', silence]);
  const {brief, cues} = timing('theme-steps', LINES, 2);
  const chapter: AgentVideoInput = {source: layoutFile('steps'), brief, cues, audioFile: silence,
    scene: {duration_frames: brief.durationInFrames, narration: {text: brief.narration, audio_start_frame: 0},
      captions: cues.map(c => ({text: c.text, start_frame: c.startFrame, end_frame: c.endFrame}))}};
  for (const id of ids) {
    const [file] = await renderCourseStills([chapter], [cues[3].startFrame + 20], path.join(TEMP, 'themes', id), themes.get(id)!, 0.5);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-vf', 'scale=640:360', '-q:v', '4', path.join(THEME_OUT, `${id}.jpg`)]);
    console.log(`theme ${id}`);
  }
}

async function motionGallery(parts: string[]) {
  await mkdir(MOTION_OUT, {recursive: true});
  const theme = builtinThemes().get(DEFAULT_THEME_ID)!;
  const {brief, cues} = timing('motion', ['动效示例'], 2);
  for (const part of parts) {
    const renderer = new RemotionStillRenderer(brief, theme, cues);
    const temp = path.join(TEMP, 'motion', part);
    await rm(temp, {recursive: true, force: true});
    try {
      const frames = Array.from({length: 30}, (_, i) => i * 2);
      const result = await renderer.render(MOTION[part], frames, temp);
      if (result.failures.length) throw Error(`${part}: ${result.failures[0].error}`);
      const dir = path.dirname(result.frames[0].file);
      const files = (await readdir(dir)).filter(f => f.endsWith('.png')).sort();
      if (files.length !== frames.length) throw Error(`${part}: ${files.length} frames`);
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '15', '-pattern_type', 'glob', '-i', path.join(dir, 'frame-*.png'),
        '-vf', 'scale=640:360,format=yuv420p', '-c:v', 'libx264', '-crf', '28', '-movflags', '+faststart', path.join(MOTION_OUT, `${part}.mp4`)]);
      console.log(`motion ${part}`);
    } finally {await renderer.close();}
  }
}

async function main() {
  const flags = Object.fromEntries(process.argv.slice(2).filter(a => a.startsWith('--')).map(a => a.slice(2).split('=') as [string, string]));
  await mkdir(TEMP, {recursive: true});
  if (flags.only !== 'motion') await themesGallery(flags.themes ? flags.themes.split(',') : [...builtinThemes().keys()]);
  if (flags.only !== 'themes') await motionGallery(flags.parts ? flags.parts.split(',') : Object.keys(MOTION));
}
main().catch(error => {console.error(error instanceof Error ? error.stack : String(error)); process.exitCode = 1;});
