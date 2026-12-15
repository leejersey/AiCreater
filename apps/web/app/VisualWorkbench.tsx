'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import type {SceneRow} from '../lib/editor';
import {request,parseJobs,parseSceneJob,type Project,type Job} from '../lib/editor';
import {confirmEstimate} from '../lib/cost-estimates';
import {currentVoiceJob} from '../lib/course';
import {parseVisualJobs,visualFileUrl,measuredReady,visualError,sceneAudioActions,videoTaskStatus,latestAgentJob,canAcceptAgent,exportedVersion,chapterStatus,agentBatchScenes,visualAgentBody,restyleOf,renderedTheme,nextStep,courseSteps,pilotEta,type NextStep,AGENT_MAX_TURNS,estimatedSeconds,AGENT_MAX_SECONDS,type VisualJob} from '../lib/visual-workbench';
import {agentModelLabel,autopilotConfirmation,layoutAutopilotConfirmation,confirmVisualAction,type AutopilotPlan,visualAgentAction,visualAgentReviseAction,type AgentModel} from '../lib/visual-workbench-actions';
import {parseModelSettings} from '../lib/model-settings';
import {useConfirm} from './ConfirmContext';
import {useToast} from './ToastContext';
import {Modal} from './Modal';
import {VoiceSettings} from './VoiceSettings';
import {ThemeSettings} from './ThemeSettings';
import {PublishKitModal} from './courses/new/CreatorToolsModals';
import {CourseSteps} from './CourseSteps';
import {TopicInfoModal} from './TopicInfo';
import {ContentReviewModal} from './ContentReviewModal';
import {reviewBlock,reviewSummary,type ReviewItem as ContentReviewItem,type ReviewState} from '../lib/review';
import {parseThemes,themeName,type ThemeSummary} from '../lib/themes';
import {ArrowLeft,RefreshCw,Film,Mic,X} from './Icons';
import {ThemeNotice,VisualAgentPanel} from './workbench/AgentPanel';
import {ChapterEditor} from './workbench/ChapterEditor';
import {ReviewItem,ReviewMode} from './workbench/ReviewMode';
import {VisualMedia} from './workbench/media';
import {AgentConfirmations,type AgentConfirmation} from './workbench/AgentConfirmations';
import {LayoutPlanModal,TextEditModal,summarize} from './workbench/LayoutPlan';
import {layoutName,type Content,type LayoutPlan} from '../lib/layouts';
import {CourseCosts,VisualHistoryEntry,VisualJobStatus,VisualTaskProgress,costSummary,kinds,states} from './workbench/status';

