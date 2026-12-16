// Run with playwright-core on NODE_PATH and CHROME_BIN pointing at Chrome.
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const GZ = require('../source/utils/engine');
const url = pathToFileURL(path.resolve(__dirname, '../index.html')).href;
const errors = [];
let browser;
async function page(seed, reduced = true) {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  p.setDefaultTimeout(3500);
  p.on('dialog', d => d.accept());
  p.on('pageerror', e => { console.error(e); errors.push(e.message); });
  if (seed) await p.addInitScript(s => localStorage.setItem('training_db_v1', s), seed);
  await p.goto(url);
  await p.waitForSelector('#body > *');
  return p;
}
const act = (p, name, v = '') => p.locator(`#body [data-act="${name}"]${v ? `[data-v="${v}"]` : ''}`).first().click();
async function answer(p, ...values) {
  for (const v of values) await act(p, 'pick-answer', v);
}
const state = (p, key = 'training_db_v1') => p.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
const content = p => p.locator('#body').innerText();
const shot = (p, name) => process.env.SHOTS && p.screenshot({
  path: path.join(process.env.SHOTS, 'first_' + name + '.png'), animations: 'disabled'
});
async function browse(p, id) {
  await act(p, 'pick-list');
  await p.locator(`#body [data-act=browse][data-id="${id}"]`).click();
  await act(p, 'pick-start');
}
async function main() {
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/local/bin/google-chrome', args: ['--no-sandbox'] });
  const p = await page(null, false);
  await shot(p, 'goals');
  assert.deepEqual((await state(p)).programs, []);
  await act(p, 'pick-goal', 'muscle');
  await act(p, 'pick-tab', '1');
  await act(p, 'pick-goal', 'hips');
  await act(p, 'pick-swap');
  await act(p, 'pick-swap');
  assert.match(await content(p), /主目标 · 增肌/);
  await act(p, 'pick-next');
  await answer(p, '健身房', '哑铃', '3', '30', '零基础');
  await act(p, 'pick-match');
  await p.waitForSelector('.pk-hello');
  await act(p, 'pick-skip');
  assert.match(await content(p), /固定器械全身入门/);
  assert.match(await content(p), /最多能练 3 次，先安排 2 次/);
  assert.doesNotMatch(await content(p), /兼顾臀腿/);
  await shot(p, 'recommendation');
  await act(p, 'pick-week');
  assert.equal(await p.locator('.pk-day').count(), 2);
  assert.match(await content(p), /下拉与推肩/);
  assert.match(await content(p), /组间休息 105 秒/);
  await act(p, 'pick-back');
  await act(p, 'pick-another');
  assert.match(await content(p), /一对哑铃练全身/);
  assert.deepEqual((await state(p)).programs, []);
  await act(p, 'pick-back');
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await act(p, 'pick-match');
  await p.evaluate(() => { window.__SEVEN_FAIL_DB = true; });
  await act(p, 'pick-start');
  assert.deepEqual((await state(p)).programs, []);
  assert.ok(await p.locator('.pk-result').count());
  await p.evaluate(() => { window.__SEVEN_FAIL_DB = false; });
  await act(p, 'pick-start');
  const db = await state(p);
  assert.deepEqual(db.programs.map(c => c.template), ['machine_two']);
  assert.ok(!db.params.shareProfile?.gender);
  assert.match(await content(p), /腿举/);
  assert.equal(await p.inputValue('[data-act=logw]'), '2.5');
  await p.selectOption('#body [data-act=logreps]', '8');
  await act(p, 'logsave');
  assert.ok((await state(p, 'training_first_session_v1')).firstLogAt);
  await p.reload();
  await p.waitForSelector('#body > *');
  assert.match(await content(p), /腿举/);
  assert.equal((await state(p)).programs.length, 1);
  assert.ok(await state(p, 'training_open_v1'));
  for (let group = 1; group < 12; group++) {
    if (await p.locator('[data-act=lognext]').count()) await act(p, 'lognext');
    if (await p.locator('[data-act=logrestskip]').count()) await act(p, 'logrestskip');
    await p.selectOption('#body [data-act=logreps]', '10');
    await act(p, 'logsave');
  }
  await p.waitForSelector('.fin-hero');
  assert.match(await p.locator('.fin-hero').innerText(), /下一练 · 下拉与推肩/);
  assert.match(await p.locator('.fin-hero').innerText(), /下次练腿举/);
  await shot(p, 'saved');
  assert.equal((await state(p, 'training_first_session_v1')).source, 'recommendation');
  assert.equal((await state(p, 'training_first_session_v1')).saves.length, 1);
  await act(p, 'closeResult');
  assert.match(await content(p), /下拉与推肩/);
  await p.reload();
  await p.waitForSelector('.muse-page');
  assert.match(await content(p), /下拉与推肩/);
  assert.equal((await state(p)).records.length, 1);
  await p.close();

  const home = await page();
  await act(home, 'pick-goal', 'muscle');
  await act(home, 'pick-tab', '1');
  await act(home, 'pick-goal', 'hips');
  await act(home, 'pick-next');
  await answer(home, '健身房', '杠铃', '在家', 'other');
  assert.match(await content(home), /目前的居家计划/);
  await answer(home, 'fixed', '2', '20', '零基础');
  await act(home, 'pick-match');
  assert.match(await content(home), /25 分钟/);
  await act(home, 'pick-adjust', 'minutes');
  assert.match(await content(home), /一对哑铃练全身/);
  assert.equal(await home.locator('[data-act=pick-another]').count(), 0);
  await act(home, 'pick-back');
  await act(home, 'pick-back');
  await act(home, 'pick-swap');
  await act(home, 'pick-next');
  await act(home, 'pick-match');
  assert.match(await content(home), /不是臀腿专项/);
  assert.equal(await home.locator('[data-act=pick-start]').count(), 0);
  await act(home, 'pick-related');
  assert.match(await content(home), /不自动加重/);
  await act(home, 'pick-week');
  await act(home, 'pick-start');
  assert.match(await content(home), /高脚杯深蹲/);
  assert.equal((await state(home)).days[0].slots[0].scheme.step, 0);
  assert.equal((await state(home, 'training_first_session_v1')).source, 'related');
  await home.close();

  const skipped = await page();
  await browse(skipped, 'machine_two');
  for (let i = 0; i < 4; i++) {
    if (i) {
      const item = skipped.locator('#body .qm-item:not(.is-skip)').first();
      const open = item.locator('[data-act=qmopen]');
      if (!await open.isVisible()) await item.locator('.qm-row').click();
      await open.click();
    }
    await act(skipped, 'logmore');
    await act(skipped, 'skip');
  }
  assert.equal((await state(skipped)).records.length, 0);
  assert.equal((await state(skipped, 'training_first_session_v1')).saves.length, 0);
  assert.match(await content(skipped), /至少记下一组/);
  await skipped.close();

  const bar = await page();
  await act(bar, 'pick-goal', 'strength');
  await act(bar, 'pick-next');
  await answer(bar, '健身房', '哑铃', '杠铃', '单杠', '4', '60', '零基础');
  assert.equal(await bar.locator('[data-question=barbell]').count(), 0);
  await act(bar, 'pick-match');
  assert.match(await content(bar), /固定器械全身入门/);
  await act(bar, 'pick-back');
  await answer(bar, '有经验', 'no');
  await act(bar, 'pick-match');
  assert.doesNotMatch(await content(bar), /GZCLP|StrongLifts/);
  await act(bar, 'pick-back');
  await answer(bar, 'yes');
  await act(bar, 'pick-match');
  assert.match(await content(bar), /GZCLP/);
  await act(bar, 'pick-back');
  await answer(bar, '3');
  await act(bar, 'pick-match');
  assert.match(await content(bar), /StrongLifts/);
  await act(bar, 'pick-back');
  await answer(bar, '在家', '健身房');
  assert.equal(await bar.locator('[data-question=barbell]').count(), 0);
  assert.equal(await bar.locator('[data-v=杠铃]').getAttribute('aria-pressed'), 'false');
  await bar.close();

  const lib = await page();
  await act(lib, 'pick-list');
  assert.equal(await lib.locator('#body [data-act=browse]').count(), GZ.templateCatalog().length);
  assert.equal(await lib.locator('#body [data-act=browse]').first().getAttribute('data-id'), 'machine_two');
  await lib.fill('#body input[type=search]', '哑铃');
  await act(lib, 'pick-filters');
  await act(lib, 'pick-field', '4');
  await act(lib, 'pick-filter', '2');
  await act(lib, 'pick-apply');
  assert.ok(await lib.locator('#body [data-id=db_two]').count());
  assert.equal(await lib.locator('#body [data-id=db_strength]').count(), 0);
  await shot(lib, 'library');
  await lib.reload();
  await lib.waitForSelector('.pk-goals');
  assert.deepEqual((await state(lib)).programs, []);
  await act(lib, 'pick-unsure');
  await answer(lib, '健身房', '1', '30', '零基础');
  await act(lib, 'pick-match');
  assert.match(await content(lib), /暂时没有完全匹配/);
  await act(lib, 'pick-back');
  await act(lib, 'pick-unsure-days');
  await act(lib, 'pick-match');
  assert.match(await content(lib), /每次约 30 分钟/);
  assert.deepEqual((await state(lib)).programs, []);
  await lib.close();

  const legacy = GZ.emptyProfile();
  GZ.startProgram(legacy, require('./legacy-program')('hybrid4'));
  GZ.saveRecord(legacy, { day: 'HU', entries: { HU1: { sets: [8, 8, 8], w: 25 } } });
  const walk = await page(JSON.stringify(legacy));
  await walk.locator('.tb-item[data-tab=plan]').click();
  await act(walk, 'openlib');
  await walk.locator('#body [data-act=browse][data-id=hybrid4]').click();
  assert.equal(await walk.locator('[data-act=starttpl]').count(), 0);
  await act(walk, 'pausecur');
  await walk.locator('.tb-item[data-tab=train]').click();
  assert.match(await content(walk), /探索其他计划/);
  await act(walk, 'resumetpl');
  assert.equal((await state(walk)).records.length, 1);
  assert.match(await content(walk), /跑步机坡走/);
  await act(walk, 'qmopen');
  assert.equal(await walk.locator('[data-act=logw]').count(), 0);
  await walk.selectOption('#body [data-act=logreps]', '7');
  await act(walk, 'logsave');
  await walk.waitForSelector('.fin-hero');
  assert.match(await walk.locator('.fin-hero').innerText(), /7\s*分钟/);
  assert.equal((await state(walk)).records.length, 2);
  await walk.close();

  const weights = await page();
  await browse(weights, 'db_two');
  assert.equal((await state(weights, 'training_first_session_v1')).source, 'library');
  assert.equal(await weights.inputValue('[data-act=logw]'), '1');
  await weights.fill('[data-act=logw]', '4');
  await act(weights, 'logback');
  assert.equal((await state(weights)).days[0].slots[0].adjusts[0].weight, 4);
  await weights.locator('.tb-item[data-tab=plan]').click();
  await act(weights, 'openlib');
  await weights.locator('#body [data-act=browse][data-id=sl5x5]').click();
  await act(weights, 'starttpl');
  assert.deepEqual((await state(weights)).programs.map(x => x.status), ['paused', 'active']);
  await weights.locator('.tb-item[data-tab=plan]').click();
  await act(weights, 'openlib');
  await weights.locator('#body [data-act=browse][data-id=db_two]').click();
  await act(weights, 'resumetpl');
  assert.equal((await state(weights)).days[0].slots[0].adjusts[0].weight, 4);
  assert.equal((await state(weights, 'training_open_v1')).programId, (await state(weights)).activeProgramId);
  await weights.close();

  const wave = await page();
  await browse(wave, '531');
  assert.deepEqual((await state(wave)).programs, []);
  for (const key of GZ.LIFT_ORDER) {
    await wave.fill(`[data-k="oneRM.${key}"]`, '50');
    await wave.keyboard.press('Tab');
  }
  await act(wave, 'maxback');
  await act(wave, 'pick-start');
  assert.equal((await state(wave)).days[0].slots[0].scheme.weight, 45);
  await wave.close();

  const recovery = await page('{broken');
  assert.match(await content(recovery), /恢复训练数据/);
  assert.equal(await recovery.evaluate(() => localStorage.getItem('training_db_v1')), '{broken');
  const file = recovery.waitForEvent('filechooser');
  await act(recovery, 'restorefile');
  await (await file).setFiles({ name: 'legacy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(GZ.defaults(false))) });
  await recovery.waitForSelector('.muse-page');
  assert.equal((await state(recovery)).programs[0].id, GZ.LEGACY_PID);
  await recovery.close();
  const narrow = await page();
  await narrow.setViewportSize({ width: 320, height: 568 });
  await act(narrow, 'pick-tab', '1');
  await act(narrow, 'pick-all');
  await act(narrow, 'pick-unsure');
  await act(narrow, 'pick-answer', '在家');
  assert.ok(await narrow.locator('.plan-picker').evaluate(el => el.scrollWidth <= el.clientWidth));
  await narrow.goBack();
  await narrow.waitForSelector('.pk-goals');
  assert.deepEqual((await state(narrow)).programs, []);
  await narrow.close();
  assert.deepEqual(errors, []);
  console.log('First training, restore, filters, interruption and real minutes OK');
}
main().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => browser?.close());
