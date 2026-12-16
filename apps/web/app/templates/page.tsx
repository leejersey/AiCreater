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
import {MotionGallery,ThemeGallery} from './StyleGallery';
import {RecreateModal} from './RecreateModal';

const VIEWS=[{id:'templates',label:'模版'},{id:'themes',label:'主题'},{id:'motion',label:'动效'}] as const;

export default function Templates(){
  const router=useRouter(),toast=useToast(),confirm=useConfirm();
  const [library,setLibrary]=useState<TemplateLibrary|null>(null),[error,setError]=useState('');
  const [category,setCategory]=useState(''),[pending,setPending]=useState<string|null>(null);
  const [view,setView]=useState<typeof VIEWS[number]['id']>('templates'),[recreating,setRecreating]=useState(false);
  const load=()=>request<TemplateLibrary>('/api/templates').then(setLibrary).catch(e=>setError(e instanceof Error?e.message:'读取模版失败'));
  useEffect(()=>{void load();setPending(readPendingTemplate()?.id??null);},[]);
  function use(t:Template){
    writePendingTemplate({id:t.id,name:t.name});setPending(t.id);
    toast(`已选模版「${t.name}」：定下选题后，文稿会按它的结构写`,{variant:'success'});router.push('/studio');
  }
  async function remove(t:Template){
    if(!await confirm({title:`删除模版「${t.name}」`,message:'已经用它做的视频不受影响（视频里保存了模版的副本）。',confirmText:'删除',variant:'danger'}))return;
    try{await request('/api/templates/'+encodeURIComponent(t.id)+'/delete',{});toast('已删除模版',{variant:'info'});void load();}
    catch(e){toast(e instanceof Error?e.message:'删除失败',{variant:'error'});}
  }
  const shown=(list:Template[])=>list.filter(t=>!category||t.categories.includes(category));
  const totalCount=library?library.templates.length+library.own.length:0;
  return <main className="tpl-page dk-tpl-page">
    <header className="dk-lib-head dk-tpl-head">
      <div className="dk-tpl-head-copy">
        <div className="dk-lib-title-row">
          <h1>模版</h1>
          {library&&<span className="dk-count-tag">{totalCount}</span>}
        </div>
        <p className="dk-tpl-sub">每个模版是一支视频的完整结构与版式组合：选定后文稿按结构生成，画面按版式免费渲染且文字随时可改。</p>
      </div>
      <div className="dk-lib-head-actions">
        <button type="button" className="dk-btn-primary" onClick={()=>setRecreating(true)}>复刻爆款</button>
      </div>
    </header>
    <RecreateModal open={recreating} onClose={()=>setRecreating(false)}/>
    <div className="dk-segmented style-views" role="tablist" aria-label="模版库视图">
      {VIEWS.map(v=><button key={v.id} type="button" role="tab" aria-selected={view===v.id} className={`dk-seg-btn${view===v.id?' is-active':''}`} onClick={()=>setView(v.id)}>{v.label}</button>)}
    </div>
    {view==='themes'&&<ThemeGallery/>}
    {view==='motion'&&<MotionGallery/>}
    {view==='templates'&&error&&<p role="alert" className="dk-alert-bar">{error}</p>}
    {view==='templates'&&pending&&library&&<div className="tpl-pending dk-carry-banner" role="status">已选模版「{[...library.templates,...library.own].find(t=>t.id===pending)?.name??pending}」，下一个选题会套用它。
      <button type="button" className="link-button" onClick={()=>{writePendingTemplate(null);setPending(null);}}>取消选择</button></div>}
    {view==='templates'&&library&&<>
      <div className="tpl-filters dk-segmented" role="group" aria-label="按类型筛选">
        <button type="button" className={`dk-seg-btn${!category?' is-active':''}`} aria-pressed={!category} onClick={()=>setCategory('')}>全部</button>
        {library.categories.map(c=><button key={c} type="button" className={`dk-seg-btn${category===c?' is-active':''}`} aria-pressed={category===c} onClick={()=>setCategory(c)}>{c}</button>)}
      </div>
      <div className="tpl-grid">{shown(library.templates).map(t=><TemplateCard key={t.id} template={t} layouts={library.layouts} selected={pending===t.id}>
        <button type="button" className="dk-btn-primary tpl-use-btn" onClick={()=>use(t)}>用这个模版</button>
      </TemplateCard>)}</div>
      <section className="tpl-own" aria-label="我的模版">
        <div className="dk-section-head">
          <div className="dk-section-title-row">
            <h2>我的模版</h2>
            <span className="dk-count-tag">{library.own.length}</span>
          </div>
        </div>
        {!library.own.length?<div className="dk-empty-filter">
          <p>点右上角「复刻爆款」把一支参考视频的风格存进库，或在「灵感 → 对标拆解」确认一条爆款公式后「存为模版」。</p>
        </div>
        :<div className="tpl-grid">{shown(library.own).map(t=><TemplateCard key={t.id} template={t} layouts={library.layouts} selected={pending===t.id}>
          <button type="button" className="dk-btn-primary tpl-use-btn" onClick={()=>use(t)}>用这个模版</button>
          <button type="button" className="dk-btn-ghost" onClick={()=>void remove(t)}>删除</button>
        </TemplateCard>)}</div>}
      </section>
      {!!library.shared?.length&&<section className="tpl-own" aria-label="大家的模版">
        <div className="dk-section-head"><div className="dk-section-title-row"><h2>大家的模版</h2><span className="dk-count-tag">{library.shared.length}</span></div></div>
        <div className="tpl-grid">{shown(library.shared).map(t=><TemplateCard key={t.id} template={t} layouts={library.layouts} selected={pending===t.id}>
          <button type="button" className="dk-btn-primary tpl-use-btn" onClick={()=>use(t)}>用这个模版</button>
        </TemplateCard>)}</div>
      </section>}
    </>}
    {view==='templates'&&!library&&!error&&<div className="dk-grid dk-grid-3" role="status" aria-label="正在读取模版">
      {[0,1,2].map(i=><article key={i} className="dk-card-skeleton" aria-hidden="true">
        <div className="skeleton-box skeleton-thumb"/>
        <div className="dk-card-skeleton-body">
          <div className="skeleton-box skeleton-title"/>
          <div className="skeleton-box skeleton-meta"/>
        </div>
      </article>)}
    </div>}
  </main>;
}
