// Layouts and templates as the pages use them: the field specs (packages/scene-layouts/layouts/*.json, served by the API),
// a course's layout plan, and the built-in / own video templates. The server checks everything again; these helpers only
// shape forms and catch the obvious before a request.

export type TextField={type:'text';label:string;max:number;optional?:boolean};
export type NumberField={type:'number';label:string;min:number;max:number;optional?:boolean};
export type ChoiceField={type:'choice';label:string;options:string[];optional?:boolean};
export type ListField={type:'list';label:string;max:number;items:[number,number]};
export type RowsField={type:'rows';label:string;items:[number,number];fields:Record<string,TextField|NumberField|ChoiceField>};
export type Field=TextField|NumberField|ChoiceField|ListField|RowsField;
export type Layout={id:string;name:string;use:string;fields:Record<string,Field>};
export type Content=Record<string,unknown>;

export type PlanChapter={scene_id:string;layout:string|null;content?:Content;stale?:boolean};
export type LayoutPlan={template:{id:string;name:string;layouts:string[][];steps:string[];pacing:{transition:string;hold_seconds:number}}|null;
  filled_at:string|null;chapters:PlanChapter[];layouts:Layout[]};

export type Formula={name:string;fits:string;hook_pattern:string;steps:{role:string;seconds:number;does:string;technique:string}[];
  rhythm:string;visual_rules:string[];ending:string;variations:string;avoid:string[]};
export type Template={id:string;name:string;summary:string;categories:string[];angle:string;duration:[number,number];theme:string;
  formula:Formula;layouts:string[][];pacing:{transition:string;hold_seconds:number};guide?:string;builtin:boolean;
  previews:string[];example_title?:string;source?:string;created_at?:string;
  /** Saved templates are shared: who made it, whether it is the viewer's, and how many scene examples it keeps. */
  creator?:string|null;mine?:boolean;examples?:number};
export type TemplateLibrary={templates:Template[];own:Template[];shared?:Template[];layouts:Layout[];categories:string[]};

export const ANGLE_LABELS:Record<string,string>={myth:'误区',compare:'对比',howto:'教程',explain:'讲原理',journey:'经历',news:'新闻',list:'清单',
  case:'案例',trend:'趋势',contrarian:'反常识',qa:'问答',custom:'自定义'};

export const layoutName=(layouts:Layout[],id:string|null|undefined)=>layouts.find(l=>l.id===id)?.name??id??'未选';

/** Empty content for a layout: required texts empty, lists and rows at their minimum count. */
export function blankContent(layout:Layout):Content{
  const out:Content={};
  for(const [key,field] of Object.entries(layout.fields)){
    if(field.type==='text'&&!field.optional)out[key]='';
    else if(field.type==='number'&&!field.optional)out[key]=0;
    else if(field.type==='choice'&&!field.optional)out[key]=field.options[0];
    else if(field.type==='list')out[key]=Array.from({length:field.items[0]},()=>'');
    else if(field.type==='rows')out[key]=Array.from({length:field.items[0]},()=>blankRow(field));
  }
  return out;
}
export function blankRow(field:RowsField):Content{
  return Object.fromEntries(Object.entries(field.fields).filter(([,f])=>!f.optional).map(([k,f])=>[k,f.type==='number'?0:f.type==='choice'?f.options[0]:'']));
}

/** Carries what fits from one layout's content to another's: fields of the same name and kind. */
export function migrateContent(from:Content,to:Layout):{content:Content;dropped:string[]}{
  const content=blankContent(to),dropped:string[]=[];
  for(const [key,value] of Object.entries(from)){
    const field=to.fields[key];
    if(!field){dropped.push(key);continue;}
    if((field.type==='text'||field.type==='choice')&&typeof value==='string')content[key]=field.type==='text'?value.slice(0,field.max):field.options.includes(value)?value:field.options[0];
    else if(field.type==='number'&&typeof value==='number')content[key]=value;
    else if(field.type==='list'&&Array.isArray(value))content[key]=value.filter(v=>typeof v==='string').slice(0,field.items[1]).map(v=>(v as string).slice(0,field.max));
    else if(field.type==='rows'&&Array.isArray(value))content[key]=value.slice(0,field.items[1]).map(v=>{
      const row=(v&&typeof v==='object'?v:{}) as Content;
      return Object.fromEntries(Object.entries(field.fields).flatMap(([k,f])=>k in row&&(f.type==='number'?typeof row[k]==='number':typeof row[k]==='string')?[[k,f.type==='text'?(row[k] as string).slice(0,f.max):row[k]]]:[]));
    });
    else dropped.push(key);
  }
  return {content,dropped};
}

