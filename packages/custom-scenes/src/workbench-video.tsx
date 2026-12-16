import React,{useEffect,useState} from 'react';
import {AbsoluteFill,Audio,Easing,Img,Sequence,interpolate,staticFile,useCurrentFrame,delayRender,continueRender,cancelRender} from 'remotion';
import type {Decoration,SceneThemeProps,ThemeBackground,ThemeMotion} from '../../scene-themes/src/index';
import {ThemeBackdrop,backdropOver,handoverStyle} from '../../scene-themes/src/backdrop';
import {workbenchCaptionLines,workbenchDisplayCaptions} from './workbench-captions';
import {evaluateOverlay,type OverlayItem} from './overlays';
import type {CaptionStyle,FrozenChapter,WorkbenchBgm,WorkbenchManifest} from './workbench';
import type {SceneTiming} from './timing';
type SceneComponent=React.ComponentType<{frame:number;fps:number;width:number;height:number;theme:SceneThemeProps;timing:SceneTiming}>;
// The theme as the host needs it: what the Scene receives, plus what only the host draws (decoration, caption bar, fonts).
// `background` and `transition` come from theme v2 (v1 themes carry their decoration as a background); older bundles that
// only have `decoration` still draw it.
export type HostTheme={props:SceneThemeProps;decoration:Decoration;background?:ThemeBackground;transition?:ThemeMotion['transition'];
 caption:{background:string;foreground:string};faces:string[];fontCss?:string};
const DECORATION:Record<Decoration,ThemeBackground['kind']>={none:'solid',grid:'grid',grain:'grain',scanlines:'scanlines'};
export function hostBackground(theme:HostTheme):ThemeBackground{
 return theme.background??{kind:DECORATION[theme.decoration],colors:[],intensity:1,drift:false};
}

function Backdrop({theme,frame,id}:{theme:HostTheme;frame:number;id:string}){
 return <ThemeBackdrop background={hostBackground(theme)} rule={theme.props.rule} accent={theme.props.accent} frame={frame} id={id}/>;
}
function Chapter({chapter,Scene,theme,caption,index}:{chapter:FrozenChapter;Scene:SceneComponent;theme:HostTheme;caption?:CaptionStyle;index:number}){
 // During a hold the picture stays on the chapter's last frame (no caption, no voice).
 const now=useCurrentFrame(),frame=Math.min(now,chapter.scene.duration_frames-1);
 const cue=now<chapter.scene.duration_frames?workbenchDisplayCaptions(chapter.scene.captions).find(c=>frame>=c.start_frame&&frame<c.end_frame):undefined;
 const size=caption?.size??30,bottom=caption?.position==='raised'?64:4;
 // Scan lines sit over the picture like a screen; the other textures lie under it.
 const over=backdropOver(hostBackground(theme));
 return <AbsoluteFill>
  {!over&&<Backdrop theme={theme} frame={now} id={`ch${index}`}/>}
  {/* Its own layer: the backdrop is positioned, so an unpositioned scene would be painted under it. */}
  <AbsoluteFill><Scene frame={frame} fps={30} width={1920} height={1080} theme={theme.props} timing={chapter.timing??{durationInFrames:chapter.scene.duration_frames,cues:[]}}/></AbsoluteFill>
  {over&&<Backdrop theme={theme} frame={now} id={`ch${index}`}/>}
  <Sequence from={chapter.scene.narration.audio_start_frame} durationInFrames={chapter.scene.duration_frames-chapter.scene.narration.audio_start_frame} layout="none"><Audio src={staticFile(chapter.audio)} volume={chapter.voiceVolume??1}/></Sequence>
  {cue&&<div data-workbench-caption style={{position:'absolute',left:80,right:80,bottom,height:Math.round(size*3.2),display:'flex',alignItems:'center',justifyContent:'center',textAlign:'center',fontSize:size,lineHeight:`${Math.round(size*1.5)}px`,color:theme.caption.foreground,background:theme.caption.background,fontFamily:theme.props.fontBody}}><div>{workbenchCaptionLines(cue.text).map((line,i)=><div key={i} style={{whiteSpace:'pre'}}>{line}</div>)}</div></div>}
 </AbsoluteFill>;
}
/** Scenes start from an empty stage and build up, so a hard cut from a full last frame to the next chapter's first frame
 * flashes an empty canvas (about half a second, measured on an exported course). The previous chapter's last frame
 * stays under the new chapter and fades out over HANDOVER frames while the new one builds up on top. */
