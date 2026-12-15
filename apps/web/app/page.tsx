'use client';
import {QuickStart} from './QuickStart';
import Link from 'next/link';
import {useAccount} from './AccountSession';
import {
  Sparkles, Plus, BookOpen, User, AlertCircle, RefreshCw,
  Code, Workflow, Mic, Film, ArrowLeft, ChevronRight, Zap
} from './Icons';

export default function Home(){
  const {user,error,reload}=useAccount();

  return <div className="home-container">
    {/* 顶部柔和环境光晕与科技微网格 */}
    <div className="home-glow-top" />
    <div className="home-grid-pattern" />

    <main className="home-page">
      <header className="home-nav">
        <div className="home-brand">
          <b className="brand">AI CREATER</b>
        </div>
        <nav className="home-nav-links">
          {user ? <>
            <Link href="/studio" className="home-nav-link" style={{display:'inline-flex',alignItems:'center',gap:'6px'}}>
              <Zap size={14} /> 灵感
            </Link>
            <Link href="/templates" className="home-nav-link" style={{display:'inline-flex',alignItems:'center',gap:'6px'}}>
              <Sparkles size={14} /> 模版
            </Link>
            <Link href="/courses" className="home-nav-link" style={{display:'inline-flex',alignItems:'center',gap:'6px'}}>
              <BookOpen size={14} /> 我的视频
            </Link>
            <span className="home-user-badge"><User size={13} /> {user.username}</span>
          </> : <>
            <Link href="/login" className="home-nav-link">登录</Link>
            <Link className="home-nav-btn" href="/register">免费注册</Link>
          </>}
        </nav>
      </header>

      {error && <p role="alert" style={{color:'#f87171',background:'rgba(239,68,68,0.1)',border:'1px solid rgba(239,68,68,0.2)',padding:'10px 16px',borderRadius:'8px',margin:'16px 0',fontSize:'13px',display:'flex',alignItems:'center',gap:'8px'}}>
        <AlertCircle size={14} /> {error} 
        <button type="button" onClick={reload} style={{marginLeft:'auto',padding:'4px 10px',fontSize:'12px'}}><RefreshCw size={12} /> 重试</button>
      </p>}

      <section className="home-hero home-hero-editorial">
        <div className="hero-kicker">
          <span className="hero-kicker-dot" aria-hidden="true" />
          <span>STUDIO EDITION // 1080P · 30FPS · SCENE AGENT</span>
        </div>

        <h1 className="hero-title">
          把教学想法与热点素材<br />
          <span className="hero-gradient-text">编排成电影级讲解视频</span>
        </h1>

        <p className="hero-desc">
          面向中文知识创作者：用一句话告诉 Agent 你想做什么，它通过本项目的工具写文稿、套模版、出画面、配音和导出，你在右边看着、改着，输出 1080P 成片与字幕。
        </p>

        <QuickStart />
        <div className="hero-cta-group">
          <Link className="home-secondary-btn" href="/courses">
            <BookOpen size={16} /> 进入我的作品库
          </Link>
        </div>

        <div className="hero-bento-grid">
          <div className="bento-card">
            <div className="bento-head">
              <span className="bento-index">01</span>
              <div className="bento-icon-wrapper"><Sparkles size={16} /></div>
            </div>
            <h3>对话做视频</h3>
            <p>左边是你本机的 Codex 或 Antigravity，说出想法，它写文稿、套模版、出画面；右边实时看到视频怎么变，随时手改。</p>
          </div>

          <div className="bento-card">
            <div className="bento-head">
              <span className="bento-index">02</span>
              <div className="bento-icon-wrapper"><Code size={16} /></div>
            </div>
            <h3>版式与定制画面</h3>
            <p>17 个设计好的版式免费出画面、文字随时改；要更特别的画面，让 Agent 写代码，过自动检查后再出片。</p>
          </div>

          <div className="bento-card">
            <div className="bento-head">
              <span className="bento-index">03</span>
              <div className="bento-icon-wrapper"><Mic size={16} /></div>
            </div>
            <h3>字级配音与实测对齐</h3>
            <p>火山引擎 TTS 2.0 原生时间戳驱动，画面跟随口播节奏，换音色免费自动重渲染。</p>
          </div>

          <div className="bento-card">
            <div className="bento-head">
              <span className="bento-index">04</span>
              <div className="bento-icon-wrapper"><Film size={16} /></div>
            </div>
            <h3>时间线与一键成片</h3>
            <p>拖动调整章节顺序、停留和转场，加背景音乐，本机导出 1080P 成片和字幕；终端或 IDE 里的 Agent 也能经 MCP 连进来。</p>
          </div>
        </div>
      </section>

      <footer className="home-footer">
        <p>AI CREATER · 面向中文知识创作者的端到端视频生成平台</p>
      </footer>
    </main>
  </div>;
}
