'use client';
// 我的选题: every chosen topic, the hot items behind it, and the course it became (or a way back to writing it);
// search, archive (undoable, and its hot items stop showing 「已用过」) and delete.
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {startVideo,topicAsk} from '../QuickStart';
import {request} from '../../lib/editor';
import {useConfirm} from '../ConfirmContext';
import {useToast} from '../ToastContext';
import {ORIGIN_LABELS,ago,type ChosenTopic} from '../../lib/hot';
import {Search} from '../Icons';

export function MyTopics(){
  const confirm=useConfirm(),toast=useToast(),router=useRouter();
  const [topics,setTopics]=useState<ChosenTopic[]|null>(null),[hidden,setHidden]=useState(0),[q,setQ]=useState(''),[archived,setArchived]=useState(false),[error,setError]=useState('');
  // Only the newest request's answer is shown: a slow first load must not overwrite a search typed meanwhile.
  const latest=useRef(0);
  const load=async(query=q,arch=archived)=>{const id=++latest.current;
    const r=await request<{topics:ChosenTopic[];archived_count:number}>(`/api/studio/chosen?archived=${arch}${query.trim()?'&q='+encodeURIComponent(query.trim()):''}`);
    if(id!==latest.current)return;setTopics(r.topics);setHidden(r.archived_count);};
  useEffect(()=>{void load().catch(e=>setError(e instanceof Error?e.message:'读取失败'));},[archived]);
  async function archive(t:ChosenTopic,value:boolean){
    await request('/api/studio/chosen/'+t.id+'/archive',{archived:value});await load();
    if(value)toast(`已归档「${t.title}」`,{variant:'info',duration:6000,action:{label:'撤销',onClick:()=>void request('/api/studio/chosen/'+t.id+'/archive',{archived:false}).then(()=>load())}});
  }
  async function remove(t:ChosenTopic){
    if(!await confirm({title:'删除选题',message:`删除「${t.title}」。${t.project_id?'用它做成的课程不受影响，课程里仍记得这个选题的标题。':''}只是暂时不想做的话，可以「归档」。`,confirmText:'删除',variant:'danger'}))return;
    await request('/api/studio/chosen/'+t.id+'/delete',{});await load();
  }
  return <section className="my-topics-panel">
    <div className="my-topics-tools">
      <form className="hot-search" onSubmit={e=>{e.preventDefault();void load();}}><Search size={14}/>
        <input value={q} maxLength={40} placeholder="搜索选题、角度、想法" aria-label="搜索我的选题" onChange={e=>setQ(e.target.value)}/></form>
      <label className="review-toggle"><input type="checkbox" checked={archived} onChange={e=>setArchived(e.target.checked)}/>看已归档{hidden?`（${hidden}）`:''}</label>
    </div>
    {error&&<p role="alert" className="error">{error}</p>}
    {!topics?<p className="hint">正在读取…</p>:!topics.length?<p className="hint">{q.trim()?'没有找到。':archived?'没有归档的选题。':'还没有定下的选题。在「热点」里发散选题卡后点「定下这个选题」，或用「我已经有选题」。'}</p>:
    <ul className="my-topics">{topics.map(t=><li key={t.id}>
      <div className="my-topic-head"><b>{t.title}</b><span className="review-kind">{ORIGIN_LABELS[t.origin]}</span><small className="hint">{ago(t.created_at)}</small></div>
      {t.angle&&<p className="idea-line"><span>角度</span>{t.angle}</p>}
      {!!t.sources.length&&<p className="idea-line"><span>来源</span>{t.sources.map(s=>s.title).slice(0,3).join('；')}{t.sources.length>3?` 等 ${t.sources.length} 条`:''}</p>}
      {t.formula&&<p className="idea-line"><span>公式</span>{t.formula.name}</p>}
      <div className="my-topic-foot">
        {t.project_id?<Link className="primary-link" href={'/p/'+t.project_id}>继续制作「{t.project_title}」 →</Link>
          :<button type="button" className="primary-link" onClick={()=>void request<ChosenTopic>('/api/studio/chosen/'+t.id+'?article=true').catch(()=>t)
            .then(full=>startVideo(topicAsk(full),{topic_id:t.id},t.title)).then(url=>router.push(url)).catch(e=>setError(e instanceof Error?e.message:'创建失败'))}>开始做视频 →</button>}
        <button type="button" className="link-button" onClick={()=>void archive(t,!archived)}>{archived?'恢复':'归档'}</button>
        <button type="button" className="link-button" onClick={()=>void remove(t)}>删除</button>
      </div>
    </li>)}</ul>}
  </section>;
}
