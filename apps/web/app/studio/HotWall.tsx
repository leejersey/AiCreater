'use client';
// 热点墙: what is hot on X, 抖音, GitHub, YouTube (and B站 / HN) by type, the inspiration basket, divergence into topic
// cards (in the background) and 「定下这个选题」 — the start of every video.
import {useEffect,useRef,useState} from 'react';
import {request} from '../../lib/editor';
import {useApi} from '../../lib/useApi';
import {useAccount} from '../AccountSession';
import {useConfirm} from '../ConfirmContext';
import {useToast} from '../ToastContext';
import {IdeaCards} from './IdeaCards';
import {loadActivePersonaId,loadPersonas} from '../../lib/manuscript-tools';
import {costHint} from '../../lib/tasks';
import {parseKeywords,type CreatorProfile,type Formula,type TopicCard,type TopicFeed} from '../../lib/studio';
import {SUGGESTED_KEYWORDS} from '../../lib/sample';
import {ago,feedLabel,interleave,type Basket,type FeedSummary,type HotColumn,type HotItem,type HotMeta,type HotSource,type HotView,type IdeaJob} from '../../lib/hot';
import {Sparkles,Spinner,RefreshCw,AlertCircle,Search,Plus,X,Check,ChevronDown,ChevronUp} from '../Icons';

type ColumnState={column:HotColumn|null;loading:boolean;error:string};
type Starred={feed_id:string;index:number;day:string;card:TopicCard};
const MORE:HotSource[]=['bilibili','hackernews'];
const STARRED='starred';

