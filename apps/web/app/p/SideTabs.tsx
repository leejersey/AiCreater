'use client';
// The right side's other tabs: the storyboard script, ideas (hot items from free sources, sent to the agent in one
// click) and tasks & costs (exports, content review, publishing copy).
import {useEffect,useState} from 'react';
import Link from 'next/link';
import type {Project} from '../../lib/editor';
import {request} from '../../lib/editor';
import {visualFileUrl,type VisualJob} from '../../lib/visual-workbench';
import type {ConfirmOptions} from '../ConfirmContext';
import {CourseCosts,costSummary,VisualJobStatus} from '../workbench/status';

type Act=(fn:()=>Promise<unknown>)=>Promise<void>;

export function ScriptTab({project,disabled,act,confirm,onProject}:{project:Project;disabled:boolean;act:Act;confirm:(o:ConfirmOptions)=>Promise<boolean>;onProject:(p:Project)=>void}){
  const saved=((project.config as {manuscript?:{markdown?:string}}|undefined)?.manuscript?.markdown)??project.source_text??'';
  const [text,setText]=useState(saved);
  useEffect(()=>setText(saved),[saved]);
  const voiced=project.scenes.some(s=>s.scene.narration.audio_asset_id);
  return <div className="script-tab">
    <p className="hint">整份分镜稿：每段 <code>## [id] 标题</code>，下面 <code>### 口播</code>、<code>### 画面素材</code>、<code>### 画面意图</code>。保存后按段落重建章节。也可以直接让 Agent 改。</p>
    <textarea value={text} rows={24} maxLength={24000} disabled={disabled} onChange={e=>setText(e.target.value)} aria-label="分镜稿"/>
    <div className="vw-toolbar"><button type="button" className="primary" disabled={disabled||text===saved||!text.trim()} onClick={()=>void act(async()=>{
      if(voiced&&!await confirm({title:'按新文稿重建章节',message:'现有章节的配音和画面会被移除（历史记录保留），需要重新配音（付费）和出画面。',confirmText:'重建章节',variant:'warning'}))return;
      onProject(await request<Project>(`/api/projects/${project.id}/script`,{expected_revision:project.revision,markdown:text}));})}>保存并重建章节</button>
      <button type="button" disabled={text===saved} onClick={()=>setText(saved)}>撤销修改</button></div>
  </div>;
}

type HotItem={title:string;url?:string;summary?:string;metrics?:string};
const SOURCES=[{id:'github',name:'GitHub'},{id:'hackernews',name:'Hacker News'},{id:'bilibili',name:'B站'}];
const CATEGORIES=[{id:'ai',name:'AI'},{id:'code',name:'编程'},{id:'product',name:'产品'},{id:'business',name:'商业'},{id:'science',name:'科普'}];

export function IdeasTab({onSend}:{onSend:(text:string)=>void}){
  const [source,setSource]=useState('github'),[category,setCategory]=useState('ai');
  const [items,setItems]=useState<HotItem[]|null>(null),[message,setMessage]=useState('');
  useEffect(()=>{setItems(null);request<{items:HotItem[];message?:string;status?:string}>(`/api/studio/hot?source=${source}&category=${category}&window=week`)
    .then(r=>{setItems(r.items??[]);setMessage(r.status==='ok'?'':r.message??'');}).catch(e=>{setItems([]);setMessage(e instanceof Error?e.message:'读取失败');});},[source,category]);
  return <div className="ideas-tab">
    <div className="tpl-filters">{SOURCES.map(s=><button key={s.id} type="button" aria-pressed={source===s.id} onClick={()=>setSource(s.id)}>{s.name}</button>)}
      <span className="hint">·</span>{CATEGORIES.map(c=><button key={c.id} type="button" aria-pressed={category===c.id} onClick={()=>setCategory(c.id)}>{c.name}</button>)}</div>
    {message&&<p className="hint">{message}</p>}
    {!items?<p className="hint">正在读取…</p>:<ul className="ideas-list">{items.map((it,i)=><li key={i}>
      <a href={it.url} target="_blank" rel="noreferrer noopener">{it.title}</a>{it.metrics&&<small className="hint"> · {it.metrics}</small>}
      {it.summary&&<p>{it.summary.slice(0,140)}</p>}
      <button type="button" className="link-button" onClick={()=>onSend(`看看这个热点适不适合做一支视频，适合的话给我两三个讲法：${it.title}${it.url?`（${it.url}）`:''}`)}>发给 Agent</button>
    </li>)}</ul>}
    <p className="hint">需要付费检索的 X / YouTube、以及对标拆解，在 <Link href="/studio">完整的选题页</Link>。</p>
  </div>;
}

export function TasksTab({project,jobs,costs,disabled,act,onReview,onPublish}:{project:Project;jobs:VisualJob[];costs:CourseCosts|null;disabled:boolean;act:Act;onReview:()=>void;onPublish:()=>void}){
  const exports=jobs.filter(j=>j.kind==='export');
  const ready=project.scenes.length>0&&project.scenes.every(s=>jobs.some(j=>j.scene_id===s.id&&j.kind==='agent'&&j.result?.accepted&&j.current!==false));
  return <div className="tasks-tab">
    {costs&&<p>已花费：{costSummary(costs)}</p>}
    <div className="vw-toolbar">
      <button type="button" className="primary" disabled={disabled||!ready} title={ready?undefined:'每章都需要一个已确认的画面'}
        onClick={()=>void act(()=>request(`/api/projects/${project.id}/visual/export`,{expected_revision:project.revision,confirmed:true}))}>导出整片（免费）</button>
      <button type="button" onClick={onReview}>内容审核</button>
      <button type="button" onClick={onPublish}>发布文案</button>
    </div>
    <h4>导出记录</h4>
    {!exports.length?<p className="hint">还没有导出。</p>:<ul className="tasks-list">{exports.map(j=><li key={j.id}><VisualJobStatus job={j}/>
      {j.state==='succeeded'&&j.result?.video&&<a href={visualFileUrl(project.id,j.id,j.result.video)} download>下载 MP4</a>}</li>)}</ul>}
    <h4>最近的画面任务</h4>
    <ul className="tasks-list">{jobs.filter(j=>j.kind!=='export').slice(0,12).map(j=><li key={j.id}>
      第 {project.scenes.findIndex(s=>s.id===j.scene_id)+1||'?'} 章 · {j.agent?.source==='layout'?'版式':j.agent?.source==='custom'?'定制':j.agent?.source==='edit'?'改字':j.kind==='restyle'?'重渲染':'Agent'} · <VisualJobStatus job={j}/></li>)}</ul>
  </div>;
}
