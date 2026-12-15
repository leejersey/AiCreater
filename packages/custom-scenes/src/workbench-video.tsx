import React,{useEffect,useState} from 'react';
import {AbsoluteFill,Audio,Easing,Sequence,interpolate,staticFile,useCurrentFrame,delayRender,continueRender,cancelRender} from 'remotion';
import type {Decoration,SceneThemeProps} from '../../scene-themes/src/index';
import {workbenchCaptionLines,workbenchDisplayCaptions} from './workbench-captions';
import type {CaptionStyle,FrozenChapter,WorkbenchBgm,WorkbenchManifest} from './workbench';
import type {SceneTiming} from './timing';
type SceneComponent=React.ComponentType<{frame:number;fps:number;width:number;height:number;theme:SceneThemeProps;timing:SceneTiming}>;
// The theme as the host needs it: what the Scene receives, plus what only the host draws (decoration, caption bar, fonts).
export type HostTheme={props:SceneThemeProps;decoration:Decoration;caption:{background:string;foreground:string};faces:string[];fontCss?:string};

const CAPTION_TOP=980; // decoration stays above the caption area
/** The theme's one signature texture. Drawn by the host, never by scenes, and left out of the frames the audit measures. */
export function ThemeDecoration({decoration,rule}:{decoration:Decoration;rule:string}){
 if(decoration==='none')return null;
 const area:React.CSSProperties={position:'absolute',left:0,top:0,width:1920,height:CAPTION_TOP,pointerEvents:'none'};
 if(decoration==='grid')return <div style={{...area,opacity:0.5,backgroundImage:`linear-gradient(${rule} 1px, transparent 1px),linear-gradient(90deg, ${rule} 1px, transparent 1px)`,backgroundSize:'64px 64px'}}/>;
 if(decoration==='scanlines')return <div style={{...area,height:1080,opacity:0.35,backgroundImage:'repeating-linear-gradient(0deg, rgba(0,0,0,0.55) 0px, rgba(0,0,0,0.55) 1px, transparent 1px, transparent 4px)'}}/>;
 return <svg style={area} width={1920} height={CAPTION_TOP}><filter id="theme-grain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={2} seed={7} stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter><rect width="100%" height="100%" filter="url(#theme-grain)" opacity={0.07}/></svg>;
}

function Chapter({chapter,Scene,theme,caption}:{chapter:FrozenChapter;Scene:SceneComponent;theme:HostTheme;caption?:CaptionStyle}){
 // During a hold the picture stays on the chapter's last frame (no caption, no voice).
 const now=useCurrentFrame(),frame=Math.min(now,chapter.scene.duration_frames-1);
 const cue=now<chapter.scene.duration_frames?workbenchDisplayCaptions(chapter.scene.captions).find(c=>frame>=c.start_frame&&frame<c.end_frame):undefined;
 const size=caption?.size??30,bottom=caption?.position==='raised'?64:4;
 // Scan lines sit over the picture like a screen; the other textures lie under it.
 const over=theme.decoration==='scanlines';
 return <AbsoluteFill>
  {!over&&<ThemeDecoration decoration={theme.decoration} rule={theme.props.rule}/>}
  <Scene frame={frame} fps={30} width={1920} height={1080} theme={theme.props} timing={chapter.timing??{durationInFrames:chapter.scene.duration_frames,cues:[]}}/>
  {over&&<ThemeDecoration decoration={theme.decoration} rule={theme.props.rule}/>}
  <Sequence from={chapter.scene.narration.audio_start_frame} durationInFrames={chapter.scene.duration_frames-chapter.scene.narration.audio_start_frame} layout="none"><Audio src={staticFile(chapter.audio)}/></Sequence>
  {cue&&<div data-workbench-caption style={{position:'absolute',left:80,right:80,bottom,height:Math.round(size*3.2),display:'flex',alignItems:'center',justifyContent:'center',textAlign:'center',fontSize:size,lineHeight:`${Math.round(size*1.5)}px`,color:theme.caption.foreground,background:theme.caption.background,fontFamily:theme.props.fontBody}}><div>{workbenchCaptionLines(cue.text).map((line,i)=><div key={i} style={{whiteSpace:'pre'}}>{line}</div>)}</div></div>}
 </AbsoluteFill>;
}
/** Scenes start from an empty stage and build up, so a hard cut from a full last frame to the next chapter's first frame
 * flashes an empty canvas (about half a second, measured on an exported course). The previous chapter's last frame
 * stays under the new chapter and fades out over HANDOVER frames while the new one builds up on top. */
export const HANDOVER=18;
function Handover({chapter,Scene,theme}:{chapter:FrozenChapter;Scene:SceneComponent;theme:HostTheme}){
 const frame=useCurrentFrame(),last=chapter.scene.duration_frames-1;
 const opacity=interpolate(frame,[0,HANDOVER],[1,0],{extrapolateLeft:'clamp',extrapolateRight:'clamp',easing:Easing.inOut(Easing.sin)});
 return <AbsoluteFill style={{opacity}}><Scene frame={last} fps={30} width={1920} height={1080} theme={theme.props} timing={chapter.timing??{durationInFrames:chapter.scene.duration_frames,cues:[]}}/></AbsoluteFill>;
}
/** Music under the whole video: faded in and out, lowered while any chapter's narration plays. */
export function musicVolume(frame:number,manifest:WorkbenchManifest,bgm:WorkbenchBgm):number{
 const talking=manifest.chapters.some(ch=>frame>=ch.from+ch.scene.narration.audio_start_frame&&frame<ch.from+ch.scene.duration_frames);
 const fade=Math.max(1,bgm.fade);
 const edges=Math.min(1,frame/fade,(manifest.durationInFrames-frame)/fade);
 return Math.max(0,bgm.volume*(talking?bgm.duck:1)*Math.max(0,edges));
}
export function WorkbenchVideo({manifest,scenes,fontText,theme}:{manifest:WorkbenchManifest;scenes:SceneComponent[];fontText:string;theme:HostTheme}){
 const [handle]=useState(()=>delayRender('Workbench host fonts'));
 useEffect(()=>{let live=true;Promise.all([...theme.faces.map(face=>document.fonts.load(face,fontText)),document.fonts.ready]).then(()=>{if(live)continueRender(handle);}).catch(cancelRender);return()=>{live=false;};},[handle,fontText,theme]);
 return <AbsoluteFill style={{background:theme.props.background,fontFamily:theme.props.fontBody,overflow:'hidden'}}>{theme.fontCss&&<style>{theme.fontCss}</style>}{manifest.chapters.map((chapter,i)=><React.Fragment key={i}>
  {i>0&&chapter.transition!=='cut'&&<Sequence from={chapter.from} durationInFrames={Math.min(HANDOVER,chapter.scene.duration_frames)} layout="none"><Handover chapter={manifest.chapters[i-1]} Scene={scenes[i-1]} theme={theme}/></Sequence>}
  <Sequence from={chapter.from} durationInFrames={chapter.scene.duration_frames+(chapter.hold??0)}><Chapter chapter={chapter} Scene={scenes[i]} theme={theme} caption={manifest.caption}/></Sequence>
 </React.Fragment>)}
 {manifest.bgm&&<Audio src={staticFile(manifest.bgm.audio)} volume={f=>musicVolume(f,manifest,manifest.bgm!)}/>}</AbsoluteFill>;
}
