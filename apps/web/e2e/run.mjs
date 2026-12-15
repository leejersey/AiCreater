// Browser checks of the running app (npm run workbench first). Logs in once, then runs every suite in order (or the
// ones named: node apps/web/e2e/run.mjs topic-first review). A suite that throws is reported and the next one runs.
// Exit code 1 when any check fails, a page error happens, or a paid request is sent.
import {chromium} from 'playwright-core';
import {mkdirSync, readdirSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {ACCOUNT, BASE, CHROME, MOCKED, PAID, SHOTS, recorder} from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const all = readdirSync(path.join(here, 'suites')).filter(f => f.endsWith('.mjs')).sort();
const wanted = process.argv.slice(2);
const suites = wanted.length ? all.filter(f => wanted.some(w => f.includes(w))) : all;
mkdirSync(SHOTS, {recursive: true});

const {results, check} = recorder();
const browser = await chromium.launch({executablePath: CHROME, headless: process.env.E2E_HEADED !== '1'});
const context = await browser.newContext({viewport: {width: 1440, height: 1000}});
const page = await context.newPage();
const errors = [], paid = [];
page.on('pageerror', e => errors.push(e.message));
page.on('request', r => {
  const where = new URL(r.url()).pathname;
  if (r.method() === 'POST' && PAID.test(where) && !MOCKED.some(m => m.test(where))) paid.push(where);
});
try {
  await page.goto(BASE + '/login');
  await page.getByLabel('用户名').fill(ACCOUNT.username);
  await page.getByLabel('密码', {exact: true}).fill(ACCOUNT.password);
  await page.getByRole('button', {name: '登录'}).click();
  await page.waitForURL(u => !u.pathname.startsWith('/login'), {timeout: 20000});
  for (const file of suites) {
    console.log(`\n== ${file}`);
    const {default: suite} = await import(path.join(here, 'suites', file));
    try { await suite({page, context, check, shot: name => page.screenshot({path: path.join(SHOTS, name + '.png')})}); }
    catch (e) { check(false, `${file} stopped: ${e.message.split('\n')[0]}`); await page.screenshot({path: path.join(SHOTS, file + '-error.png')}).catch(() => {}); }
    finally { await page.unrouteAll({behavior: 'ignoreErrors'}); await page.keyboard.press('Escape').catch(() => {}); }
  }
} finally {
  check(errors.length === 0, 'no page errors ' + errors.join(' | '));
  check(paid.length === 0, 'no paid requests ' + paid.join(' | '));
  await browser.close();
}
const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed (screenshots in ${SHOTS})`);
process.exitCode = failed ? 1 : 0;
