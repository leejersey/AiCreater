'use client';
// 参考对比 (a recreation project): the reference video and its shots, the agent's style notes and draft theme, the
// side-by-side comparisons it made, and its proposal, which only the person saves to the shared library.
import {useCallback,useEffect,useState} from 'react';
import {request} from '../../lib/editor';
import type {RecreationState} from '../../lib/recreate';

const STATUS:Record<string,string>={ready:'Codex 正在看参考、画代表镜头',proposed:'Codex 已提出方案，等你确认',saved:'已存进风格库'};

export function RecreationTab({projectId,revision,onSaved}:{projectId:string;revision:number;onSaved:()=>void}){
  const base='/api/projects/'+encodeURIComponent(projectId);
  const [state,setState]=useState<RecreationState|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[at,setAt]=useState(0);
  const load=useCallback(()=>request<RecreationState>(base+'/recreation').then(s=>{setState(s);setAt(Date.now());}).catch(e=>setError(e instanceof Error?e.message:'读取复刻失败')),[base]);
  useEffect(()=>{void load();const timer=setInterval(()=>void load(),8000);return()=>clearInterval(timer);},[load,revision]);
  if(error&&!state)return <p role="alert" className="dk-alert-bar">{error}</p>;
  if(!state)return <p role="status" className="hint">正在读取复刻…</p>;
  const r=state.recreation,proposal=r.proposal,file=(name:string)=>`${base}/reference/${name}?v=${at}`;
  async function save(){
    if(!window.confirm('把这个复刻存进风格库？主题、模版和镜头样例所有人都能用，之后只有你能删除。'))return;
    setBusy(true);setError('');
    try{await request(base+'/recreation/save',{});await load();onSaved();}catch(e){setError(e instanceof Error?e.message:'保存失败');}finally{setBusy(false);}
  }
  return <div className="recreation-tab">
    <section className="recreation-status">
      <h3>复刻：{STATUS[r.status]??r.status}</h3>
      <p className="hint">参考视频 {state.reference?`${Math.round(state.reference.duration)} 秒，切成 ${state.reference.shots.length} 个镜头`:'还没有切好'}。只复刻风格和结构，不搬运原片的文字、人物和素材。</p>
      {proposal&&<div className="recreation-proposal">
        <p><b>主题</b> {proposal.theme_name}　<b>模版</b> {proposal.template.name}{proposal.template.summary?`（${proposal.template.summary}）`:''}</p>
        <p className="hint">结构：{proposal.template.formula.steps.map(s=>`${s.role} ${s.seconds}s`).join(' → ')}；镜头样例：第 {proposal.sample_chapters.join('、')} 章</p>
        {r.status==='proposed'&&<button type="button" className="dk-btn-primary" disabled={busy} onClick={()=>void save()}>{busy?'正在保存…':'存进风格库'}</button>}
        {r.status==='saved'&&<p className="hint">已保存：主题 <code>{r.theme_id}</code>，模版在「模版 → 我的模版」，主题在「模版 → 主题」。</p>}
      </div>}
      {error&&<p role="alert" className="dk-alert-bar">{error}</p>}
    </section>
    {state.draft_theme&&<section><h4>主题草稿</h4><div className="recreation-swatches">
      {['background','surface','foreground','accent','secondary'].map(k=><span key={k} title={k} style={{background:state.draft_theme!.colors[k]}}/>)}</div></section>}
    {state.compares.length>0&&<section><h4>对照（左参考，右复刻；上中下为开头、中间、结尾）</h4>
      <div className="recreation-compares">{state.compares.map(name=><figure key={name}><img src={file('compare/'+name)} alt={name} loading="lazy"/>
        <figcaption>{name.replace('.png','').replace('chapter-','第 ').replace('-shot-',' 章 · 镜头 ')}</figcaption></figure>)}</div></section>}
    {state.reference&&<section><h4>参考视频</h4>
      <video className="recreation-video" src={file('video.mp4')} controls muted playsInline/>
      <img className="recreation-sheet" src={file('sheet.jpg')} alt="参考视频的镜头总览"/></section>}
    {state.style&&<section><h4>风格说明（recreation/style.md）</h4><pre className="recreation-style">{state.style}</pre></section>}
  </div>;
}
