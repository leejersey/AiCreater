import type {TeachingStyle} from './teaching-style';

export type ThemeLook={background:{kind:string};surface:{kind:string};type:{displayWeight:number;titleScale:number};
 motion:{pace:string;easing:string;entrance:string;emphasis:string;transition:string}};
export type ThemeSummary={id:string;name:string;name_zh:string;description_zh:string;mood:string[];best_for:string[];dark:boolean;default:boolean;
 preview:{background:string;surface:string;foreground:string;accent:string};
 /** Theme v2 (optional in older responses): title / body font names, the look, and whether a sample frame exists. */
 fonts?:{display:string;body:string};look?:ThemeLook;image?:boolean;
 /** A theme from the shared library (recreated), with its creator. */
 library?:boolean;creator?:string|null;owner?:string|null};
/** Plain words for a theme's look, as the gallery shows them. */
export const LOOK_WORDS={
 background:{solid:'纯色',gradient:'渐变',grid:'网格',dots:'点阵',grain:'颗粒',scanlines:'扫描线',glow:'光斑',paper:'纸纹'} as Record<string,string>,
 surface:{flat:'平面卡片',outline:'描边卡片',shadow:'阴影卡片',glass:'玻璃卡片',paper:'纸片卡片',none:'无卡片'} as Record<string,string>,
 pace:{calm:'舒缓',normal:'适中',snappy:'利落'} as Record<string,string>,
 entrance:{fade:'淡入',rise:'上浮',scale:'缩放',mask:'遮罩',blur:'模糊',type:'逐字'} as Record<string,string>,
 emphasis:{glow:'光晕',underline:'下划线',pop:'弹出',marker:'荧光笔',shake:'抖动'} as Record<string,string>,
 transition:{crossfade:'交叠',slide:'滑动',wipe:'擦除',zoom:'缩放',cut:'硬切'} as Record<string,string>,
};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const color=(v:unknown):v is string=>typeof v==='string'&&/^#[0-9a-f]{6}$/.test(v);
const words=(v:unknown,max:number):v is string[]=>Array.isArray(v)&&v.length<=max&&v.every(w=>typeof w==='string'&&w.length<=40);
const invalid=()=>new Error('主题列表无效，请刷新页面。');

export function parseThemes(value:unknown):ThemeSummary[]{
 if(!Array.isArray(value)||!value.length||value.length>40)throw invalid();
 const ids=new Set<string>();
 const themes=value.map(v=>{
  if(!object(v)||typeof v.id!=='string'||!/^[a-z][a-z0-9-]{1,39}$/.test(v.id)||ids.has(v.id)||typeof v.name!=='string'||typeof v.name_zh!=='string'||
   typeof v.description_zh!=='string'||v.description_zh.length>200||!words(v.mood,8)||!words(v.best_for,8)||typeof v.dark!=='boolean'||typeof v.default!=='boolean'||
   !object(v.preview)||!['background','surface','foreground','accent'].every(k=>color((v.preview as Record<string,unknown>)[k])))throw invalid();
  ids.add(v.id);
  const p=v.preview as Record<string,string>;
  const f=object(v.fonts)&&typeof v.fonts.display==='string'&&typeof v.fonts.body==='string'?{display:v.fonts.display,body:v.fonts.body}:undefined;
  const l=v.look as ThemeLook|undefined;
  const look=object(l)&&object(l.background)&&object(l.surface)&&object(l.type)&&object(l.motion)&&typeof l.background.kind==='string'&&typeof l.surface.kind==='string'?l:undefined;
  return{id:v.id,name:v.name,name_zh:v.name_zh,description_zh:v.description_zh,mood:v.mood,best_for:v.best_for,dark:v.dark,default:v.default,
   preview:{background:p.background,surface:p.surface,foreground:p.foreground,accent:p.accent},...(f?{fonts:f}:{}),...(look?{look}:{}),image:v.image===true,
   ...(v.library===true?{library:true,creator:typeof v.creator==='string'?v.creator:null,owner:typeof v.owner==='string'?v.owner:null}:{})};
 });
 if(themes.filter(t=>t.default).length!==1)throw invalid();
 return themes;
}
// A first suggestion; the person always picks. Words in the manuscript decide when they clearly point one way,
// otherwise the teaching style does. No model call.
const SUGGESTED:Record<TeachingStyle,string>={popular:'chalk-garden',technical:'blueprint'};
const SIGNALS:[string,RegExp,string][]=[
 ['terminal-green',/```|代码|命令行?|终端|编程|脚本|函数|python|javascript|typescript|\bgit\b|shell|bash|npm|pip|安装依赖/gi,'文稿里有代码和命令'],
 ['swiss-ikb',/数据|统计|图表|指标|百分比|增长率|同比|环比|分布|\d+(?:\.\d+)?\s*%/g,'文稿以数据和统计为主'],
 ['paper-press',/历史|文学|哲学|读书|小说|诗|文化|艺术|人物|思想/g,'文稿偏人文社科'],
 ['warm-keynote',/产品|用户|功能|发布|体验|上线|版本更新/g,'文稿在介绍产品'],
 ['blueprint',/架构|系统|原理|机制|模块|算法|协议|网络|检索|模型/g,'文稿在拆解技术原理'],
 ['neon',/人工智能|大模型|未来|前沿|科技趋势|黑科技|赛博/g,'文稿在讲前沿科技'],
 ['notebook',/生活|技巧|笔记|学习方法|小妙招|日常|攻略|手账/g,'文稿是生活技巧或学习笔记'],
 ['editorial',/观点|深度|评论|社会|故事|访谈/g,'文稿是观点或深度内容'],
 ['minimal',/方法论|原则|极简|效率|清单/g,'文稿在讲方法和原则'],
];
export function suggestTheme(themes:ThemeSummary[],style:TeachingStyle,text=''):{id:string;reason:string}{
 const scored=SIGNALS.filter(([id])=>themes.some(t=>t.id===id)).map(([id,pattern,reason])=>({id,reason,hits:(text.match(pattern)??[]).length}))
  .sort((a,b)=>b.hits-a.hits);
 // Clear only: ahead of the runner-up with at least three hits (one for a one-sentence idea, as on the home page).
 const enough=text.trim().length<120?1:3;
 if(scored[0]&&scored[0].hits>=enough&&scored[0].hits>(scored[1]?.hits??0))return{id:scored[0].id,reason:scored[0].reason};
 const id=themes.find(t=>t.id===SUGGESTED[style])?.id??themes.find(t=>t.default)!.id;
 return{id,reason:style==='technical'?'按「知识干货」推荐':'按「通俗科普」推荐'};
}
export function suggestedTheme(themes:ThemeSummary[],style:TeachingStyle,text=''):string{return suggestTheme(themes,style,text).id;}
export function themeName(themes:ThemeSummary[],id:string|undefined):string{
 return themes.find(t=>t.id===id)?.name_zh??id??'默认';
}
