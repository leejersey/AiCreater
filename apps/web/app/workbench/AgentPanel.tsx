'use client';
// A chapter's Agent video: start, follow, confirm or revise it, and the notice when its theme or voice changed.
import React,{useRef,useState} from 'react';
import {visualFileUrl,canAcceptAgent,momentNote,renderedTheme,sameLook,type VisualJob} from '../../lib/visual-workbench';
import {themeName,type ThemeSummary} from '../../lib/themes';
import {RefreshCw,Check,Film} from '../Icons';
import {VisualTaskProgress} from './status';
import {VideoTheaterModal,VisualMedia} from './media';

/** One paid job designs, checks and renders the chapter. */
/** A version drawn before the course changed theme: say so, and offer (or show) a free re-render in the current theme. */
export function ThemeNotice({projectId,job,restyle,themes,courseTheme,courseAccent,now,updatedAt,disabled,blockedReason,onRestyle,onRefresh,onCancel}:{projectId:string;job:VisualJob;restyle?:VisualJob;
 themes:ThemeSummary[];courseTheme:string;courseAccent?:string|null;now:number;updatedAt:number;disabled:boolean;blockedReason?:string;onRestyle:()=>void;onRefresh:()=>void;onCancel:()=>void}){
 const fallback=themes.find(t=>t.default)?.id??courseTheme;
 const lookChanged=!sameLook(job,fallback,courseTheme,courseAccent),voiceChanged=job.agent?.timingCurrent===false;
 if(job.state!=='succeeded'||(!lookChanged&&!voiceChanged))return null;
 const look=(id:string,accent?:string|null)=>themeName(themes,id)+(accent?` · 强调色 ${accent}`:'');
 const [was,now_]=[look(renderedTheme(job,fallback),job.theme_accent),look(courseTheme,courseAccent)];
 const running=!!restyle&&['queued','running'].includes(restyle.state);
 return <div className="vw-theme-note" aria-label="主题提示">
  {lookChanged&&<p>这个版本按「{was}」主题渲染，课程现在是「{now_}」。确认不受影响，完整视频导出会按「{now_}」渲染。</p>}
  {voiceChanged&&<p>本章已重新配音：这个画面会跟随新配音（不用重新生成），确认仍然有效；下方是按新配音重新渲染的视频。</p>}
  {restyle?.state==='succeeded'&&restyle.result?.video?<><p>按「{now_}」{voiceChanged?'和新配音':''}重渲染的视频：</p><VisualMedia projectId={projectId} job={restyle}/></>
   :running?<VisualTaskProgress job={restyle!} now={now} updatedAt={updatedAt} disabled={disabled} onRefresh={onRefresh} onCancel={onCancel}/>
   :<><div className="vw-toolbar"><button disabled={disabled||!!blockedReason} onClick={onRestyle}><RefreshCw size={14}/>{voiceChanged&&!lookChanged?'按新配音重渲染（免费）':`按「${now_}」重渲染预览（免费）`}</button></div>
    {restyle?.state==='failed'&&<p role="alert">{restyle.error||'重渲染失败，未自动重试。'}</p>}</>}
 </div>;
}

