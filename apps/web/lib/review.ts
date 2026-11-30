// Content review (services/workflow/review.py): fact tracing against the evidence pack, rules, and the gate before voicing.

export type ReviewSeverity = 'block' | 'warn' | 'info';
export type ReviewItem = {id:string;kind:string;severity:ReviewSeverity;section_id:string;section:string;text:string;detail:string;claim_id?:string;evidence_id?:string};
export type ReviewClaim = {id:string;section_id:string;section:string;text:string;evidence_id:string|null;status:'sourced'|'secondhand'|'unsourced';judged_by?:'ai';reason?:string;cited_by_section?:boolean};
export type Evidence = {id:string;text:string;source?:{title?:string;platform_label?:string;url?:string}};
export type ReviewResult = {level:'pass'|'warn'|'block';hash:string;items:ReviewItem[];claims:ReviewClaim[];
  counts:{claims:number;sourced:number;secondhand:number;unsourced:number;evidence:number};at:string;evidence?:Evidence[]};
export type ReviewOverride = {note:string;by?:string|null;at:string};
/** A course's review as the API returns it (GET /api/projects/:id/review). */
export type ReviewState = {required:boolean;result:ReviewResult|null;overrides:Record<string,ReviewOverride>;dismissed?:Record<string,{at:string}>;current:boolean;level:ReviewResult['level']|null;evidence:number};

export const LEVEL_LABELS = {pass:'通过',warn:'有提醒，可以继续',block:'有阻断项'} as const;
export const SEVERITY_LABELS: Record<ReviewSeverity,string> = {block:'阻断',warn:'提醒',info:'建议'};
export const KIND_LABELS: Record<string,string> = {claim:'事实溯源',bad_ref:'证据编号',ad_law:'广告法用语',sensitive:'敏感类目',cliche:'AI 套话',length:'时长',long_sentence:'长句',empty_materials:'画面素材'};
export const CLAIM_LABELS = {sourced:'有来源',secondhand:'二手来源',unsourced:'找不到来源'} as const;

/** Items in reading order: blocking first, then reminders, then suggestions; confirmed blocks after open ones and
 *  dismissed reminders / suggestions last. */
export function orderedItems(items:ReviewItem[],overrides:Record<string,ReviewOverride>={},dismissed:Record<string,unknown>={}):ReviewItem[] {
  const rank=(i:ReviewItem)=>dismissed[i.id]?9:({block:0,warn:2,info:3}[i.severity]+(i.severity==='block'&&overrides[i.id]?1:0));
  return [...items].sort((a,b)=>rank(a)-rank(b));
}

export const openBlocks = (s:Pick<ReviewState,'result'|'overrides'>) => (s.result?.items??[]).filter(i=>i.severity==='block'&&!s.overrides[i.id]).length;

/** Why a course may not be voiced or drawn yet (the gate in services/visual/course_review.py), or null when it may. */
export function reviewBlock(s:ReviewState|null):string|null {
  if(!s?.required)return null;
  if(!s.result)return '这门课带了证据包，需要先通过内容审核才能配音或生成画面。';
  if(!s.current)return '口播改过了，重新运行内容审核后才能配音或生成画面。';
  const blocks=openBlocks(s);
  return blocks?`内容审核还有 ${blocks} 条阻断项：修改口播，或核实后逐条确认。`:null;
}

/** One line for the review button / status: what stands between the course and voicing. */
export function reviewSummary(s:ReviewState|null):{label:string;tone:'ok'|'warn'|'block'|'idle'} {
  if(!s||!s.required&&!s.result)return {label:'内容审核',tone:'idle'};
  if(!s.result)return {label:'内容审核 · 未运行',tone:s.required?'block':'idle'};
  if(!s.current)return {label:'内容审核 · 口播已改，需重新审核',tone:s.required?'block':'warn'};
  const blocks=openBlocks(s);
  if(blocks)return {label:`内容审核 · ${blocks} 条阻断`,tone:s.required?'block':'warn'};
  return s.level==='warn'?{label:'内容审核 · 有提醒',tone:'warn'}:{label:'内容审核 · 通过',tone:'ok'};
}

/** Long sentences broken at the comma nearest their middle (again until each fits), as the review counts them
 *  (services/workflow/review.py: over MAX_SENTENCE characters between 。！？ or line breaks). Sentences without a comma stay. */
export const MAX_SENTENCE = 38;
export function splitLongSentences(text:string,max=MAX_SENTENCE):string {
  const fix=(s:string):string=>{
    if(s.trim().length<=max)return s;
    const marks=[...s.matchAll(/[，,；;]/g)].map(m=>m.index!).filter(i=>i>0&&i<s.length-1);
    if(!marks.length)return s;
    const mid=s.length/2,at=marks.reduce((a,b)=>Math.abs(b-mid)<Math.abs(a-mid)?b:a);
    return fix(s.slice(0,at))+'。'+fix(s.slice(at+1));
  };
  return text.split(/([。！？!?\n]+)/).map((part,i)=>i%2?part:fix(part)).join('');
}

/** What taking a reminder or suggestion means: a free local fix for long sentences, otherwise going to the passage. */
export const fixLabel = (item:Pick<ReviewItem,'kind'>) => item.kind==='long_sentence'?'拆成短句':'去修改';
