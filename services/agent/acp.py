"""Antigravity (agy) as the agent, over the Agent Client Protocol: one `agy acp` process per session (JSON-RPC on stdio).
The session is created (or loaded again) with our MCP server; calls to our own tools and agy's read-only tools inside
the working directory are allowed automatically, any other permission request (a command, a file outside, another tool)
is asked of the person; no answer refuses that one call. `updates()` turns one
session/update into our session events (tested against recorded output in fixtures/)."""
import json
import os
import subprocess
import threading

PERMISSION_TIMEOUT = 600


def _content_text(content):
    if isinstance(content, dict): return content.get('text', '') if content.get('type') == 'text' else ''
    if isinstance(content, list): return ''.join(_content_text(c.get('content', c) if isinstance(c, dict) else c) for c in content)
    return ''


def _tool(update):
    args = update.get('args') or update.get('rawInput') or {}
    name, server = update.get('name') or update.get('title'), None
    if name == 'call_mcp_tool' and isinstance(args, dict):  # agy wraps MCP calls in its own tool
        server, name, args = args.get('ServerName'), args.get('ToolName'), args.get('Arguments')
    status = update.get('status') or 'running'
    return {'id': update.get('toolCallId'), 'server': server or 'agy', 'name': name,
            'args': args, 'status': {'in_progress': 'running', 'pending': 'running'}.get(status, status),
            'result': _content_text(update.get('content'))[:4000] or str(update.get('rawOutput') or '')[:4000], 'error': None}


def updates(update):
    """[(kind, payload)] for one ACP session/update."""
    kind = update.get('sessionUpdate')
    if kind == 'agent_message_chunk':
        return [('message_delta', {'id': update.get('messageId'), 'text': _content_text(update.get('content'))})]
    if kind == 'agent_thought_chunk':
        return [('thinking_delta', {'id': update.get('messageId'), 'text': _content_text(update.get('content'))})]
    if kind in ('tool_call', 'tool_call_update'): return [('tool', _tool(update))]
    if kind == 'plan': return [('plan', {'entries': [{'content': e.get('content'), 'status': e.get('status')} for e in update.get('entries') or []]})]
    if kind == 'session_info_update' and update.get('title'): return [('title', {'title': update['title']})]
    return []


def is_ours(tool_call):
    args = (tool_call or {}).get('args') or (tool_call or {}).get('rawInput') or {}
    return (tool_call or {}).get('name') == 'call_mcp_tool' and isinstance(args, dict) and args.get('ServerName') == 'aicreater'


# agy's own read-only tools (its built-in search server is named like "mcp_agy-fast_fast_batch_search").
READ_ONLY = ('batch_search', 'grep_search', 'find_by_name', 'list_dir', 'read_file', 'view_file')
PATH_KEYS = ('cwd', 'path', 'Path', 'DirectoryPath', 'SearchPath', 'SearchDirectory', 'AbsolutePath', 'File', 'file')


def reads_inside(tool_call, workdir):
    """True when the call is one of agy's read-only tools and every path it names stays inside the working directory."""
    tool_call = tool_call or {}
    name = str(tool_call.get('name') or '')
    if not any(name == n or name.endswith('_' + n) for n in READ_ONLY): return False
    root = os.path.realpath(workdir)
    args = tool_call.get('args') or tool_call.get('rawInput') or {}
    base = os.path.realpath(os.path.join(root, args['cwd'])) if isinstance(args, dict) and isinstance(args.get('cwd'), str) else root
    def paths(value):
        if isinstance(value, dict):
            for k, v in value.items():
                if k in PATH_KEYS and isinstance(v, str): yield (root if k == 'cwd' else base, v)
                else: yield from paths(v)
        elif isinstance(value, list):
            for v in value: yield from paths(v)
    for start, path in paths(args):
        full = os.path.realpath(os.path.join(start, os.path.expanduser(path)))
        if full != root and not full.startswith(root + os.sep): return False
    return True


