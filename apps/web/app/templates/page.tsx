'use client';
// 模版库: whole-video templates (structure, layouts, theme, pacing), built in or the creator's own. Picking one before a
// topic keeps it in this browser: the next topic's manuscript applies it.
import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import {request} from '../../lib/editor';
import {readPendingTemplate,writePendingTemplate,type Template,type TemplateLibrary} from '../../lib/layouts';
import {useConfirm} from '../ConfirmContext';
import {useToast} from '../ToastContext';
import {TemplateCard} from './TemplateCard';

export default function Templates(){
  const router=useRouter(),toast=useToast(),confirm=useConfirm();
  const [library,setLibrary]=useState<TemplateLibrary|null>(null),[error,setError]=useState('');
  const [category,setCategory]=useState(''),[pending,setPending]=useState<string|null>(null);
  const load=()=>request<TemplateLibrary>('/api/templates').then(setLibrary).catch(e=>setError(e instanceof Error?e.message:'读取模版失败'));
  useEffect(()=>{void load();setPending(readPendingTemplate()?.id??null);},[]);
  function use(t:Template){
    // Opened from a topic's manuscript (?topic=…): go straight back with the template; otherwise choose a topic first.
    const topic=new URLSearchParams(window.location.search).get('topic');
    writePendingTemplate({id:t.id,name:t.name});setPending(t.id);
    if(topic)router.push('/courses/new?topic='+encodeURIComponent(topic));
    else{toast(`已选模版「${t.name}」：定下选题后，文稿会按它的结构写`,{variant:'success'});router.push('/studio');}
  }
  async function remove(t:Template){
    if(!await confirm({title:`删除模版「${t.name}」`,message:'已经用它做的视频不受影响（视频里保存了模版的副本）。',confirmText:'删除',variant:'danger'}))return;
    try{await request('/api/templates/'+encodeURIComponent(t.id)+'/delete',{});toast('已删除模版',{variant:'info'});void load();}
    catch(e){toast(e instanceof Error?e.message:'删除失败',{variant:'error'});}
  }
  const shown=(list:Template[])=>list.filter(t=>!category||t.categories.includes(category));
  return <main className="tpl-page">
    <h1>模版</h1>
    <p className="hint">每个模版是一支视频的完整做法：分几段、每段讲什么、用什么版式、什么主题和节奏。选一个模版，文稿按它的结构写，画面按它的版式出（免费，文字可直接改）。</p>
    {error&&<p role="alert" className="error">{error}</p>}
    {pending&&library&&<div className="tpl-pending" role="status">已选模版「{[...library.templates,...library.own].find(t=>t.id===pending)?.name??pending}」，下一个选题会套用它。
      <button type="button" className="link-button" onClick={()=>{writePendingTemplate(null);setPending(null);}}>取消选择</button></div>}
    {library&&<>
      <div className="tpl-filters" role="group" aria-label="按类型筛选">
        <button type="button" aria-pressed={!category} onClick={()=>setCategory('')}>全部</button>
        {library.categories.map(c=><button key={c} type="button" aria-pressed={category===c} onClick={()=>setCategory(c)}>{c}</button>)}
      </div>
      <div className="tpl-grid">{shown(library.templates).map(t=><TemplateCard key={t.id} template={t} layouts={library.layouts} selected={pending===t.id}>
        <button type="button" className="primary" onClick={()=>use(t)}>用这个模版</button>
      </TemplateCard>)}</div>
      <section className="tpl-own" aria-label="我的模版"><h2>我的模版</h2>
        {!library.own.length?<p className="hint">在「选题 → 对标拆解」里确认一条爆款公式后，可以「存为模版」，之后在这里反复使用。</p>
        :<div className="tpl-grid">{shown(library.own).map(t=><TemplateCard key={t.id} template={t} layouts={library.layouts} selected={pending===t.id}>
          <button type="button" className="primary" onClick={()=>use(t)}>用这个模版</button>
          <button type="button" onClick={()=>void remove(t)}>删除</button>
        </TemplateCard>)}</div>}
      </section>
    </>}
    {!library&&!error&&<p role="status">正在读取模版…</p>}
  </main>;
}
