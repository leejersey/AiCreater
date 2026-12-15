'use client';
// Forms for on-screen words: LayoutFields follows a layout's fields (lengths, counts, choices); ContentFields edits the
// words of an Agent scene in the shape its own `content` has (same keys, any text).
import {blankRow,type Content,type Layout,type ListField,type RowsField,type TextField,type NumberField,type ChoiceField} from '../../lib/layouts';

const count=(s:unknown)=>typeof s==='string'?Array.from(s).length:0;

function Scalar({field,value,disabled,onChange,label}:{field:TextField|NumberField|ChoiceField;value:unknown;disabled:boolean;onChange:(v:unknown)=>void;label:string}){
  if(field.type==='choice')return <label className="lf-field">{label}
    <select value={typeof value==='string'?value:''} disabled={disabled} onChange={e=>onChange(e.target.value)}>
      {field.optional&&<option value="">（不填）</option>}{field.options.map(o=><option key={o} value={o}>{o==='left'?'左':o==='right'?'右':o}</option>)}</select></label>;
  if(field.type==='number')return <label className="lf-field">{label}{field.optional?<small>（可选）</small>:null}
    <input type="number" step="0.1" min={field.min} max={field.max} value={typeof value==='number'?value:''} disabled={disabled}
      onChange={e=>onChange(e.target.value===''?undefined:Number(e.target.value))}/></label>;
  const n=count(value),over=n>field.max;
  return <label className="lf-field">{label}{field.optional?<small>（可选）</small>:null}
    <span className="lf-input"><input value={typeof value==='string'?value:''} disabled={disabled} onChange={e=>onChange(e.target.value)}/>
      <small className={over?'lf-count lf-over':'lf-count'}>{n}/{field.max}</small></span></label>;
}

function List({field,value,disabled,onChange}:{field:ListField;value:unknown;disabled:boolean;onChange:(v:unknown)=>void}){
  const items=Array.isArray(value)?value as string[]:[];
  const [low,high]=field.items;
  return <fieldset className="lf-group"><legend>{field.label}<small>（{low}–{high} 条，每条 ≤{field.max} 字）</small></legend>
    {items.map((item,i)=><div key={i} className="lf-row">
      <Scalar field={{type:'text',label:field.label,max:field.max}} label={`${i+1}`} value={item} disabled={disabled} onChange={v=>onChange(items.map((x,k)=>k===i?v:x))}/>
      <button type="button" className="link-button" disabled={disabled||items.length<=low} onClick={()=>onChange(items.filter((_,k)=>k!==i))}>删除</button>
    </div>)}
    {items.length<high&&<button type="button" className="link-button" disabled={disabled} onClick={()=>onChange([...items,''])}>+ 加一条</button>}
  </fieldset>;
}

function Rows({field,value,disabled,onChange}:{field:RowsField;value:unknown;disabled:boolean;onChange:(v:unknown)=>void}){
  const rows=Array.isArray(value)?value as Content[]:[];
  const [low,high]=field.items;
  const move=(i:number,d:number)=>{const next=[...rows];const [r]=next.splice(i,1);next.splice(i+d,0,r);onChange(next);};
  return <fieldset className="lf-group"><legend>{field.label}<small>（{low}–{high} 项）</small></legend>
    {rows.map((row,i)=><div key={i} className="lf-rowcard">
      <div className="lf-rowhead"><b>{i+1}</b>
        <button type="button" className="link-button" disabled={disabled||i===0} onClick={()=>move(i,-1)} aria-label="上移">↑</button>
        <button type="button" className="link-button" disabled={disabled||i===rows.length-1} onClick={()=>move(i,1)} aria-label="下移">↓</button>
        <button type="button" className="link-button" disabled={disabled||rows.length<=low} onClick={()=>onChange(rows.filter((_,k)=>k!==i))}>删除</button></div>
      {Object.entries(field.fields).map(([key,f])=><Scalar key={key} field={f} label={f.label} value={row[key]} disabled={disabled}
        onChange={v=>onChange(rows.map((r,k)=>k===i?{...r,[key]:v}:r))}/>)}
    </div>)}
    {rows.length<high&&<button type="button" className="link-button" disabled={disabled} onClick={()=>onChange([...rows,blankRow(field)])}>+ 加一项</button>}
  </fieldset>;
}

export function LayoutFields({layout,value,disabled=false,onChange}:{layout:Layout;value:Content;disabled?:boolean;onChange:(v:Content)=>void}){
  return <div className="lf-form">{Object.entries(layout.fields).map(([key,field])=>{
    const set=(v:unknown)=>onChange({...value,[key]:v});
    if(field.type==='list')return <List key={key} field={field} value={value[key]} disabled={disabled} onChange={set}/>;
    if(field.type==='rows')return <Rows key={key} field={field} value={value[key]} disabled={disabled} onChange={set}/>;
    return <Scalar key={key} field={field} label={field.label} value={value[key]} disabled={disabled} onChange={set}/>;
  })}</div>;
}

const MAX_TEXT=200;
/** The words of an Agent scene, edited in the shape they have: texts and numbers change, keys stay; lists can grow from
 *  their first item. */
export function ContentFields({value,original,disabled=false,onChange,path='content'}:{value:unknown;original:unknown;disabled?:boolean;onChange:(v:unknown)=>void;path?:string}){
  if(Array.isArray(original)){
    const items=Array.isArray(value)?value:[];
    return <fieldset className="lf-group"><legend>{path.split('.').pop()}</legend>
      {items.map((item,i)=><div key={i} className="lf-rowcard"><div className="lf-rowhead"><b>{i+1}</b>
        <button type="button" className="link-button" disabled={disabled||items.length<=1} onClick={()=>onChange(items.filter((_,k)=>k!==i))}>删除</button></div>
        <ContentFields value={item} original={original[Math.min(i,original.length-1)]} disabled={disabled} path={`${path}[${i+1}]`} onChange={v=>onChange(items.map((x,k)=>k===i?v:x))}/></div>)}
      {original.length>0&&items.length<20&&<button type="button" className="link-button" disabled={disabled} onClick={()=>onChange([...items,structuredClone(items.at(-1)??original[0])])}>+ 加一项</button>}
    </fieldset>;
  }
  if(original&&typeof original==='object'){
    const row=(value&&typeof value==='object'?value:{}) as Content;
    return <div className="lf-form">{Object.keys(original as Content).map(key=><ContentFields key={key} value={row[key]} original={(original as Content)[key]} disabled={disabled}
      path={`${path}.${key}`} onChange={v=>onChange({...row,[key]:v})}/>)}</div>;
  }
  const label=path.split('.').pop()!;
  if(typeof original==='number')return <label className="lf-field">{label}<input type="number" step="0.1" value={typeof value==='number'?value:''} disabled={disabled} onChange={e=>onChange(e.target.value===''?0:Number(e.target.value))}/></label>;
  if(typeof original==='boolean')return <label className="lf-field lf-check"><input type="checkbox" checked={value===true} disabled={disabled} onChange={e=>onChange(e.target.checked)}/>{label}</label>;
  if(typeof original!=='string')return null;
  const n=count(value);
  return <label className="lf-field">{label}<span className="lf-input"><input value={typeof value==='string'?value:''} disabled={disabled} onChange={e=>onChange(e.target.value)}/>
    <small className={n>MAX_TEXT?'lf-count lf-over':'lf-count'}>{n}</small></span></label>;
}
