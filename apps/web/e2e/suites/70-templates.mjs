// 模版与版式: the template library, picking a template into /studio, redirecting /courses/:id to /p/:id,
// and editing a chapter's layout & words inside the right-hand inspector. No paid calls.
import {BASE, api, deleteCourse} from '../lib.mjs';

export default async function ({page, check, shot}) {
  await page.goto(BASE + '/templates');
  await page.locator('.tpl-card').first().waitFor();
  const cards = await page.locator('.tpl-card').count();
  check(cards >= 12, `the library lists the built-in templates (${cards})`);
  const loaded = await page.waitForFunction(() => { const img = document.querySelector('.tpl-cover img'); return !!img && img.complete && img.naturalWidth > 0; }, null, {timeout: 10000}).then(() => true, () => false);
  check(loaded, 'template previews load');
  await page.getByRole('group', {name: '按类型筛选'}).getByRole('button', {name: '商业'}).click();
  check(await page.locator('.tpl-card').count() < cards, 'filtering by type narrows the list');
  await page.getByRole('group', {name: '按类型筛选'}).getByRole('button', {name: '全部'}).click();
  await shot('70-templates');
  await page.getByRole('tab', {name: '主题'}).click();
  await page.locator('.style-card img').first().waitFor({timeout: 10000});
  check(await page.locator('.style-card').count() >= 10 && await page.locator('.style-card').getByText('霓虹').count() > 0, 'the themes view shows every theme with a sample frame');
  await page.getByRole('tab', {name: '动效'}).click();
  await page.locator('.style-card video').first().waitFor({timeout: 10000});
  check(await page.locator('.style-card video').count() >= 13, 'the motion view shows a loop for every motion part');
  await page.getByRole('tab', {name: '模版'}).click();
  await page.locator('.tpl-card').first().waitFor();
  await page.getByRole('article', {name: '模版「三个误区」'}).getByRole('button', {name: '用这个模版'}).click();
  await page.waitForURL(/\/studio/);
  check(await page.getByText(/已选模版「三个误区」/).count() > 0, 'a picked template waits on the topic page');
  await page.getByRole('button', {name: '不用模版'}).click();

  // Legacy /courses/:id URL redirects cleanly to /p/:id, where chapter layouts can be edited in the inspector.
  const made = (await api(page, '/api/projects', {title: '版式检查', source_text: '很多人以为模型越大越好。其实关键是循环。今天讲三个误区。', template_id: 'three-myths'})).body;
  try {
    await page.goto(BASE + '/courses/' + made.id);
    await page.waitForURL(new RegExp(`/p/${made.id}$`), {timeout: 15000});
    check(true, 'legacy /courses/:id route redirects to /p/:id');
    await page.locator('.ed-inspector').getByRole('button', {name: /选版式|改版式/}).click();
    await page.locator('.lp-editor select').first().selectOption('quote');
    await page.locator('.lp-editor').getByLabel(/^金句/).fill('循环比模型重要');
    await page.locator('.lp-editor').getByRole('button', {name: '保存'}).click();
    await page.locator('.ed-inspector').getByText(/「金句」/).waitFor({timeout: 10000});
    // The label can show before the save has returned: wait for the saved plan itself.
    let plan;
    for (let i = 0; i < 40; i++) {
      plan = (await api(page, '/api/projects/' + made.id + '/visual/layouts')).body;
      if (plan.chapters[0]?.layout === 'quote') break;
      await page.waitForTimeout(250);
    }
    check(plan.chapters[0].layout === 'quote' && plan.chapters[0].content.quote === '循环比模型重要', 'a chapter\'s layout and words are saved from the studio inspector');
    await page.locator('.ed-inspector').getByRole('button', {name: '改版式'}).click();
    await page.locator('.lp-editor').getByLabel(/^金句/).fill('字'.repeat(50));
    check(await page.locator('.lf-problem').getByText(/最多 44 个字/).count() > 0 && await page.locator('.lp-editor').getByRole('button', {name: '保存'}).isDisabled(), 'too long words are caught before saving');
  } finally { await deleteCourse(page, made.id); }
}
