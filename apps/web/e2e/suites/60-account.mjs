// The task tray (server-sent events), usage, and an empty course list with a free sample course.
import {BASE, api, deleteCourse} from '../lib.mjs';

export default async function ({page, check}) {
  const event = state => `event: tasks\ndata: ${JSON.stringify({active: state === 'running' ? 1 : 0, tasks: [{id: 't1', kind: 'voice', state, label: '配音 · 第 1 章', title: '测试课', href: '/courses', created_at: new Date().toISOString(), started_at: new Date().toISOString(), ended_at: null}]})}\n\n`;
  await page.route('**/api/tasks/events', r => r.fulfill({status: 200, headers: {'Content-Type': 'text/event-stream'}, body: event('running') + event('succeeded')}));
  await page.goto(BASE + '/studio');
  await page.getByText(/配音 · 第 1 章已完成 · 测试课/).waitFor({timeout: 15000});
  check(true, '14 the tray announces a finished task from its event stream');
  await page.unroute('**/api/tasks/events');
  await page.goto(BASE + '/account'); await page.locator('.usage-period').first().waitFor();
  check(await page.locator('.usage-period').count() === 2 && (await page.locator('.usage-period').first().innerText()).includes('检索（Tavily）'), '1 usage shows today, this month and search calls');
  await page.route('**/api/projects', r => r.request().method() === 'GET' ? r.fulfill({json: []}) : r.continue());
  await page.goto(BASE + '/courses'); await page.getByRole('button', {name: /用示例文稿创建一门课/}).click();
  await page.waitForURL(/\/courses\/[0-9a-f-]{36}$/);
  const id = new URL(page.url()).pathname.split('/').pop();
  check((await api(page, '/api/projects/' + id)).body.scenes.length === 3, 'an empty course list offers a free sample course');
  await deleteCourse(page, id);
}
