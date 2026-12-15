"""Access tokens for agents: a personal token (made in 个人中心, for Codex / Antigravity / Claude Code connecting our MCP
from a terminal or IDE) and a session token (made for one agent session started from the web page: one project, short
lived). Only hashes are stored; a token is shown once. Paid actions never run on a token alone: they go through a
confirmation (services/accounts/confirmations.py)."""
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from services.accounts.auth import token_hash
from services.projects.store import StoreError, identifier

PREFIX = 'acr_'
FORMAT = re.compile(r'acr_[A-Za-z0-9_-]{43}')
MAX_PERSONAL = 20
SESSION_MINUTES = 120


def new_token():
    return PREFIX + secrets.token_urlsafe(32)


class Tokens:
    def __init__(self, store):
        self.store = store

    @staticmethod
    def _public(row):
        return {'id': str(row['id']), 'kind': row['kind'], 'name': row['name'], 'paid': row['paid'],
                'project_id': str(row['project_id']) if row['project_id'] else None,
                'created_at': row['created_at'].isoformat(),
                'last_used_at': row['last_used_at'].isoformat() if row['last_used_at'] else None,
                'expires_at': row['expires_at'].isoformat() if row['expires_at'] else None}

    def create_personal(self, user_id, name, paid=False):
        if not isinstance(name, str) or not 1 <= len(name.strip()) <= 40: raise StoreError('validation', '令牌名称须为 1–40 个字')
        token = new_token()
        with self.store.connection() as conn:
            count = conn.execute("SELECT count(*) AS n FROM api_tokens WHERE user_id=%s AND kind='personal' AND revoked_at IS NULL", [user_id]).fetchone()['n']
            if count >= MAX_PERSONAL: raise StoreError('validation', f'最多 {MAX_PERSONAL} 个令牌，请先吊销不用的')
            row = conn.execute("""INSERT INTO api_tokens (id,user_id,kind,name,token_hash,paid) VALUES (%s,%s,'personal',%s,%s,%s) RETURNING *""",
                               [str(uuid.uuid4()), user_id, name.strip(), token_hash(token), paid is True]).fetchone()
        return {**self._public(row), 'token': token}

    def create_session(self, user_id, project_id, minutes=SESSION_MINUTES):
        token = new_token()
        expires = datetime.now(timezone.utc) + timedelta(minutes=minutes)
        with self.store.connection() as conn:
            if not conn.execute('SELECT 1 FROM projects WHERE id=%s AND owner_id=%s', [identifier(project_id), user_id]).fetchone():
                raise StoreError('not_found', '项目不存在')
            conn.execute("""INSERT INTO api_tokens (id,user_id,kind,name,token_hash,project_id,expires_at) VALUES (%s,%s,'session','agent session',%s,%s,%s)""",
                         [str(uuid.uuid4()), user_id, token_hash(token), project_id, expires])
        return token

    def list(self, user_id):
        with self.store.connection() as conn:
            rows = conn.execute("""SELECT * FROM api_tokens WHERE user_id=%s AND kind='personal' AND revoked_at IS NULL ORDER BY created_at DESC""", [user_id]).fetchall()
        return [self._public(r) for r in rows]

    def revoke(self, user_id, token_id):
        try: key = identifier(token_id)
        except StoreError: raise StoreError('not_found', '令牌不存在') from None
        with self.store.connection() as conn:
            if conn.execute('UPDATE api_tokens SET revoked_at=now() WHERE id=%s AND user_id=%s AND revoked_at IS NULL', [key, user_id]).rowcount == 0:
                raise StoreError('not_found', '令牌不存在')
        return {'revoked': token_id}

    def verify(self, token):
        """The user and the token's limits for a bearer token, or an unauthorized error."""
        if not isinstance(token, str) or not FORMAT.fullmatch(token): raise StoreError('unauthorized', '令牌无效')
        with self.store.connection() as conn:
            row = conn.execute("""SELECT t.*, u.username FROM api_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=%s
                AND t.revoked_at IS NULL AND (t.expires_at IS NULL OR t.expires_at>now())""", [token_hash(token)]).fetchone()
            if not row: raise StoreError('unauthorized', '令牌无效、已过期或已吊销')
            # Last use, at most once a minute: enough for 个人中心, without a write per request.
            conn.execute("UPDATE api_tokens SET last_used_at=now() WHERE id=%s AND (last_used_at IS NULL OR last_used_at<now()-interval '1 minute')", [row['id']])
        return {'user': {'id': str(row['user_id']), 'username': row['username']},
                'token': {'id': str(row['id']), 'kind': row['kind'], 'paid': row['paid'],
                          'project_id': str(row['project_id']) if row['project_id'] else None}}
