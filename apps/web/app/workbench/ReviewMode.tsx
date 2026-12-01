'use client';
// Continuous review: chapter after chapter, keyboard-driven, confirm or revise at a moment in the video.
import {useCallback,useEffect,useRef,useState} from 'react';
import type {SceneRow} from '../../lib/editor';
import {visualFileUrl,momentNote,type VisualJob} from '../../lib/visual-workbench';
import {ArrowLeft,Check,X} from '../Icons';

export type ReviewItem={index:number;row:SceneRow;job:VisualJob};

/** Every chapter waiting for confirmation, one after another: watch, then confirm, write feedback or skip.
 * Keys: J next, K previous, Enter confirm, Esc close (not while typing feedback). */
export function ReviewMode({projectId,items,disabled,onAccept,onRevise,onClose}:{projectId:string;items:ReviewItem[];disabled:boolean;
 onAccept:(job:VisualJob)=>Promise<void>;onRevise:(item:ReviewItem,feedback:string)=>void;onClose:()=>void}){
 const [at,setAt]=useState(0),[feedback,setFeedback]=useState('');
 const video=useRef<HTMLVideoElement>(null),feedbackRef=useRef<HTMLTextAreaElement>(null);
 const item=items[Math.min(at,items.length-1)];
 useEffect(()=>{setFeedback('');},[item?.job.id]);
 useEffect(()=>{
  const prevOverflow=document.body.style.overflow;
  document.body.style.overflow='hidden';
  return()=>{document.body.style.overflow=prevOverflow;};
 },[]);
 const captureMoment=useCallback(()=>{
  const v=video.current;if(!v||!item)return;
  v.pause();
  setFeedback(f=>(f.trim()?f.trimEnd()+'\n':'')+momentNote(v.currentTime,item.row.scene.captions));
  requestAnimationFrame(()=>feedbackRef.current?.focus());
 },[item]);
 useEffect(()=>{
  const key=(e:KeyboardEvent)=>{
   const target=e.target as HTMLElement|null;
   const tag=target?.tagName;
   if(tag==='TEXTAREA'||tag==='INPUT'||tag==='SELECT'||target?.isContentEditable){
    if(e.key==='Escape')onClose();
    return;
   }
   if(e.key==='Escape')onClose();
   else if(e.key==='j'||e.key==='J')setAt(i=>Math.min(i+1,items.length-1));
   else if(e.key==='k'||e.key==='K')setAt(i=>Math.max(i-1,0));
   else if(e.key===' '){
    const v=video.current;if(!v)return;
    e.preventDefault();if(v.paused)void v.play().catch(()=>{});else v.pause();
   }else if(e.key==='ArrowLeft'){
    const v=video.current;if(!v)return;e.preventDefault();v.currentTime=Math.max(0,v.currentTime-2);
   }else if(e.key==='ArrowRight'){
    const v=video.current;if(!v)return;e.preventDefault();v.currentTime=Math.min(v.duration||v.currentTime+2,v.currentTime+2);
   }else if(e.key==='n'||e.key==='N'){
    e.preventDefault();captureMoment();
   }else if(e.key==='Enter'&&item&&!disabled&&tag!=='BUTTON'&&tag!=='A'){
    e.preventDefault();void onAccept(item.job);
   }
  };
  window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
 },[items.length,item,disabled,onAccept,onClose,captureMoment]);
 if(!item)return <div className="vw-review" role="dialog" aria-modal="true" aria-label="连续审片"><div className="vw-review-body vw-review-empty"><h2>没有待确认的章节</h2><p className="hint">所有已生成的章节都已处理完成。</p><button className="vw-next-button" onClick={onClose}>关闭</button></div></div>;
 return <div className="vw-review" role="dialog" aria-modal="true" aria-label="连续审片"><div className="vw-review-body">
  <header><h2>连续审片 · 第 {item.index+1} 章（{Math.min(at,items.length-1)+1}/{items.length}）</h2><button onClick={onClose} aria-label="关闭审片"><X size={16}/></button></header>
  <p className="vw-review-text">{item.row.scene.narration.text}</p>
  <video key={item.job.id} ref={video} controls autoPlay preload="auto" src={visualFileUrl(projectId,item.job.id,item.job.result!.video!)}/>
  <p className="vw-review-shortcuts">快捷键：<code>Space</code> 播放/暂停 · <code>←/→</code> 进退 2 秒 · <code>N</code> 在当前画面提意见 · <code>Enter</code> 确认 · <code>J/K</code> 切换 · <code>Esc</code> 关闭</p>
  <label>修改意见（可选；在画面有问题时暂停，再点「在当前画面提意见」或按 N）
   <textarea ref={feedbackRef} rows={2} maxLength={2000} value={feedback} disabled={disabled} onChange={e=>setFeedback(e.target.value)}/></label>
  <div className="vw-toolbar">
   <button className="vw-next-button" disabled={disabled} onClick={()=>void onAccept(item.job)}><Check size={14}/>确认此版本（Enter）</button>
   <button disabled={disabled} onClick={captureMoment}>在当前画面提意见</button>
   <button disabled={disabled||!feedback.trim()} onClick={()=>onRevise(item,feedback)}>按意见修改（付费）</button>
   <button disabled={at>=items.length-1} onClick={()=>setAt(i=>i+1)}>跳过（J）</button>
   <button disabled={at===0} onClick={()=>setAt(i=>i-1)}>上一章（K）</button>
  </div>
 </div></div>;
}
