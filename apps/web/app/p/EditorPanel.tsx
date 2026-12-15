'use client';
// The right side's 「编辑」 tab: a preview of the chapter (or the exported video), the chapter timeline (order by drag,
// hold and transition, a music track) and the property panel of the selected chapter. The agent edits the same data.
import {useState} from 'react';
import type {Project} from '../../lib/editor';
import {request} from '../../lib/editor';
import {confirmEstimate} from '../../lib/cost-estimates';
import {canAcceptAgent,chapterStatus,estimatedSeconds,latestAgentJob,measuredReady,visualFileUrl,type VisualJob} from '../../lib/visual-workbench';
import {blankContent,layoutName,type Content,type LayoutPlan} from '../../lib/layouts';
import type {ConfirmOptions} from '../ConfirmContext';
import {LayoutEditor,summarize,TextEditModal} from '../workbench/LayoutPlan';

export type Edit={chapters?:Record<string,{hold_seconds?:number;transition?:'crossfade'|'cut'}>;bgm?:{file:string;volume:number;duck:number};caption?:{position:'bottom'|'raised';size:number}};
type Act=(fn:()=>Promise<unknown>)=>Promise<void>;

const SOURCE_LABEL:Record<string,string>={layout:'版式',edit:'改字',custom:'定制',agent:'Agent'};

export function chapterSeconds(project:Project,i:number){
  const s=project.scenes[i];
  return measuredReady(s)&&s.scene.duration_frames?s.scene.duration_frames/30:estimatedSeconds(s.scene.narration.text);
}

