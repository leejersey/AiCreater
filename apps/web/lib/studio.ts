// 选题台 (services/studio/topics.py): the account's keywords, daily topic cards with their evidence, and handing a card to
// the new-video page as a research brief, so its facts and sources reach the manuscript and the content review.
import type {Evidence} from './review';
import {FORMULA,within} from './contracts';
import type {HotItem} from './hot';

export const PLATFORM_LABELS: Record<string,string> = {bilibili:'B站',douyin:'抖音',xiaohongshu:'小红书',wechat:'公众号',youtube:'YouTube'};
export const SCORE_LABELS = {heat:'热度',fit:'匹配',visual:'可视化',timeliness:'时效'} as const;
export type ScoreKey = keyof typeof SCORE_LABELS;
export type TopicCard = {title:string;judgement:string;audience:string;platforms:string[];window:string;hook:string;pain_point:string;angle:string;
  evidence:string[];gaps:string;risks:string;scores:Record<ScoreKey,{score:number;reason:string}>;starred:boolean};
export type TopicFeed = {id:string;day:string;trigger:'manual'|'daily'|'basket'|'single';keywords:string[];cards:TopicCard[];findings:string[];evidence:Evidence[];created_at:string;sources?:HotItem[]};
export type FeedResponse = {feed:TopicFeed|null;days:string[];manual_left:number;today?:string};
export type CreatorProfile = {keywords:string[];daily_auto:boolean};

/** 「RAG, Agent，向量库 」→ ['RAG','Agent','向量库']: commas (either width), 、 or new lines; duplicates and blanks dropped. */
export function parseKeywords(text:string):string[] {
  return [...new Set(text.split(/[,，、\n]+/).map(k=>k.trim()).filter(Boolean))].slice(0,10);
}

export const totalScore = (c:TopicCard) => (Object.keys(SCORE_LABELS) as ScoreKey[]).reduce((n,k)=>n+c.scores[k].score,0);

/** Starred cards first, then by total score; the original index is kept for starring. */
export function rankedCards(cards:TopicCard[]):{card:TopicCard;index:number}[] {
  return cards.map((card,index)=>({card,index})).sort((a,b)=>Number(b.card.starred)-Number(a.card.starred)||totalScore(b.card)-totalScore(a.card)||a.index-b.index);
}



// 拆解库 (services/studio/breakdowns.py) ----------------------------------------------------------------------------
export type BreakdownSegment = {start:number|null;end:number|null;role:string;summary:string};
export type BreakdownCard = {summary:string;hook:{copy_type:string;opening:string;visual_type:string;alignment:string;strength:number;reason:string};
  segments:BreakdownSegment[];rhythm:{model:string;beats:{t:number|null;what:string}[]};visuals:string;conversion:string;compliance:string;
  transferable:string[];not_transferable:string[]};
export type Breakdown = {id:string;state:'queued'|'running'|'succeeded'|'failed';card:BreakdownCard|null;error:string|null;created_at:string;
  video_kept_until:string|null;source:{kind:'upload'|'link'|'text';title?:string;platform?:string;url?:string;duration?:number;frames_note?:string};
  transcript?:{start:number;end:number;text:string}[];frames?:{t:number;file:string;description:string}[]};
export type FormulaStep = {role:string;seconds:number;does:string;technique:string};
export type Formula = {name:string;fits:string;hook_pattern:string;steps:FormulaStep[];rhythm:string;visual_rules:string[];ending:string;variations:string;avoid:string[]};
export type SavedFormula = {id:string;breakdown_ids:string[];formula:Formula;confirmed:boolean;created_at:string};
/** A confirmed formula kept in the new-video draft (the API checks it again: services/studio/breakdowns.check_formula). */
export function isFormula(v:unknown):v is Formula {
  const f=v as Formula,F=FORMULA,str=(x:unknown,max:number)=>typeof x==='string'&&x.trim().length>0&&x.length<=max;
  const list=(x:unknown,count:number[])=>Array.isArray(x)&&within(x.length,count)&&x.every(i=>str(i,F.item));
  return !!f&&typeof f==='object'&&str(f.name,F.name)&&str(f.hook_pattern,F.hook_pattern)&&Array.isArray(f.steps)&&within(f.steps.length,F.steps)&&
    f.steps.every(s=>!!s&&F.roles.includes(s.role)&&Number.isInteger(s.seconds)&&within(s.seconds,F.step_seconds)&&str(s.does,F.step_does)&&str(s.technique,F.step_technique))&&
    str(f.rhythm,F.rhythm)&&str(f.ending,F.ending)&&list(f.visual_rules,F.visual_rules)&&list(f.avoid,F.avoid)&&typeof f.fits==='string'&&typeof f.variations==='string';
}

export const BREAKDOWN_STATE = {queued:'排队中',running:'拆解中',succeeded:'已完成',failed:'失败'} as const;

export const pending = (list:Breakdown[]) => list.some(b=>b.state==='queued'||b.state==='running');
export const formulaSeconds = (f:Formula) => f.steps.reduce((n,s)=>n+s.seconds,0);


/** Where each segment sits on the video's timeline, in percent; segments without times are left out. */
export function segmentBars(segments:BreakdownSegment[],duration?:number){
  const end=duration||Math.max(0,...segments.map(s=>s.end??0));
  if(!end)return [];
  return segments.filter(s=>s.start!==null&&s.end!==null&&s.end>s.start).map(s=>({...s,left:(s.start!/end)*100,width:((s.end!-s.start!)/end)*100}));
}

/** Upload a video as the raw body (the route streams it to disk), reporting progress 0–1 as it goes. */
export function uploadVideo(file:File,onProgress?:(share:number)=>void):Promise<Breakdown>{
  return new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest();
    xhr.open('POST','/api/studio/breakdowns/upload');
    xhr.setRequestHeader('Content-Type',file.type||'application/octet-stream');
    xhr.setRequestHeader('X-Filename',encodeURIComponent(file.name));
    xhr.upload.onprogress=e=>{if(e.lengthComputable)onProgress?.(e.loaded/e.total);};
    xhr.onload=()=>{let value:{message?:string}={};try{value=JSON.parse(xhr.responseText);}catch{/* not JSON */}
      if(xhr.status>=200&&xhr.status<300)resolve(value as Breakdown);else reject(new Error(value.message||'上传失败',{cause:xhr.status}));};
    xhr.onerror=()=>reject(new Error('上传中断，请检查网络后重试'));
    xhr.send(file);
  });
}

/** A failure as a person reads it: breakdowns failed before the friendly messages still carry the provider's code prefix. */
export const breakdownError = (error:string) => /^[a-z_]+: [a-z_]+: /.test(error)?'模型返回的结果不合格，可以点「重试」再试一次':error;

/** Card lines the source could not show (「资料里看不出…」) are gathered into one note instead of one line each. */
export const unseen = (text:string) => /^资料里看不出/.test(text.trim());

export type CardFilter = {platform:string;window:string;starred:boolean;minScore:number};
export const NO_FILTER:CardFilter = {platform:'',window:'',starred:false,minScore:0};
/** Ranked cards that pass the filter (platform key, time window as written on the card, starred only, lowest total). */
export function filterCards(ranked:{card:TopicCard;index:number}[],f:CardFilter){
  return ranked.filter(({card})=>(!f.platform||card.platforms.includes(f.platform))&&(!f.window||card.window===f.window)&&(!f.starred||card.starred)&&totalScore(card)>=f.minScore);
}
