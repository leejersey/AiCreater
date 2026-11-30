'use client';
// 热点墙: what is hot on X, 抖音, GitHub, YouTube (and B站 / HN) by type, the inspiration basket, divergence into topic
// cards and 「定下这个选题」 — the start of every video.
import {useEffect,useRef,useState} from 'react';
import {request} from '../../lib/editor';
import {useAccount} from '../AccountSession';
import {useConfirm} from '../ConfirmContext';
import {useToast} from '../ToastContext';
import {IdeaCards} from './IdeaCards';
import {loadActivePersonaId,loadPersonas} from '../../lib/manuscript-tools';
import {costHint} from '../../lib/tasks';
import {parseKeywords,type CreatorProfile,type FeedResponse,type TopicFeed} from '../../lib/studio';
import {SUGGESTED_KEYWORDS} from '../../lib/sample';
import {ago,type Basket,type HotColumn,type HotItem,type HotMeta,type HotSource,type HotView} from '../../lib/hot';
import {Sparkles,Spinner,RefreshCw,AlertCircle,Search,Plus,X,Check} from '../Icons';

type ColumnState={column:HotColumn|null;loading:boolean;error:string};
const MORE:HotSource[]=['bilibili','hackernews'];

export function HotWall({view,onView,onChoose}:{view:HotView;onView:(v:HotView)=>void;onChoose:(body:Record<string,unknown>)=>Promise<void>}){
  const userId=useAccount().user?.id,toast=useToast(),confirm=useConfirm();
  const [meta,setMeta]=useState<HotMeta|null>(null),[columns,setColumns]=useState<Record<string,ColumnState>>({});
  const [basket,setBasket]=useState<Basket>({items:[],max:8}),[feed,setFeed]=useState<TopicFeed|null>(null);
  const [busy,setBusy]=useState(''),[error,setError]=useState(''),[more,setMore]=useState(false),[q,setQ]=useState(view.q);
  const [profile,setProfile]=useState<CreatorProfile|null>(null),[keywords,setKeywords]=useState(''),[auto,setAuto]=useState(false),[editing,setEditing]=useState(false);
  const cardsRef=useRef<HTMLDivElement>(null),generation=useRef(0);
  const label=meta?.categories.find(c=>c.id===view.category)?.label??'AI';
  const needsKeywords=view.category==='mine'&&!profile?.keywords.length;

  async function run(kind:string,fn:()=>Promise<void>){setBusy(kind);setError('');try{await fn();}catch(e){setError(e instanceof Error?e.message:'操作失败');}finally{setBusy('');}}
  useEffect(()=>{
    void Promise.all([request<HotMeta>('/api/studio/hot/meta'),request<Basket>('/api/studio/basket'),request<FeedResponse>('/api/studio/topics'),request<CreatorProfile>('/api/studio/profile')])
      .then(([m,b,f,p])=>{setMeta(m);setBasket(b);setFeed(f.feed);setProfile(p);setKeywords(p.keywords.join('，'));setAuto(p.daily_auto);})
      .catch(e=>setError(e instanceof Error?e.message:'读取失败'));
  },[]);
  const shownSources=(meta?.sources??[]).filter(s=>s.main||(more&&MORE.includes(s.id))).map(s=>s.id);
  function load(sources:HotSource[],force=false){
    const turn=++generation.current;
    setColumns(c=>({...c,...Object.fromEntries(sources.map(s=>[s,{column:c[s]?.column??null,loading:true,error:''}]))}));
    for(const source of sources){
      const params=new URLSearchParams({source,category:view.category,window:view.window,...(view.q?{q:view.q}:{}),...(force?{force:'true'}:{})});
      // A GET here gets a longer deadline: a column may be fetched from its source (several seconds).
      request<HotColumn>('/api/studio/hot?'+params,undefined,'GET',AbortSignal.timeout(45000))
        .then(column=>{if(turn===generation.current)setColumns(c=>({...c,[source]:{column,loading:false,error:''}}));})
        .catch(e=>{if(turn===generation.current)setColumns(c=>({...c,[source]:{column:null,loading:false,error:e instanceof Error?e.message:'读取失败'}}));});
    }
  }
  useEffect(()=>{if(meta&&!needsKeywords)load(shownSources);},[meta,view.category,view.window,view.q,more,needsKeywords]);
  useEffect(()=>setQ(view.q),[view.q]);

  const inBasket=(id:string)=>basket.items.some(i=>i.id===id);
  const toggleBasket=(item:HotItem)=>run('basket',async()=>{
    if(inBasket(item.id)){setBasket(await request<Basket>('/api/studio/basket/'+item.id+'/remove',{}));return;}
    const {used:_used,...snapshot}=item;void _used;
    setBasket(await request<Basket>('/api/studio/basket',{item:snapshot}));
  });
  const persona=()=>{const a=loadPersonas(userId).find(p=>p.id===loadActivePersonaId(userId));return a?{name:a.name,audience_call:a.audience_call,tone:a.tone}:undefined;};
  async function diverge(body:Record<string,unknown>,what:string,count:string){
    const hint=await costHint(request,['studio_ideas']);
    if(!await confirm({title:'发散选题',message:`${what}发散出 ${count} 张选题卡（调用一次模型，计费，约半分钟）。${hint?'\n\n'+hint:''}`,confirmText:'开始发散'}))return;
    await run('ideas',async()=>{
      const p=persona();
      const made=await request<TopicFeed&{ideas_left:number}>('/api/studio/ideas',{...body,label,...(p?{persona:p}:{})});
      setFeed(made);toast(`已发散出 ${made.cards.length} 张选题卡`,{variant:'success'});
      requestAnimationFrame(()=>cardsRef.current?.scrollIntoView({behavior:'smooth',block:'start'}));
    });
  }
  const refresh=()=>run('refresh',async()=>{
    if(!await confirm({title:'刷新热点',message:`重新抓取当前类型的各来源热点（X 和 YouTube 走检索，会消耗 Tavily 额度）。热点每 ${meta?.cache_minutes??120} 分钟会自动更新；今天还能手动刷新 ${meta?.refreshes_left??0} 次。`,confirmText:'刷新'}))return;
    const left=await request<{refreshes_left:number}>('/api/studio/hot/refresh',{});
    setMeta(m=>m&&{...m,refreshes_left:left.refreshes_left});load(shownSources,true);
  });
  const star=(index:number,starred:boolean)=>run('star',async()=>{if(!feed)return;setFeed(await request<TopicFeed>('/api/studio/topics/'+feed.id+'/star',{index,starred}));});
  const parsed=parseKeywords(keywords);
  const saveProfile=()=>run('profile',async()=>{const p=await request<CreatorProfile>('/api/studio/profile',{keywords:parsed,daily_auto:auto});
    setProfile(p);setMeta(m=>m&&{...m,keywords:p.keywords});setEditing(false);toast('已保存「我的领域」',{variant:'success'});});

  return <div className="hot-layout">
    <div className="hot-main">
      {error&&<p role="alert" className="error"><AlertCircle size={14}/> {error}</p>}
      <div className="hot-filters">
        <div className="hot-chips" role="radiogroup" aria-label="热点类型">
          {(meta?.categories??[]).map(c=><button key={c.id} type="button" role="radio" aria-checked={view.category===c.id&&!view.q}
            className={`hot-chip${view.category===c.id&&!view.q?' active':''}`} onClick={()=>onView({...view,category:c.id,q:''})}>{c.label}</button>)}
          <button type="button" className="link-button" onClick={()=>setEditing(e=>!e)}>{editing?'收起':'编辑我的领域'}</button>
        </div>
        <form className="hot-search" onSubmit={e=>{e.preventDefault();onView({...view,q:q.trim()});}}>
          <Search size={14}/><input value={q} maxLength={60} placeholder="加一个关键词，例如 MCP、Cursor" aria-label="临时关键词" onChange={e=>setQ(e.target.value)}/>
          {view.q&&<button type="button" className="link-button" onClick={()=>onView({...view,q:''})}>清除「{view.q}」</button>}
        </form>
        <div className="hot-chips" role="radiogroup" aria-label="时间范围">
          {(meta?.windows??[]).map(w=><button key={w.id} type="button" role="radio" aria-checked={view.window===w.id} className={`hot-chip${view.window===w.id?' active':''}`}
            onClick={()=>onView({...view,window:w.id})}>{w.label}</button>)}
          <button type="button" className="hot-refresh" disabled={!!busy||!meta||meta.refreshes_left<=0||needsKeywords} onClick={()=>void refresh()}>
            {busy==='refresh'?<Spinner size={13} className="icon-spin"/>:<RefreshCw size={13}/>} 刷新</button>
          <span className="hint">热点每 2 小时自动更新 · 今天还能手动刷新 {meta?.refreshes_left??0} 次</span>
        </div>
      </div>

      {(editing||needsKeywords)&&<div className="topics-profile">
        <label>我的领域关键词（用逗号分隔，最多 10 个）
          <input value={keywords} maxLength={220} disabled={!profile} onChange={e=>setKeywords(e.target.value)} placeholder="例如：RAG，AI Agent，大模型应用"/>
        </label>
        {!parsed.length&&<div className="keyword-suggest"><span className="hint">不知道填什么？点一下加入：</span>
          {SUGGESTED_KEYWORDS.map(k=><button key={k} type="button" className="research-pill" onClick={()=>setKeywords(v=>parseKeywords(v+'，'+k).join('，'))}>{k}</button>)}</div>}
        <label className="review-toggle"><input type="checkbox" checked={auto} disabled={!profile} onChange={e=>setAuto(e.target.checked)}/>每天 7 点后用这些关键词的热点自动发散一次（计费）</label>
        <button type="button" disabled={!parsed.length||!!busy} onClick={()=>void saveProfile()}>{busy==='profile'?'保存中…':'保存'}</button>
      </div>}

      {!needsKeywords&&<div className="hot-columns">
        {shownSources.map(source=>{
          const state=columns[source],column=state?.column,info=meta?.sources.find(s=>s.id===source);
          return <section key={source} className={`hot-column hot-${source}`} aria-label={info?.label}>
            <header><b>{info?.label}</b>
              {column?.via==='search'&&<span className="hot-badge" title={column.message}>检索结果</span>}
              {column?.status==='ok'&&column.via==='api'&&column.message&&<span className="hot-badge">{column.message}</span>}
              {column?.fetched_at&&<small>{ago(column.fetched_at)}更新</small>}</header>
            {state?.loading&&!column?<div className="hot-skeleton" aria-hidden="true">{[0,1,2,3].map(i=><i key={i}/>)}</div>
             :state?.error?<p className="hot-empty">{state.error} <button type="button" className="link-button" onClick={()=>load([source])}>重试</button></p>
             :column?.status==='needs_config'?<p className="hot-empty">{column.message}</p>
             :column?.status==='error'?<p className="hot-empty">{column.message} <button type="button" className="link-button" onClick={()=>load([source],true)}>重试</button></p>
             :!column?.items.length?<p className="hot-empty">这个类型暂时没有热点，换个类型或关键词试试。</p>
             :<ol className="hot-items">{column.items.map(item=><li key={item.id} className={item.used?'used':undefined}>
               <a href={item.url||undefined} target="_blank" rel="noreferrer noopener" className="hot-title" title={item.title}>{item.title}</a>
               {item.summary&&<p className="hot-summary">{item.summary}</p>}
               <div className="hot-meta">{[item.author,item.metrics,ago(item.published_at)].filter(Boolean).join(' · ')}{item.used&&<span className="hot-used">已用过</span>}</div>
               <div className="hot-actions">
                 <button type="button" className={`hot-act${inBasket(item.id)?' on':''}`} disabled={!!busy||(!inBasket(item.id)&&basket.items.length>=basket.max)}
                   title={inBasket(item.id)?'移出灵感篮':basket.items.length>=basket.max?'灵感篮满了':'收进灵感篮，之后一起发散'} onClick={()=>void toggleBasket(item)}>
                   {inBasket(item.id)?<><Check size={12}/> 在篮中</>:<><Plus size={12}/> 灵感篮</>}</button>
                 <button type="button" className="hot-act" disabled={!!busy} title="只用这一条发散出 3 个选题（计费）"
                   onClick={()=>void diverge({item:(({used:_u,...rest})=>rest)(item)},`用「${item.title.slice(0,30)}」`,'3')}><Sparkles size={12}/> 发散</button>
               </div>
             </li>)}</ol>}
          </section>;
        })}
      </div>}
      {!needsKeywords&&<button type="button" className="link-button hot-more" onClick={()=>setMore(m=>!m)}>{more?'收起更多来源':'更多来源：B站热门 · Hacker News ▸'}</button>}

      <div ref={cardsRef}>
        {busy==='ideas'&&<p className="hint"><Spinner size={13} className="icon-spin"/> 正在发散选题…</p>}
        {feed?<IdeaCards feed={feed} sources={feed.sources} busy={!!busy} onStar={star} onChoose={index=>void run('choose',()=>onChoose({origin:'card',feed_id:feed.id,index}))}/>
          :<p className="hint idea-cards-empty">看到感兴趣的热点，收进灵感篮后点「用这些发散」，或在单条热点上点「发散」，选题卡会出现在这里。</p>}
      </div>
    </div>

    <aside className="hot-basket" aria-label="灵感篮">
      <header><b>灵感篮</b><span className="hint">{basket.items.length}/{basket.max}</span>
        {basket.items.length>0&&<button type="button" className="link-button" disabled={!!busy} onClick={()=>void run('basket',async()=>setBasket(await request<Basket>('/api/studio/basket/*/remove',{})))}>清空</button>}</header>
      {!basket.items.length?<p className="hint">从热点墙收几条进来：可以跨平台混搭，一起发散会更有新意。</p>:
      <ul>{basket.items.map(i=><li key={i.id}><span className={`hot-dot hot-${i.source}`}/><a href={i.url||undefined} target="_blank" rel="noreferrer noopener" title={i.title}>{i.title}</a>
        <button type="button" className="icon-button" aria-label="移出灵感篮" disabled={!!busy} onClick={()=>void toggleBasket(i)}><X size={12}/></button></li>)}</ul>}
      <button type="button" className="btn-accent hot-diverge" disabled={!!busy||!basket.items.length}
        onClick={()=>void diverge({item_ids:basket.items.map(i=>i.id)},`用灵感篮里的 ${basket.items.length} 条热点`,basket.items.length===1?'3–4':'4–6')}>
        {busy==='ideas'?<Spinner size={13} className="icon-spin"/>:<Sparkles size={13}/>} 用这些发散（计费）</button>
    </aside>
  </div>;
}