export function HotWall({view,onView,onChoose,formula}:{view:HotView;onView:(v:HotView)=>void;onChoose:(body:Record<string,unknown>)=>Promise<void>;formula:Formula|null}){
  const userId=useAccount().user?.id,toast=useToast(),confirm=useConfirm();
  const [meta,setMeta]=useState<HotMeta|null>(null),[columns,setColumns]=useState<Record<string,ColumnState>>({});
  const [basket,setBasket]=useState<Basket>({items:[],max:8});
  const [feeds,setFeeds]=useState<FeedSummary[]>([]),[shown,setShown]=useState(''),[feed,setFeed]=useState<TopicFeed|null>(null),[starred,setStarred]=useState<Starred[]>([]);
  const [job,setJob]=useState<IdeaJob|null>(null),[fresh,setFresh]=useState<string|null>(null);
  const [busy,setBusy]=useState(''),[error,setError]=useState(''),[more,setMore]=useState(false),[q,setQ]=useState(view.q);
  const [mode,setMode]=useState<'split'|'all'>('split'),[hideUsed,setHideUsed]=useState(false),[openItem,setOpenItem]=useState<string|null>(null),[readme,setReadme]=useState<Record<string,string>>({});
  const [hint,setHint]=useState(''),[noteFor,setNoteFor]=useState<string|null>(null),[noteText,setNoteText]=useState('');
  const [profile,setProfile]=useState<CreatorProfile|null>(null),[keywords,setKeywords]=useState(''),[auto,setAuto]=useState(false),[editing,setEditing]=useState(false);
  const cardsRef=useRef<HTMLDivElement>(null),generation=useRef(0);
  const label=meta?.categories.find(c=>c.id===view.category)?.label??'AI';
  const needsKeywords=view.category==='mine'&&!profile?.keywords.length;
  const running=job?.state==='queued'||job?.state==='running';

  async function run(kind:string,fn:()=>Promise<void>){setBusy(kind);setError('');try{await fn();}catch(e){setError(e instanceof Error?e.message:'操作失败');}finally{setBusy('');}}
  async function loadFeeds(select?:string){
    const list=(await request<{feeds:FeedSummary[]}>('/api/studio/feeds')).feeds;setFeeds(list);
    const id=select??list[0]?.id;if(id)await showFeed(id);
  }
  async function showFeed(id:string){
    setShown(id);
    if(id===STARRED){setStarred((await request<{cards:Starred[]}>('/api/studio/starred')).cards);return;}
    setFeed(await request<TopicFeed>('/api/studio/feeds/'+id));
  }
  useEffect(()=>{
    void Promise.all([request<HotMeta>('/api/studio/hot/meta'),request<Basket>('/api/studio/basket'),request<CreatorProfile>('/api/studio/profile'),request<{job:IdeaJob|null}>('/api/studio/ideas/latest')])
      .then(([m,b,p,j])=>{setMeta(m);setBasket(b);setProfile(p);setKeywords(p.keywords.join('，'));setAuto(p.daily_auto);if(j.job&&['queued','running'].includes(j.job.state))setJob(j.job);})
      .catch(e=>setError(e instanceof Error?e.message:'读取失败'));
    void loadFeeds().catch(()=>{});
  },[]);
  // A divergence in the background: read every few seconds until it ends, then open its batch.
  const followed=useApi<IdeaJob>(job&&['queued','running'].includes(job.state)?'/api/studio/ideas/'+job.id:null,{poll:j=>['queued','running'].includes(j.state)?2500:null});
  useEffect(()=>{
    const next=followed.data;if(!next||!job||next.id!==job.id||next.state===job.state)return;
    setJob(next);
    if(next.state==='succeeded'&&next.feed_id){void loadFeeds(next.feed_id);setFresh(next.feed_id);}
    if(next.state==='failed')setError(next.error||'发散失败，可以重试');
  },[followed.data]);
  // Sources without their key take no column: one line says what is missing.
  const configured=(meta?.sources??[]).filter(s=>s.configured);
  const missing=(meta?.sources??[]).filter(s=>s.main&&!s.configured);
  const shownSources=configured.filter(s=>s.main||(more&&MORE.includes(s.id))).map(s=>s.id);
  /** force: a counted refresh; load: the person asked for a paid search column. */
  function load(sources:HotSource[],how:''|'force'|'load'=''){
    const turn=++generation.current;
    setColumns(c=>({...c,...Object.fromEntries(sources.map(s=>[s,{column:c[s]?.column??null,loading:true,error:''}]))}));
    for(const source of sources){
      const params=new URLSearchParams({source,category:view.category,window:view.window,...(view.q?{q:view.q}:{}),...(how?{[how]:'true'}:{})});
      // A longer deadline than other reads: a column may be fetched from its source (several seconds).
      request<HotColumn>('/api/studio/hot?'+params,undefined,'GET',AbortSignal.timeout(45000))
        .then(column=>{if(turn===generation.current)setColumns(c=>({...c,[source]:{column,loading:false,error:''}}));})
        .catch(e=>{if(turn===generation.current)setColumns(c=>({...c,[source]:{column:null,loading:false,error:e instanceof Error?e.message:'读取失败'}}));});
    }
  }
  useEffect(()=>{if(meta&&!needsKeywords)load(shownSources);},[meta,view.category,view.window,view.q,more,needsKeywords]);
  useEffect(()=>setQ(view.q),[view.q]);

  const inBasket=(id:string)=>basket.items.some(i=>i.id===id);
  const snapshot=(item:HotItem)=>{const {used:_u,note:_n,...rest}=item;void _u;void _n;return rest;};
  const toggleBasket=(item:HotItem)=>run('basket',async()=>{
    if(inBasket(item.id)){setBasket(await request<Basket>('/api/studio/basket/'+item.id+'/remove',{}));return;}
    if(basket.items.length>=basket.max){toast(`灵感篮最多 ${basket.max} 条`,{variant:'info'});return;}
    setBasket(await request<Basket>('/api/studio/basket',{item:snapshot(item)}));
  });
  const saveNote=(id:string)=>run('note',async()=>{setBasket(await request<Basket>('/api/studio/basket/'+id+'/note',{note:noteText.trim()}));setNoteFor(null);});
  const persona=()=>{const a=loadPersonas(userId).find(p=>p.id===loadActivePersonaId(userId));return a?{name:a.name,audience_call:a.audience_call,tone:a.tone}:undefined;};
  async function diverge(body:Record<string,unknown>,what:string,count:string){
    if(running){toast('上一次发散还在进行，完成后再发散',{variant:'info'});return;}
    const cost=await costHint(request,['studio_ideas']);
    if(!await confirm({title:'发散选题',message:`${what}发散出 ${count} 张选题卡（调用一次模型，计费，约半分钟）。在后台进行，你可以继续浏览热点，完成后会提示。${cost?'\n\n'+cost:''}`,confirmText:'开始发散'}))return;
    await run('ideas',async()=>{
      const p=persona();
      setJob(await request<IdeaJob>('/api/studio/ideas',{...body,label,...(hint.trim()?{hint:hint.trim()}:{}),...(p?{persona:p}:{})}));
      toast('已开始发散，完成后会提示',{variant:'info'});
    });
  }
  const refresh=()=>run('refresh',async()=>{
    const paid=(meta?.sources??[]).filter(s=>s.via==='search'&&shownSources.includes(s.id)).map(s=>s.label);
    if(!await confirm({title:'刷新热点',message:`重新抓取当前类型的各来源热点${paid.length?`（${paid.join('、')} 走检索，会各消耗一次 Tavily 额度）`:''}。热点每 ${meta?.cache_minutes??120} 分钟会自动更新；今天还能手动刷新 ${meta?.refreshes_left??0} 次。`,confirmText:'刷新'}))return;
    const left=await request<{refreshes_left:number}>('/api/studio/hot/refresh',{});
    setMeta(m=>m&&{...m,refreshes_left:left.refreshes_left});load(shownSources,'force');
  });
  const star=(index:number,isStarred:boolean)=>run('star',async()=>{if(!feed)return;setFeed(await request<TopicFeed>('/api/studio/topics/'+feed.id+'/star',{index,starred:isStarred}));void request<{feeds:FeedSummary[]}>('/api/studio/feeds').then(r=>setFeeds(r.feeds));});
  const parsed=parseKeywords(keywords);
  const saveProfile=()=>run('profile',async()=>{const p=await request<CreatorProfile>('/api/studio/profile',{keywords:parsed,daily_auto:auto});
    setProfile(p);setMeta(m=>m&&{...m,keywords:p.keywords});setEditing(false);toast('已保存「我的领域」',{variant:'success'});});
  function openDetail(item:HotItem){
    const next=openItem===item.id?null:item.id;setOpenItem(next);
    if(next&&item.source==='github'&&readme[item.id]===undefined)
      void request<{readme:string}>('/api/studio/hot/preview?url='+encodeURIComponent(item.url),undefined,'GET',AbortSignal.timeout(20000))
        .then(r=>setReadme(m=>({...m,[item.id]:r.readme}))).catch(()=>setReadme(m=>({...m,[item.id]:''})));
  }
  const visible=(items:HotItem[])=>hideUsed?items.filter(i=>!i.used):items;

  // One hot item: clicking it (not its link or buttons) puts it in the basket or takes it out.
  const itemView=(item:HotItem,showSource=false)=><li key={item.id} className={`${item.used?'used':''}${inBasket(item.id)?' picked':''}`}
    onClick={e=>{if((e.target as HTMLElement).closest('a,button,input'))return;void toggleBasket(item);}} title={inBasket(item.id)?'点一下移出灵感篮':'点一下收进灵感篮'}
    tabIndex={0} role="checkbox" aria-checked={inBasket(item.id)} aria-label={`${item.title}（${inBasket(item.id)?'已在灵感篮':'空格键收进灵感篮'}）`}
    onKeyDown={e=>{if(e.target!==e.currentTarget||(e.key!==' '&&e.key!=='Enter'))return;e.preventDefault();void toggleBasket(item);}}>
    <div className="hot-item-top">
      {showSource&&<span className={`hot-source-tag hot-${item.source}`}>{meta?.sources.find(s=>s.id===item.source)?.label}</span>}
      <a href={item.url||undefined} target="_blank" rel="noreferrer noopener" className="hot-title" title={item.title}>{item.title}</a>
      {inBasket(item.id)&&<Check size={13} className="hot-picked-mark" aria-label="在灵感篮里"/>}
    </div>
    {item.summary&&<p className={`hot-summary${openItem===item.id?' open':''}`}>{item.summary}</p>}
    <div className="hot-meta">{[item.author,item.metrics,ago(item.published_at)].filter(Boolean).join(' · ')}{item.used&&<span className="hot-used">已用过</span>}</div>
    {openItem===item.id&&<div className="hot-detail">
      {item.source==='github'&&(readme[item.id]===undefined?<p className="hint"><Spinner size={11} className="icon-spin"/> 读取 README…</p>:readme[item.id]?<p className="hot-readme">{readme[item.id]}</p>:<p className="hint">没有读到 README。</p>)}
      <p className="hint">{item.via==='search'?'来自检索结果（按相关度），不是平台热榜':'来自平台公开数据'}{item.published_at?` · 发布于 ${item.published_at.slice(0,10)}`:''}</p>
      {item.url&&<a href={item.url} target="_blank" rel="noreferrer noopener" className="link-button">打开原文 ↗</a>}
    </div>}
    <div className="hot-actions">
      <button type="button" className={`hot-act${inBasket(item.id)?' on':''}`} disabled={!!busy} onClick={()=>void toggleBasket(item)}>
        {inBasket(item.id)?<><Check size={12}/> 在篮中</>:<><Plus size={12}/> 灵感篮</>}</button>
      <button type="button" className="hot-act" disabled={!!busy||running} title="只用这一条发散出 3 个选题（计费）"
        onClick={()=>void diverge({item:snapshot(item)},`用「${item.title.slice(0,30)}」`,'3')}><Sparkles size={12}/> 发散</button>
      <button type="button" className="hot-act" aria-expanded={openItem===item.id} onClick={()=>openDetail(item)}>{openItem===item.id?<ChevronUp size={12}/>:<ChevronDown size={12}/>} 详情</button>
    </div>
  </li>;

  const columnBody=(source:HotSource)=>{
    const state=columns[source],column=state?.column;
    return state?.loading&&!column?<div className="hot-skeleton" aria-hidden="true">{[0,1,2,3].map(i=><i key={i}/>)}</div>
      :state?.error?<p className="hot-empty">{state.error} <button type="button" className="link-button" onClick={()=>load([source])}>重试</button></p>
      :column?.status==='needs_config'?<p className="hot-empty">{column.message}</p>
      :column?.status==='not_loaded'?<div className="hot-empty hot-paid"><p>这一列来自检索，每次加载会消耗一次检索额度（Tavily）。</p>
        <button type="button" onClick={()=>load([source],'load')}>加载检索结果</button></div>
      :column?.status==='error'?<p className="hot-empty">{column.message} <button type="button" className="link-button" onClick={()=>load([source],'force')}>重试</button></p>
      :!visible(column?.items??[]).length?<p className="hot-empty">{hideUsed&&column?.items.length?'都用过了。':'这个类型暂时没有热点，换个类型或关键词试试。'}</p>
      :<ol className="hot-items">{visible(column!.items).map(item=>itemView(item))}</ol>;
  };
  const combined=interleave(shownSources.map(s=>visible(columns[s]?.column?.items??[])));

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
        <div className="hot-chips">
          <span role="radiogroup" aria-label="时间范围" className="hot-chips">{(meta?.windows??[]).map(w=><button key={w.id} type="button" role="radio" aria-checked={view.window===w.id}
            className={`hot-chip${view.window===w.id?' active':''}`} onClick={()=>onView({...view,window:w.id})}>{w.label}</button>)}</span>
          <span role="radiogroup" aria-label="展示方式" className="hot-chips hot-mode">
            <button type="button" role="radio" aria-checked={mode==='split'} className={`hot-chip${mode==='split'?' active':''}`} onClick={()=>setMode('split')}>分平台</button>
            <button type="button" role="radio" aria-checked={mode==='all'} className={`hot-chip${mode==='all'?' active':''}`} onClick={()=>setMode('all')}>综合</button></span>
          <label className="review-toggle"><input type="checkbox" checked={hideUsed} onChange={e=>setHideUsed(e.target.checked)}/>隐藏已用过</label>
          <button type="button" className="hot-refresh" disabled={!!busy||!meta||meta.refreshes_left<=0||needsKeywords} onClick={()=>void refresh()}>
            {busy==='refresh'?<Spinner size={13} className="icon-spin"/>:<RefreshCw size={13}/>} 刷新</button>
          <span className="hint">每 2 小时自动更新 · 今天还能手动刷新 {meta?.refreshes_left??0} 次</span>
        </div>
        {missing.length>0&&<p className="hint hot-missing">未接入：{missing.map(s=>s.id==='douyin'?'抖音（配置 TIKHUB_API_KEY）':s.id==='youtube'?'YouTube（配置 YOUTUBE_API_KEY 或 TAVILY_API_KEY）':s.id==='x'?'X（配置 TAVILY_API_KEY）':s.label).join('；')}</p>}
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

      {!needsKeywords&&(mode==='split'?<div className="hot-columns" style={{gridTemplateColumns:`repeat(${Math.min(4,Math.max(1,shownSources.length))}, minmax(0, 1fr))`}}>
        {shownSources.map(source=>{const column=columns[source]?.column,info=meta?.sources.find(s=>s.id===source);
          return <section key={source} className={`hot-column hot-${source}`} aria-label={info?.label}>
            <header><b>{info?.label}</b>
              {column?.via==='search'&&<span className="hot-badge" title={column.message}>检索结果 · 按相关度</span>}
              {column?.status==='ok'&&column.via==='api'&&column.message&&<span className="hot-badge">{column.message}</span>}
              {column?.stale&&<button type="button" className="hot-badge hot-stale" title="缓存已超过 2 小时；更新会消耗一次检索额度" onClick={()=>load([source],'load')}>旧缓存 · 更新</button>}
              {column?.fetched_at&&<small>{ago(column.fetched_at)}更新</small>}</header>
            {columnBody(source)}
          </section>;})}
      </div>
      :<section className="hot-column hot-combined" aria-label="综合">
        <header><b>综合</b><span className="hint">各平台排名交错排列（星数、播放、点赞不能直接比较）</span></header>
        {combined.length?<ol className="hot-items">{combined.map(item=>itemView(item,true))}</ol>:<p className="hot-empty">正在读取…</p>}
      </section>)}
      {!needsKeywords&&<button type="button" className="link-button hot-more" onClick={()=>setMore(m=>!m)}>{more?'收起更多来源':'更多来源：B站热门 · Hacker News ▸'}</button>}

      <div ref={cardsRef} className="idea-area">
        <div className="idea-batches">
          <label>选题卡<select value={shown} onChange={e=>void run('feed',()=>showFeed(e.target.value))} aria-label="选择一批选题卡">
            {!feeds.length&&<option value="">还没有</option>}
            {feeds.map(f=><option key={f.id} value={f.id}>{feedLabel(f)}</option>)}
            <option value={STARRED}>★ 收藏的选题卡（跨批次）</option></select></label>
          {formula&&<span className="hint">定下时会带上公式「{formula.name}」</span>}
        </div>
        {shown===STARRED?<StarredList cards={starred} busy={!!busy} formula={formula} onOpen={id=>void run('feed',()=>showFeed(id))}
            onChoose={(feed_id,index)=>void run('choose',()=>onChoose({origin:'card',feed_id,index}))}/>
          :feed?<IdeaCards feed={feed} sources={feed.sources} busy={!!busy} formula={formula} onStar={star} onChoose={index=>void run('choose',()=>onChoose({origin:'card',feed_id:feed.id,index}))}/>
          :<p className="hint idea-cards-empty">看到感兴趣的热点，点一下收进灵感篮，再点「用这些发散」；或在单条热点上点「发散」。选题卡会出现在这里。</p>}
      </div>
    </div>

    <aside className="hot-basket" aria-label="灵感篮">
      <header><b>灵感篮</b><span className="hint">{basket.items.length}/{basket.max}</span>
        {basket.items.length>0&&<button type="button" className="link-button" disabled={!!busy} onClick={()=>void run('basket',async()=>setBasket(await request<Basket>('/api/studio/basket/*/remove',{})))}>清空</button>}</header>
      {running&&<p className="hot-job" role="status"><Spinner size={12} className="icon-spin"/> 正在发散{job?.request.count?`（${job.request.count} 条热点）`:''}…可以继续浏览，完成后会提示。</p>}
      {fresh&&!running&&<p className="hot-job done" role="status">新的选题卡已生成。
        <button type="button" className="link-button" onClick={()=>{void showFeed(fresh);setFresh(null);cardsRef.current?.scrollIntoView({behavior:'smooth',block:'start'});}}>查看 →</button></p>}
      {!basket.items.length?<p className="hint">点热点卡片就能收进来：可以跨平台混搭，一起发散会更有新意。</p>:
      <ul>{basket.items.map(i=><li key={i.id}>
        <div className="hot-basket-row"><span className={`hot-dot hot-${i.source}`}/><a href={i.url||undefined} target="_blank" rel="noreferrer noopener" title={i.title}>{i.title}</a>
          <button type="button" className="icon-button" aria-label="移出灵感篮" disabled={!!busy} onClick={()=>void toggleBasket(i)}><X size={12}/></button></div>
        {noteFor===i.id?<form className="hot-note" onSubmit={e=>{e.preventDefault();void saveNote(i.id);}}>
            <input autoFocus maxLength={60} value={noteText} placeholder="为什么收它（不会当成事实）" onChange={e=>setNoteText(e.target.value)}/>
            <button type="submit" disabled={!!busy}>保存</button></form>
          :<button type="button" className="link-button hot-note-link" onClick={()=>{setNoteFor(i.id);setNoteText(i.note??'');}}>{i.note?`备注：${i.note}`:'+ 写一句为什么收它'}</button>}
      </li>)}</ul>}
      <label className="hot-hint">我的想法（可选）<textarea rows={2} maxLength={120} value={hint} onChange={e=>setHint(e.target.value)} placeholder="例如：讲给新手；想做对比类；避开融资话题"/></label>
      <button type="button" className="btn-accent hot-diverge" disabled={!!busy||running||!basket.items.length}
        onClick={()=>void diverge({item_ids:basket.items.map(i=>i.id)},`用灵感篮里的 ${basket.items.length} 条热点`,basket.items.length===1?'3–4':'4–6')}>
        {running?<Spinner size={13} className="icon-spin"/>:<Sparkles size={13}/>} 用这些发散（计费）</button>
    </aside>
  </div>;
}

function StarredList({cards,busy,formula,onOpen,onChoose}:{cards:Starred[];busy:boolean;formula:Formula|null;onOpen:(feedId:string)=>void;onChoose:(feedId:string,index:number)=>void}){
  if(!cards.length)return <p className="hint idea-cards-empty">还没有收藏的选题卡。在选题卡右上角点 ☆ 收藏，之后都能在这里找到。</p>;
  return <ul className="starred-cards">{cards.map(c=><li key={c.feed_id+':'+c.index}>
    <div><b>{c.card.title}</b><p className="hint">{c.card.judgement} · {c.day}</p></div>
    <button type="button" className="link-button" onClick={()=>onOpen(c.feed_id)}>看这一批</button>
    <button type="button" className="idea-use" disabled={busy} onClick={()=>onChoose(c.feed_id,c.index)}>定下这个选题 →{formula?' + 公式':''}</button>
  </li>)}</ul>;
}
