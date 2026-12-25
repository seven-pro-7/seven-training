// node scripts/verify-train-guide.js
const assert = require('node:assert/strict');
const GZ = require('../source/utils/engine');
const actions = require('../source/pages/train/guide-actions');

global.wx = {};
const custom = { name: '自定义推胸', part: '上肢·水平推', equip: '哑铃', desc: '按教练指定的角度练习。' };
const items = GZ.LIB.map(({ name }, i) => ({ slotId: 's' + i, name }));
items.push({ slotId: 'custom', name: custom.name, planName: '哑铃卧推' }, { slotId: 'unknown', name: '旧动作' });
const data = { vm: { items }, focus: 's0', scrollTop: 310, guideSheet: null };
const page = {
  ...actions,
  data,
  db: () => ({ customLib: [custom] }),
  restUntil: 12345,
  restSlot: 's0',
  setData(patch) {
    for (const [key, value] of Object.entries(patch)) {
      if (key === 'guideSheet.offset') data.guideSheet.offset = value;
      else {
        assert.equal(key, 'guideSheet', '教学不应写入训练数据');
        data.guideSheet = value;
      }
    }
  }
};
const open = slot => page.onExerciseGuide({ currentTarget: { dataset: { slot } } });
const touch = (clientX, clientY, body) => ({ currentTarget: { dataset: { body } }, touches: [{ clientX, clientY }] });
const drag = (dy, dx = 0, body = false) => {
  page.onGuideDragStart(touch(0, 0, body));
  page.onGuideDragMove(touch(dx, dy, body));
};

open('missing');
assert.equal(data.guideSheet, null);
for (const { slotId, name } of items.slice(0, GZ.LIB.length)) {
  open(slotId);
  const { guide } = data.guideSheet;
  assert.equal(guide.name, name);
  assert.ok(guide.motionId && guide.src && !guide.reference);
  assert.equal(guide.cues.length, 3);
  page.closeExerciseGuide();
}
open('custom');
assert.equal(data.guideSheet.guide, null);
assert.equal(data.guideSheet.description, custom.desc);
page.closeExerciseGuide();
open('unknown');
assert.equal(data.guideSheet.guide, null);
page.closeExerciseGuide();

open('s1');
drag(30);
assert.equal(data.guideSheet.offset, 30);
page.onGuideDragEnd();
assert.equal(data.guideSheet.offset, 0);
drag(100, 140);
assert.equal(data.guideSheet.offset, 0);
drag(100);
page.onGuideDragCancel();
assert.equal(data.guideSheet.offset, 0);
page.onGuideScroll({ detail: { scrollTop: 12 } });
drag(100, 0, true);
page.onGuideDragEnd();
assert.equal(data.guideSheet.offset, 0);
drag(100);
page.onGuideDragEnd();
assert.equal(data.guideSheet, null);
open('s1');
drag(100, 0, true);
page.onGuideDragEnd();
assert.equal(data.guideSheet, null);
assert.equal(page.restUntil, 12345);
assert.equal(page.restSlot, 's0');
assert.equal(data.scrollTop, 310);
assert.equal(data.focus, 's0');
console.log(`通过：${GZ.LIB.length} 个动作教学、自定义及未知动作、拖动与取消、训练状态隔离`);
