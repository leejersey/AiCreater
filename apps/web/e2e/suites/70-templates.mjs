// 模版与版式: the template library, a template carried to a topic's manuscript, and the workbench's layout plan
// (filled by a mocked model call, then one chapter changed by hand). No paid calls.
import {BASE, api, deleteCourse, mockPaid} from '../lib.mjs';

export default async function ({page, check, shot}) {
  await page.goto(BASE + '/templates');
  await page.locator('.tpl-card').first().waitFor();
  const cards = await page.locator('.tpl-card').count();
  check(cards >= 12, `the library lists the built-in templates (${cards})`);
  // The first cover may still be downloading: wait for it rather than reading it at once.
  const loaded = await page.waitForFunction(() => { const img = document.querySelector('.tpl-cover img'); return !!img && img.complete && img.naturalWidth > 0; }, null, {timeout: 10000}).then(() => true, () => false);
  check(loaded, 'template previews load');
  await page.getByRole('group', {name: '按类型筛选'}).getByRole('button', {name: '商业'}).click();
  check(await page.locator('.tpl-card').count() < cards, 'filtering by type narrows the list');
  await page.getByRole('group', {name: '按类型筛选'}).getByRole('button', {name: '全部'}).click();
  await shot('70-templates');
  await page.getByRole('article', {name: '模版「三个误区」'}).getByRole('button', {name: '用这个模版'}).click();
  await page.waitForURL(/\/studio/);
  check(await page.getByText(/已选模版「三个误区」/).count() > 0, 'a picked template waits on the topic page');

  // The next topic's manuscript applies it: structure as the formula, and the bar to change it.
  const topic = (await api(page, '/api/studio/chosen', {origin: 'manual', title: '模版检查选题', notes: ''})).body;
  await page.goto(BASE + '/courses/new?topic=' + topic.id);
  await page.locator('.template-bar').getByText('三个误区').waitFor({timeout: 15000});
  check(true, 'the manuscript takes the picked template');
  await page.locator('.template-bar').getByRole('button', {name: '换一个'}).click();
  await page.getByRole('article', {name: '模版「A 还是 B」'}).getByRole('button', {name: '用这个'}).click();
  await page.locator('.template-bar').getByText('A 还是 B').waitFor();
  check(true, 'the template can be changed from the manuscript page');
  await page.locator('.template-bar').getByRole('button', {name: '不用模版'}).click();
  await page.locator('.template-bar').getByRole('button', {name: '选模版'}).waitFor();
  check(true, 'the template can be dropped');
  await api(page, '/api/studio/chosen/' + topic.id + '/delete', {});

  // A video made from a template: the layout plan, a mocked fill, and one chapter changed by hand.
  const made = (await api(page, '/api/projects', {title: '版式检查', source_text: '很多人以为模型越大越好。其实关键是循环。今天讲三个误区。', template_id: 'three-myths'})).body;
  try {
    await page.goto(BASE + '/courses/' + made.id);
    await page.getByRole('button', {name: /^画面版式/}).click();
    await page.getByText('模版「三个误区」').first().waitFor();
    check(await page.getByText(/钩子 → 冲突 → 证据 → 总结 → 行动引导/).count() > 0, 'the plan shows the template steps');
    const scene = made.scenes[0].id;
    await mockPaid(page, /\/visual\/layouts\/fill$/, r => r.fulfill({json: {template: null, filled_at: new Date().toISOString(), layouts: [],
      chapters: [{scene_id: scene, layout: 'question', content: {question: '模型越大越好吗？', answers: ['是', '不一定']}, stale: false}]}}));
    // The mocked answer has no catalog: keep the page's own by refetching the plan after the fill.
    await page.getByRole('button', {name: /按版式填写全部章节/}).click();
    await page.locator('.btn-modal-confirm').click();
    await page.getByText('模型越大越好吗？').first().waitFor();
    check(true, 'filling the plan (mocked model call) shows each chapter\'s words');
    await page.unroute(/\/visual\/layouts\/fill$/);
    await page.keyboard.press('Escape');
    await page.reload();
    await page.getByRole('button', {name: /^画面版式/}).click();
    await page.locator('.lp-item').first().getByRole('button', {name: '选版式'}).click();
    await page.locator('.lp-editor select').first().selectOption('quote');
    await page.locator('.lp-editor').getByLabel(/^金句/).fill('循环比模型重要');
    await page.locator('.lp-editor').getByRole('button', {name: '保存'}).click();
    await page.locator('.lp-summary').getByText('循环比模型重要').waitFor();
    const plan = (await api(page, '/api/projects/' + made.id + '/visual/layouts')).body;
    check(plan.chapters[0].layout === 'quote' && plan.chapters[0].content.quote === '循环比模型重要', 'a chapter\'s layout and words are saved by hand');
    await shot('70-layout-plan');
    await page.locator('.lp-item').first().getByRole('button', {name: '修改'}).click();
    await page.locator('.lp-editor').getByLabel(/^金句/).fill('字'.repeat(50));
    check(await page.locator('.lf-problem').getByText(/最多 44 个字/).count() > 0 && await page.locator('.lp-editor').getByRole('button', {name: '保存'}).isDisabled(), 'too long words are caught before saving');
    await page.keyboard.press('Escape');
    await page.getByRole('button', {name: '选版式'}).or(page.getByRole('button', {name: '修改版式'})).first().waitFor();
    check(await page.locator('.vw-layout-box').getByText(/「金句」/).count() > 0, 'the chapter shows its layout above the video');
  } finally { await deleteCourse(page, made.id); }
}
