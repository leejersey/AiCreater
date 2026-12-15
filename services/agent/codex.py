"""Codex as the agent: one `codex exec --json` process per turn, continued with `exec resume <thread>`. Our MCP server is
mounted with -c overrides (its tools pre-approved; the person's other MCP servers turned off for this run), commands run
in the workspace-write sandbox of the session's working directory, never with approval or sandbox bypass flags.
`events()` turns one JSONL line into our session events (tested against recorded output in fixtures/)."""
import json
import os
import signal
import subprocess
import tomllib
from pathlib import Path

HOME_CONFIG = Path.home() / '.codex' / 'config.toml'
HOME_MODELS_CACHE = Path.home() / '.codex' / 'models_cache.json'
TOOL_TIMEOUT = 300  # check_scene renders for about half a minute; wait_tasks waits up to 240 s


def _toml(value):
    return json.dumps(value, ensure_ascii=False)  # a JSON string or list is valid TOML here


def own_servers():
    """The person's own MCP servers in ~/.codex/config.toml (names only), to switch off for our runs."""
    try: return [n for n in tomllib.loads(HOME_CONFIG.read_text(encoding='utf-8')).get('mcp_servers', {}) if n != 'aicreater']
    except (OSError, tomllib.TOMLDecodeError): return []


def default_model():
    """The default model configured in ~/.codex/config.toml, if any."""
    try: value = tomllib.loads(HOME_CONFIG.read_text(encoding='utf-8')).get('model')
    except (OSError, tomllib.TOMLDecodeError): return None
    return value.strip() if isinstance(value, str) and value.strip() else None


def default_reasoning_effort():
    """The default model_reasoning_effort configured in ~/.codex/config.toml, if any."""
    try: value = tomllib.loads(HOME_CONFIG.read_text(encoding='utf-8')).get('model_reasoning_effort')
    except (OSError, tomllib.TOMLDecodeError): return None
    return value.strip().lower() if isinstance(value, str) and value.strip() else None


def split_model(model):
    """Splits 'slug@effort' into (slug, effort or None). Plain slugs return (slug, None)."""
    if not isinstance(model, str) or not model.strip(): return None, None
    base, sep, effort = model.strip().partition('@')
    base = base.strip() or None
    effort = effort.strip().lower() if sep and effort.strip() else None
    return base, effort


def available_models():
    """Visible models from ~/.codex/models_cache.json (ordered by priority), with reasoning efforts."""
    items, seen = [], set()
    try:
        raw = json.loads(HOME_MODELS_CACHE.read_text(encoding='utf-8'))
        models = raw.get('models') if isinstance(raw, dict) else []
    except (OSError, ValueError):
        models = []
    visible = [m for m in (models or []) if isinstance(m, dict) and isinstance(m.get('slug'), str) and m['slug'].strip()
               and m.get('visibility', 'list') == 'list']
    visible.sort(key=lambda m: (m.get('priority') if isinstance(m.get('priority'), (int, float)) else 9999, m['slug']))
    config_effort = default_reasoning_effort()
    for m in visible:
        slug = m['slug'].strip()
        if slug in seen: continue
        seen.add(slug)
        name = m.get('display_name')
        efforts = []
        for entry in m.get('supported_reasoning_levels') or []:
            e = entry.get('effort') if isinstance(entry, dict) else entry
            if isinstance(e, str) and e.strip():
                val = e.strip().lower()
                if val not in efforts: efforts.append(val)
        def_effort = m.get('default_reasoning_level')
        def_effort = def_effort.strip().lower() if isinstance(def_effort, str) and def_effort.strip() else None
        if config_effort and (not efforts or config_effort in efforts): def_effort = config_effort
        item = {'id': slug, 'name': name.strip() if isinstance(name, str) and name.strip() else slug}
        if efforts: item['efforts'] = efforts
        if def_effort: item['default_effort'] = def_effort
        items.append(item)
    configured = default_model()
    if configured and configured not in seen:
        item = {'id': configured, 'name': configured}
        if config_effort: item['default_effort'] = config_effort
        items.insert(0, item)
    return items[:40]


def command(prompt, workdir, mcp, thread_id=None, model=None):
    """The argv of one turn. `mcp`: {'command', 'args', 'env'} of our MCP server."""
    base_model, effort = split_model(model)
    overrides = {
        'sandbox_mode': 'workspace-write', 'approval_policy': 'never', 'features.hooks': False,
        'mcp_servers.aicreater.command': mcp['command'], 'mcp_servers.aicreater.args': mcp['args'],
        'mcp_servers.aicreater.default_tools_approval_mode': 'approve', 'mcp_servers.aicreater.tool_timeout_sec': TOOL_TIMEOUT,
        **{f'mcp_servers.aicreater.env.{k}': v for k, v in mcp['env'].items()},
        **{f'mcp_servers.{name}.enabled': False for name in own_servers()},
        **({'model': base_model} if base_model else {}),
        **({'model_reasoning_effort': effort} if effort else {}),
    }
    flags = [x for key, value in overrides.items() for x in ('-c', f'{key}={_toml(value)}')]
    head = ['codex', 'exec', 'resume', thread_id] if thread_id else ['codex', 'exec']
    return head + ['--json', '--skip-git-repo-check', *flags, prompt]


