"""The studio's background queues (拆解 breakdowns, 发散 idea_jobs): one row per request with state queued → running →
succeeded | failed, run one at a time by the runner's workflow lane. A run that dies (runner stopped mid-way) is failed
after its stale time. Course jobs (services/projects/jobs.py) are different: leases, attempts and retries."""
from psycopg.types.json import Jsonb

TABLES = ('breakdowns', 'idea_jobs')   # table names are never taken from input


def claim(store, table, *, stale_minutes, stale_message):
    """Fail runs older than `stale_minutes`, then take the oldest queued row (or None)."""
    if table not in TABLES: raise ValueError('unknown queue')
    with store.connection() as conn:
        conn.execute(f"""UPDATE {table} SET state='failed', error=%s, finished_at=now()
            WHERE state='running' AND started_at < now() - %s::interval""", [stale_message, f'{stale_minutes} minutes'])
        return conn.execute(f"""UPDATE {table} SET state='running', started_at=now() WHERE id=(SELECT id FROM {table}
            WHERE state='queued' ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *""").fetchone()


def finish(store, table, row_id, fields):
    """Write a run's outcome (state, error and any result columns) and its end time."""
    if table not in TABLES or not fields: raise ValueError('unknown queue or nothing to write')
    sets = ', '.join(f'{k}=%({k})s' for k in fields)
    with store.connection() as conn:
        conn.execute(f'UPDATE {table} SET {sets}, finished_at=now() WHERE id=%(id)s',
                     {**{k: Jsonb(v) if isinstance(v, (list, dict)) else v for k, v in fields.items()}, 'id': row_id})
