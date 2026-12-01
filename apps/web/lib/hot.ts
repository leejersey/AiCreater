// 选题: the hot wall (services/studio/hotwall.py), the inspiration basket and chosen topics (services/studio/chosen.py).
import type {ResearchBrief} from './research';
import type {Formula} from './studio';

export type HotSource = 'x'|'douyin'|'github'|'youtube'|'bilibili'|'hackernews';
export type HotItem = {id:string;source:HotSource;title:string;url:string;summary:string;author:string;metrics:string;heat:number;published_at:string;via:'api'|'search';used?:boolean;note?:string};
export type HotColumn = {source:HotSource;label:string;status:'ok'|'needs_config'|'error'|'not_loaded';via:'api'|'search'|null;message:string;items:HotItem[];fetched_at:string|null;stale?:boolean};
export type HotMeta = {sources:{id:HotSource;label:string;main:boolean;configured:boolean;via:'api'|'search'}[];categories:{id:string;label:string}[];
  windows:{id:'day'|'week';label:string}[];keywords:string[];refreshes_left:number;cache_minutes:number};
export type Basket = {items:HotItem[];max:number};
export type ChosenTopic = {id:string;origin:'card'|'manual'|'article';title:string;angle:string;notes:string;sources:HotItem[];research:ResearchBrief|null;
  formula:Formula|null;article:{title:string;length?:number;text?:string}|null;project_id:string|null;project_title:string|null;created_at:string;
  plan?:import('./ideation').Angle|null;archived?:boolean};

export const ORIGIN_LABELS = {card:'选题卡',manual:'自己的选题',article:'从文章开始'} as const;

/** The 选题 page's view, kept in the address: tab, type, window and a temporary keyword. */
export type HotView = {tab:'hot'|'breakdowns'|'mine';category:string;window:'day'|'week';q:string};
export const DEFAULT_VIEW:HotView = {tab:'hot',category:'ai',window:'week',q:''};
export function readView(search:string):HotView {
  const p=new URLSearchParams(search),tab=p.get('tab'),window=p.get('window');
  return {tab:tab==='breakdowns'||tab==='mine'?tab:'hot',category:/^[a-z]{2,10}$/.test(p.get('category')??'')?p.get('category')!:'ai',
    window:window==='day'?'day':'week',q:(p.get('q')??'').slice(0,60)};
}
export function writeView(v:HotView):string {
  const p=new URLSearchParams();
  if(v.tab!=='hot')p.set('tab',v.tab);
  if(v.category!=='ai')p.set('category',v.category);
  if(v.window!=='week')p.set('window',v.window);
  if(v.q.trim())p.set('q',v.q.trim());
  const s=p.toString();return s?'?'+s:'';
}

/** "3 小时前" / "2 天前" for a published time; '' when unknown. */
export function ago(iso:string,now=Date.now()):string {
  const t=Date.parse(iso);if(!iso||!Number.isFinite(t))return '';
  const m=Math.max(0,Math.round((now-t)/60000));
  return m<60?`${m||1} 分钟前`:m<1440?`${Math.round(m/60)} 小时前`:`${Math.round(m/1440)} 天前`;
}

/** A formula picked in 对标拆解, carried until a topic is chosen (sessionStorage, this tab only). */
export const FORMULA_KEY='aicreater:studio:formula:v1';

export type IdeaJob = {id:string;state:'queued'|'running'|'succeeded'|'failed';feed_id:string|null;error:string|null;request:{label?:string;hint?:string;count?:number};created_at:string};
export type FeedSummary = {id:string;day:string;trigger:'manual'|'daily'|'basket'|'single';keywords:string[];cards:number;starred:number;first:string|null;created_at:string};
export const FEED_TRIGGERS = {basket:'灵感篮发散',single:'单条热点发散',daily:'每日自动',manual:'手动刷新'} as const;

/** All platforms in one list: their rankings interleaved (1st of each, then 2nd of each…), since stars, plays and
 *  likes cannot be compared across platforms. */
export function interleave(columns:HotItem[][]):HotItem[] {
  const out:HotItem[]=[],seen=new Set<string>();
  for(let i=0;columns.some(c=>i<c.length);i++)for(const c of columns){const item=c[i];if(item&&!seen.has(item.id)){seen.add(item.id);out.push(item);}}
  return out;
}

/** "11-30 14:20 · 灵感篮发散 · 6 张" for the batch switcher. */
export function feedLabel(f:FeedSummary):string {
  const t=new Date(f.created_at);
  const when=Number.isFinite(t.getTime())?`${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')} ${String(t.getHours()).padStart(2,'0')}:${String(t.getMinutes()).padStart(2,'0')}`:f.day;
  return `${when} · ${FEED_TRIGGERS[f.trigger]??f.trigger} · ${f.cards} 张${f.starred?` · ★${f.starred}`:''}`;
}