def _text(result):
    """An MCP tool result as short text for the panel."""
    if not isinstance(result, dict): return ''
    parts = [c.get('text', '') for c in result.get('content') or [] if isinstance(c, dict) and c.get('type') == 'text']
    return '\n'.join(parts)[:4000]


def events(line):
    """(thread_id or None, [(kind, payload)]) for one line of `codex exec --json`."""
    try: e = json.loads(line)
    except ValueError: return None, []
    kind, item = e.get('type'), e.get('item') or {}
    if kind == 'thread.started': return e.get('thread_id'), []
    if kind == 'turn.completed': return None, [('done', {'usage': e.get('usage') or {}})]
    if kind == 'turn.failed': return None, [('error', {'message': ((e.get('error') or {}).get('message') or '本轮失败')[:2000]})]
    if kind == 'error': return None, [('error', {'message': str(e.get('message', ''))[:2000]})]
    if kind not in ('item.started', 'item.updated', 'item.completed'): return None, []
    t, done = item.get('type'), kind == 'item.completed'
    if t == 'agent_message' and done: return None, [('message', {'id': item.get('id'), 'text': item.get('text', '')})]
    if t == 'reasoning' and done: return None, [('thinking', {'id': item.get('id'), 'text': item.get('text', '')})]
    if t == 'mcp_tool_call':
        return None, [('tool', {'id': item.get('id'), 'server': item.get('server'), 'name': item.get('tool'), 'args': item.get('arguments'),
                                'status': 'completed' if done and not item.get('error') else 'failed' if item.get('error') else 'running',
                                'result': _text(item.get('result')), 'error': (item.get('error') or {}).get('message') if isinstance(item.get('error'), dict) else item.get('error')})]
    if t == 'command_execution':
        return None, [('tool', {'id': item.get('id'), 'server': 'shell', 'name': 'command', 'args': {'command': item.get('command')},
                                'status': {'in_progress': 'running'}.get(item.get('status'), item.get('status')) or ('completed' if done else 'running'),
                                'result': (item.get('aggregated_output') or '')[-4000:], 'error': None})]
    if t == 'file_change' and done:
        return None, [('tool', {'id': item.get('id'), 'server': 'files', 'name': 'edit', 'args': {'changes': item.get('changes')},
                                'status': item.get('status') or 'completed', 'result': '', 'error': None})]
    if t == 'error' and done:
        message = item.get('message', '')
        # Codex's own configuration warnings are not about this video.
        if 'hooks' in message: return None, []
        return None, [('notice', {'message': message[:1000]})]
    return None, []


def _is_turn_end(line):
    try: return json.loads(line).get('type') in ('turn.completed', 'turn.failed')
    except ValueError: return False


def _stop_group(process):
    for sig in (signal.SIGTERM, signal.SIGKILL):
        if process.poll() is not None: return
        try: os.killpg(process.pid, sig)
        except (ProcessLookupError, PermissionError, OSError):
            try: process.terminate() if sig == signal.SIGTERM else process.kill()
            except OSError: pass
        try: process.wait(timeout=2); return
        except subprocess.TimeoutExpired: pass


def run_turn(prompt, workdir, mcp, emit, thread_id=None, model=None, on_process=None):
    """Runs one turn to its end; emit(kind, payload) for every event. Returns the thread id."""
    process = subprocess.Popen(command(prompt, workdir, mcp, thread_id, model), cwd=workdir, stdin=subprocess.DEVNULL,
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env={**os.environ}, start_new_session=True)
    if on_process: on_process(process)
    found, ended = thread_id, False
    try:
        for line in process.stdout:
            thread, out = events(line)
            found = thread or found
            for kind, payload in out: emit(kind, payload)
            if _is_turn_end(line):
                ended = True
                break
        if ended:
            try: process.wait(timeout=2)
            except subprocess.TimeoutExpired: _stop_group(process)
        else:
            process.wait()
            if process.returncode not in (0, None) and process.returncode > 0:
                tail = (process.stderr.read() or '').strip().splitlines()[-3:]
                emit('error', {'message': ('Codex 退出码 %s：' % process.returncode + ' / '.join(tail))[:1500]})
    finally:
        for pipe in (process.stdout, process.stderr):
            try: pipe.close()
            except OSError: pass
    return found
