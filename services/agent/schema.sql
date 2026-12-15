-- 2026-12-14：Agent 会话（网页左侧的 Codex / Antigravity 对话）与它的事件流（回放、断线续看）。
CREATE TABLE IF NOT EXISTS agent_sessions (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    agent text NOT NULL CHECK (agent IN ('codex', 'agy')),
    model text,
    external_id text,
    state text NOT NULL CHECK (state IN ('idle', 'running', 'stopped')),
    title text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_sessions_project_idx ON agent_sessions(project_id, created_at DESC);
CREATE TABLE IF NOT EXISTS agent_events (
    id bigserial PRIMARY KEY,
    session_id uuid NOT NULL REFERENCES agent_sessions(id) ON DELETE CASCADE,
    kind text NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_events_session_idx ON agent_events(session_id, id);
