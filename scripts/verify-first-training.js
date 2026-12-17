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
  p.setDefaultNavigationTimeout(15000);
  p.on('dialog', d => d.accept());
  p.on('pageerror', e => { console.error(e); errors.push(e.message); });
  if (seed) await p.addInitScript(s => localStorage.setItem('training_db_v1', s), seed);
  await p.goto(url);
  await p.waitForSelector('#body > *');
  return p;
}
const act = (p, name, v = '') => p.locator(`#body [data-act="${name}"]${v ? `[data-v="${v}"]` : ''}`).first().click();
const quickEdit = (p, key) => p.locator(`#body [data-act=logqedit][data-k="${key}"]`).click();
async function setReps(p, reps) {
  if (!await p.locator('#body [data-act=logreps]').count()) await quickEdit(p, 'reps');
  await p.selectOption('#body [data-act=logreps]', reps);
}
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
async function checkGuide(p, index, exit) {
  const rows = p.locator('#body button[data-act=plan-guide]');
  const row = rows.nth(index);
  const before = await state(p);
  const draft = await state(p, 'training_open_v1');
  await row.evaluate(el => el.scrollIntoView({ block: 'center' }));
  const top = await p.locator('#body').evaluate(el => el.scrollTop);
  const name = await row.getAttribute('data-name');
  const summary = await row.getAttribute('data-summary');
  await row.click();
  assert.equal(await p.locator('#body .sub-title').innerText(), name);
  assert.equal(await p.locator('#body .lib-desc').textContent(), summary);
  assert.equal(await p.locator('#body .ex-stage').getAttribute('data-motion'), require('../source/utils/exercise-guide').get(name).motionId);
  assert.equal(await p.locator('#body .ex-figure svg').count(), 1);
  assert.deepEqual(await p.locator('#body .ex-cues dl:last-child dt').allTextContents(), ['准备', '动作', '呼吸']);
  assert.equal(await p.locator('#body [data-act=basew], #body [data-act=pick-start], #body [data-act=starttpl]').count(), 0);
  if (exit === 'history') {
    await p.locator('#body [data-ex-slow]').click();
    assert.equal(await p.locator('#body [data-ex-slow]').getAttribute('aria-pressed'), 'true');
    await p.locator('#body [data-ex-play]').click();
    assert.equal(await p.locator('#body [data-ex-play]').innerText(), '播放');
    await shot(p, 'plan_guide');
    await p.goBack();
  } else {
    assert.equal(await p.locator('#body [data-ex-play]').isVisible(), false);
    if (exit === 'escape') await p.keyboard.press('Escape');
    else await act(p, 'plan-guide-back');
  }
  await row.waitFor();
  assert.equal(await row.evaluate(el => document.activeElement === el), true);
  assert.equal(await p.locator('#body').evaluate(el => el.scrollTop), top);
  assert.deepEqual(await state(p), before);
  assert.deepEqual(await state(p, 'training_open_v1'), draft);
}
async function main() {
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/local/bin/google-chrome', args: ['--no-sandbox'] });
  const p = await page(null, false);
  await shot(p, 'goals');
  assert.deepEqual((await state(p)).programs, []);
  assert.equal(await p.locator('[data-act=pick-goal]').count(), 5);
  assert.doesNotMatch(await content(p), /男性|女性|男生|女生/);
  await act(p, 'pick-goal', 'hips');
  await act(p, 'pick-goal', 'muscle');
  assert.equal(await p.locator('[data-act=pick-goal][aria-pressed=true]').count(), 1);
  await act(p, 'pick-next');
  assert.deepEqual(await p.locator('[data-question]').evaluateAll(els => els.map(e => e.dataset.question)),
    ['place', 'frequency', 'experience']);
  await answer(p, '健身房', '3', '零基础');
  await shot(p, 'conditions');
  await act(p, 'pick-match');
  await p.waitForSelector('.pk-hello');
  await act(p, 'pick-skip');
  assert.match(await content(p), /固定器械全身入门/);
  assert.match(await content(p), /每轮 2 练 · 建议每周 2–3 次/);
  assert.match(await content(p), /跨周接着练/);
  assert.doesNotMatch(await content(p), /兼顾臀腿/);
  await shot(p, 'recommendation');
  await act(p, 'pick-week');
  assert.equal(await p.locator('.pk-day').count(), 2);
  assert.match(await content(p), /下拉与推肩/);
  assert.match(await content(p), /组间休息 105 秒/);
  await checkGuide(p, 4, 'history');
  assert.equal(await p.locator('.pk-day').count(), 2);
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
  assert.equal(db.programs[0].trainingIntent, 'muscle');
  assert.equal(db.programs[0].trainingPlace, '健身房');
  assert.equal(db.params.totalWeeks, undefined);
  assert.ok(!db.params.shareProfile?.gender);
  assert.match(await content(p), /腿举/);
  await quickEdit(p, 'weight');
  assert.equal(await p.inputValue('[data-act=logw]'), '2.5');
  assert.equal(await p.locator('[data-act=logeffort]').count(), 0);
  await setReps(p, '12');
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
    await setReps(p, group < 3 ? '12' : '10');
    if (group === 2) {
      await act(p, 'logeffort', 'easy');
      await act(p, 'logeffort', 'easy');
      assert.equal(await p.locator('[data-act=logeffort][aria-pressed=true]').count(), 0);
      await act(p, 'logeffort', 'hard');
      await shot(p, 'effort');
    }
    await act(p, 'logsave');
  }
  await p.waitForSelector('.fin-hero');
  assert.match(await p.locator('.fin-hero').innerText(), /下一练 · 下拉与推肩/);
  assert.match(await p.locator('.fin-hero').innerText(), /下次练腿举/);
  assert.match(await content(p), /本轮 1\/2/);
  assert.match(await content(p), /末组吃力/);
  assert.equal((await state(p)).records[0].entries[db.days[0].slots[0].id].effort, 'hard');
  await shot(p, 'saved');
  assert.equal((await state(p, 'training_first_session_v1')).source, 'recommendation');
  assert.equal((await state(p, 'training_first_session_v1')).saves.length, 1);
  await act(p, 'closeResult');
  assert.match(await content(p), /下拉与推肩/);
  await p.reload();
  await p.waitForSelector('.muse-page');
  assert.match(await content(p), /下拉与推肩/);
  assert.equal((await state(p)).records.length, 1);
  await p.locator('.tb-item[data-tab=plan]').click();
  await p.waitForSelector('.phase-card');
  assert.match(await content(p), /增肌 · 熟悉动作/);
  assert.match(await content(p), /第 1 轮/);
  assert.doesNotMatch(await content(p), /undefined|NaN|8 周|12 周/);
  await shot(p, 'phase');
  await act(p, 'go');
  await act(p, 'qmopen');
  for (let i = 0; i < 12; i++) {
    if (await p.locator('[data-act=lognext]').count()) await act(p, 'lognext');
    if (await p.locator('[data-act=logrestskip]').count()) await act(p, 'logrestskip');
    await setReps(p, '10');
    await act(p, 'logsave');
  }
  await p.waitForSelector('.fin-hero');
  assert.match(await content(p), /本轮 2\/2/);
  assert.match(await content(p), /下一轮 · 巩固动作/);
  await act(p, 'closeResult');
  assert.match(await content(p), /第 2 轮/);
  assert.doesNotMatch(await content(p), /本周已完成|下周训练/);
  await p.close();

  const home = await page();
  await act(home, 'pick-goal', 'muscle');
  await act(home, 'pick-next');
  await answer(home, '在家', '2', '零基础');
  await act(home, 'pick-match');
  assert.match(await content(home), /一对哑铃练全身/);
  await act(home, 'pick-no-gear');
  assert.match(await content(home), /只有弹力带、壶铃或徒手/);
  assert.equal(await home.locator('[data-act=pick-start]').count(), 0);
  await act(home, 'pick-back');
  assert.equal(await home.locator('[data-act=pick-another]').count(), 0);
  await act(home, 'pick-back');
  await act(home, 'pick-back');
  await act(home, 'pick-goal', 'hips');
  await act(home, 'pick-next');
  await act(home, 'pick-match');
  assert.match(await content(home), /不是臀腿专项/);
  assert.equal(await home.locator('[data-act=pick-start]').count(), 0);
  await act(home, 'pick-related');
  assert.match(await content(home), /记组时选择保持重量/);
  await act(home, 'pick-week');
  await act(home, 'pick-start');
  assert.match(await content(home), /高脚杯深蹲/);
  assert.equal((await state(home)).programs[0].trainingIntent, undefined);
  assert.equal(await home.locator('[data-act=fixedload]').count(), 0);
  for (let i = 0; i < 3; i++) {
    if (await home.locator('[data-act=logrestskip]').count()) await act(home, 'logrestskip');
    await setReps(home, '12');
    if (i < 2) await act(home, 'logsave');
  }
  await act(home, 'fixedload', 'fixed');
  assert.equal((await state(home)).programs[0].fixedDumbbells, true);
  assert.equal(await home.locator('[data-act=fixedload]').count(), 0);
  assert.equal(await home.inputValue('[data-act=logreps]'), '12');
  await act(home, 'logmore');
  await act(home, 'openswap');
  await home.locator('.variant[data-name="徒手深蹲"]').click();
  await act(home, 'swapok');
  assert.match(await content(home), /徒手深蹲/);
  assert.equal((await state(home)).days[0].slots[0].name, '高脚杯深蹲');
  await act(home, 'logback');
  await home.locator('.tb-item[data-tab=plan]').click();
  await act(home, 'fixedload');
  assert.equal((await state(home)).programs[0].fixedDumbbells, false);
  assert.equal((await state(home, 'training_first_session_v1')).source, 'related');
  await home.close();

  const skipped = await page();
  await browse(skipped, 'machine_two');
  for (let i = 0; i < 4; i++) {
    if (i) {
      const item = skipped.locator('#body .qm-item:not(.is-skip)').first();
      const open = item.locator('[data-act=qmopen]:not([aria-hidden=true])');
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
  await answer(bar, '健身房', '4', '零基础');
  assert.equal(await bar.locator('[data-question=barbell]').count(), 0);
  await act(bar, 'pick-match');
  assert.match(await content(bar), /固定器械全身入门/);
  await act(bar, 'pick-back');
  await answer(bar, '有经验');
  await act(bar, 'pick-match');
  assert.match(await content(bar), /GZCLP/);
  assert.match(await content(bar), /需杠铃基础/);
  await act(bar, 'pick-back');
  await answer(bar, '3');
  await act(bar, 'pick-match');
  assert.match(await content(bar), /StrongLifts/);
  await act(bar, 'pick-back');
  await answer(bar, '在家', '健身房');
  assert.equal(await bar.locator('[data-question=barbell]').count(), 0);
  assert.equal(await bar.locator('[data-v=杠铃]').count(), 0);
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
  await answer(lib, '健身房', '1', '零基础');
  await act(lib, 'pick-match');
  assert.match(await content(lib), /暂时没有完全匹配/);
  await act(lib, 'pick-adjust', 'frequency');
  assert.match(await content(lib), /固定器械全身入门/);
  await act(lib, 'pick-back');
  await answer(lib, '0');
  await act(lib, 'pick-match');
  assert.match(await content(lib), /建议每周 2–3 次/);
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
  await setReps(walk, '7');
  await act(walk, 'logsave');
  await walk.waitForSelector('.fin-hero');
  assert.match(await walk.locator('.fin-hero').innerText(), /7\s*分钟/);
  assert.equal((await state(walk)).records.length, 2);
  await walk.close();

  const weights = await page();
  await browse(weights, 'db_two');
  assert.equal((await state(weights, 'training_first_session_v1')).source, 'library');
  await quickEdit(weights, 'weight');
  assert.equal(await weights.inputValue('[data-act=logw]'), '1');
  await weights.fill('[data-act=logw]', '4');
  await act(weights, 'logback');
  assert.equal((await state(weights)).days[0].slots[0].adjusts[0].weight, 4);
  await weights.locator('.tb-item[data-tab=plan]').click();
  await act(weights, 'openlib');
  await weights.locator('#body [data-act=browse][data-id=sl5x5]').click();
  assert.doesNotMatch(await content(weights), /每轮周数|总周数|8 周|12 周/);
  assert.equal(await weights.locator('#body .ov-row[data-act=plan-guide]').count(), 6);
  await shot(weights, 'plan_moves');
  await checkGuide(weights, 3, 'button');
  await act(weights, 'starttpl');
  assert.deepEqual((await state(weights)).programs.map(x => x.status), ['paused', 'active']);
  await weights.locator('.tb-item[data-tab=plan]').click();
  await act(weights, 'openlib');
  await weights.locator('#body [data-act=browse][data-id=db_two]').click();
  await checkGuide(weights, 0, 'escape');
  assert.match(await weights.locator('#body .ov-w').first().innerText(), /4 kg/);
  await act(weights, 'resumetpl');
  assert.equal((await state(weights)).days[0].slots[0].adjusts[0].weight, 4);
  assert.equal((await state(weights, 'training_open_v1')).programId, (await state(weights)).activeProgramId);
  await weights.close();

  const ppl = await page();
  await browse(ppl, 'ppl');
  assert.equal((await state(ppl)).programs[0].ruleVersion, 1);
  assert.match(await content(ppl), /传统硬拉/);
  assert.match(await content(ppl), /选填，不影响加重/);
  await quickEdit(ppl, 'weight');
  await ppl.fill('[data-act=logw]', '50');
  await ppl.selectOption('#body [data-act=logreps]', '5');
  await act(ppl, 'logeffort', 'hard');
  await act(ppl, 'logsave');
  assert.match(await content(ppl), /55\s*kg/i);
  await ppl.close();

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
  await act(narrow, 'pick-list');
  await narrow.locator('#body [data-act=browse][data-id=phat]').click();
  await act(narrow, 'pick-week');
  const moves = narrow.locator('#body .pk-move');
  assert.equal(await moves.count(), 25);
  assert.ok(await moves.evaluateAll(rows => rows.every(row => row.scrollWidth <= row.clientWidth && row.clientHeight >= 44)));
  await checkGuide(narrow, 10, 'button');
  await act(narrow, 'pick-back');
  await checkGuide(narrow, 0, 'escape');
  await act(narrow, 'pick-back');
  await act(narrow, 'pick-back');
  assert.ok(await narrow.locator('.plan-picker').evaluate(el => el.scrollWidth <= el.clientWidth));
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