const chars=(s:string)=>Array.from(s).length;
/** The first problem the server would report, in its words, or '' (client-side hint only). */
export function contentProblem(layout:Layout,content:Content):string{
  const scalar=(v:unknown,f:TextField|NumberField|ChoiceField,where:string)=>{
    if(f.type==='text'){if(typeof v!=='string'||!v.trim())return f.optional?'':`${where}：需要文字`;if(chars(v.trim())>f.max)return `${where}：最多 ${f.max} 个字`;}
    if(f.type==='number'&&v!==undefined&&v!==''&&(typeof v!=='number'||v<f.min||v>f.max))return `${where}：需要 ${f.min}–${f.max} 的数字`;
    return '';
  };
  for(const [key,field] of Object.entries(layout.fields)){
    const v=content[key];
    if(field.type==='list'||field.type==='rows'){
      const list=Array.isArray(v)?v:[];
      if(list.length<field.items[0]||list.length>field.items[1])return `${field.label}：需要 ${field.items[0]}–${field.items[1]} 项`;
      for(const [i,item] of list.entries()){
        if(field.type==='list'){const p=scalar(item,{type:'text',label:field.label,max:field.max},`${field.label}第 ${i+1} 项`);if(p)return p;}
        else for(const [k,f] of Object.entries(field.fields)){const p=scalar((item as Content)?.[k],f,`${field.label}第 ${i+1} 项的${f.label}`);if(p)return p;}
      }
      continue;
    }
    const p=scalar(v,field,field.label);if(p)return p;
  }
  return '';
}

/** Drops empty optional values before sending (the server treats them as absent anyway). */
export function cleanContent(layout:Layout,content:Content):Content{
  const out:Content={};
  for(const [key,field] of Object.entries(layout.fields)){
    const v=content[key];
    if(field.type==='rows'&&Array.isArray(v))out[key]=v.map(row=>Object.fromEntries(Object.entries(row as Content).filter(([k,x])=>k in field.fields&&x!==''&&x!==undefined)));
    else if(v!==''&&v!==undefined&&v!==null)out[key]=v;
  }
  return out;
}

// A template picked in the library before a topic is chosen: kept in this browser until the manuscript page takes it.
const PENDING='aicreater.pendingTemplate';
export type PendingTemplate={id:string;name:string};
export function readPendingTemplate():PendingTemplate|null{
  if(typeof window==='undefined')return null;
  try{const v=JSON.parse(window.localStorage.getItem(PENDING)??'null');
    return v&&typeof v.id==='string'&&typeof v.name==='string'&&v.id.length<=40&&v.name.length<=20?{id:v.id,name:v.name}:null;}catch{return null;}
}
export function writePendingTemplate(value:PendingTemplate|null){
  if(typeof window==='undefined')return;
  if(value)window.localStorage.setItem(PENDING,JSON.stringify(value));else window.localStorage.removeItem(PENDING);
}
/** Templates whose angle matches a topic's 讲法 first, then the rest (built-in before own). */
export function recommended(templates:Template[],angle?:string|null):Template[]{
  const structure:Record<string,string[]>={myth:['myth','contrarian'],compare:['compare'],howto:['howto','list'],journey:['journey','case'],
    problem:['explain','myth'],story:['journey','case'],history:['trend','journey']};
  const wanted=angle?structure[angle]??[angle]:[];
  return [...templates].sort((a,b)=>Number(wanted.includes(b.angle))-Number(wanted.includes(a.angle)));
}
