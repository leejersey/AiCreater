'use client';
// One progress bar from a topic to an exported video, on the 选题 page, the manuscript page and the workbench. A step
// that can be acted on is a button (pickTodo: also the steps not reached yet, as on the workbench).
import type {CourseStep} from '../lib/visual-workbench';

export function CourseSteps({steps,onPick,pickTodo=true,compact=false}:{steps:CourseStep[];onPick?:(key:CourseStep['key'])=>void;pickTodo?:boolean;compact?:boolean}){
 return <ol className={`course-steps${compact?' flow-bar':''}`} aria-label="制作进度">{steps.map((s,i)=>{
  const inner=<><span className="course-step-dot">{s.state==='done'?'✓':i+1}</span>{s.label}{!compact&&s.detail&&<small>{s.key==='topic'&&s.detail.length>12?s.detail.slice(0,12)+'…':s.detail}</small>}</>;
  const pickable=!!onPick&&(pickTodo||s.state!=='todo');
  return <li key={s.key} data-state={s.state} aria-current={s.state==='current'||s.state==='blocked'?'step':undefined}>
   {pickable?<button type="button" onClick={()=>onPick!(s.key)} title={s.detail}>{inner}</button>:<span title={s.detail}>{inner}</span>}
  </li>;})}</ol>;
}

const FLOW:{key:CourseStep['key'];label:string}[]=[{key:'topic',label:'选题'},{key:'script',label:'文稿'},{key:'review',label:'审核'},{key:'picture',label:'配音与画面'},{key:'export',label:'导出'}];
/** The stages before a course exists (选题 page, manuscript page): the ones behind can be clicked to go back. */
export function FlowBar({current,onPick}:{current:number;onPick?:(key:CourseStep['key'])=>void}){
 const steps:CourseStep[]=FLOW.map((s,i)=>({...s,state:i<current?'done':i===current?'current':'todo',detail:''}));
 return <CourseSteps steps={steps} onPick={onPick} pickTodo={false} compact/>;
}
