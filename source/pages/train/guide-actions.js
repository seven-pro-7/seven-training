const GZ = require('../../utils/engine');
const Guide = require('../../utils/exercise-guide');
const MiniGuide = require('../../utils/mini-exercise-guide');

const CLOSE_DISTANCE = 72; // touch 坐标是 px

function sheetFor(item, meta) {
  // Guide.get 会为未知动作借用同类图，找不到时甚至会返回深蹲。这里只演示实际动作。
  const custom = !!(meta && meta.custom);
  const guide = !custom && Guide.has(item.name) ? MiniGuide.detail(item.name, meta) : null;
  const description = meta && meta.desc !== '自定义动作' ? meta.desc : '';
  return {
    slot: item.slotId,
    name: item.name,
    guide,
    subtitle: guide ? '主练 ' + guide.primary : [
      custom ? '自定义动作' : '', (meta && meta.equip) || item.equip, meta && meta.part
    ].filter(Boolean).join(' · '),
    description: guide ? '' : (description || ''),
    offset: 0
  };
}

module.exports = {
  onExerciseGuide(e) {
    if (this.ignoreOrderTap && this.ignoreOrderTap(e)) return;
    const slot = e.currentTarget.dataset.slot;
    const vm = this.data.vm;
    const item = vm && vm.items && vm.items.find(x => x.slotId === slot);
    if (!item || !item.name) return;
    this._guideDrag = null;
    this._guideScrollTop = 0;
    this.setData({ guideSheet: sheetFor(item, GZ.libFindIn(this.db(), item.name)) });
  },

  closeExerciseGuide() {
    this._guideDrag = null;
    if (this.data.guideSheet) this.setData({ guideSheet: null });
  },

  onGuideScroll(e) {
    this._guideScrollTop = e.detail.scrollTop;
  },

  onGuideDragStart(e) {
    this._guideDrag = null;
    // 标题栏随时可拖；正文只有从顶部开始的下拉才接管，滚回顶部不会误关。
    if (e.currentTarget.dataset.body && this._guideScrollTop > 0) return;
    if (e.touches.length !== 1) return;
    const { clientX, clientY } = e.touches[0];
    this._guideDrag = { x: clientX, y: clientY };
  },

  onGuideDragMove(e) {
    const drag = this._guideDrag;
    if (!drag || !this.data.guideSheet) return;
    if (e.touches.length !== 1) return this.onGuideDragCancel();
    const { clientX, clientY } = e.touches[0];
    const dy = clientY - drag.y;
    if (!drag.active) {
      const dx = Math.abs(clientX - drag.x);
      if (Math.max(dx, Math.abs(dy)) < 6) return;
      if (dy <= dx) return this.onGuideDragCancel();
      drag.active = true;
    }
    const offset = Math.max(0, Math.round(dy));
    if (offset !== this.data.guideSheet.offset) this.setData({ 'guideSheet.offset': offset });
  },

  onGuideDragEnd() {
    if (this._guideDrag && this.data.guideSheet && this.data.guideSheet.offset >= CLOSE_DISTANCE) {
      return this.closeExerciseGuide();
    }
    this.onGuideDragCancel();
  },

  onGuideDragCancel() {
    this._guideDrag = null;
    if (this.data.guideSheet && this.data.guideSheet.offset) this.setData({ 'guideSheet.offset': 0 });
  }
};
