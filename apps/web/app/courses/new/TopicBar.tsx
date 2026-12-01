'use client';
// The chosen topic at the top of the manuscript page: where it came from, its angle and hot items, and the way back.
import Link from 'next/link';
import {ORIGIN_LABELS,type ChosenTopic} from '../../../lib/hot';

export function TopicBar({topic,canConvert,disabled,onConvert}:{topic:ChosenTopic;canConvert:boolean;disabled:boolean;onConvert:()=>void}){
  return <div className="topic-bar" aria-label="当前选题">
    <span className="review-kind">{ORIGIN_LABELS[topic.origin]}</span>
    <b>选题：{topic.title}</b>
    {topic.angle&&<span className="hint">角度：{topic.angle}</span>}
    {!!topic.sources.length&&<details><summary>来源 {topic.sources.length} 条热点</summary>
      <ul>{topic.sources.map(s=><li key={s.id}><a href={s.url||undefined} target="_blank" rel="noreferrer noopener">{s.title}</a></li>)}</ul></details>}
    {topic.origin==='article'&&canConvert&&<button type="button" className="btn-accent" disabled={disabled} onClick={onConvert}>按文章生成文稿</button>}
    <Link href="/studio" className="link-button topic-bar-change">换一个选题</Link>
  </div>;
}
