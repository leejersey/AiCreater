// The project page: one sentence on the home page starts a project and becomes the agent's first message; the agent's
// stream (mocked: no real Codex / Antigravity) shows messages, tool cards and a permission question; the right side's
// timeline, hold, transition, captions, script and ideas tabs. No paid calls.
import {BASE, api, deleteCourse} from '../lib.mjs';

const sse = events => events.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join('');

export default async function ({page, check, shot}) {
  const sent = [];
  const session = pid => ({id: '00000000-0000-4000-8000-000000000001', project_id: pid, agent: 'codex', model: null, state: 'running', title: null, created_at: new Date().toISOString()});
  await page.route('**/api/agent/available', r => r.fulfill({json: {codex: {installed: true, version: 'codex 1', signed_in: true, login_hint: ''}, agy: {installed: true, version: '1', signed_in: true, login_hint: '', models: [{id: 'gemini-4-neon-high', name: 'Gemini 4 Neon (High)'}]}}}));
  await page.route(/\/api\/projects\/[^/]+\/agent\/sessions$/, r => r.request().method() === 'POST'
    ? r.fulfill({status: 201, json: session(r.request().url().split('/')[5])}) : r.fulfill({json: {sessions: []}}));
  await page.route(/\/api\/agent\/sessions\/[^/]+\/messages$/, r => { sent.push(JSON.parse(r.request().postData())); r.fulfill({status: 202, json: {state: 'running'}}); });
  await page.route(/\/api\/agent\/sessions\/[^/]+\/events/, r => r.fulfill({status: 200, headers: {'Content-Type': 'text/event-stream'}, body: sse([
    ['events', [{seq: 1, kind: 'user', payload: {text: '做一个讲 MCP 的视频'}},
                {seq: 2, kind: 'tool', payload: {id: 't1', server: 'aicreater', name: 'set_chapter_layout', args: {chapter: 1}, status: 'running', result: '', error: null}},
                {seq: 3, kind: 'tool', payload: {id: 't1', server: 'aicreater', name: 'set_chapter_layout', args: {chapter: 1}, status: 'completed', result: '{"layout":"quote"}', error: null}},
                {seq: 4, kind: 'message_delta', payload: {id: 'm', text: '第 1 章已经设好'}}, {seq: 5, kind: 'message_delta', payload: {id: 'm', text: '金句版式。'}},
                {seq: 6, kind: 'permission', payload: {id: 'q1', title: '运行命令 ls', options: [{id: 'allow', name: '允许一次', kind: 'allow_once'}]}},
                {seq: 7, kind: 'done', payload: {usage: {input_tokens: 1200, output_tokens: 80}}}]],
    ['session', {...session('x'), state: 'idle'}]])}));

  // One sentence on the home page.
  await page.goto(BASE + '/'); await page.waitForLoadState('networkidle');
  const idea = page.getByLabel('想做一支什么样的视频？');
  for (let i = 0; i < 5 && await idea.inputValue() !== '做一个讲 MCP 的视频'; i++) { await idea.fill('做一个讲 MCP 的视频'); await page.waitForTimeout(300); }
  await page.getByRole('button', {name: '开始'}).click();
  await page.waitForURL(/\/p\/[0-9a-f-]{36}$/, {timeout: 20000});
  const pid = new URL(page.url()).pathname.split('/').pop();
  try {
    await page.getByText('第 1 章已经设好金句版式。').waitFor({timeout: 15000});
    check(sent[0]?.text === '做一个讲 MCP 的视频', 'the home page sentence is the agent\'s first message');
    check(await page.locator('.chat-tool').getByText('设版式和文字').count() === 1, 'a tool call shows once, as its latest state');
    check(await page.locator('.chat-permission').getByRole('button', {name: '允许一次'}).count() === 1, 'a permission question waits for the person');
    check(await page.getByText(/本轮结束 · 输入 1,200/).count() === 1, 'the end of a turn shows its token use');

    // The right side: write a two-chapter script, then timeline, hold, transition, captions.
    let p = (await api(page, '/api/projects/' + pid)).body;
    const script = '## [a] 开场\n\n### 口播\n先问一个问题。\n\n### 画面素材\n问题\n\n### 画面意图\n抛出问题\n\n## [b] 回答\n\n### 口播\n答案是循环。\n\n### 画面素材\n循环\n\n### 画面意图\n画出循环\n';
    p = (await api(page, `/api/projects/${pid}/script`, {expected_revision: p.revision, markdown: script})).body;
    await page.reload(); await page.locator('.editor-clip').nth(1).waitFor();
    check(await page.locator('.editor-clip').count() === 2, 'the timeline shows every chapter');
    await page.locator('.editor-clip').nth(1).click();
    await page.getByRole('heading', {name: /第 2 章/}).waitFor();
    await page.getByLabel('章末停留秒数').fill('1.5');
    await page.waitForTimeout(800);
    p = (await api(page, '/api/projects/' + pid)).body;
    check(p.config.edit?.chapters?.[p.scenes[1].id]?.hold_seconds === 1.5, 'the hold of a chapter is saved');
    await page.locator('.editor-transition').first().click(); await page.waitForTimeout(800);
    p = (await api(page, '/api/projects/' + pid)).body;
    check(p.config.edit.chapters[p.scenes[1].id].transition === 'cut', 'the transition toggles to a cut');
    await page.locator('.editor-props select').filter({hasText: '贴底'}).selectOption('raised'); await page.waitForTimeout(800);
    p = (await api(page, '/api/projects/' + pid)).body;
    check(p.config.edit.caption?.position === 'raised', 'the caption style is saved');
    await shot('80-agent-studio');

    // Script and ideas tabs.
    await page.getByRole('tab', {name: '文稿'}).click();
    check((await page.getByLabel('分镜稿').inputValue()).includes('## [b] 回答'), 'the script tab shows the storyboard');
    await page.route(/\/api\/studio\/hot\?/, r => r.fulfill({json: {source: 'github', label: 'GitHub', status: 'ok', items: [{title: 'mcp-servers', url: 'https://github.com/x/mcp', summary: 'MCP 服务合集', metrics: '★ 1k'}]}}));
    await page.getByRole('tab', {name: '灵感'}).click();
    await page.getByRole('button', {name: '发给 Agent'}).click();
    const injected = await page.waitForFunction(() => document.querySelector('textarea[aria-label="给 Agent 的消息"]')?.value.includes('mcp-servers'), null, {timeout: 5000}).then(() => true, () => false);
    check(injected, 'an idea goes into the agent\'s input');
    await page.getByRole('tab', {name: '任务与费用'}).click();
    check(await page.getByRole('button', {name: '导出整片（免费）'}).isDisabled(), 'export waits until every chapter has a confirmed picture');
  } finally { await deleteCourse(page, pid); }
}
