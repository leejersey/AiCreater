// Finished-video frames of a few layouts in each theme (backdrop, captions and chapter handovers included), one contact
// sheet per theme: to see how themes differ in motion and look. Local only, no model calls.
//   tsx scripts/style-preview.ts [--themes=a,b] [--layouts=title-card,steps] [--out=output/style-preview]
import {execFileSync} from 'node:child_process';
import {mkdir,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {repositoryRoot} from '../packages/custom-scenes/src/files';
import {parseBrief} from '../packages/custom-scenes/src/contract';
import {parseCues} from '../packages/custom-scenes/src/cues';
import {renderCourseStills,type AgentVideoInput} from '../packages/scene-agent/src/render/video';
import {layoutFile} from '../packages/scene-layouts/src/index';
import {builtinThemes} from '../packages/scene-themes/src/index';
import {sampleTiming} from './layouts-check';

const DEFAULT_LAYOUTS = ['title-card', 'steps', 'myth-fact', 'summary'];

async function main() {
  const flags = Object.fromEntries(process.argv.slice(2).filter(a => a.startsWith('--')).map(a => a.slice(2).split('=') as [string, string]));
  const themes = builtinThemes(), ids = flags.themes ? flags.themes.split(',') : [...themes.keys()];
  const layouts = flags.layouts ? flags.layouts.split(',') : DEFAULT_LAYOUTS;
  const out = path.resolve(flags.out ?? path.join(repositoryRoot, 'output/style-preview'));
  await rm(out, {recursive: true, force: true});
  await mkdir(out, {recursive: true});
  const silence = path.join(out, 'silence.wav');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', '30', silence]);
  const chapters: AgentVideoInput[] = layouts.map((id, i) => {
    const {brief: raw, cues: rawCues} = sampleTiming(`${id}-${i}`, 4, 3);
    const brief = parseBrief(raw), cues = parseCues(rawCues, brief);
    const captions = cues.map(c => ({text: c.text, start_frame: c.startFrame, end_frame: c.endFrame}));
    return {source: layoutFile(id), brief, cues, audioFile: silence,
      scene: {duration_frames: brief.durationInFrames, narration: {text: brief.narration, audio_start_frame: 0}, captions}};
  });
  // Per chapter: early in the entrance (motion visible), and once the picture is complete.
  let from = 0;
  const frames: number[] = [];
  for (const ch of chapters) {
    frames.push(from + ch.cues[0].startFrame + 5, from + Math.round(ch.brief.durationInFrames * 0.8));
    from += ch.brief.durationInFrames;
  }
  const index: Record<string, string> = {};
  for (const id of ids) {
    const theme = themes.get(id);
    if (!theme) throw Error(`unknown theme ${id}`);
    const started = Date.now();
    const files = await renderCourseStills(chapters, frames, path.join(out, id), theme, 0.33);
    const sheet = path.join(out, `${id}.jpg`);
    execFileSync('ffmpeg', ['-v', 'error', '-y', ...files.flatMap(f => ['-i', f]), '-filter_complex',
      `${files.map((_, i) => `[${i}]`).join('')}xstack=inputs=${files.length}:layout=${files.map((_, i) => `${(i % 2) ? 'w0' : '0'}_${Math.floor(i / 2) ? Array.from({length: Math.floor(i / 2)}, () => 'h0').join('+') : '0'}`).join('|')}`, '-q:v', '3', sheet]);
    index[id] = sheet;
    console.log(`${id}: ${files.length} frames in ${Math.round((Date.now() - started) / 1000)} s → ${sheet}`);
  }
  await writeFile(path.join(out, 'index.json'), JSON.stringify({layouts, frames, sheets: index}, null, 2));
}
main().catch(error => {console.error(error instanceof Error ? error.stack : String(error)); process.exitCode = 1;});
