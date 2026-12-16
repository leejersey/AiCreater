// 复刻爆款: upload a reference video on the templates page, the project opens on 参考对比 with Codex asked to recreate
// it (mocked: no real Codex run); the agent's tools are played through the API (draft theme, a checked still, the
// comparison, the proposal); the person saves to the shared library and the theme and template show up. No paid calls.
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {BASE, ROOT, api, deleteCourse, mockAgent} from '../lib.mjs';

export default async function ({page, check, shot}) {
  const sent = await mockAgent(page);
  const dir = mkdtempSync(path.join(tmpdir(), 'recreate-e2e-'));
  const video = path.join(dir, 'viral.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-filter_complex',
    'color=c=red:s=640x360:d=2[a];color=c=blue:s=640x360:d=2[b];color=c=green:s=640x360:d=2[c];[a][b][c]concat=n=3:v=1:a=0', '-pix_fmt', 'yuv420p', video]);
  page.on('dialog', d => d.accept());
  await page.goto(BASE + '/templates');
  await page.getByRole('button', {name: '复刻爆款'}).click();
  await page.locator('.recreate-file input[type=file]').setInputFiles(video);
  await page.getByRole('button', {name: '开始复刻'}).click();
  await page.waitForURL(/\/p\/[0-9a-f-]{36}$/, {timeout: 60000});
  const pid = new URL(page.url()).pathname.split('/').pop();
  let themeId, templateId;
  try {
    await page.getByRole('tab', {name: '参考对比', selected: true}).waitFor({timeout: 15000});
    await page.locator('.recreation-sheet').waitFor({timeout: 15000});
    check(true, 'a recreation opens on 参考对比 with the reference cut into shots');
    for (let i = 0; i < 30 && !sent.length; i++) await page.waitForTimeout(300);
    check(sent[0]?.text?.includes('recreate.md'), 'Codex is asked to recreate the reference');
    const state = (await api(page, `/api/projects/${pid}/recreation`)).body;
    check(state.reference.shots.length >= 3, `the reference is cut at its picture changes (${state.reference.shots.length} shots)`);
    // The agent's work, played through the API.
    const neon = JSON.parse(readFileSync(path.join(ROOT, 'packages/scene-themes/themes/neon.json'), 'utf8'));
    check((await api(page, `/api/projects/${pid}/recreation/theme`, {theme: neon})).status === 200, 'the draft theme passes the renderer\'s rules');
    const work = path.join(ROOT, 'output/agent', pid);
    mkdirSync(path.join(work, 'checks/chapter-1-e2e00000'), {recursive: true}); mkdirSync(path.join(work, 'scenes'), {recursive: true});
    for (const f of [10, 50, 90]) execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=purple:s=480x270:d=1', '-frames:v', '1', path.join(work, `checks/chapter-1-e2e00000/frame-${String(f).padStart(4, '0')}.png`)]);
    writeFileSync(path.join(work, 'scenes/chapter-1.tsx'), 'export default function Scene(){return null;}');
    check((await api(page, `/api/projects/${pid}/recreation/compare`, {chapter: 1, shot: 2})).status === 200, 'a chapter is compared with a reference shot');
    const proposed = await api(page, `/api/projects/${pid}/recreation/propose`, {name: '霓虹快剪', theme_name: '霓虹快剪', summary: 'AI 话题', sample_chapters: [1],
      style_summary: '深紫光斑，玻璃卡片。', layouts: [['title-card'], ['big-number'], ['checklist']],
      formula: {name: '霓虹快剪', fits: 'AI 话题', hook_pattern: '大字冲击', rhythm: '快', ending: '清单', variations: '换数字', visual_rules: ['玻璃卡片', '光斑'], avoid: ['长段文字'],
        steps: [{role: '钩子', seconds: 5, does: '大字', technique: '冲击'}, {role: '证据', seconds: 8, does: '数字', technique: '滚动'}, {role: '总结', seconds: 6, does: '清单', technique: '逐条'}]}});
    check(proposed.status === 200, 'the agent proposes what to keep');
    await page.getByRole('button', {name: '存进风格库'}).waitFor({timeout: 15000});
    await page.locator('.recreation-compares img').first().waitFor({timeout: 15000});
    await shot('90-recreate');
    await page.getByRole('button', {name: '存进风格库'}).click();
    await page.getByText('已存进风格库').first().waitFor({timeout: 15000});
    const saved = (await api(page, `/api/projects/${pid}/recreation`)).body.recreation;
    themeId = saved.theme_id; templateId = saved.template_id;
    check(saved.status === 'saved' && /^lib-/.test(themeId), 'the person saves it to the library');
    await page.goto(BASE + '/templates');
    await page.locator('.tpl-card', {hasText: '霓虹快剪'}).first().waitFor({timeout: 15000});
    check(await page.locator('.tpl-card', {hasText: '霓虹快剪'}).getByText(/复刻 · 1 个镜头样例/).count() > 0, 'the template is in the library with its scene example');
    await page.getByRole('tab', {name: '主题'}).click();
    await page.locator('.style-card', {hasText: '霓虹快剪'}).waitFor({timeout: 15000});
    check(await page.locator('.style-card', {hasText: '霓虹快剪'}).getByText(/风格库/).count() > 0, 'the theme is in the library for every video');
  } finally {
    if (templateId) await api(page, `/api/templates/${templateId}/delete`, {});
    if (themeId) await api(page, `/api/themes/${themeId}/delete`, {});
    await deleteCourse(page, pid);
  }
}