export default function VisualWorkbench({routeProjectId}:{routeProjectId:string}) {
  const confirm=useConfirm();
  const toast=useToast();
  const [project,setProject]=useState<Project|null>(null);
  const [jobs,setJobs]=useState<VisualJob[]>([]);
  const [voiceJobs,setVoiceJobs]=useState<Job[]>([]);
  const [themes,setThemes]=useState<ThemeSummary[]>([]);
  const [settingsOpen,setSettingsOpen]=useState(false),[reviewing,setReviewing]=useState(false),[publishKitOpen,setPublishKitOpen]=useState(false);
  const [contentReview,setContentReview]=useState<ReviewState|null>(null),[contentReviewOpen,setContentReviewOpen]=useState(false);
  // Applies to the chapter's revision it was taken on: once saved (a new revision) it is not applied again.
  const [topicOpen,setTopicOpen]=useState(false);
  const [editorFocus,setEditorFocus]=useState<{sceneId:string;revision:number;text:string;split:boolean;at:number}|null>(null);
  const takeSuggestion=(item:ContentReviewItem,revision:number)=>{setContentReviewOpen(false);setSelected(item.section_id);
    setEditorFocus({sceneId:item.section_id,revision,text:item.text,split:item.kind==='long_sentence',at:Date.now()});};
  const [undo,setUndo]=useState<{sceneId:string;at:number;label:string;until:number}|null>(null);
  useEffect(()=>{if(!undo)return;const timer=setTimeout(()=>setUndo(null),Math.max(0,undo.until-Date.now()));return()=>clearTimeout(timer);},[undo]);
  const [llmSettings,setLlm]=useState<AgentModel|undefined>();
  const [costs,setCosts]=useState<CourseCosts|null>(null);
  const [asks,setAsks]=useState<AgentConfirmation[]>([]);
  const [plan,setPlan]=useState<LayoutPlan|null>(null),[layoutOpen,setLayoutOpen]=useState(false),[textOpen,setTextOpen]=useState(false);
  const llm:AgentModel|undefined=llmSettings&&{...llmSettings,...(costs?{cap:{tokens:costs.next_agent.max_output_tokens,cny:costs.next_agent.max_output_cny}}:{})};
  useEffect(()=>{let live=true;request<unknown>('/api/auth/model-settings').then(v=>{if(live)setLlm(parseModelSettings(v));}).catch(()=>{});return()=>{live=false;};},[]);
  useEffect(()=>{let live=true;request<unknown>('/api/themes').then(v=>{if(live)setThemes(parseThemes(v));}).catch(()=>{});return()=>{live=false;};},[]);
  const [selected,setSelectedState]=useState(()=>{
    if(typeof window==='undefined')return '';
    return new URLSearchParams(window.location.search).get('scene')??'';
  });
  const setSelected=useCallback((sceneId:string)=>{
    setSelectedState(sceneId);
    if(typeof window==='undefined')return;
    const url=new URL(window.location.href);
    if(sceneId)url.searchParams.set('scene',sceneId);else url.searchParams.delete('scene');
    window.history.replaceState(null,'',url.pathname+url.search+url.hash);
  },[]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [dirty,setDirty]=useState(false);
  const [updatedAt,setUpdatedAt]=useState(0),[now,setNow]=useState(0);
  const lock=useRef(false),alive=useRef(true);
  const base='/api/projects/'+encodeURIComponent(routeProjectId);
  const refresh=useCallback(async()=>{
    const p=await request<Project>(base);
    const visual=parseVisualJobs(await request<unknown>(base+'/visual'),routeProjectId);
    const voice=parseJobs(await request<unknown>(base+'/jobs'),routeProjectId);
    const spent=await request<CourseCosts>(base+'/visual/costs').catch(()=>null);
    const layouts=await request<LayoutPlan>(base+'/visual/layouts').catch(()=>null);
    const pending=await request<{confirmations:AgentConfirmation[]}>(base+'/confirmations').catch(()=>null);
    if(alive.current&&pending)setAsks(pending.confirmations);
    if(alive.current){setProject(p);setJobs(visual);setVoiceJobs(voice);setCosts(spent);if(layouts)setPlan(layouts);setUpdatedAt(Date.now());}
  },[base,routeProjectId]);
  useEffect(()=>{
    alive.current=true;let stopped=false;let timer:ReturnType<typeof setTimeout>;
    // Server-sent events refresh the page as soon as the course or a job changes; polling stays as a slow fallback
    // (fast again whenever the event stream is down).
    let pushed=false;const events=typeof EventSource==='undefined'?null:new EventSource(base+'/events');
    if(events){events.addEventListener('change',()=>{pushed=true;void refresh().catch(()=>{});});events.onerror=()=>{pushed=false;};}
    const poll=async()=>{try{await refresh();if(!stopped)setError('');}catch(e){if(!stopped)setError(visualError(e));}
      if(!stopped)timer=setTimeout(()=>void poll(),pushed?15000:3000);};
    void poll();return()=>{stopped=true;alive.current=false;clearTimeout(timer);events?.close();};
  },[refresh,base]);
  // The content review follows the narration: refetched whenever the course text or revision changes.
  const narrationKey=project?project.revision+':'+project.scenes.map(s=>s.scene.narration.text).join('|'):'';
  useEffect(()=>{if(!narrationKey)return;let live=true;
    request<ReviewState>(base+'/review').then(s=>{if(live)setContentReview(s);}).catch(()=>{});return()=>{live=false;};},[narrationKey,base]);
  async function act(fn:()=>Promise<unknown>){
    if(lock.current)return;lock.current=true;setBusy(true);setError('');
    try{await fn();await refresh();}catch(e){if(alive.current){setError(visualError(e));if(e instanceof Error&&e.cause==='review_required')setContentReviewOpen(true);}}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  async function submit(path:string,body:unknown){
    parseVisualJobs({jobs:[await request<unknown>(base+'/visual'+path,body)]},routeProjectId);
  }
  function cancelVisual(job:VisualJob){void act(async()=>{
    if(await confirm({title:'取消当前任务',message:'确认取消？已经发出的模型请求仍可能计费；不会自动重新提交。',confirmText:'取消任务'}))await submit('/'+job.id+'/cancel',{});
  });}
  const row=project?.scenes.find(s=>s.id===selected)??project?.scenes[0];
  const sceneJobs=jobs.filter(j=>j.scene_id===row?.id);
  const agentJob=latestAgentJob(sceneJobs);
  const statuses=(project?.scenes??[]).map(scene=>chapterStatus(scene,jobs));
  const confirmedCount=statuses.filter(s=>s.key==='confirmed').length;
  const missing=statuses.map((s,i)=>s.key==='confirmed'?0:i+1).filter(Boolean);
  const batch=project?agentBatchScenes(project.scenes,jobs):[];
  const latestExport=jobs.find(j=>j.kind==='export'&&j.current!==false&&j.state==='succeeded'&&j.result?.video);
  const activeJob=jobs.find(j=>['queued','running'].includes(j.state));
  const active=!!activeJob;
  useEffect(()=>{setNow(Date.now());if(!active)return;const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[active]);
  const disabled=busy||dirty||!!error;
  const voice=row?currentVoiceJob(row,voiceJobs):undefined;
  const audioActions=row?sceneAudioActions(row,voiceJobs):null;
  const retime=()=>void act(async()=>{
    if(!row||!project||!audioActions)return;
    if(!await confirm({title:'免费重算本章时间轴',message:'按已有音频计算字幕时间，保留原音频，不调用模型或配音服务。能跟随配音的画面会自动按新时间轴重新渲染、确认保留；旧版画面（时间写死）的视频与确认会失效。',confirmText:'确认免费重算',variant:'info'}))return;
    const job=parseSceneJob(await request<unknown>(audioActions.timingPath,audioActions.timingBody),project.id,row,'timing');
    setVoiceJobs(previous=>[job,...previous.filter(j=>j.job_id!==job.job_id)]);
  });
  const voiceChapter=()=>void act(async()=>{
    if(!row||!project||!audioActions)return;
    const revision=project.revision;
    if(!await confirmEstimate(audioActions.retry?'显式重试当前章节付费配音':'为当前章节付费配音',audioActions.estimatePath??base+'/estimate',audioActions.retry?undefined:{operation:'voice',expected_revision:revision,scenes:[{scene_id:row.id,expected_revision:row.revision}]},()=>alive.current,{
      confirm:message=>confirm({title:'付费配音确认',message,confirmText:'确认付费配音',variant:'warning'})}))return;
    const job=parseSceneJob(await request<unknown>(audioActions.voicePath,audioActions.voiceBody),project.id,row,'voice');
    setVoiceJobs(previous=>[job,...previous.filter(j=>j.job_id!==job.job_id)]);
  });
  const revoiceChapter=()=>void act(async()=>{
    if(!row||!project)return;
    const shown=agentJob&&canAcceptAgent(agentJob)?agentJob:undefined;
    const detail=!shown?'本章还没有视频。':shown.agent?.retimable?'本章画面会跟随新配音，不需要重新生成：配音完成后自动按新配音重新渲染（免费），确认仍然有效。':'本章画面是旧版本（时间写死在画面里），重新配音后需要重新生成画面（付费）。';
    if(!await confirmEstimate('为本章重新配音（付费）',base+'/estimate',{operation:'voice',expected_revision:project.revision,scenes:[{scene_id:row.id,expected_revision:row.revision}]},()=>alive.current,{
      confirm:message=>confirm({title:'重新配音确认',message,detail,confirmText:'确认重新配音',variant:'warning'})}))return;
    const job=parseSceneJob(await request<unknown>(`/api/scenes/${encodeURIComponent(row.id)}/voice`,{expected_revision:row.revision}),project.id,row,'voice');
    setVoiceJobs(previous=>[job,...previous.filter(j=>j.job_id!==job.job_id)]);
  });
  const startAgent=()=>{if(row&&project)void act(()=>confirmVisualAction(visualAgentAction(row.id,project.revision,llm),confirm,submit));};
  // 版式: a chapter drawn from its plan entry (free, local), every voiced chapter at once, or voicing and drawing the whole video.
  const planEntry=plan?.chapters.find(c=>c.scene_id===row?.id&&c.layout);
  const drawChapter=(sceneId:string)=>void act(async()=>{if(!project)return;
    await submit('/layout',{scene_id:sceneId,expected_revision:project.revision});
    const i=project.scenes.findIndex(s=>s.id===sceneId);toast(`第 ${i+1} 章已开始按版式出画面（免费）`,{variant:'info'});});
  const drawAll=()=>void act(async()=>{if(!project)return;
    const done=await request<{submitted:string[];skipped:{scene_id:string;reason:string}[]}>(base+'/visual/layouts/render',{expected_revision:project.revision});
    const waiting=done.skipped.filter(s=>s.reason==='needs_voice').length;
    toast(`已提交 ${done.submitted.length} 章按版式出画面（免费）${waiting?`；${waiting} 章还没配音`:''}`,{variant:done.submitted.length?'info':'error'});});
  const layoutPilot=()=>void act(async()=>{if(!project)return;
    const pilotPlan=await request<AutopilotPlan>(base+'/visual/autopilot');
    if(!pilotPlan.chapters.length)throw new Error('没有需要配音或生成的章节');
    if(!await confirm(layoutAutopilotConfirmation(pilotPlan)))return;
    setProject(await request<Project>(base+'/visual/autopilot',{expected_revision:pilotPlan.revision,confirmed:true,mode:'layout'}));setLayoutOpen(false);});
  const saveText=(content:Content,layout?:string)=>void act(async()=>{if(!project||!agentJob||!row)return;
    if(layout&&layout!==agentJob.agent?.layoutId)await submit('/layout',{scene_id:row.id,expected_revision:project.revision,layout,content});
    else await submit('/'+agentJob.id+'/text',{expected_revision:project.revision,content});
    setTextOpen(false);toast('已提交：按新文字重新渲染本章（免费）',{variant:'info'});});
  const acceptAgent=()=>void act(async()=>{const job=agentJob;if(!job?.result?.sha256)return;
    await submit('/'+job.id+'/accept',{confirmed:true,sha256:job.result.sha256});
    toast(`已确认第 ${index+1} 章视频`,{variant:'success'});});
  const exportCourse=()=>void act(async()=>{if(!project)return;
    if(await confirm({title:'完整视频导出',message:`导出全部 ${project.scenes.length} 章。每章使用最新确认的 Agent 版本；在本机渲染，不调用模型或配音。`,confirmText:'确认导出'}))await submit('/export',{expected_revision:project.revision,confirmed:true});});
  const index=row&&project?project.scenes.findIndex(s=>s.id===row.id):-1;
  const baseStep:NextStep|undefined=row&&project?nextStep(row,jobs,voiceJobs,{isLast:index===project.scenes.length-1,allConfirmed:missing.length===0,projectBusy:!!activeJob&&activeJob.scene_id!==row.id,reviewBlock:reviewBlock(contentReview)}):undefined;
  const step:NextStep|undefined=baseStep?.key==='generate'&&planEntry?{key:'layout',label:'按版式出画面（免费）',hint:`用「${layoutName(plan!.layouts,planEntry.layout)}」版式和已填写的文字在本机出画面，几十秒完成，不调用模型。`}:baseStep;
  const reviewItems:ReviewItem[]=(project?.scenes??[]).flatMap((scene,i)=>{
    if(statuses[i]?.key!=='review')return [];
    const job=latestAgentJob(jobs.filter(j=>j.scene_id===scene.id));
    return job&&canAcceptAgent(job)&&job.result?.video?[{index:i,row:scene,job}]:[];
  });
  const acceptInReview=async(job:VisualJob)=>{
    const matched=reviewItems.find(it=>it.job.id===job.id);
    await act(async()=>{await submit('/'+job.id+'/accept',{confirmed:true,sha256:job.result!.sha256});});
    toast(matched?`第 ${matched.index+1} 章已确认`:'已确认此版本',{variant:'success'});
  };
  const reviseInReview=(item:ReviewItem,text:string)=>{if(project)void act(()=>confirmVisualAction(visualAgentReviseAction(item.row.id,project.revision,item.job.id,text,llm),confirm,submit));};
  const startAutopilot=()=>void act(async()=>{if(!project)return;
    const plan=await request<AutopilotPlan>(base+'/visual/autopilot');
    if(!plan.chapters.length)throw new Error('没有需要配音或生成的章节');
    if(!await confirm(autopilotConfirmation(plan)))return;
    setProject(await request<Project>(base+'/visual/autopilot',{expected_revision:plan.revision,confirmed:true,max_turns:AGENT_MAX_TURNS}));});
  const stopAutopilot=()=>void act(async()=>{setProject(await request<Project>(base+'/visual/autopilot/stop',{}));});
  const pilot=project?.autopilot;
  const pilotLeft=pilot?.state==='running'?pilot.scene_ids.filter(id=>{const i=project!.scenes.findIndex(s=>s.id===id);return i>=0&&!['confirmed','review'].includes(statuses[i]?.key);}).length:0;
  const pilotTime=pilot?.state==='running'?pilotEta(pilot.started_at,pilot.scene_ids.length,pilotLeft):'';
  // When a pipeline the person watched finishes with chapters to look at, open the continuous review once.
  const pilotSeen=useRef<string|null>(null);
  useEffect(()=>{
    if(!pilot)return;
    const key=pilot.started_at;
    if(pilot.state==='running'){pilotSeen.current=key;return;}
    if(pilot.state==='done'&&pilotSeen.current===key&&reviewItems.length){pilotSeen.current=null;setReviewing(true);toast('整片自动生成已完成，开始连续审片',{variant:'success'});}
  },[pilot?.state,pilot?.started_at,reviewItems.length]);
  const runStep=()=>{
    if(!step||!project)return;
    if(step.key==='review')setContentReviewOpen(true);else if(step.key==='voice')voiceChapter();else if(step.key==='retime')retime();else if(step.key==='generate')startAgent();
    else if(step.key==='confirm')acceptAgent();
    else if(step.key==='layout'&&row)drawChapter(row.id);else if(step.key==='export')exportCourse();
    else if(step.key==='next'){const following=project.scenes.slice(index+1).find((_,k)=>statuses[index+1+k].key!=='confirmed')??project.scenes[index+1];if(following)setSelected(following.id);}
  };
  const voicedNote=(r:SceneRow)=>r.scene.narration.audio_asset_id?'本章已有配音，改动后需要重新配音（付费），已有的视频和确认会失效。':'';
  function chapterEdit(path:string,body:Record<string,unknown>,method:string,title:string,message:string,done?:()=>void){
    if(!row||!project)return;
    void act(async()=>{
      if(message&&!await confirm({title,message,confirmText:title,variant:'warning'}))return;
      setProject(await request<Project>(`${base}/visual/chapters/${encodeURIComponent(row.id)}${path}`,{expected_revision:project.revision,...body},method));
      done?.();
    });
  }
  const restoreChapter=()=>void act(async()=>{if(!undo||!project)return;const {sceneId,at}=undo;setUndo(null);
    const restored=await request<Project>(`${base}/visual/chapters/${encodeURIComponent(sceneId)}/restore`,{expected_revision:project.revision,at});
    setProject(restored);setSelected(sceneId);});
  return <main className="visual-workbench">
    <header className="vw-header"><div><Link href="/courses" className="studio-back-link"><ArrowLeft size={14}/> 我的视频</Link><h1>{project?.title??'视觉工作台'}</h1><span>{project?`${project.scenes.length} 章 · 已确认 ${confirmedCount}/${project.scenes.length}`:''}</span>{costs&&<small className="vw-costs" title={costs.prices.deepseek_configured?'DeepSeek 按 .env 配置的价格换算':'在 .env 配置 DEEPSEEK_PRICE_* 可把 DeepSeek token 换算成元'}>{costSummary(costs)}</small>}</div>
      <nav>{reviewItems.length>0&&<button className="vw-next-button" onClick={()=>setReviewing(true)}>连续审片（{reviewItems.length}）</button>}{project&&project.scenes.length>0&&<button className={`review-button tone-${reviewSummary(contentReview).tone}`} onClick={()=>setContentReviewOpen(true)}>{reviewSummary(contentReview).label}</button>}{project&&project.scenes.length>0&&plan&&<button onClick={()=>setLayoutOpen(true)} title="每章用哪个版式、画面上写什么">画面版式{plan.chapters.some(c=>c.layout)?` ${plan.chapters.filter(c=>c.layout).length}/${plan.chapters.length}`:''}</button>}{project&&project.scenes.length>0&&<button onClick={()=>setPublishKitOpen(true)}>发布套件</button>}{project&&<button aria-expanded={settingsOpen} onClick={()=>setSettingsOpen(open=>!open)}>视频设置</button>}<button title="刷新项目与任务" aria-label="刷新项目与任务" disabled={busy} onClick={()=>void act(async()=>{await refresh();toast('已刷新状态',{variant:'info',duration:1800});})}><RefreshCw size={16}/></button></nav>
    </header>
    {error&&<p role="alert" className="vw-error">{error}</p>}
    <AgentConfirmations items={asks} disabled={busy} act={act} confirm={confirm}/>
    {reviewing&&project&&<ReviewMode projectId={project.id} items={reviewItems} disabled={busy} onAccept={acceptInReview} onRevise={reviseInReview} onClose={()=>setReviewing(false)}/>}
    {pilot&&<div className={`vw-pilot vw-pilot-${pilot.state}`} role="status">
      {pilot.state==='running'?<>整片自动生成中 · 还有 {pilotLeft} 章在配音或生成{pilotTime?`（预计还要${pilotTime}）`:'（完成第一章后估算剩余时间）'}，完成的章节会出现在「连续审片」<button disabled={busy} onClick={stopAutopilot}>停止</button></>
       :pilot.state==='done'?<>整片自动生成已推进完所有章节{reviewItems.length?<>，{reviewItems.length} 章待确认 <button onClick={()=>setReviewing(true)}>连续审片</button></>:'。'}</>
       :pilot.reason==='llm_changed'?<>整片自动生成已停止：提交后修改了模型配置，请重新开始。</>:<>整片自动生成已停止。</>}
    </div>}
    {undo&&<div className="vw-undo" role="status">已删除{undo.label}<button disabled={busy} onClick={restoreChapter}>撤销</button></div>}
    {project&&<PublishKitModal open={publishKitOpen} title={project.title} source={project.scenes.map((s,i)=>`第${i+1}章：${s.scene.narration.text}`).join('\n\n')} onClose={()=>setPublishKitOpen(false)}/>}
    {project&&<LayoutPlanModal open={layoutOpen} project={project} plan={plan} disabled={disabled||active} act={act} confirm={confirm} toast={toast} onPlan={setPlan}
      onClose={()=>setLayoutOpen(false)} onDrawChapter={drawChapter} onDrawAll={drawAll} onPilot={layoutPilot}
      needsVoice={statuses.filter(st=>['needs_voice','needs_timing'].includes(st.key)).length}/>}
    {project&&plan&&<TextEditModal open={textOpen} job={agentJob} layouts={plan.layouts} disabled={disabled||active} onSave={saveText} onClose={()=>setTextOpen(false)}/>}
    {project&&<TopicInfoModal open={topicOpen} topic={project.config?.topic??null} onClose={()=>setTopicOpen(false)}/>}
    {project&&<ContentReviewModal open={contentReviewOpen} project={project} review={contentReview} busy={busy} act={act} onReview={setContentReview}
      onTake={takeSuggestion} onClose={()=>setContentReviewOpen(false)} onDone={()=>toast('内容审核已完成',{variant:'success'})}/>}
    {project&&<Modal open={settingsOpen} onClose={()=>setSettingsOpen(false)} title="视频设置" maxWidth="720px"
      footer={<button type="button" className="btn-modal-confirm primary" onClick={()=>setSettingsOpen(false)}>关闭</button>}>
      <div className="vw-settings-modal">
        <ThemeSettings key={project.id+':'+(project.theme_id??'')+':'+(project.theme_accent??'')} project={project} themes={themes} disabled={disabled||active} act={act}
          onSave={async (theme_id,accent)=>{setProject(await request<Project>(base+'/theme',{expected_revision:project.revision,theme_id,...(accent?{accent}:{})},'PATCH'));}}/>
        <VoiceSettings key={project.id} project={project} dirty={dirty} busy={busy} formEditing={dirty} onDirty={setDirty} act={act} onSave={async speaker=>{setProject(await request<Project>(base+'/voice',{expected_revision:project.revision,speaker},'PATCH'));setDirty(false);}}/>
      </div>
    </Modal>}
    {!project?<p role="status">正在读取项目与任务…</p>:<>
      <div className="vw-course-bar vw-card">
        <div className="vw-course-bar-left">
          {!project.scenes.length&&<button className="vw-next-button" disabled={disabled||active} onClick={()=>void act(async()=>{setProject(await request<Project>(base+'/visual/prepare',{expected_revision:project.revision}));toast('已整理口播章节',{variant:'success'});})}>整理口播章节（免费）</button>}
          {!!project.scenes.length&&<CourseSteps steps={courseSteps({chapters:project.scenes.length,
            voiced:statuses.filter(st=>!['needs_voice','needs_timing'].includes(st.key)).length,confirmed:confirmedCount,exported:!!latestExport,
            topic:project.config?.topic?.title??null,
            review:!contentReview?.required?'off':reviewBlock(contentReview)?(contentReview.result&&contentReview.current?'block':'todo'):'pass'})}
            onPick={key=>{
              const pick=(keys:string[])=>{const i=statuses.findIndex(st=>keys.includes(st.key));if(i>=0)setSelected(project.scenes[i].id);};
              if(key==='topic'){setTopicOpen(true);return;}
              if(key==='review')setContentReviewOpen(true);
              else if(key==='voice')pick(['needs_voice','needs_timing']);
              else if(key==='picture'){if(reviewItems.length)setReviewing(true);else pick(['todo','review','running']);}
              else if(key==='export'&&!missing.length)exportCourse();
            }}/>}
          {!!project.scenes.length&&<div className="vw-progress-summary">
            <div className="vw-progress-text">
              <span className="vw-course-progress">已确认 <strong>{confirmedCount}/{project.scenes.length}</strong>{missing.length?` · 未确认：第 ${missing.join('、')} 章`:' · 全部章节已就绪'}</span>
            </div>
            <div className="vw-progress-track" aria-hidden="true"><div className="vw-progress-fill" style={{width:`${Math.round((confirmedCount/project.scenes.length)*100)}%`}}/></div>
          </div>}
        </div>
        <div className="vw-course-bar-actions">
          {pilot?.state!=='running'&&statuses.some(st=>['needs_voice','needs_timing','todo'].includes(st.key))&&<button className="vw-next-button" disabled={disabled||active} onClick={()=>setLayoutOpen(true)} title="每章用设计好的版式出画面：免费、快，文字可直接改"><Film size={14}/>按版式生成{project.config?.template?`（模版「${project.config.template.name}」）`:''}</button>}
          {pilot?.state!=='running'&&statuses.some(st=>['needs_voice','needs_timing','todo'].includes(st.key))&&<button disabled={disabled||active} onClick={startAutopilot}><Film size={14}/>整片 Agent 生成（付费）</button>}
          <button className={project.scenes.length>0&&missing.length===0?'vw-next-button':undefined} disabled={disabled||active||!project.scenes.length||missing.length>0} title={missing.length?'每章都需要一个已确认的视频':undefined} onClick={exportCourse}><Film size={14}/>导出完整视频</button>
          {latestExport?.result?.video&&<a className="primary-link" href={visualFileUrl(project.id,latestExport.id,latestExport.result.video)} download>下载完整视频 MP4</a>}
          {batch.length>0&&<details className="vw-batch-more"><summary>批量操作</summary>
            <div className="vw-batch-popover">
              <button disabled={disabled||active||!batch.length} onClick={()=>void act(async()=>{
                if(!await confirm({title:`批量 Agent 生成 ${batch.length} 章（付费）`,message:`为第 ${batch.map(s=>project.scenes.indexOf(s)+1).join('、')} 章各提交一个 Agent 任务，依次执行。模型：${agentModelLabel(llm)}。每章最多 ${AGENT_MAX_TURNS} 轮模型调用，合计最多 ${batch.length*AGENT_MAX_TURNS} 轮；失败不自动重试。每章完成后仍需你看过并确认。`,confirmText:`确认最多 ${batch.length*AGENT_MAX_TURNS} 轮付费调用`,variant:'warning'}))return;
                for(const scene of batch)await submit('/agent',visualAgentBody(scene.id,project.revision));
                toast(`已提交 ${batch.length} 章 Agent 生成任务`,{variant:'info'});
              })}><Film size={14}/>批量 Agent 生成 {batch.length} 章（付费）</button>
            </div>
          </details>}
        </div>
      </div>
      <div className="vw-layout"><aside aria-label="章节列表"><h2>口播章节 · {project.scenes.length}</h2>
        {!project.scenes.length&&<p>尚未整理章节</p>}
        {project.scenes.map((s,i)=>{
          const sec=measuredReady(s)&&s.scene.duration_frames?Math.round(s.scene.duration_frames/30):estimatedSeconds(s.scene.narration.text);
          const tooLong=sec>AGENT_MAX_SECONDS-10;
          return <button key={s.id} className="vw-chapter-item" aria-pressed={s.id===row?.id} disabled={busy||dirty} onClick={()=>setSelected(s.id)}>
            <span className="vw-chapter-title">{i+1}. {s.scene.narration.text.slice(0,36)}</span>
            <span className="vw-chapter-meta">
              <small data-status={statuses[i].key}>{statuses[i].label}</small>
              <small className={tooLong?'vw-chapter-sec vw-warning':'vw-chapter-sec'} title={tooLong?'超过 110 秒建议拆分':undefined}>{measuredReady(s)?`${sec}s`:`约 ${sec}s`}{tooLong?' · 偏长':''}</small>
            </span>
          </button>;
        })}
      </aside><div className="vw-content">
        {activeJob&&activeJob.id!==agentJob?.id&&<div><h2>当前项目有任务正在执行</h2><VisualTaskProgress job={activeJob} now={now} updatedAt={updatedAt} disabled={busy} onRefresh={()=>void act(refresh)} onCancel={()=>cancelVisual(activeJob)}/>{activeJob.scene_id&&<button onClick={()=>setSelected(activeJob.scene_id!)}>查看执行中的章节</button>}</div>}
        {row&&<section aria-label="当前章节" className="vw-chapter-stage"><h2 title={`版本 r${row.revision}`}>第 {index+1} 章 <span className="vw-chapter-badge" data-status={statuses[index]?.key}>{statuses[index]?.label}</span></h2><ChapterEditor key={row.id+':'+row.revision} row={row} isLast={project.scenes.at(-1)?.id===row.id} isOnly={project.scenes.length===1}
            voiced={!!row.scene.narration.audio_asset_id||sceneJobs.length>0} disabled={disabled} blockedReason={active?'项目内有任务进行中，结束后再修改章节。':undefined}
            focus={editorFocus?.sceneId===row.id&&editorFocus.revision===row.revision?editorFocus:null}
            onSave={text=>chapterEdit('',{narration:text},'PATCH','保存本章口播',voicedNote(row),()=>toast('已保存本章口播',{variant:'success'}))}
            onSplit={at=>chapterEdit('/split',{at},'POST','从光标处拆分本章','拆成两章后，两章都需要重新配音（付费）。'+voicedNote(row),()=>toast('已拆分为两章',{variant:'success'}))}
            onMergeNext={()=>chapterEdit('/merge-next',{},'POST','与下一章合并','两章合成一章后需要重新配音（付费），两章已有的视频和确认都会失效。',()=>toast('已与下一章合并',{variant:'success'}))}
            onDelete={()=>{const at=index,label=`第 ${index+1} 章`,sceneId=row.id;
              chapterEdit('/delete',{confirmed:true},'POST','删除本章','本章的口播、配音和视频都会从课程中移除；删除后 10 秒内可以撤销。',()=>setUndo({sceneId,at,label,until:Date.now()+10000}));}}/>
          {step&&<div className="vw-next" aria-label="下一步" data-step={step.key}>
            <div><strong>下一步</strong><p>{step.hint}</p></div>
            <button className="vw-next-button" disabled={disabled||['wait','done'].includes(step.key)} onClick={runStep}>{step.label}</button>
          </div>}
          <details className="vw-step vw-card" aria-label="配音与对齐"><summary>配音与对齐 · {measuredReady(row)?`已就绪 · ${row.scene.duration_frames} 帧`:row.state==='needs_timing'?'已有音频，待实测对齐':'待配音'}</summary>
          <p>{measuredReady(row)?`实测音频与字幕已就绪 · ${row.scene.duration_frames} 帧`:row.state==='needs_timing'?'已有音频，待实测对齐':'待配音'}</p>
          {voice&&<p role="status">配音：{states[voice.state]??'待核对'} {voice.state==='failed'?(voice.error?.retryable?'可显式确认付费后重试。':'此任务不可重试，请检查项目状态。'):''}</p>}
          <div className="vw-toolbar"><button disabled={disabled||audioActions!.voiceBlocked} onClick={voiceChapter}><Mic size={14}/>{audioActions!.retry?'重试配音（付费）':measuredReady(row)?'配音已就绪':'添加配音（付费）'}</button>
          {measuredReady(row)&&<button disabled={disabled||active} onClick={revoiceChapter}><Mic size={14}/>重新配音（付费）</button>}
          <button disabled={disabled||audioActions!.timingBlocked} onClick={retime}><RefreshCw size={14}/>{row.state==='needs_timing'?'实测对齐（免费）':'重算时间轴（免费）'}</button></div>
          </details>
          {plan&&<div className="vw-layout-box vw-card" aria-label="版式">
            <div><strong>版式</strong>{planEntry?<span>「{layoutName(plan.layouts,planEntry.layout)}」{planEntry.content?` · ${summarize(planEntry.content)}`:''}{planEntry.stale?' · 口播改过，文字可能要更新':''}</span>:<span className="hint">还没有版式。可以在「画面版式」里一键填写，或让 Agent 定制。</span>}</div>
            <div className="vw-toolbar">
              {planEntry&&<button disabled={disabled||active||!measuredReady(row)} title={!measuredReady(row)?'先配音':undefined} onClick={()=>drawChapter(row.id)}>按版式出画面（免费）</button>}
              <button disabled={disabled} onClick={()=>setLayoutOpen(true)}>{planEntry?'修改版式':'选版式'}</button>
              {agentJob?.state==='succeeded'&&agentJob.result?.content&&agentJob.current!==false&&<button disabled={disabled||active} onClick={()=>setTextOpen(true)}>改画面文字（免费）</button>}
            </div>
            {agentJob?.state==='failed'&&agentJob.result?.failed&&<p className="lf-problem" role="alert">没通过的检查：{agentJob.result.failed.map(f=>f.detail).join('；').slice(0,300)}</p>}
          </div>}
          <div className="vw-step vw-card" aria-label="视频">
          <VisualAgentPanel key={row.id} hidePrimary captions={row.scene.captions} projectId={project.id} job={agentJob} exported={exportedVersion(sceneJobs)} now={now} updatedAt={updatedAt} disabled={disabled} blockedReason={!measuredReady(row)?(row.state==='needs_timing'?'先完成第 1 步：实测对齐（免费）。':'先完成第 1 步：添加配音。'):active?'项目内有任务进行中，结束后再生成。':undefined}
            onStart={startAgent}
            onRevise={text=>{if(agentJob)void act(()=>confirmVisualAction(visualAgentReviseAction(row.id,project.revision,agentJob.id,text,llm),confirm,submit));}}
            onRefresh={()=>void act(refresh)} onCancel={()=>{if(agentJob)cancelVisual(agentJob);}}
            onAccept={acceptAgent}>
            {agentJob&&project.theme_id&&themes.length>0&&<ThemeNotice projectId={project.id} job={agentJob} restyle={restyleOf(sceneJobs,agentJob.id)} themes={themes} courseTheme={project.theme_id} courseAccent={project.theme_accent}
              now={now} updatedAt={updatedAt} disabled={disabled} blockedReason={active?'项目内有任务进行中，结束后再重渲染。':undefined}
              onRefresh={()=>void act(refresh)} onCancel={()=>{const r=restyleOf(sceneJobs,agentJob.id);if(r)cancelVisual(r);}}
              onRestyle={()=>void act(async()=>{
                if(await confirm({title:`按「${themeName(themes,project.theme_id)}」重渲染本章预览`,message:'用这个版本的画面代码、配音和字幕在本机重新渲染，不调用模型、不计费，也不改变确认状态。',confirmText:'确认免费重渲染',variant:'info'}))
                  await submit('/'+agentJob.id+'/restyle',{expected_revision:project.revision});})}/>}
          </VisualAgentPanel>
          </div>
        </section>}
        {!!sceneJobs.length&&<details className="vw-history"><summary>本章历史版本 · {sceneJobs.length} 条记录</summary>{sceneJobs.map(job=><VisualHistoryEntry key={job.id} job={job}><section className="vw-job" aria-label={kinds[job.kind]}><div className="vw-toolbar">
          {['queued','running'].includes(job.state)&&<button disabled={busy} onClick={()=>void act(async()=>{if(await confirm({title:'取消任务',message:'确认请求取消？已发出的模型调用仍可能计费。'}))await submit('/'+job.id+'/cancel',{});})}><X size={14}/>取消</button>}</div>
          <VisualJobStatus job={job}/>
          {job.kind==='agent'&&job.state==='succeeded'&&<><p>{videoTaskStatus(job)} · {job.agent?.source==='layout'?`版式「${layoutName(plan?.layouts??[],job.agent.layoutId)}」· 免费`:job.agent?.source==='edit'?'改文字 · 免费':`${job.result?.agent?.turns} 轮`}{themes.length>0?` · ${themeName(themes,renderedTheme(job,themes.find(t=>t.default)!.id))}主题`:''}</p><VisualMedia projectId={project.id} job={job} diagnostics/></>}
          {job.kind==='restyle'&&job.state==='succeeded'&&<><p>{videoTaskStatus(job)}{job.theme_id&&themes.length>0?` · ${themeName(themes,job.theme_id)}主题`:''}</p><VisualMedia projectId={project.id} job={job}/></>}
        </section></VisualHistoryEntry>)}</details>}
        <details className="vw-history"><summary>完整视频导出记录</summary>{jobs.filter(j=>j.kind==='export').map(j=><VisualHistoryEntry key={j.id} job={j}><VisualJobStatus job={j}/>{j.state==='succeeded'&&<VisualMedia projectId={project.id} job={j}/>}</VisualHistoryEntry>)}</details>
      </div></div>
    </>}
  </main>;
}
