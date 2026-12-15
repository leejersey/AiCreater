"""Confirmations: how an agent gets paid work done. It asks (action, parameters) and gets a quote; a person confirms on
the web page (or, for a personal token with paid access, the agent's own client asked the person before the call);
then the agent executes it once. The parameters are frozen at the request: a chapter changed since then makes it stale.
Only actions listed in ACTIONS exist; everything else that costs money is not reachable with a token at all."""
import copy
import uuid

from psycopg.types.json import Jsonb

from services.projects.store import StoreError, identifier

EXPIRES_MINUTES = 30
ACTIONS = ('voice',)


class Confirmations:
    def __init__(self, store):
        self.store = store

    @staticmethod
    def _public(row):
        return {'id': str(row['id']), 'project_id': str(row['project_id']) if row['project_id'] else None, 'action': row['action'],
                'params': row['params'], 'estimate': row['estimate'], 'state': row['state'], 'result': row['result'],
                'created_at': row['created_at'].isoformat(), 'decided_at': row['decided_at'].isoformat() if row['decided_at'] else None}

    def _expire(self, conn):
        conn.execute(f"""UPDATE confirmations SET state='expired' WHERE state IN ('pending','approved')
            AND created_at < now() - interval '{EXPIRES_MINUTES} minutes'""")

    def _voice_plan(self, conn, user_id, project_id, scene_ids):
        """The chapters to voice (all that need it when none are named), each frozen at its revision, and the quote."""
        from services.projects.estimates import combine_estimates, estimate_payload
        from services.projects.jobs import Jobs
        project = self.store._read(conn, project_id)
        if str(conn.execute('SELECT owner_id FROM projects WHERE id=%s', [project['id']]).fetchone()['owner_id']) != str(user_id):
            raise StoreError('not_found', '项目不存在')
        rows = project['scenes'] if not scene_ids else [self.store._scene(project, identifier(s)) for s in scene_ids]
        rows = [r for r in rows if r['state'] == 'needs_voice']
        if not rows: raise StoreError('not_ready', '没有需要配音的章节')
        quotes = [estimate_payload({'kind': 'voice', 'scene': Jobs._draft_scene(r['scene']), 'profile': self.store.profile_for(project),
                                    'protocol_version': 'native-voice:1'}) for r in rows]
        index = {s['id']: i + 1 for i, s in enumerate(project['scenes'])}
        return ({'scenes': [{'scene_id': r['id'], 'revision': r['revision'], 'chapter': index[r['id']]} for r in rows]},
                combine_estimates(quotes))

    def create(self, user_id, project_id, action, params):
        if action not in ACTIONS: raise StoreError('validation', f'没有这种付费操作：{action}')
        with self.store.connection() as conn:
            self._expire(conn)
            if action == 'voice':
                ids = (params or {}).get('scene_ids') or []
                if not isinstance(ids, list) or len(ids) > 20: raise StoreError('validation', 'scene_ids 须为至多 20 个章节')
                frozen, estimate = self._voice_plan(conn, user_id, identifier(project_id), ids)
            row = conn.execute("""INSERT INTO confirmations (id,user_id,project_id,action,params,estimate,state)
                VALUES (%s,%s,%s,%s,%s,%s,'pending') RETURNING *""",
                [str(uuid.uuid4()), user_id, identifier(project_id), action, Jsonb(frozen), Jsonb(estimate)]).fetchone()
        return self._public(row)

    def _row(self, conn, user_id, confirmation_id, lock=False):
        try: key = identifier(confirmation_id)
        except StoreError: raise StoreError('not_found', '确认不存在') from None
        self._expire(conn)
        row = conn.execute('SELECT * FROM confirmations WHERE id=%s AND user_id=%s' + (' FOR UPDATE' if lock else ''), [key, user_id]).fetchone()
        if not row: raise StoreError('not_found', '确认不存在')
        return row

    def get(self, user_id, confirmation_id):
        with self.store.connection() as conn:
            return self._public(self._row(conn, user_id, confirmation_id))

    def pending(self, user_id, project_id):
        with self.store.connection() as conn:
            self._expire(conn)
            rows = conn.execute("""SELECT * FROM confirmations WHERE user_id=%s AND project_id=%s AND state='pending' ORDER BY created_at""",
                                [user_id, identifier(project_id)]).fetchall()
        return [self._public(r) for r in rows]

    def decide(self, user_id, confirmation_id, approve):
        with self.store.connection() as conn:
            row = self._row(conn, user_id, confirmation_id, lock=True)
            if row['state'] != 'pending': raise StoreError('conflict', {'expired': '确认已过期，请让 Agent 重新发起'}.get(row['state'], '这个确认已经处理过'))
            row = conn.execute("UPDATE confirmations SET state=%s,decided_at=now() WHERE id=%s RETURNING *",
                               ['approved' if approve else 'rejected', row['id']]).fetchone()
        return self._public(row)

    def execute(self, user_id, confirmation_id):
        """Runs an approved confirmation once, on the parameters frozen when it was asked for."""
        from services.projects.jobs import Jobs
        with self.store.connection() as conn:
            row = self._row(conn, user_id, confirmation_id, lock=True)
            if row['state'] == 'pending': raise StoreError('not_ready', '还没有确认：请在网页上点「确认」后再执行')
            if row['state'] != 'approved': raise StoreError('conflict', {'used': '这个确认已经执行过', 'rejected': '用户拒绝了这个操作',
                                                                         'expired': '确认已过期，请重新发起'}.get(row['state'], '不能执行'))
            conn.execute("UPDATE confirmations SET state='used' WHERE id=%s", [row['id']])
            params = copy.deepcopy(row['params'])
        jobs = Jobs(self.store)
        done = []
        if row['action'] == 'voice':
            for item in params['scenes']:
                try: job = jobs.submit_voice(item['scene_id'], item['revision'])
                except StoreError as problem:  # e.g. the chapter changed since the request: that one is skipped, said so
                    done.append({'chapter': item['chapter'], 'error': str(problem)}); continue
                done.append({'chapter': item['chapter'], 'job_id': job['job_id'] if 'job_id' in job else job.get('id')})
        with self.store.connection() as conn:
            result = conn.execute("UPDATE confirmations SET result=%s WHERE id=%s RETURNING *", [Jsonb({'jobs': done}), row['id']]).fetchone()
        return self._public(result)