export const HANDOVER=18;
/** The theme's handover (crossfade, slide, wipe or zoom; v1 themes crossfade). */
function Handover({chapter,Scene,theme}:{chapter:FrozenChapter;Scene:SceneComponent;theme:HostTheme}){
 const frame=useCurrentFrame(),last=chapter.scene.duration_frames-1;
 const p=interpolate(frame,[0,HANDOVER],[0,1],{extrapolateLeft:'clamp',extrapolateRight:'clamp',easing:Easing.inOut(Easing.sin)});
 // A moving handover (slide, wipe, zoom) carries its own stage, so it reads as the whole picture leaving; the crossfade
 // fades the scene alone over the next chapter, as before.
 const kind=theme.transition??'crossfade',whole=kind!=='crossfade';
 return <AbsoluteFill style={{...handoverStyle(kind,p),...(whole?{background:theme.props.background}:{})}}>
  {whole&&<Backdrop theme={theme} frame={last} id="handover"/>}
  <AbsoluteFill><Scene frame={last} fps={30} width={1920} height={1080} theme={theme.props} timing={chapter.timing??{durationInFrames:chapter.scene.duration_frames,cues:[]}}/></AbsoluteFill>
 </AbsoluteFill>;
}
/** Music under the whole video: faded in and out, lowered while any chapter's narration plays. */
export function musicVolume(frame:number,manifest:WorkbenchManifest,bgm:WorkbenchBgm):number{
 const talking=manifest.chapters.some(ch=>frame>=ch.from+ch.scene.narration.audio_start_frame&&frame<ch.from+ch.scene.duration_frames);
 const fade=Math.max(1,bgm.fade);
 const edges=Math.min(1,frame/fade,(manifest.durationInFrames-frame)/fade);
 return Math.max(0,bgm.volume*(talking?bgm.duck:1)*Math.max(0,edges));
}
function OverlayVisual({item,resolveFile,fontBody}:{item:OverlayItem;resolveFile:(file:string)=>string;fontBody:string}){
 const frame=useCurrentFrame();
 if(item.kind==='sfx'){
  if(!item.file)return null;
  return <Audio src={resolveFile(item.file)} volume={item.volume??0.85}/>;
 }
 const ev=evaluateOverlay(item,frame);
 const color=item.color||'#38bdf8';
 const wPx=Math.round((item.width/100)*1920);
 const hPx=item.height?Math.round((item.height/100)*1080):undefined;
 const style:React.CSSProperties={
  position:'absolute',
  left:`${ev.x}%`,
  top:`${ev.y}%`,
  width:wPx,
  ...(hPx?{height:hPx}:{}),
  transform:`translate(-50%, -50%) translateY(${ev.translateY}px) rotate(${ev.rotation}deg) scale(${ev.scale})`,
  opacity:ev.opacity,
  pointerEvents:'none',
  fontFamily:fontBody,
 };
 if(item.kind==='image'&&item.file){
  return <div style={{...style,borderRadius:16,overflow:'hidden',boxShadow:'0 16px 40px rgba(0,0,0,0.45)'}}>
   <Img src={resolveFile(item.file)} style={{width:'100%',height:hPx?'100%':'auto',objectFit:'cover',display:'block'}}/>
  </div>;
 }
 if(item.kind==='callout'){
  const shape=item.shape??'box';
  if(shape==='arrow-right'||shape==='arrow-down'){
   const down=shape==='arrow-down';
   return <div style={{...style,display:'flex',flexDirection:down?'column':'row',alignItems:'center',justifyContent:'center',gap:14}}>
    {item.text&&<span style={{padding:'10px 18px',borderRadius:10,background:item.bg||'rgba(15,23,42,0.88)',color:'#f8fafc',border:`2px solid ${color}`,fontSize:item.fontSize??32,fontWeight:700,whiteSpace:'nowrap'}}>{item.text}</span>}
    <svg width={down?60:140} height={down?120:60} viewBox={down?'0 0 60 120':'0 0 140 60'}>
     {down
      ?<path d="M30 8 L30 98 M12 80 L30 104 L48 80" stroke={color} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" fill="none"/>
      :<path d="M8 30 L120 30 M102 12 L126 30 L102 48" stroke={color} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" fill="none"/>}
    </svg>
   </div>;
  }
  if(shape==='badge'){
   return <div style={{...style,width:'auto',maxWidth:wPx,padding:'12px 26px',borderRadius:999,background:item.bg||color,color:'#09090b',fontSize:item.fontSize??32,fontWeight:800,textAlign:'center',boxShadow:'0 12px 28px rgba(0,0,0,0.35)'}}>{item.text||'重点'}</div>;
  }
  return <div style={{...style,height:hPx??180,borderRadius:16,border:`4px solid ${color}`,background:item.bg||'rgba(56,189,248,0.12)',boxSizing:'border-box',display:'flex',alignItems:'flex-start',justifyContent:'flex-start',padding:'10px 16px'}}>
   {item.text&&<span style={{padding:'4px 12px',borderRadius:8,background:color,color:'#09090b',fontSize:Math.max(22,(item.fontSize??30)-4),fontWeight:700}}>{item.text}</span>}
  </div>;
 }
 return <div style={{...style,padding:'16px 24px',borderRadius:14,background:item.bg||'rgba(15,23,42,0.84)',border:`1px solid ${color}66`,color:item.color||'#f8fafc',fontSize:item.fontSize??42,fontWeight:700,lineHeight:1.35,textAlign:'center',boxSizing:'border-box',boxShadow:'0 14px 36px rgba(0,0,0,0.4)'}}>
  {item.text||'文字贴片'}
 </div>;
}

export function WorkbenchVideo({manifest,scenes,fontText,theme}:{manifest:WorkbenchManifest;scenes:SceneComponent[];fontText:string;theme:HostTheme}){
 const [handle]=useState(()=>delayRender('Workbench host fonts'));
 useEffect(()=>{let live=true;Promise.all([...theme.faces.map(face=>document.fonts.load(face,fontText)),document.fonts.ready]).then(()=>{if(live)continueRender(handle);}).catch(cancelRender);return()=>{live=false;};},[handle,fontText,theme]);
 return <AbsoluteFill style={{background:theme.props.background,fontFamily:theme.props.fontBody,overflow:'hidden'}}>{theme.fontCss&&<style>{theme.fontCss}</style>}{manifest.chapters.map((chapter,i)=><React.Fragment key={i}>
  {i>0&&chapter.transition!=='cut'&&theme.transition!=='cut'&&<Sequence from={chapter.from} durationInFrames={Math.min(HANDOVER,chapter.scene.duration_frames)} layout="none"><Handover chapter={manifest.chapters[i-1]} Scene={scenes[i-1]} theme={theme}/></Sequence>}
  <Sequence from={chapter.from} durationInFrames={chapter.scene.duration_frames+(chapter.hold??0)}><Chapter chapter={chapter} Scene={scenes[i]} theme={theme} caption={manifest.caption} index={i}/></Sequence>
 </React.Fragment>)}
 {(manifest.overlays??[]).map(item=><Sequence key={item.id} from={item.from} durationInFrames={Math.max(1,item.duration)} layout="none"><OverlayVisual item={item} resolveFile={staticFile} fontBody={theme.props.fontBody}/></Sequence>)}
 {manifest.bgm&&<Audio src={staticFile(manifest.bgm.audio)} volume={f=>musicVolume(f,manifest,manifest.bgm!)}/>}</AbsoluteFill>;
}
