// The agent panel's conversation, built from the session's event stream (services/agent/sessions.py): message deltas
// joined by message id, tool calls merged by id (the latest state wins), permission requests with their answers.

export type AgentEvent={seq:number;kind:string;payload:Record<string,any>;at?:string};
export type AgentSession={id:string;project_id:string;agent:'codex'|'agy';model:string|null;state:'idle'|'running'|'stopped';title:string|null;created_at:string;updated_at?:string};
export type ToolCall={id:string;server:string;name:string;args:unknown;status:string;result:string;error:string|null};
export type ChatItem=
  |{type:'user';key:string;text:string}
  |{type:'assistant';key:string;text:string}
  |{type:'thinking';key:string;text:string}
  |{type:'tool';key:string;tool:ToolCall}
  |{type:'permission';key:string;id:string;title:string;options:{id:string;name:string;kind:string}[];answer?:string|null;answered:boolean;expired?:boolean}
  |{type:'notice';key:string;text:string}
  |{type:'error';key:string;text:string}
  |{type:'done';key:string;usage:Record<string,number>};

export type AgentModel={id:string;name:string;efforts?:string[];default_effort?:string|null};
export type Availability={[agent in 'codex'|'agy']:{installed:boolean;version:string|null;signed_in:boolean;login_hint:string;models?:AgentModel[];default_model?:string|null;default_effort?:string|null}};
export const AGENT_NAMES={codex:'Codex',agy:'Antigravity'} as const;

export type ModelBrand='gemini'|'claude'|'openai'|'orchestrator';
export type ModelVariant={id:string;label:string};
export type ModelGroup={key:string;name:string;brand:ModelBrand;defaultId:string;variants:ModelVariant[];isNew?:boolean};

const EFFORT_LABELS:Record<string,string>={low:'Low',medium:'Medium',high:'High',xhigh:'XHigh',max:'Max',ultra:'Ultra',persistent:'Persistent'};
const EFFORT_ORDER=['low','medium','high','xhigh','max','ultra','persistent'];

export function formatEffort(raw:string):string{
  const k=raw.trim().toLowerCase();
  return EFFORT_LABELS[k]??(raw.trim()?raw.trim()[0].toUpperCase()+raw.trim().slice(1):'');
}

function detectBrand(agent:'codex'|'agy',id:string,name:string):ModelBrand{
  if(agent==='codex')return 'openai';
  const low=`${id} ${name}`.toLowerCase();
  if(low.includes('orchestrator'))return 'orchestrator';
  if(low.includes('claude'))return 'claude';
  return 'gemini';
}

function variantRank(label:string):number{
  const idx=EFFORT_ORDER.indexOf(label.trim().toLowerCase());
  return idx>=0?idx:99;
}

/** Group flat CLI models into compact model families with selectable effort/variant tiers. */
export function groupAgentModels(agent:'codex'|'agy',models:AgentModel[]|undefined,defaultEffort?:string|null):ModelGroup[]{
  const list=models??[];
  if(!list.length)return [];
  if(agent==='codex'){
    return list.map((m,idx)=>{
      const efforts=m.efforts?.length?m.efforts:[];
      const variants:ModelVariant[]=efforts.length?efforts.map(e=>({id:`${m.id}@${e}`,label:formatEffort(e)})):[{id:m.id,label:''}];
      const pref=(m.default_effort??defaultEffort??'').toLowerCase();
      const matched=pref?variants.find(v=>v.id.toLowerCase()===`${m.id}@${pref}`):undefined;
      return {key:m.id,name:m.name,brand:'openai',defaultId:matched?.id??variants[0].id,variants,isNew:idx===0};
    });
  }
  const map=new Map<string,ModelGroup>();
  for(const m of list){
    const match=m.name.match(/^(.+?)\s*\(([^()]+)\)$/);
    const base=match?match[1].trim():m.name.trim();
    const tier=match?formatEffort(match[2].trim()):'';
    const existing=map.get(base);
    if(existing){
      if(!existing.variants.some(v=>v.id===m.id))existing.variants.push({id:m.id,label:tier});
    }else{
      const brand=detectBrand('agy',m.id,base);
      const low=base.toLowerCase();
      map.set(base,{key:base,name:base,brand,defaultId:m.id,variants:[{id:m.id,label:tier}],isNew:low.includes('neon')||brand==='orchestrator'});
    }
  }
  const out=[...map.values()];
  for(const g of out){
    const allEffort=g.variants.every(v=>variantRank(v.label)<99);
    if(allEffort){
      g.variants.sort((a,b)=>variantRank(a.label)-variantRank(b.label));
      // Prefer Medium for Claude when defaultId was Low so the default display matches familiar tiers.
      if(g.brand==='claude'&&g.variants.find(v=>v.id===g.defaultId)?.label==='Low'){
        const med=g.variants.find(v=>v.label==='Medium')??g.variants[g.variants.length-1];
        if(med)g.defaultId=med.id;
      }
    }
  }
  return out;
}

