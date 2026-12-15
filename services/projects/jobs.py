"""Voice and timing jobs: inputs, failures, publication and retry. Leases are shared with Agent jobs (leases.py)."""
import copy
import hashlib
import json
import re
import uuid

from psycopg.types.json import Jsonb

from services import chapters
from services.projects import leases
from services.projects.store import StoreError, identifier, revision, unicode_valid


ERRORS = {'configuration': 'Provider credentials unavailable; configure and restart worker before retry', 'timeout': 'Workflow time budget exceeded', 'worker_lost': 'Worker heartbeat expired; retry may incur charges',
          'transport_error': 'Provider transport failed', 'provider_error': 'Provider rejected request',
          'validation': 'Teaching scene or media validation failed', 'timing_cache': 'Saved audio or word cache unavailable; no provider was called', 'storage_error': 'Private object storage unavailable; retry after recovery'}
class Jobs:
    def __init__(self, store, model='deepseek-chat'):
        if not isinstance(model, str) or not re.fullmatch(r'[A-Za-z0-9_.:-]{1,100}', model):
            raise StoreError('validation', 'Invalid public model identifier')
        self.store, self.model = store, model

    @staticmethod
    def _read(conn, job_id, lock=False):
        row = conn.execute("SELECT * FROM jobs WHERE id=%s AND kind IN ('voice','timing')" + (' FOR UPDATE' if lock else ''),
                           [identifier(job_id)]).fetchone()
        if not row: raise StoreError('not_found', 'Job not found')
        return Jobs._job(row)

    @staticmethod
    def _job(row):
        for key in ['id', 'project_id', 'scene_id', 'attempt_id']:
            if row[key] is not None: row[key] = str(row[key])
        return row

    def list_project(self, project_id):
        with self.store.connection() as conn:
            project = self.store._read(conn, project_id)
            profile = self.store.profile_for(project)
            rows = conn.execute('''SELECT * FROM jobs WHERE id IN (
                SELECT id FROM jobs WHERE project_id=%s AND kind IN ('voice','timing') ORDER BY created_at DESC, id DESC LIMIT 50
            ) OR id IN (
                SELECT DISTINCT ON (j.scene_id) j.id FROM jobs j JOIN scenes s ON s.id=j.scene_id
                WHERE j.project_id=%s AND j.kind='voice' AND j.base_revision=s.revision AND s.deleted_at IS NULL
                    AND (%s=false OR j.input->'profile'=%s)
                ORDER BY j.scene_id, j.created_at DESC, j.id DESC
            ) ORDER BY created_at DESC, id DESC''', [project_id, project_id, project['voice_configured'], Jsonb(profile)]).fetchall()
            for row in rows:
                if row['kind'] == 'voice': row['voice_current'] = not project['voice_configured'] or row['input'].get('profile') == profile
            return [self._job(row) for row in rows]

    def get(self, job_id):
        with self.store.connection() as conn: return self._read(conn, job_id)

    def record_usage(self, job_id, attempt_id, event):
        from services.projects.usage import apply_event, safe_event
        if safe_event(event) is None: return False
        with self.store.connection() as conn:
            self._read(conn, job_id, lock=True)
            row = conn.execute('SELECT usage FROM job_attempts WHERE id=%s AND job_id=%s FOR UPDATE',
                               [identifier(attempt_id),job_id]).fetchone()
            if row is None: raise StoreError('conflict', 'Usage attempt does not belong to job')
            current = row['usage']; updated = apply_event(current,event)
            if updated == current: return False
            conn.execute('UPDATE job_attempts SET usage=%s WHERE id=%s AND job_id=%s', [Jsonb(updated),attempt_id,job_id])
            return True

    @staticmethod
    def input_hash(payload):
        unicode_valid(payload)
        return hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False,
                              separators=(',', ':')).encode('utf-8')).hexdigest()

    MAX_RESUBMITS = 20

    @classmethod
    def reusable(cls, conn, payload):
        """(the identical job a new request is answered with, the hash a new job would take). Identical requests share
        one job while it is queued, running, done or still retryable; after it failed for good or was cancelled, the same
        input may be submitted again as a new job (its hash numbered), so a chapter is never stuck on one failure."""
        base = cls.input_hash(payload)
        for n in range(cls.MAX_RESUBMITS):
            digest = base if n == 0 else hashlib.sha256(f'{base}:{n}'.encode()).hexdigest()
            row = conn.execute('SELECT id,state,error FROM jobs WHERE input_hash=%s', [digest]).fetchone()
            if row is None: return None, digest
            ended = row['state'] == 'cancelled' or (row['state'] == 'failed' and not (row['error'] or {}).get('retryable'))
            if not ended: return str(row['id']), digest
        raise StoreError('conflict', '这一章已经重新提交太多次，请先修改口播再试')

    def _submit(self, conn, project_id, scene_id, base_revision, payload):
        existing, digest = self.reusable(conn, payload)
        if existing: return self._read(conn, existing)
        row = conn.execute('''INSERT INTO jobs (id,project_id,scene_id,kind,base_revision,input_hash,input,stage)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT (input_hash) DO NOTHING RETURNING id''',
            [str(uuid.uuid4()), project_id, scene_id, payload['kind'], base_revision, digest, Jsonb(payload),
             'timing' if payload['kind'] == 'timing' else 'tts']).fetchone()
        if not row: row = conn.execute('SELECT id FROM jobs WHERE input_hash=%s', [digest]).fetchone()
        return self._read(conn, str(row['id']))

    @staticmethod
    def _draft_scene(scene):
        # Older jobs froze template scenes; compare chapters by what voicing needs.
        return chapters.unvoiced(chapters.normalize(scene))

    def submit_voice(self, scene_id, base_revision):
        revision(base_revision)
        scene_id = identifier(scene_id)
        with self.store.connection() as conn:
            owner = conn.execute('SELECT project_id FROM scenes WHERE id=%s', [scene_id]).fetchone()
            if not owner: raise StoreError('not_found', 'Scene not found')
            project = self.store._read(conn, str(owner['project_id']), lock=True)
            row = self.store._scene(project, scene_id)
            if row['revision'] != base_revision: raise StoreError('conflict', 'Scene revision changed')
            return self._voice(conn, project, row)

    def _voice(self, conn, project, row):
        from services.visual.course_review import gate
        gate(project)  # a course under content review is voiced only after it passes
        payload = {'kind': 'voice', 'scene_id': row['id'], 'base_revision': row['revision'],
                   'scene': self._draft_scene(row['scene']), 'profile': self.store.profile_for(project),
                   'protocol_version': 'native-voice:1'}
        return self._submit(conn, project['id'], row['id'], row['revision'], payload)

    def _timing_payload(self, project, row):
        from services.workflow.local_timing import cache_snapshot
        from services.workflow.providers import ProviderError
        audio_id = row['scene']['narration'].get('audio_asset_id')
        asset = next((a for a in project['config']['assets'] if a['id'] == audio_id), None)
        if asset is None: raise StoreError('timing_cache', 'Saved audio unavailable')
        try: checksum = cache_snapshot(self.store.public, asset)
        except ProviderError: raise StoreError('timing_cache', ERRORS['timing_cache']) from None
        return {'kind': 'timing', 'scene_id': row['id'], 'base_revision': row['revision'],
                'scene': self._draft_scene(row['scene']), 'asset': copy.deepcopy(asset), 'words_checksum': checksum,
                'profile': self.store.profile_for(project), 'protocol_version': 'local-timing:1'}

    def submit_timing(self, scene_id, base_revision):
        revision(base_revision)
        scene_id = identifier(scene_id)
        with self.store.connection() as conn:
            owner = conn.execute('SELECT project_id FROM scenes WHERE id=%s', [scene_id]).fetchone()
            if not owner: raise StoreError('not_found', 'Scene not found')
            project = self.store._read(conn, str(owner['project_id']), lock=True)
            row = self.store._scene(project, scene_id)
            if row['revision'] != base_revision: raise StoreError('conflict', 'Scene revision changed')
            if row['state'] not in ['ready', 'needs_timing']:
                raise StoreError('not_ready', 'Changed narration requires explicit voice generation')
            payload = self._timing_payload(project, row)
            return self._submit(conn, project['id'], scene_id, base_revision, payload)

    _terminal = staticmethod(leases.terminal)

    @staticmethod
    def _error(job, code):
        error = {'code': code, 'stage': job['stage'], 'scene_id': str(job['scene_id']) if job['scene_id'] else None,
                 'message': ERRORS[code], 'retryable': code not in ['validation', 'timing_cache'] and job['attempts'] < 3}
        if job.get('kind') == 'timing' and code == 'worker_lost':
            error['message'] = 'Local timing worker heartbeat expired; explicit retry does not call a provider'
        return error

    def recover(self):
        with self.store.connection() as conn: return leases.recover(conn)

    def claim(self, lane=None):
        from services.projects.usage import initial_usage
        if lane not in [None, 'workflow', 'render']: raise StoreError('validation', 'Invalid execution lane')
        with self.store.connection() as conn:
            return leases.claim(conn, lane or 'workflow', ('voice', 'timing'), initial_usage)

    def _active(self, conn, job_id, attempt_id):
        job = leases.active(conn, job_id, attempt_id)
        if job is None or job['kind'] not in ('voice', 'timing'): raise StoreError('conflict', 'Attempt is terminal, expired or superseded')
        return job

    def heartbeat(self, job_id, attempt_id, stage='tts', progress=0):
        if stage not in ['tts', 'timing', 'validation'] or type(progress) is not int or not 0 <= progress < 100:
            raise StoreError('validation', 'Invalid workflow stage or progress')
        with self.store.connection() as conn:
            job = self._active(conn, job_id, attempt_id)
            conn.execute('UPDATE jobs SET heartbeat_at=now(),stage=%s,progress=GREATEST(progress,%s) WHERE id=%s',
                         [stage, progress, job['id']])
            return self._read(conn, job['id'])

    def fail(self, job_id, attempt_id, code):
        if code not in ERRORS: raise StoreError('validation', 'Unsupported error code; raw messages are not stored')
        with self.store.connection() as conn:
            job = self._active(conn, job_id, attempt_id)
            if job['cancel_requested']: self._terminal(conn, job, 'cancelled')
            else: self._terminal(conn, job, 'failed', self._error(job, code))
            return self._read(conn, job['id'])

    def publish_voice(self, job_id, attempt_id, document, callback=None):
        initial = self.get(job_id)
        if initial['kind'] not in ['voice', 'timing']: raise StoreError('validation', 'Expected scene media job')
        if initial['kind'] == 'timing' and document.get('assets') != [initial['input']['asset']]:
            raise StoreError('validation', 'Local timing must preserve the frozen audio asset')
        if (not isinstance(document, dict) or set(document) != {'assets', 'scenes'} or not isinstance(document['assets'], list) or
                len(document['assets']) != 1 or not isinstance(document['scenes'], list) or len(document['scenes']) != 1):
            raise StoreError('validation', 'Expected one voiced chapter and its audio')
        unicode_valid(document)
        try: chapters.validate(document['scenes'][0], document['assets'])
        except chapters.ChapterError: raise StoreError('validation', 'Invalid voiced chapter') from None
        if self._draft_scene(document['scenes'][0]) != self._draft_scene(initial['input']['scene']):
            raise StoreError('validation', 'Voice must preserve the frozen chapter')
        self.store._assets(document, callback, local_only=initial['kind'] == 'timing')
        with self.store.connection() as conn:
            project = self.store._read(conn, initial['project_id'], lock=True)
            job = self._active(conn, job_id, attempt_id)
            if job['cancel_requested']:
                self._terminal(conn, job, 'cancelled')
                return self._read(conn, job_id)
            row = self.store._scene(project, job['scene_id'])
            attached = row['revision'] == job['base_revision'] and self.store.profile_for(project) == job['input']['profile']
            if attached:
                assets = {a['id']: a for a in project['config']['assets']}
                for asset in document['assets']:
                    if asset['id'] in assets and assets[asset['id']] != asset:
                        raise StoreError('validation', 'Asset identity cannot be overwritten')
                    assets[asset['id']] = asset
                config = {**project['config'], 'assets': list(assets.values())}
                conn.execute("UPDATE scenes SET scene=%s,state='ready' WHERE id=%s", [Jsonb(document['scenes'][0]), row['id']])
                conn.execute('UPDATE projects SET config=%s,revision=revision+1 WHERE id=%s', [Jsonb(config), project['id']])
            self._terminal(conn, job, 'succeeded')
            conn.execute('UPDATE jobs SET progress=100,result=%s WHERE id=%s',
                         [Jsonb({'attached': attached, 'document': document}), job['id']])
            return self._read(conn, job_id)

    def cancel(self, job_id):
        with self.store.connection() as conn:
            job = self._read(conn, job_id, lock=True)
            if job['state'] == 'queued': self._terminal(conn, job, 'cancelled')
            elif job['state'] == 'running':
                conn.execute('UPDATE jobs SET cancel_requested=true WHERE id=%s', [job['id']])
            return self._read(conn, job['id'])

    def ack_cancel(self, job_id, attempt_id):
        with self.store.connection() as conn:
            job = self._active(conn, job_id, attempt_id)
            if not job['cancel_requested']: raise StoreError('conflict', 'Cancellation was not requested')
            self._terminal(conn, job, 'cancelled')
            return self._read(conn, job['id'])

    def retry(self, job_id):
        with self.store.connection() as conn:
            initial = self._read(conn, job_id)
            project = self.store._read(conn, initial['project_id'], lock=True)
            job = self._read(conn, job_id, lock=True)
            # A retry repeats the frozen input, so it is allowed while that input is still the chapter's current version
            # (not for a fixed time: a storage outage longer than that left the chapter unvoiceable).
            current = not job['scene_id'] or self.store._scene(project, job['scene_id'])['revision'] == job['base_revision']
            if job['state'] != 'failed' or not job['error']['retryable'] or job['attempts'] >= 3 or not current:
                raise StoreError('conflict', 'Job cannot be retried')
            delay = 2 ** job['attempts']
            # A fresh time budget for the explicit retry (attempts stay capped): it counts from this attempt's start.
            conn.execute("UPDATE jobs SET state='queued',started_at=NULL,available_at=now()+(%s * interval '1 second') WHERE id=%s",
                         [delay, job['id']])
            return self._read(conn, job['id'])
