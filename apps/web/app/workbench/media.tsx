'use client';
// Videos and stills: the player with key frames, the lightbox, the theater view and the live frames of a running job.
import React,{useEffect,useRef,useState} from 'react';
import {request} from '../../lib/editor';
import {visualFileUrl,reviewFrames,type VisualJob} from '../../lib/visual-workbench';
import {ArrowLeft,X} from '../Icons';

/** Simple fullscreen lightbox for inspecting rendered keyframes at full clarity. */
export function FrameLightbox({images,index,onSelect,onClose}:{images:{src:string;label:string}[];index:number;onSelect:(next:number)=>void;onClose:()=>void}){
 useEffect(()=>{
  const prevOverflow=document.body.style.overflow;
  document.body.style.overflow='hidden';
  const onKey=(e:KeyboardEvent)=>{
   if(e.key==='Escape')onClose();
   else if(e.key==='ArrowLeft'&&images.length>1)onSelect((index-1+images.length)%images.length);
   else if(e.key==='ArrowRight'&&images.length>1)onSelect((index+1)%images.length);
  };
  window.addEventListener('keydown',onKey);
  return()=>{window.removeEventListener('keydown',onKey);document.body.style.overflow=prevOverflow;};
 },[images.length,index,onSelect,onClose]);
 const current=images[index];
 if(!current)return null;
 return <div className="vw-lightbox" role="dialog" aria-modal="true" aria-label="放大查看关键帧" onClick={e=>{if(e.target===e.currentTarget)onClose();}}>
  <div className="vw-lightbox-body">
   <header><span>{current.label}{images.length>1?`（${index+1}/${images.length}）`:''}</span><button type="button" onClick={onClose} aria-label="关闭大图"><X size={16}/></button></header>
   <img src={current.src} alt={current.label}/>
   {images.length>1&&<div className="vw-lightbox-nav">
    <button type="button" onClick={()=>onSelect((index-1+images.length)%images.length)}>上一张（←）</button>
    <button type="button" onClick={()=>onSelect((index+1)%images.length)}>下一张（→）</button>
   </div>}
  </div>
 </div>;
}

/** While an Agent job runs: the newest frames it rendered, refreshed with each status update. */
export function LiveFrames({job,updatedAt}:{job:VisualJob;updatedAt:number}){
 const [frames,setFrames]=useState<string[]>([]);
 const [zoomAt,setZoomAt]=useState<number|null>(null);
 const base=`/api/projects/${encodeURIComponent(job.project_id)}/visual/${encodeURIComponent(job.id)}/live`;
 useEffect(()=>{let live=true;request<{frames?:unknown}>(base).then(v=>{if(live&&Array.isArray(v.frames))setFrames(v.frames.filter((f):f is string=>typeof f==='string'&&/^[0-9a-f]{12}\/frame-\d{4}\.png$/.test(f)));}).catch(()=>{});return()=>{live=false;};},[base,updatedAt]);
 if(!frames.length)return null;
 const items=frames.map((f,i)=>({src:`${base}/${f}`,label:`最新渲染的关键帧 · ${STILL_LABELS[i]??`第 ${i+1} 张`}`}));
 return <div className="vw-live" aria-label="最新渲染的画面">
  {items.map((item,i)=><button key={item.src} type="button" className="vw-frame-btn" onClick={()=>setZoomAt(i)} title="点击放大查看"><img alt="最新渲染的关键帧" src={item.src}/></button>)}
  <small>Agent 最新一轮渲染的画面（开头 · 中段 · 结尾），点击可放大查看。</small>
  {zoomAt!==null&&<FrameLightbox images={items} index={zoomAt} onSelect={setZoomAt} onClose={()=>setZoomAt(null)}/>}
 </div>;
}

