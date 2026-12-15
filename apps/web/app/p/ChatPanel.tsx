'use client';
// The left panel: a conversation with a local agent (Codex or Antigravity) that makes the video through this app's MCP
// tools. Events stream from the server and are merged into messages, thinking, tool cards and permission questions;
// paid work the agent asked for waits here for the person's confirmation.
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {request} from '../../lib/editor';
import {AGENT_NAMES,buildItems,toolLabel,usageText,type AgentEvent,type AgentSession,type Availability,type ChatItem} from '../../lib/agent-events';
import {AgentConfirmations,type AgentConfirmation} from '../workbench/AgentConfirmations';
import type {ConfirmOptions} from '../ConfirmContext';

type Choice={agent:'codex'|'agy';model:string|null};
const CHOICE='aicreater.agentChoice';
function readChoice():Choice{
  try{const v=JSON.parse(localStorage.getItem(CHOICE)??'null');if(v&&(v.agent==='codex'||v.agent==='agy'))return {agent:v.agent,model:typeof v.model==='string'?v.model:null};}catch{}
  return {agent:'codex',model:null};
}

function Item({item,onAnswer,disabled}:{item:ChatItem;onAnswer:(id:string,option:string|null)=>void;disabled:boolean}){
  if(item.type==='user')return <div className="chat-user">{item.text}</div>;
  if(item.type==='assistant')return <div className="chat-assistant">{item.text}</div>;
  if(item.type==='thinking')return <details className="chat-thinking"><summary>思考</summary><p>{item.text}</p></details>;
  if(item.type==='notice')return <p className="chat-notice">{item.text}</p>;
  if(item.type==='error')return <p className="chat-error" role="alert">{item.text}</p>;
  if(item.type==='done')return <p className="chat-done">本轮结束{usageText(item.usage)?` · ${usageText(item.usage)}`:''}</p>;
  if(item.type==='permission')return <div className="chat-permission" role="alert">
    <b>Agent 请求权限：</b>{item.title}
    {item.answered?<span className="hint"> · {item.answer?'已允许':'已拒绝'}</span>
      :<div className="vw-toolbar">{item.options.map(o=><button key={o.id} type="button" disabled={disabled} className={o.kind.startsWith('allow')?'primary':undefined} onClick={()=>onAnswer(item.id,o.id)}>{o.name}</button>)}
        <button type="button" disabled={disabled} onClick={()=>onAnswer(item.id,null)}>拒绝</button></div>}
  </div>;
  const t=item.tool,running=t.status==='running';
  return <details className={`chat-tool chat-tool-${running?'running':t.status==='failed'||t.error?'failed':'done'}`}>
    <summary><span className="chat-tool-dot" aria-hidden="true"/>{toolLabel(t)}<span className="hint"> · {running?'进行中':t.error?'失败':'完成'}</span></summary>
    {t.args!=null&&<pre>{typeof t.args==='string'?t.args:JSON.stringify(t.args,null,1).slice(0,2000)}</pre>}
    {(t.error||t.result)&&<pre className={t.error?'chat-tool-error':undefined}>{(t.error||t.result).slice(0,3000)}</pre>}
  </details>;
}

