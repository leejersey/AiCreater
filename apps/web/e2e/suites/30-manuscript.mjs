// 文稿页: a draft per topic, the card's 讲法 already chosen, a carried formula, tools by stage, the pre-review marked on
// the storyboard, citation chips, undoable clearing.
import {BASE, api, insertFeed} from '../lib.mjs';

const STORYBOARD = '## [s1] 先问一个问题\n\n### 口播\n研究显示 70% 的人抬头看天，你想想，同一份文档、同一个模型、同一个问题，只是把切块方式换一下，检索结果就能换一批完全不同的内容。\n\n### 画面素材\n大字问题\n\n### 画面意图\n出现。\n\n## [s2] 白光其实是一把彩虹\n\n### 口播\n白光里混着七种颜色。\n\n### 画面素材\n三棱镜\n\n### 画面意图\n展开。';

export default async function ({page, check, shot}) {
  const feed = insertFeed({cards: 3, prefix: '文稿测试选题', chapters: ['常见误区', '真相是什么', '怎么做才对']});
  const pick = async index => (await api(page, '/api/studio/chosen', {origin: 'card', feed_id: feed, index})).body;
  // a carried formula goes with the next chosen topic
  const confirmed = (await api(page, '/api/studio/breakdowns')).body.formulas.find(f => f.confirmed)?.formula;
  if (confirmed) await api(page, '/api/studio/formula/carry', {formula: confirmed});
  await page.goto(BASE + '/studio'); await page.getByLabel('选择一批选题卡').selectOption(feed); await page.waitForTimeout(500);
  if (confirmed) check((await page.locator('.idea-cards .idea-use').first().innerText()).includes('+ 公式'), 'a carried formula shows on 定下');
  await page.locator('.idea-cards .idea-use').first().click(); await page.waitForURL(/\/courses\/new\?topic=/);
  const topicA = new URL(page.url()).searchParams.get('topic');
  await page.locator('.ideation .idea-card.chosen').waitFor();
  check(await page.getByRole('button', {name: '想几种讲法'}).count() === 0, "the card's 讲法 is already chosen: no second round");
  check((await page.locator('.ideation .idea-card.chosen').innerText()).includes('常见误区 / 真相是什么 / 怎么做才对') && await page.getByRole('button', {name: '生成大纲'}).count() === 1, 'its chapters are there; next is the outline');
  if (confirmed) check((await api(page, '/api/studio/formula/carry')).body.formula === null, 'the chosen topic took the formula');
  // tools by stage, then a draft per topic
  check(await page.getByText('📦 发布套件').count() === 0, 'no publish kit before there is a video');
  await page.locator('textarea[required]').fill(STORYBOARD); await page.waitForTimeout(700);
  check(await page.locator('.tool-group-label').allInnerTexts().then(t => t.join('|') === '改写|检查'), 'with a storyboard: tools in two groups');
  const topicB = (await pick(1)).id;
  await page.goto(BASE + '/courses/new?topic=' + topicB); await page.locator('.topic-bar').waitFor(); await page.waitForTimeout(800);
  check((await page.locator('textarea[required]').inputValue()) === '', "another topic starts its own draft");
  await page.goto(BASE + '/courses/new?topic=' + topicA); await page.locator('.topic-bar').waitFor(); await page.waitForTimeout(800);
  check((await page.locator('textarea[required]').inputValue()).includes('研究显示 70%'), "2 the first topic's draft is still there");
  // pre-review on the storyboard, citation chips, undoable clearing
  check(await page.locator('.evidence-pack').count() === 1, 'the evidence pack is shown');
  await page.getByRole('button', {name: /内容审核（免费）/}).click(); await page.locator('.review-report').waitFor();
  const jump = page.locator('.review-items button.review-section').first();
  check(await jump.count() === 1, 'review items link to their section');
  await jump.click(); await page.waitForTimeout(600);
  check(await page.locator('.sb-card.sb-flash').count() === 1, 'the jump opens the card view at that section');
  check(await page.locator('#sb-s1 .sb-claims .review-tag').count() >= 1, 'claims are marked on the section');
  const chip = page.locator('#sb-s2 .sb-cite-chip').first(); await chip.click();
  check((await page.locator('#sb-s2 textarea').nth(1).inputValue()).includes('依据：[E1]'), 'a citation chip writes 依据：[E1]');
  await chip.click();
  await page.locator('.research-trigger.active').first().getByRole('button', {name: '清除'}).click();
  await page.getByRole('button', {name: '撤销'}).last().click(); await page.waitForTimeout(300);
  check(await page.locator('.evidence-pack').count() === 1, 'clearing the evidence can be undone');
  check((await page.locator('label').filter({hasText: '视频标题'}).count()) === 1 && await page.getByRole('button', {name: /创建视频（免费）/}).count() >= 1, '4 one vocabulary: 视频标题 / 创建视频');
  await page.locator('.flow-bar button', {hasText: '选题'}).click(); await page.waitForURL(/\/studio\?tab=mine/);
  check(true, '6 the done step 选题 can be clicked back to');
  await shot('manuscript');
}
