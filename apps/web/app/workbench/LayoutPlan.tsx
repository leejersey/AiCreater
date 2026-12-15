'use client';
// 版式: the course's layout plan. One model call fills a layout and its words for every chapter (following the video's
// template when it has one); each chapter's layout and words can be changed by hand; drawing a chapter from its layout is
// a free local render. Also the words editor for a finished version (layout or Agent) of a chapter.
import {useEffect,useState} from 'react';
import type {Project,SceneRow} from '../../lib/editor';
import {request} from '../../lib/editor';
import {blankContent,cleanContent,contentProblem,layoutName,migrateContent,type Content,type Layout,type LayoutPlan,type PlanChapter} from '../../lib/layouts';
import type {VisualJob} from '../../lib/visual-workbench';
import {Modal} from '../Modal';
import {ContentFields,LayoutFields} from './LayoutFields';

type Act=(fn:()=>Promise<unknown>)=>Promise<void>;
type Confirm=(o:{title:string;message:string;confirmText:string;variant?:'warning'|'info'})=>Promise<boolean>;

/** One chapter's layout and words, being edited. */
export function LayoutEditor({layouts,initial,disabled,suggested,onSave,onCancel,saveLabel='保存'}:{layouts:Layout[];initial:{layout:string;content:Content};disabled:boolean;
  suggested?:string[];onSave:(layout:string,content:Content)=>void;onCancel:()=>void;saveLabel?:string}){
  const [layoutId,setLayoutId]=useState(initial.layout);
  const [content,setContent]=useState<Content>(initial.content);
  const [note,setNote]=useState('');
  const layout=layouts.find(l=>l.id===layoutId);
  if(!layout)return null;
  const problem=contentProblem(layout,content);
  const change=(id:string)=>{const next=layouts.find(l=>l.id===id);if(!next)return;
    const {content:moved,dropped}=migrateContent(content,next);setLayoutId(id);setContent(moved);
    setNote(dropped.length?`换成「${next.name}」后，${dropped.length} 项内容没有对应的字段，已去掉。`:'');};
  return <div className="lp-editor">
    <label className="lf-field">版式
      <select value={layoutId} disabled={disabled} onChange={e=>change(e.target.value)}>
        {suggested?.length?<optgroup label="模版建议">{suggested.map(id=><option key={id} value={id}>{layoutName(layouts,id)}</option>)}</optgroup>:null}
        <optgroup label="全部版式">{layouts.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</optgroup>
      </select></label>
    <p className="hint">{layout.use}</p>
    {note&&<p className="hint" role="status">{note}</p>}
    <LayoutFields layout={layout} value={content} disabled={disabled} onChange={setContent}/>
    {problem&&<p className="lf-problem" role="alert">{problem}</p>}
    <div className="vw-toolbar"><button type="button" className="primary" disabled={disabled||!!problem} onClick={()=>onSave(layoutId,cleanContent(layout,content))}>{saveLabel}</button>
      <button type="button" disabled={disabled} onClick={onCancel}>取消</button></div>
  </div>;
}

export function LayoutPlanModal({open,project,plan,disabled,act,confirm,toast,onPlan,onClose,onDrawChapter,onDrawAll,onPilot,needsVoice}:{open:boolean;project:Project;plan:LayoutPlan|null;
  disabled:boolean;act:Act;confirm:Confirm;toast:(m:string,o?:{variant?:'success'|'info'|'error'})=>void;onPlan:(p:LayoutPlan)=>void;onClose:()=>void;
  onDrawChapter:(sceneId:string)=>void;onDrawAll:()=>void;onPilot:()=>void;needsVoice:number}){
  const [editing,setEditing]=useState<string|null>(null);
  const [filling,setFilling]=useState(false);
  useEffect(()=>{if(!open)setEditing(null);},[open]);
  if(!plan)return null;
  const base='/api/projects/'+encodeURIComponent(project.id)+'/visual/layouts';
  const filled=plan.chapters.filter(c=>c.layout).length;
  const fill=()=>void act(async()=>{
    const count=project.scenes.length;
    if(!await confirm({title:filled?'重新按版式填写全部章节（计费）':'按版式填写全部章节（计费）',
      message:`调用一次内容模型，为 ${count} 章各选一个版式并写出画面上的文字${plan.template?`（按模版「${plan.template.name}」每一步建议的版式）`:''}。不改口播；填好后可以逐章修改，出画面在本机进行、免费。${filled?'已填写的内容会被覆盖。':''}`,
      confirmText:'确认调用一次模型',variant:'warning'}))return;
    setFilling(true);
    try{onPlan(await request<LayoutPlan>(base+'/fill',{confirmed:true}));toast('已为每章填好版式，可以逐章检查修改',{variant:'success'});}
    finally{setFilling(false);}
  });
  const save=(sceneId:string,layout:string,content:Content)=>void act(async()=>{
    onPlan(await request<LayoutPlan>(base+'/chapters/'+encodeURIComponent(sceneId),{layout,content}));setEditing(null);toast('已保存这一章的版式',{variant:'success'});
  });
  const stepOf=(i:number)=>plan.template?Math.min(plan.template.steps.length-1,Math.floor(i*plan.template.steps.length/Math.max(1,project.scenes.length))):-1;
  return <Modal open={open} onClose={onClose} title="画面版式" maxWidth="900px"
    footer={<div className="lp-footer">
      <button type="button" disabled={disabled||!filled} onClick={onDrawAll} title="只处理已配音的章节">已配音的章节按版式出画面（免费）</button>
      {needsVoice>0&&<button type="button" className="primary" disabled={disabled||filled<project.scenes.length} onClick={onPilot}>配音并按版式生成整片</button>}
      <button type="button" onClick={onClose}>关闭</button></div>}>
    <div className="lp-head">
      {plan.template?<p>模版「<b>{plan.template.name}</b>」：{plan.template.steps.join(' → ')}</p>:<p className="hint">这个视频没有套用模版：模型会按每章内容挑版式。</p>}
      <button type="button" className={filled?undefined:'primary'} disabled={disabled||filling} onClick={fill}>{filling?'正在填写（约 20–60 秒）…':filled?'重新填写全部（计费）':'按版式填写全部章节（计费）'}</button>
    </div>
    <p className="hint">版式画面由仓库里设计好的版面加上你的文字组成：出画面免费、几十秒完成，文字随时能改。想要更特别的画面，也可以在章节里让 Agent 定制（付费）。</p>
    <ol className="lp-list">{project.scenes.map((scene:SceneRow,i)=>{
      const entry:PlanChapter=plan.chapters.find(c=>c.scene_id===scene.id)??{scene_id:scene.id,layout:null};
      const step=stepOf(i);
      const suggested=step>=0?plan.template!.layouts[step]:undefined;
      return <li key={scene.id} className="lp-item">
        <div className="lp-item-head">
          <b>第 {i+1} 章</b>
          {step>=0&&<span className="review-kind">{plan.template!.steps[step]}</span>}
          <span className="lp-layout">{entry.layout?layoutName(plan.layouts,entry.layout):'未选版式'}</span>
          {entry.stale&&<span className="lp-stale" title="填写之后口播改过，文字可能对不上">口播已改动</span>}
          <span className="lp-actions">
            <button type="button" className="link-button" disabled={disabled} onClick={()=>setEditing(editing===scene.id?null:scene.id)}>{editing===scene.id?'收起':entry.layout?'修改':'选版式'}</button>
            {entry.layout&&<button type="button" className="link-button" disabled={disabled||scene.state!=='ready'} title={scene.state!=='ready'?'先配音':undefined} onClick={()=>onDrawChapter(scene.id)}>出画面（免费）</button>}
          </span>
        </div>
        <p className="lp-narration">{scene.scene.narration.text.slice(0,90)}{scene.scene.narration.text.length>90?'…':''}</p>
        {entry.layout&&entry.content&&editing!==scene.id&&<p className="lp-summary">{summarize(entry.content)}</p>}
        {editing===scene.id&&<LayoutEditor layouts={plan.layouts} disabled={disabled} suggested={suggested}
          initial={entry.layout&&entry.content?{layout:entry.layout,content:entry.content}:{layout:suggested?.[0]??'title-card',content:blankContent(plan.layouts.find(l=>l.id===(suggested?.[0]??'title-card'))!)}}
          onSave={(layout,content)=>save(scene.id,layout,content)} onCancel={()=>setEditing(null)}/>}
      </li>;
    })}</ol>
  </Modal>;
}

/** The words of a content object on one line, for the plan overview. */
export function summarize(content:Content):string{
  const words:string[]=[];
  const walk=(v:unknown)=>{if(typeof v==='string')words.push(v);else if(typeof v==='number')words.push(String(v));
    else if(Array.isArray(v))v.forEach(walk);else if(v&&typeof v==='object')Object.values(v).forEach(walk);};
  walk(content);
  const line=words.join(' · ');
  return line.length>120?line.slice(0,120)+'…':line;
}

/** Edits the on-screen words of a finished version: by its layout's fields, or in the shape of an Agent scene's content. */
export function TextEditModal({open,job,layouts,disabled,onSave,onClose}:{open:boolean;job:VisualJob|undefined;layouts:Layout[];disabled:boolean;
  onSave:(content:Content,layout?:string)=>void;onClose:()=>void}){
  const original=job?.result?.content;
  const [value,setValue]=useState<unknown>(original);
  useEffect(()=>{setValue(original);},[job?.id]);
  if(!job||!original)return null;
  const layout=job.agent?.source==='layout'&&job.agent.layoutId?layouts.find(l=>l.id===job.agent!.layoutId):undefined;
  return <Modal open={open} onClose={onClose} title="改画面文字（免费）" maxWidth="760px"
    footer={layout?undefined:<div className="vw-toolbar"><button type="button" className="primary" disabled={disabled||JSON.stringify(value)===JSON.stringify(original)} onClick={()=>onSave(value as Content)}>保存并重新渲染（免费）</button><button type="button" onClick={onClose}>取消</button></div>}>
    <p className="hint">只改画面上的文字，不调用模型：保存后在本机重新检查并渲染本章（约半分钟），新版本出现后再确认。文字太长放不下时会提示，原版本保留。</p>
    {layout?<LayoutEditor layouts={layouts} disabled={disabled} initial={{layout:layout.id,content:original}} saveLabel="保存并重新渲染（免费）"
      onSave={(id,content)=>onSave(content,id)} onCancel={onClose}/>
      :<ContentFields value={value} original={original} disabled={disabled} onChange={setValue}/>}
  </Modal>;
}
