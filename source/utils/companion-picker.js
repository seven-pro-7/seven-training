/** 只记已展示的句式和指纹，不保存动作、成绩或整句。按实际训练日而非日历天滚动。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./companion-copy'));
  else root.CompanionPicker = factory(root.CompanionCopy);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Copy) {
  'use strict';
  var STORAGE_KEY = 'training_companion_coach_v1';
  var WINDOW = 26;
  var memCache = null;
  var store = {
    get: function () {
      if (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
        var v = wx.getStorageSync(STORAGE_KEY);
        return v && typeof v === 'object' ? v : (typeof v === 'string' && v ? JSON.parse(v) : null);
      }
      return memCache;
    },
    set: function (value) {
      memCache = value;
      if (typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function') {
        wx.setStorageSync(STORAGE_KEY, value);
      }
    }
  };

  function fill(text, vars) {
    return text.replace(/\{(\w+)\}/g, function (_, k) { return vars[k] == null ? '' : String(vars[k]); });
  }

  function emptyDay(date) { return { date: date, events: [] }; }
  function read(storage) {
    var state;
    try { state = storage.get(); } catch (_) { /* 没有本地存储时仍可在会话中去重 */ }
    // 旧版只有按池的 ID，没有展示日期，不能据此伪造训练日。
    if (!state || state.version !== 2 || !Array.isArray(state.days) ||
        !state.pending || !Array.isArray(state.pending.events) ||
        !state.days.every(function (d) { return d && Array.isArray(d.events); }) ||
        !state.eggs || typeof state.eggs !== 'object' || !Number.isSafeInteger(state.serial)) {
      return { version: 2, days: [], pending: emptyDay(''), serial: 0, eggs: {}, topics: [] };
    }
    if (!Array.isArray(state.topics)) state.topics = [];
    return state;
  }

  function createPicker(opt) {
    opt = opt || {};
    var storage = opt.store || store;
    var state = read(storage);
    var random = opt.random || Math.random;
    var recent, rendered, events;
    function rebuild() {
      recent = new Map();
      rendered = new Map();
      events = new Map();
      state.days.concat(state.pending).forEach(function (day) {
        day.events.forEach(function (row) {
          if (Array.isArray(row) && row.length === 3) index(row);
        });
      });
    }
    function index(row) {
      events.set(row[0], row[1]);
      recent.set(row[1], events.size);
      rendered.set(row[2], events.size);
    }
    rebuild();

    function dayFor(date, preview) {
      var day = state.days.find(function (d) { return d.date === date; });
      if (day) return day;
      if (state.pending.date !== date) {
        state.pending = emptyDay(date);
        rebuild();
      }
      // 只浏览不推进窗口。当天第一次实际训练时，把开场曝光一起转入训练日。
      if (preview) return state.pending;
      day = state.pending;
      state.pending = emptyDay('');
      state.days.push(day);
      state.serial++;
      if (state.days.length > WINDOW) {
        state.days.shift();
        rebuild();
      }
      Object.keys(state.eggs).forEach(function (id) {
        if (state.serial - state.eggs[id] >= 52) delete state.eggs[id];
      });
      return day;
    }

    function pick(bucket, key, pool, vars, ctx) {
      vars = vars || {};
      ctx = ctx || {};
      var visible = !ctx.hidden && !ctx.editing;
      var date = ctx.date || key.split('|')[0];
      var day = visible && dayFor(date, ctx.preview);
      var event = Copy.fingerprint(JSON.stringify([ctx.programId, date, bucket, key]));
      function eligible(item) {
        if (ctx.quiet && item.tone !== 'normal') return false;
        return !item.fields || item.fields.every(function (k) { return vars[k] != null && vars[k] !== ''; });
      }
      var previous = events.get(event);
      if (previous) {
        var cached = pool.find(function (item) { return item.id === previous && eligible(item); });
        if (cached) return cached;
      }
      var roll = random();
      var tone = roll < 0.05 && !opt.disableEggs ? 'egg' : roll < 0.20 ? 'buddy' : 'normal';
      var wantHistory = state.topics[0] !== 'history' && !!(vars.history || vars.count) && random() < 0.35;
      var first = Math.floor(random() * pool.length) % pool.length;
      var best, bestText, bestScore = -Infinity, reused = false;
      // 从随机起点找最近没讲过的话题。先放宽口吻和话题，再考虑最久未见的句子。
      for (var i = 0; i < pool.length; i++) {
        var item = pool[(first + i) % pool.length];
        if (item.tone === 'egg' && (opt.disableEggs || state.eggs[item.id] || tone !== 'egg')) continue;
        var seen = recent.get(item.id) || 0;
        if (seen && bestScore >= 0) continue;
        var score = (item.topic === 'history') === wantHistory ? 8 : 0;
        if (state.topics[0] !== item.topic) score += 4;
        if (item.tone === tone) score += 2;
        if (state.topics[1] !== item.topic) score++;
        if (score <= bestScore || !eligible(item)) continue;
        var printed = Copy.fingerprint(fill(item.text, vars));
        seen = Math.max(seen, rendered.get(printed) || 0);
        if (seen) score = -seen;
        if (score <= bestScore) continue;
        best = item;
        bestText = printed;
        bestScore = score;
        reused = !!seen;
        if (score === 15) break;
      }
      if (!best) return { id: '', text: '', fallback: true };
      if (visible) {
        var row = [event, best.id, bestText];
        day.events.push(row);
        index(row);
        if (day.events.length > 1024) { day.events.shift(); rebuild(); }
        if (best.tone === 'egg') state.eggs[best.id] = state.serial + (day === state.pending ? 1 : 0);
        state.topics = [best.topic, state.topics[0]];
        try { storage.set(state); } catch (_) { /* 存储不可用：沿用内存状态 */ }
      }
      return reused ? Object.assign({}, best, { fallback: true }) : best;
    }
    return { pick: pick, snapshot: function () { return state; } };
  }
  return { STORAGE_KEY: STORAGE_KEY, createPicker: createPicker, fill: fill };
});
