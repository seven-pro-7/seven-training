// node scripts/verify-trial-onboarding.js — 真实 Page、试重引擎、游客登录门禁和分区存储。
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const storage = new Map(), routes = [], toasts = [];
const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
const app = { globalData: {} };
let definition;
global.Page = page => { definition = page; };
global.getApp = () => app;
global.wx = {
  getStorageSync: key => clone(storage.get(key)),
  setStorageSync: (key, value) => storage.set(key, clone(value)),
  removeStorageSync: key => storage.delete(key),
  switchTab: ({ url }) => routes.push(url),
  showToast: ({ title }) => toasts.push(title)
};
const GZ = require('../source/utils/engine');
const cloud = require('../source/utils/cloud');
const store = require('../source/utils/store');
require('../source/pages/onboarding/onboarding');
// 登录完成后的云端档案由下面各用例提供；真实拉取/回传由 verify-miniprogram-cloud 覆盖。
cloud.hasSyncedInSession = () => true;
const tap = dataset => ({ currentTarget: { dataset } });
const input = value => ({ detail: { value } });
const drag = clientX => ({ touches: [{ clientX }] });
const text = fs.readFileSync(path.join(__dirname, '../source/pages/onboarding/onboarding.wxml'), 'utf8');
for (const binding of text.matchAll(/\b(?:bind|catch):?[a-z]+="(\w+)"/g)) {
  assert.strictEqual(typeof definition[binding[1]], 'function', binding[1]);
}
assert.match(text, /bindchange="onChangeTrial"/);
assert.match(text, /健康的成年初学者/);
assert.doesNotMatch(text, /身高|heightCm/);

function enter(options = {}) {
  const page = Object.create(definition);
  page.data = clone(definition.data);
  page.setData = (patch, done) => {
    for (const [key, value] of Object.entries(patch)) {
      const keys = key.split('.'), last = keys.pop();
      keys.reduce((obj, k) => obj[k], page.data)[last] = value;
    }
    if (done) done();
  };
  page.onLoad(options);
  return page;
}

function match(experience = '零基础') {
  const page = enter();
  page.onPickGoal(tap({ v: 'muscle' }));
  if (page.data.authSheet.show) page.onAuthClose({ detail: { continueAsGuest: true } });
  page.onGoalNext();
  for (const [k, v] of Object.entries({ place: '健身房', frequency: 2, experience })) {
    page.onAnswer(tap({ k, v }));
  }
  page.onMatch();
  return page;
}

function login(id, bodyWeight, gender) {
  store.setSignedIn(id);
  const db = store.load();
  db.params.bodyWeight = bodyWeight || null;
  db.params.shareProfile = { gender, name: id, showWeight: false };
  store.save(db, { fromCloud: true });
  return db;
}

function previewAsGuest() {
  const page = match();
  page.onWeightInput(input('60'));
  page.onPickGender(tap({ v: 'female' }));
  page.onPreviewTrial();
  assert.strictEqual(page.data.planDays[0].slots[1].weight, '15 kg');
  page.onStartPlan();
  assert.ok(page.data.authSheet.show && !page.data.authSheet.allowGuest);
  return page;
}

function leave(page) {
  page.onUnload();
  cloud.logout();
}

