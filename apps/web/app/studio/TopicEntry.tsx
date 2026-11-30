'use client';
// The other two ways to choose a topic: 「我已经有选题」 (typed in, optionally with basket items as evidence) and
// 「从文章开始」 (an article becomes the topic; the manuscript page turns it into a script). Both record a chosen topic.
import {useEffect,useState} from 'react';
import {Modal} from '../Modal';
import {request} from '../../lib/editor';
import type {Basket} from '../../lib/hot';
import type {Formula} from '../../lib/studio';

export function ManualTopicModal({open,formula,onClose,onChoose}:{open:boolean;formula?:Formula|null;onClose:()=>void;onChoose:(body:Record<string,unknown>)=>Promise<void>}){
  const [title,setTitle]=useState(''),[notes,setNotes]=useState(''),[basket,setBasket]=useState<Basket|null>(null),[picked,setPicked]=useState<string[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{if(!open)return;setError('');request<Basket>('/api/studio/basket').then(b=>{setBasket(b);setPicked(b.items.map(i=>i.id));}).catch(()=>setBasket({items:[],max:8}));},[open]);
  async function submit(){
    setBusy(true);setError('');
    try{await onChoose({origin:'manual',title:title.trim(),notes:notes.trim(),item_ids:picked});}
    catch(e){setError(e instanceof Error?e.message:'保存失败');setBusy(false);}
  }
  return <Modal open={open} onClose={onClose} title="我已经有选题" maxWidth="640px"
    footer={<><button type="button" className="btn-modal-cancel" onClick={onClose}>取消</button>
      <button type="button" className="btn-modal-confirm primary" disabled={busy||!title.trim()} onClick={()=>void submit()}>{busy?'正在保存…':'定下这个选题 →'}</button></>}>
    {error&&<p role="alert" className="error">{error}</p>}
    <label>选题 *<input autoFocus maxLength={80} value={title} onChange={e=>setTitle(e.target.value)} placeholder="例如：为什么 RAG 总是答非所问"/></label>
    <label>补充想法（可选）<textarea rows={3} maxLength={300} value={notes} onChange={e=>setNotes(e.target.value)} placeholder="讲给谁、想达到什么、想避开什么"/></label>
    {!!basket?.items.length&&<fieldset className="topic-entry-basket"><legend>把灵感篮里的热点作为依据（文稿只用这些事实，审核按它溯源）</legend>
      {basket.items.map(i=><label key={i.id} className="review-toggle"><input type="checkbox" checked={picked.includes(i.id)}
        onChange={()=>setPicked(p=>p.includes(i.id)?p.filter(x=>x!==i.id):[...p,i.id])}/>{i.title}</label>)}</fieldset>}
    {formula&&<p className="hint">会一起带上爆款公式「{formula.name}」（{formula.steps.length} 步）。</p>}
    <p className="hint">定下后进入文稿：可以先发散方向、排大纲，再生成文稿。</p>
  </Modal>;
}

export function ArticleTopicModal({open,onClose,onChoose}:{open:boolean;onClose:()=>void;onChoose:(body:Record<string,unknown>)=>Promise<void>}){
  const [title,setTitle]=useState(''),[text,setText]=useState(''),[url,setUrl]=useState(''),[busy,setBusy]=useState(''),[error,setError]=useState('');
  async function extract(){
    setBusy('extract');setError('');
    try{const res=await request<{item:{title:string;content:string}}>('/api/research/extract',{url:url.trim()});
      if(res.item?.content){if(!title.trim()&&res.item.title)setTitle(res.item.title.slice(0,80));setText(res.item.content.slice(0,25000));setUrl('');}}
    catch(e){setError(e instanceof Error?e.message:'链接提取失败，可以直接粘贴正文');}
    finally{setBusy('');}
  }
  function readFile(file:File|null){
    if(!file)return;
    if(file.size>512*1024){setError('文件超过 512KB，请节选核心内容粘贴');return;}
    const reader=new FileReader();
    reader.onload=()=>{setText(String(reader.result??'').slice(0,25000));if(!title.trim())setTitle(file.name.replace(/\.(md|txt)$/i,'').slice(0,80));};
    reader.readAsText(file,'utf-8');
  }
  async function submit(){
    setBusy('save');setError('');
    try{await onChoose({origin:'article',title:title.trim(),text});}
    catch(e){setError(e instanceof Error?e.message:'保存失败');setBusy('');}
  }
  return <Modal open={open} onClose={onClose} title="从文章开始" maxWidth="760px"
    footer={<><button type="button" className="btn-modal-cancel" onClick={onClose}>取消</button>
      <button type="button" className="btn-modal-confirm primary" disabled={!!busy||text.trim().length<20} onClick={()=>void submit()}>{busy==='save'?'正在保存…':'用这篇文章定选题 →'}</button></>}>
    {error&&<p role="alert" className="error">{error}</p>}
    <div className="idea-custom"><input value={url} maxLength={500} placeholder="贴文章链接（公众号 / 博客 / B站 / YouTube），自动提取正文" onChange={e=>setUrl(e.target.value)}/>
      <button type="button" disabled={!!busy||!/^https?:\/\//.test(url.trim())} onClick={()=>void extract()}>{busy==='extract'?'提取中…':'提取'}</button></div>
    <label>选题（可选，默认用第一行）<input maxLength={80} value={title} onChange={e=>setTitle(e.target.value)}/></label>
    <label>文章正文 *（20–25000 字）<textarea rows={10} maxLength={25000} value={text} onChange={e=>setText(e.target.value)} placeholder="粘贴文章或笔记…"/></label>
    <label className="link-button topic-entry-file">导入 .md / .txt 文件<input type="file" accept=".md,.txt,text/plain,text/markdown" hidden onChange={e=>readFile(e.target.files?.[0]??null)}/></label>
    <p className="hint">定下后进入文稿页，点「按文章生成文稿」把它改写成视频脚本（计费）。</p>
  </Modal>;
}
