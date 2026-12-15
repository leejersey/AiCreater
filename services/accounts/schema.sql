CREATE TABLE IF NOT EXISTS users (
    id uuid PRIMARY KEY,
    username text NOT NULL UNIQUE,
    password_hash text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
-- Retired with image generation; it held no rows when it was replaced (2026-11-04).
DROP TABLE IF EXISTS user_image_settings;
CREATE TABLE IF NOT EXISTS user_model_settings (
    user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    base_url text NOT NULL,
    model text NOT NULL CHECK (length(model) BETWEEN 1 AND 200),
    encrypted_api_key text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS user_sessions (
    token_hash text PRIMARY KEY CHECK (length(token_hash)=64),
    user_id uuid NOT NULL REFERENCES users(id),
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_sessions_user_idx ON user_sessions(user_id);
CREATE INDEX IF NOT EXISTS user_sessions_expiry_idx ON user_sessions(expires_at);
CREATE TABLE IF NOT EXISTS auth_limits (
    key text PRIMARY KEY,
    attempts integer NOT NULL,
    expires_at timestamptz NOT NULL
);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES users(id);
-- Old courses have no reliable modification timestamp; keep NULL rather than invent history.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE projects ALTER COLUMN updated_at SET DEFAULT now();
CREATE OR REPLACE FUNCTION touch_project_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at=now(); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS project_modified ON projects;
CREATE TRIGGER project_modified BEFORE UPDATE OF revision ON projects
FOR EACH ROW WHEN (OLD.revision IS DISTINCT FROM NEW.revision) EXECUTE FUNCTION touch_project_updated_at();
CREATE INDEX IF NOT EXISTS projects_owner_idx ON projects(owner_id);
-- 2026-12-14：访问令牌。personal：个人中心创建，给终端 / IDE 里的 Agent 连 MCP；session：网页启动的 Agent 会话，只能操作一个项目、短期有效。只存哈希。
CREATE TABLE IF NOT EXISTS api_tokens (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('personal', 'session')),
    name text NOT NULL,
    token_hash text NOT NULL UNIQUE CHECK (length(token_hash)=64),
    project_id uuid REFERENCES projects(id) ON DELETE CASCADE,
    paid boolean NOT NULL DEFAULT false,
    expires_at timestamptz,
    last_used_at timestamptz,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS api_tokens_user_idx ON api_tokens(user_id, created_at DESC);
-- 付费操作的确认：Agent 发起（带估价），人在网页上确认（或个人令牌开了付费权限时由 IDE 自己的工具确认把关），执行一次即作废。
CREATE TABLE IF NOT EXISTS confirmations (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_id uuid REFERENCES projects(id) ON DELETE CASCADE,
    action text NOT NULL,
    params jsonb NOT NULL,
    estimate jsonb NOT NULL,
    state text NOT NULL CHECK (state IN ('pending', 'approved', 'rejected', 'used', 'expired')),
    result jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    decided_at timestamptz
);
CREATE INDEX IF NOT EXISTS confirmations_project_idx ON confirmations(project_id, created_at DESC);
