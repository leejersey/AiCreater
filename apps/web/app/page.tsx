'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {AccountNav,useAccount} from './AccountSession';
import {QuickStart} from './QuickStart';
import {ProjectCard} from './ProjectCard';
import {request,parseProjectSummaries,type ProjectSummary} from '../lib/editor';
import {parseThemes,type ThemeSummary} from '../lib/themes';
import {
  AlertCircle,RefreshCw,Zap,Layers,BookOpen,ChevronRight
} from './Icons';

export default function Home(){
  const {user,error,reload}=useAccount();
  const [recent,setRecent]=useState<ProjectSummary[]>([]);
  const [themes,setThemes]=useState<ThemeSummary[]>([]);
  const [loadingRecent,setLoadingRecent]=useState(false);

  useEffect(()=>{
    if(!user){setRecent([]);return;}
    let live=true;
    setLoadingRecent(true);
    Promise.all([
      request<unknown>('/api/projects').then(parseProjectSummaries).catch(()=>[] as ProjectSummary[]),
      request<unknown>('/api/themes').then(parseThemes).catch(()=>[] as ThemeSummary[]),
    ]).then(([items,themeList])=>{
      if(!live)return;
      setRecent(items.slice(0,6));
      setThemes(themeList);
      setLoadingRecent(false);
    });
    return()=>{live=false;};
  },[user]);

  return <div className="dk-shell">
    <AccountNav/>

    <main className="dk-home">
      {error&&<div role="alert" className="dk-alert-bar">
        <AlertCircle size={14}/>
        <span>{error}</span>
        <button type="button" className="dk-btn-ghost" onClick={reload}><RefreshCw size={12}/> 重试</button>
      </div>}

      <section className="dk-home-hero">
        <div className="dk-home-heading">
          <h1 className="dk-home-title">从一个想法开始做视频</h1>
          <p className="dk-home-sub">
            左侧对话驱动 Codex / Antigravity 写稿、配音与出画面，右侧暗房时间轴实时精调并导出 1080P 成片。
          </p>
        </div>

        <QuickStart/>

        <div className="dk-home-shortcuts">
          <Link href="/studio" className="dk-shortcut-link">
            <Zap size={13}/><span>从热点选题开始</span><ChevronRight size={12}/>
          </Link>
          <Link href="/templates" className="dk-shortcut-link">
            <Layers size={13}/><span>浏览版式模版</span><ChevronRight size={12}/>
          </Link>
          <Link href="/courses" className="dk-shortcut-link">
            <BookOpen size={13}/><span>进入全部作品</span><ChevronRight size={12}/>
          </Link>
        </div>
      </section>

      {user ? (
        <section className="dk-home-recent" aria-label="最近作品">
          <div className="dk-section-head">
            <div className="dk-section-title-row">
              <h2>最近作品</h2>
              {recent.length>0&&<span className="dk-count-tag">{recent.length}</span>}
            </div>
            <Link href="/courses" className="dk-text-link">
              <span>查看全部</span><ChevronRight size={13}/>
            </Link>
          </div>

          {loadingRecent&&!recent.length ? (
            <div className="dk-grid dk-grid-3" role="status" aria-label="正在加载最近作品">
              {[0,1,2].map(i=><div key={i} className="dk-card-skeleton" aria-hidden="true">
                <div className="skeleton-box skeleton-thumb"/>
                <div className="dk-card-skeleton-body">
                  <div className="skeleton-box skeleton-title"/>
                  <div className="skeleton-box skeleton-meta"/>
                </div>
              </div>)}
            </div>
          ) : recent.length>0 ? (
            <div className="dk-grid dk-grid-3">
              {recent.map(p=><ProjectCard key={p.id} project={p} theme={themes.find(t=>t.id===p.theme_id)} compact/>)}
            </div>
          ) : (
            <div className="dk-home-workflow">
              <div className="dk-wf-item"><span className="dk-wf-num">01</span><div><b>一句话启动</b><p>输入主题或从热点切入，Agent 自动拆分章节与文稿。</p></div></div>
              <div className="dk-wf-item"><span className="dk-wf-num">02</span><div><b>字级配音与画面</b><p>17 套版式或定制动画画面，按真实语音时间戳精准对齐。</p></div></div>
              <div className="dk-wf-item"><span className="dk-wf-num">03</span><div><b>多轨时间轴成片</b><p>微调字幕、叠加层、转场与配乐，一键导出 1080P MP4。</p></div></div>
            </div>
          )}
        </section>
      ) : (
        <section className="dk-home-recent" aria-label="创作流程">
          <div className="dk-home-workflow">
            <div className="dk-wf-item"><span className="dk-wf-num">01</span><div><b>对话驱动创作</b><p>用本机 Codex / Antigravity 编排分镜稿、版式与定制画面代码。</p></div></div>
            <div className="dk-wf-item"><span className="dk-wf-num">02</span><div><b>语音时间对齐</b><p>字级时间戳驱动镜头节奏与字幕，换音色自动重渲染。</p></div></div>
            <div className="dk-wf-item"><span className="dk-wf-num">03</span><div><b>本机 1080P 导出</b><p>实时预览、多轨编辑并输出高清成片与字幕文件。</p></div></div>
          </div>
        </section>
      )}
    </main>
  </div>;
}
