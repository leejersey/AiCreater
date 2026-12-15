"""Agent sessions: the web page's left panel. A session belongs to one project and one agent (Codex or Antigravity); its
events (the person's messages, the agent's messages and thinking, tool calls, permission requests, errors, the end of a
turn) are stored as they happen and streamed to the page. Processes live in this API process: a restart ends a running
turn (it is said so in the stream) and the next message continues the conversation (Codex resume, ACP session/load)."""
import os
import shutil
import signal
import subprocess
import sys
import threading
import time
import uuid

from psycopg.types.json import Jsonb

from services.projects.store import ROOT, StoreError, identifier

AGENTS = ('codex', 'agy')
MAX_MESSAGE = 8000
SESSION_TOKEN_MINUTES = 12 * 60


class AgentSessions:
    def __init__(self, store, api='http://127.0.0.1:8000', runners=None):
        self.store, self.api = store, api
        # Injected in tests: {'codex': run_turn-like, 'agy': AcpSession-like class}.
        from services.agent import acp, codex
        self.runners = runners or {'codex': codex.run_turn, 'agy': acp.AcpSession}
        self.live = {}       # session id -> {'thread', 'process' (codex), 'acp' (agy)}
        self.questions = {}  # permission id -> {'event', 'answer', 'session'}
        self._available = (0, None)

    # -- rows and events -----------------------------------------------------------------------------------------
    @staticmethod
    def _public(row):
        return {'id': str(row['id']), 'project_id': str(row['project_id']), 'agent': row['agent'], 'model': row['model'],
                'state': row['state'], 'title': row['title'], 'created_at': row['created_at'].isoformat()}

    def _row(self, conn, user_id, session_id):
        try: key = identifier(session_id)
        except StoreError: raise StoreError('not_found', '会话不存在') from None
        row = conn.execute('SELECT * FROM agent_sessions WHERE id=%s AND user_id=%s', [key, user_id]).fetchone()
        if not row: raise StoreError('not_found', '会话不存在')
        return row

    def emit(self, session_id, kind, payload):
        with self.store.connection() as conn:
            conn.execute('INSERT INTO agent_events (session_id,kind,payload) VALUES (%s,%s,%s)', [session_id, kind, Jsonb(payload)])
            if kind == 'title': conn.execute('UPDATE agent_sessions SET title=%s WHERE id=%s AND title IS NULL', [payload['title'][:80], session_id])

    def _state(self, session_id, state, external_id=None):
        with self.store.connection() as conn:
            conn.execute('UPDATE agent_sessions SET state=%s,external_id=COALESCE(%s,external_id),updated_at=now() WHERE id=%s',
                         [state, external_id, session_id])

    def recover(self):
        """At start: turns that were running in a previous process have ended."""
        with self.store.connection() as conn:
            rows = conn.execute("UPDATE agent_sessions SET state='idle' WHERE state='running' RETURNING id").fetchall()
        for r in rows: self.emit(str(r['id']), 'notice', {'message': '服务重启，上一轮已中断；发一条消息即可接着对话。'})

    # -- availability ---------------------------------------------------------------------------------------------
    def available(self):
        """Which agent CLIs are installed and signed in on this machine (checked at most once a minute)."""
        at, value = self._available
        if value and time.monotonic() - at < 60: return value
        def run(argv):
            try: done = subprocess.run(argv, capture_output=True, text=True, timeout=20); return done.returncode, (done.stdout + done.stderr).strip()
            except (OSError, subprocess.TimeoutExpired): return 1, ''
        out = {}
        for name, version, login in (('codex', ['codex', '--version'], ['codex', 'login', 'status']), ('agy', ['agy', '--version'], ['agy', 'usage'])):
            installed = shutil.which(name) is not None
            entry = {'installed': installed, 'version': None, 'signed_in': False,
                     'login_hint': f'在终端运行 `{name} login`' if installed else ('安装 Codex CLI：npm i -g @openai/codex' if name == 'codex' else '安装 Antigravity 并启用它的命令行 agy')}
            if installed:
                code, text = run(version); entry['version'] = text.splitlines()[-1][:60] if code == 0 and text else None
                code, text = run(login); entry['signed_in'] = code == 0 and 'not logged in' not in text.lower() and 'login' not in text.lower()[:20]
            out[name] = entry
        if out['agy']['signed_in']:
            code, text = run(['agy', 'models'])
            out['agy']['models'] = [{'id': l.split('\t')[0], 'name': l.split('\t')[1]} for l in text.splitlines() if '\t' in l][:20]
        self._available = (time.monotonic(), out)
        return out

    # -- sessions -------------------------------------------------------------------------------------------------
    def create(self, user_id, project_id, agent, model=None):
        if agent not in AGENTS: raise StoreError('validation', '只支持 codex 或 agy')
        if model is not None and (not isinstance(model, str) or not 1 <= len(model) <= 80): raise StoreError('validation', '模型名无效')
        with self.store.connection() as conn:
            if not conn.execute('SELECT 1 FROM projects WHERE id=%s AND owner_id=%s', [identifier(project_id), user_id]).fetchone():
                raise StoreError('not_found', '项目不存在')
            row = conn.execute("""INSERT INTO agent_sessions (id,user_id,project_id,agent,model,state) VALUES (%s,%s,%s,%s,%s,'idle') RETURNING *""",
                               [str(uuid.uuid4()), user_id, identifier(project_id), agent, model]).fetchone()
        return self._public(row)

    def list(self, user_id, project_id):
        with self.store.connection() as conn:
            rows = conn.execute('SELECT * FROM agent_sessions WHERE user_id=%s AND project_id=%s ORDER BY created_at DESC LIMIT 20',
                                [user_id, identifier(project_id)]).fetchall()
        return [self._public(r) for r in rows]

    def events(self, user_id, session_id, after=0):
        with self.store.connection() as conn:
            row = self._row(conn, user_id, session_id)
            events = conn.execute('SELECT id,kind,payload,created_at FROM agent_events WHERE session_id=%s AND id>%s ORDER BY id LIMIT 500',
                                  [row['id'], after]).fetchall()
        return {'session': self._public(row), 'events': [{'seq': e['id'], 'kind': e['kind'], 'payload': e['payload'],
                                                           'at': e['created_at'].isoformat()} for e in events]}

    def _mcp(self, user_id, project_id, workdir):
        from services.accounts.tokens import Tokens
        token = Tokens(self.store).create_session(user_id, project_id, SESSION_TOKEN_MINUTES)
        return {'command': sys.executable, 'args': ['-m', 'services.mcp'],
                'env': {'AICREATER_TOKEN': token, 'AICREATER_API': self.api, 'AICREATER_PROJECT': project_id,
                        'AICREATER_WORKDIR': str(workdir), 'PYTHONPATH': str(ROOT)}}

    def send(self, user_id, session_id, text):
        if not isinstance(text, str) or not text.strip() or len(text) > MAX_MESSAGE: raise StoreError('validation', f'消息须为 1–{MAX_MESSAGE} 个字')
        from services.agent.workdir import sync
        with self.store.connection() as conn:
            row = conn.execute('SELECT * FROM agent_sessions WHERE id=%s AND user_id=%s FOR UPDATE', [identifier(session_id), user_id]).fetchone()
            if not row: raise StoreError('not_found', '会话不存在')
            if row['state'] == 'running': raise StoreError('conflict', 'Agent 正在处理上一条消息，可以先停止')
            conn.execute("UPDATE agent_sessions SET state='running',updated_at=now() WHERE id=%s", [row['id']])
        sid, project_id = str(row['id']), str(row['project_id'])
        self.emit(sid, 'user', {'text': text.strip()})
        workdir = sync(project_id)
        thread = threading.Thread(target=self._turn, args=(row, workdir, text.strip(), user_id), daemon=True)
        self.live.setdefault(sid, {})['thread'] = thread
        thread.start()
        return {'state': 'running'}

    def _turn(self, row, workdir, text, user_id):
        sid, project_id, emit = str(row['id']), str(row['project_id']), (lambda kind, payload: self.emit(str(row['id']), kind, payload))
        external = row['external_id']
        try:
            if row['agent'] == 'codex':
                external = self.runners['codex'](text, str(workdir), self._mcp(user_id, project_id, workdir), emit, thread_id=row['external_id'],
                                                 model=row['model'], on_process=lambda p: self.live.setdefault(sid, {}).__setitem__('process', p))
            else:
                session = self.live.get(sid, {}).get('acp')
                if session is None or (getattr(session, 'process', None) and session.process.poll() is not None):
                    session = self.runners['agy'](str(workdir), self._mcp(user_id, project_id, workdir), emit,
                                                  lambda question: self._ask(sid, question), model=row['model'], external_id=row['external_id'])
                    external = session.start()
                    self.live.setdefault(sid, {})['acp'] = session
                session.prompt(text)
        except Exception as problem:  # the panel says what went wrong; the session stays usable
            emit('error', {'message': f'{type(problem).__name__}: {problem}'[:1500]})
        finally:
            with self.store.connection() as conn:
                stopped = conn.execute('SELECT state FROM agent_sessions WHERE id=%s', [sid]).fetchone()['state'] == 'stopped'
            self._state(sid, 'stopped' if stopped else 'idle', external)
            self.live.get(sid, {}).pop('process', None)

    def stop(self, user_id, session_id):
        with self.store.connection() as conn:
            row = self._row(conn, user_id, session_id)
        sid = str(row['id']); live = self.live.get(sid, {})
        process = live.get('process')
        if process and process.poll() is None:
            try: os.killpg(process.pid, signal.SIGTERM)
            except (ProcessLookupError, PermissionError): pass
        if live.get('acp'): live['acp'].cancel()
        for key, q in list(self.questions.items()):
            if q['session'] == sid: q['answer'] = None; q['event'].set()
        if row['state'] == 'running': self.emit(sid, 'notice', {'message': '已停止'})
        self._state(sid, 'idle')
        return {'state': 'idle'}

    # -- permissions ----------------------------------------------------------------------------------------------
    def _ask(self, session_id, question):
        """Blocks the agent until the person answers (or the timeout refuses it)."""
        from services.agent.acp import PERMISSION_TIMEOUT
        key = str(uuid.uuid4())
        self.questions[key] = {'event': threading.Event(), 'answer': None, 'session': session_id}
        self.emit(session_id, 'permission', {'id': key, **question})
        self.questions[key]['event'].wait(PERMISSION_TIMEOUT)
        answer = self.questions.pop(key)['answer']
        self.emit(session_id, 'permission_answer', {'id': key, 'option': answer})
        return answer

    def answer(self, user_id, session_id, permission_id, option_id):
        with self.store.connection() as conn: self._row(conn, user_id, session_id)
        q = self.questions.get(permission_id)
        if not q or q['session'] != str(identifier(session_id)): raise StoreError('not_found', '这个请求已经结束')
        q['answer'] = option_id if isinstance(option_id, str) and option_id else None
        q['event'].set()
        return {'answered': True}
