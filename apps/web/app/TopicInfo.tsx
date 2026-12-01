'use client';
// The chosen topic a course started from, as the workbench's 「选题」 step shows it: angle, notes, the hot items and
// evidence behind it, the formula and the planned chapters.
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {Modal} from './Modal';
import {request} from '../lib/editor';
import {ORIGIN_LABELS,type ChosenTopic} from '../lib/hot';

export function TopicInfoModal({open,topic,onClose}:{open:boolean;topic:{id:string;title:string;origin:string}|null;onClose:()=>void}){
  const [data,setData]=useState<ChosenTopic|null>(null),[gone,setGone]=useState(false);
  useEffect(()=>{
    if(!open||!topic)return;
    setGone(false);
    request<ChosenTopic>('/api/studio/chosen/'+encodeURIComponent(topic.id)).then(setData).catch(()=>{setData(null);setGone(true);});
  },[open,topic?.id]);
  return <Modal open={open} onClose={onClose} title="这个视频的选题" maxWidth="680px"
    footer={<><Link href="/studio?tab=mine" className="btn-modal-cancel">我的选题</Link><button type="button" className="btn-modal-confirm primary" onClick={onClose}>关闭</button></>}>
    {!topic?<p className="hint">这个视频创建于记录选题之前，没有选题信息。</p>
      :gone?<p className="hint">选题「{topic.title}」已经删除，只留下了标题。</p>
      :!data?<p className="hint">正在读取…</p>:<div className="topic-info">
        <p className="topic-info-title"><span className="review-kind">{ORIGIN_LABELS[data.origin]}</span><b>{data.title}</b></p>
        {data.angle&&<p className="idea-line"><span>角度</span>{data.angle}</p>}
        {data.notes&&<p className="idea-line"><span>想法</span>{data.notes}</p>}
        {data.plan&&<p className="idea-line"><span>章节</span>{data.plan.chapters.join(' / ')}</p>}
        {data.formula&&<p className="idea-line"><span>公式</span>{data.formula.name}（{data.formula.steps.length} 步）</p>}
        {!!data.sources.length&&<><h3>来源热点</h3><ul>{data.sources.map(s=><li key={s.id}><a href={s.url||undefined} target="_blank" rel="noreferrer noopener">{s.title}</a>{s.metrics?` · ${s.metrics}`:''}</li>)}</ul></>}
        {!!data.research?.facts.length&&<><h3>证据（文稿只用这些事实，审核按它溯源）</h3><ol>{data.research.facts.map((f,i)=><li key={i}><b>E{i+1}</b> {f}</li>)}</ol></>}
      </div>}
  </Modal>;
}
