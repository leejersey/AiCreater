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
import {DEFAULT_VIEW,FORMULA_KEY,readView,writeView,type ChosenTopic,type HotView} from '../../lib/hot';
import {isFormula,type Formula} from '../../lib/studio';

const TABS:{id:HotView['tab'];label:string}[]=[{id:'hot',label:'热点'},{id:'breakdowns',label:'对标拆解'},{id:'mine',label:'我的选题'}];

function readFormula():Formula|null{
  try{const v=JSON.parse(sessionStorage.getItem(FORMULA_KEY)??'null');return isFormula(v)?v:null;}catch{return null;}
}

export default function Studio(){
  const router=useRouter(),toast=useToast();
  const [view,setView]=useState<HotView>(DEFAULT_VIEW),[ready,setReady]=useState(false);
  const [entry,setEntry]=useState<''|'manual'|'article'>(''),[formula,setFormula]=useState<Formula|null>(null);
  // The view lives in the address, so a reload or going back keeps the tab, type, window and keyword.
  useEffect(()=>{const read=()=>setView(readView(window.location.search));read();setReady(true);setFormula(readFormula());
    window.addEventListener('popstate',read);return()=>window.removeEventListener('popstate',read);},[]);
  function change(next:HotView){setView(next);window.history.pushState(null,'',window.location.pathname+writeView(next));}
  async function choose(body:Record<string,unknown>){
    const carried=body.origin!=='article'?readFormula():null;
    const topic=await request<ChosenTopic>('/api/studio/chosen',{...body,...(carried?{formula:carried}:{})});
    sessionStorage.removeItem(FORMULA_KEY);
    router.push('/courses/new?topic='+topic.id);
  }
  function useFormula(f:Formula){
    sessionStorage.setItem(FORMULA_KEY,JSON.stringify(f));setFormula(f);change({...view,tab:'hot'});
    toast(`已选公式「${f.name}」：定下选题时会一起带上`,{variant:'success'});
  }
  return <main className="studio-page">
    <div className="studio-topbar">
      <div className="studio-title-group"><h1 style={{fontSize:'18px',margin:0}}>选题</h1><FlowBar current={0}/></div>
      <div className="studio-topbar-actions">
        <button type="button" onClick={()=>setEntry('manual')}>我已经有选题</button>
        <button type="button" onClick={()=>setEntry('article')}>从文章开始</button>
      </div>
    </div>
    {formula&&<p className="hint formula-carried">已选爆款公式「{formula.name}」（{formula.steps.length} 步），定下选题时会一起带上。
      <button type="button" className="link-button" onClick={()=>{sessionStorage.removeItem(FORMULA_KEY);setFormula(null);}}>不带了</button></p>}
    <div className="studio-tabs" role="tablist">
      {TABS.map(t=><button key={t.id} role="tab" aria-selected={view.tab===t.id} className={`studio-tab${view.tab===t.id?' active':''}`} onClick={()=>change({...view,tab:t.id})}>{t.label}</button>)}
    </div>
    {ready&&view.tab==='hot'&&<HotWall view={view} onView={change} onChoose={choose}/>}
    {ready&&view.tab==='breakdowns'&&<Breakdowns onUseFormula={useFormula}/>}
    {ready&&view.tab==='mine'&&<MyTopics/>}
    <ManualTopicModal open={entry==='manual'} onClose={()=>setEntry('')} onChoose={choose}/>
    <ArticleTopicModal open={entry==='article'} onClose={()=>setEntry('')} onChoose={choose}/>
  </main>;
}
