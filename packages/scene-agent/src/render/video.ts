// Voiced chapter video for an agent scene: measured audio and captions, no visual design document.
// The agent's cues come from the same measured captions, so the binding is checked against the cues directly.
import '../../../../scripts/loopback.cjs';
import {bundle} from '@remotion/bundler';
import {openBrowser,renderMedia,renderStill,selectComposition,makeCancelSignal} from '@remotion/renderer';
import {copyFile,mkdir,rm,writeFile} from 'node:fs/promises';
import {currentKit} from '../../../custom-scenes/src/kit';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {renderTemp} from './temp';
import {checkSource,type SceneBrief} from '../../../custom-scenes/src/contract';
import type {Cue} from '../../../custom-scenes/src/cues';
import {repositoryRoot,typecheckSource} from '../../../custom-scenes/src/files';
import {renderTimeouts} from '../../../custom-scenes/src/render-timeout';
import {assertCaptionCueBinding,workbenchCaptionLines,type WorkbenchCaption} from '../../../custom-scenes/src/workbench-captions';
import {checkEdit,workbenchSrt,type VideoEdit,type WorkbenchManifest,type WorkbenchScene} from '../../../custom-scenes/src/workbench';
import {sourceSha256} from './stills';
import {sceneTiming} from '../../../custom-scenes/src/timing';
import {fontImports,hostTheme,jobTheme,type SceneTheme} from '../../../scene-themes/src/index';

/** kit: the scene kit copy the scene was checked with (frozen per Agent job); absent = the repository's current one. */
export type AgentVideoInput={source:string;brief:SceneBrief;cues:Cue[];scene:WorkbenchScene;audioFile:string;kit?:string};
const AUDIO=/\.(mp3|wav|m4a|aac|ogg|flac)$/i;

/** One chapter: the measured scene must match the brief, and its captions must cover the cues exactly. */
function chapterScene(input:AgentVideoInput):WorkbenchScene{
 const {brief,cues,scene}=input;
 const duration=brief.durationInFrames;
 if(!scene||scene.duration_frames!==duration||scene.narration?.text!==brief.narration||!Number.isInteger(scene.narration?.audio_start_frame)||
  scene.narration.audio_start_frame<0||scene.narration.audio_start_frame>=duration||!Array.isArray(scene.captions))throw Error('agent video: measured scene does not match the brief');
 const captions:WorkbenchCaption[]=scene.captions.map(c=>({text:c.text,start_frame:c.start_frame,end_frame:c.end_frame}));
 assertCaptionCueBinding(captions,cues,brief.narration,duration);
 if(scene.narration.audio_start_frame>captions[0].start_frame)throw Error('agent video: audio starts after the first caption');
 for(const caption of captions)workbenchCaptionLines(caption.text);
 if(!AUDIO.test(path.extname(input.audioFile)))throw Error('agent video: unsupported audio');
 return{duration_frames:duration,narration:{text:brief.narration,audio_start_frame:scene.narration.audio_start_frame},captions};
}

/** Chapters back to back; each keeps its own measured audio and captions. `edit`: holds, transitions, music, captions. */
export function courseManifest(inputs:AgentVideoInput[],editValue?:VideoEdit):WorkbenchManifest{
 if(!inputs.length||inputs.length>20)throw Error('agent video: 1..20 chapters');
 const edit=checkEdit(editValue,inputs.length);
 let from=0;
 const chapters=inputs.map((input,i)=>{
  const scene=chapterScene(input);
  const chEdit=edit.chapters?.[i];
  const finalScene=chEdit?.captions?{...scene,captions:chEdit.captions.filter(c=>c.end_frame<=scene.duration_frames)}:scene;
  // The scene animates from these cue frames: the current voice-over's, whichever voice-over it was generated on.
  const chapter={artifact:`chapter-${i}/Scene.tsx`,sha256:sourceSha256(input.source),design_sha256:'',audio:`chapter-${i}/audio${path.extname(input.audioFile).toLowerCase()}`,from,scene:finalScene,
   timing:sceneTiming(scene.duration_frames,input.cues),
   ...(chEdit?{hold:chEdit.hold,transition:chEdit.transition,...(chEdit.voice_volume!==undefined?{voiceVolume:chEdit.voice_volume}:{})}:{})};
  from+=scene.duration_frames+(chEdit?.hold??0);
  return chapter;
 });
 return{durationInFrames:from,chapters,
  ...(edit.bgm?{bgm:{audio:`music${path.extname(edit.bgm.file).toLowerCase()}`,volume:edit.bgm.volume,duck:edit.bgm.duck,fade:edit.bgm.fade??45}}:{}),
  ...(edit.caption?{caption:edit.caption}:{}),
  ...(edit.overlays?.length?{overlays:edit.overlays.map((o,idx)=>o.file?{...o,file:`overlays/ov-${idx}${path.extname(o.file).toLowerCase()}`}:o)}:{})};
}
export const agentChapter=(input:AgentVideoInput)=>courseManifest([input]);

/** Writes video.mp4 and video.srt for one chapter into `directory`. */
export function renderAgentVideo(input:AgentVideoInput,directory:string,theme:SceneTheme=jobTheme(undefined)){return renderCourseVideo([input],directory,theme);}

