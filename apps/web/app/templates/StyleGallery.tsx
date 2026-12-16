'use client';
// 主题 and 动效 on the templates page: what each theme looks and moves like (a rendered frame and its settings in plain
// words), and a short loop of each motion part the agent can use.
import {useEffect,useState} from 'react';
import {request} from '../../lib/editor';
import {LOOK_WORDS,parseThemes,type ThemeSummary} from '../../lib/themes';

export function ThemeGallery(){
  const [themes,setThemes]=useState<ThemeSummary[]|null>(null),[error,setError]=useState(''),[me,setMe]=useState<string|null>(null);
  const load=()=>request<unknown>('/api/themes').then(v=>setThemes(parseThemes(v))).catch(e=>setError(e instanceof Error?e.message:'读取主题失败'));
  useEffect(()=>{void load();request<{id:string}>('/api/auth/me').then(u=>setMe(u.id)).catch(()=>{});},[]);
  async function remove(t:ThemeSummary){
    if(!window.confirm(`从风格库删除主题「${t.name_zh}」？已经用它做的视频不受影响。`))return;
    try{await request(`/api/themes/${t.id}/delete`,{});void load();}catch(e){setError(e instanceof Error?e.message:'删除失败');}
  }
  if(error)return <p role="alert" className="dk-alert-bar">{error}</p>;
  if(!themes)return <p role="status" className="dk-empty-filter">正在读取主题…</p>;
  return <div className="tpl-grid style-grid" aria-label="主题">
    {themes.map(t=>{
      const look=t.look,w=LOOK_WORDS;
      return <article key={t.id} className="style-card">
        {t.image?<img className="style-thumb" src={`/api/themes/${t.id}/preview`} alt={`${t.name_zh}主题示例画面`} loading="lazy"/>
          :<div className="style-thumb" style={{background:t.preview.background}} aria-hidden="true"/>}
        <div className="style-body">
          <h3>{t.name_zh}{t.default&&<em>默认</em>}{t.library&&<em>风格库{t.creator?` · ${t.creator}`:''}</em>}</h3>
          <p>{t.description_zh}</p>
          {look&&<ul className="style-tags">
            {t.fonts&&<li>标题 {t.fonts.display}</li>}
            <li>{w.surface[look.surface.kind]??look.surface.kind}</li>
            <li>背景{w.background[look.background.kind]??look.background.kind}</li>
            <li>{w.entrance[look.motion.entrance]??look.motion.entrance}入场</li>
            <li>{w.emphasis[look.motion.emphasis]??look.motion.emphasis}强调</li>
            <li>节奏{w.pace[look.motion.pace]??look.motion.pace}</li>
            <li>{w.transition[look.motion.transition]??look.motion.transition}转场</li>
          </ul>}
          <p className="style-fit">适合：{t.best_for.join(' · ')}</p>
          {t.library&&t.owner===me&&<button type="button" className="dk-btn-ghost" onClick={()=>void remove(t)}>删除</button>}
        </div>
      </article>;
    })}
  </div>;
}

type MotionPart={name:string;zh:string;use:string;video:boolean};
export function MotionGallery(){
  const [parts,setParts]=useState<MotionPart[]|null>(null),[error,setError]=useState('');
  useEffect(()=>{request<{parts:MotionPart[]}>('/api/motion').then(r=>setParts(r.parts)).catch(e=>setError(e instanceof Error?e.message:'读取动效失败'));},[]);
  if(error)return <p role="alert" className="dk-alert-bar">{error}</p>;
  if(!parts)return <p role="status" className="dk-empty-filter">正在读取动效…</p>;
  return <>
    <p className="dk-tpl-sub style-note">这些是 Agent 写定制画面时可以直接用的动效部件；它们按当前主题的节奏和缓动来动，同一个部件换个主题会有不同的感觉。下面的示例用的是默认主题。</p>
    <div className="tpl-grid style-grid" aria-label="动效">
      {parts.map(p=><article key={p.name} className="style-card">
        {p.video?<video className="style-thumb" src={`/api/motion/${p.name}.mp4`} autoPlay loop muted playsInline aria-label={`${p.zh}示例`}/>
          :<div className="style-thumb" aria-hidden="true"/>}
        <div className="style-body">
          <h3>{p.zh} <code>{p.name}</code></h3>
          <p>{p.use}</p>
        </div>
      </article>)}
    </div>
  </>;
}