/** hidePrimary: the workbench's 「下一步」 bar starts and confirms; generating again and revising move to 「更多操作」. */
export function VisualAgentPanel({projectId,job,exported,now,updatedAt,disabled,blockedReason,onStart,onRefresh,onCancel,onAccept,onRevise,children,hidePrimary=false,captions}:{projectId:string;job?:VisualJob;exported?:VisualJob;now:number;updatedAt:number;disabled:boolean;blockedReason?:string;onStart:()=>void;onRefresh:()=>void;onCancel:()=>void;onAccept?:()=>void;onRevise?:(feedback:string)=>void;children?:React.ReactNode;hidePrimary?:boolean;captions?:{text:string;start_frame:number;end_frame:number}[]}){
 const running=!!job&&['queued','running'].includes(job.state);
 const [feedback,setFeedback]=useState('');
 const [theaterTime,setTheaterTime]=useState<number|null>(null);
 const video=useRef<HTMLVideoElement>(null),more=useRef<HTMLDetailsElement>(null),feedbackRef=useRef<HTMLTextAreaElement>(null);
 // Pause the video where something is wrong, then anchor the note there: the Agent sees the time and the sentence.
 const noteMoment=()=>{const v=video.current;if(!v)return;v.pause();const note=momentNote(v.currentTime,captions);
  setFeedback(f=>(f.trim()?f.trimEnd()+'\n':'')+note);
  if(more.current)more.current.open=true;
  requestAnimationFrame(()=>{feedbackRef.current?.scrollIntoView({behavior:'smooth',block:'center'});feedbackRef.current?.focus();});};
 const openTheater=()=>{const v=video.current;const t=v?v.currentTime:0;v?.pause();setTheaterTime(t);};
 const closeTheater=(t:number)=>{setTheaterTime(null);if(video.current&&Number.isFinite(t))video.current.currentTime=t;};
 const videoSrc=job&&job.state==='succeeded'&&job.result?.video?visualFileUrl(projectId,job.id,job.result.video):'';
 return <div aria-label="Agent 视频" className="vw-current-video">
  <div className="vw-agent-head">
   <div className="vw-agent-title-row">
    <h3>{job?.agent?.source==='layout'?'版式画面':job?.agent?.source==='edit'?'改过文字的画面':job?.agent?.source==='custom'?'定制画面（外部 Agent 编写）':'Agent 视频'}</h3>
    {job&&job.result?.accepted===true&&<span className="vw-accepted-pill"><Check size={12}/>已确认此版本 · 可用于完整视频导出</span>}
   </div>
   {job&&job.state==='succeeded'&&job.result?.agent&&job.agent?.source!=='agent'&&<p className="vw-agent-stats">{job.agent?.source==='edit'?'按新文字重新渲染':job.agent?.source==='custom'?'由外部 Agent 编写的画面代码渲染':'按版式和填写的文字渲染'}，已通过全部自动检查 · 未调用模型、免费</p>}
   {job&&job.state==='succeeded'&&job.result?.agent&&job.agent?.source==='agent'&&<p className="vw-agent-stats">{job.result.agent.finish_by==='model'?'Agent 已自检并通过检查':'Agent 未自行收尾，已采用最后一个通过检查的版本'} · {job.result.agent.turns} 轮 · 输出 {job.result.agent.output_tokens.toLocaleString('zh-CN')} token{job.agent?.llm?.source==='account'?` · 模型 ${job.agent.llm.model}（你的配置）`:''}</p>}
  </div>
  {!job&&<p className="hint">由 Agent 自行设计画面并检查，通过后直接生成本章视频（使用当前配音与字幕）。</p>}
  {job?.agent?.revision&&<p className="hint" style={{margin:'4px 0 8px'}}>按意见修改自上一版：「{job.agent.revision.feedback}」</p>}
  {!hidePrimary&&job&&onAccept&&canAcceptAgent(job)&&!job.result?.accepted&&<div className="vw-toolbar"><button disabled={disabled} onClick={onAccept}><Check size={14}/>看完后确认此版本</button></div>}
  {job&&job.state==='succeeded'&&<VisualMedia projectId={projectId} job={job} diagnostics videoRef={video} compact
   actions={<>
    {videoSrc&&<button type="button" onClick={openTheater}>放大观看</button>}
    {onRevise&&canAcceptAgent(job)&&<button type="button" disabled={disabled||running} onClick={noteMoment}>在当前画面提意见</button>}
   </>}
   sideExtra={<p className="vw-export-note">完整视频导出将使用：{!exported?'暂无已确认的版本':exported.id===job?.id?'当前这个版本':`更早确认的版本${exported.created_at?`（${new Date(exported.created_at).toLocaleString('zh-CN',{hour12:false})}）`:''}`}</p>}/>}
  {theaterTime!==null&&videoSrc&&<VideoTheaterModal src={videoSrc} title="Agent 视频 · 放大观看" startTime={theaterTime} onClose={closeTheater}/>}
  {children}
  {(!job||job.state!=='succeeded')&&<p className="vw-export-note">完整视频导出将使用：{!exported?'暂无已确认的版本':exported.id===job?.id?'上方这个版本':`更早确认的版本${exported.created_at?`（${new Date(exported.created_at).toLocaleString('zh-CN',{hour12:false})}）`:''}`}</p>}
  {job&&job.state!=='succeeded'&&<VisualTaskProgress job={job} now={now} updatedAt={updatedAt} disabled={disabled} onRefresh={onRefresh} onCancel={onCancel} onRestart={running||blockedReason?undefined:onStart}/>}
  {job?.state==='failed'&&typeof job.result?.requests_dispatched==='number'&&<p>{job.result.requests_dispatched?`本次已消耗 ${job.result.requests_dispatched} 轮模型调用。`:'本次没有产生模型消耗。'}</p>}
  {(()=>{
   const actions=<>{job&&onRevise&&canAcceptAgent(job)&&<div className="vw-revise"><label>修改意见（说清楚哪里不满意、想要怎样，比如「第 2 段的流程图太小，放大到占画面一半」）
    <textarea ref={feedbackRef} maxLength={2000} rows={3} value={feedback} disabled={disabled||running||!!blockedReason} onChange={e=>setFeedback(e.target.value)}/></label>
    <div className="vw-toolbar"><button disabled={disabled||running||!!blockedReason||!feedback.trim()} onClick={()=>onRevise(feedback)}>按意见修改（付费）</button></div></div>}
   {(!hidePrimary||job)&&<div className="vw-toolbar"><button disabled={disabled||running||!!blockedReason} onClick={onStart}><Film size={14}/>{job?(job.agent?.source==='agent'?'Agent 重新生成（付费）':'改用 Agent 定制画面（付费）'):'Agent 生成视频（付费）'}</button></div>}
   {blockedReason&&!running&&<p>{blockedReason}</p>}</>;
   return hidePrimary?(job?<details ref={more} className="vw-more"><summary>更多操作</summary>{actions}</details>:null):actions;
  })()}
 </div>;
}