const guest = match();
assert.strictEqual(guest.data.screen, 'weights');
assert.strictEqual(guest.data.gender, '');
assert.strictEqual(guest.data.weightText, '');
guest.onWeightInput(input('60'));
guest.onPreviewTrial();
assert.strictEqual(guest.data.screen, 'weights', '未选性别不估算');
guest.onPickGender(tap({ v: 'female' }));
for (const value of ['', '29.9', '300.1', '1e2', '60.11', '60kg']) {
  guest.onWeightInput(input(value));
  guest.onPreviewTrial();
  assert.strictEqual(guest.data.screen, 'weights', value);
}
guest.onWeightInput(input('30'));
guest.onRulerStart(drag(160));
guest.onRulerMove(drag(260));
assert.strictEqual(guest.data.weightText, '30.0');
guest.onRulerEnd();
guest.onWeightInput(input('300'));
guest.onRulerStart(drag(160));
guest.onRulerMove(drag(100));
assert.strictEqual(guest.data.weightText, '300.0');
guest.onRulerEnd();
guest.onWeightInput(input('58.5'));
guest.onRulerStart(drag(160));
guest.onRulerMove(drag(130));
guest.onRulerEnd();
assert.strictEqual(guest.data.weightText, '60.0');
guest.onPreviewTrial();
const planOrder = guest._matches.map(p => p.id);
assert.strictEqual(guest.data.screen, 'result');
assert.strictEqual(guest.data.plan.id, 'machine_two');
assert.deepStrictEqual(guest.data.planDays[0].slots.map(s => s.weight), ['现场试重', '15 kg', '10 kg', '现场试重']);
guest.onOpenTrial(tap({ day: 0 }));
const sheet = guest.data.guideSheet;
assert.strictEqual(sheet.name, '坐姿器械推胸');
assert.match(sheet.trial.calculation, /60 × 0\.27 = 16\.2 kg/);
assert.match(sheet.trial.source, /表 4\.2/);
assert.ok(sheet.src);
guest.onChangeTrial(input('0'));
assert.strictEqual(guest.data.guideSheet.trial.weight, null);
assert.doesNotMatch(guest.data.guideSheet.title, /kg/);
assert.match(guest.data.guideSheet.trial.note, /空车/);
guest.onCloseGuide();
guest.onToggleWeek();
assert.strictEqual(guest.data.planDays.length, 2);
guest.onOpenTrial(tap({ day: 1 }));
assert.ok(guest.data.planDays[1].slots.some(s => s.name === guest.data.guideSheet.name));
guest.onBack();
guest.onToggleWeek();
guest.onAnother();
assert.strictEqual(guest.data.plan.id, 'db_two');
guest.onOpenTrial(tap({ day: 0 }));
assert.strictEqual(guest.data.guideSheet.trial.kind, 'estimate');
assert.ok(guest.data.guideSheet.trial.refName);
assert.match(guest.data.planDays[0].slots[1].weight, /^约 .*单只/);
guest.onCloseGuide();
guest.onStartPlan();
guest.onAuthClose();
assert.strictEqual(store.getWriteSeq(), 0, '游客预览和取消登录均不落库');
guest.onManualLoad();
assert.strictEqual(guest.data.personalized, false);
assert.ok(guest.data.planDays[0].slots.every(s => !s.trial));
guest.onBack();
assert.strictEqual(guest.data.weightText, '60.0');
guest.onManualLoad();
assert.deepStrictEqual(guest._matches.map(p => p.id), planOrder);
guest.onStartPlan();
login('manual');
guest.onAuthSuccess();
assert.strictEqual(store.load().params.bodyWeight, null, '手动路径不保存临时体重');
assert.ok(!store.load().params.shareProfile.gender, '手动路径不保存临时性别');
assert.ok(store.load().days[0].slots.every(s => !s.trialKind));
leave(guest);

const first = previewAsGuest();
const fresh = login('new');
first.onAuthSuccess();
const created = store.load();
assert.strictEqual(created.programs.length, 1);
assert.strictEqual(created.days[0].slots[1].init.value, 15);
assert.strictEqual(created.params.bodyWeight, 60);
assert.deepStrictEqual(created.params.shareProfile, { name: 'new', gender: 'female', showWeight: false });
assert.deepStrictEqual(created.params.oneRM, fresh.params.oneRM);
assert.deepStrictEqual(created.params.oneRMProfile, fresh.params.oneRMProfile);
assert.ok(store.loadOps().some(op => op.action === 'user.updateBaseParams'));
leave(first);

// 有效档案按字段复用；有经验或明确未披露不套用参考组。
login('known', 60, 'female');
const known = match();
assert.strictEqual(known.data.screen, 'result');
assert.strictEqual(known.data.planDays[0].slots[1].weight, '15 kg');
assert.deepStrictEqual(known._matches.map(p => p.id), planOrder);
leave(known);
for (const [id, gender, experience] of [['private', 'undisclosed', '零基础'], ['trained', 'male', '有经验']]) {
  login(id, 75, gender);
  const page = match(experience);
  assert.strictEqual(page.data.screen, 'result');
  assert.strictEqual(page.data.personalized, false);
  page.onStartPlan();
  assert.ok(store.load().days[0].slots.every(s => !s.trialKind));
  assert.strictEqual(store.load().params.shareProfile.gender, gender);
  leave(page);
}
login('partial', 60);
const partial = match('初学者');
assert.strictEqual(partial.data.saved.bodyWeight, 60);
partial.onPickGender(tap({ v: 'female' }));
partial.onPreviewTrial();
assert.strictEqual(partial.data.planDays[0].slots[1].weight, '15 kg');
leave(partial);
login('partial2', null, 'female');
const partial2 = match();
assert.strictEqual(partial2.data.saved.gender, 'female');
partial2.onWeightInput(input('60'));
partial2.onPreviewTrial();
assert.strictEqual(partial2.data.planDays[0].slots[1].weight, '15 kg');
leave(partial2);

