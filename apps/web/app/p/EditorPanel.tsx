'use client';
// The right side's 「编辑」 tab: a live 30fps Remotion Player preview synchronized with a 4-track frame-accurate
// timeline (Visual scenes, Captions, Voice waveforms, BGM) and the selected chapter's property panel.
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import type {PlayerRef} from '@remotion/player';
import type {Caption,Project} from '../../lib/editor';
import {request} from '../../lib/editor';
import {confirmEstimate} from '../../lib/cost-estimates';
import {canAcceptAgent,chapterStatus,estimatedSeconds,latestAgentJob,measuredReady,visualFileUrl,type VisualJob} from '../../lib/visual-workbench';
import {blankContent,layoutName,type Content,type LayoutPlan} from '../../lib/layouts';
import type {ThemeSummary} from '../../lib/themes';
import {ThemeChips} from '../ThemeChips';
import {
  buildTimeline,
  captionAtFrame,
  chapterAtFrame,
  createDefaultOverlay,
  formatTimecode,
  splitOverlayAtFrame,
  type EditConfig,
  type OverlayItem,
} from '../../lib/timeline';
import type {ConfirmOptions} from '../ConfirmContext';
import {LayoutEditor,summarize,TextEditModal} from '../workbench/LayoutPlan';
import type {AgentFocusEvent} from './ChatPanel';
import {CanvasOverlayStage} from './CanvasOverlayStage';
import type {LiveScenesBundle} from './LiveSceneRenderer';
import {RemotionPreview,shouldPreferLiveScene,type PreviewTheme} from './RemotionPreview';
import {TimelineEditor} from './TimelineEditor';
import {Columns,Film,Sparkles} from '../Icons';

export type Edit=EditConfig;
type Act=(fn:()=>Promise<unknown>)=>Promise<void>;

const SOURCE_LABEL:Record<string,string>={layout:'版式',edit:'改字',custom:'定制',agent:'Agent'};

export function chapterSeconds(project:Project,i:number){
  const s=project.scenes[i];
  return measuredReady(s)&&s.scene.duration_frames?s.scene.duration_frames/30:estimatedSeconds(s.scene.narration.text);
}