class AcpSession:
    """One agy acp process. emit(kind, payload); ask(permission) -> option id or None (refuse), blocking."""

    def __init__(self, workdir, mcp, emit, ask, model=None, external_id=None):
        self.workdir, self.mcp, self.emit, self.ask, self.model = workdir, mcp, emit, ask, model
        self.external_id = external_id
        self.resumed = False
        self.process = None
        self._next, self._waiting, self._results, self._lock = 0, {}, {}, threading.Lock()

    # -- JSON-RPC ------------------------------------------------------------------------------------------------
    def _write(self, message):
        with self._lock:
            self.process.stdin.write(json.dumps(message, ensure_ascii=False) + '\n'); self.process.stdin.flush()

    def _call(self, method, params, timeout=None):
        with self._lock:
            self._next += 1; key = self._next; done = self._waiting[key] = threading.Event()
        # Keep the event: a quick reply is popped from _waiting by the reader before this thread waits on it.
        self._write({'jsonrpc': '2.0', 'id': key, 'method': method, 'params': params})
        if not done.wait(timeout): raise TimeoutError(method)
        reply = self._results.pop(key, None)
        if reply is None: raise RuntimeError(f'{method}: agy 进程已退出')
        if 'error' in reply: raise RuntimeError(f'{method}: {reply["error"].get("message")}')
        return reply.get('result') or {}

    def _reader(self):
        for line in self.process.stdout:
            try: m = json.loads(line)
            except ValueError: continue
            if 'method' in m and 'id' in m: threading.Thread(target=self._request, args=(m,), daemon=True).start()
            elif 'method' in m:
                if m['method'] == 'session/update':
                    for kind, payload in updates(m['params'].get('update') or {}): self.emit(kind, payload)
            elif m.get('id') in self._waiting:
                self._results[m['id']] = m; self._waiting.pop(m['id']).set()
        for event in list(self._waiting.values()): event.set()  # the process ended: release waiters

    def _request(self, m):
        result = {'outcome': {'outcome': 'cancelled'}}
        if m['method'] == 'session/request_permission':
            params = m['params']; options = params.get('options') or []
            allow = next((o['optionId'] for o in options if str(o.get('kind', '')).startswith('allow_once')), None) or \
                next((o['optionId'] for o in options if str(o.get('kind', '')).startswith('allow')), None)
            call = params.get('toolCall') or {}
            if (is_ours(call) or reads_inside(call, self.workdir)) and allow: choice = allow
            else: choice = self.ask({'title': call.get('title') or '权限请求', 'tool': _tool(call),
                                     'options': [{'id': o['optionId'], 'name': o.get('name'), 'kind': o.get('kind')} for o in options]})
            # No answer is a refusal of this one call: "cancelled" would make agy drop the whole turn (ACP), so the
            # agent could not go on without it.
            choice = choice or next((o['optionId'] for o in options if str(o.get('kind', '')).startswith('reject_once')), None) or \
                next((o['optionId'] for o in options if str(o.get('kind', '')).startswith('reject')), None)
            if choice: result = {'outcome': {'outcome': 'selected', 'optionId': choice}}
            self._write({'jsonrpc': '2.0', 'id': m['id'], 'result': result})
        else:
            self._write({'jsonrpc': '2.0', 'id': m['id'], 'error': {'code': -32601, 'message': 'not supported'}})

    # -- session -------------------------------------------------------------------------------------------------
    def start(self):
        # Isolate from unrelated global plugins/MCPs (same as codex.py), and run in auto mode so workspace edits and
        # safe read/list commands proceed without constant permission popups while destructive actions still ask.
        self.process = subprocess.Popen(['agy', 'acp', '--include-default-customizations=false'], cwd=self.workdir, stdin=subprocess.PIPE,
                                        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, bufsize=1, env={**os.environ}, start_new_session=True)
        threading.Thread(target=self._reader, daemon=True).start()
        self._call('initialize', {'protocolVersion': 1, 'clientCapabilities': {'fs': {'readTextFile': False, 'writeTextFile': False}, 'terminal': False}}, 60)
        servers = [{'name': 'aicreater', 'command': self.mcp['command'], 'args': self.mcp['args'],
                    'env': [{'name': k, 'value': v} for k, v in self.mcp['env'].items()]}]
        self.resumed = False
        if self.external_id:
            try:
                self._call('session/load', {'sessionId': self.external_id, 'cwd': str(self.workdir), 'mcpServers': servers}, 120)
                self.resumed = True
            except (RuntimeError, TimeoutError): self.external_id = None  # gone: start a fresh conversation
        if not self.external_id:
            self.external_id = self._call('session/new', {'cwd': str(self.workdir), 'mcpServers': servers}, 120)['sessionId']
        try: self._call('session/set_mode', {'sessionId': self.external_id, 'modeId': 'auto'}, 30)
        except (RuntimeError, TimeoutError): pass
        if self.model:
            try: self._call('session/set_model', {'sessionId': self.external_id, 'modelId': self.model}, 30)
            except (RuntimeError, TimeoutError): self.emit('notice', {'message': f'无法切换到模型 {self.model}，使用默认模型'})
        return self.external_id

    def prompt(self, text):
        result = self._call('session/prompt', {'sessionId': self.external_id, 'prompt': [{'type': 'text', 'text': text}]})
        self.emit('done', {'usage': result.get('usage') or {}, 'stop_reason': result.get('stopReason')})

    def cancel(self):
        if self.process and self.external_id:
            try: self._write({'jsonrpc': '2.0', 'method': 'session/cancel', 'params': {'sessionId': self.external_id}})
            except (OSError, ValueError): pass

    def close(self):
        if self.process and self.process.poll() is None:
            self.process.terminate()
            try: self.process.wait(5)
            except subprocess.TimeoutExpired: self.process.kill()
