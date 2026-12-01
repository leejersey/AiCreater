'use client';
// Job status words, the version history line, the progress of a running job and the course cost summary.
import React,{useState} from 'react';
import {videoTaskStatus,videoProgress,failureAction,type VisualJob} from '../../lib/visual-workbench';
import {RefreshCw,X} from '../Icons';
import {LiveFrames} from './media';

export function VisualJobStatus({job}:{job:VisualJob}) {
  return <>{job.stage&&<p>执行阶段：{job.stage}</p>}{job.state==='failed'&&<p role="alert">{job.error||'任务未完成，请检查当前项目与任务状态。'} 未自动重试。</p>}</>;
}

export const states:Record<string,string>={queued:'排队中',running:'执行中',succeeded:'已完成',failed:'失败，未自动重试',cancelled:'已取消'};

export const kinds:Record<VisualJob['kind'],string>={agent:'Agent 生成',export:'完整视频导出',restyle:'按新主题重渲染'};

export function VisualHistoryEntry({job,children}:{job:VisualJob;children?:React.ReactNode}){
 const [open,setOpen]=useState(false);
 return <details className="vw-history-entry" onToggle={e=>setOpen(e.currentTarget.open)}><summary>{kinds[job.kind]} · {videoTaskStatus(job)}{job.current===false?' · 历史版本':''}</summary>{open&&children}</details>;
}

export type CourseCosts={voice:{characters:number;cny:number};agent:{server:{input:number;cached_input:number;output:number;cny:number|null};own_model:{input:number;output:number}};
 prices:{deepseek_configured:boolean};next_agent:{max_output_tokens:number;max_output_cny:number|null}};

export const wan=(n:number)=>n>=10000?`${(n/10000).toFixed(1)} 万`:String(n);

/** What the course has used so far: voice in yuan; Agent tokens, in yuan only when DeepSeek prices are configured. */
export function costSummary(c:CourseCosts):string{
 const parts=[`配音 ¥${c.voice.cny.toFixed(2)}`];
 const s=c.agent.server;
 if(s.input||s.output)parts.push(`Agent 输入 ${wan(s.input)}（缓存 ${wan(s.cached_input)}）/ 输出 ${wan(s.output)} token${s.cny!=null?`（约 ¥${s.cny.toFixed(2)}）`:''}`);
 if(c.agent.own_model.input||c.agent.own_model.output)parts.push(`你的模型 输入 ${wan(c.agent.own_model.input)} / 输出 ${wan(c.agent.own_model.output)} token`);
 return '已用：'+parts.join(' · ');
}

export function VisualTaskProgress({job,now,updatedAt,disabled,onCancel,onRefresh,onRestart}:{job:VisualJob;now:number;updatedAt:number;disabled:boolean;onCancel:()=>void;onRefresh:()=>void;onRestart?:()=>void}){
 const progress=videoProgress(job,now);
 const fix=failureAction(job);
 return <div className="vw-task-feedback" aria-label="视频任务进度">
  <p role={job.state==='failed'?'alert':'status'}><strong>{progress.label}</strong></p>
  <ol className="vw-progress-steps" aria-label="视频制作阶段">{['排队','生成与检查','渲染视频','视频就绪'].map((label,i)=><li key={label} aria-current={progress.step===i+1?'step':undefined} data-complete={progress.step>i+1}><span>{i+1}</span>{label}</li>)}</ol>
  {progress.active&&<progress aria-label={progress.label}/>}
  {job.kind==='agent'&&job.state==='running'&&<LiveFrames job={job} updatedAt={updatedAt}/>}
  <p>{progress.detail}</p>
  <div className="vw-task-meta" aria-live="off">{progress.elapsed&&<span>{progress.elapsed}</span>}{updatedAt>0&&<span>最近更新 {new Date(updatedAt).toLocaleTimeString('zh-CN',{hour12:false})}</span>}{progress.active&&now-updatedAt>15000&&updatedAt>0&&<span className="vw-warning">状态超过15秒未更新，请刷新检查</span>}</div>
  {fix&&<div className="vw-toolbar vw-fix">{fix.href?<a className="primary-link" href={fix.href}>{fix.label}</a>
   :<button disabled={disabled||(fix.action==='restart'&&!onRestart)} onClick={fix.action==='restart'?onRestart:onRefresh}>{fix.label}</button>}</div>}
  <div className="vw-toolbar"><button disabled={disabled} onClick={onRefresh}><RefreshCw size={14}/>刷新状态</button>{progress.active&&<button disabled={disabled} onClick={onCancel}><X size={14}/>取消任务</button>}</div>
 </div>;
}
