'use client';
// Topic cards from a divergence (or the daily run): filter, compare, star, and 「定下这个选题」.
import {useEffect,useState} from 'react';
import {Modal} from '../Modal';
import {useToast} from '../ToastContext';
import {NO_FILTER,PLATFORM_LABELS,SCORE_LABELS,filterCards,rankedCards,totalScore,type CardFilter,type ScoreKey,type TopicCard,type TopicFeed} from '../../lib/studio';
import type {HotItem} from '../../lib/hot';
import type {Formula} from '../../lib/studio';

const TRIGGER = {basket:'从灵感篮发散',single:'从一条热点发散',daily:'每日自动',manual:'手动刷新'} as const;

export function IdeaCards({feed,sources,busy,formula,onStar,onChoose}:{feed:TopicFeed;sources?:HotItem[];busy:boolean;formula?:Formula|null;
  onStar:(index:number,starred:boolean)=>void;onChoose:(index:number)=>void}){
  const toast=useToast();
  const [open,setOpen]=useState<number|null>(null),[filter,setFilter]=useState<CardFilter>(NO_FILTER),[compare,setCompare]=useState<number[]>([]),[comparing,setComparing]=useState(false);
  useEffect(()=>{setCompare([]);setFilter(NO_FILTER);setOpen(null);},[feed.id]);
  const evidence=Object.fromEntries(feed.evidence.map(e=>[e.id,e]));
  const toggleCompare=(index:number)=>setCompare(c=>c.includes(index)?c.filter(x=>x!==index):c.length>=3?(toast('最多对比 3 张',{variant:'info'}),c):[...c,index]);
  const shown=filterCards(rankedCards(feed.cards),filter);
  const from=(card:TopicCard)=>card.evidence.map(id=>evidence[id]?.source?.title).filter(Boolean).slice(0,3) as string[];
  return <section className="idea-cards" aria-label="选题卡">
    <p className="hint idea-cards-head">{TRIGGER[feed.trigger as keyof typeof TRIGGER]??''} · {feed.day} · {feed.cards.length} 张{sources?.length?` · 来自 ${sources.length} 条热点`:''}</p>
    <div className="topics-filter" aria-label="筛选选题">
      <select aria-label="平台" value={filter.platform} onChange={e=>setFilter({...filter,platform:e.target.value})}>
        <option value="">全部平台</option>{[...new Set(feed.cards.flatMap(c=>c.platforms))].map(p=><option key={p} value={p}>{PLATFORM_LABELS[p]??p}</option>)}</select>
      <select aria-label="时效" value={filter.window} onChange={e=>setFilter({...filter,window:e.target.value})}>
        <option value="">全部时效</option>{[...new Set(feed.cards.map(c=>c.window))].map(w=><option key={w} value={w}>{w}</option>)}</select>
      <select aria-label="最低总分" value={filter.minScore} onChange={e=>setFilter({...filter,minScore:Number(e.target.value)})}>
        {[0,12,14,16].map(n=><option key={n} value={n}>{n?`总分 ≥ ${n}`:'不限总分'}</option>)}</select>
      <label className="review-toggle"><input type="checkbox" checked={filter.starred} onChange={e=>setFilter({...filter,starred:e.target.checked})}/>只看收藏</label>
      {compare.length>0&&<button type="button" className="topics-compare" disabled={compare.length<2} onClick={()=>setComparing(true)}>{compare.length<2?'再选一张来对比':`对比 ${compare.length} 张`}</button>}
    </div>
    {feed.findings.length>0&&<details className="topics-findings"><summary>从这些热点里看到的（{feed.findings.length}）</summary><ul>{feed.findings.map((f,i)=><li key={i}>{f}</li>)}</ul></details>}
    <div className="topics-grid">
      {!shown.length&&<p className="hint">没有符合筛选条件的选题。</p>}
      {shown.map(({card,index})=><article key={index} className={`topic-card${card.starred?' starred':''}`}>
        <div className="topic-card-head">
          <b>{card.title}</b>
          <button type="button" className="topic-star" title={card.starred?'取消收藏':'收藏'} aria-label={card.starred?'取消收藏':'收藏'} disabled={busy} onClick={()=>onStar(index,!card.starred)}>{card.starred?'★':'☆'}</button>
        </div>
        <p className="topic-judgement">{card.judgement}</p>
        <div className="topic-tags">{card.platforms.map(p=><span key={p}>{PLATFORM_LABELS[p]??p}</span>)}<span>{card.window}</span><span>面向{card.audience}</span><span className="topic-total">{totalScore(card)}/20</span></div>
        <div className="topic-scores">{(Object.keys(SCORE_LABELS) as ScoreKey[]).map(k=><div key={k} title={card.scores[k].reason}>
          <span>{SCORE_LABELS[k]}</span><i style={{width:`${card.scores[k].score*20}%`}}/><em>{card.scores[k].score}</em></div>)}</div>
        <p className="idea-line"><span>开场</span>「{card.hook}」</p>
        <p className="idea-line"><span>角度</span>{card.angle}</p>
        {from(card).length>0&&<p className="idea-line idea-from"><span>来源</span>{from(card).join('；')}</p>}
        {open===index&&<>
          <p className="idea-line"><span>痛点</span>{card.pain_point}</p>
          {(Object.keys(SCORE_LABELS) as ScoreKey[]).map(k=><p key={k} className="idea-line"><span>{SCORE_LABELS[k]}</span>{card.scores[k].score} 分 · {card.scores[k].reason}</p>)}
          <p className="idea-line"><span>缺证据</span>{card.gaps}</p>
          <p className="idea-line"><span>风险</span>{card.risks}</p>
          <ul className="topic-evidence">{card.evidence.map(id=>{const e=evidence[id];return <li key={id}>{id} {e?.source?.url?<a href={e.source.url} target="_blank" rel="noreferrer noopener">{e.source.title||e.text.slice(0,40)}</a>:e?.text.slice(0,60)}{e?.source?.platform_label?` · ${e.source.platform_label}`:''}</li>;})}</ul>
        </>}
        <div className="idea-card-foot">
          <button type="button" className="link-button idea-toggle" onClick={()=>setOpen(o=>o===index?null:index)}>{open===index?'收起 ▴':'证据与评分理由 ▸'}</button>
          <label className="topic-compare-pick"><input type="checkbox" checked={compare.includes(index)} onChange={()=>toggleCompare(index)}/>对比</label>
          <button type="button" className="idea-use" disabled={busy} title={formula?`会一起带上公式「${formula.name}」`:undefined} onClick={()=>onChoose(index)}>定下这个选题 →{formula?' + 公式':''}</button>
        </div>
      </article>)}
    </div>
    <Modal open={comparing} onClose={()=>setComparing(false)} title={`对比 ${compare.length} 张选题卡`} maxWidth="1080px"
      footer={<button type="button" className="btn-modal-confirm primary" onClick={()=>setComparing(false)}>关闭</button>}>
      <div className="topics-compare-table"><table><thead><tr><th/>{compare.map(i=><th key={i}>{feed.cards[i]?.title}</th>)}</tr></thead><tbody>
        {([['判断',c=>c.judgement],['面向',c=>c.audience],['平台',c=>c.platforms.map(p=>PLATFORM_LABELS[p]??p).join('、')],['时效',c=>c.window],
          ...(Object.keys(SCORE_LABELS) as ScoreKey[]).map(k=>[SCORE_LABELS[k],(c:TopicCard)=>`${c.scores[k].score} · ${c.scores[k].reason}`] as const),
          ['总分',c=>`${totalScore(c)}/20`],['开场',c=>`「${c.hook}」`],['角度',c=>c.angle],['缺证据',c=>c.gaps],['风险',c=>c.risks]] as const satisfies readonly (readonly [string,(c:TopicCard)=>string])[])
          .map(([label,value])=><tr key={label}><th>{label}</th>{compare.map(i=><td key={i}>{feed.cards[i]?value(feed.cards[i]):''}</td>)}</tr>)}
        <tr><th/>{compare.map(i=><td key={i}><button type="button" className="idea-use" disabled={busy} onClick={()=>{setComparing(false);onChoose(i);}}>定下这个选题 →</button></td>)}</tr>
      </tbody></table></div>
    </Modal>
  </section>;
}
