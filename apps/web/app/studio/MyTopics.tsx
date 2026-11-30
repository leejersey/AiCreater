'use client';
// 我的选题: every chosen topic, the hot items behind it, and the course it became (or a way back to writing it).
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {request} from '../../lib/editor';
import {ORIGIN_LABELS,ago,type ChosenTopic} from '../../lib/hot';

export function MyTopics(){
  const [topics,setTopics]=useState<ChosenTopic[]|null>(null),[error,setError]=useState('');
  useEffect(()=>{request<{topics:ChosenTopic[]}>('/api/studio/chosen').then(r=>setTopics(r.topics)).catch(e=>setError(e instanceof Error?e.message:'读取失败'));},[]);
  if(error)return <p role="alert" className="error">{error}</p>;
  if(!topics)return <p className="hint">正在读取…</p>;
  if(!topics.length)return <p className="hint">还没有定下的选题。在「热点」里发散选题卡后点「定下这个选题」，或用「我已经有选题」。</p>;
  return <ul className="my-topics">{topics.map(t=><li key={t.id}>
    <div className="my-topic-head"><b>{t.title}</b><span className="review-kind">{ORIGIN_LABELS[t.origin]}</span><small className="hint">{ago(t.created_at)}</small></div>
    {t.angle&&<p className="idea-line"><span>角度</span>{t.angle}</p>}
    {!!t.sources.length&&<p className="idea-line"><span>来源</span>{t.sources.map(s=>s.title).slice(0,3).join('；')}{t.sources.length>3?` 等 ${t.sources.length} 条`:''}</p>}
    {t.formula&&<p className="idea-line"><span>公式</span>{t.formula.name}</p>}
    <div className="my-topic-foot">
      {t.project_id?<Link className="primary-link" href={'/courses/'+t.project_id}>继续制作「{t.project_title}」 →</Link>
        :<Link className="primary-link" href={'/courses/new?topic='+t.id}>去写文稿 →</Link>}
    </div>
  </li>)}</ul>;
}
