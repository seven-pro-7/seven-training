const GZ = require('../../utils/engine.js');
const store = require('../../utils/store.js');

const TIER_TIP_GZ = {
  T1: 'T1 严格限定四大项：杠铃深蹲、平板卧推、传统硬拉、站姿实力推。不能添加其他 T1 动作。',
  T2: 'T2：完成当前组次就加重；做不满才退到 3×8、3×6，3×6 失败才重置',
  T3: 'T3：做满 15 次保持重量，达到阈值加重，低于 15 次减轻一档',
  C: '有氧只记分钟，不记重量。跑步机、单车、椭圆机、划船机、楼梯机。'
};
const TIER_TIP_GEN = {
  T1: '核心主项：杠铃深蹲、平板卧推、传统硬拉、站姿实力推。',
  T2: '多关节复合与变式动作：划船、下拉、卧推/深蹲变式、单腿复合等。',
  T3: '单关节孤立与核心辅助动作：肩束、手臂、腿弯举/屈伸、小腿与腹肌等。',
  C: '有氧只记分钟，不记重量。跑步机、单车、椭圆机、划船机、楼梯机。'
};

Page({
  data: { tier: 'T1', q: '', lib: null, baselines: [], tierTip: TIER_TIP_GEN, parts: GZ.PARTS, equips: GZ.EQUIPS, add: { show: false } },
  onShow() { this.refresh(); },
  refresh() {
    const db = store.load();
    const isGz = GZ.progressionOf(db).id === 'gzclp';
    this.setData({ lib: GZ.buildLibrary(db, { tier: this.data.tier, q: this.data.q }), baselines: GZ.baselineList(db), tierTip: isGz ? TIER_TIP_GZ : TIER_TIP_GEN });
  },
  onBaseline(e) {
    const name = e.currentTarget.dataset.name;
    const v = parseFloat(e.detail.value);
    if (!(v > 0)) {
      wx.showToast({ title: '重量需要大于 0', icon: 'none' });
      return this.refresh();
    }
    const db = store.load();
    const r = GZ.setBaseline(db, name, v, { source: 'manual' });
    if (r && r.error) {
      wx.showToast({ title: r.error, icon: 'none' });
      return this.refresh();
    }
    store.save(db);
    this.refresh();
    wx.showToast({ title: '基线已更新', icon: 'none' });
  },
  onTier(e) { this.setData({ tier: e.currentTarget.dataset.t }, () => this.refresh()); },
  onQ(e) { this.setData({ q: e.detail.value }, () => this.refresh()); },
  onDel(e) {
    const name = e.currentTarget.dataset.name;
    wx.showModal({
      title: '删除「' + name + '」？', content: '已经练过的记录会保留；正在使用它的训练位置仍按原名显示。', confirmColor: '#C83E3B',
      success: (r) => { if (!r.confirm) return; const db = store.load(); GZ.removeCustomEx(db, name); store.save(db); this.refresh(); }
    });
  },
  openAdd() {
    const onCardio = this.data.tier === 'C';
    const t = onCardio || this.data.q || this.data.tier === 'T1' ? 'T3' : this.data.tier;
    const partIdx = onCardio ? Math.max(0, GZ.PARTS.indexOf('有氧·跑步')) : GZ.PARTS.length - 1;
    const equipIdx = onCardio ? Math.max(0, GZ.EQUIPS.indexOf('有氧')) : 0;
    this.setData({ add: { show: true, name: '', desc: '', tier: t, partIdx: partIdx, equipIdx: equipIdx } });
  },
  closeAdd() { this.setData({ 'add.show': false }); },
  addName(e) { this.setData({ 'add.name': e.detail.value }); },
  addDesc(e) { this.setData({ 'add.desc': e.detail.value }); },
  addPart(e) { this.setData({ 'add.partIdx': Number(e.detail.value) }); },
  addEquip(e) { this.setData({ 'add.equipIdx': Number(e.detail.value) }); },
  addTier(e) { this.setData({ 'add.tier': e.currentTarget.dataset.t }); },
  doAdd() {
    const a = this.data.add, db = store.load();
    const err = GZ.addCustomEx(db, { name: a.name, tier: a.tier, part: GZ.PARTS[a.partIdx], equip: GZ.EQUIPS[a.equipIdx], desc: a.desc });
    if (err) return wx.showToast({ title: err, icon: 'none' });
    store.save(db);
    const stay = GZ.EQUIPS[a.equipIdx] === '有氧' ? 'C' : a.tier;
    this.setData({ 'add.show': false, tier: stay, q: '' }, () => this.refresh());
    wx.showToast({ title: '已添加', icon: 'success' });
  },
  noop() {}
});
