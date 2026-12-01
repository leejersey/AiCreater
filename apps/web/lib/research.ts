// Hotspot research, trending feeds, URL/text import & viral brief types (shared with local drafts).
import {BRIEF,within} from './contracts';

export type ViralStyle = 'balanced' | 'short_video' | 'deep_article' | 'myth_bust';

export type ResearchItem = {
  id: string;
  title: string;
  url: string;
  platform: string;
  platform_label: string;
  snippet: string;
  content: string;
  published_at?: string;
  score?: number;
  metrics?: string;
  provider?: string;
};

export type ResearchSourceRef = {
  title: string;
  platform_label: string;
  url: string;
};

export type ResearchBrief = {
  facts: string[];
  hooks: string[];
  pain_points: string[];
  pacing: string;
  viral_style: ViralStyle;
  sources: ResearchSourceRef[];
};

export type ResearchStatus = {
  tavily_configured: boolean;
  tikhub_configured: boolean;
  apify_configured: boolean;
};

export const PLATFORM_OPTIONS = [
  { id: 'all', label: '全网热点' },
  { id: 'wechat', label: '公众号' },
  { id: 'xiaohongshu', label: '小红书' },
  { id: 'douyin', label: '抖音' },
  { id: 'x', label: 'X / Twitter' },
  { id: 'bilibili', label: 'B站' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'zhihu', label: '知乎' },
  { id: 'tech', label: '科技媒体' },
] as const;

export const TREND_OPTIONS = [
  { id: 'all', label: '综合热榜' },
  { id: 'bilibili', label: 'B站热门' },
  { id: 'hackernews', label: 'Hacker News' },
  { id: 'github', label: 'GitHub 热门' },
  { id: 'news', label: '今日热点资讯' },
] as const;

export const VIRAL_STYLE_OPTIONS: { id: ViralStyle; label: string; desc: string }[] = [
  { id: 'balanced', label: '均衡爆款', desc: '前 3 秒钩子 + 扎实干货，逻辑清晰' },
  { id: 'short_video', label: '强钩子短视频', desc: '强反差开场、短句高频反转、适合抖音/B站/小红书' },
  { id: 'deep_article', label: '深度公众号拆解', desc: '热点故事切入、底层逻辑与案例层层递进' },
  { id: 'myth_bust', label: '反常识 / 避坑', desc: '先破除主流误区制造冲突，再给可执行结论' },
];

const str = (v: unknown, max: number) => typeof v === 'string' && v.length <= max;

/** A research brief within the limits the API checks (packages/contracts/limits.json, services/workflow/research.check_brief). */
export function isResearchBrief(v: unknown): v is ResearchBrief {
  const b = v as ResearchBrief;
  const list = (x: unknown, count: number[], max: number) => Array.isArray(x) && within(x.length, count) && x.every(i => str(i, max));
  return (
    !!b && typeof b === 'object' &&
    list(b.facts, BRIEF.facts, BRIEF.fact) &&
    list(b.hooks, BRIEF.hooks, BRIEF.hook) &&
    list(b.pain_points, BRIEF.pain_points, BRIEF.pain_point) &&
    str(b.pacing, BRIEF.pacing) && b.pacing.trim().length > 0 &&
    BRIEF.viral_styles.includes(b.viral_style) &&
    Array.isArray(b.sources) && within(b.sources.length, BRIEF.sources) &&
    b.sources.every(s => !!s && typeof s === 'object' && str(s.title, BRIEF.source_title) && str(s.platform_label, BRIEF.source_platform_label) && str(s.url, BRIEF.source_url))
  );
}

export function viralStyleLabel(style: ViralStyle): string {
  return VIRAL_STYLE_OPTIONS.find(o => o.id === style)?.label ?? '均衡爆款';
}

export type PlatformPitch = {
  platform: 'douyin' | 'xiaohongshu' | 'bilibili';
  platform_name: string;
  duration_hint: string;
  teaching_style: 'popular' | 'technical';
  title: string;
  cover_text: string;
  hook: string;
  angle_summary: string;
  notes: string;
};

export type ManuscriptHook = {
  type: 'contrarian' | 'pain' | 'suspense';
  label: string;
  cover_line: string;
  opening: string;
  why: string;
};

/** Replace the first section's narration in a Markdown manuscript (or the first paragraph in plain text). */
export function replaceFirstOpening(source: string, opening: string, format: 'markdown' | 'plain'): string {
  const clean = opening.trim();
  if (!clean) return source;
  if (format === 'markdown') {
    const pattern = /(###\s*口播\s*\r?\n)([\s\S]*?)(\r?\n\s*\r?\n###\s*画面素材)/;
    if (pattern.test(source)) {
      return source.replace(pattern, `$1${clean}$3`);
    }
  }
  const parts = source.split(/\r?\n\s*\r?\n/);
  if (!parts.length) return clean;
  parts[0] = clean;
  return parts.join('\n\n');
}
