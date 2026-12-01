// 工作台: the topic step shows the topic, the review's suggestions can be taken or set aside, the steps lead to work.
import {BASE, api, deleteCourse} from '../lib.mjs';

export default async function ({page, check, shot}) {
  const topic = (await api(page, '/api/studio/chosen', {origin: 'manual', title: '工作台测试选题', notes: '给开发者讲清切块'})).body;
  const text = '你想想，同一份文档、同一个模型、同一个问题，只是把切块方式换一下，检索结果就能换一批完全不同的内容。\n\n这款产品是最好的选择，左边按固定长度硬切，不管句子有没有说完，到点就下刀，句子被拦腰截断。';
  const course = (await api(page, '/api/projects', {title: '审核采纳测试', source_text: text, review: true, topic_id: topic.id})).body;
  try {
    await page.goto(BASE + '/courses/' + course.id); await page.locator('.course-steps').waitFor();
    await page.locator('.course-steps button', {hasText: '选题'}).click();
    await page.getByText('这个视频的选题').waitFor();
    check((await page.locator('.topic-info').innerText()).includes('给开发者讲清切块'), '3 the 选题 step shows the topic');
    await page.getByRole('button', {name: '关闭', exact: true}).click();
    await page.locator('.review-button').click();
    await page.getByRole('button', {name: /运行审核/}).click(); await page.locator('.review-items').waitFor();
    check(await page.getByText(/提醒和建议不挡配音/).count() === 1, 'the review explains reminders');
    const ad = () => page.locator('.review-item').filter({hasText: '广告法'}).first();
    await ad().getByRole('button', {name: '忽略'}).click(); await page.waitForTimeout(600);
    check((await ad().innerText()).includes('已忽略'), 'a reminder can be set aside');
    await ad().getByRole('button', {name: '恢复'}).click(); await page.waitForTimeout(600);
    check(!(await ad().innerText()).includes('已忽略'), 'and brought back');
    await page.locator('.review-item').filter({hasText: '长句'}).first().getByRole('button', {name: '拆成短句'}).click(); await page.waitForTimeout(800);
    const value = await page.getByLabel('本章口播').inputValue();
    check(value.split(/[。！？\n]/).every(s => s.trim().length <= 38), 'taking it breaks the long sentences in the editor');
    check(await page.getByRole('button', {name: '保存口播'}).isEnabled(), 'the change waits for 保存口播');
    await page.getByRole('button', {name: '保存口播'}).click();
    const ok = page.locator('.btn-modal-confirm'); if (await ok.count()) await ok.click();
    await page.waitForTimeout(1200);
    check(!(await page.getByText(/已在逗号处把长句断开/).count()), 'saving does not re-apply it');
    check((await page.getByRole('button', {name: /视频设置/}).count()) === 1, '4 the workbench says 视频设置');
    await shot('workbench');
  } finally { await deleteCourse(page, course.id); await api(page, '/api/studio/chosen/' + topic.id + '/delete', {}); }
}
