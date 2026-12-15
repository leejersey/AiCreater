'use client';
import {useEffect,useRef,useState} from 'react';
import {AGENT_NAMES,type Availability,type ModelGroup,type ModelVariant} from '../../lib/agent-events';
import {ChevronDown,ChevronRight,RefreshCw} from '../Icons';

export type AgentKind='codex'|'agy';

function AgentBrandIcon({agent,size=16}:{agent:AgentKind;size?:number}){
  if(agent==='codex'){
    return <svg className="amp-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#e4e4e7" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3.2a4.6 4.6 0 0 1 4.1 2.5 4.6 4.6 0 0 1 4.4 5.7 4.6 4.6 0 0 1-1.9 6.3 4.6 4.6 0 0 1-6.6 2.1 4.6 4.6 0 0 1-6.6-2.1 4.6 4.6 0 0 1-1.9-6.3 4.6 4.6 0 0 1 4.4-5.7A4.6 4.6 0 0 1 12 3.2Z" strokeOpacity="0.88"/>
      <path d="M12 7.4v9.2M8 9.7l8 4.6M16 9.7l-8 4.6" strokeOpacity="0.72"/>
      <circle cx="12" cy="12" r="2" fill="#18181b" stroke="#e4e4e7" strokeWidth="1.4"/>
    </svg>;
  }
  return <svg className="amp-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="amp-agy-grad" x1="3" y1="20" x2="21" y2="4" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#3b82f6"/>
        <stop offset="48%" stopColor="#60a5fa"/>
        <stop offset="76%" stopColor="#f59e0b"/>
        <stop offset="100%" stopColor="#ef4444"/>
      </linearGradient>
    </defs>
    <path d="M5.2 19.2C7.4 13.6 9.6 5.2 12 5.2s4.6 8.4 6.8 14c-1.8-.9-3.7-3.4-6.8-3.4s-5 2.5-6.8 3.4Z" fill="url(#amp-agy-grad)"/>
  </svg>;
}

const EFFORT_HINT:Record<string,string>={
  Low:'更快响应',
  Medium:'均衡推荐',
  High:'深度推理',
  'Extra High':'极限推理',
};

type SubMenu=null|'model'|'effort';