export function EditorPanel({project,jobs,plan,liveScenes,themes,selected,onSelect,disabled,act,confirm,onProject,toast,onAskAgent,agentFocus}:{project:Project;jobs:VisualJob[];plan:LayoutPlan|null;
  liveScenes?:LiveScenesBundle|null;themes?:ThemeSummary[];selected:number;onSelect:(i:number)=>void;disabled:boolean;act:Act;confirm:(o:ConfirmOptions)=>Promise<boolean>;onProject:(p:Project)=>void;
  toast:(m:string,o?:{variant?:'success'|'info'|'error'})=>void;onAskAgent?:(prompt:string)=>void;agentFocus?:AgentFocusEvent|null}){
  const base='/api/projects/'+encodeURIComponent(project.id);
  const edit:Edit=(project.config as {edit?:Edit}|undefined)?.edit??{};
  const row=project.scenes[selected]??project.scenes[0];
  const index=project.scenes.indexOf(row);
  const job=row?latestAgentJob(jobs.filter(j=>j.scene_id===row.id)):undefined;
  const exported=jobs.find(j=>j.kind==='export'&&j.state==='succeeded'&&j.current!==false&&j.result?.video);
  const [viewMode,setViewMode]=useState<'live'|'exported'>('live');
  const [editing,setEditing]=useState<'layout'|'text'|null>(null);
  const [narration,setNarration]=useState<{id:string;text:string}|null>(null);
  const [frame,setFrame]=useState(0);
  const [playing,setPlaying]=useState(false);
  const [mutedVoice,setMutedVoice]=useState(false);
  const [mutedBgm,setMutedBgm]=useState(false);
  const [mutedSfx,setMutedSfx]=useState(false);
  const [showCaptions,setShowCaptions]=useState(true);
  const [showOverlays,setShowOverlays]=useState(true);
  const [selectedOverlayId,setSelectedOverlayId]=useState<string|null>(null);
  const [liveOverlay,setLiveOverlay]=useState<OverlayItem|null>(null);
  const [undoStack,setUndoStack]=useState<Edit[]>([]);
  const [redoStack,setRedoStack]=useState<Edit[]>([]);
  const [inspectorOpen,setInspectorOpen]=useState(true);
  const [syncBanner,setSyncBanner]=useState<string|null>(null);
  const playerRef=useRef<PlayerRef|null>(null);
  const lastFocusAt=useRef(0);
  const initPreviewed=useRef(false);

  const effectiveEdit=useMemo<Edit>(()=>{
    if(!liveOverlay)return edit;
    const list=(edit.overlays??[]).map(o=>o.id===liveOverlay.id?liveOverlay:o);
    return {...edit,overlays:list};
  },[edit,liveOverlay]);
  const model=useMemo(()=>buildTimeline(project,jobs,plan,effectiveEdit),[project,jobs,plan,effectiveEdit]);
  // What 按主题 means for this project: the theme's own chapter handover.
  const themeTransition=liveScenes?.transition?({crossfade:'交叠',slide:'滑动',wipe:'擦除',zoom:'缩放',cut:'硬切'} as const)[liveScenes.transition]:'';
  const previewTheme=useMemo<PreviewTheme|undefined>(()=>{
    const found=themes?.find(t=>t.id===project.theme_id)??themes?.find(t=>t.default);
    if(!found)return undefined;
    return {...found.preview,accent:project.theme_accent??found.preview.accent,dark:found.dark};
  },[themes,project.theme_id,project.theme_accent]);

  const entry=plan?.chapters.find(c=>c.scene_id===row?.id);
  const snapshotEdit=useCallback((src:Edit):Edit=>JSON.parse(JSON.stringify(src)),[]);
  const applyEditBody=useCallback((body:Record<string,unknown>,recordHistory=true)=>{
    if(recordHistory){
      setUndoStack(prev=>[...prev.slice(-39),snapshotEdit(edit)]);
      setRedoStack([]);
    }
    return act(async()=>onProject(await request<Project>(base+'/visual/edit',{expected_revision:project.revision,...body})));
  },[act,base,edit,onProject,project.revision,snapshotEdit]);

  const restoreEditSnapshot=useCallback((target:Edit)=>{
    const clear:string[]=[];
    if(!target.bgm&&edit.bgm)clear.push('bgm');
    if(!target.caption&&edit.caption)clear.push('caption');
    if(!(target.overlays?.length)&&edit.overlays?.length)clear.push('overlays');
    const chapters:Record<string,unknown>={};
    const sceneIds=new Set([...Object.keys(edit.chapters??{}),...Object.keys(target.chapters??{})]);
    for(const sid of sceneIds){
      const cur=target.chapters?.[sid];
      chapters[sid]={
        hold_seconds:cur?.hold_seconds??0,
        transition:cur?.transition??'crossfade',
        captions:cur?.captions??null,
        voice_volume:cur?.voice_volume??null,
      };
    }
    const body:Record<string,unknown>={};
    if(Object.keys(chapters).length)body.chapters=chapters;
    if(target.caption)body.caption=target.caption;
    if(target.overlays?.length)body.overlays=target.overlays;
    if(target.bgm&&edit.bgm)body.bgm={volume:target.bgm.volume,duck:target.bgm.duck,...(target.bgm.fade!==undefined?{fade:target.bgm.fade}:{})};
    if(clear.length)body.clear=clear;
    return applyEditBody(body,false);
  },[applyEditBody,edit]);

  const handleUndo=useCallback(()=>{
    if(!undoStack.length)return;
    const prev=undoStack[undoStack.length-1];
    setUndoStack(s=>s.slice(0,-1));
    setRedoStack(s=>[...s.slice(-39),snapshotEdit(edit)]);
    void restoreEditSnapshot(prev);
  },[undoStack,edit,restoreEditSnapshot,snapshotEdit]);

  const handleRedo=useCallback(()=>{
    if(!redoStack.length)return;
    const next=redoStack[redoStack.length-1];
    setRedoStack(s=>s.slice(0,-1));
    setUndoStack(s=>[...s.slice(-39),snapshotEdit(edit)]);
    void restoreEditSnapshot(next);
  },[redoStack,edit,restoreEditSnapshot,snapshotEdit]);

  const saveOverlays=useCallback((next:OverlayItem[])=>{
    if(!next.length)return applyEditBody({clear:['overlays']});
    return applyEditBody({overlays:next});
  },[applyEditBody]);

  const handleAddOverlay=useCallback((kind:'text'|'callout')=>{
    const created=createDefaultOverlay(kind,frame,model.totalFrames);
    const next=[...(edit.overlays??[]),created];
    setSelectedOverlayId(created.id);
    setShowOverlays(true);
    void saveOverlays(next);
  },[edit.overlays,frame,model.totalFrames,saveOverlays]);

  const handleUploadOverlayMedia=useCallback((file:File,expectedKind:'image'|'sfx')=>{
    void act(async()=>{
      const r=await fetch(`${base}/visual/overlay-media`,{method:'POST',headers:{'Content-Type':file.type||(expectedKind==='image'?'image/png':'audio/mpeg')},body:file});
      const body=await r.json();if(!r.ok)throw new Error(body.message??'上传素材失败');
      const created=createDefaultOverlay(expectedKind,frame,model.totalFrames,{file:body.file,sha256:body.sha256});
      const next=[...(edit.overlays??[]),created];
      setUndoStack(prev=>[...prev.slice(-39),snapshotEdit(edit)]);
      setRedoStack([]);
      onProject(await request<Project>(base+'/visual/edit',{expected_revision:project.revision,overlays:next}));
      setSelectedOverlayId(created.id);
      if(expectedKind==='image')setShowOverlays(true);
      toast(expectedKind==='image'?'已添加贴图到叠加轨':'已添加音效到音效轨',{variant:'success'});
    });
  },[act,base,edit,frame,model.totalFrames,onProject,project.revision,snapshotEdit,toast]);

  const handleUpdateOverlay=useCallback((updated:OverlayItem)=>{
    const next=(edit.overlays??[]).map(o=>o.id===updated.id?updated:o);
    void saveOverlays(next);
  },[edit.overlays,saveOverlays]);

  const handleSplitOverlay=useCallback((id:string)=>{
    const target=(edit.overlays??[]).find(o=>o.id===id);
    if(!target)return;
    const pair=splitOverlayAtFrame(target,frame);
    if(!pair)return;
    const next=(edit.overlays??[]).flatMap(o=>o.id===id?pair:[o]);
    setSelectedOverlayId(pair[1].id);
    void saveOverlays(next);
  },[edit.overlays,frame,saveOverlays]);

  const handleDeleteOverlay=useCallback((id:string)=>{
    const next=(edit.overlays??[]).filter(o=>o.id!==id);
    if(selectedOverlayId===id)setSelectedOverlayId(null);
    void saveOverlays(next);
  },[edit.overlays,saveOverlays,selectedOverlayId]);

  const editPost=applyEditBody;

  const handleFrame=useCallback((nextFrame:number)=>{
    setFrame(nextFrame);
    const {chapter}=chapterAtFrame(model,nextFrame);
    if(chapter&&chapter.index!==selected&&playing)onSelect(chapter.index);
  },[model,selected,playing,onSelect]);

  const handleSeek=useCallback((target:number)=>{
    const clamped=Math.max(0,Math.min(model.totalFrames-1,Math.round(target)));
    setFrame(clamped);
    playerRef.current?.seekTo(clamped);
  },[model.totalFrames]);

  const handleTogglePlay=useCallback(()=>{
    const p=playerRef.current;
    if(!p)return;
    if(p.isPlaying())p.pause();
    else p.play();
  },[]);

  useEffect(()=>{
    if(initPreviewed.current||!model.chapters.length)return;
    const ch=model.chapters[0];
    if(!ch)return;
    initPreviewed.current=true;
    // Start on a settled hero frame (~55% into ch1) instead of frame 0's blank fade-in.
    const hero=ch.from+Math.max(18,Math.min(ch.durationFrames-1,Math.floor(ch.durationFrames*0.55)));
    setFrame(hero);
    // The Player may mount a few frames later (its sources load first); a seek before that is lost.
    let raf=0,tries=0,done=false;
    const seek=()=>{if(playerRef.current){playerRef.current.seekTo(hero);done=true;}else if(++tries<300)raf=requestAnimationFrame(seek);};
    raf=requestAnimationFrame(seek);
    return()=>{cancelAnimationFrame(raf);if(!done)initPreviewed.current=false;};
  },[model.chapters]);

  useEffect(()=>{
    if(!agentFocus||agentFocus.at===lastFocusAt.current)return;
    lastFocusAt.current=agentFocus.at;
    setViewMode('live');
    setSyncBanner(agentFocus.label);
    const ch=model.chapters[agentFocus.chapterIndex]??model.chapters[0];
    if(ch){
      const mid=ch.from+Math.max(18,Math.min(ch.durationFrames-1,Math.floor(ch.durationFrames*0.62)));
      setFrame(mid);
      playerRef.current?.seekTo(mid);
    }
    const timer=setTimeout(()=>setSyncBanner(null),3800);
    return()=>clearTimeout(timer);
  },[agentFocus,model.chapters]);

  const askAgentAtCurrentContext=useCallback((overlay?:OverlayItem)=>{
    if(!onAskAgent||!row)return;
    const ch=model.chapters[index];
    const localFrame=ch?Math.max(0,Math.min(ch.durationFrames-1,frame-ch.from)):0;
    const cue=ch&&frame>=ch.from&&frame<ch.from+ch.totalFrames?captionAtFrame(ch,localFrame):null;
    const liveEntry=liveScenes?.chapters?.[row.id];
    const parts:string[]=[`请帮我修改第 ${index+1} 章（时间码 ${formatTimecode(frame)}）`];
    if(overlay){
      const kindMap:Record<OverlayItem['kind'],string>={text:'文字贴片',callout:'高亮标注',image:'贴图',sfx:'音效'};
      parts.push(`当前选中的${kindMap[overlay.kind]}${overlay.text?`「${overlay.text}」`:''}（范围 ${formatTimecode(overlay.from)}–${formatTimecode(overlay.from+overlay.duration)}，位置 ${Math.round(overlay.x)}%, ${Math.round(overlay.y)}%）`);
    }else if(liveEntry?.source_path){
      parts.push(`定制画面 ${liveEntry.source_path}`);
    }else if(entry?.layout&&plan){
      parts.push(`当前版式「${layoutName(plan.layouts,entry.layout)}」`);
    }else if(liveEntry?.label){
      parts.push(`当前画面（${liveEntry.label}）`);
    }
    if(cue?.text){
      parts.push(`当前口播：「${cue.text.slice(0,48)}」`);
    }
    onAskAgent(`${parts.join('，')}：\n`);
  },[onAskAgent,row,model.chapters,index,frame,liveScenes,entry,plan]);

  if(!row)return <div className="ed-empty-stage">
    <div className="ed-empty-icon"><Film size={22}/></div>
    <p className="ed-empty-title">还没有视频章节</p>
    <p className="ed-empty-desc">在左侧对话告诉 Agent 你想做的主题或结构，它会自动生成分镜稿、版式和画面，这里将实时呈现 16:9 舞台与多轨时间轴。</p>
  </div>;
  const status=chapterStatus(row,jobs);
  const currentLiveEntry=liveScenes?.chapters?.[row.id];
  const currentTimelineChapter=model.chapters[index];
  const stageSourceLabel=currentTimelineChapter&&!shouldPreferLiveScene(currentTimelineChapter,currentLiveEntry)
    ?'已渲染 MP4'
    :(currentLiveEntry?.label??'实时预览');
  const hold=edit.chapters?.[row.id]?.hold_seconds??0,transition=edit.chapters?.[row.id]?.transition??'crossfade';
  const voiceVolume=edit.chapters?.[row.id]?.voice_volume??1;
  const forceLiveCaptionMask=Boolean(edit.caption)||(model.chapters.some(c=>c.hasCustomCaptions));

  return <div className={`editor ed-workspace${inspectorOpen?' has-inspector':''}`}>
    <div className="ed-main">
      <div className="editor-preview ed-stage-wrap">
        <div className="editor-preview-head ed-stage-bar">
          <div className="ed-mode-seg" role="tablist" aria-label="预览">
            <button type="button" role="tab" aria-selected={viewMode==='live'} className={viewMode==='live'?'is-active':undefined} onClick={()=>setViewMode('live')}>实时预览</button>
            <button type="button" role="tab" aria-selected={viewMode==='exported'} className={viewMode==='exported'?'is-active':undefined} disabled={!exported} title={exported?undefined:'导出后可以看成片 MP4'} onClick={()=>setViewMode('exported')}>成片 MP4</button>
          </div>
          <div className="editor-preview-meta ed-stage-meta">
            {syncBanner&&<span className="ed-sync-pill" role="status">✦ {syncBanner}</span>}
            <span className="ed-live-badge" data-kind={currentLiveEntry?.source_kind??'live'}>{stageSourceLabel}</span>
            <span className="ed-stage-chapter">第 {index+1} / {project.scenes.length} 章</span>
            {onAskAgent&&<button type="button" className="ed-ask-agent-btn" onClick={()=>askAgentAtCurrentContext()} title="把当前章节、时间码与口播上下文发给左侧 Agent">
              <Sparkles size={12}/><span>让 Agent 改这里</span>
            </button>}
            {exported&&<a className="dk-studio-link" href={visualFileUrl(project.id,exported.id,exported.result!.video!)} download>下载整片 MP4</a>}
            <button
              type="button"
              className={`ed-inspector-toggle${inspectorOpen?' is-active':''}`}
              onClick={()=>setInspectorOpen(v=>!v)}
              title={inspectorOpen?'收起右侧属性栏':'展开右侧属性栏'}
              aria-expanded={inspectorOpen}
            >
              <Columns size={13}/><span>属性</span>
            </button>
          </div>
        </div>
        <div className="ed-stage-canvas">
          {viewMode==='exported'&&exported
            ?<video key={exported.id} controls preload="metadata" src={visualFileUrl(project.id,exported.id,exported.result!.video!)}/>
            :<RemotionPreview playerRef={playerRef} model={model} theme={previewTheme} liveScenes={liveScenes} mutedVoice={mutedVoice} mutedBgm={mutedBgm} mutedSfx={mutedSfx}
              showCaptions={showCaptions} showOverlays={showOverlays} forceLiveCaptionMask={forceLiveCaptionMask} onFrame={handleFrame} onPlayingChange={setPlaying} onAskAgent={onAskAgent}
              stageOverlay={<CanvasOverlayStage overlays={model.overlays} frame={frame} selectedId={selectedOverlayId} disabled={disabled}
                showOverlays={showOverlays} onSelect={setSelectedOverlayId} onLivePreview={setLiveOverlay} onCommit={handleUpdateOverlay}/>}/>}
        </div>
      </div>

      <div className="ed-dock">
        <TimelineEditor
          model={model}
          frame={frame}
          playing={playing}
          selected={index}
          selectedOverlayId={selectedOverlayId}
          disabled={disabled}
          canUndo={undoStack.length>0}
          canRedo={redoStack.length>0}
          mutedVoice={mutedVoice}
          mutedBgm={mutedBgm}
          mutedSfx={mutedSfx}
          showCaptions={showCaptions}
          showOverlays={showOverlays}
          onTogglePlay={handleTogglePlay}
          onSeek={handleSeek}
          onSelectChapter={onSelect}
          onSelectOverlay={setSelectedOverlayId}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onToggleMuteVoice={()=>setMutedVoice(v=>!v)}
          onToggleMuteBgm={()=>setMutedBgm(v=>!v)}
          onToggleMuteSfx={()=>setMutedSfx(v=>!v)}
          onToggleCaptions={()=>setShowCaptions(v=>!v)}
          onToggleOverlays={()=>setShowOverlays(v=>!v)}
          onAddOverlay={handleAddOverlay}
          onUploadOverlayMedia={handleUploadOverlayMedia}
          onUpdateOverlay={handleUpdateOverlay}
          onSplitOverlay={handleSplitOverlay}
          onDeleteOverlay={handleDeleteOverlay}
          onAskAgentOverlay={onAskAgent?item=>askAgentAtCurrentContext(item):undefined}
          onMoveChapter={(fromIdx,toIdx)=>{
            const moved=project.scenes[fromIdx];
            if(!moved)return;
            void act(async()=>{onProject(await request<Project>(`${base}/visual/chapters/${moved.id}/move`,{expected_revision:project.revision,to:toIdx}));onSelect(toIdx);});
          }}
          onChangeHold={(sceneId,holdSeconds)=>void editPost({chapters:{[sceneId]:{hold_seconds:holdSeconds}}})}
          onToggleTransition={(sceneId,next)=>void editPost({chapters:{[sceneId]:{transition:next}}})}
          onSaveCaptions={(sceneId,captions:Caption[])=>void editPost({chapters:{[sceneId]:{captions}}})}
          onResetCaptions={sceneId=>void editPost({chapters:{[sceneId]:{captions:null}}})}
          onChangeBgm={patch=>void editPost({bgm:patch})}
          onRemoveBgm={()=>void editPost({clear:['bgm']})}
          onUploadBgm={file=>{
            void act(async()=>{
              const r=await fetch(`${base}/visual/music?expected_revision=${project.revision}`,{method:'POST',headers:{'Content-Type':file.type||'audio/mpeg'},body:file});
              const body=await r.json();if(!r.ok)throw new Error(body.message??'上传失败');
              onProject(body);toast('已加上背景音乐，实时预览与导出均生效',{variant:'success'});
            });
          }}
        />
      </div>
    </div>

    {inspectorOpen&&<aside className="editor-props ed-inspector" aria-label={`第 ${index+1} 章属性`}>
      <div className="ed-insp-head">
        <h3>第 {index+1} 章</h3>
        <div className="ed-insp-head-right">
          {onAskAgent&&<button type="button" className="ed-ask-agent-btn is-compact" onClick={()=>askAgentAtCurrentContext()} title="让左侧 Agent 协助修改这一章">
            <Sparkles size={11}/><span>让 Agent 改</span>
          </button>}
          <span className="vw-chapter-badge ed-insp-status" data-status={status.key}>{status.label}</span>
        </div>
      </div>

      <section className="ed-insp-sec">
        <div className="ed-insp-sec-title">口播文案</div>
        <textarea className="ed-insp-textarea" rows={4} maxLength={800} aria-label="口播" value={narration?.id===row.id?narration.text:row.scene.narration.text} disabled={disabled}
          onChange={e=>setNarration({id:row.id,text:e.target.value})}/>
        {narration?.id===row.id&&narration.text!==row.scene.narration.text&&<div className="ed-insp-actions">
          <button type="button" className="dk-btn-primary ed-insp-btn" disabled={disabled} onClick={()=>void act(async()=>{
            if(row.scene.narration.audio_asset_id&&!await confirm({title:'保存口播',message:'这一章已有配音，改动后需要重新配音（付费），已有的画面和确认会失效。',confirmText:'保存',variant:'warning'}))return;
            onProject(await request<Project>(`${base}/visual/chapters/${row.id}`,{expected_revision:project.revision,narration:narration.text},'PATCH'));setNarration(null);})}>保存口播</button>
          <button type="button" className="ed-insp-btn" onClick={()=>setNarration(null)}>取消</button>
        </div>}
      </section>

      <section className="ed-insp-sec">
        <div className="ed-insp-sec-title">画面与版式</div>
        <div className="ed-insp-kv">
          <span className="ed-insp-k">画面</span>
          <span className="ed-insp-v">{job?`${SOURCE_LABEL[job.agent?.source??'agent']}${job.agent?.layoutId?`「${layoutName(plan?.layouts??[],job.agent.layoutId)}」`:''} · ${job.state==='succeeded'?(job.result?.accepted?'已确认':'待确认'):job.state==='failed'?'未通过':'生成中'}`:'尚未生成'}</span>
        </div>
        {job?.state==='failed'&&job.result?.failed&&<p className="lf-problem ed-insp-problem">未通过：{job.result.failed.map(f=>f.detail).join('；').slice(0,200)}</p>}
        <div className="ed-insp-kv">
          <span className="ed-insp-k">版式</span>
          <span className="ed-insp-v">{entry?.layout?`「${layoutName(plan!.layouts,entry.layout)}」${entry.content?' '+summarize(entry.content):''}`:'未设置'}</span>
        </div>
        <div className="ed-insp-actions">
          <button type="button" className="ed-insp-btn" disabled={disabled||!plan} onClick={()=>setEditing(editing==='layout'?null:'layout')}>{entry?.layout?'改版式':'选版式'}</button>
          {entry?.layout&&<button type="button" className="ed-insp-btn" disabled={disabled||!measuredReady(row)} title={measuredReady(row)?undefined:'先配音'}
            onClick={()=>void act(async()=>{await request(base+'/visual/layout',{scene_id:row.id,expected_revision:project.revision});toast(`第 ${index+1} 章开始按版式出画面（免费）`,{variant:'info'});})}>按版式出画面</button>}
          {job&&canAcceptAgent(job)&&!job.result?.accepted&&<button type="button" className="dk-btn-primary ed-insp-btn" disabled={disabled} onClick={()=>void act(()=>request(`${base}/visual/${job.id}/accept`,{confirmed:true,sha256:job.result!.sha256}))}>确认这一版</button>}
          {job?.state==='succeeded'&&job.result?.content&&<button type="button" className="ed-insp-btn" disabled={disabled} onClick={()=>setEditing('text')}>改画面文字</button>}
        </div>
        {editing==='layout'&&plan&&<LayoutEditor layouts={plan.layouts} disabled={disabled}
          initial={entry?.layout&&entry.content?{layout:entry.layout,content:entry.content}:{layout:'title-card',content:blankContent(plan.layouts.find(l=>l.id==='title-card')!)}}
          onSave={(layout:string,content:Content)=>void act(async()=>{await request(`${base}/visual/layouts/chapters/${row.id}`,{layout,content});setEditing(null);toast('已保存版式',{variant:'success'});})}
          onCancel={()=>setEditing(null)}/>}
      </section>

      <section className="ed-insp-sec">
        <div className="ed-insp-sec-title">配音与节奏</div>
        <div className="ed-insp-kv">
          <span className="ed-insp-k">配音</span>
          <span className="ed-insp-v">{measuredReady(row)?`已就绪 · ${Math.round(chapterSeconds(project,index))}s`:row.state==='needs_timing'?'待对齐':'未配音'}</span>
        </div>
        {row.state==='needs_voice'&&<div className="ed-insp-actions">
          <button type="button" className="ed-insp-btn" disabled={disabled} onClick={()=>void act(async()=>{
            if(!await confirmEstimate('为这一章配音（付费）',base+'/estimate',{operation:'voice',expected_revision:project.revision,scenes:[{scene_id:row.id,expected_revision:row.revision}]},()=>true,
              {confirm:message=>confirm({title:'付费配音确认',message,confirmText:'确认付费配音',variant:'warning'})}))return;
            await request(`/api/scenes/${row.id}/voice`,{expected_revision:row.revision});})}>配音（付费）</button>
        </div>}
        {measuredReady(row)&&<label className="ed-insp-slider">
          <div className="ed-insp-slider-head"><span>口播音量</span><small>{Math.round(voiceVolume*100)}%</small></div>
          <input type="range" min={0} max={1} step={0.05} value={voiceVolume} disabled={disabled}
            onChange={e=>void editPost({chapters:{[row.id]:{voice_volume:Number(e.target.value)}}})}/>
        </label>}
        <label className="ed-insp-slider">
          <div className="ed-insp-slider-head"><span>章末停留</span><small>{hold}s</small></div>
          <input type="range" min={0} max={3} step={0.5} value={hold} disabled={disabled} aria-label="章末停留秒数"
            onChange={e=>void editPost({chapters:{[row.id]:{hold_seconds:Number(e.target.value)}}})}/>
        </label>
        {index>0&&<div className="ed-insp-field-row">
          <span className="ed-insp-k">入场转场</span>
          <select className="ed-insp-select" value={transition} disabled={disabled} onChange={e=>void editPost({chapters:{[row.id]:{transition:e.target.value}}})}>
            <option value="crossfade">按主题{themeTransition?`（${themeTransition}）`:''}</option><option value="cut">硬切</option>
          </select>
        </div>}
      </section>

      {themes&&themes.length>0&&<section className="ed-insp-sec">
        <div className="ed-insp-sec-title">画面主题</div>
        <ThemeChips themes={themes} value={project.theme_id??themes.find(t=>t.default)?.id??''} disabled={disabled}
          onChange={id=>{if(id===project.theme_id)return;void act(async()=>{
            onProject(await request<Project>(base+'/theme',{expected_revision:project.revision,theme_id:id},'PATCH'));
            toast(`已换成「${themes.find(t=>t.id===id)?.name_zh??id}」：预览按新主题显示，导出时重新渲染（免费）`,{variant:'info'});})}}/>
        <p className="ed-insp-tip">换主题免费；你选的主题不会被模版或 Agent 换掉</p>
      </section>}

      <section className="ed-insp-sec">
        <div className="ed-insp-sec-title">全局字幕</div>
        <div className="ed-insp-grid-2">
          <select className="ed-insp-select" aria-label="字幕位置" value={edit.caption?.position??'bottom'} disabled={disabled} onChange={e=>void editPost({caption:{position:e.target.value,size:edit.caption?.size??30}})}>
            <option value="bottom">贴底</option><option value="raised">抬高</option>
          </select>
          <select className="ed-insp-select" aria-label="字幕字号" value={edit.caption?.size??30} disabled={disabled} onChange={e=>void editPost({caption:{position:edit.caption?.position??'bottom',size:Number(e.target.value)}})}>
            {[24,28,30,34,38,42].map(n=><option key={n} value={n}>{n} 号</option>)}
          </select>
        </div>
        <p className="ed-insp-tip">点击时间轴字幕块可直接改字或拖动入出点</p>
      </section>
    </aside>}

    {plan&&<TextEditModal open={editing==='text'} job={job} layouts={plan.layouts} disabled={disabled} onClose={()=>setEditing(null)}
      onSave={(content,layout)=>void act(async()=>{
        if(layout&&layout!==job?.agent?.layoutId)await request(base+'/visual/layout',{scene_id:row.id,expected_revision:project.revision,layout,content});
        else await request(`${base}/visual/${job!.id}/text`,{expected_revision:project.revision,content});
        setEditing(null);toast('已提交：按新文字重新渲染（免费）',{variant:'info'});})}/>}
  </div>;
}
