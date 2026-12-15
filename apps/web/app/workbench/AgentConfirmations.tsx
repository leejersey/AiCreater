'use client';
// Paid work an agent asked for (through MCP): the person confirms or refuses it here; the agent then runs it once.
import type {ConfirmOptions} from '../ConfirmContext';
import {request} from '../../lib/editor';

export type AgentConfirmation={id:string;action:string;params:{scenes?:{chapter:number}[]};estimate:{maximum_cny:number|null;status:string};created_at:string};

export function describeConfirmation(c:AgentConfirmation):string{
  if(c.action==='voice'){
    const chapters=(c.params.scenes??[]).map(s=>s.chapter);
    return `为第 ${chapters.join('、')} 章配音（火山 TTS，付费${c.estimate.maximum_cny!=null?`，约 ¥${c.estimate.maximum_cny}`:''}）`;
  }
  return c.action;
}

export function AgentConfirmations({items,disabled,act,confirm}:{items:AgentConfirmation[];disabled:boolean;act:(fn:()=>Promise<unknown>)=>Promise<void>;
  confirm:(o:ConfirmOptions)=>Promise<boolean>}){
  if(!items.length)return null;
  return <>{items.map(c=><div key={c.id} className="agent-confirm" role="alert" aria-label="Agent 的付费请求">
    <span><b>Agent 请求：</b>{describeConfirmation(c)}。确认后由 Agent 执行一次，30 分钟内有效。</span>
    <button type="button" className="primary" disabled={disabled} onClick={()=>void act(async()=>{
      if(!await confirm({title:'确认 Agent 的付费请求',message:describeConfirmation(c)+'。',confirmText:'确认',variant:'warning'}))return;
      await request('/api/confirmations/'+c.id+'/approve',{});})}>确认</button>
    <button type="button" disabled={disabled} onClick={()=>void act(()=>request('/api/confirmations/'+c.id+'/reject',{}))}>拒绝</button>
  </div>)}</>;
}
