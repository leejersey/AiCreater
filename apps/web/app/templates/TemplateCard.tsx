'use client';
// One video template: its preview stills (each chapter of its example, rendered locally), structure and use.
import {useState} from 'react';
import {ANGLE_LABELS,layoutName,type Layout,type Template} from '../../lib/layouts';

export function TemplateCard({template,layouts,selected=false,compact=false,children}:{template:Template;layouts:Layout[];selected?:boolean;compact?:boolean;children?:React.ReactNode}){
  const [shown,setShown]=useState(0);
  const steps=template.formula.steps;
  const cover=template.previews[shown]??template.previews[0];
  return <article className="tpl-card" aria-selected={selected} aria-label={`模版「${template.name}」`}>
    <div className="tpl-cover">{cover?<img src={cover} alt={`第 ${shown+1} 章示例画面：${steps[shown]?.role??''}`} loading="lazy"/>
      :<div className="tpl-cover-empty">{steps.map(s=>s.role).join(' → ')}</div>}</div>
    {!compact&&template.previews.length>1&&<div className="tpl-strip">{template.previews.map((src,i)=>
      <button key={src} type="button" aria-pressed={i===shown} aria-label={`看第 ${i+1} 章：${steps[i]?.role??''}`} onMouseEnter={()=>setShown(i)} onFocus={()=>setShown(i)} onClick={()=>setShown(i)}>
        <img src={src} alt="" loading="lazy"/></button>)}</div>}
    <div className="tpl-body">
      <h3>{template.name}{!template.builtin&&<span className="review-kind">{template.mine===false?(template.creator??'大家的'):'我的'}</span>}
        {template.source==='recreate'&&<span className="review-kind">复刻{template.examples?` · ${template.examples} 个镜头样例`:''}</span>}</h3>
      <p>{template.summary}</p>
      <div className="tpl-tags">
        <span className="review-kind">{ANGLE_LABELS[template.angle]??template.angle}</span>
        {template.categories.map(c=><span key={c} className="review-kind">{c}</span>)}
        <span className="hint">约 {Math.round(template.duration[0]/60*10)/10}–{Math.round(template.duration[1]/60*10)/10} 分钟</span>
      </div>
      {!compact&&<ol className="tpl-steps">{steps.map((s,i)=><li key={i} title={`${s.does}；手法：${s.technique}；版式：${template.layouts[i].map(id=>layoutName(layouts,id)).join(' / ')}`}>
        <b>{s.role}</b> {s.seconds}s</li>)}</ol>}
      {children&&<div className="tpl-actions">{children}</div>}
    </div>
  </article>;
}
