'use client';
// A course's content review in the workbench: require it or not, run it (optionally with the AI judge), and handle
// each finding — confirm a blocking item with a note, take or set aside a reminder.
import {useState} from 'react';
import {Modal} from './Modal';
import {ReviewReport} from './ReviewPanel';
import {request,type Project} from '../lib/editor';
import type {ReviewItem,ReviewState} from '../lib/review';

export function ContentReviewModal({open,project,review,busy,act,onReview,onTake,onClose,onDone}:{open:boolean;project:Project;review:ReviewState|null;busy:boolean;
  act:(fn:()=>Promise<unknown>)=>Promise<void>;onReview:(next:ReviewState)=>void;onTake:(item:ReviewItem,revision:number)=>void;onClose:()=>void;onDone:()=>void}){
  const [withAi,setWithAi]=useState(false);
  const base='/api/projects/'+project.id;
  const send=(path:string,body:unknown)=>void act(async()=>{onReview(await request<ReviewState>(base+path,body));});
  return <Modal open={open} onClose={onClose} title="内容审核" maxWidth="760px"
    footer={<button type="button" className="btn-modal-confirm primary" onClick={onClose}>关闭</button>}>
    <div className="review-actions">
      <label className="review-toggle"><input type="checkbox" checked={!!review?.required} disabled={busy}
        onChange={e=>send('/review/required',{required:e.target.checked})}/>配音和生成画面前必须通过审核</label>
      <p className="hint" style={{margin:0}}>证据包 {review?.evidence??0} 条：口播里的数字、百分比、年份和「研究显示」一类说法都要能在证据里找到出处。</p>
      <div className="review-run">
        <button type="button" disabled={busy} onClick={()=>void act(async()=>{onReview(await request<ReviewState>(base+'/review',{ai:withAi}));onDone();})}>
          {review?.result?'重新审核':'运行审核'}{withAi?'（含 AI 判断，计费）':'（免费）'}</button>
        <label className="review-toggle"><input type="checkbox" checked={withAi} disabled={busy} onChange={e=>setWithAi(e.target.checked)}/>同时让 AI 判断规则对不上的断言（计费）</label>
      </div>
    </div>
    {review?.result?<ReviewReport result={review.result} overrides={review.overrides} dismissed={review.dismissed??{}} evidence={project.config?.evidence??[]} stale={!review.current} disabled={busy}
      onFix={item=>{const scene=project.scenes.find(s=>s.id===item.section_id);if(scene)onTake(item,scene.revision);}}
      onDismiss={(item,dismissed)=>send('/review/dismiss',{item_id:item.id,dismissed})}
      onOverride={(item,note)=>send('/review/override',{item_id:item.id,note})}/>
      :<p className="hint">还没有审核结果。</p>}
  </Modal>;
}
