'use client';
import type {CourseStep} from '../lib/visual-workbench';
/** The course's way to an exported video; each step jumps to where it is done. */
export function CourseSteps({steps,onPick}:{steps:CourseStep[];onPick?:(key:CourseStep['key'])=>void}){
 return <ol className="course-steps" aria-label="课程进度">{steps.map((s,i)=><li key={s.key} data-state={s.state} aria-current={s.state==='current'||s.state==='blocked'?'step':undefined}>
  {onPick?<button type="button" onClick={()=>onPick(s.key)} title={s.detail}><span className="course-step-dot">{s.state==='done'?'✓':i+1}</span>{s.label}<small>{s.key==='topic'&&s.detail.length>12?s.detail.slice(0,12)+'…':s.detail}</small></button>
   :<span title={s.detail}><span className="course-step-dot">{s.state==='done'?'✓':i+1}</span>{s.label}</span>}
 </li>)}</ol>;
}

const FLOW=['选题','文稿','审核','配音与画面','导出'] as const;
/** The whole way from a topic to a video, with the current stage marked (选题 page and the manuscript page). */
export function FlowBar({current}:{current:number}){
 return <ol className="course-steps flow-bar" aria-label="制作流程">{FLOW.map((label,i)=><li key={label} data-state={i<current?'done':i===current?'current':'todo'} aria-current={i===current?'step':undefined}>
  <span><span className="course-step-dot">{i<current?'✓':i+1}</span>{label}</span></li>)}</ol>;
}
