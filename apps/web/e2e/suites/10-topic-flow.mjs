// 选题 → 文稿 → 视频: the entry, the hot wall columns, the basket, a batch of cards, choosing a topic, the course it
// starts, and the quick ways in (typed-in topic, an article).
import {BASE, api, deleteCourse, insertFeed, mockAgent, mockSearchColumns} from '../lib.mjs';

export default async function ({page, check, shot}) {
  const feedId = insertFeed({prefix: '选题'});
  await mockSearchColumns(page);
  await api(page, '/api/studio/basket/*/remove', {});
  const sent = await mockAgent(page);
  await page.goto(BASE + '/');
  await page.locator('.home-nav-links').getByRole('link', {name: '灵感'}).click();
  await page.waitForURL(/\/studio/);
  check((await page.getByRole('tab').allInnerTexts()).join('|') === '热点|对标拆解|我的选题', 'tabs: 热点 · 对标拆解 · 我的选题');
  check((await page.locator('.flow-bar li[data-state=current]').innerText()).includes('选题'), 'flow bar marks 选题');
  await page.locator('.hot-github .hot-items li').first().waitFor({timeout: 40000});
  check(await page.locator('.hot-column').count() === 3, 'three configured columns (抖音 needs TikHub)');
  check((await page.locator('.hot-missing').innerText()).includes('TIKHUB_API_KEY'), '抖音 says what is missing in one line');
  check((await page.locator('.hot-x .hot-badge').first().innerText()).startsWith('检索结果'), 'X column is marked as search results');
  await shot('topic-wall');
  // basket across platforms, kept on the server
  await page.locator('.hot-github .hot-items li').first().locator('.hot-meta').click();
  await page.locator('.hot-x .hot-items li').first().locator('.hot-meta').click();
  await page.waitForTimeout(500);
  check(await page.locator('.hot-basket li').count() === 2, 'two items in the basket, from two platforms');
  await page.reload(); await page.locator('.hot-basket li').first().waitFor();
  check(await page.locator('.hot-basket li').count() === 2, 'the basket survives a reload');
  await page.getByRole('button', {name: /用这些发散/}).click();
  await page.getByText(/用灵感篮里的 2 条热点发散出 4–6 张选题卡/).first().waitFor();
  check(true, 'diverging asks first (paid)');
  await page.locator('.btn-modal-cancel').click();
  // type and window in the address
  await page.getByRole('radio', {name: '编程'}).click();
  check(new URL(page.url()).searchParams.get('category') === 'code', 'the type is written to the address');
  await page.reload(); await page.waitForTimeout(800);
  check(await page.getByRole('radio', {name: '编程'}).getAttribute('aria-checked') === 'true', 'a reload keeps the type');
  await page.getByRole('radio', {name: 'AI'}).click();
  // a batch → 定下这个选题 → the project page, where the topic is the agent's first message
  await page.getByLabel('选择一批选题卡').selectOption(feedId); await page.waitForTimeout(500);
  await page.locator('.idea-cards .topic-card').first().getByRole('button', {name: /定下这个选题/}).click();
  await page.waitForURL(/\/p\/[0-9a-f-]{36}$/, {timeout: 20000});
  const course = new URL(page.url()).pathname.split('/').pop();
  await page.locator('.chat-panel').waitFor();
  await page.waitForFunction(() => true, null, {timeout: 1000}).catch(() => {});
  for (let i = 0; i < 20 && !sent.length; i++) await page.waitForTimeout(250);
  check((sent[0]?.text ?? '').includes('围绕选题「选题1」做一支视频'), 'the chosen topic becomes the agent\'s first message');
  const made = (await api(page, '/api/projects/' + course)).body;
  check(made.config.topic?.title === '选题1', 'the project records its topic');
  await deleteCourse(page, course);
  // the quick ways in: a typed-in topic, an article (its text goes to the agent)
  await page.goto(BASE + '/studio'); await page.getByRole('button', {name: '我已经有选题'}).click();
  await page.getByLabel('选题 *').fill('自己想的：MCP 到底解决了什么');
  await page.getByRole('button', {name: '定下这个选题 →'}).last().click();
  await page.waitForURL(/\/p\/[0-9a-f-]{36}$/, {timeout: 20000});
  for (let i = 0; i < 20 && sent.length < 2; i++) await page.waitForTimeout(250);
  check((sent[1]?.text ?? '').includes('MCP 到底解决了什么'), 'a typed-in topic opens a project and goes to the agent');
  await deleteCourse(page, new URL(page.url()).pathname.split('/').pop());
  await page.goto(BASE + '/studio'); await page.getByRole('button', {name: '从文章开始'}).click();
  await page.getByLabel(/文章正文/).fill('这是一篇关于检索增强生成的笔记。\n' + 'RAG 先检索再生成。'.repeat(10));
  await page.getByRole('button', {name: /用这篇文章定选题/}).click();
  await page.waitForURL(/\/p\/[0-9a-f-]{36}$/, {timeout: 20000});
  for (let i = 0; i < 20 && sent.length < 3; i++) await page.waitForTimeout(250);
  check((sent[2]?.text ?? '').includes('检索增强生成'), 'an article\'s text goes to the agent to be rewritten');
  await deleteCourse(page, new URL(page.url()).pathname.split('/').pop());
  await api(page, '/api/studio/basket/*/remove', {});
}
