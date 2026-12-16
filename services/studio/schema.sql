-- 选题台：创作者档案（手填的领域关键词、是否每天自动出选题）与每日选题。
CREATE TABLE IF NOT EXISTS creator_profiles (
    user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    keywords jsonb NOT NULL DEFAULT '[]'::jsonb,
    daily_auto boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS topic_feeds (
    id uuid PRIMARY KEY,
    owner_id uuid REFERENCES users(id) ON DELETE CASCADE,
    day date NOT NULL,
    trigger text NOT NULL CHECK (trigger IN ('manual', 'daily')),
    keywords jsonb NOT NULL,
    cards jsonb NOT NULL,
    findings jsonb NOT NULL DEFAULT '[]'::jsonb,
    evidence jsonb NOT NULL,
    skill jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS topic_feeds_owner_day_idx ON topic_feeds(owner_id, day DESC, created_at DESC);
-- 拆解库：对标视频的拆解卡（自带队列状态，由执行器 workflow 队列处理）与爆款公式。
CREATE TABLE IF NOT EXISTS breakdowns (
    id uuid PRIMARY KEY,
    owner_id uuid REFERENCES users(id) ON DELETE CASCADE,
    state text NOT NULL CHECK (state IN ('queued', 'running', 'succeeded', 'failed')),
    source jsonb NOT NULL,
    transcript jsonb NOT NULL DEFAULT '[]'::jsonb,
    frames jsonb NOT NULL DEFAULT '[]'::jsonb,
    card jsonb,
    error text,
    skill jsonb NOT NULL DEFAULT '[]'::jsonb,
    video_path text,
    video_expires_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    started_at timestamptz,
    finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS breakdowns_owner_idx ON breakdowns(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS breakdowns_queue_idx ON breakdowns(created_at) WHERE state IN ('queued', 'running');
CREATE TABLE IF NOT EXISTS viral_formulas (
    id uuid PRIMARY KEY,
    owner_id uuid REFERENCES users(id) ON DELETE CASCADE,
    breakdown_ids jsonb NOT NULL,
    formula jsonb NOT NULL,
    confirmed boolean NOT NULL DEFAULT false,
    skill jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS viral_formulas_owner_idx ON viral_formulas(owner_id, created_at DESC);
CREATE TABLE IF NOT EXISTS llm_usage (
    id bigserial PRIMARY KEY,
    owner_id uuid REFERENCES users(id) ON DELETE CASCADE,
    kind text NOT NULL,
    source text NOT NULL CHECK (source IN ('server', 'account')),
    model text NOT NULL,
    input integer NOT NULL CHECK (input >= 0),
    cached_input integer NOT NULL CHECK (cached_input >= 0),
    output integer NOT NULL CHECK (output >= 0),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS llm_usage_owner_idx ON llm_usage(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS llm_usage_kind_idx ON llm_usage(owner_id, kind, created_at DESC);
-- 热点墙：各来源 × 类型 × 时间范围的缓存（所有账号共用，2 小时），以及手动刷新的次数。
CREATE TABLE IF NOT EXISTS trend_cache (
    key text PRIMARY KEY,
    source text NOT NULL,
    category text NOT NULL,
    time_window text NOT NULL,
    status text NOT NULL CHECK (status IN ('ok', 'needs_config', 'error')),
    via text,
    items jsonb NOT NULL DEFAULT '[]'::jsonb,
    message text NOT NULL DEFAULT '',
    fetched_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS trend_refreshes (
    id bigserial PRIMARY KEY,
    owner_id uuid REFERENCES users(id) ON DELETE CASCADE,
    at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS trend_refreshes_owner_idx ON trend_refreshes(owner_id, at DESC);
-- 灵感篮：从热点墙收进来的条目（每个账号最多 8 条，保存条目快照）。
CREATE TABLE IF NOT EXISTS inspiration_items (
    owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item_id text NOT NULL,
    item jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (owner_id, item_id)
);
-- 发散出的选题卡记录用到的热点；trigger 增加 basket（灵感篮）与 single（单条热点）。
ALTER TABLE topic_feeds ADD COLUMN IF NOT EXISTS sources jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE topic_feeds DROP CONSTRAINT IF EXISTS topic_feeds_trigger_check;
ALTER TABLE topic_feeds ADD CONSTRAINT topic_feeds_trigger_check CHECK (trigger IN ('manual', 'daily', 'basket', 'single'));
-- 已定选题：每个视频的起点（来自选题卡、手填或文章），记录来源热点、证据与做成的课程。
CREATE TABLE IF NOT EXISTS chosen_topics (
    id uuid PRIMARY KEY,
    owner_id uuid REFERENCES users(id) ON DELETE CASCADE,
    origin text NOT NULL CHECK (origin IN ('card', 'manual', 'article')),
    title text NOT NULL,
    angle text NOT NULL DEFAULT '',
    notes text NOT NULL DEFAULT '',
    sources jsonb NOT NULL DEFAULT '[]'::jsonb,
    research jsonb,
    formula jsonb,
    article jsonb,
    project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chosen_topics_owner_idx ON chosen_topics(owner_id, created_at DESC);
-- 2026-11-30：选题卡带出的方向、归档、灵感篮备注、跨标签页保留的公式、后台发散任务。
ALTER TABLE chosen_topics ADD COLUMN IF NOT EXISTS plan jsonb;
ALTER TABLE chosen_topics ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false;
ALTER TABLE inspiration_items ADD COLUMN IF NOT EXISTS note text NOT NULL DEFAULT '';
ALTER TABLE creator_profiles ADD COLUMN IF NOT EXISTS carried_formula jsonb;
CREATE TABLE IF NOT EXISTS idea_jobs (
    id uuid PRIMARY KEY,
    owner_id uuid REFERENCES users(id) ON DELETE CASCADE,
    state text NOT NULL CHECK (state IN ('queued', 'running', 'succeeded', 'failed')),
    request jsonb NOT NULL,
    feed_id uuid,
    error text,
    created_at timestamptz NOT NULL DEFAULT now(),
    started_at timestamptz,
    finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS idea_jobs_queue_idx ON idea_jobs(created_at) WHERE state IN ('queued', 'running');
CREATE INDEX IF NOT EXISTS idea_jobs_owner_idx ON idea_jobs(owner_id, created_at DESC);
-- 2026-11-30：付费检索的调用次数（热点墙的 X / YouTube 检索等），用于个人中心的用量。
CREATE TABLE IF NOT EXISTS search_calls (
    id bigserial PRIMARY KEY,
    owner_id uuid REFERENCES users(id) ON DELETE CASCADE,
    provider text NOT NULL,
    purpose text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS search_calls_owner_idx ON search_calls(owner_id, created_at DESC);
-- 2026-12-14：我的模版（从爆款公式或复刻存下的整片做法；内置模版在 packages/video-templates，不进数据库）。
CREATE TABLE IF NOT EXISTS video_templates (
    id uuid PRIMARY KEY,
    owner_id uuid REFERENCES users(id) ON DELETE CASCADE,
    source text NOT NULL CHECK (source IN ('formula', 'recreate', 'manual')),
    spec jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS video_templates_owner_idx ON video_templates(owner_id, created_at DESC);

-- Themes in the shared library (recreated from reference videos). A recreation's theme is a draft (one per project,
-- id draft-<project>) until the person saves it to the library (id lib-<random>). Jobs freeze a copy, so deleting a
-- theme never changes a finished video. The renderer (packages/scene-themes) validates the JSON before it is stored.
CREATE TABLE IF NOT EXISTS scene_themes (
    id text PRIMARY KEY CHECK (id ~ '^(draft|lib)-[a-z0-9]{8}$'),
    owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
    project_id uuid,
    draft boolean NOT NULL DEFAULT true,
    theme jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS scene_themes_library_idx ON scene_themes(draft, created_at DESC);
