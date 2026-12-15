'use client';
// 选题: every video starts here. 热点 (the hot wall, the basket and topic cards), 对标拆解 (breakdowns and formulas) and
// 我的选题; 「我已经有选题」 and 「从文章开始」 are the quick ways in. Choosing a topic records it and opens the manuscript.
import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import {request} from '../../lib/editor';
import {useToast} from '../ToastContext';
import {FlowBar} from '../CourseSteps';
import {HotWall} from './HotWall';
import {Breakdowns} from './Breakdowns';
import {MyTopics} from './MyTopics';
import {ArticleTopicModal,ManualTopicModal} from './TopicEntry';
import {DEFAULT_VIEW,readView,writeView,type ChosenTopic,type HotView} from '../../lib/hot';
import type {Formula} from '../../lib/studio';
import {readPendingTemplate,writePendingTemplate,type PendingTemplate} from '../../lib/layouts';
import Link from 'next/link';
import {startVideo,topicAsk} from '../QuickStart';

const TABS:{id:HotView['tab'];label:string}[]=[{id:'hot',label:'热点'},{id:'breakdowns',label:'对标拆解'},{id:'mine',label:'我的选题'}];


export default function Studio(){
  const router=useRouter(),toast=useToast();
  const [view,setView]=useState<HotView>(DEFAULT_VIEW),[ready,setReady]=useState(false);
  const [entry,setEntry]=useState<''|'manual'|'article'>(''),[formula,setFormula]=useState<Formula|null>(null);
  const [template,setTemplate]=useState<PendingTemplate|null>(null);
  useEffect(()=>setTemplate(readPendingTemplate()),[]);
  // The view lives in the address, so a reload or going back keeps the tab, type, window and keyword.
  // A formula picked in 对标拆解 is kept on the server until the next chosen topic takes it.
  useEffect(()=>{request<{formula:Formula|null}>('/api/studio/formula/carry').then(r=>setFormula(r.formula)).catch(()=>{});},[]);
  useEffect(()=>{const read=()=>setView(readView(window.location.search));read();setReady(true);
    window.addEventListener('popstate',read);return()=>window.removeEventListener('popstate',read);},[]);
  function change(next:HotView){setView(next);window.history.pushState(null,'',window.location.pathname+writeView(next));}
  async function choose(body:Record<string,unknown>){
    const carried=body.origin!=='article'?formula:null;
    const topic=await request<ChosenTopic>('/api/studio/chosen',{...body,...(carried?{formula:carried}:{})});
    if(carried)await request('/api/studio/formula/carry',{formula:null}).catch(()=>{});
    // The topic becomes a project; the agent on the project page takes it from there (template picked in advance included).
    const pending=readPendingTemplate();writePendingTemplate(null);
    const full=topic.origin==='article'?await request<ChosenTopic>('/api/studio/chosen/'+topic.id+'?article=true').catch(()=>topic):topic;
    router.push(await startVideo(topicAsk(full),{topic_id:topic.id,...(pending?{template_id:pending.id}:{})},topic.title));
  }
  async function useFormula(f:Formula){
    setFormula((await request<{formula:Formula|null}>('/api/studio/formula/carry',{formula:f})).formula);change({...view,tab:'hot'});
    toast(`已选公式「${f.name}」：定下选题时会一起带上`,{variant:'success'});
  }
  return <main className="studio-page dk-studio-hub">
    <div className="studio-topbar dk-hub-head">
      <div className="studio-title-group dk-hub-title-row">
        <h1>灵感与选题</h1>
        <FlowBar current={0}/>
      </div>
      <div className="studio-topbar-actions dk-hub-actions">
        <button type="button" className="dk-btn-secondary" onClick={()=>setEntry('manual')}>我已经有选题</button>
        <button type="button" className="dk-btn-primary" onClick={()=>setEntry('article')}>从文章开始</button>
      </div>
    </div>
    {formula&&<p className="hint formula-carried dk-carry-banner">已选爆款公式「{formula.name}」（{formula.steps.length} 步），定下选题时会一起带上。
      <button type="button" className="link-button" onClick={()=>void request('/api/studio/formula/carry',{formula:null}).then(()=>setFormula(null))}>不带了</button></p>}
    {template?<p className="hint formula-carried dk-carry-banner">已选模版「{template.name}」：定下选题后，文稿按它的结构写、画面按它的版式出。
      <button type="button" className="link-button" onClick={()=>{writePendingTemplate(null);setTemplate(null);}}>不用模版</button></p>
      :<p className="hint formula-carried dk-carry-tip">想按成熟结构做？先去 <Link href="/templates">模版库</Link> 挑一个，或写文稿时再选。</p>}
    <div className="studio-tabs dk-hub-tabs" role="tablist">
      {TABS.map(t=><button key={t.id} role="tab" aria-selected={view.tab===t.id} className={`studio-tab${view.tab===t.id?' active':''}`} onClick={()=>change({...view,tab:t.id})}>{t.label}</button>)}
    </div>
    {ready&&view.tab==='hot'&&<HotWall view={view} onView={change} onChoose={choose} formula={formula}/>}
    {ready&&view.tab==='breakdowns'&&<Breakdowns onUseFormula={f=>void useFormula(f)}/>}
    {ready&&view.tab==='mine'&&<MyTopics/>}
    <ManualTopicModal open={entry==='manual'} formula={formula} onClose={()=>setEntry('')} onChoose={choose}/>
    <ArticleTopicModal open={entry==='article'} onClose={()=>setEntry('')} onChoose={choose}/>
  </main>;
}
