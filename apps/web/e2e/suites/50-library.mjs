// 对标拆解 and 我的选题: undoable deletion, search, archive and delete.
import {BASE, api} from '../lib.mjs';

export default async function ({page, check}) {
  const deletes = [];
  page.on('request', r => { if (r.method() === 'POST' && /\/delete$/.test(new URL(r.url()).pathname) && /breakdowns/.test(r.url())) deletes.push(r.url()); });
  await page.goto(BASE + '/studio?tab=breakdowns');
  if (await page.locator('.bd-item').first().waitFor({timeout: 15000}).then(() => true, () => false)) {
    const before = await page.locator('.bd-item').count();
    await page.locator('.bd-item').last().getByRole('button', {name: '删除'}).click();
    check(await page.locator('.bd-item').count() === before - 1, 'a deleted breakdown disappears at once');
    await page.getByRole('button', {name: '撤销'}).click();
    check(await page.locator('.bd-item').count() === before, 'and comes back with 撤销');
    await page.waitForTimeout(6500); check(deletes.length === 0, 'nothing was deleted after 撤销');
  } else check(true, 'no breakdowns to try deleting (skipped)');
  const t = (await api(page, '/api/studio/chosen', {origin: 'manual', title: '归档测试选题甲'})).body;
  await page.goto(BASE + '/studio?tab=mine'); await page.locator('.my-topics-panel').waitFor();
  await page.getByLabel('搜索我的选题').fill('归档测试选题甲'); await page.keyboard.press('Enter');
  // The filtered list arrives with the next fetch: wait for it rather than a fixed time.
  const found = await page.waitForFunction(() => document.querySelectorAll('.my-topics li').length === 1, null, {timeout: 8000}).then(() => true, () => false);
  check(found, 'search finds the topic');
  await page.locator('.my-topics li').first().getByRole('button', {name: '归档'}).click(); await page.waitForTimeout(600);
  check(await page.locator('.my-topics li').count() === 0, 'an archived topic leaves the list');
  await page.getByLabel(/看已归档/).check(); await page.locator('.my-topics li').first().waitFor();
  await page.locator('.my-topics li').first().getByRole('button', {name: '恢复'}).click(); await page.waitForTimeout(600);
  await page.getByLabel(/看已归档/).uncheck(); await page.waitForTimeout(600);
  await page.locator('.my-topics li').first().getByRole('button', {name: '删除'}).click(); await page.locator('.btn-modal-confirm').click(); await page.waitForTimeout(600);
  check((await api(page, '/api/studio/chosen/' + t.id)).status === 404, 'restore, then delete');
}
