'use client';
import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import Link from 'next/link';
import {request,type Project} from '../../../lib/editor';
import {canGenerate,needsOverwriteConfirm,createButtonLabel} from '../../../lib/manuscript';
import {DraftNotice} from '../../LocalDraft';
import {useTopicDraft} from './useTopicDraft';
import {TopicBar} from './TopicBar';
import {HooksModal,SettingsModal} from './ManuscriptModals';
import {ArrowLeft,ChevronRight,Sparkles,Spinner,AlertCircle} from '../../Icons';
import {useConfirm} from '../../ConfirmContext';
import {useToast} from '../../ToastContext';
import {useAccount} from '../../AccountSession';
import {Modal} from '../../Modal';
import {ReviewReport} from '../../ReviewPanel';
import {splitLongSentences,type ReviewResult} from '../../../lib/review';
import {FlowBar} from '../../CourseSteps';
import {isTeachingStyle, type TeachingStyle} from '../../../lib/teaching-style';
import {parseThemes,suggestTheme,type ThemeSummary} from '../../../lib/themes';
import {Ideation} from './Ideation';
import {StoryboardEditor} from './StoryboardEditor';
import {TemplateBar,TemplatePicker} from './TemplatePicker';
import {ArticleConvertModal,CritiqueModal,PersonaModal} from './CreatorToolsModals';
import {emptyIdeation,toOrigin,toPlan} from '../../../lib/ideation';
import {replaceFirstOpening,type ManuscriptHook} from '../../../lib/research';
import {auditManuscript,changeUnit,loadActivePersonaId,loadPersonas,parseMarkdownSections,saveActivePersonaId,savePersonas,type PersonaProfile} from '../../../lib/manuscript-tools';

const initial = {title:'',source:'',topic:'',notes:'',audience:'',duration_hint:'',outline:'',teaching_style:'popular' as TeachingStyle,manuscript_format:'markdown' as 'markdown'|'plain'};

