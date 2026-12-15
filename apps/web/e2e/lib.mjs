// Shared pieces for the browser checks: where things are, the account, a check recorder, and small helpers.
// Configuration (all optional): E2E_BASE_URL, E2E_CHROME (a Chrome / Chromium executable), E2E_ACCOUNT (a JSON file
// {"username","password"} of a test account). Paid calls are never made: suites mock them and the runner fails a
// run that sends one.
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {homedir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const BASE = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000';
export const CHROME = process.env.E2E_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const ACCOUNT = JSON.parse(readFileSync(process.env.E2E_ACCOUNT ?? path.join(homedir(), '.config/aicreater/e2e-account.json'), 'utf8'));
export const SHOTS = process.env.E2E_SHOTS ?? '/tmp/aicreater-e2e';

/** Paid or outbound-costly requests a check must never send (mock them instead). */
export const PAID = /\/api\/(manuscripts\/|ideas\/|scenes\/[^/]+\/voice|projects\/[^/]+\/visual\/(agent|autopilot|layouts\/fill)$|studio\/topics\/refresh|studio\/hot\/refresh|studio\/formulas$|studio\/breakdowns$|studio\/breakdowns\/upload|studio\/breakdowns\/[^/]+\/retry)/;

/** Paths of paid requests a suite answers itself (mockPaid): the runner does not count them as paid. */
export const MOCKED = [];
/** Answers a paid endpoint with a fixture, so the page's own flow can be checked without spending anything. */
export async function mockPaid(page, pattern, handler) {
  MOCKED.push(pattern);
  await page.route(pattern, handler);
}

export function recorder() {
  const results = [];
  const check = (ok, what) => { results.push({ok: !!ok, what}); console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); };
  return {results, check};
}

/** Run Python in the repository's environment (writing fixtures the UI would only get from paid calls). */
export function py(code) {
  return execFileSync(path.join(ROOT, '.venv/bin/python'), ['-c', code], {cwd: ROOT}).toString().trim();
}

/** The fixtures' database connection, as Python code (the local config's DATABASE_URL, schema aicreater). */
export const DB = `
import os
from services.config import load_local_config; load_local_config()
import psycopg
from psycopg.types.json import Jsonb
conn = psycopg.connect(os.environ['DATABASE_URL'], options='-c search_path=aicreater', autocommit=True)
owner = conn.execute("SELECT id FROM users WHERE username=%s", [${JSON.stringify(ACCOUNT.username)}]).fetchone()[0]
`;

/** A JSON request from inside the page (same cookies as the user). */
export async function api(page, url, body) {
  return page.evaluate(async ([url, body]) => {
    const r = await fetch(url, body === undefined ? {} : {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    return {status: r.status, body: await r.json().catch(() => null)};
  }, [url, body]);
}

/** Hot items as the API returns them, for mocked search columns. */
export function fakeItems(source, n, title = `${source} 热点`) {
  return Array.from({length: n}, (_, i) => ({id: (source === 'x' ? 'a' : 'b') + String(i).padStart(15, '0'), source, title: `${title} ${i + 1}`,
    url: `https://example.com/${source}/${i}`, summary: '模拟的检索结果', author: '@someone', metrics: '', heat: 100 - i, published_at: new Date().toISOString(), via: 'search'}));
}

/** Answer the paid search columns (X, YouTube) with fixtures. */
export async function mockSearchColumns(page) {
  await page.route(/\/api\/studio\/hot\?source=(x|youtube)/, r => {
    const s = new URL(r.request().url()).searchParams.get('source');
    r.fulfill({json: {source: s, label: s === 'x' ? 'X' : 'YouTube', status: 'ok', via: 'search', message: '检索结果，不是实时热榜', items: fakeItems(s, 4), fetched_at: new Date().toISOString()}});
  });
}

/** Insert one batch of topic cards for the test account; returns its id. */
export function insertFeed({cards = 4, prefix = '选题', chapters = null} = {}) {
  return py(DB + `
import uuid
from services.tests.test_topics import card
fid = uuid.uuid4()
extra = ${chapters ? `{'structure':'myth','chapters':${JSON.stringify(chapters)}}` : '{}'}
cs = [{**card(i, title=f'${prefix}{i}'), **extra, 'starred': False} for i in range(1, ${cards} + 1)]
ev = [{'id':'E1','text':'org/agent：一个 Agent 框架（★ 2100）','source':{'title':'org/agent','platform_label':'GitHub','url':'https://github.com/org/agent'}}]
src = [{'id':'0123456789abcdef','source':'github','title':'org/agent','url':'https://github.com/org/agent','summary':'一个 Agent 框架','author':'org','metrics':'★ 2100','heat':2100,'published_at':'','via':'api'}]
conn.execute("INSERT INTO topic_feeds(id,owner_id,day,trigger,keywords,cards,findings,evidence,skill,sources) VALUES (%s,%s,current_date,'basket',%s,%s,%s,%s,%s,%s)",
  [fid, owner, Jsonb(['AI']), Jsonb(cs), Jsonb(['发现']), Jsonb(ev), Jsonb({'name':'daily-topics','version':4,'sha256':'x'}), Jsonb(src)])
conn.execute("UPDATE idea_jobs SET state='failed' WHERE owner_id=%s AND state IN ('queued','running')", [owner])
print(fid)`);
}

/** Delete a course made during a check. */
export async function deleteCourse(page, id) {
  const p = (await api(page, '/api/projects/' + id)).body;
  if (p?.revision) await api(page, '/api/projects/' + id + '/delete', {expected_revision: p.revision, confirmed: true});
}

/** Stand-in local agents for the project page: available, a session per project, messages recorded (never a real
 *  Codex / Antigravity run). Returns the list of messages sent. */
export async function mockAgent(page, events = []) {
  const sent = [];
  const session = pid => ({id: '00000000-0000-4000-8000-000000000001', project_id: pid, agent: 'codex', model: null, state: 'idle', title: null, created_at: new Date().toISOString()});
  await page.route('**/api/agent/available', r => r.fulfill({json: {codex: {installed: true, version: 'codex 1', signed_in: true, login_hint: ''}, agy: {installed: true, version: '1', signed_in: true, login_hint: '', models: []}}}));
  await page.route(/\/api\/projects\/[^/]+\/agent\/sessions$/, r => r.request().method() === 'POST'
    ? r.fulfill({status: 201, json: session(r.request().url().split('/')[5])}) : r.fulfill({json: {sessions: []}}));
  await page.route(/\/api\/agent\/sessions\/[^/]+\/messages$/, r => { sent.push(JSON.parse(r.request().postData())); r.fulfill({status: 202, json: {state: 'running'}}); });
  await page.route(/\/api\/agent\/sessions\/[^/]+\/events/, r => r.fulfill({status: 200, headers: {'Content-Type': 'text/event-stream'},
    body: `event: events\ndata: ${JSON.stringify(events)}\n\n`}));
  return sent;
}
