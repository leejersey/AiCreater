'use client';
// One sentence starts a video: a project is made and opened, and the sentence becomes the agent's first message.
import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import Link from 'next/link';
import {request} from '../lib/editor';
import {Sparkles,Spinner} from './Icons';
import {parseThemes,suggestTheme,type ThemeSummary} from '../lib/themes';
import {ThemeChips} from './ThemeChips';

const ASK='aicreater.firstAsk:';
/** Creates the project and returns its page; the request waits there as the agent's first message (kept in this tab). */
export async function startVideo(idea:string,extra:Record<string,unknown>={},title?:string){
  const text=idea.trim();
  const project=await request<{id:string}>('/api/projects',{title:(title??text).replace(/\s+/g,' ').slice(0,30)||'新视频',source_text:text.slice(0,4000),...extra});
  sessionStorage.setItem(ASK+project.id,text);
  return '/p/'+project.id;
}
/** Queues the agent's first message for a project the page is about to open (kept in this tab). */
export function queueFirstAsk(projectId:string,text:string){sessionStorage.setItem(ASK+projectId,text);}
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

const PROMPTS=[
  {label:'三个误区拆解',text:'做一个 2 分钟的视频，讲为什么 AI 写代码会半途而废，用「三个误区」的结构'},
  {label:'原理流程讲解',text:'做一个 90 秒原理拆解视频，用分步流程图讲清楚 RAG 检索增强为什么会答非所问'},
  {label:'工程实战复盘',text:'挑一个最近高价值的 AI Agent 工程实践，用「反常识结论 + 拆解」结构做成 2 分钟视频'},
];

export function QuickStart(){
  const router=useRouter();
  const [idea,setIdea]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [themes,setThemes]=useState<ThemeSummary[]>([]),[theme,setTheme]=useState('auto');
  useEffect(()=>{let live=true;request<unknown>('/api/themes').then(v=>{if(live)setThemes(parseThemes(v));}).catch(()=>{});return()=>{live=false;};},[]);
  // 自动: a first pick from the sentence (no model call); the agent may still change it to fit the script. A theme the
  // person picks is kept (templates and the agent leave it).
  const auto=themes.length?suggestTheme(themes,'popular',idea):undefined;
  const choice=theme==='auto'?(auto?{theme_id:auto.id}:{}):{theme_id:theme,theme_chosen:true};
  return <form className="quick-start dk-composer" onSubmit={async e=>{e.preventDefault();if(!idea.trim())return;setBusy(true);setError('');
    try{router.push(await startVideo(idea,choice));}catch(err){setError(err instanceof Error?err.message:'创建失败');setBusy(false);}}}>
    <label htmlFor="quick-start-idea" className="dk-sr-only">想做一支什么样的视频？</label>
    <div className="dk-composer-box">
      <div className="quick-start-row dk-composer-input-row">
        <input
          id="quick-start-idea"
          className="dk-composer-input"
          value={idea}
          maxLength={500}
          disabled={busy}
          onChange={e=>setIdea(e.target.value)}
          placeholder="描述你想做的视频主题、时长或结构……例如：做一个 2 分钟视频，用三个误区讲清 RAG"
        />
      </div>
      <div className="dk-composer-bar">
        <div className="dk-composer-presets" aria-label="快捷灵感">
          {PROMPTS.map(p=><button
            key={p.label}
            type="button"
            className="dk-preset-chip"
            disabled={busy}
            onClick={()=>setIdea(p.text)}
          >{p.label}</button>)}
        </div>
        <div className="dk-composer-submit-wrap">
          {idea.length>0&&<span className="dk-composer-count">{idea.length}/500</span>}
          <button type="submit" className="dk-btn-primary dk-composer-submit" disabled={busy||!idea.trim()}>
            {busy?<Spinner size={14} className="icon-spin"/>:<Sparkles size={14}/>}
            <span>{busy?'创建中…':'开始'}</span>
          </button>
        </div>
      </div>
    </div>
    {themes.length>0&&<ThemeChips themes={themes} value={theme} auto={auto} disabled={busy} onChange={setTheme}/>}
    {error&&<p role="alert" className="dk-inline-error">{error}{/登录|unauthorized/i.test(error)&&<> · <Link href="/login">去登录</Link></>}</p>}
  </form>;
}
