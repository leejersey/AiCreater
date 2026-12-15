'use client';
// One sentence starts a video: a project is made and opened, and the sentence becomes the agent's first message.
import {useState} from 'react';
import {useRouter} from 'next/navigation';
import Link from 'next/link';
import {request} from '../lib/editor';
import {Sparkles,Spinner} from './Icons';

const ASK='aicreater.firstAsk:';
/** Creates the project and returns its page; the request waits there as the agent's first message (kept in this tab). */
export async function startVideo(idea:string,extra:Record<string,unknown>={},title?:string){
  const text=idea.trim();
  const project=await request<{id:string}>('/api/projects',{title:(title??text).replace(/\s+/g,' ').slice(0,30)||'新视频',source_text:text.slice(0,4000),...extra});
  sessionStorage.setItem(ASK+project.id,text);
  return '/p/'+project.id;
}
export function takeFirstAsk(projectId:string):string|null{
  const key=ASK+projectId,value=sessionStorage.getItem(key);
  if(value)sessionStorage.removeItem(key);
  return value;
}
/** What the agent is asked for a chosen topic: the topic, angle, ideas, formula, hot items and, for an article, its text. */
export function topicAsk(topic:{title:string;angle?:string;notes?:string;formula?:{name:string}|null;sources?:{title:string}[];article?:{text?:string}|null}):string{
  return [`围绕选题「${topic.title}」做一支视频。`,topic.angle?`角度：${topic.angle}。`:'',topic.notes?`我的想法：${topic.notes}。`:'',
    topic.formula?`按爆款公式「${topic.formula.name}」的结构写。`:'',topic.sources?.length?`参考热点：${topic.sources.map(x=>x.title).join('；')}。`:'',
    topic.article?.text?`\n\n这个选题来自下面这篇文章，请把它改写成视频文稿（不照抄原文）：\n${topic.article.text.slice(0,6000)}`:''].join('');
}

export function QuickStart(){
  const router=useRouter();
  const [idea,setIdea]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  return <form className="quick-start" onSubmit={async e=>{e.preventDefault();if(!idea.trim())return;setBusy(true);setError('');
    try{router.push(await startVideo(idea));}catch(err){setError(err instanceof Error?err.message:'创建失败');setBusy(false);}}}>
    <label htmlFor="quick-start-idea">想做一支什么样的视频？</label>
    <div className="quick-start-row">
      <input id="quick-start-idea" value={idea} maxLength={500} disabled={busy} onChange={e=>setIdea(e.target.value)}
        placeholder="例如：做一个 2 分钟的视频，讲为什么 AI 写代码会半途而废，用「三个误区」的结构"/>
      <button type="submit" className="home-primary-btn" disabled={busy||!idea.trim()}>{busy?<Spinner size={16} className="icon-spin"/>:<Sparkles size={16}/>} 开始</button>
    </div>
    {error&&<p role="alert" className="error">{error}{/登录|unauthorized/i.test(error)&&<> · <Link href="/login">去登录</Link></>}</p>}
    <p className="hint">打开后左边是 Agent（你本机的 Codex 或 Antigravity），右边是视频。也可以先看看 <Link href="/templates">模版</Link> 或 <Link href="/studio">热点</Link>。</p>
  </form>;
}
