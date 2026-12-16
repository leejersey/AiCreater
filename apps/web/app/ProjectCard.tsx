'use client';
import Link from 'next/link';
import {activeJobLabel,type ProjectSummary} from '../lib/editor';
import {courseSteps,visualFileUrl} from '../lib/visual-workbench';
import type {ThemeSummary} from '../lib/themes';
import {Spinner,Trash2,Film,ChevronRight} from './Icons';

export function projectStage(p:ProjectSummary):'needs_voice'|'to_confirm'|'done'{
  if(!p.scene_count||p.needs_voice||p.needs_timing)return 'needs_voice';
  return (p.confirmed_count??0)>=p.scene_count?'done':'to_confirm';
}

export function formatRelativeTime(iso?:string|null):string{
  if(!iso)return '时间未知';
  const ts=Date.parse(iso);
  if(Number.isNaN(ts))return '时间未知';
  const diff=Date.now()-ts;
  if(diff<60_000)return '刚刚';
  if(diff<3_600_000)return `${Math.floor(diff/60_000)} 分钟前`;
  if(diff<86_400_000)return `${Math.floor(diff/3_600_000)} 小时前`;
  const days=Math.floor(diff/86_400_000);
  if(days<7)return `${days} 天前`;
  const d=new Date(ts);
  const now=new Date();
  if(d.getFullYear()===now.getFullYear())return `${d.getMonth()+1}月${d.getDate()}日`;
  return `${d.getFullYear()}/${d.getMonth()+1}/${d.getDate()}`;
}

function statusMeta(p:ProjectSummary):{label:string;tone:'running'|'ready'|'warn'|'muted';spinning?:boolean}{
  const job=activeJobLabel(p);
  if(job)return {label:job,tone:'running',spinning:true};
  if(!p.scene_count)return {label:'待整理章节',tone:'muted'};
  if(p.needs_voice)return {label:'待配音',tone:'warn'};
  if(p.needs_timing)return {label:'待对齐',tone:'warn'};
  if(projectStage(p)==='done')return {label:p.exported?'已导出':'可导出',tone:'ready'};
  return {label:`已确认 ${p.confirmed_count??0}/${p.scene_count}`,tone:'muted'};
}

export function ProjectCard({
  project:p,
  theme,
  compact=false,
  deleting=false,
  busy=false,
  deleteIcon,
  onDelete,
}:{
  project:ProjectSummary;
  theme?:ThemeSummary;
  compact?:boolean;
  deleting?:boolean;
  busy?:boolean;
  deleteIcon?:React.ReactNode;
  onDelete?:(p:ProjectSummary)=>void;
}){
  const status=statusMeta(p);
  const steps=p.scene_count?courseSteps({
    chapters:p.scene_count,
    voiced:p.scene_count-(p.needs_voice??0)-(p.needs_timing??0),
    confirmed:p.confirmed_count??0,
    exported:!!p.exported,
  }):[];
  const doneSteps=steps.filter(s=>s.state==='done').length;

  return <article className={`course-card dk-card${compact?' dk-card-compact':''}`}>
    <Link href={'/p/'+p.id} className="dk-card-link">
      <div className="dk-card-thumb" style={!p.thumbnail&&theme?{background:theme.preview.background}:undefined}>
        {p.thumbnail ? (
          <img alt="" loading="lazy" src={visualFileUrl(p.id,p.thumbnail.job_id,p.thumbnail.file)}/>
        ) : (
          <div className="dk-card-placeholder" aria-hidden="true">
            {theme ? (
              <div className="dk-thumb-theme">
                <span className="dk-thumb-accent-line" style={{background:theme.preview.accent}}/>
                <span className="dk-thumb-bar" style={{background:theme.preview.surface}}/>
                <span className="dk-thumb-bar-sub"/>
              </div>
            ) : (
              <Film size={22} className="dk-thumb-icon"/>
            )}
          </div>
        )}
        <div className="dk-card-overlay-top">
          <span className={`dk-status-chip tone-${status.tone}`}>
            {status.spinning ? <Spinner size={10} className="icon-spin"/> : <i className="dk-status-dot" aria-hidden="true"/>}
            <span>{status.label}</span>
          </span>
        </div>
        <div className="dk-card-overlay-bottom">
          <span className="dk-meta-chip">{p.scene_count??0} 章</span>
          {theme&&<span className="dk-meta-chip">{theme.name_zh}</span>}
        </div>
      </div>

      <div className="dk-card-body">
        <h2 className="dk-card-title" title={p.title}>{p.title}</h2>
        {!!steps.length&&(
          <div className="dk-step-bar" aria-label={`制作进度：已完成 ${doneSteps} / ${steps.length} 步`} title={steps.map(s=>`${s.label}${s.detail?`(${s.detail})`:''}`).join(' → ')}>
            {steps.map(s=><span key={s.key} className={`dk-step-seg state-${s.state}`}/>)}
          </div>
        )}
        {p.active_job_state==='queued'&&<p className="dk-card-note">任务排队中 · 进入项目查看进度</p>}
      </div>
    </Link>

    <div className="dk-card-foot">
      <span className="dk-card-time" title={p.updated_at?new Date(p.updated_at).toLocaleString('zh-CN'):undefined}>
        {formatRelativeTime(p.updated_at)}{p.creator&&<> · {p.mine?'我':p.creator}</>}
      </span>
      <div className="dk-card-actions">
        {onDelete&&p.mine!==false&&(
          <button
            type="button"
            className="dk-icon-btn dk-icon-btn-danger course-delete-btn"
            disabled={busy||deleting||p.revision==null}
            onClick={()=>onDelete(p)}
            aria-label={'删除 '+p.title}
            title="删除项目"
          >
            {deleting?<Spinner size={13} className="icon-spin"/>:(deleteIcon??<Trash2 size={13}/>)}
          </button>
        )}
        <Link href={'/p/'+p.id} className="dk-open-link" aria-label={'打开 '+p.title}>
          <span>打开</span><ChevronRight size={13}/>
        </Link>
      </div>
    </div>
  </article>;
}