export function ChatPanel({projectId,chapters,confirmations,act,confirm,onChanged,initialAsk,inject}:{projectId:string;chapters:string[];
  confirmations:AgentConfirmation[];act:(fn:()=>Promise<unknown>)=>Promise<void>;confirm:(o:ConfirmOptions)=>Promise<boolean>;onChanged:()=>void;initialAsk?:string|null;
  inject?:{text:string;at:number}|null}){
  const [available,setAvailable]=useState<Availability|null>(null);
  const [choice,setChoice]=useState<Choice>({agent:'codex',model:null});
  const [session,setSession]=useState<AgentSession|null>(null),[loaded,setLoaded]=useState(false);
  const [events,setEvents]=useState<AgentEvent[]>([]);
  const [text,setText]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [skills,setSkills]=useState<{name:string;path:string;mine:boolean}[]>([]),[popup,setPopup]=useState<''|'skill'|'chapter'>('');
  const lastSeq=useRef(0),list=useRef<HTMLDivElement>(null),asked=useRef(false),input=useRef<HTMLTextAreaElement>(null);
  useEffect(()=>{if(inject){setText(inject.text);input.current?.focus();}},[inject?.at]);
  useEffect(()=>{setChoice(readChoice());request<Availability>('/api/agent/available').then(setAvailable).catch(()=>{});
    request<{skills:typeof skills}>(`/api/projects/${projectId}/agent/skills`).then(r=>setSkills(r.skills)).catch(()=>{});},[projectId]);
  useEffect(()=>{request<{sessions:AgentSession[]}>(`/api/projects/${projectId}/agent/sessions`).then(r=>{setSession(r.sessions[0]??null);setLoaded(true);}).catch(()=>setLoaded(true));},[projectId]);
  // The session's stream: replayed from the start, then live. Events are de-duplicated by sequence on reconnects.
  useEffect(()=>{
    if(!session)return;
    lastSeq.current=0;setEvents([]);
    const source=new EventSource(`/api/agent/sessions/${session.id}/events?after=0`);
    let changed:ReturnType<typeof setTimeout>|undefined;
    source.addEventListener('events',e=>{
      const fresh=(JSON.parse((e as MessageEvent).data) as AgentEvent[]).filter(ev=>ev.seq>lastSeq.current);
      if(!fresh.length)return;
      lastSeq.current=fresh[fresh.length-1].seq;
      setEvents(prev=>[...prev,...fresh]);
      // A tool of ours finished: the right side may have changed.
      if(fresh.some(ev=>ev.kind==='tool'&&ev.payload.server==='aicreater'&&ev.payload.status!=='running'||ev.kind==='done')){clearTimeout(changed);changed=setTimeout(onChanged,400);}
    });
    source.addEventListener('session',e=>setSession(JSON.parse((e as MessageEvent).data)));
    return()=>{source.close();clearTimeout(changed);};
  },[session?.id]);
  const items=useMemo(()=>buildItems(events),[events]);
  useEffect(()=>{list.current?.scrollTo({top:list.current.scrollHeight});},[items.length,events.length]);
  const running=session?.state==='running';

  const send=useCallback(async(message:string)=>{
    const body=message.trim();if(!body)return;
    setBusy(true);setError('');
    try{
      let current=session;
      if(!current||current.agent!==choice.agent||(choice.agent==='agy'&&current.model!==choice.model)){
        current=await request<AgentSession>(`/api/projects/${projectId}/agent/sessions`,{agent:choice.agent,...(choice.model?{model:choice.model}:{})});
        setSession(current);
      }
      await request(`/api/agent/sessions/${current.id}/messages`,{text:body});
      setSession({...current,state:'running'});setText('');
    }catch(e){setError(e instanceof Error?e.message:'发送失败');}
    finally{setBusy(false);}
  },[session,choice,projectId]);
  // A video started from the home page with one sentence: that sentence is the first message.
  useEffect(()=>{if(initialAsk&&loaded&&!session&&!asked.current&&available){asked.current=true;void send(initialAsk);}},[initialAsk,loaded,session,available,send]);

  const status=available?.[choice.agent];
  const pick=(next:Choice)=>{setChoice(next);localStorage.setItem(CHOICE,JSON.stringify(next));};
  const insert=(value:string)=>{setText(t=>t.replace(/[/@][^\s]*$/,'')+value);setPopup('');};
  const query=(text.match(/[/@]([^\s]*)$/)?.[1]??'').toLowerCase();
  return <section className="chat-panel" aria-label="Agent 对话">
    <header className="chat-head">
      <div className="chat-agents" role="radiogroup" aria-label="选择 Agent">
        {(['codex','agy'] as const).map(a=><button key={a} type="button" role="radio" aria-checked={choice.agent===a} disabled={running}
          className={choice.agent===a?'active':undefined} onClick={()=>pick({agent:a,model:a===choice.agent?choice.model:null})}>
          {AGENT_NAMES[a]}{available&&!available[a].signed_in&&<span className="chat-warn" title={available[a].login_hint}> · 未就绪</span>}</button>)}
      </div>
      {choice.agent==='agy'&&available?.agy.models&&<select aria-label="模型" value={choice.model??''} disabled={running} onChange={e=>pick({agent:'agy',model:e.target.value||null})}>
        <option value="">默认模型</option>{available.agy.models.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select>}
      <button type="button" className="link-button" disabled={running||busy} onClick={()=>{setSession(null);setEvents([]);}}>新对话</button>
    </header>
    {status&&!status.signed_in&&<p className="chat-error" role="status">{AGENT_NAMES[choice.agent]} {status.installed?'还没有登录':'没有安装'}：{status.login_hint}</p>}
    <div className="chat-list" ref={list}>
      {!items.length&&<div className="chat-empty">
        <p>告诉 Agent 你想做什么视频，比如：</p>
        {['做一个 2 分钟的视频，讲为什么 AI 写代码会半途而废，用「三个误区」的结构','把第 3 章换成流程图，突出「检查」这一步','看看今天 GitHub 上 AI 相关的热门项目，挑一个适合做视频的'].map(s=>
          <button key={s} type="button" className="chat-suggestion" onClick={()=>setText(s)}>{s}</button>)}
        <p className="hint">Agent 用你本机的 {AGENT_NAMES[choice.agent]} 账号，通过本项目的工具写文稿、出画面、导出；配音等付费操作会在这里请你确认。</p>
      </div>}
      {items.map(item=><Item key={item.key} item={item} disabled={busy} onAnswer={(id,option)=>void act(()=>request(`/api/agent/sessions/${session!.id}/permissions/${id}`,{option_id:option}))}/>)}
      {running&&<p className="chat-working" role="status"><span className="chat-tool-dot" aria-hidden="true"/>{AGENT_NAMES[session!.agent]} 正在处理…</p>}
      <AgentConfirmations items={confirmations} disabled={busy} act={act} confirm={confirm}/>
    </div>
    {error&&<p className="chat-error" role="alert">{error}</p>}
    <form className="chat-input" onSubmit={e=>{e.preventDefault();void send(text);}}>
      {popup&&<ul className="chat-popup" role="listbox">
        {popup==='skill'&&skills.filter(s=>!query||s.name.toLowerCase().includes(query)).slice(0,12).map(s=>
          <li key={s.path}><button type="button" onClick={()=>insert(`请参考 skill「${s.path}」。`)}>{s.name}{s.mine?'（我的）':''}<small>{s.path}</small></button></li>)}
        {popup==='chapter'&&chapters.map((c,i)=><li key={i}><button type="button" onClick={()=>insert(`第 ${i+1} 章`)}>第 {i+1} 章<small>{c.slice(0,30)}</small></button></li>)}
      </ul>}
      <textarea ref={input} rows={3} value={text} maxLength={8000} placeholder="说说你想要的视频……  输入 / 引用 skill，@ 引用章节；Enter 发送，Shift+Enter 换行"
        aria-label="给 Agent 的消息"
        onChange={e=>{const v=e.target.value;setText(v);const m=v.match(/(^|\s)([/@])[^\s]*$/);setPopup(m?(m[2]==='/'?'skill':'chapter'):'');}}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void send(text);}if(e.key==='Escape')setPopup('');}}/>
      <div className="chat-actions">
        {running?<button type="button" onClick={()=>void act(()=>request(`/api/agent/sessions/${session!.id}/stop`,{}))}>停止</button>
          :<button type="submit" className="primary" disabled={busy||!text.trim()||(!!status&&!status.signed_in)}>发送</button>}
      </div>
    </form>
  </section>;
}