/** Lightweight live stats for the manuscript editor (sections, narration code points, estimated duration). */
function inspectManuscript(source:string,format:'markdown'|'plain'){
  const totalChars=Array.from(source).length;
  if(!source.trim())return {totalChars,sections:0,narrationChars:0,estSeconds:0,warnings:[] as string[]};
  if(format==='plain'){
    const narrationChars=Array.from(source.replace(/\s+/g,'')).length;
    const estSeconds=Math.max(1,Math.round(narrationChars/5));
    const warnings=totalChars>4000?['纯文本已超过 4000 字符上限']:[];
    return {totalChars,sections:0,narrationChars:totalChars,estSeconds,warnings};
  }
  const blocks=source.split(/^##\s+/m).slice(1);
  let narrationChars=0,missingNarration=0;
  for(const block of blocks){
    const match=block.match(/^###\s*口播\s*\n([\s\S]*?)(?=^###\s+|\Z|$)/m);
    const body=match?match[1].trim():'';
    if(!body)missingNarration++;
    else narrationChars+=Array.from(body).length;
  }
  const estSeconds=narrationChars?Math.max(1,Math.round(narrationChars/5)):0;
  const warnings:string[]=[];
  if(blocks.length>20)warnings.push(`已超出 20 段上限（当前 ${blocks.length} 段）`);
  if(narrationChars>4000)warnings.push(`口播字数超出 4000 上限（当前 ${narrationChars} 字）`);
  if(blocks.length>0&&missingNarration>0)warnings.push(`有 ${missingNarration} 个段落缺少「### 口播」内容`);
  return {totalChars,sections:blocks.length,narrationChars,estSeconds,warnings};
}

function formatDuration(sec:number){
  if(sec<=0)return '0 秒';
  const m=Math.floor(sec/60),s=sec%60;
  return m>0?`${m} 分 ${s} 秒`:`${s} 秒`;
}

export default function NewCourse(){
  const [busy,setBusy]=useState(false),[generating,setGenerating]=useState(false),[error,setError]=useState('');
  const {draft,chosen,articleText}=useTopicDraft(initial,setError);const router=useRouter();
  const confirmDialog=useConfirm();const toast=useToast();const userId=useAccount().user?.id;
  const [focusPane,setFocusPane]=useState<'split'|'ideate'|'write'>('split');
  const [settingsOpen,setSettingsOpen]=useState(false);
  const [hooksOpen,setHooksOpen]=useState(false);
  const [hooksLoading,setHooksLoading]=useState(false);
  const [hooksList,setHooksList]=useState<ManuscriptHook[]>([]);
  const [polishing,setPolishing]=useState(false);
  const [editorMode,setEditorMode]=useState<'source'|'cards'>('source');
  const [rewritingId,setRewritingId]=useState<string|null>(null);
  const [personas,setPersonas]=useState<PersonaProfile[]>([]);
  const [activePersonaId,setActivePersonaId]=useState('');
  const [personaOpen,setPersonaOpen]=useState(false),[templateOpen,setTemplateOpen]=useState(false);
  const [critiqueOpen,setCritiqueOpen]=useState(false);
  const [reviewDismissed,setReviewDismissed]=useState<Record<string,true>>({});
  const [contentReview,setContentReview]=useState<ReviewResult|null>(null),[contentReviewing,setContentReviewing]=useState(false),[contentReviewOpen,setContentReviewOpen]=useState(false);
  const [reviewedSource,setReviewedSource]=useState(''),[focusSection,setFocusSection]=useState<{id:string;at:number}|null>(null);
  const [articleOpen,setArticleOpen]=useState(false);
  useEffect(()=>{
    setPersonas(loadPersonas(userId));
    setActivePersonaId(loadActivePersonaId(userId));
  },[userId]);
  const activePersona=personas.find(p=>p.id===activePersonaId)??null;
  const personaPayload=activePersona?{name:activePersona.name,audience_call:activePersona.audience_call,tone:activePersona.tone,catchphrases:activePersona.catchphrases,banned_words:activePersona.banned_words,ending_cta:activePersona.ending_cta,sample:activePersona.sample}:undefined;
  const blocked=busy||generating||draft.blocked;
  const manuscriptFormat=draft.value.manuscript_format??'plain';
  const [themes,setThemes]=useState<ThemeSummary[]>([]);
  useEffect(()=>{let live=true;request<unknown>('/api/themes').then(v=>{if(live)setThemes(parseThemes(v));}).catch(()=>{});return()=>{live=false;};},[]);
  const style=isTeachingStyle(draft.value.teaching_style)?draft.value.teaching_style:'popular';
  // Until the person picks one, the theme follows the teaching style's suggestion.
  const suggestion=themes.length?suggestTheme(themes,style,draft.value.source):undefined;
  const suggested=suggestion?.id;
  const themeId=draft.value.theme_id&&themes.some(t=>t.id===draft.value.theme_id)?draft.value.theme_id:suggested;
  const ideation=draft.value.ideation??emptyIdeation();
  const topic=draft.value.topic??'';
  // The course name defaults to the topic until a direction (or the person) names it.
  const courseTitle=(draft.value.title||topic).trim();

  /** withPlan: follow the chosen direction's outline; otherwise the one-step generation from the topic. */
  /** A free pre-review of the manuscript against the injected research (the same rules the course gate uses). */
  async function onContentReview(){
    setContentReviewing(true);setError('');
    const reviewed=draft.value.source;
    try{setContentReview(await request<ReviewResult>('/api/studio/review',{source_text:reviewed,manuscript_format:manuscriptFormat,...(draft.value.research?{research:draft.value.research}:{})}));setReviewedSource(reviewed);setContentReviewOpen(true);}
    catch(e){setError(e instanceof Error?e.message:'内容审核失败，可稍后重试。');}
    finally{setContentReviewing(false);}
  }

  async function onGenerate(withPlan=false){
    const plan=withPlan?toPlan(ideation):null;
    if(!canGenerate({title:courseTitle,source:draft.value.source})||generating||draft.blocked||(withPlan&&!plan))return;
    if(needsOverwriteConfirm(draft.value.source)){
      const ok = await confirmDialog({
        title: '替换现有讲稿？',
        message: '继续生成将用 AI 生成的全新内容覆盖当前编辑框中的讲稿。',
        confirmText: '确认替换',
        cancelText: '取消',
        variant: 'warning',
      });
      if(!ok)return;
    }
    setGenerating(true);setError('');
    try{
      const style=isTeachingStyle(draft.value.teaching_style)?draft.value.teaching_style:'popular';
      const body:{title:string;audience?:string;duration_hint?:string;outline?:string;teaching_style:TeachingStyle;manuscript_format:'plain'|'markdown';plan?:unknown;research?:unknown;persona?:unknown;formula?:unknown}={title:courseTitle,teaching_style:style,manuscript_format:manuscriptFormat,...(plan?{plan}:{}),...(draft.value.research?{research:draft.value.research}:{}),...(personaPayload?{persona:personaPayload}:{}),...(draft.value.formula?{formula:draft.value.formula}:{})};
      const audience=draft.value.audience?.trim();if(audience)body.audience=audience;
      const duration_hint=draft.value.duration_hint?.trim();if(duration_hint)body.duration_hint=duration_hint;
      const outline=draft.value.outline?.trim();if(outline&&!plan)body.outline=outline;
      const {text}=await request<{text:string}>('/api/manuscripts/generate',body);
      draft.change({source:text,...(draft.value.title.trim()?{}:{title:courseTitle})});
      if(focusPane==='ideate')setFocusPane('split');
      toast('教学文稿已生成，可在右侧检查并微调',{variant:'success'});
    }catch(e){setError(e instanceof Error?e.message:'生成失败，讲稿已保留，可修改提示后重试。');}
    finally{setGenerating(false);}
  }

  async function onGenerateHooks(){
    if(!draft.value.source.trim()||hooksLoading||blocked)return;
    setHooksOpen(true);setHooksLoading(true);setError('');
    try{
      const res=await request<{hooks:ManuscriptHook[]}>('/api/manuscripts/hooks',{
        title:courseTitle,source_text:draft.value.source,
        ...(draft.value.research?{research:draft.value.research}:{}),
        ...(personaPayload?{persona:personaPayload}:{}),
      });
      setHooksList(Array.isArray(res.hooks)?res.hooks:[]);
    }catch(e){
      setError(e instanceof Error?e.message:'生成开场钩子失败，请重试。');
      setHooksOpen(false);
    }finally{setHooksLoading(false);}
  }

  function applyHook(hook:ManuscriptHook){
    const prev=draft.value.source;
    const next=replaceFirstOpening(prev,hook.opening,manuscriptFormat);
    draft.change({source:next});
    setHooksOpen(false);
    toast(`已替换为「${hook.label}」开场钩子`,{variant:'success',duration:6000,action:{label:'撤销',onClick:()=>draft.change({source:prev})}});
  }

  async function onPolishDeAi(instruction=''){
    if(!draft.value.source.trim()||polishing||blocked)return false;
    const prev=draft.value.source;
    setPolishing(true);setError('');
    try{
      const res=await request<{text:string}>('/api/manuscripts/polish',{
        source_text:prev,manuscript_format:manuscriptFormat,
        ...(personaPayload?{persona:personaPayload}:{}),
        ...(instruction.trim()?{instruction:instruction.trim()}:{}),
      });
      draft.change({source:res.text});
      toast(instruction.trim()?'已按审稿建议完成全局改写':'已完成口语化去 AI 味润色',{variant:'success',duration:6000,action:{label:'撤销',onClick:()=>draft.change({source:prev})}});
      return true;
    }catch(e){setError(e instanceof Error?e.message:'润色失败，原文已保留。');return false;}
    finally{setPolishing(false);}
  }

  async function onRewriteSection(sectionId:string,instruction:string){
    if(!draft.value.source.trim()||rewritingId||blocked)return false;
    const prev=draft.value.source;
    setRewritingId(sectionId);setError('');
    try{
      const res=await request<{text:string}>('/api/manuscripts/rewrite-section',{
        title:courseTitle,source_text:prev,section_id:sectionId,instruction,
        ...(draft.value.research?{research:draft.value.research}:{}),
        ...(personaPayload?{persona:personaPayload}:{}),
      });
      draft.change({source:res.text});
      toast(`已重写段落 [${sectionId}]`,{variant:'success',duration:6000,action:{label:'撤销重写',onClick:()=>draft.change({source:prev})}});
      return true;
    }catch(e){setError(e instanceof Error?e.message:'局部重写失败，原文已保留。');return false;}
    finally{setRewritingId(null);}
  }

  const parsedSections=manuscriptFormat==='markdown'?parseMarkdownSections(draft.value.source):null;
  const audit=auditManuscript(draft.value.source,manuscriptFormat);
  const auditWarnCount=audit.issues.filter(i=>i.severity==='warn').length;
  const stats=inspectManuscript(draft.value.source,manuscriptFormat);
  // The evidence pack numbered as the course will number it (services/workflow/review.evidence_from_brief): E1, E2…
  const evidence=(draft.value.research?.facts??[]).map((text,i)=>({id:`E${i+1}`,text}));
  const studioClass=`new-course-studio${ideation.batches.length?' ideating':''}${focusPane!=='split'?` focus-${focusPane}`:''}`;
  return <main className="new-course-container">
    <div className="studio-topbar">
      <div className="studio-title-group">
        <Link href="/courses" className="studio-back-link">
          <ArrowLeft size={14}/> 我的视频
        </Link>
        <span style={{color:'var(--line-strong)'}}>/</span>
        <h1 style={{fontSize:'20px',margin:0}}>写文稿</h1>
        <FlowBar current={1} onPick={key=>{if(key==='topic')router.push('/studio?tab=mine');}}/>
      </div>
      <div className="studio-topbar-actions">
        <div className="studio-view-switch" role="group" aria-label="布局视图">
          <button type="button" className={focusPane==='ideate'?'active':undefined} onClick={()=>setFocusPane('ideate')}>专注构思</button>
          <button type="button" className={focusPane==='split'?'active':undefined} onClick={()=>setFocusPane('split')}>双栏</button>
          <button type="button" className={focusPane==='write'?'active':undefined} onClick={()=>setFocusPane('write')}>专注文稿</button>
        </div>
        <button type="button" className="primary-link btn-accent" disabled={!courseTitle||!draft.value.source.trim()||blocked} onClick={() => {
          const form = document.getElementById('new-course-form') as HTMLFormElement | null;
          form?.requestSubmit();
        }}>
          {busy ? <Spinner size={14} className="icon-spin"/> : <Sparkles size={14}/>} {createButtonLabel(busy)}
        </button>
      </div>
    </div>

    {error && <p role="alert" className="error" style={{margin:'0 0 16px'}}><AlertCircle size={14}/> {error}</p>}
    <DraftNotice {...draft.notice} disabled={busy||generating}/>
    {draft.blocked && draft.notice.pending != null && <p className="hint" role="status">表单已暂时锁定。请先上方「恢复到表单」或「丢弃本机草稿」，再输入。</p>}
    {chosen&&<TopicBar topic={chosen} canConvert={!draft.value.source.trim()} disabled={blocked} onConvert={()=>setArticleOpen(true)}/>}

    <form id="new-course-form" onSubmit={async e=>{e.preventDefault();if(blocked)return;setBusy(true);setError('');
      try{const style=isTeachingStyle(draft.value.teaching_style)?draft.value.teaching_style:'popular';
      const origin=toOrigin(topic,draft.value.notes??'',ideation,draft.value.formula??undefined);
      const project=await request<Project>('/api/projects',{...(draft.value.topic_id?{topic_id:draft.value.topic_id}:{}),...(draft.value.template?{template_id:draft.value.template.id}:{}),title:courseTitle,source_text:draft.value.source,mode:'script',teaching_style:style,manuscript_format:manuscriptFormat,...(themeId?{theme_id:themeId}:{}),...(origin?{origin}:{}),...(draft.value.research?{research:draft.value.research}:{})});draft.clear();router.replace('/courses/'+project.id);}
      catch(e){setError(e instanceof Error?e.message:'创建失败，输入已保留。请先检查课程列表，不要重复提交。');setBusy(false);}
    }}>
      <fieldset disabled={blocked} style={{border:0,padding:0,margin:0,minWidth:0}}>
        <div className={studioClass}>
          {/* 左栏：AI 灵感与参数配置 */}
          <div className="studio-config-pane">
            <h3 style={{margin:'0 0 4px',display:'flex',alignItems:'center',gap:'6px'}}>
              <Sparkles size={16} style={{color:'var(--accent)'}}/> 1. 讲法与大纲
            </h3>

            <label>补充想法（可选）
              <textarea maxLength={300} rows={2} value={draft.value.notes??''} onChange={e=>draft.change({notes:e.target.value})} placeholder="讲给谁、想达到什么、想避开什么，例如：讲给做客服系统的同事，别太学术"/>
            </label>

            <div>
              <label style={{marginBottom:'6px'}}>讲解风格</label>
              <div className="style-selector-grid">
                <button type="button" className={`style-card-btn ${(!draft.value.teaching_style || draft.value.teaching_style==='popular')?'selected':''}`} onClick={()=>draft.change({teaching_style:'popular'})}>
                  <span className="style-card-title">🌟 通俗科普</span>
                  <span className="style-card-desc">比喻与生活化概念，通俗易懂</span>
                </button>
                <button type="button" className={`style-card-btn ${draft.value.teaching_style==='technical'?'selected':''}`} onClick={()=>draft.change({teaching_style:'technical'})}>
                  <span className="style-card-title">🔬 知识干货</span>
                  <span className="style-card-desc">严谨机制、技术术语与原理</span>
                </button>
              </div>
            </div>

            <button type="button" className="more-settings-trigger" disabled={blocked} onClick={()=>setSettingsOpen(true)}>
              <span>更多设置{settingsSummary(draft.value,themes.find(t=>t.id===themeId)?.name_zh)}</span>
              <ChevronRight size={15}/>
            </button>

            {draft.value.research
              ?<div className="more-settings-trigger research-trigger active">
                <span>已带入资料 · {draft.value.research.facts.length} 条事实{draft.value.research.hooks.length?` / ${draft.value.research.hooks.length} 个开场参考`:''}（文稿按它写，审核按它溯源）</span>
                <button type="button" className="link-button" disabled={blocked} onClick={()=>{const prev=draft.value.research;draft.change({research:null});toast('已清除带入的资料',{variant:'info',duration:6000,action:{label:'撤销',onClick:()=>draft.change({research:prev})}});}}>清除</button>
              </div>
              :null}
            <TemplateBar template={draft.value.template} disabled={blocked} onPick={()=>setTemplateOpen(true)}
              onClear={()=>{const prev={template:draft.value.template,formula:draft.value.formula};
                // The template's structure goes with it; a formula from 对标拆解 stays.
                draft.change({template:null,...(draft.value.formula?.name===draft.value.template?.name?{formula:null}:{})});
                toast('已不用模版',{variant:'info',duration:6000,action:{label:'撤销',onClick:()=>draft.change(prev)}});}}/>
            <TemplatePicker open={templateOpen} angle={draft.value.ideation?.chosen?.structure} current={draft.value.template?.id} topicId={draft.value.topic_id}
              onClose={()=>setTemplateOpen(false)}
              onPick={t=>{draft.change({template:{id:t.id,name:t.name},formula:t.formula});setTemplateOpen(false);
                toast(`已套用模版「${t.name}」：大纲和文稿按它的 ${t.formula.steps.length} 步结构写`,{variant:'success'});}}/>
            {draft.value.formula&&draft.value.formula.name!==draft.value.template?.name&&<div className="more-settings-trigger research-trigger active">
              <span>已套用爆款公式「{draft.value.formula.name}」· {draft.value.formula.steps.length} 步（大纲与文稿按它的结构写）</span>
              <button type="button" className="link-button" disabled={blocked} onClick={()=>{const prev=draft.value.formula;draft.change({formula:null});toast('已取消套用公式',{variant:'info',duration:6000,action:{label:'撤销',onClick:()=>draft.change({formula:prev})}});}}>清除</button>
            </div>}

            <button
              type="button"
              className={`more-settings-trigger research-trigger${activePersona?' active':''}`}
              disabled={blocked}
              onClick={()=>setPersonaOpen(true)}
            >
              <span>
                {activePersona
                  ? `博主口吻：${activePersona.name}${activePersona.audience_call?` · 称呼「${activePersona.audience_call}」`:''}`
                  : '🎭 博主口吻 / 人设档案 · 固定个人风格（可选）'}
              </span>
              <ChevronRight size={15}/>
            </button>


            <Ideation state={ideation} title={courseTitle} disabled={blocked} generating={generating}
              context={{topic,notes:draft.value.notes??'',audience:draft.value.audience??'',duration_hint:draft.value.duration_hint??'',teaching_style:style,research:draft.value.research,persona:activePersona,formula:draft.value.formula}}
              onChange={next=>draft.change({ideation:next})} onTitle={title=>draft.change({title})} onGenerate={()=>void onGenerate(true)}/>

            {!ideation.chosen&&<button type="button" className="link-skip" disabled={!courseTitle||blocked} onClick={()=>void onGenerate(false)}>
              {generating?<><Spinner size={12} className="icon-spin"/> AI 正在写文稿…</>:'跳过，直接生成文稿 →'}
            </button>}
          </div>

          {/* 右栏：沉浸式讲稿编辑 */}
          <div className="studio-editor-pane">
            <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:'8px',flexWrap:'wrap'}}>
              <h3 style={{margin:0,display:'flex',alignItems:'center',gap:'6px'}}>
                2. 文稿（可编辑） *
              </h3>
              <div className="manuscript-stats">
                {manuscriptFormat==='markdown'&&stats.sections>0&&<span className={`studio-badge${stats.sections>20?' badge-warn':''}`}>{stats.sections} / 20 段</span>}
                {manuscriptFormat==='markdown'&&stats.narrationChars>0&&<span className={`studio-badge${stats.narrationChars>4000?' badge-warn':''}`}>口播 {stats.narrationChars} / 4000 字</span>}
                {stats.estSeconds>0&&<span className="studio-badge">预计约 {formatDuration(stats.estSeconds)}</span>}
                <span className="studio-badge">
                  {stats.totalChars} / {manuscriptFormat==='markdown'?24000:4000} 字符
                </span>
              </div>
            </div>
            {stats.warnings.length>0&&<p className="vw-warning manuscript-warn" role="status">{stats.warnings.join(' · ')}</p>}

            <label>视频标题 *
              <input maxLength={80} value={draft.value.title} onChange={e=>draft.change({title:e.target.value})} placeholder={topic.trim()?`默认用选题「${topic.trim()}」；选定讲法后自动填入`:'选定讲法后自动填入，也可以自己写'}/>
            </label>

            {draft.value.source.trim()&&<div className="manuscript-tools">
              {manuscriptFormat==='markdown'&&parsedSections&&parsedSections.length>0&&<div className="studio-view-switch" role="group" aria-label="文稿编辑视图">
                <button type="button" className={editorMode==='cards'?'active':undefined} onClick={()=>setEditorMode('cards')}>分镜卡片 ({parsedSections.length})</button>
                <button type="button" className={editorMode==='source'?'active':undefined} onClick={()=>setEditorMode('source')}>Markdown 源码</button>
              </div>}
              <span className="tool-group-label">改写</span>
              <button type="button" className="research-mini-btn" disabled={blocked||hooksLoading||polishing} onClick={()=>void onGenerateHooks()}>
                {hooksLoading?<><Spinner size={12} className="icon-spin"/> 生成钩子中…</>:'🪝 开场钩子 3 选 1'}
              </button>
              <button type="button" className="research-mini-btn" disabled={blocked||polishing||hooksLoading} onClick={()=>void onPolishDeAi()}>
                {polishing?<><Spinner size={12} className="icon-spin"/> 去 AI 味润色中…</>:'✨ 一键去 AI 味'}
              </button>
              <span className="tool-group-label">检查</span>
              <button type="button" className="research-mini-btn" title="事实溯源（对照带入的证据）+ 广告法、敏感说法、AI 套话；和配音前的审核门槛是同一套规则" disabled={blocked||contentReviewing||!draft.value.source.trim()} onClick={()=>void onContentReview()}>
                {contentReviewing?'审核中…':'🔎 内容审核（免费）'}
              </button>
              <button type="button" className={`research-mini-btn${auditWarnCount>0?' audit-btn-warn':''}`} title="结构、节奏与口语化打分（本机计算），可让 AI 按建议改写" disabled={blocked} onClick={()=>setCritiqueOpen(true)}>
                🩺 文稿体检 ({audit.score}分{auditWarnCount>0?` · ${auditWarnCount}预警`:''})
              </button>
              <button type="button" className="link-button tool-more" disabled={blocked} title="用一篇文章或笔记重新生成文稿（会替换当前文稿，可撤销）" onClick={()=>setArticleOpen(true)}>长文转脚本</button>
            </div>}

            {evidence.length>0&&draft.value.source.trim()&&<details className="evidence-pack">
              <summary>证据包（{evidence.length} 条）· 用到事实的段落在卡片里点 E1、E2… 标注依据，审核按它溯源</summary>
              <ol>{evidence.map(e=><li key={e.id}><b>{e.id}</b> {e.text}</li>)}</ol>
            </details>}
            {editorMode==='cards'&&manuscriptFormat==='markdown'&&parsedSections&&parsedSections.length>0?(
              <StoryboardEditor
                sections={parsedSections}
                claims={contentReview?.claims}
                claimsStale={!!contentReview&&reviewedSource!==draft.value.source}
                evidence={evidence}
                focus={focusSection}
                disabled={blocked}
                rewritingId={rewritingId}
                onChangeSource={next=>draft.change({source:next})}
                onRewriteSection={(id,ins)=>void onRewriteSection(id,ins)}
              />
            ):(
              <textarea
                required
                maxLength={manuscriptFormat==='markdown'?24000:4000}
                rows={18}
                style={{lineHeight:1.7,fontSize:'14px',resize:'vertical',minHeight:'360px'}}
                value={draft.value.source}
                onChange={e=>draft.change({source:e.target.value})}
                placeholder={manuscriptFormat==='markdown'?'## [s1] 段落标题\n\n### 口播\n这里填写纯文本口播。\n\n### 画面素材\n补充命令、代码或流程标签，无额外素材填“无”。\n\n### 画面意图\n引用口播短句安排素材出现；不写秒数。':'编写纯文本口播，或在左侧构思后生成。'}
              />
            )}

            <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',gap:'10px',marginTop:'4px'}}>
              <p className="hint" style={{margin:0}}>
                确认文稿后创建视频免费；Markdown 全文最多24000字符、20段，口播合计最多4000字符。进入工作台后整理章节、配音并由 Agent 生成画面。
              </p>
              <button type="submit" className="primary-link" style={{background:'var(--accent)',color:'#0b0f17',fontWeight:600,padding:'10px 20px'}} disabled={!courseTitle||!draft.value.source.trim()||blocked}>
                {busy ? <Spinner size={14} className="icon-spin"/> : <Sparkles size={14}/>} {createButtonLabel(busy)}
              </button>
            </div>
          </div>
        </div>
      </fieldset>
    </form>

    <SettingsModal open={settingsOpen} onClose={()=>setSettingsOpen(false)} blocked={blocked} value={draft.value} change={draft.change} themes={themes}
      themeId={themeId} suggested={suggested} suggestion={suggestion} manuscriptFormat={manuscriptFormat}/>
    <HooksModal open={hooksOpen} onClose={()=>setHooksOpen(false)} loading={hooksLoading} hooks={hooksList} onApply={applyHook}/>


    <PersonaModal
      open={personaOpen}
      personas={personas}
      activeId={activePersonaId}
      onClose={()=>setPersonaOpen(false)}
      onSelect={id=>{setActivePersonaId(id);saveActivePersonaId(id,userId);}}
      onSaveList={next=>{setPersonas(next);savePersonas(next,userId);}}
    />

    <Modal open={contentReviewOpen&&!!contentReview} onClose={()=>setContentReviewOpen(false)} title="内容审核（预审）" maxWidth="760px"
      footer={<button type="button" className="btn-modal-confirm primary" onClick={()=>setContentReviewOpen(false)}>关闭</button>}>
      <p className="hint" style={{marginTop:0}}>{draft.value.research?'按带入的资料（证据包）溯源口播里的断言。创建课程后会保存证据包，配音前需要通过审核。':'当前没有带入资料，带数字或「研究显示」的断言都无法溯源。'}</p>
      {contentReview&&<ReviewReport result={contentReview} evidence={contentReview.evidence??[]} dismissed={reviewDismissed}
        onDismiss={(item,dismissed)=>setReviewDismissed(d=>{const next={...d};if(dismissed)next[item.id]=true;else delete next[item.id];return next;})}
        onFix={item=>{
          const jump=()=>{if(manuscriptFormat==='markdown'&&parsedSections?.length){setEditorMode('cards');setFocusSection({id:item.section_id,at:Date.now()});}setContentReviewOpen(false);};
          if(item.kind!=='long_sentence'){jump();return;}
          const prev=draft.value.source,next=changeUnit(prev,manuscriptFormat,item.section_id,splitLongSentences);
          if(next===null||next===prev){toast('这一段没有可以断开的逗号，请直接改写',{variant:'info'});jump();return;}
          draft.change({source:next});jump();
          toast(`已把${item.section}的长句断开`,{variant:'success',duration:6000,action:{label:'撤销',onClick:()=>draft.change({source:prev})}});
        }}
        onJump={manuscriptFormat==='markdown'&&parsedSections?.length?(id=>{setEditorMode('cards');setFocusSection({id,at:Date.now()});setContentReviewOpen(false);}):undefined}/>}
    </Modal>

    <CritiqueModal
      open={critiqueOpen}
      title={courseTitle}
      source={draft.value.source}
      format={manuscriptFormat}
      sections={parsedSections}
      audit={audit}
      disabled={blocked||polishing||!!rewritingId}
      onRewriteSection={onRewriteSection}
      onGlobalFix={ins=>onPolishDeAi(ins)}
      onClose={()=>setCritiqueOpen(false)}
    />


    <ArticleConvertModal
      open={articleOpen}
      initialTitle={chosen?.article?.title}
      initialText={articleText}
      teachingStyle={style}
      manuscriptFormat={manuscriptFormat}
      persona={personaPayload}
      disabled={blocked}
      onClose={()=>setArticleOpen(false)}
      onConverted={({title:nextTitle,text})=>{
        const prevSource=draft.value.source;
        const prevTitle=draft.value.title;
        draft.change({source:text,...(nextTitle?{title:nextTitle,topic:draft.value.topic||nextTitle}:{})});
        if(focusPane==='ideate')setFocusPane('split');
        toast('长文已转换为视频分镜脚本',{variant:'success',duration:6000,action:prevSource?{label:'撤销',onClick:()=>draft.change({source:prevSource,title:prevTitle})}:undefined});
      }}
    />
  </main>;
}

/** "：受众 开发者 · 3分钟 · 蓝图" when anything is set, so folded settings stay visible. */
function settingsSummary(v:{audience?:string;duration_hint?:string},theme?:string){
  const parts=[v.audience?.trim()&&`受众 ${v.audience.trim()}`,v.duration_hint?.trim(),theme].filter(Boolean);
  return parts.length?`：${parts.join(' · ')}`:'';
}

