'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {request,parseProjectSummaries,filterProjects,activeJobLabel,type ProjectSummary} from '../../lib/editor';
import {clearProjectDrafts} from '../../lib/drafts';
import {DraftShelf} from '../LocalDraft';
import {useRouter} from 'next/navigation';
import {useConfirm} from '../ConfirmContext';
import {useToast} from '../ToastContext';
import {SAMPLE_SOURCE,SAMPLE_TITLE} from '../../lib/sample';
import {parseThemes,type ThemeSummary} from '../../lib/themes';
import {ProjectCard,projectStage} from '../ProjectCard';
import {Plus,Search,RefreshCw,AlertCircle,Film,Sparkles,Trash2} from '../Icons';

export default function Courses(){
  const [themes,setThemes]=useState<ThemeSummary[]>([]);
  useEffect(()=>{let live=true;request<unknown>('/api/themes').then(v=>{if(live)setThemes(parseThemes(v));}).catch(()=>{});return()=>{live=false;};},[]);
  const [projects,setProjects]=useState<ProjectSummary[]>([]),[query,setQuery]=useState(''),[loading,setLoading]=useState(true),[error,setError]=useState(''),[deletingId,setDeletingId]=useState<string|null>(null);
  const [statusFilter,setStatusFilter]=useState<'all'|'running'|'needs_voice'|'to_confirm'|'done'>('all');
  const router=useRouter();const confirmDialog=useConfirm();const toast=useToast();
  const [creatingSample,setCreatingSample]=useState(false);

  async function createSample(){
    setCreatingSample(true);setError('');
    try{const p=await request<{id:string}>('/api/projects',{title:SAMPLE_TITLE,source_text:SAMPLE_SOURCE,mode:'script',teaching_style:'popular',manuscript_format:'markdown'});router.push('/p/'+p.id);}
    catch(e){setError(e instanceof Error?e.message:'创建示例课失败');setCreatingSample(false);}
  }
  async function load(){setLoading(true);setError('');try{setProjects(parseProjectSummaries(await request('/api/projects')));}catch(e){setError(e instanceof Error?e.message:'读取课程失败');}finally{setLoading(false);}}
  useEffect(()=>{void load();},[]);

  async function deleteProject(p: ProjectSummary){
    if(deletingId||loading||p.revision==null)return;
    const ok=await confirmDialog({
      title:'删除此视频？',
      message:`「${p.title}」将从列表永久移除，不可恢复。对象存储中的旧音频/渲染文件不会自动清理。`,
      detail:p.active_jobs?'当前有排队或运行中的任务，请先进课程取消后再删。':undefined,
      confirmText:'确认删除',
      cancelText:'取消',
      variant:'danger',
    });
    if(!ok)return;
    setDeletingId(p.id);setError('');
    try{
      await request('/api/projects/'+p.id+'/delete',{expected_revision:p.revision,confirmed:true});
      if(typeof window!=='undefined')clearProjectDrafts(window.localStorage,p.id);
      setProjects(prev=>prev.filter(x=>x.id!==p.id));
      toast(`已删除「${p.title}」`,{variant:'success'});
    }catch(e){setError(e instanceof Error?e.message:'删除失败');}
    finally{setDeletingId(null);}
  }

  const queryFiltered = filterProjects(projects,query);
  const visible = queryFiltered.filter(p => {
    if (statusFilter === 'all') return true;
    if (statusFilter === 'running') return Boolean(activeJobLabel(p));
    return projectStage(p) === statusFilter;
  });

  const countRunning = projects.filter(p => Boolean(activeJobLabel(p))).length;
  const count = (stage: ReturnType<typeof projectStage>) => projects.filter(p => projectStage(p) === stage).length;
  const countNeeds = count('needs_voice'), countToConfirm = count('to_confirm'), countDone = count('done');

  const filters:Array<{key:typeof statusFilter;label:string;n:number}> = [
    {key:'all',label:'全部',n:projects.length},
    {key:'running',label:'进行中',n:countRunning},
    {key:'needs_voice',label:'待配音',n:countNeeds},
    {key:'to_confirm',label:'待确认',n:countToConfirm},
    {key:'done',label:'可导出',n:countDone},
  ];

  return <main className="courses-page dk-library">
    <header className="dk-lib-head">
      <div className="dk-lib-title-row">
        <h1>全部视频</h1>
        <span className="dk-count-tag">{projects.length}</span>
      </div>
      <div className="dk-lib-head-actions">
        <Link className="dk-btn-primary" href="/">
          <Plus size={14}/><span>新建视频</span>
        </Link>
      </div>
    </header>

    <DraftShelf busy={loading} onOpen={scope=>router.push(scope.projectId?'/p/'+scope.projectId:'/studio')}/>

    <div className="dk-lib-toolbar">
      <div className="dk-segmented" role="tablist" aria-label="状态筛选">
        {filters.map(f=><button
          key={f.key}
          type="button"
          role="tab"
          aria-selected={statusFilter===f.key}
          className={`dk-seg-btn${statusFilter===f.key?' is-active':''}`}
          onClick={()=>setStatusFilter(f.key)}
        >
          <span>{f.label}</span>
          {(f.key==='all'||f.n>0)&&<span className="dk-seg-num">{f.n}</span>}
        </button>)}
      </div>

      <div className="dk-lib-controls">
        <div className="dk-search">
          <Search size={13} className="dk-search-icon"/>
          <input
            type="search"
            aria-label="搜索视频标题"
            placeholder="搜索项目…"
            value={query}
            onChange={e=>setQuery(e.target.value)}
          />
        </div>
        <button type="button" className="dk-icon-btn dk-refresh-btn" disabled={loading} onClick={()=>void load()} title="刷新列表" aria-label="刷新列表">
          <RefreshCw size={13} className={loading?'icon-spin':''}/>
        </button>
      </div>
    </div>

    {loading&&!projects.length&&<div className="dk-grid dk-grid-3" aria-label="正在读取课程" role="status">
      {[0,1,2,3,4,5].map(i=><article key={i} className="dk-card-skeleton" aria-hidden="true">
        <div className="skeleton-box skeleton-thumb"/>
        <div className="dk-card-skeleton-body">
          <div className="skeleton-box skeleton-title"/>
          <div className="skeleton-box skeleton-meta"/>
        </div>
      </article>)}
    </div>}

    {error&&<div role="alert" className="dk-alert-bar">
      <AlertCircle size={14}/>
      <span>{error} · 可点击刷新重试，已有列表保留。</span>
    </div>}

    {!loading&&!error&&!projects.length&&<section className="dk-empty-state">
      <div className="dk-empty-icon"><Film size={22}/></div>
      <h2>还没有视频项目</h2>
      <p>输入一句话启动 Agent 生成或填写讲稿，或创建一份免费示例课体验配音、画面与时间轴工作台。</p>
      <div className="dk-empty-actions">
        <Link href="/" className="dk-btn-primary"><Plus size={14}/><span>新建视频</span></Link>
        <button type="button" className="dk-btn-secondary" disabled={creatingSample} onClick={()=>void createSample()}>
          <Sparkles size={13}/><span>{creatingSample?'正在创建…':'用示例文稿创建一门课（免费）'}</span>
        </button>
      </div>
      <p className="dk-empty-hint">示例课仅创建草稿与章节，不调用付费模型或配音。</p>
    </section>}

    {!loading&&projects.length>0&&!visible.length&&<div className="dk-empty-filter">
      <p>没有符合当前筛选条件的视频项目</p>
      {(statusFilter!=='all'||query)&&<button type="button" className="dk-btn-ghost" onClick={()=>{setStatusFilter('all');setQuery('');}}>清除筛选</button>}
    </div>}

    {visible.length>0&&<div className="course-grid dk-grid dk-grid-3">
      {visible.map(p=><ProjectCard
        key={p.id}
        project={p}
        theme={themes.find(t=>t.id===p.theme_id)}
        busy={loading}
        deleting={deletingId===p.id}
        deleteIcon={<Trash2 size={13}/>}
        onDelete={deleteProject}
      />)}
    </div>}

    {projects.length>0&&<p className="dk-lib-foot">显示所有人最近的 {projects.length} 个视频（上限 100），只有创建者能删除 · 本地未保存草稿暂存于当前浏览器</p>}
  </main>;
}
