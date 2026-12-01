'use client';
// Narration of one chapter: edit, split at the caret, merge with the next one, delete (and take a review suggestion).
import {useEffect,useRef,useState} from 'react';
import type {SceneRow} from '../../lib/editor';
import {estimatedSeconds,codePointOffset,AGENT_MAX_SECONDS} from '../../lib/visual-workbench';
import {splitLongSentences} from '../../lib/review';

/** Narration of one chapter: edit, split at the caret, merge with the next one, delete. Every change drops the voice. */
/** focus: a content-review suggestion taken from the report — the editor opens, selects the passage and, for long
 *  sentences, breaks them at commas (unsaved until 「保存口播」). */
export function ChapterEditor({row,isLast,isOnly,voiced,disabled,blockedReason,focus,onSave,onSplit,onMergeNext,onDelete}:{row:SceneRow;isLast:boolean;isOnly:boolean;voiced:boolean;disabled:boolean;blockedReason?:string;
 focus?:{text:string;split:boolean;at:number}|null;onSave:(text:string)=>void;onSplit:(at:number)=>void;onMergeNext:()=>void;onDelete:()=>void}){
 const saved=row.scene.narration.text;
 const [text,setText]=useState(saved),[caret,setCaret]=useState(0),[note,setNote]=useState('');
 const area=useRef<HTMLTextAreaElement>(null);
 const seconds=estimatedSeconds(text),changed=text!==saved,length=Array.from(text).length;
 const [open,setOpen]=useState(seconds>AGENT_MAX_SECONDS-10);
 useEffect(()=>{
  if(!focus)return;
  setOpen(true);
  const next=focus.split?splitLongSentences(text):text;
  if(focus.split){setText(next);setNote(next!==text?'已在逗号处把长句断开（还没保存）：读一遍，满意就点「保存口播」，不满意点「撤销修改」。':'这几句没有可以断开的逗号，请直接在下面改写。');}
  else setNote('已选中审核提到的内容，改好后点「保存口播」。');
  requestAnimationFrame(()=>{const el=area.current;if(!el)return;el.scrollIntoView({behavior:'smooth',block:'center'});
   const probe=focus.text.replace(/…$/,'').slice(0,12),i=probe?next.indexOf(probe):-1;
   el.focus();if(i>=0)el.setSelectionRange(i,i+(focus.split?probe.length:focus.text.length));});
 },[focus?.at]);
 const at=codePointOffset(saved,caret);
 const savedChars=Array.from(saved);
 const headText=savedChars.slice(0,at).join(''),tailText=savedChars.slice(at).join('');
 const canSplit=!changed&&at>0&&at<savedChars.length&&!!headText.trim()&&!!tailText.trim();
 const off=disabled||!!blockedReason;
 return <details className="vw-chapter-editor vw-card" open={open} onToggle={e=>setOpen(e.currentTarget.open)}><summary>口播稿 · {length} 字 · 预计约 {seconds} 秒{seconds>AGENT_MAX_SECONDS-10?' · 偏长，建议拆分':''}</summary>
  <textarea ref={area} aria-label="本章口播" value={text} maxLength={800} rows={6} disabled={off}
   onChange={e=>setText(e.target.value)} onSelect={e=>setCaret(e.currentTarget.selectionStart)}/>
  {seconds>AGENT_MAX_SECONDS-10&&<p className="vw-warning">预计约 {seconds} 秒。Agent 只能生成 {AGENT_MAX_SECONDS} 秒以内的章节，建议在合适的句号处拆分。</p>}
  {canSplit&&<p className="vw-split-preview">拆分预览：上半章约 {estimatedSeconds(headText)} 秒 / 下半章约 {estimatedSeconds(tailText)} 秒</p>}
  {note&&<p className="hint review-guide">{note}</p>}
  {changed&&<p className="hint">口播有未保存修改；请先「保存口播」或「撤销修改」，再进行拆分、合并或删除。</p>}
  {voiced&&<p className="hint">修改、拆分或合并后，本章需要重新配音（付费），已有的视频和确认会失效。</p>}
  <div className="vw-toolbar">
   <button disabled={off||!changed||!text.trim()} onClick={()=>onSave(text)}>保存口播</button>
   {changed&&<button disabled={off} onClick={()=>setText(saved)}>撤销修改</button>}
   <button disabled={off||!canSplit} title={changed?'先保存或撤销修改':canSplit?undefined:'先在文本框里把光标放到要拆开的位置'} onClick={()=>onSplit(at)}>从光标处拆分</button>
   <button disabled={off||isLast||changed} onClick={onMergeNext}>与下一章合并</button>
   <button disabled={off||isOnly||changed} onClick={onDelete}>删除本章</button>
  </div>
  {blockedReason&&<p className="hint">{blockedReason}</p>}
 </details>;
}
