// 热点墙 details: paid search columns only on request, keyboard and click selection, details with README, the combined
// view, notes and my idea going along with a (mocked) background divergence, batches and starred cards.
import {BASE, api, insertFeed, mockSearchColumns} from '../lib.mjs';

export default async function ({page, check, shot}) {
  const older = insertFeed({cards: 3, prefix: '批次3的选题'}), newest = insertFeed({cards: 4, prefix: '批次4的选题', chapters: ['常见误区', '真相是什么', '怎么做才对']});
  await api(page, '/api/studio/basket/*/remove', {});
  // A paid search column without cache waits for the person.
  let loaded = false;
  await page.route(/\/api\/studio\/hot\?source=(x|youtube)/, r => {
    const url = new URL(r.request().url()), s = url.searchParams.get('source');
    if (s === 'x' && url.searchParams.get('load') !== 'true') return r.fulfill({json: {source: 'x', label: 'X', status: 'not_loaded', via: 'search', items: [], fetched_at: null, message: ''}});
    if (s === 'x') loaded = true;
    r.fulfill({json: {source: s, label: s === 'x' ? 'X' : 'YouTube', status: 'ok', via: 'search', message: '检索结果，不是实时热榜',
      items: Array.from({length: 4}, (_, i) => ({id: (s === 'x' ? 'a' : 'b') + String(i).padStart(15, '0'), source: s, title: `${s} 热点 ${i + 1}`, url: `https://example.com/${s}/${i}`, summary: '模拟', author: '@a', metrics: '', heat: 9 - i, published_at: '', via: 'search'})),
      fetched_at: new Date().toISOString()}});
  });
  await page.goto(BASE + '/studio'); await page.locator('.hot-github .hot-items li').first().waitFor({timeout: 40000});
  check(await page.locator('.hot-x .hot-paid').count() === 1 && !loaded, '1 a paid search column is not fetched on its own');
  await page.locator('.hot-x .hot-paid button').click(); await page.locator('.hot-x .hot-items li').first().waitFor();
  check(loaded, '1 「加载检索结果」 fetches it');
  check((await page.locator('.hot-x .hot-badge').first().innerText()) === '检索结果 · 按相关度', 'search columns say they are sorted by relevance');
  // click and keyboard selection; quiet actions
  const first = page.locator('.hot-github .hot-items li').first();
  check(await first.locator('.hot-actions').evaluate(e => getComputedStyle(e).opacity) === '0', 'actions stay hidden until hover');
  await first.locator('.hot-meta').click();
  const picked = await first.evaluate(el => new Promise(done => { const t0 = Date.now(); const tick = () => el.getAttribute('aria-checked') === 'true' ? done(true) : Date.now() - t0 > 5000 ? done(false) : setTimeout(tick, 100); tick(); }));
  check(picked, 'clicking a card puts it in the basket');
  const second = page.locator('.hot-github .hot-items li').nth(1);
  await second.focus(); await page.keyboard.press(' '); await page.waitForTimeout(500);
  check(await second.getAttribute('aria-checked') === 'true', '7 the keyboard can select a card (space)');
  // details with a README opening
  await first.hover(); await first.getByRole('button', {name: /详情/}).click();
  await first.locator('.hot-readme, .hot-detail .hint').first().waitFor({timeout: 20000});
  check(await first.locator('.hot-detail').count() === 1, 'details open');
  // combined view
  await page.getByRole('radio', {name: '综合'}).click();
  const tags = await page.locator('.hot-combined .hot-source-tag').evaluateAll(t => t.slice(0, 3).map(x => x.textContent));
  check(new Set(tags).size >= 2, 'the combined view interleaves platforms (' + tags.join('/') + ')');
  await page.getByRole('radio', {name: '分平台'}).click();
  // note + my idea go with a (mocked) background divergence
  await page.locator('.hot-note-link').first().click(); await page.locator('.hot-note input').fill('星数涨得快'); await page.locator('.hot-note button').click();
  await page.waitForTimeout(400);
  check((await page.locator('.hot-note-link').first().innerText()).includes('星数涨得快'), 'a basket note is saved');
  await page.getByLabel('我的想法（可选）').fill('讲给新手，做对比');
  let sent = null, polls = 0;
  const jobId = '11111111-2222-4333-8444-555555555555';
  await page.route('**/api/studio/ideas', r => { if (r.request().method() !== 'POST') return r.continue(); sent = r.request().postDataJSON();
    r.fulfill({status: 202, json: {id: jobId, state: 'queued', feed_id: null, error: null, request: {label: 'AI', count: 2}, created_at: new Date().toISOString()}}); });
  await page.route('**/api/studio/ideas/' + jobId, r => { polls++;
    r.fulfill({json: {id: jobId, state: polls < 2 ? 'running' : 'succeeded', feed_id: polls < 2 ? null : newest, error: null, request: {label: 'AI', count: 2}, created_at: new Date().toISOString()}}); });
  await page.getByRole('button', {name: /用这些发散/}).click(); await page.getByText(/在后台进行/).first().waitFor(); await page.locator('.btn-modal-confirm').click();
  await page.locator('.hot-job').first().waitFor();
  check((await page.locator('.hot-job').first().innerText()).includes('可以继续浏览'), 'divergence runs in the background');
  check(sent?.hint === '讲给新手，做对比', 'my idea is sent with the divergence');
  await page.getByText('新的选题卡已生成').waitFor({timeout: 15000}); await page.getByRole('button', {name: '查看 →'}).click(); await page.waitForTimeout(600);
  check(await page.getByLabel('选择一批选题卡').inputValue() === newest, 'the finished batch opens from the notice');
  // batches and starred cards
  await page.getByLabel('选择一批选题卡').selectOption(older); await page.waitForTimeout(500);
  check((await page.locator('.idea-cards .topic-card').first().innerText()).includes('批次3'), 'an earlier batch can be opened');
  await page.locator('.idea-cards .topic-star').first().click(); await page.waitForTimeout(500);
  await page.getByLabel('选择一批选题卡').selectOption('starred'); await page.locator('.starred-cards li').first().waitFor();
  check((await page.locator('.starred-cards li').first().innerText()).includes('批次3'), 'starred cards across batches');
  await shot('hot-wall');
  await api(page, '/api/studio/basket/*/remove', {});
  globalThis.__newestFeed = newest;
}
