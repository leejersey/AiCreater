'use client';
// 模版 on the manuscript page: which template this video follows (its structure becomes the formula the outline and the
// manuscript follow; its layouts and theme are used when the video is made), and the picker to choose or change it.
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {request} from '../../../lib/editor';
import {recommended,type Template,type TemplateLibrary} from '../../../lib/layouts';
import {Modal} from '../../Modal';
import {TemplateCard} from '../../templates/TemplateCard';

export function TemplateBar({template,disabled,onPick,onClear}:{template:{id:string;name:string}|null|undefined;disabled:boolean;onPick:()=>void;onClear:()=>void}){
  return <div className="more-settings-trigger research-trigger template-bar">
    {template?<><span>模版「<b>{template.name}</b>」：大纲和文稿按它的结构写，做视频时按它的版式和主题出画面</span>
      <button type="button" className="link-button" disabled={disabled} onClick={onPick}>换一个</button>
      <button type="button" className="link-button" disabled={disabled} onClick={onClear}>不用模版</button></>
    :<><span className="hint">没有套用模版。套一个成熟模版，结构、版式和节奏都有了。</span>
      <button type="button" className="link-button" disabled={disabled} onClick={onPick}>选模版</button></>}
  </div>;
}

export function TemplatePicker({open,angle,current,onPick,onClose,topicId}:{open:boolean;angle?:string|null;current?:string;onPick:(t:Template)=>void;onClose:()=>void;topicId?:string}){
  const [library,setLibrary]=useState<TemplateLibrary|null>(null),[error,setError]=useState('');
  useEffect(()=>{if(open&&!library)request<TemplateLibrary>('/api/templates').then(setLibrary).catch(e=>setError(e instanceof Error?e.message:'读取模版失败'));},[open,library]);
  const list=library?recommended([...library.templates,...library.own],angle):[];
  return <Modal open={open} onClose={onClose} title="选一个模版" maxWidth="1000px">
    <div className="tpl-picker">
      <p className="hint">按这个选题的讲法排在前面。想看每一章的示例画面，去 <Link href={'/templates'+(topicId?'?topic='+encodeURIComponent(topicId):'')}>模版库</Link>。</p>
      {error&&<p role="alert" className="error">{error}</p>}
      {!library&&!error&&<p role="status">正在读取模版…</p>}
      {library&&<div className="tpl-grid">{list.map(t=><TemplateCard key={t.id} template={t} layouts={library.layouts} selected={t.id===current} compact>
        <button type="button" className="primary" disabled={t.id===current} onClick={()=>onPick(t)}>{t.id===current?'正在使用':'用这个'}</button>
      </TemplateCard>)}</div>}
    </div>
  </Modal>;
}
