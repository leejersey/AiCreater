// 选题 → 文稿 → 视频: the entry, the hot wall columns, the basket, a batch of cards, choosing a topic, the course it
// starts, and the quick ways in (typed-in topic, an article).
import {BASE, api, deleteCourse, insertFeed, mockSearchColumns} from '../lib.mjs';

export default async function ({page, check, shot}) {
  const feedId = insertFeed({prefix: '选题'});
  await mockSearchColumns(page);
  await api(page, '/api/studio/basket/*/remove', {});
  await page.goto(BASE + '/');
  await page.getByRole('link', {name: '开始选题'}).click();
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
  // a batch → 定下这个选题 → 文稿 → 视频
  await page.getByLabel('选择一批选题卡').selectOption(feedId); await page.waitForTimeout(500);
  await page.locator('.idea-cards .topic-card').first().getByRole('button', {name: /定下这个选题/}).click();
  await page.waitForURL(/\/courses\/new\?topic=/); await page.locator('.topic-bar').waitFor();
  check((await page.locator('.topic-bar').innerText()).includes('选题：选题1'), 'the manuscript page shows the chosen topic');
  check((await page.locator('.flow-bar li[data-state=current]').innerText()).includes('文稿'), 'flow bar marks 文稿');
  check(await page.getByText(/已带入资料 · 1 条事实/).count() === 1, "the card's evidence came along");
  await page.locator('textarea[required]').fill('## [s1] 开场\n\n### 口播\n先讲问题。再讲办法。\n\n### 画面素材\n问题卡片\n\n### 画面意图\n说到问题时出现卡片。');
  await page.getByRole('button', {name: /创建视频（免费）/}).first().click();
  await page.waitForURL(/\/courses\/[0-9a-f-]{36}$/);
  const course = new URL(page.url()).pathname.split('/').pop();
  await page.locator('.course-steps').waitFor();
  check((await page.locator('.course-steps li').first().innerText()).includes('选题'), 'the workbench steps start with 选题');
  await deleteCourse(page, course);
  // no topic → back to choosing; the quick ways in
  await page.goto(BASE + '/courses/new'); await page.waitForURL(/\/studio/, {timeout: 15000});
  check(true, 'the manuscript page without a topic goes back to 选题');
  await page.getByRole('button', {name: '我已经有选题'}).click();
  await page.getByLabel('选题 *').fill('自己想的：MCP 到底解决了什么');
  await page.getByRole('button', {name: '定下这个选题 →'}).last().click();
  await page.waitForURL(/\/courses\/new\?topic=/); await page.locator('.topic-bar').waitFor();
  check((await page.locator('.topic-bar').innerText()).includes('自己的选题'), 'a typed-in topic is recorded and opened');
  await page.goto(BASE + '/studio'); await page.getByRole('button', {name: '从文章开始'}).click();
  await page.getByLabel(/文章正文/).fill('这是一篇关于检索增强生成的笔记。\n' + 'RAG 先检索再生成。'.repeat(10));
  await page.getByRole('button', {name: /用这篇文章定选题/}).click();
  await page.waitForURL(/\/courses\/new\?topic=/); await page.locator('.topic-bar').waitFor();
  await page.getByRole('button', {name: '按文章生成文稿'}).click(); await page.waitForTimeout(400);
  check(await page.locator('textarea').evaluateAll(ts => ts.some(t => t.value.includes('检索增强生成'))), 'the article is filled into the conversion dialog');
  await page.keyboard.press('Escape');
  await api(page, '/api/studio/basket/*/remove', {});
}