const undisclosed = previewAsGuest();
login('undisclosed', 67, 'undisclosed');
undisclosed.onAuthSuccess();
assert.strictEqual(undisclosed.data.personalized, false);
assert.ok(undisclosed.data.planDays[0].slots.every(s => !s.trial));
undisclosed.onBack();
assert.strictEqual(undisclosed.data.screen, 'conditions', '尊重云端不披露的选择，不重复询问');
assert.strictEqual(store.load().params.shareProfile.gender, 'undisclosed');
leave(undisclosed);

const conflict = previewAsGuest();
login('restored', 70, 'male');
conflict.onAuthSuccess();
assert.strictEqual(store.load().programs.length, 0, '云端档案改变试重，需再次确认');
assert.strictEqual(conflict.data.planDays[0].slots[1].weight, '35 kg');
conflict.onStartPlan();
assert.strictEqual(store.load().days[0].slots[1].init.value, 35);
assert.strictEqual(store.load().params.bodyWeight, 70);
assert.strictEqual(store.load().params.shareProfile.gender, 'male');
leave(conflict);

// 身体资料没变，但基线可以只改变试重类型，1RM 可以改变整轮的重量。
for (const source of ['baseline', 'oneRM']) {
  const page = previewAsGuest();
  const db = login(source, 60, 'female');
  if (source === 'baseline') GZ.setBaseline(db, '坐姿器械推胸', 15, { role: 'assist' });
  else db.params.oneRM = { squat: 100, bench: 65, deadlift: 110, ohp: 45 };
  store.save(db, { fromCloud: true });
  const seq = store.getWriteSeq();
  page.onAuthSuccess();
  assert.strictEqual(store.getWriteSeq(), seq, '档案恢复改变预览，确认前不写库');
  assert.match(toasts.pop(), /再次确认/);
  const press = page.data.planDays[0].slots[1];
  assert.strictEqual(press.trial, null);
  if (source === 'baseline') assert.strictEqual(press.weight, '15 kg');
  else assert.notStrictEqual(press.weight, '15 kg');
  page.onStartPlan();
  const confirmed = store.load();
  assert.strictEqual(confirmed.days[0].slots[1].init.value + ' kg', press.weight);
  assert.deepStrictEqual(confirmed.params.oneRM, db.params.oneRM);
  assert.deepStrictEqual(confirmed.exerciseBaselines, db.exerciseBaselines);
  leave(page);
}

const returning = previewAsGuest();
store.setSignedIn('restored');
const before = store.load();
storage.set('training_open_v2_restored', { day: 'A', programId: before.activeProgramId });
returning.onAuthSuccess();
assert.strictEqual(routes.pop(), '/pages/train/train');
assert.deepStrictEqual(store.load(), before);
assert.ok(store.loadOpen());
assert.strictEqual(returning._authPending, null);
leave(returning);

store.setSignedIn('restored');
const direct = enter({ screen: 'list' });
direct.onPreviewCatalog(tap({ id: 'db_two' }));
assert.strictEqual(direct.data.personalized, false, '计划库直接预览不估算');
direct.onStartPlan();
assert.ok(store.loadOpen());
assert.deepStrictEqual(store.load(), before);
storage.delete('training_open_v2_restored');
direct.onStartPlan();
assert.strictEqual(store.load().programs.length, 2, '已登录用户仍可主动从计划库新建');
assert.ok(store.load().days[0].slots.every(s => !s.trialKind));
leave(direct);

const library = enter();
library.onOpenList();
library.onAuthClose({ detail: { continueAsGuest: true } });
library.onPreviewCatalog(tap({ id: '531' }));
assert.strictEqual(library.data.planNeedsMax, true);
library.onStartPlan();
login('library');
library.onAuthSuccess();
assert.strictEqual(store.load().programs.length, 0, '未填四项 1RM 不能启动 5/3/1');
library.onBack();
library.onPreviewCatalog(tap({ id: 'machine_two' }));
library.onStartPlan();
assert.strictEqual(store.load().params.bodyWeight, null);
assert.ok(store.load().days[0].slots.every(s => !s.trialKind));
leave(library);

const expired = previewAsGuest();
cloud.logout();
login('other');
expired.onAuthSuccess();
assert.strictEqual(expired.data.weightText, '');
assert.strictEqual(expired.data.gender, '');
assert.strictEqual(expired.data.personalized, false);
assert.strictEqual(store.load().programs.length, 0);
assert.strictEqual(store.load().params.bodyWeight, null);
leave(expired);
console.log('ok  首练资料校验、刻度、推荐顺序、试重依据、手动定重、登录保存、旧档和跨账号保护');