/** Fullscreen theater modal for watching a chapter video in large size without bloating the inline workspace. */
export function VideoTheaterModal({src,title,startTime,onClose}:{src:string;title:string;startTime:number;onClose:(currentTime:number)=>void}){
 const modalVideo=useRef<HTMLVideoElement>(null);
 useEffect(()=>{
  const prevOverflow=document.body.style.overflow;
  document.body.style.overflow='hidden';
  const onKey=(e:KeyboardEvent)=>{
   if(e.key==='Escape')onClose(modalVideo.current?.currentTime??startTime);
  };
  window.addEventListener('keydown',onKey);
  return()=>{window.removeEventListener('keydown',onKey);document.body.style.overflow=prevOverflow;};
 },[onClose,startTime]);
 return <div className="vw-lightbox" role="dialog" aria-modal="true" aria-label={title} onClick={e=>{if(e.target===e.currentTarget)onClose(modalVideo.current?.currentTime??startTime);}}>
  <div className="vw-lightbox-body vw-theater-body">
   <header><span>{title}</span><button type="button" onClick={()=>onClose(modalVideo.current?.currentTime??startTime)} aria-label="关闭放大播放"><X size={16}/></button></header>
   <video ref={modalVideo} controls autoPlay src={src} onLoadedMetadata={e=>{if(startTime>0)e.currentTarget.currentTime=startTime;}}/>
  </div>
 </div>;
}

export const STILL_LABELS=['开头','中段','结尾'];

export function VisualMedia({projectId,job,diagnostics=false,videoRef,compact=false,actions,sideExtra}:{projectId:string;job:VisualJob;diagnostics?:boolean;videoRef?:React.Ref<HTMLVideoElement>;compact?:boolean;actions?:React.ReactNode;sideExtra?:React.ReactNode}) {
  const [zoomAt,setZoomAt]=useState<number|null>(null);
  const stills=diagnostics?reviewFrames(job.result?.frames??[]).map((name,i)=>({name,src:visualFileUrl(projectId,job.id,name),label:STILL_LABELS[i]??`第 ${i+1} 帧`})):[];
  const player=job.state==='succeeded'&&job.result?.video?<video ref={videoRef} controls preload="metadata" src={visualFileUrl(projectId,job.id,job.result.video)}/>:null;
  const links=<div className="vw-media-links">
    {actions}
    {job.state==='succeeded'&&job.result?.video&&<a className="vw-download-link" href={visualFileUrl(projectId,job.id,job.result.video)} download>下载 MP4</a>}
    {job.state==='succeeded'&&job.result?.srt&&<a className="vw-download-link" href={visualFileUrl(projectId,job.id,job.result.srt)} download>下载 SRT</a>}
  </div>;
  return <>{job.result?.backup==='pending'&&<p className="vw-warning" role="status">这个视频尚未备份到 TOS（上传失败），目前只保存在本机；执行器每 10 分钟自动重试，备份前请勿清理本机缓存。</p>}
    {compact?<div className="vw-media-split">
      <div className="vw-media-player">
        {player}
        {links}
      </div>
      <div className="vw-media-side">
        {diagnostics&&stills.length>0&&<>
          <div className="vw-side-label">关键帧速览（点击放大）</div>
          <div className="vw-stills vw-stills-side">{stills.map((s,i)=><figure key={s.name}><button type="button" className="vw-frame-btn" onClick={()=>setZoomAt(i)} title="点击放大查看"><img alt={s.label} src={s.src}/></button><figcaption>{s.label}</figcaption></figure>)}</div>
        </>}
        {sideExtra}
      </div>
    </div>:<>
      <div className="vw-media-compact-single">{player}</div>
      {diagnostics&&stills.length>0&&<div className="vw-stills">{stills.map((s,i)=><figure key={s.name}><button type="button" className="vw-frame-btn" onClick={()=>setZoomAt(i)} title="点击放大查看"><img alt={s.label} src={s.src}/></button><figcaption>{s.label}</figcaption></figure>)}</div>}
      {links}
    </>}
    {zoomAt!==null&&<FrameLightbox images={stills} index={zoomAt} onSelect={setZoomAt} onClose={()=>setZoomAt(null)}/>}
  </>;
}
