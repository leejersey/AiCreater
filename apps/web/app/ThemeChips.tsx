'use client';
import type {ThemeSummary} from '../lib/themes';

/** One row of theme chips (a dot of its stage and accent colors, and its name). `auto` adds a first chip that names the
 *  theme it would pick; used on the home composer and in the editor's properties. */
export function ThemeChips({themes,value,auto,disabled,label='画面主题',onChange}:{themes:ThemeSummary[];value:string;
  auto?:{id:string;reason:string};disabled?:boolean;label?:string;onChange:(id:string)=>void}){
  const dot=(t:ThemeSummary)=><span className="dk-theme-dot" aria-hidden="true" style={{background:t.preview.background,boxShadow:`inset 0 0 0 3px ${t.preview.background}, inset 0 0 0 9px ${t.preview.accent}`}}/>;
  const picked=themes.find(t=>t.id===auto?.id);
  return <div className="dk-theme-chips" role="radiogroup" aria-label={label}>
    {auto&&<button type="button" role="radio" aria-checked={value==='auto'} disabled={disabled} title={auto.reason}
      className={`dk-theme-chip${value==='auto'?' is-active':''}`} onClick={()=>onChange('auto')}>
      {picked&&dot(picked)}<span>自动{picked?` · ${picked.name_zh}`:''}</span>
    </button>}
    {themes.map(t=><button key={t.id} type="button" role="radio" aria-checked={value===t.id} disabled={disabled}
      title={`${t.name_zh}：适合${t.best_for.join('、')}`} className={`dk-theme-chip${value===t.id?' is-active':''}`} onClick={()=>onChange(t.id)}>
      {dot(t)}<span>{t.name_zh}</span>
    </button>)}
  </div>;
}