export function EditorPanel({project,jobs,plan,selected,onSelect,disabled,act,confirm,onProject,toast}:{project:Project;jobs:VisualJob[];plan:LayoutPlan|null;
  selected:number;onSelect:(i:number)=>void;disabled:boolean;act:Act;confirm:(o:ConfirmOptions)=>Promise<boolean>;onProject:(p:Project)=>void;
  toast:(m:string,o?:{variant?:'success'|'info'|'error'})=>void}){
  const base='/api/projects/'+encodeURIComponent(project.id);
  const edit:Edit=(project.config as {edit?:Edit}|undefined)?.edit??{};
  const row=project.scenes[selected]??project.scenes[0];
  const index=project.scenes.indexOf(row);
  const job=row?latestAgentJob(jobs.filter(j=>j.scene_id===row.id)):undefined;
  const exported=jobs.find(j=>j.kind==='export'&&j.state==='succeeded'&&j.current!==false&&j.result?.video);
  const [whole,setWhole]=useState(false),[dragging,setDragging]=useState<number|null>(null),[editing,setEditing]=useState<'layout'|'text'|null>(null);
  const [narration,setNarration]=useState<{id:string;text:string}|null>(null);
  const total=project.scenes.reduce((n,_,i)=>n+chapterSeconds(project,i)+(edit.chapters?.[project.scenes[i].id]?.hold_seconds??0),0)||1;
  const entry=plan?.chapters.find(c=>c.scene_id===row?.id);
  const editPost=(body:Record<string,unknown>)=>act(async()=>onProject(await request<Project>(base+'/visual/edit',{expected_revision:project.revision,...body})));

  if(!row)return <p className="hint">还没有章节。在左边告诉 Agent 你想做什么视频，它会写好文稿。</p>;
  const src=whole&&exported?visualFileUrl(project.id,exported.id,exported.result!.video!):job?.state==='succeeded'&&job.result?.video?visualFileUrl(project.id,job.id,job.result.video):'';
  const status=chapterStatus(row,jobs);
  const hold=edit.chapters?.[row.id]?.hold_seconds??0,transition=edit.chapters?.[row.id]?.transition??'crossfade';

  return <div className="editor">
    <div className="editor-preview">
      <div className="editor-preview-head">
        <div role="tablist" aria-label="预览">
          <button type="button" role="tab" aria-selected={!whole} onClick={()=>setWhole(false)}>第 {index+1} 章</button>
          <button type="button" role="tab" aria-selected={whole} disabled={!exported} title={exported?undefined:'导出后可以看整片'} onClick={()=>setWhole(true)}>整片</button>
        </div>
        {exported&&<a className="link-button" href={visualFileUrl(project.id,exported.id,exported.result!.video!)} download>下载整片 MP4</a>}
      </div>
      {src?<video key={src} controls preload="metadata" src={src}/>
        :<div className="editor-preview-empty">{whole?'还没有导出整片':job&&['queued','running'].includes(job.state)?`正在出画面…${job.stage?'（'+job.stage+'）':''}`:status.key==='needs_voice'?'这一章还没配音':'这一章还没有画面'}</div>}
    </div>

    <div className="editor-timeline" aria-label="章节时间线">
      <div className="editor-track">
        {project.scenes.map((s,i)=>{
          const sec=chapterSeconds(project,i),h=edit.chapters?.[s.id]?.hold_seconds??0,t=edit.chapters?.[s.id]?.transition??'crossfade';
          const v=latestAgentJob(jobs.filter(j=>j.scene_id===s.id)),st=chapterStatus(s,jobs);
          return <div key={s.id} className="editor-clip-wrap" style={{flexGrow:sec+h}}>
            {i>0&&<button type="button" className={`editor-transition editor-transition-${t}`} disabled={disabled} title={t==='cut'?'硬切（点击改为交叠）':'交叠（点击改为硬切）'}
              onClick={()=>void editPost({chapters:{[s.id]:{transition:t==='cut'?'crossfade':'cut'}}})}>{t==='cut'?'|':'⟋'}</button>}
            <button type="button" draggable={!disabled} aria-pressed={i===index} className="editor-clip" data-status={st.key}
              onClick={()=>onSelect(i)} onDragStart={()=>setDragging(i)} onDragEnd={()=>setDragging(null)}
              onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(dragging==null||dragging===i)return;const moved=project.scenes[dragging];
                void act(async()=>{onProject(await request<Project>(`${base}/visual/chapters/${moved.id}/move`,{expected_revision:project.revision,to:i}));onSelect(i);});}}>
              <b>{i+1}</b><span>{v?.agent?.layoutId?layoutName(plan?.layouts??[],v.agent.layoutId):v?.agent?SOURCE_LABEL[v.agent.source]:st.label}</span><small>{Math.round(sec)}s{h?` +${h}s`:''}</small>
              {h>0&&<i className="editor-hold" style={{width:`${(h/(sec+h))*100}%`}} aria-hidden="true"/>}
            </button>
          </div>;
        })}
      </div>
      <div className="editor-music">
        <span>♪</span>
        {edit.bgm?<>
          <span className="hint">背景音乐</span>
          <label>音量<input type="range" min={0} max={1} step={0.05} defaultValue={edit.bgm.volume} disabled={disabled} onMouseUp={e=>void editPost({bgm:{volume:Number((e.target as HTMLInputElement).value)}})}/></label>
          <label>说话时<input type="range" min={0} max={1} step={0.05} defaultValue={edit.bgm.duck} disabled={disabled} onMouseUp={e=>void editPost({bgm:{duck:Number((e.target as HTMLInputElement).value)}})}/></label>
          <button type="button" className="link-button" disabled={disabled} onClick={()=>void editPost({clear:['bgm']})}>移除</button>
        </>:<label className="link-button editor-upload">上传背景音乐（mp3 / wav / m4a，≤20MB）
          <input type="file" accept="audio/*" hidden disabled={disabled} onChange={e=>{const file=e.target.files?.[0];if(!file)return;
            void act(async()=>{const r=await fetch(`${base}/visual/music?expected_revision=${project.revision}`,{method:'POST',headers:{'Content-Type':file.type||'audio/mpeg'},body:file});
              const body=await r.json();if(!r.ok)throw new Error(body.message??'上传失败');onProject(body);toast('已加上背景音乐，导出时生效',{variant:'success'});});}}/></label>}
        <span className="editor-total hint">共约 {Math.round(total)} 秒</span>
      </div>
    </div>

    <div className="editor-props" aria-label={`第 ${index+1} 章属性`}>
      <h3>第 {index+1} 章 <span className="vw-chapter-badge" data-status={status.key}>{status.label}</span></h3>
      <label className="lf-field">口播
        <textarea rows={3} maxLength={800} value={narration?.id===row.id?narration.text:row.scene.narration.text} disabled={disabled}
          onChange={e=>setNarration({id:row.id,text:e.target.value})}/></label>
      {narration?.id===row.id&&narration.text!==row.scene.narration.text&&<div className="vw-toolbar">
        <button type="button" className="primary" disabled={disabled} onClick={()=>void act(async()=>{
          if(row.scene.narration.audio_asset_id&&!await confirm({title:'保存口播',message:'这一章已有配音，改动后需要重新配音（付费），已有的画面和确认会失效。',confirmText:'保存',variant:'warning'}))return;
          onProject(await request<Project>(`${base}/visual/chapters/${row.id}`,{expected_revision:project.revision,narration:narration.text},'PATCH'));setNarration(null);})}>保存口播</button>
        <button type="button" onClick={()=>setNarration(null)}>取消</button></div>}

      <div className="editor-row">
        <span>画面</span>
        {job?<span>{SOURCE_LABEL[job.agent?.source??'agent']}{job.agent?.layoutId?`「${layoutName(plan?.layouts??[],job.agent.layoutId)}」`:''} · {job.state==='succeeded'?(job.result?.accepted?'已确认':'待确认'):job.state==='failed'?'没通过':'进行中'}</span>:<span className="hint">还没有</span>}
        {job&&canAcceptAgent(job)&&!job.result?.accepted&&<button type="button" disabled={disabled} onClick={()=>void act(()=>request(`${base}/visual/${job.id}/accept`,{confirmed:true,sha256:job.result!.sha256}))}>确认这一版</button>}
        {job?.state==='succeeded'&&job.result?.content&&<button type="button" disabled={disabled} onClick={()=>setEditing('text')}>改画面文字</button>}
      </div>
      {job?.state==='failed'&&job.result?.failed&&<p className="lf-problem">没通过的检查：{job.result.failed.map(f=>f.detail).join('；').slice(0,300)}</p>}
      <div className="editor-row">
        <span>版式</span>
        <span>{entry?.layout?`「${layoutName(plan!.layouts,entry.layout)}」 ${entry.content?summarize(entry.content):''}`:<span className="hint">未设置</span>}</span>
        <button type="button" disabled={disabled||!plan} onClick={()=>setEditing(editing==='layout'?null:'layout')}>{entry?.layout?'修改':'选版式'}</button>
        {entry?.layout&&<button type="button" disabled={disabled||!measuredReady(row)} title={measuredReady(row)?undefined:'先配音'}
          onClick={()=>void act(async()=>{await request(base+'/visual/layout',{scene_id:row.id,expected_revision:project.revision});toast(`第 ${index+1} 章开始按版式出画面（免费）`,{variant:'info'});})}>按版式出画面</button>}
      </div>
      {editing==='layout'&&plan&&<LayoutEditor layouts={plan.layouts} disabled={disabled}
        initial={entry?.layout&&entry.content?{layout:entry.layout,content:entry.content}:{layout:'title-card',content:blankContent(plan.layouts.find(l=>l.id==='title-card')!)}}
        onSave={(layout:string,content:Content)=>void act(async()=>{await request(`${base}/visual/layouts/chapters/${row.id}`,{layout,content});setEditing(null);toast('已保存版式',{variant:'success'});})}
        onCancel={()=>setEditing(null)}/>}
      <div className="editor-row">
        <span>配音</span>
        <span>{measuredReady(row)?`已就绪 · ${Math.round(chapterSeconds(project,index))} 秒`:row.state==='needs_timing'?'已有音频，待对齐':'未配音'}</span>
        {row.state==='needs_voice'&&<button type="button" disabled={disabled} onClick={()=>void act(async()=>{
          if(!await confirmEstimate('为这一章配音（付费）',base+'/estimate',{operation:'voice',expected_revision:project.revision,scenes:[{scene_id:row.id,expected_revision:row.revision}]},()=>true,
            {confirm:message=>confirm({title:'付费配音确认',message,confirmText:'确认付费配音',variant:'warning'})}))return;
          await request(`/api/scenes/${row.id}/voice`,{expected_revision:row.revision});})}>配音（付费）</button>}
      </div>
      <div className="editor-row">
        <span>停留</span>
        <input type="range" min={0} max={3} step={0.5} value={hold} disabled={disabled} aria-label="章末停留秒数" onChange={e=>void editPost({chapters:{[row.id]:{hold_seconds:Number(e.target.value)}}})}/>
        <span>{hold} 秒</span>
        {index>0&&<><span>转场</span><select value={transition} disabled={disabled} onChange={e=>void editPost({chapters:{[row.id]:{transition:e.target.value}}})}>
          <option value="crossfade">交叠</option><option value="cut">硬切</option></select></>}
      </div>
      <div className="editor-row">
        <span>字幕</span>
        <select value={edit.caption?.position??'bottom'} disabled={disabled} onChange={e=>void editPost({caption:{position:e.target.value,size:edit.caption?.size??30}})}>
          <option value="bottom">贴底</option><option value="raised">抬高</option></select>
        <select value={edit.caption?.size??30} disabled={disabled} onChange={e=>void editPost({caption:{position:edit.caption?.position??'bottom',size:Number(e.target.value)}})}>
          {[24,28,30,34,38,42].map(n=><option key={n} value={n}>{n} 号</option>)}</select>
        <span className="hint">停留、转场、音乐、字幕在导出整片时生效</span>
      </div>
    </div>
    {plan&&<TextEditModal open={editing==='text'} job={job} layouts={plan.layouts} disabled={disabled} onClose={()=>setEditing(null)}
      onSave={(content,layout)=>void act(async()=>{
        if(layout&&layout!==job?.agent?.layoutId)await request(base+'/visual/layout',{scene_id:row.id,expected_revision:project.revision,layout,content});
        else await request(`${base}/visual/${job!.id}/text`,{expected_revision:project.revision,content});
        setEditing(null);toast('已提交：按新文字重新渲染（免费）',{variant:'info'});})}/>}
  </div>;
}
