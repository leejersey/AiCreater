'use client';
// 连接你的 Agent: personal tokens for Codex / Antigravity / Claude Code to use this app's MCP tools from a terminal or IDE.
import {useEffect,useState} from 'react';
import {request} from '../../lib/editor';
import {connectCommands,type ConnectInfo} from '../../lib/agent-connect';
import {useConfirm} from '../ConfirmContext';
import {useToast} from '../ToastContext';

type Token={id:string;name:string;paid:boolean;created_at:string;last_used_at:string|null};

export function AgentTokens(){
  const confirm=useConfirm(),toast=useToast();
  const [tokens,setTokens]=useState<Token[]|null>(null),[info,setInfo]=useState<ConnectInfo|null>(null),[error,setError]=useState('');
  const [name,setName]=useState('Codex'),[paid,setPaid]=useState(false),[made,setMade]=useState<string|null>(null),[busy,setBusy]=useState(false);
  const load=()=>request<{tokens:Token[]}>('/api/tokens').then(r=>setTokens(r.tokens)).catch(e=>setError(e instanceof Error?e.message:'读取失败'));
  useEffect(()=>{void load();request<ConnectInfo>('/api/agent/connect').then(setInfo).catch(()=>{});},[]);
  async function create(){
    setBusy(true);setError('');
    try{const r=await request<{token:string}>('/api/tokens',{name:name.trim(),paid});setMade(r.token);void load();}
    catch(e){setError(e instanceof Error?e.message:'创建失败');}finally{setBusy(false);}
  }
  async function revoke(t:Token){
    if(!await confirm({title:`吊销「${t.name}」`,message:'用这个令牌连接的 Agent 会立刻失去访问权限。',confirmText:'吊销',variant:'danger'}))return;
    try{await request('/api/tokens/'+t.id+'/revoke',{});toast('已吊销',{variant:'info'});void load();}catch(e){toast(e instanceof Error?e.message:'吊销失败',{variant:'error'});}
  }
  const copy=(text:string)=>void navigator.clipboard.writeText(text).then(()=>toast('已复制',{variant:'success',duration:1500}));
  return <section className="settings-card" aria-labelledby="agent-tokens-title">
    <h2 id="agent-tokens-title" className="settings-card-title">连接你的 Agent</h2>
    <p className="hint">在终端或 IDE 里的 Codex、Antigravity、Claude Code 用这里的令牌连接本项目的 MCP 工具：写文稿、套模版、出画面、导出。令牌能读写你的所有视频项目，但<strong>不能直接花钱</strong>：配音这类付费操作会在网页上等你确认。</p>
    {error&&<p role="alert" className="error">{error}</p>}
    <div className="agent-token-form">
      <label>名称<input value={name} maxLength={40} onChange={e=>setName(e.target.value)}/></label>
      <label className="lf-check"><input type="checkbox" checked={paid} onChange={e=>setPaid(e.target.checked)}/>允许它自己确认付费操作（客户端每次调用前会先问你）</label>
      <button type="button" className="primary" disabled={busy||!name.trim()} onClick={()=>void create()}>创建令牌</button>
    </div>
    {made&&<div className="agent-token-made" role="status">
      <p><strong>令牌只显示这一次</strong>，请现在复制。在终端运行下面任一条命令完成连接：</p>
      <code className="agent-token-value">{made}</code> <button type="button" className="link-button" onClick={()=>copy(made)}>复制令牌</button>
      {info&&connectCommands(info,made).map(c=><div key={c.client} className="agent-token-cmd"><b>{c.client}</b>
        <pre>{c.command}</pre><button type="button" className="link-button" onClick={()=>copy(c.command)}>复制命令</button></div>)}
      <button type="button" className="link-button" onClick={()=>setMade(null)}>我已保存，收起</button>
    </div>}
    {tokens&&!!tokens.length&&<ul className="agent-token-list">{tokens.map(t=><li key={t.id}>
      <b>{t.name}</b>{t.paid&&<span className="review-kind">可确认付费</span>}
      <span className="hint">创建于 {new Date(t.created_at).toLocaleDateString('zh-CN')} · {t.last_used_at?`最近使用 ${new Date(t.last_used_at).toLocaleString('zh-CN',{hour12:false})}`:'还没用过'}</span>
      <button type="button" className="link-button" onClick={()=>void revoke(t)}>吊销</button></li>)}</ul>}
  </section>;
}
