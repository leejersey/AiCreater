'use client';
// The left panel: a conversation with a local agent (Codex or Antigravity) that makes the video through this app's MCP
// tools. Events stream from the server and are merged into messages, thinking, tool cards and permission questions;
// paid work the agent asked for waits here for the person's confirmation.
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {request} from '../../lib/editor';
import {AGENT_NAMES,buildItems,groupAgentModels,resolveActiveModel,toolLabel,usageText,type AgentEvent,type AgentSession,type Availability,type ChatItem} from '../../lib/agent-events';
import {AgentModelPicker,type AgentKind} from './AgentModelPicker';
import {ChatMarkdown} from './ChatMarkdown';
import {AgentConfirmations,type AgentConfirmation} from '../workbench/AgentConfirmations';
import type {ConfirmOptions} from '../ConfirmContext';

type Choice={agent:AgentKind;models:{codex:string|null;agy:string|null}};
const CHOICE='aicreater.agentChoice';
const DRAFT_KEY=(pid:string)=>`aicreater.chatDraft.${pid}`;
const LAST_SESSION_KEY=(pid:string)=>`aicreater.lastSession.${pid}`;
const DEFAULT_CHOICE:Choice={agent:'codex',models:{codex:null,agy:null}};
function readChoice():Choice{
  try{
    const v=JSON.parse(localStorage.getItem(CHOICE)??'null');
    if(v&&(v.agent==='codex'||v.agent==='agy')){
      if(v.models&&typeof v.models==='object'){
        return {agent:v.agent,models:{codex:typeof v.models.codex==='string'?v.models.codex:null,agy:typeof v.models.agy==='string'?v.models.agy:null}};
      }
      const m=typeof v.model==='string'?v.model:null;
      return {agent:v.agent,models:{codex:v.agent==='codex'?m:null,agy:v.agent==='agy'?m:null}};
    }
  }catch{}
  return DEFAULT_CHOICE;
}
function formatSessionTime(iso?:string){
  if(!iso)return '';
  try{
    const d=new Date(iso);
    return `${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
  }catch{return '';}
}

function isCollapsibleStep(item:ChatItem):boolean{
  if(item.type==='thinking')return true;
  if(item.type==='tool'){
    const s=item.tool.status;
    return s!=='running'&&s!=='failed'&&!item.tool.error;
  }
  return false;
}

type RenderEntry={kind:'single';item:ChatItem}|{kind:'group';key:string;items:ChatItem[]};

function groupRenderItems(items:ChatItem[]):RenderEntry[]{
  const out:RenderEntry[]=[];
  let buf:ChatItem[]=[];
  const flush=()=>{
    if(!buf.length)return;
    if(buf.length>=3){
      out.push({kind:'group',key:`grp:${buf[0].key}`,items:buf});
    }else{
      for(const it of buf)out.push({kind:'single',item:it});
    }
    buf=[];
  };
  for(const item of items){
    if(isCollapsibleStep(item))buf.push(item);
    else{flush();out.push({kind:'single',item});}
  }
  flush();
  return out;
}

function Item({item,onAnswer,disabled}:{item:ChatItem;onAnswer:(id:string,option:string|null)=>void;disabled:boolean}){
  if(item.type==='user')return <div className="chat-user">{item.text}</div>;
  if(item.type==='assistant')return <div className="chat-assistant"><ChatMarkdown text={item.text}/></div>;
  if(item.type==='thinking')return <details className="chat-thinking"><summary><span className="chat-step-chevron" aria-hidden="true">▸</span><span>思考过程</span></summary><p>{item.text}</p></details>;
  if(item.type==='notice')return <p className="chat-notice">{item.text}</p>;
  if(item.type==='error')return <p className="chat-error" role="alert">{item.text}</p>;
  if(item.type==='done')return <p className="chat-done">本轮结束{usageText(item.usage)?` · ${usageText(item.usage)}`:''}</p>;
  if(item.type==='permission'){
    const hasReject=item.options.some(o=>o.kind.startsWith('reject'));
    return <div className="chat-permission" role="alert">
      <b>Agent 请求权限：</b>{item.title}
      {item.answered?<span className="hint"> · {item.expired?'已中断':item.answer?'已允许':'已拒绝'}</span>
        :<div className="vw-toolbar">{item.options.map(o=><button key={o.id} type="button" disabled={disabled} className={o.kind.startsWith('allow')?'primary':undefined} onClick={()=>onAnswer(item.id,o.id)}>{o.name}</button>)}
          {!hasReject&&<button type="button" disabled={disabled} onClick={()=>onAnswer(item.id,null)}>拒绝</button>}</div>}
    </div>;
  }
  const t=item.tool,running=t.status==='running',interrupted=t.status==='interrupted';
  return <details className={`chat-tool chat-tool-${running?'running':interrupted?'interrupted':t.status==='failed'||t.error?'failed':'done'}`}>
    <summary><span className="chat-tool-dot" aria-hidden="true"/><span className="chat-tool-name">{toolLabel(t)}</span><span className="chat-tool-state">{running?'进行中':interrupted?'已中断':t.error?'失败':'完成'}</span></summary>
    {t.args!=null&&<pre>{typeof t.args==='string'?t.args:JSON.stringify(t.args,null,1).slice(0,2000)}</pre>}
    {(t.error||t.result)&&<pre className={t.error?'chat-tool-error':undefined}>{(t.error||t.result).slice(0,3000)}</pre>}
  </details>;
}

export type AgentFocusEvent={chapterIndex:number;label:string;at:number};

const MUTATING_TOOLS:Record<string,string>={
  set_chapter_layout:'已更新版式',
  edit_chapter:'已修改口播',
  render_chapter:'已触发画面渲染',
  edit_scene_text:'已修改画面文字',
  set_chapter_timing:'已调整节奏',
  check_scene:'已检查定制画面',
  set_overlays:'已更新叠加轨',
  write_script:'已更新分镜稿',
  apply_template:'已套用模版',
  set_theme:'已切换主题',
};

function extractAgentFocus(fresh:AgentEvent[]):AgentFocusEvent|null{
  for(let i=fresh.length-1;i>=0;i--){
    const ev=fresh[i];
    if(ev.kind!=='tool'||ev.payload.status==='running'||ev.payload.error)continue;
    const name=String(ev.payload.name??'');
    const args=(ev.payload.args&&typeof ev.payload.args==='object'?ev.payload.args:{}) as Record<string,unknown>;
    const rawChapter=typeof args.chapter==='number'?args.chapter:typeof args.chapter==='string'?Number(args.chapter):NaN;
    const pathCandidates=[args.path,args.file_path,args.file,args.target_file,args.Path].filter((v):v is string=>typeof v==='string');
    const sceneMatch=pathCandidates.map(p=>p.match(/scenes\/chapter[-_](\d+)/i)).find(Boolean);
    if(ev.payload.server==='aicreater'&&name in MUTATING_TOOLS){
      const chapterNum=Number.isFinite(rawChapter)&&rawChapter>=1?Math.floor(rawChapter):sceneMatch?Number(sceneMatch[1]):1;
      const prefix=Number.isFinite(rawChapter)&&rawChapter>=1||sceneMatch?`第 ${chapterNum} 章`:'项目';
      return {chapterIndex:Math.max(0,chapterNum-1),label:`Agent ${MUTATING_TOOLS[name]}（${prefix}）`,at:Date.now()};
    }
    if(sceneMatch){
      const chapterNum=Number(sceneMatch[1]);
      if(Number.isFinite(chapterNum)&&chapterNum>=1){
        return {chapterIndex:chapterNum-1,label:`Agent 已更新定制画面（第 ${chapterNum} 章）`,at:Date.now()};
      }
    }
  }
  return null;
}

export function ChatPanel({projectId,chapters,confirmations,act,confirm,onChanged,onAgentFocus,initialAsk,inject}:{projectId:string;chapters:string[];
  confirmations:AgentConfirmation[];act:(fn:()=>Promise<unknown>)=>Promise<void>;confirm:(o:ConfirmOptions)=>Promise<boolean>;onChanged:()=>void;
  onAgentFocus?:(focus:AgentFocusEvent)=>void;initialAsk?:string|null;inject?:{text:string;at:number}|null}){
  const [available,setAvailable]=useState<Availability|null>(null);
  const [availLoading,setAvailLoading]=useState(true);
  const [choice,setChoice]=useState<Choice>(DEFAULT_CHOICE);
  const [pickerOpen,setPickerOpen]=useState(false);
  const [historyOpen,setHistoryOpen]=useState(false);
  const [memoryOpen,setMemoryOpen]=useState(false);
  const [memoryText,setMemoryText]=useState('');
  const [memoryContext,setMemoryContext]=useState('');
  const [memorySaved,setMemorySaved]=useState(false);
  const [memoryBusy,setMemoryBusy]=useState(false);
  const [sessions,setSessions]=useState<AgentSession[]>([]);
  const [session,setSession]=useState<AgentSession|null>(null),[loaded,setLoaded]=useState(false);
  const [events,setEvents]=useState<AgentEvent[]>([]);
  const [text,setText]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [skills,setSkills]=useState<{name:string;path:string;mine:boolean}[]>([]),[popup,setPopup]=useState<''|'skill'|'chapter'>('');
  const lastSeq=useRef(0),list=useRef<HTMLDivElement>(null),asked=useRef(false),input=useRef<HTMLTextAreaElement>(null),historyRef=useRef<HTMLDivElement>(null);
  const loadAvailable=useCallback((refresh=false)=>{
    setAvailLoading(true);
    request<Availability>(`/api/agent/available${refresh?'?refresh=1':''}`).then(setAvailable).catch(()=>{}).finally(()=>setAvailLoading(false));
  },[]);
  const loadMemory=useCallback(()=>{
    request<{markdown:string;context?:string}>(`/api/projects/${projectId}/agent/memory`).then(r=>{
      setMemoryText(r.markdown??'');setMemoryContext(r.context??'');setMemorySaved(Boolean(r.markdown?.trim()));
    }).catch(()=>{});
  },[projectId]);
  const syncChoiceToSession=useCallback((s:AgentSession)=>{
    setChoice(prev=>{
      const next:Choice={agent:s.agent,models:{...prev.models,[s.agent]:s.model??prev.models[s.agent]}};
      try{localStorage.setItem(CHOICE,JSON.stringify(next));}catch{}
      return next;
    });
  },[]);
  const upsertSession=useCallback((s:AgentSession)=>{
    setSessions(prev=>[s,...prev.filter(x=>x.id!==s.id)]);
    try{localStorage.setItem(LAST_SESSION_KEY(projectId),s.id);}catch{}
  },[projectId]);
  const setDraft=useCallback((next:string|((prev:string)=>string))=>{
    setText(prev=>{
      const val=typeof next==='function'?next(prev):next;
      try{
        if(val)localStorage.setItem(DRAFT_KEY(projectId),val);
        else localStorage.removeItem(DRAFT_KEY(projectId));
      }catch{}
      return val;
    });
  },[projectId]);
  useEffect(()=>{if(inject){setDraft(inject.text);input.current?.focus();}},[inject?.at]);
  useEffect(()=>{
    setChoice(readChoice());loadAvailable(false);loadMemory();
    try{setText(localStorage.getItem(DRAFT_KEY(projectId))??'');}catch{setText('');}
    request<{skills:typeof skills}>(`/api/projects/${projectId}/agent/skills`).then(r=>setSkills(r.skills)).catch(()=>{});
  },[projectId,loadAvailable,loadMemory]);
  useEffect(()=>{
    let cancelled=false;
    setLoaded(false);setHistoryOpen(false);
    request<{sessions:AgentSession[]}>(`/api/projects/${projectId}/agent/sessions`).then(r=>{
      if(cancelled)return;
      const all=r.sessions??[];
      setSessions(all);
      let savedId:string|null=null;
      try{savedId=localStorage.getItem(LAST_SESSION_KEY(projectId));}catch{}
      const chosen=(savedId?all.find(s=>s.id===savedId):null)??all[0]??null;
      setSession(chosen);
      if(chosen)syncChoiceToSession(chosen);
      setLoaded(true);
    }).catch(()=>{if(!cancelled)setLoaded(true);});
    return()=>{cancelled=true;};
  },[projectId,syncChoiceToSession]);
  useEffect(()=>{
    if(!historyOpen)return;
    const onDown=(e:MouseEvent)=>{
      if(historyRef.current&&!historyRef.current.contains(e.target as Node))setHistoryOpen(false);
    };
    const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')setHistoryOpen(false);};
    document.addEventListener('mousedown',onDown);document.addEventListener('keydown',onKey);
    return()=>{document.removeEventListener('mousedown',onDown);document.removeEventListener('keydown',onKey);};
  },[historyOpen]);
  // Load full saved history first via HTTP JSON (paged past 500 events), then subscribe to live SSE deltas only.
  // Falls back cleanly to SSE from after=0 if a test/proxy route serves SSE directly.
  useEffect(()=>{
    if(!session)return;
    const sid=session.id;
    let cancelled=false,source:EventSource|null=null,changed:ReturnType<typeof setTimeout>|undefined;
    lastSeq.current=0;setEvents([]);

    const connectStream=(after:number)=>{
      if(cancelled)return;
      source=new EventSource(`/api/agent/sessions/${sid}/events?after=${after}`);
      source.addEventListener('events',e=>{
        const fresh=(JSON.parse((e as MessageEvent).data) as AgentEvent[]).filter(ev=>ev.seq>lastSeq.current);
        if(!fresh.length)return;
        lastSeq.current=fresh[fresh.length-1].seq;
        setEvents(prev=>[...prev,...fresh]);
        // A tool of ours (or a workspace scene edit) finished: refresh the right side and focus the edited chapter.
        const focus=extractAgentFocus(fresh);
        if(focus||fresh.some(ev=>ev.kind==='tool'&&ev.payload.server==='aicreater'&&ev.payload.status!=='running'||ev.kind==='done')){
          clearTimeout(changed);changed=setTimeout(()=>{onChanged();loadMemory();if(focus)onAgentFocus?.(focus);},400);
        }
      });
      source.addEventListener('session',e=>{
        const updated=JSON.parse((e as MessageEvent).data) as AgentSession;
        setSession(updated);
        setSessions(prev=>prev.map(x=>x.id===updated.id?updated:x));
      });
    };

    (async()=>{
      let cursor=0;
      const all:AgentEvent[]=[];
      let latestSession:AgentSession|null=null;
      try{
        for(let i=0;i<20;i++){
          const res=await fetch(`/api/agent/sessions/${sid}/events?after=${cursor}&stream=false`,{credentials:'same-origin'});
          if(cancelled)return;
          const ct=res.headers.get('content-type')??'';
          if(!res.ok||!ct.includes('application/json'))throw new Error('fallback-sse');
          const page=await res.json() as {session:AgentSession;events:AgentEvent[]};
          latestSession=page.session;
          if(page.events?.length){
            all.push(...page.events);
            cursor=page.events[page.events.length-1].seq;
          }
          if(!page.events||page.events.length<500)break;
        }
        if(cancelled)return;
        lastSeq.current=cursor;
        setEvents(all);
        if(latestSession){
          setSession(latestSession);
          setSessions(prev=>prev.map(x=>x.id===latestSession!.id?latestSession!:x));
        }
        connectStream(cursor);
      }catch{
        if(!cancelled)connectStream(0);
      }
    })();

    return()=>{cancelled=true;source?.close();clearTimeout(changed);};
  },[session?.id]);
  const items=useMemo(()=>buildItems(events),[events]);
  const renderEntries=useMemo(()=>groupRenderItems(items),[items]);
  useEffect(()=>{list.current?.scrollTo({top:list.current.scrollHeight});},[items.length,events.length]);
  const running=session?.state==='running';
  const selectedModel=choice.models[choice.agent];
  const status=available?.[choice.agent];
  const groups=useMemo(()=>groupAgentModels(choice.agent,status?.models,status?.default_effort),[choice.agent,status?.models,status?.default_effort]);
  const activeResolved=useMemo(()=>resolveActiveModel(groups,selectedModel,status?.default_model),[groups,selectedModel,status?.default_model]);
  const effectiveModel=selectedModel??activeResolved.variant?.id??null;

  const send=useCallback(async(message:string)=>{
    const body=message.trim();if(!body)return;
    setBusy(true);setError('');setPickerOpen(false);setPopup('');
    try{
      let current=session;
      const model=effectiveModel;
      if(!current||current.agent!==choice.agent||(current.model??null)!==(model??null)){
        current=await request<AgentSession>(`/api/projects/${projectId}/agent/sessions`,{agent:choice.agent,...(model?{model}:{})});
        setSession(current);
        upsertSession(current);
      }
      await request(`/api/agent/sessions/${current.id}/messages`,{text:body});
      const active={...current,state:'running' as const,updated_at:new Date().toISOString()};
      setSession(active);upsertSession(active);setDraft('');
    }catch(e){setError(e instanceof Error?e.message:'发送失败');}
    finally{setBusy(false);}
  },[session,choice.agent,effectiveModel,projectId,upsertSession,setDraft]);
  // A video started from the home page with one sentence: that sentence is the first message.
  useEffect(()=>{if(initialAsk&&loaded&&!session&&!asked.current&&available){asked.current=true;void send(initialAsk);}},[initialAsk,loaded,session,available,send]);

  const triggerName=activeResolved.group?.name??(availLoading?'加载模型…':AGENT_NAMES[choice.agent]);
  const triggerTier=activeResolved.variant?.label??'';
  const activeSummary=triggerTier?`${triggerName} ${triggerTier}`:triggerName;

  const pick=(next:Choice)=>{setChoice(next);localStorage.setItem(CHOICE,JSON.stringify(next));};
  const pickAgent=(agent:AgentKind)=>{pick({...choice,agent});};
  const pickModel=(model:string|null)=>{pick({...choice,models:{...choice.models,[choice.agent]:model}});};
  const insert=(value:string)=>{setDraft(t=>t.replace(/[/@][^\s]*$/,'')+value);setPopup('');input.current?.focus();};
  const openTrigger=(kind:'skill'|'chapter')=>{
    setPickerOpen(false);
    setPopup(p=>p===kind?'':kind);
    input.current?.focus();
  };
  const query=(text.match(/[/@]([^\s]*)$/)?.[1]??'').toLowerCase();
  const canSend=!busy&&!!text.trim()&&(!status||status.signed_in);
  const selectHistory=(s:AgentSession)=>{
    if(running||busy)return;
    setSession(s);setHistoryOpen(false);setError('');
    syncChoiceToSession(s);
    try{localStorage.setItem(LAST_SESSION_KEY(projectId),s.id);}catch{}
  };
  const saveMemory=async()=>{
    setMemoryBusy(true);setError('');
    try{
      const saved=await request<{markdown:string}>(`/api/projects/${projectId}/agent/memory`,{markdown:memoryText},'PUT');
      setMemoryText(saved.markdown??'');setMemorySaved(Boolean(saved.markdown?.trim()));setMemoryOpen(false);
    }catch(e){setError(e instanceof Error?e.message:'保存记忆失败');}
    finally{setMemoryBusy(false);}
  };
  return <section className="chat-panel" aria-label="Agent 对话">
    <div className="chat-head">
      <div className="chat-head-history" ref={historyRef}>
        <button type="button" className={`chat-head-title${sessions.length?' clickable':''}`} disabled={running||!sessions.length}
          aria-haspopup="listbox" aria-expanded={historyOpen} title={sessions.length?'切换历史对话':undefined}
          onClick={()=>setHistoryOpen(o=>!o)}>
          <span className={`chat-status-dot${running?' running':status&&!status.signed_in?' warn':''}`} aria-hidden="true"/>
          <span className="chat-title-text">{session?.title||'AI 助手'}</span>
          {sessions.length>0&&<span className="chat-history-count">{sessions.length}</span>}
          {sessions.length>0&&<svg className="chat-history-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>}
        </button>
        {historyOpen&&<div className="chat-history-popover" role="listbox" aria-label="历史对话">
          <div className="chat-history-head">最近对话（已自动保存上下文）</div>
          <div className="chat-history-list">
            {sessions.map(s=><button key={s.id} type="button" role="option" aria-selected={session?.id===s.id}
              className={`chat-history-item${session?.id===s.id?' is-selected':''}`} onClick={()=>selectHistory(s)}>
              <span className="chat-history-title">{s.title||'未命名对话'}</span>
              <span className="chat-history-meta">{AGENT_NAMES[s.agent]}{s.model?` · ${s.model}`:''} · {formatSessionTime(s.updated_at??s.created_at)}</span>
            </button>)}
          </div>
        </div>}
      </div>
      <div className="chat-head-actions">
        <button type="button" className={`chat-mem-btn${memoryOpen?' is-selected':''}`} title="查看或编辑本项目长期记忆（MEMORY.md）"
          onClick={()=>{setHistoryOpen(false);setMemoryOpen(o=>{if(!o)loadMemory();return !o;});}}>
          <span className={`chat-mem-dot${memorySaved?' active':''}`} aria-hidden="true"/>
          记忆
        </button>
        <button type="button" className="chat-new-btn" disabled={running||busy} onClick={()=>{setSession(null);setEvents([]);setError('');try{localStorage.removeItem(LAST_SESSION_KEY(projectId));}catch{}}}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          新对话
        </button>
      </div>
    </div>
    {memoryOpen&&<div className="chat-memory-drawer" role="region" aria-label="项目记忆">
      <div className="chat-memory-head">
        <span>项目记忆（MEMORY.md · 换模型/新对话自动带入）</span>
        <button type="button" className="chat-memory-close" onClick={()=>setMemoryOpen(false)} aria-label="关闭记忆面板">×</button>
      </div>
      <textarea className="chat-memory-input" rows={5} value={memoryText} onChange={e=>setMemoryText(e.target.value)}
        placeholder="记录本项目的受众、风格、视觉要求、已敲定方案……例如：&#10;- 风格：克制硬核、少废话&#10;- 画面：核心概念章定制动画，其余用内置版式"/>
      <div className="chat-memory-foot">
        <span className="hint">{memoryContext?'已自动沉淀最近对话上下文':'暂无对话上下文'}</span>
        <button type="button" className="chat-memory-save" disabled={memoryBusy} onClick={()=>void saveMemory()}>{memoryBusy?'保存中…':'保存记忆'}</button>
      </div>
      {memoryContext&&<details className="chat-memory-context"><summary>查看自动保存的最近对话上下文</summary><pre>{memoryContext}</pre></details>}
    </div>}
    {status&&!status.signed_in&&<p className="chat-banner-warn" role="status">{AGENT_NAMES[choice.agent]} {status.installed?'尚未登录':'尚未安装'} · {status.login_hint}</p>}
    <div className="chat-list" ref={list}>
      {!items.length&&<div className="chat-empty">
        <p className="chat-empty-lead">告诉 Agent 你想做什么视频，比如：</p>
        <div className="chat-suggestions">
          {['做一个 2 分钟的视频，讲为什么 AI 写代码会半途而废，用「三个误区」的结构','把第 3 章换成流程图，突出「检查」这一步','看看今天 GitHub 上 AI 相关的热门项目，挑一个适合做视频的'].map(s=>
            <button key={s} type="button" className="chat-suggestion" onClick={()=>{setDraft(s);input.current?.focus();}}>
              <span>{s}</span>
              <span className="chat-suggestion-arrow" aria-hidden="true">→</span>
            </button>)}
        </div>
        <p className="chat-empty-note">当前使用本机 {AGENT_NAMES[choice.agent]} · {activeSummary}，配音等付费操作会先在这里请你确认。</p>
      </div>}
      {renderEntries.map(entry=>{
        const answer=async(id:string,option:string|null)=>{
          setError('');
          try{await request(`/api/agent/sessions/${session!.id}/permissions/${id}`,{option_id:option});}
          catch(e){setError(e instanceof Error?e.message:'权限回复失败');}
        };
        if(entry.kind==='single')return <Item key={entry.item.key} item={entry.item} disabled={busy} onAnswer={answer}/>;
        const toolCount=entry.items.filter(x=>x.type==='tool').length;
        const summaryLabel=toolCount>0?`已完成 ${toolCount} 个操作${entry.items.length>toolCount?'与思考':''}`:`已完成 ${entry.items.length} 段思考`;
        return <details key={entry.key} className="chat-step-group">
          <summary><span className="chat-tool-dot chat-step-done-dot" aria-hidden="true"/><span>{summaryLabel}</span><span className="chat-step-chevron" aria-hidden="true">▸</span></summary>
          <div className="chat-step-group-body">
            {entry.items.map(it=><Item key={it.key} item={it} disabled={busy} onAnswer={answer}/>)}
          </div>
        </details>;
      })}
      {running&&<p className="chat-working" role="status"><span className="chat-tool-dot" aria-hidden="true"/>{AGENT_NAMES[session!.agent]} 正在处理…</p>}
      <AgentConfirmations items={confirmations} disabled={busy} act={act} confirm={confirm}/>
    </div>
    {error&&<p className="chat-error" role="alert">{error}</p>}
    <form className="chat-input" onSubmit={e=>{e.preventDefault();void send(text);}}>
      {popup&&<ul className="chat-popup" role="listbox">
        {popup==='skill'&&skills.filter(s=>!query||s.name.toLowerCase().includes(query)).slice(0,12).map(s=>
          <li key={s.path}><button type="button" onClick={()=>insert(`请参考 skill「${s.path}」。`)}><span>{s.name}{s.mine?'（我的）':''}</span><small>{s.path}</small></button></li>)}
        {popup==='chapter'&&chapters.map((c,i)=><li key={i}><button type="button" onClick={()=>insert(`第 ${i+1} 章`)}><span>第 {i+1} 章</span><small>{c.slice(0,30)}</small></button></li>)}
      </ul>}
      <div className="chat-composer">
        <textarea ref={input} rows={3} value={text} maxLength={8000} placeholder="说说你想要的视频…… 输入 / 引用 skill，@ 引用章节"
          aria-label="给 Agent 的消息"
          onChange={e=>{const v=e.target.value;setDraft(v);const m=v.match(/(^|\s)([/@])[^\s]*$/);setPopup(m?(m[2]==='/'?'skill':'chapter'):'');}}
          onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void send(text);}if(e.key==='Escape'){setPopup('');setPickerOpen(false);}}}/>
        <div className="chat-composer-bar">
          <div className="chat-composer-left">
            <button type="button" className={`chat-chip-btn${popup==='skill'?' is-selected':''}`} title="引用 Skill (/)" onClick={()=>openTrigger('skill')}>/</button>
            {chapters.length>0&&<button type="button" className={`chat-chip-btn${popup==='chapter'?' is-selected':''}`} title="引用章节 (@)" onClick={()=>openTrigger('chapter')}>@</button>}
          </div>
          <div className="chat-composer-right">
            <AgentModelPicker
              agent={choice.agent}
              available={available}
              availLoading={availLoading}
              groups={groups}
              activeGroup={activeResolved.group}
              activeVariant={activeResolved.variant}
              disabled={running}
              open={pickerOpen}
              onOpenChange={next=>{
                if(next){setPopup('');if(!available&&!availLoading)loadAvailable(false);}
                setPickerOpen(next);
              }}
              onPickAgent={pickAgent}
              onPickModel={pickModel}
              onRefresh={()=>loadAvailable(true)}
            />
            {running
              ?<button type="button" className="chat-stop-btn" title="停止" aria-label="停止" onClick={()=>void act(()=>request(`/api/agent/sessions/${session!.id}/stop`,{}))}>
                <svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><rect x="1.5" y="1.5" width="9" height="9" rx="2"/></svg>
              </button>
              :<button type="submit" className="chat-send-btn" title="发送 (Enter)" aria-label="发送" disabled={!canSend}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>
              </button>}
          </div>
        </div>
      </div>
    </form>
  </section>;
}
