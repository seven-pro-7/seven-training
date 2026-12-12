const GZ = require('../../utils/engine.js');
const store = require('../../utils/store.js');
const Guide = require('../../utils/mini-exercise-guide');

function filter(key, label, choices, value) {
  const options = [{ id: '', label: '全部' + label }].concat(choices.map((x) => ({
    id: x.id, label: (x.label || x.id) + ' · ' + x.n
  })));
  const index = Math.max(0, options.findIndex((x) => x.id === value));
  return { key, options, index, text: index ? (choices[index - 1].label || value) : label };
}

function baselineFor(baselines, name) {
  return baselines.find((x) => x.name === name) ||
    baselines.find((x) => GZ.LIB_ALIAS[x.name] === name);
}

function detail(row, baselines) {
  const base = baselineFor(baselines, row.name);
  return { row, guide: Guide.detail(row.name, row), weight: base ? base.weightText : '' };
}

Page({
  data: {
    q: '', pattern: '', part: '', equip: '', filters: [], rows: [], thumbs: {}, detail: null,
    baselines: [], parts: GZ.PARTS, equips: GZ.EQUIPS, add: { show: false }
  },
  onShow() { this.refresh(); },
  refresh() {
    const db = store.load();
    const { pattern, part, equip, q } = this.data;
    const lib = GZ.buildLibrary(db, { catalog: true, pattern, part, equip, q });
    const baselines = GZ.baselineList(db);
    const current = this.data.detail && lib.list.find((x) => x.name === this.data.detail.row.name);
    this.setData({
      rows: Guide.list(this, lib.list), baselines, detail: current ? detail(current, baselines) : null,
      filters: [
        filter('pattern', '动作模式', lib.patterns, pattern),
        filter('part', '部位', lib.parts, part),
        filter('equip', '器械', lib.equips, equip)
      ]
    });
  },
  onFilter(e) {
    const f = this.data.filters[e.currentTarget.dataset.index];
    const next = { [f.key]: f.options[e.detail.value].id };
    if (f.key === 'pattern') next.part = '';
    if (f.key !== 'equip') next.equip = '';
    this.setData(next, () => this.refresh());
  },
  openDetail(e) {
    const row = this.data.rows[e.currentTarget.dataset.index];
    this.setData({ detail: detail(row, this.data.baselines) });
  },
  closeDetail() { this.setData({ detail: null }); },
  onBaseline(e) {
    const name = e.currentTarget.dataset.name;
    const old = baselineFor(this.data.baselines, name);
    if (e.detail.value === (old ? old.weightText : '')) return;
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
  onQ(e) { this.setData({ q: e.detail.value }, () => this.refresh()); },
  onDel(e) {
    const name = e.currentTarget.dataset.name;
    wx.showModal({
      title: '删除「' + name + '」？', content: '已经练过的记录会保留；正在使用它的训练位置仍按原名显示。', confirmColor: '#C83E3B',
      success: (r) => {
        if (!r.confirm) return;
        const db = store.load();
        GZ.removeCustomEx(db, name);
        store.save(db);
        this.setData({ pattern: '', part: '', equip: '' }, () => this.refresh());
      }
    });
  },
  openAdd() {
    const { pattern, part, equip } = this.data;
    const group = GZ.PATTERNS.find((p) => p.id === pattern);
    const partIdx = GZ.PARTS.indexOf(part || (group && group.parts[0]) || '其他');
    const equipIdx = GZ.EQUIPS.indexOf(equip || (GZ.patternOfPart(GZ.PARTS[partIdx]).id === 'cardio' ? '有氧' : '杠铃'));
    this.setData({ add: { show: true, name: '', desc: '', partIdx, equipIdx } });
  },
  closeAdd() { this.setData({ 'add.show': false }); },
  addName(e) { this.setData({ 'add.name': e.detail.value }); },
  addDesc(e) { this.setData({ 'add.desc': e.detail.value }); },
  addPart(e) { this.setData({ 'add.partIdx': Number(e.detail.value) }); },
  addEquip(e) { this.setData({ 'add.equipIdx': Number(e.detail.value) }); },
  doAdd() {
    const a = this.data.add, db = store.load();
    const err = GZ.addCustomEx(db, { name: a.name, part: GZ.PARTS[a.partIdx], equip: GZ.EQUIPS[a.equipIdx], desc: a.desc });
    if (err) return wx.showToast({ title: err, icon: 'none' });
    store.save(db);
    this.setData({ 'add.show': false, pattern: '', part: '', equip: '', q: '' }, () => this.refresh());
    wx.showToast({ title: '已添加', icon: 'success' });
  },
  noop() {}
});