const chrome=()=>process.env.REMOTION_BROWSER_EXECUTABLE??(existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':undefined);

/** Bundles the course host with each chapter's scene and audio in `theme`; the caller removes `temp`. */
async function bundleCourse(inputs:AgentVideoInput[],theme:SceneTheme,edit?:VideoEdit){
 for(const input of inputs){checkSource(input.source);await typecheckSource(input.source,input.kit);}
 const manifest=courseManifest(inputs,edit);
 const temp=await renderTemp();
 try{
  const publicDir=path.join(temp,'public');
  for(const [i,input] of inputs.entries()){
   await mkdir(path.join(publicDir,`chapter-${i}`),{recursive:true});
   await copyFile(input.audioFile,path.join(publicDir,manifest.chapters[i].audio));
   // Each chapter in its own folder, beside its own kit copy (chapters may have been made with different kits).
   await mkdir(path.join(temp,`chapter-${i}`));
   await writeFile(path.join(temp,`chapter-${i}`,'Scene.tsx'),input.source);
   await writeFile(path.join(temp,`chapter-${i}`,'kit.tsx'),input.kit??await currentKit());
  }
  if(manifest.bgm&&edit?.bgm){
   if(!AUDIO.test(edit.bgm.file))throw Error('agent video: unsupported music file');
   await copyFile(edit.bgm.file,path.join(publicDir,manifest.bgm.audio));
  }
  if(manifest.overlays?.length&&edit?.overlays?.length){
   await mkdir(path.join(publicDir,'overlays'),{recursive:true});
   for(const [idx,raw] of edit.overlays.entries()){
    if(!raw.file)continue;
    const dst=manifest.overlays[idx]?.file;
    if(dst)await copyFile(raw.file,path.join(publicDir,dst));
   }
  }
  const host=path.join(repositoryRoot,'packages/custom-scenes/src/workbench-video').split(path.sep).join('/');
  const names=inputs.map((_,i)=>`Scene${i}`);
  const entryPoint=path.join(temp,'index.tsx');
  await writeFile(entryPoint,`import React from 'react';import {Composition,registerRoot} from 'remotion';${fontImports(theme)}import {WorkbenchVideo} from ${JSON.stringify(host)};${names.map((n,i)=>`import ${n} from './chapter-${i}/Scene';`).join('')}const manifest=${JSON.stringify(manifest)};function Video(){return <WorkbenchVideo manifest={manifest} scenes={[${names.join(',')}]} fontText={${JSON.stringify(inputs.map(i=>i.source+i.brief.narration).join(''))}} theme={${JSON.stringify(hostTheme(theme))}}/>}registerRoot(()=> <Composition id="AgentVideo" component={Video} width={1920} height={1080} fps={30} durationInFrames={${manifest.durationInFrames}}/>);`);
  const serveUrl=await bundle({entryPoint,publicDir,outDir:path.join(temp,'bundle'),enableCaching:false}); // webpack's cache keeps ~200 MB per bundle and grew to ~90 GB
  return{manifest,temp,serveUrl};
 }catch(error){await rm(temp,{recursive:true,force:true});throw error;}
}

/** Writes video.mp4 and video.srt for chapters played back to back into `directory`, in one theme. */
export async function renderCourseVideo(inputs:AgentVideoInput[],directory:string,theme:SceneTheme=jobTheme(undefined),edit?:VideoEdit):Promise<{video:'video.mp4';srt:'video.srt';durationInFrames:number}>{
 const {manifest,temp,serveUrl}=await bundleCourse(inputs,theme,edit);
 let browser:Awaited<ReturnType<typeof openBrowser>>|undefined;
 const {cancel,cancelSignal}=makeCancelSignal();
 const timer=setTimeout(cancel,renderTimeouts(manifest.durationInFrames).cancelMs);
 try{
  browser=await openBrowser('chrome',{logLevel:'error',browserExecutable:chrome()});
  const composition=await selectComposition({serveUrl,id:'AgentVideo',puppeteerInstance:browser,logLevel:'error'});
  await renderMedia({serveUrl,composition,puppeteerInstance:browser,codec:'h264',pixelFormat:'yuv420p',outputLocation:path.join(directory,'video.mp4'),concurrency:2,timeoutInMilliseconds:20000,cancelSignal,logLevel:'error'});
  await writeFile(path.join(directory,'video.srt'),workbenchSrt(manifest));
  return{video:'video.mp4',srt:'video.srt',durationInFrames:manifest.durationInFrames};
 }finally{
  clearTimeout(timer);
  try{if(browser)await browser.close({silent:true});}finally{await rm(temp,{recursive:true,force:true});}
 }
}

/** Finished-video frames (decoration and captions included) at `frames` of the course, as PNGs in `directory`. Local only. */
export async function renderCourseStills(inputs:AgentVideoInput[],frames:number[],directory:string,theme:SceneTheme,scale=0.5):Promise<string[]>{
 const {manifest,temp,serveUrl}=await bundleCourse(inputs,theme);
 let browser:Awaited<ReturnType<typeof openBrowser>>|undefined;
 try{
  browser=await openBrowser('chrome',{logLevel:'error',browserExecutable:chrome()});
  const composition=await selectComposition({serveUrl,id:'AgentVideo',puppeteerInstance:browser,logLevel:'error'});
  await mkdir(directory,{recursive:true});
  const files:string[]=[];
  for(const frame of frames){
   if(!Number.isInteger(frame)||frame<0||frame>=manifest.durationInFrames)throw Error(`frame ${frame} is outside the course`);
   const output=path.join(directory,`frame-${String(frame).padStart(5,'0')}.png`);
   await renderStill({serveUrl,composition,puppeteerInstance:browser,frame,imageFormat:'png',scale,output,timeoutInMilliseconds:20000,logLevel:'error'});
   files.push(output);
  }
  return files;
 }finally{
  try{if(browser)await browser.close({silent:true});}finally{await rm(temp,{recursive:true,force:true});}
 }
}