export function AgentModelPicker({
  agent,
  available,
  availLoading,
  groups,
  activeGroup,
  activeVariant,
  disabled,
  open,
  onOpenChange,
  onPickAgent,
  onPickModel,
  onRefresh,
}:{
  agent:AgentKind;
  available:Availability|null;
  availLoading:boolean;
  groups:ModelGroup[];
  activeGroup:ModelGroup|null;
  activeVariant:ModelVariant|null;
  disabled:boolean;
  open:boolean;
  onOpenChange:(next:boolean)=>void;
  onPickAgent:(next:AgentKind)=>void;
  onPickModel:(modelId:string|null)=>void;
  onRefresh:()=>void;
}){
  const rootRef=useRef<HTMLDivElement>(null);
  const popRef=useRef<HTMLDivElement>(null);
  const [subMenu,setSubMenu]=useState<SubMenu>(null);
  const [subSide,setSubSide]=useState<'right'|'left'>('right');

  useEffect(()=>{
    if(!open){setSubMenu(null);return;}
    const onDown=(e:MouseEvent)=>{
      if(rootRef.current&&!rootRef.current.contains(e.target as Node))onOpenChange(false);
    };
    const onKey=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){
        if(subMenu)setSubMenu(null);
        else onOpenChange(false);
      }
    };
    document.addEventListener('mousedown',onDown);
    document.addEventListener('keydown',onKey);
    return()=>{
      document.removeEventListener('mousedown',onDown);
      document.removeEventListener('keydown',onKey);
    };
  },[open,subMenu,onOpenChange]);

  useEffect(()=>{
    if(!open||!subMenu||!popRef.current)return;
    const rect=popRef.current.getBoundingClientRect();
    const spaceRight=window.innerWidth-rect.right;
    setSubSide(spaceRight<244&&rect.left>244?'left':'right');
  },[open,subMenu]);

  const status=available?.[agent];
  const triggerName=activeGroup?.name??(availLoading?'加载模型…':AGENT_NAMES[agent]);
  const triggerTier=activeVariant?.label??'';
  const variants=activeGroup?.variants??[];
  const canPickEffort=variants.length>1;
  const effortLabel=activeVariant?.label||(variants.length?'默认':'自动');

  const handleSelectGroup=(g:ModelGroup)=>{
    const curLabel=activeVariant?.label;
    const matched=curLabel?g.variants.find(v=>v.label===curLabel):undefined;
    const target=matched??g.variants.find(v=>v.id===g.defaultId)??g.variants[0];
    onPickModel(target?.id??g.defaultId);
    setSubMenu(null);
  };

  const handleSelectVariant=(v:ModelVariant)=>{
    onPickModel(v.id);
    setSubMenu(null);
    onOpenChange(false);
  };

  return <div className="amp-root" ref={rootRef}>
    <button
      type="button"
      className={`chat-model-trigger amp-trigger${open?' open':''}`}
      disabled={disabled}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label="切换 Agent 与模型"
      onClick={()=>onOpenChange(!open)}
    >
      <AgentBrandIcon agent={agent} size={15}/>
      <span className="amp-trigger-name">{triggerName}</span>
      {triggerTier&&<span className="amp-trigger-tier">{triggerTier}</span>}
      <ChevronDown size={12} className="amp-trigger-chevron"/>
    </button>

    {open&&<div className="amp-popover" ref={popRef} role="dialog" aria-label="选择 Agent 与模型">
      <div className="amp-section" onMouseEnter={()=>setSubMenu(null)}>
        <div className="amp-section-head">
          <span>Agent 选择</span>
          <button
            type="button"
            className={`amp-refresh-btn${availLoading?' spinning':''}`}
            title="刷新本机模型列表"
            aria-label="刷新模型列表"
            disabled={availLoading}
            onClick={onRefresh}
          >
            <RefreshCw size={12}/>
          </button>
        </div>

        <div className="amp-list" role="radiogroup" aria-label="Agent 列表">
          {(['codex','agy'] as const).map(a=>{
            const st=available?.[a];
            const selected=agent===a;
            const offline=Boolean(st&&!st.signed_in);
            return <button
              key={a}
              type="button"
              role="radio"
              aria-checked={selected}
              className={`amp-row amp-agent-row${selected?' is-selected':''}`}
              onClick={()=>{onPickAgent(a);setSubMenu(null);}}
            >
              <AgentBrandIcon agent={a} size={16}/>
              <span className="amp-row-label">{AGENT_NAMES[a]}</span>
              {offline&&<span className="amp-row-status">{st?.installed?'未登录':'未安装'}</span>}
              {selected&&<span className="amp-active-dot" aria-hidden="true"/>}
            </button>;
          })}
        </div>
      </div>

      <div className="amp-divider" role="separator"/>

      <div className="amp-section">
        <div className="amp-section-head">
          <span>设置</span>
        </div>

        {status&&!status.signed_in&&<p className="amp-warn">{status.installed?'尚未登录':'尚未安装'}：{status.login_hint}</p>}

        <div className="amp-list">
          <button
            type="button"
            className={`amp-row amp-setting-row${subMenu==='model'?' is-open':''}`}
            aria-haspopup="listbox"
            aria-expanded={subMenu==='model'}
            aria-label="模型"
            onMouseEnter={()=>setSubMenu('model')}
            onClick={()=>setSubMenu('model')}
          >
            <span className="amp-row-label">模型</span>
            <span className="amp-row-value">{activeGroup?.name??(availLoading?'加载中…':'未检测')}</span>
            <ChevronRight size={13} className="amp-row-chevron"/>
          </button>

          <button
            type="button"
            className={`amp-row amp-setting-row${subMenu==='effort'?' is-open':''}${!canPickEffort?' is-static':''}`}
            disabled={!canPickEffort}
            aria-haspopup="listbox"
            aria-expanded={subMenu==='effort'}
            aria-label="推理强度"
            onMouseEnter={()=>{if(canPickEffort)setSubMenu('effort');}}
            onClick={()=>{if(canPickEffort)setSubMenu('effort');}}
          >
            <span className="amp-row-label">推理强度</span>
            <span className="amp-row-value">{effortLabel}</span>
            {canPickEffort&&<ChevronRight size={13} className="amp-row-chevron"/>}
          </button>
        </div>
      </div>

      {subMenu==='model'&&<div className={`amp-sub amp-sub-${subSide}`} role="listbox" aria-label={`${AGENT_NAMES[agent]} 模型列表`}>
        {availLoading&&!groups.length&&<div className="amp-skeleton" aria-label="正在获取模型">
          <span/><span/><span/>
        </div>}
        {groups.map(g=>{
          const selected=activeGroup?.key===g.key;
          return <button
            key={g.key}
            type="button"
            role="option"
            aria-selected={selected}
            className={`amp-sub-row${selected?' is-selected':''}`}
            onClick={()=>handleSelectGroup(g)}
          >
            <span className="amp-sub-label">{g.name}</span>
            {g.isNew&&<span className="amp-badge">New</span>}
            {selected&&<span className="amp-active-dot" aria-hidden="true"/>}
          </button>;
        })}
        {!availLoading&&!groups.length&&<p className="amp-empty">
          {status?.signed_in?'未检测到模型列表，点击刷新重试':'登录后自动加载可用模型'}
        </p>}
      </div>}

      {subMenu==='effort'&&canPickEffort&&<div className={`amp-sub amp-sub-effort amp-sub-${subSide}`} role="listbox" aria-label="推理强度列表">
        {variants.map(v=>{
          const selected=activeVariant?.id===v.id;
          const label=v.label||v.id;
          const hint=EFFORT_HINT[label];
          return <button
            key={v.id}
            type="button"
            role="option"
            aria-selected={selected}
            className={`amp-sub-row${selected?' is-selected':''}`}
            onClick={()=>handleSelectVariant(v)}
          >
            <span className="amp-sub-label">{label}</span>
            {hint&&<span className="amp-sub-hint">{hint}</span>}
            {selected&&<span className="amp-active-dot" aria-hidden="true"/>}
          </button>;
        })}
      </div>}
    </div>}
  </div>;
}
