'use client';
// The manuscript page's two smaller dialogs: 更多设置 (audience, length, theme, format, key points) and the opening
// hooks (3 to choose from, replacing the first section's narration).
import {Modal} from '../../Modal';
import {ThemePicker} from '../../ThemePicker';
import {Spinner} from '../../Icons';
import {outlinePlaceholder,isTeachingStyle} from '../../../lib/teaching-style';
import type {ThemeSummary} from '../../../lib/themes';
import type {ManuscriptHook} from '../../../lib/research';
import type {DraftData} from '../../../lib/drafts';

type Course=DraftData['course'];

export function SettingsModal({open,onClose,blocked,value,change,themes,themeId,suggested,suggestion,manuscriptFormat}:{open:boolean;onClose:()=>void;blocked:boolean;
  value:Course;change:(patch:Partial<Course>)=>void;themes:ThemeSummary[];themeId?:string;suggested?:string;suggestion?:{id:string;reason:string};manuscriptFormat:'plain'|'markdown'}){
  return <Modal
      open={open}
      onClose={onClose}
      title="更多设置"
      maxWidth="680px"
      footer={<button type="button" className="btn-modal-confirm primary" onClick={onClose}>完成</button>}
    >
      <fieldset disabled={blocked} className="more-settings-modal-body" style={{border:0,padding:0,margin:0,minWidth:0}}>
        <div className="more-settings-row">
          <label>目标受众（可选）
            <input maxLength={80} value={value.audience??''} onChange={e=>change({audience:e.target.value})} placeholder="例如：初学者 / 大学生"/>
          </label>
          <label>建议时长（可选）
            <input maxLength={40} value={value.duration_hint??''} onChange={e=>change({duration_hint:e.target.value})} placeholder="例如：3分钟"/>
          </label>
        </div>
        {themes.length>0&&<div>
          <label style={{marginBottom:'6px'}}>画面主题</label>
          <ThemePicker themes={themes} value={themeId??''} suggested={suggested} onChange={id=>change({theme_id:id})}/>
          {suggestion&&<p className="hint">推荐「{themes.find(t=>t.id===suggestion.id)?.name_zh}」：{suggestion.reason}{value.theme_id&&value.theme_id!==suggestion.id?'（你已另选）':''}。</p>}
          <p className="hint">整门课使用同一个主题，之后可在工作台更换，已确认的章节不用重新生成。</p>
        </div>}
        <label>文稿格式
          <select value={manuscriptFormat} onChange={e=>change({manuscript_format:e.target.value as 'plain'|'markdown'})}>
            <option value="markdown">Markdown · AI 联合生成口播与素材</option>
            <option value="plain">纯文本 · 仅口播（兼容旧稿）</option>
          </select>
        </label>
        <label>核心要点（直接生成时使用，可选）
          <textarea maxLength={1000} rows={3} value={value.outline??''} onChange={e=>change({outline:e.target.value})} placeholder={outlinePlaceholder(isTeachingStyle(value.teaching_style)?value.teaching_style:'popular')}/>
        </label>
      </fieldset>
    </Modal>;
}

export function HooksModal({open,onClose,loading,hooks,onApply}:{open:boolean;onClose:()=>void;loading:boolean;hooks:ManuscriptHook[];onApply:(hook:ManuscriptHook)=>void}){
  return <Modal
      open={open}
      onClose={onClose}
      title="开场钩子 3 选 1（替换第 1 段口播）"
      maxWidth="760px"
      footer={<button type="button" className="btn-modal-cancel" onClick={onClose}>关闭</button>}
    >
      {loading?<p className="hint"><Spinner size={15} className="icon-spin"/> 正在为当前文稿定制 3 种风格的黄金前 10 秒开场…</p>
        :<div className="hooks-grid">
          {hooks.map(h=><div key={h.type} className="hook-card">
            <div className="research-item-meta">
              <span className="research-plat-tag">{h.label}</span>
              <span className="research-cover-badge">封面大字：{h.cover_line}</span>
            </div>
            <p className="hook-opening">「{h.opening}」</p>
            <p className="hint" style={{margin:0}}>留存原理：{h.why}</p>
            <div>
              <button type="button" className="btn-accent research-pitch-use" onClick={()=>onApply(h)}>替换第 1 段开场</button>
            </div>
          </div>)}
        </div>}
    </Modal>;
}
