'use client';
// 项目页: the agent on the left, the video on the right. Everything the agent does through its tools shows up on the
// right at once (the course's event stream); everything changed by hand on the right is what the agent reads next.
import {useCallback,useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {request,type Project} from '../../lib/editor';
import {parseVisualJobs,visualError,type VisualJob} from '../../lib/visual-workbench';
import type {LayoutPlan} from '../../lib/layouts';
import {parseThemes,type ThemeSummary} from '../../lib/themes';
import {reviewSummary,type ReviewState,type ReviewItem as ContentReviewItem} from '../../lib/review';
import {useConfirm} from '../ConfirmContext';
import {useToast} from '../ToastContext';
import {Modal} from '../Modal';
import {ThemeSettings} from '../ThemeSettings';
import {VoiceSettings} from '../VoiceSettings';
import {ContentReviewModal} from '../ContentReviewModal';
import {PublishKitModal} from './PublishKitModal';
import {ArrowLeft,Sliders,Spinner} from '../Icons';
import type {AgentConfirmation} from '../workbench/AgentConfirmations';
import type {CourseCosts} from '../workbench/status';
import {ChatPanel,type AgentFocusEvent} from './ChatPanel';
import {takeFirstAsk} from '../QuickStart';
import {EditorPanel} from './EditorPanel';
import type {LiveScenesBundle} from './LiveSceneRenderer';
import {IdeasTab,ScriptTab,TasksTab} from './SideTabs';
import {RecreationTab} from './RecreationTab';

const TABS=[{id:'edit',label:'编辑'},{id:'script',label:'文稿'},{id:'ideas',label:'灵感'},{id:'tasks',label:'任务与费用'}] as const;
const RECREATION_TAB={id:'recreation',label:'参考对比'} as const;
type Tab=typeof TABS[number]['id']|'recreation';
const SPLIT='aicreater.studioSplit';

export default function AgentStudio({id}:{id:string}){
  const confirm=useConfirm(),toast=useToast();
  const base='/api/projects/'+encodeURIComponent(id);
  const [project,setProject]=useState<Project|null>(null),[jobs,setJobs]=useState<VisualJob[]>([]),[plan,setPlan]=useState<LayoutPlan|null>(null);
  const [liveScenes,setLiveScenes]=useState<LiveScenesBundle|null>(null);
  const [costs,setCosts]=useState<CourseCosts|null>(null),[asks,setAsks]=useState<AgentConfirmation[]>([]),[themes,setThemes]=useState<ThemeSummary[]>([]);
  const [review,setReview]=useState<ReviewState|null>(null),[reviewOpen,setReviewOpen]=useState(false),[publishOpen,setPublishOpen]=useState(false),[settingsOpen,setSettingsOpen]=useState(false);
  const [tab,setTab]=useState<Tab>('edit'),[selected,setSelected]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [split,setSplit]=useState(32),[inject,setInject]=useState<{text:string;at:number}|null>(null),[initialAsk,setInitialAsk]=useState<string|null>(null);
  const [agentFocus,setAgentFocus]=useState<AgentFocusEvent|null>(null),[naming,setNaming]=useState<string|null>(null);
  const alive=useRef(true),lock=useRef(false);
  const refresh=useCallback(async()=>{
    const [p,visual,layouts,live,spent,pending]=await Promise.all([request<Project>(base),request<unknown>(base+'/visual'),request<LayoutPlan>(base+'/visual/layouts').catch(()=>null),
      request<LiveScenesBundle>(base+'/visual/live-scenes').catch(()=>null),
      request<CourseCosts>(base+'/visual/costs').catch(()=>null),request<{confirmations:AgentConfirmation[]}>(base+'/confirmations').catch(()=>null)]);
    if(!alive.current)return;
    setProject(p);setJobs(parseVisualJobs(visual,id));if(layouts)setPlan(layouts);if(live)setLiveScenes(live);setCosts(spent);if(pending)setAsks(pending.confirmations);
  },[base,id]);
  const askAgent=useCallback((text:string)=>setInject({text,at:Date.now()}),[]);
  const handleAgentFocus=useCallback((focus:AgentFocusEvent)=>{
    setTab('edit');
    setSelected(focus.chapterIndex);
    setAgentFocus(focus);
  },[]);
  useEffect(()=>{
    alive.current=true;
    const stored=Number(localStorage.getItem(SPLIT));if(stored>=25&&stored<=60)setSplit(stored);
    const ask=takeFirstAsk(id);
    if(ask)setInitialAsk(ask);
    void refresh().catch(e=>setError(visualError(e)));
    request<unknown>('/api/themes').then(v=>setThemes(parseThemes(v))).catch(()=>{});
    // The course changes (the agent's tools, jobs finishing) arrive as events; paid requests are polled, they are rare.
    const events=typeof EventSource==='undefined'?null:new EventSource(base+'/events');
    events?.addEventListener('change',()=>void refresh().catch(()=>{}));
    const poll=setInterval(()=>void request<{confirmations:AgentConfirmation[]}>(base+'/confirmations').then(r=>alive.current&&setAsks(r.confirmations)).catch(()=>{}),4000);
    const slow=setInterval(()=>void refresh().catch(()=>{}),20000);
    return()=>{alive.current=false;events?.close();clearInterval(poll);clearInterval(slow);};
  },[refresh,base]);
  // A recreation opens on its comparison (the agent is working there); once, so a person's tab choice sticks.
  const recreationShown=useRef(false);
  useEffect(()=>{if(!recreationShown.current&&(project?.config as {recreation?:unknown}|undefined)?.recreation){recreationShown.current=true;setTab('recreation');}},[project]);
  const narrationKey=project?project.revision+':'+project.scenes.map(s=>s.scene.narration.text).join('|'):'';
  useEffect(()=>{if(!narrationKey)return;request<ReviewState>(base+'/review').then(setReview).catch(()=>{});},[narrationKey,base]);
  async function act(fn:()=>Promise<unknown>){
    if(lock.current)return;lock.current=true;setBusy(true);setError('');
    try{await fn();await refresh();}catch(e){setError(visualError(e));}finally{lock.current=false;setBusy(false);}
  }
  const active=jobs.some(j=>['queued','running'].includes(j.state));
  function drag(e:React.PointerEvent){
    const startX=e.clientX,startSplit=split,width=window.innerWidth;
    const move=(ev:PointerEvent)=>setSplit(Math.min(54,Math.max(24,startSplit+((ev.clientX-startX)/width)*100)));
    const up=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);setSplit(s=>{localStorage.setItem(SPLIT,String(Math.round(s)));return s;});};
    window.addEventListener('pointermove',move);window.addEventListener('pointerup',up);
  }
  if(!project)return <main className="studio-shell dk-studio"><p className="dk-studio-loading" role="status">{error||'正在读取项目…'}</p></main>;
  const tplName=(project.config as {template?:{name:string}})?.template?.name;
  const isRecreation=!!(project.config as {recreation?:unknown})?.recreation;
  const tabs=isRecreation?[RECREATION_TAB,...TABS]:TABS;
  return <main className="studio-shell dk-studio">
    <header className="studio-head dk-studio-head">
      <div className="dk-studio-head-left">
        <Link href="/courses" className="dk-studio-back" title="返回全部视频" aria-label="全部视频">
          <ArrowLeft size={14}/>
        </Link>
        {naming===null
          ?<h1><button type="button" className="dk-studio-title" title="点击改名" onClick={()=>setNaming(project.title)}>{project.title}</button></h1>
          :<input className="dk-studio-title-input" aria-label="项目名称" autoFocus maxLength={80} value={naming} onChange={e=>setNaming(e.target.value)}
            onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();if(e.key==='Escape')setNaming(null);}}
            onBlur={()=>{const title=naming.trim();setNaming(null);if(title&&title!==project.title)void act(async()=>{setProject(await request<Project>(base+'/title',{expected_revision:project.revision,title},'PATCH'));});}}/>}
        <span className="dk-studio-meta">{project.scenes.length} 章{tplName?` · ${tplName}`:''}</span>
      </div>

      <div className="studio-tabs dk-studio-tabs" role="tablist" aria-label="工作区视图">
        {tabs.map(t=><button key={t.id} type="button" role="tab" aria-selected={tab===t.id} className={`studio-tab dk-studio-tab${tab===t.id?' active':''}`} onClick={()=>setTab(t.id)}>{t.label}</button>)}
      </div>

      <nav className="dk-studio-head-right" aria-label="项目操作">
        {active&&<span className="dk-studio-busy" role="status"><Spinner size={12} className="icon-spin"/><span>处理中</span></span>}
        {project.scenes.length>0&&<button type="button" className={`dk-studio-btn review-button tone-${reviewSummary(review).tone}`} onClick={()=>setReviewOpen(true)}>{reviewSummary(review).label}</button>}
        <button type="button" className="dk-studio-btn" onClick={()=>setSettingsOpen(true)}><Sliders size={12}/><span>主题与音色</span></button>
      </nav>
    </header>
    {error&&<p role="alert" className="dk-studio-error">{error}</p>}
    <div className="studio-split dk-studio-split" style={{gridTemplateColumns:`${split}% 6px minmax(0,1fr)`}}>
      <ChatPanel projectId={project.id} chapters={project.scenes.map(s=>s.scene.narration.text)} confirmations={asks} act={act} confirm={confirm}
        onChanged={()=>void refresh().catch(()=>{})} onAgentFocus={handleAgentFocus} initialAsk={initialAsk} inject={inject}/>
      <div className="studio-divider dk-studio-divider" role="separator" aria-orientation="vertical" aria-label="拖动调整宽度" onPointerDown={drag}/>
      <section className="studio-right dk-studio-right" aria-label="视频">
        <div className={`studio-tab-body dk-studio-body${tab==='edit'?' is-edit':''}`}>
          {tab==='edit'&&<EditorPanel project={project} jobs={jobs} plan={plan} liveScenes={liveScenes} themes={themes} selected={Math.min(selected,Math.max(0,project.scenes.length-1))} onSelect={setSelected}
            disabled={busy} act={act} confirm={confirm} onProject={setProject} toast={toast} onAskAgent={askAgent} agentFocus={agentFocus}/>}
          {tab==='script'&&<ScriptTab project={project} disabled={busy||active} act={act} confirm={confirm} onProject={setProject}/>}
          {tab==='ideas'&&<IdeasTab onSend={text=>setInject({text,at:Date.now()})}/>}
          {tab==='recreation'&&<RecreationTab projectId={project.id} revision={project.revision} onSaved={()=>{toast('已存进风格库：主题和模版所有人都能用了',{variant:'success'});void refresh().catch(()=>{});}}/>}
          {tab==='tasks'&&<TasksTab project={project} jobs={jobs} costs={costs} disabled={busy} act={act} onReview={()=>setReviewOpen(true)} onPublish={()=>setPublishOpen(true)}/>}
        </div>
      </section>
    </div>
    <ContentReviewModal open={reviewOpen} project={project} review={review} busy={busy} act={act} onReview={setReview}
      onTake={(item:ContentReviewItem)=>{setReviewOpen(false);const i=project.scenes.findIndex(s=>s.id===item.section_id);if(i>=0){setSelected(i);setTab('edit');}}}
      onClose={()=>setReviewOpen(false)} onDone={()=>toast('内容审核已完成',{variant:'success'})}/>
    <PublishKitModal open={publishOpen} title={project.title} source={project.scenes.map((s,i)=>`第${i+1}章：${s.scene.narration.text}`).join('\n\n')} onClose={()=>setPublishOpen(false)}/>
    <Modal open={settingsOpen} onClose={()=>setSettingsOpen(false)} title="主题与音色" maxWidth="720px"
      footer={<button type="button" className="btn-modal-confirm primary" onClick={()=>setSettingsOpen(false)}>关闭</button>}>
      <div className="vw-settings-modal">
        <ThemeSettings key={project.id+':'+(project.theme_id??'')+':'+(project.theme_accent??'')} project={project} themes={themes} disabled={busy||active} act={act}
          onSave={async(theme_id,accent)=>{setProject(await request<Project>(base+'/theme',{expected_revision:project.revision,theme_id,...(accent?{accent}:{})},'PATCH'));}}/>
        <VoiceSettings key={project.id} project={project} dirty={false} busy={busy} formEditing={false} onDirty={()=>{}} act={act}
          onSave={async speaker=>{setProject(await request<Project>(base+'/voice',{expected_revision:project.revision,speaker},'PATCH'));}}/>
      </div>
    </Modal>
  </main>;
}
