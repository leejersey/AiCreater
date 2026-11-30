// 选题: the hot wall (services/studio/hotwall.py), the inspiration basket and chosen topics (services/studio/chosen.py).
import type {ResearchBrief} from './research';
import type {Formula} from './studio';

export type HotSource = 'x'|'douyin'|'github'|'youtube'|'bilibili'|'hackernews';
export type HotItem = {id:string;source:HotSource;title:string;url:string;summary:string;author:string;metrics:string;heat:number;published_at:string;via:'api'|'search';used?:boolean};
export type HotColumn = {source:HotSource;label:string;status:'ok'|'needs_config'|'error';via:'api'|'search'|null;message:string;items:HotItem[];fetched_at:string};
export type HotMeta = {sources:{id:HotSource;label:string;main:boolean;configured:boolean;via:'api'|'search'}[];categories:{id:string;label:string}[];
  windows:{id:'day'|'week';label:string}[];keywords:string[];refreshes_left:number;cache_minutes:number};
export type Basket = {items:HotItem[];max:number};
export type ChosenTopic = {id:string;origin:'card'|'manual'|'article';title:string;angle:string;notes:string;sources:HotItem[];research:ResearchBrief|null;
  formula:Formula|null;article:{title:string;length?:number;text?:string}|null;project_id:string|null;project_title:string|null;created_at:string};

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
