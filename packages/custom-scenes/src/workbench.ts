import type {SceneTiming} from './timing';
import {workbenchCaptionLines,workbenchDisplayCaptions} from './workbench-captions';

// A chapter in a rendered course: its scene module, measured audio and captions, placed at frame `from`.
export type WorkbenchScene={duration_frames:number;narration:{text:string;audio_start_frame:number};captions:{text:string;start_frame:number;end_frame:number}[]};
/** hold: frames the last picture stays after the narration; transition: how the chapter comes in after the previous one. */
export type FrozenChapter={artifact:string;sha256:string;design_sha256:string;audio:string;from:number;scene:WorkbenchScene;timing?:SceneTiming;
 hold?:number;transition?:'crossfade'|'cut'};
/** Background music under the whole video: lowered to `duck` × volume while a chapter is narrated, faded at both ends. */
export type WorkbenchBgm={audio:string;volume:number;duck:number;fade:number};
export type CaptionStyle={position:'bottom'|'raised';size:number};
export type WorkbenchManifest={durationInFrames:number;chapters:FrozenChapter[];bgm?:WorkbenchBgm;caption?:CaptionStyle};

/** The video edit a course export applies: per chapter (in order) hold and transition, music, caption style. */
export type VideoEdit={chapters?:{hold?:number;transition?:'crossfade'|'cut'}[];bgm?:{file:string;volume:number;duck:number;fade?:number}|null;caption?:CaptionStyle|null};
export const MAX_HOLD=90; // three seconds
export function checkEdit(value:unknown,chapters:number):VideoEdit{
 if(value==null)return {};
 if(typeof value!=='object'||Array.isArray(value))throw Error('edit: object expected');
 const edit=value as VideoEdit,out:VideoEdit={};
 if(edit.chapters!==undefined){
  if(!Array.isArray(edit.chapters)||edit.chapters.length!==chapters)throw Error('edit: one entry per chapter');
  out.chapters=edit.chapters.map((c,i)=>{
   const hold=c?.hold??0;
   if(!Number.isInteger(hold)||hold<0||hold>MAX_HOLD)throw Error(`edit: chapter ${i+1} hold 0..${MAX_HOLD} frames`);
   if(c?.transition!==undefined&&!['crossfade','cut'].includes(c.transition))throw Error(`edit: chapter ${i+1} transition`);
   return{hold,transition:c?.transition??'crossfade'};
  });
 }
 if(edit.bgm){
  const b=edit.bgm;
  if(typeof b.file!=='string'||!(b.volume>=0&&b.volume<=1)||!(b.duck>=0&&b.duck<=1)||(b.fade!==undefined&&!(Number.isInteger(b.fade)&&b.fade>=0&&b.fade<=150)))throw Error('edit: bgm');
  out.bgm={file:b.file,volume:b.volume,duck:b.duck,fade:b.fade??45};
 }
 if(edit.caption){
  const c=edit.caption;
  if(!['bottom','raised'].includes(c.position)||!Number.isInteger(c.size)||c.size<22||c.size>44)throw Error('edit: caption');
  out.caption={position:c.position,size:c.size};
 }
 return out;
}

export function workbenchSrt(manifest:WorkbenchManifest):string{
 const time=(frame:number)=>{const ms=Math.round(frame*1000/30);return `${String(Math.floor(ms/3600000)).padStart(2,'0')}:${String(Math.floor(ms/60000)%60).padStart(2,'0')}:${String(Math.floor(ms/1000)%60).padStart(2,'0')},${String(ms%1000).padStart(3,'0')}`;};
 let index=0;return manifest.chapters.flatMap(ch=>workbenchDisplayCaptions(ch.scene.captions).map(c=>`${++index}\n${time(ch.from+c.start_frame)} --> ${time(ch.from+c.end_frame)}\n${workbenchCaptionLines(c.text).join('\n')}`)).join('\n\n')+'\n\n';
}
