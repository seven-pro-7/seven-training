const GZ = require('../../utils/engine.js');
const store = require('../../utils/store.js');
const authGate = require('../../utils/auth-gate.js');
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

function detail(db, row, baselines) {
  const base = baselineFor(baselines, row.name);
  const ref = GZ.recommendWeight(db, row.name, null, { preferLast: false, baselineMode: 'none', pct: 0.65 });
  return { row, guide: Guide.detail(row.name, row), weight: base ? base.weightText : '', refText: ref.text, refUnit: ref.unit, refNote: ref.note };
}

Page(authGate.withGuestPrompts(['onTab', 'onReset', 'onFilter', 'openDetail', 'openBaselineDetail'], {
  data: {
    tab: 'lib', totalLib: 0, hasFilter: false,
    q: '', pattern: '', part: '', equip: '', filters: [], rows: [], thumbs: {}, detail: null,
    baselines: [],
    authSheet: authGate.defaultData()
  },
  onLoad(opts) {
    if (opts && opts.tab === 'base') this.setData({ tab: 'base' });
  },
  onShow() { this.refresh(); },
  refresh() {
    const db = store.load();
    const { pattern, part, equip, q } = this.data;
    const lib = GZ.buildLibrary(db, { catalog: true, pattern, part, equip, q });
    const baselines = GZ.baselineList(db).map((b) => ({
      ...b,
      equipLabel: b.equip + (b.equip === '哑铃' ? '·单只' : b.equip === '负重' ? '·外加' : ''),
      meta: [b.patternLabel, b.lastDate, b.source === 'manual' ? '手动' : ''].filter(Boolean).join(' · ')
    }));
    const current = this.data.detail && lib.list.find((x) => x.name === this.data.detail.row.name);
    this.setData({
      totalLib: GZ.libUnique(db).length,
      hasFilter: !!(q || pattern || part || equip),
      rows: Guide.list(this, lib.list), baselines, detail: current ? detail(db, current, baselines) : null,
      filters: [
        filter('pattern', '动作模式', lib.patterns, pattern),
        filter('part', '部位', lib.parts, part),
        filter('equip', '器械', lib.equips, equip)
      ]
    });
  },
  onTab(e) {
    const v = e.currentTarget.dataset.v === 'base' ? 'base' : 'lib';
    this.setData({ tab: v });
  },
  onReset() {
    this.setData({ q: '', pattern: '', part: '', equip: '' }, () => this.refresh());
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
    this.setData({ detail: detail(store.load(), row, this.data.baselines) });
  },
  openBaselineDetail(e) {
    const name = e.currentTarget.dataset.name;
    const db = store.load();
    const full = GZ.buildLibrary(db, { catalog: true }).list;
    const row = full.find((x) => x.name === name) || full.find((x) => GZ.LIB_ALIAS[name] === x.name);
    if (!row) return;
    this.setData({ detail: detail(db, row, this.data.baselines) });
  },
  closeDetail() { this.setData({ detail: null }); },
  onAuthSuccess(e) { authGate.handleSuccess(this, e && e.detail); },
  onAuthClose(e) { authGate.handleClose(this, e && e.detail); },
  onBaseline(e) {
    const name = e.currentTarget.dataset.name;
    const rawVal = e.detail.value;
    const old = baselineFor(this.data.baselines, name);
    if (rawVal === (old ? old.weightText : '')) return;
    if (!authGate.requireLogin(this, () => this.onBaseline({ currentTarget: { dataset: { name } }, detail: { value: rawVal } }), {
      title: '保存个人基线前，请先微信登录',
      reason: '个人动作基线会自动保存，跨计划通用'
    })) return;
    const v = parseFloat(rawVal);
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
  onQ(e) {
    this.setData({ q: e.detail.value }, () => this.refresh());
    authGate.suggestOnInput(this, 'search');
  },
  onDel(e) {
    const name = e.currentTarget.dataset.name;
    if (!authGate.requireLogin(this, () => this.onDel({ currentTarget: { dataset: { name } } }), {
      title: '管理自定义动作前，请先微信登录',
      reason: '自定义动作库会随你的账号安全保存'
    })) return;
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
  noop() {}
}));