export function resolveActiveModel(groups:ModelGroup[],selectedId:string|null,defaultModelId?:string|null):{group:ModelGroup|null;variant:ModelVariant|null}{
  if(!groups.length)return {group:null,variant:null};
  if(selectedId){
    for(const g of groups){
      const exact=g.variants.find(v=>v.id===selectedId);
      if(exact)return {group:g,variant:exact};
      if(g.key===selectedId){
        const def=g.variants.find(v=>v.id===g.defaultId)??g.variants[0]??null;
        return {group:g,variant:def};
      }
    }
  }
  if(defaultModelId){
    const base=defaultModelId.split('@')[0];
    const g=groups.find(item=>item.key===defaultModelId||item.key===base||item.variants.some(v=>v.id===defaultModelId));
    if(g){
      const v=g.variants.find(item=>item.id===defaultModelId)??g.variants.find(item=>item.id===g.defaultId)??g.variants[0]??null;
      return {group:g,variant:v};
    }
  }
  const first=groups[0];
  return {group:first,variant:first.variants.find(v=>v.id===first.defaultId)??first.variants[0]??null};
}

export function buildItems(events:AgentEvent[]):ChatItem[]{
  const items:ChatItem[]=[];
  const byKey=new Map<string,ChatItem>();
  const add=(item:ChatItem)=>{items.push(item);byKey.set(item.key,item);};
  for(const e of events){
    const p=e.payload??{};
    if(e.kind==='user')add({type:'user',key:'u'+e.seq,text:String(p.text??'')});
    else if(e.kind==='message')add({type:'assistant',key:'m'+e.seq,text:String(p.text??'')});
    else if(e.kind==='message_delta'||e.kind==='thinking_delta'){
      const type=e.kind==='message_delta'?'assistant':'thinking';
      const key=`${type}:${p.id??''}`;
      const last=items[items.length-1];
      // Chunks of one message come in order; a new id (or anything in between) starts a new bubble.
      if(last&&last.type===type&&last.key.startsWith(key+':'))last.text+=String(p.text??'');
      else add({type,key:`${key}:${e.seq}`,text:String(p.text??'')} as ChatItem);
    }
    else if(e.kind==='thinking')add({type:'thinking',key:'t'+e.seq,text:String(p.text??'')});
    else if(e.kind==='tool'){
      const key='tool:'+(p.id??e.seq);
      const tool:ToolCall={id:String(p.id??e.seq),server:String(p.server??''),name:String(p.name??''),args:p.args,status:String(p.status??''),result:String(p.result??''),error:p.error?String(p.error):null};
      const existing=byKey.get(key);
      if(existing&&existing.type==='tool')existing.tool={...existing.tool,...tool,result:tool.result||existing.tool.result,args:tool.args??existing.tool.args};
      else add({type:'tool',key,tool});
    }
    else if(e.kind==='permission')add({type:'permission',key:'p:'+p.id,id:String(p.id),title:String(p.title??'权限请求'),options:p.options??[],answered:false});
    else if(e.kind==='permission_answer'){
      const existing=byKey.get('p:'+p.id);
      if(existing&&existing.type==='permission'){existing.answered=true;existing.answer=p.option??null;}
    }
    else if(e.kind==='notice'){
      const text=String(p.message??'');
      if(/已中断|已停止/.test(text)){
        for(const prev of items){
          if(prev.type==='permission'&&!prev.answered){prev.answered=true;prev.expired=true;}
          if(prev.type==='tool'&&prev.tool.status==='running'){prev.tool={...prev.tool,status:'interrupted'};}
        }
      }
      add({type:'notice',key:'n'+e.seq,text});
    }
    else if(e.kind==='error')add({type:'error',key:'e'+e.seq,text:String(p.message??'')});
    else if(e.kind==='done')add({type:'done',key:'d'+e.seq,usage:p.usage??{}});
  }
  return items;
}

/** One line for a tool call card: what it did, in words. */
export function toolLabel(t:ToolCall):string{
  const names:Record<string,string>={get_project:'查看项目',get_script:'读取文稿',write_script:'写入文稿',edit_chapter:'改口播',list_templates:'看模版',get_template:'读模版',
    apply_template:'套用模版',list_layouts:'看版式',set_chapter_layout:'设版式和文字',check_scene:'检查画面',render_chapter:'出画面',edit_scene_text:'改画面文字',
    accept_chapters:'确认版本',request_voice:'申请配音（付费）',run_confirmed:'执行已确认的操作',review:'内容审核',export_video:'导出整片',get_export:'查看导出',
    wait_tasks:'等待任务',hot_topics:'看热点',set_chapter_timing:'设停留和转场',move_chapter:'调整顺序',set_music:'设背景音乐',set_captions:'设字幕样式',
    create_project:'新建项目',list_projects:'列出项目',split_chapter:'拆分章节',merge_with_next:'合并章节',delete_chapter:'删除章节',list_themes:'看主题',set_theme:'换主题',confirm:'确认付费操作',
    list_overlays:'看叠加轨',set_overlays:'改叠加轨与关键帧'};
  if(t.server==='aicreater')return names[t.name]??t.name;
  if(t.server==='shell')return '运行命令';
  if(t.server==='files')return '修改文件';
  return t.name||'工具';
}

export function usageText(u:Record<string,number>):string{
  const input=u.input_tokens??u.inputTokens,output=u.output_tokens??u.outputTokens;
  return input!=null?`输入 ${Number(input).toLocaleString('zh-CN')} · 输出 ${Number(output??0).toLocaleString('zh-CN')} token`:'';
}
