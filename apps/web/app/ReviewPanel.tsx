'use client';
// The content review report: claims traced to the evidence pack, rule findings, and (on a course) confirming blocks.
import {useState} from 'react';
import {CLAIM_LABELS,KIND_LABELS,LEVEL_LABELS,SEVERITY_LABELS,fixLabel,orderedItems,type Evidence,type ReviewItem,type ReviewOverride,type ReviewResult} from '../lib/review';

/** onFix takes a reminder or suggestion (split long sentences, or go to the passage); onDismiss sets it aside or brings it
 *  back. Blocking items are confirmed with a note (onOverride) instead. */
export function ReviewReport({result,overrides={},dismissed={},evidence=[],stale=false,disabled=false,onOverride,onJump,onFix,onDismiss}:{
  result:ReviewResult;overrides?:Record<string,ReviewOverride>;dismissed?:Record<string,unknown>;evidence?:Evidence[];stale?:boolean;disabled?:boolean;
  onOverride?:(item:ReviewItem,note:string)=>void;onJump?:(sectionId:string)=>void;onFix?:(item:ReviewItem)=>void;onDismiss?:(item:ReviewItem,dismissed:boolean)=>void;
}){
  const [notes,setNotes]=useState<Record<string,string>>({});
  const byId=Object.fromEntries(evidence.map(e=>[e.id,e]));
  const c=result.counts;
  const open=result.items.filter(i=>i.severity==='block'&&!overrides[i.id]).length;
  const level=open?'block':result.items.some(i=>i.severity==='block'||(i.severity==='warn'&&!dismissed[i.id]))?'warn':'pass';
  const left=result.items.filter(i=>i.severity!=='block'&&!dismissed[i.id]).length,setAside=result.items.filter(i=>dismissed[i.id]).length;
  return <div className="review-report">
    <div className={`review-head review-${level}`}>
      <b>{LEVEL_LABELS[level]}</b>
      <span>断言 {c.claims} 条：{c.sourced} 条有来源 · {c.secondhand} 条二手来源 · {c.unsourced} 条找不到来源（证据 {c.evidence} 条）</span>
    </div>
    {stale&&<p className="hint review-stale">口播在审核之后改过了，这份报告已过期，请重新审核。</p>}
    {c.evidence===0&&c.claims>0&&<p className="hint">这份文稿没有证据包，带数字或「研究显示」的断言都无法溯源。{onOverride?'可以修改口播，或核实后逐条点「我已核实」。':'可以在选题台挑一张选题卡「用这个选题做视频」，带着证据写稿后再审核。'}</p>}
    {result.items.length===0&&<p className="hint">没有发现问题。</p>}
    {(onFix||onDismiss)&&result.items.some(i=>i.severity!=='block')&&<p className="hint review-guide">提醒和建议不挡配音：可以「{onFix?'采纳':'去修改'}」，也可以「忽略」（随时恢复）。还剩 {left} 条{setAside?`，已忽略 ${setAside} 条`:''}。</p>}
    <ul className="review-items">
      {orderedItems(result.items,overrides,dismissed).map(item=>{
        const done=overrides[item.id],aside=!!dismissed[item.id],ev=item.evidence_id?byId[item.evidence_id]:undefined;
        return <li key={item.id} className={`review-item review-${item.severity}${done||aside?' review-done':''}`}>
          <div className="review-item-head">
            <span className={`review-tag review-${item.severity}`}>{done?'已确认':aside?'已忽略':SEVERITY_LABELS[item.severity]}</span>
            <span className="review-kind">{KIND_LABELS[item.kind]??item.kind}</span>
            {onJump&&item.section_id?<button type="button" className="link-button review-section" title="在分镜卡片里查看这一段" onClick={()=>onJump(item.section_id)}>{item.section} ↗</button>:<span className="review-section">{item.section}</span>}
          </div>
          <p className="review-text">「{item.text}」</p>
          <p className="hint" style={{margin:0}}>{item.detail}</p>
          {ev&&<p className="hint review-evidence">{ev.id}：{ev.text.slice(0,120)}{ev.text.length>120?'…':''}{ev.source?.url?<> · <a href={ev.source.url} target="_blank" rel="noreferrer noopener">{ev.source.title||'来源'}</a></>:null}</p>}
          {done&&<p className="hint review-evidence">核实依据：{done.note}</p>}
          {item.severity!=='block'&&(onFix||onDismiss)&&<div className="review-actions-row">
            {!aside&&onFix&&item.section_id&&<button type="button" className="review-fix" disabled={disabled||stale} title={item.kind==='long_sentence'?'在逗号处断成短句（免费，本机完成），改好后检查再保存':'打开这一段并选中这句'} onClick={()=>onFix(item)}>{fixLabel(item)}</button>}
            {onDismiss&&<button type="button" className="link-button" disabled={disabled} onClick={()=>onDismiss(item,!aside)}>{aside?'恢复':'忽略'}</button>}
          </div>}
          {onOverride&&item.severity==='block'&&!done&&<div className="review-override">
            <input maxLength={300} value={notes[item.id]??''} disabled={disabled||stale} placeholder="已核实的依据，例如：原始报告第 3 页" onChange={e=>setNotes(n=>({...n,[item.id]:e.target.value}))}/>
            <button type="button" disabled={disabled||stale||!(notes[item.id]??'').trim()} onClick={()=>onOverride(item,(notes[item.id]??'').trim())}>我已核实</button>
          </div>}
        </li>;
      })}
    </ul>
    {result.claims.length>0&&<details className="review-claims"><summary>全部断言（{result.claims.length}）</summary>
      <ul>{result.claims.map(cl=><li key={cl.id}><span className={`review-tag review-${cl.status==='sourced'?'pass':cl.status==='secondhand'?'warn':'block'}`}>{CLAIM_LABELS[cl.status]}</span> {cl.section} · 「{cl.text}」{cl.evidence_id?` → ${cl.evidence_id}`:''}{cl.cited_by_section?'（本段已标注依据）':''}{cl.judged_by==='ai'?'（AI 判断）':''}</li>)}</ul>
    </details>}
  </div>;
}
