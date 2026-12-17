/* H5 版：复用 engine.js / chart.js，结构与类名与小程序 WXML 一一对应 */
(function () {
  'use strict';
  var GZ = window.GZ, Chart = window.GZChart, Share = window.GZShare, Badges = window.GZBadges, Goals = window.GZGoals, Insight = window.GZInsight, Monthly = window.GZMonthly, Weekly = window.GZWeekly, Recap = window.GZRecap, RecapCards = window.GZRecapCards, Home = window.HomeCopy, Coach = window.CompanionCoach, SL = window.SetLog;
  var KEY = 'training_db_v1', BK = 'training_last_backup', SYNC_KEY = 'training_sync_v1', BK_DISMISS = 'training_bk_dismiss', OPEN_KEY = 'training_open_v1', SHARE_STYLE_KEY = 'training_share_style_v1', SHARE_THEME_KEY = 'training_share_theme_v1';
  [['training_db_v1', 'gzclp_db_v1'], ['training_last_backup', 'gzclp_last_backup'], ['training_sync_v1', 'gzclp_sync_v1'], ['training_bk_dismiss', 'gzclp_bk_dismiss']].forEach(function (pair) {
    try { if (localStorage.getItem(pair[0]) == null && localStorage.getItem(pair[1]) != null) localStorage.setItem(pair[0], localStorage.getItem(pair[1])); } catch (e) {}
  });
  ['training_watch_v1', 'gzclp_watch_v1'].forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
  var TABS = [
    { id: 'train', title: '今天' }, { id: 'stats', title: '数据' }, { id: 'tools', title: '计划库' },
    { id: 'plan', title: '计划' }, { id: 'settings', title: '设置' }
  ];
  function libNames(db) {
    var m = { main: [], assist: [], accessory: [], cardio: [] };
    GZ.libAll(db).forEach(function (x) {
      var rk = GZ.normalizeRole ? GZ.normalizeRole(x.role, x.equip) : (x.role || 'accessory');
      if (!m[rk] || m[rk].indexOf(x.name) >= 0) return;
      m[rk].push(x.name);
    });
    return m;
  }
  function exerciseGuide(db, name) {
    return window.GZExerciseGuide.get(name, GZ.libFindIn(db, name));
  }
  function exerciseThumb(guide) {
    return '<span class="ex-thumb" aria-hidden="true">' +
      window.GZExerciseMotion.renderSvg(guide.motionId, 0.65, { thumbnail: true }) + '</span>';
  }
  function exerciseStage(guide, showEquipment) {
    return '<div class="ex-stage" data-motion="' + esc(guide.motionId) + '">' +
      '<div class="ex-figure" role="img" aria-label="' + esc(guide.refName) + '动作示范">' +
        window.GZExerciseMotion.renderSvg(guide.motionId, 0) + '</div>' +
      (showEquipment ? '<span class="ex-equipment">' + esc(guide.equipLabel) + '</span>' : '') +
      '<div class="ex-controls"><button type="button" data-ex-play aria-label="暂停">暂停</button>' +
        '<button type="button" data-ex-slow aria-label="半速播放" aria-pressed="false">0.5×</button></div></div>';
  }
  function exerciseCues(guide) {
    var labels = ['准备', '动作', '呼吸'];
    return '<div class="ex-cues">' +
      (guide.fallback ? '<div class="ex-reference">参考动作：' + esc(guide.refName) + '</div>' : '') +
      '<dl><dt>主练</dt><dd>' + esc(guide.primary.join('、')) + '</dd>' +
      (guide.secondary.length ? '<dt>辅助</dt><dd>' + esc(guide.secondary.join('、')) + '</dd>' : '') + '</dl>' +
      '<dl>' + guide.cues.map(function (cue, i) {
        return '<dt>' + (labels[i] || '要点') + '</dt><dd>' + esc(cue) + '</dd>';
      }).join('') + '</dl></div>';
  }
  function exerciseFold(db, name) {
    var guide = exerciseGuide(db, name);
    return '<details class="ex-guide ex-fold"><summary>' + exerciseThumb(guide) +
      '<span class="flex1">动作图解<small>' + esc(guide.equipLabel) + '</small></span>' + EXPAND + '</summary>' +
      exerciseStage(guide, false) + exerciseCues(guide) + '</details>';
  }
  function exerciseDetail(name, guide, description, backAct, backTitle, extra) {
    return '<div class="subpage lib-detail">' + subpageTop(backAct, backTitle) +
      '<div class="sub-scroll"><h1 class="sub-title">' + esc(name) + '</h1>' +
      (description ? '<p class="lib-desc">' + esc(description) + '</p>' : '') +
      '<section class="ex-guide">' + exerciseStage(guide, true) + '<h2>动作要点</h2>' + exerciseCues(guide) + '</section>' +
      (extra || '') + '</div></div>';
  }
  // 预览只读：展示所点这一行的处方，不用当前计划的同名动作或动作库的基线代替。
  function planExerciseRow(db, slot, mode) {
    var full = mode === 'library';
    var rest = slot.rest ? '组间休息 ' + slot.rest + ' 秒' : '';
    var weight = full ? slot.weight : '';
    var summary = [slot.text, weight, rest].filter(Boolean).join(' · ');
    return '<button type="button" class="plan-move ' + (full ? 'ov-row' : 'pk-move') + '" data-act="plan-guide" data-name="' +
      esc(slot.name) + '" data-summary="' + esc(summary) + '" aria-label="' + esc(slot.name + '，' + summary + '，查看动作图解和要点') + '">' +
      exerciseThumb(exerciseGuide(db, slot.name)) +
      '<span class="plan-move-title">' + esc(slot.name) + (full ? roleTag(slot.role, slot.badge) : '') + '</span>' +
      (weight ? '<span class="num ov-w">' + esc(weight) + '</span>' : '') +
      '<span class="plan-move-info">' + esc(slot.text) + (mode !== 'first' && rest ? ' · ' + esc(rest) : '') + '</span>' +
      '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m6 3 5 5-5 5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>';
  }
  function libRows(lib, opts) {
    opts = opts || {};
    if (!lib.list.length) return '<div class="empty-tip">' + (opts.empty || '没有找到相关动作') + '</div>';
    return lib.list.map(function (x) {
      var guide = window.GZExerciseGuide.get(x.name, x);
      var right = opts.pick
        ? (x.current ? '<span class="lib-cur">当前</span>' : '') + (opts.sel === x.name ? '<span class="lib-ck">✓</span>' : '')
        : (x.custom ? '' : CHEV);
      var weight = x.equip !== '有氧' && !x.isBW;
      var recLine;
      if (opts.catalog) {
        recLine = !weight ? esc(x.recNote)
          : (x.hasBase
            ? '<span class="lib-base-tag">基线 ' + esc(x.baseWeight + ' ' + x.recUnit) + '</span>'
            : '参考 ' + esc(x.rec + ' ' + x.recUnit));
      } else {
        recLine = weight
          ? '推荐 ' + esc(x.rec + ' ' + x.recUnit) + (x.last ? ' · 上次 ' + esc(x.last + ' ' + x.recUnit) : '')
          : esc(x.recNote);
      }
      return '<div class="cell lib-row' + (opts.sel === x.name ? ' sel' : '') + '">' +
        '<button type="button" class="lib-open" data-act="' + (opts.pick ? 'swappick' : 'libdetail') + '" data-name="' + esc(x.name) + '">' +
          exerciseThumb(guide) + '<span class="lib-info"><span class="lib-n"><b>' + esc(x.name) + '</b>' + equipTag(x.equip) + '</span>' +
          '<span class="lib-s">' + esc(x.patternLabel) + ' · ' + esc(guide.primary.join('、')) + '</span>' +
          '<span class="lib-rec num">' + recLine +
          '</span></span>' + right + '</button>' +
        (!opts.pick && x.custom ? '<button type="button" class="lib-del" data-act="libdel" data-name="' + esc(x.name) + '" aria-label="删除' + esc(x.name) + '">删除</button>' : '') + '</div>';
    }).join('');
  }
  function baselineRowsHtml(db, q) {
    var all = GZ.baselineList(db);
    var kw = String(q || '').trim();
    var rows = !kw ? all : all.filter(function (b) {
      return b.name.indexOf(kw) >= 0 || (b.equip || '').indexOf(kw) >= 0 || (b.patternLabel || '').indexOf(kw) >= 0 || (b.part || '').indexOf(kw) >= 0;
    });
    if (!all.length) {
      return '<div class="empty-card"><p class="empty-card-t">还没有记录动作基线</p><p class="empty-card-s">有重量的训练动作会自动沉淀到这里，也可以在动作库中点开任意动作手动录入。</p>' +
        '<button type="button" class="btn-small accent-pill" data-act="libtab" data-v="lib">浏览动作库</button></div>';
    }
    if (!rows.length) {
      return '<div class="empty-tip">没有找到匹配的基线动作</div>';
    }
    return '<div class="list">' + rows.map(function (b) {
      var guide = exerciseGuide(db, b.name);
      var meta = [b.patternLabel, b.lastDate, b.source === 'manual' ? '手动' : ''].filter(Boolean).join(' · ');
      return '<div class="cell base-row">' +
        '<button type="button" class="base-open" data-act="libdetail" data-name="' + esc(b.name) + '">' +
          exerciseThumb(guide) +
          '<span class="base-info"><span class="base-n"><b>' + esc(b.name) + '</b>' + equipTag(b.equip) + '</span>' +
          '<span class="base-s">' + esc(meta) + '</span></span></button>' +
        '<label class="base-in-wrap"><input class="f-in num" inputmode="decimal" data-act="basew" data-name="' + esc(b.name) + '" value="' + esc(b.weightText) + '" placeholder=" " aria-label="' + esc(b.name) + '基线重量"><span class="f-u">kg</span></label>' +
      '</div>';
    }).join('') + '</div>';
  }
  function baselineCountText(db) {
    var n = Object.keys((db && db.exerciseBaselines) || {}).length;
    return n ? n + ' 个' : '练过自动记下';
  }
  function chips(items, act) {
    return '<div class="chip-row">' + items.map(function (it) {
      return '<div class="chip' + (it.on ? ' on' : '') + '" data-act="' + act + '" data-k="' + it.k + '" data-v="' + esc(it.id) + '">' + esc(it.label) + (it.n ? '<span class="chip-n">' + it.n + '</span>' : '') + '</div>';
    }).join('') + '</div>';
  }
  function fitChoices(cat) {
    var items = [{ html: cat.label, on: false, data: ' data-f="plan"' }];
    if (cat.names && cat.names.length) items.push({ html: '同模式', on: false, data: ' data-f="part"' });
    items.push({ html: '全部', on: false, data: ' data-f="all"' });
    return items;
  }

  /**
   * 读一个 JSON 键。status 区分「没有这个键」和「读失败 / 内容损坏」：
   * 后两种不能当成新用户，否则紧接着写入默认档案会把已有数据清掉。
   */
  function readJson(key) {
    var text;
    try { text = localStorage.getItem(key); }
    catch (e) { return { status: 'error', value: null }; }
    if (text == null) return { status: 'missing', value: null };
    try { return { status: 'ok', value: JSON.parse(text) }; }
    catch (e) { return { status: 'corrupt', value: null }; }
  }
  function rawLoad() { var r = readJson(KEY); return r.status === 'ok' ? r.value : null; }
  var idbPromise = null;
  function idbDb() {
    if (!idbPromise) {
      idbPromise = new Promise(function (resolve, reject) {
        if (!window.indexedDB) { reject(new Error('no idb')); return; }
        var req = indexedDB.open('seven-training', 1);
        req.onupgradeneeded = function () {
          if (!req.result.objectStoreNames.contains('kv')) req.result.createObjectStore('kv');
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { idbPromise = null; reject(req.error); };
      });
    }
    return idbPromise;
  }
  function idbPut(key, value) {
    return idbDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('kv', 'readwrite');
        var store = tx.objectStore('kv');
        if (value == null) store.delete(key); else store.put(value, key);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error || new Error('abort')); };
      });
    }).catch(function () {});
  }
  function idbGet(key) {
    return idbDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('kv', 'readonly');
        var req = tx.objectStore('kv').get(key);
        req.onsuccess = function () { resolve(req.result == null ? null : req.result); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }
  function idbGetOrNull(key) {
    return new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () { if (!done) { done = true; resolve({ timedOut: true, value: null }); } }, 1500);
      idbGet(key).then(function (v) {
        if (done) return; done = true; clearTimeout(timer); resolve({ timedOut: false, value: v == null ? null : v });
      }, function () {
        if (done) return; done = true; clearTimeout(timer); resolve({ failed: true, value: null });
      });
    });
  }
  function cloneJson(value) { return JSON.parse(JSON.stringify(value)); }
  /** 只备份成功写入的版本，避免重启从 IndexedDB 恢复已提示失败的开练或记组。 */
  function writeJson(key, value) {
    var snap = cloneJson(value);
    try { localStorage.setItem(key, JSON.stringify(snap)); } catch (e) { return false; }
    idbPut(key, snap);
    return true;
  }
  function removeJson(key) {
    try { localStorage.removeItem(key); } catch (e) {}
    idbPut(key, null);
  }
  function quarantineCorrupt() {
    try {
      var text = localStorage.getItem(KEY);
      if (text != null) localStorage.setItem(KEY + '_corrupt', text);
    } catch (e) {}
  }
  function load() {
    var read = readJson(KEY);
    var raw = read.status === 'ok' ? read.value : null;
    var had = GZ.usableDb(raw);
    var prevDays = had ? raw.daysVersion : undefined;
    // 没有可读档案时只在内存里用空默认值。不要在这里 save：读失败或 JSON 损坏会被当成新用户，把原键盖掉。
    var db = had ? raw : GZ.emptyProfile();
    db = GZ.normalize(db);
    if (had && prevDays !== db.daysVersion) {
      writeJson(KEY, JSON.parse(JSON.stringify(db)));
    }
    return db;
  }
  /** 保存到本机；用户操作产生的保存会记下配置修改时间，并在 2 秒后自动同步到云端 */
  function save(db, opt) {
    var read = readJson(KEY);
    // 本机键读不出来时不写。一次失败的读取配上一份内存空档案，会把计划、1RM 和训练记录一起清掉。
    if (read.status === 'error') return false;
    if (read.status === 'corrupt') quarantineCorrupt();
    var fromSync = opt && opt.fromSync;
    if (db && db.params && Object.prototype.hasOwnProperty.call(db.params, 'watch')) delete db.params.watch;
    if (!fromSync) { var prev = rawLoad(); if (prev && prev.params && prev.days) { prev = GZ.normalize(prev); GZ.stampConfig(prev, db); } }
    if (window.__SEVEN_FAIL_DB) return false;
    var wrote = writeJson(KEY, db);
    if (wrote && !fromSync) Sync.schedule();
    coachHistory = null;
    return wrote !== false;
  }
  var bootReady = false, restoredOpen = null, openBootUncertain = false;
  var recoveryNeeded = false, choosingFirst = false;
  /** 启动：localStorage 与 IndexedDB 里留更新的那份。只有两边都没有档案时才写入空的初始档案 */
  function boot() {
    idbPut('training_watch_v1', null);
    idbPut('gzclp_watch_v1', null);
    var read = readJson(KEY);
    var local = read.status === 'ok' ? read.value : null;
    return idbGetOrNull(KEY).then(function (got) {
      var backup = got.value;
      // 备份还没打开时，不能认定「没有档案」然后写入空的初始数据
      if ((got.timedOut || got.failed || (backup && !GZ.usableDb(backup))) && (!GZ.usableDb(local) || !local.days.length)) {
        recoveryNeeded = true;
        return;
      }
      var decision = GZ.storageDecision(read.status, local, backup || null);
      var picked = decision.db;
      if (picked && ((!picked.days.length && ((picked.records || []).length || (picked.programs || []).length)) ||
          picked.days.some(function (d) { return !d || !d.id || !Array.isArray(d.slots) || !d.slots.length; }))) {
        recoveryNeeded = true;
        return;
      }
      if (decision.writeBack && decision.db) {
        if (read.status === 'corrupt') quarantineCorrupt();
        if (!writeJson(KEY, decision.db)) recoveryNeeded = true;
      } else if (decision.db) {
        idbPut(KEY, cloneJson(decision.db));
      } else if (!decision.writeDefault) recoveryNeeded = true;
      return bootOpen().then(function () {
        if (recoveryNeeded) return;
        var db = decision.db ? GZ.normalize(cloneJson(decision.db)) : GZ.emptyProfile();
        choosingFirst = GZ.needsOnboarding(db);
        if (choosingFirst && (restoredOpen || openBootUncertain)) {
          recoveryNeeded = true;
          return;
        }
        if (decision.writeDefault && !save(db, { fromSync: true })) recoveryNeeded = true;
        if (choosingFirst && !recoveryNeeded) beginObservation();
      });
    });
  }
  function bootOpen() {
    var read = readJson(OPEN_KEY);
    var local = read.status === 'ok' ? read.value : null;
    return idbGetOrNull(OPEN_KEY).then(function (got) {
      var backup = got.timedOut ? null : got.value;
      var picked = GZ.pickOpenSession(local, backup || null);
      restoredOpen = GZ.sessionTouched(picked) ? picked : null;
      openBootUncertain = !restoredOpen && (!!got.timedOut || !!got.failed || read.status === 'error' || read.status === 'corrupt');
      if (!restoredOpen) return;
      if (read.status !== 'ok' || local !== restoredOpen) writeJson(OPEN_KEY, restoredOpen);
      else idbPut(OPEN_KEY, cloneJson(restoredOpen));
    });
  }
  function tryRestoreOpen() {
    if (!restoredOpen) return;
    var db = load();
    if (restoredOpen.programId && restoredOpen.programId !== GZ.activePid(db)) {
      if (GZ.programById(db, restoredOpen.programId) && !parkDraft(restoredOpen)) return;
      restoredOpen = null;
      removeJson(OPEN_KEY);
      return;
    }
    if (restoredOpen.recordId) {
      var stripped = JSON.parse(JSON.stringify(restoredOpen));
      stripped.recordId = null;
      stripped.createdAt = null;
      stripped.draft = null;
      stripped.day = null;
      stripped.bw = '';
      stripped.note = '';
      stripped.deload = undefined;
      stripped.date = GZ.today();
      stripped.log = null;
      stripped.gate = null;
      stripped.gates = null;
      stripped.miss = null;
      stripped.missBuffer = null;
      stripped.quickRetry = null;
      stripped.swap = null;
      stripped.rest = null;
      if (!GZ.sessionTouched(stripped)) {
        restoredOpen = null;
        removeJson(OPEN_KEY);
        return;
      }
      restoredOpen = stripped;
    }
    GZ.applyOpenSession(S.train, restoredOpen);
    // 退出前只是看过另一天的空列表时，仍回到真正填过的训练日。
    if (!S.train.log && !S.train.swap && !S.train.gate && !S.train.miss && !GZ.sessionTouched({ draft: S.train.draft })) {
      var pending = pendingTrainDay(db.days);
      if (pending) takeTrainDay(pending.id);
    }
    if (S.train.log && S.train.log.screen === 'rest') S.train.log.screen = 'work';
    syncTrainToday();
    rehydrateSwap();
    rehydrateRest();
  }
  function rehydrateSwap() {
    var sw = S.train.swap;
    if (!sw || !sw.show || !sw.slotId) return;
    var vm = trainVM(), it = null;
    (vm.items || []).forEach(function (x) { if (x.slotId === sw.slotId) it = x; });
    if (!it) { S.train.swap = null; return; }
    var keep = { q: sw.q, sel: sw.sel, scope: sw.scope, weight: sw.weight, weightTouched: !!sw.weightTouched, fit: sw.fit };
    openSwap(sw.slotId);
    var live = S.train.swap;
    if (!live) return;
    live.q = keep.q || '';
    live.scope = keep.scope || live.scope || 'once';
    if (keep.fit) live.fit = keep.fit;
    live.show = true;
    if (!keep.sel) return;
    live.sel = keep.sel;
    var sr = GZ.recommendWeight(load(), keep.sel, live.slotRole, { preferLast: true });
    live.weight = keep.weightTouched ? keep.weight : String(sr.weight);
    live.weightTouched = keep.weightTouched;
    live.recText = sr.text; live.recUnit = sr.unit; live.recNote = sr.note; live.recSourceLabel = sr.sourceLabel || ''; live.selEquip = sr.equip;
  }
  function rehydrateRest() {
    var r = S.train.rest;
    if (!r || !(r.until > Date.now())) { S.train.rest = null; return; }
    clearInterval(rest.timer); rest.timer = null;
    rest.show = true; rest.open = false; rest.until = r.until;
    rest.total = r.total || Math.max(1, Math.ceil((r.until - Date.now()) / 1000));
    rest.name = r.name || ''; rest.slot = r.slot || ''; rest.list = !!r.list;
    rest.left = Math.max(0, Math.ceil((r.until - Date.now()) / 1000));
    rest.timer = setInterval(tickRest, 250);
    companionBus('rest', { on: true });
  }
  function syncTrainToday() {
    var t = S.train;
    if (!t || t.recordId) return false;
    var nowDay = GZ.today();
    if (t.date === nowDay) return false;
    t.date = nowDay;
    return true;
  }
  /** 把还没提交的训练写到 training_open_v1。空白草稿会删掉这个键，避免盖住以后真正填过的内容 */
  function persistOpen() {
    if (!bootReady || gateOnboard()) return false;
    if (window.__SEVEN_FAIL_OPEN) return false;
    syncTrainToday();
    var t = S.train;
    if (t.day && t.draft && !t.recordId) {
      if (!t.drafts) t.drafts = {};
      t.drafts[t.day] = t.draft;
    }
    if (t.day && !t.recordId) {
      if (!t.deloads) t.deloads = {};
      if (t.deload) t.deloads[t.day] = true; else delete t.deloads[t.day];
    }
    if (rest && rest.show && rest.until > Date.now()) {
      t.rest = { until: rest.until, total: rest.total, name: rest.name || '', slot: rest.slot || '', list: !!rest.list };
    } else t.rest = null;
    t.programId = GZ.activePid(load());
    var snap = GZ.packOpenSession(t);
    if (!GZ.sessionTouched(snap)) {
      if (openBootUncertain) return true;
      removeJson(OPEN_KEY);
      return true;
    }
    openBootUncertain = false;
    return writeJson(OPEN_KEY, snap) !== false;
  }
  var LIVE_INPUT = { amrap: 1, setin: 1, '5rm': 1, reps: 1, winput: 1, logreps: 1, logw: 1, correps: 1, corw: 1, qreps: 1, qmiss: 1, gatereps: 1, swapw: 1, swapq: 1, qmw: 1, qmreps: 1 };
  /** 切到后台、刷新或离开训练页前，把还没触发 change 的输入框收进草稿 */
  function captureOpenInputs() {
    var root = document.getElementById('body');
    if (!root || S.tab !== 'train') return;
    var fields = root.querySelectorAll('input[data-act], textarea[data-act]');
    for (var i = 0; i < fields.length; i++) {
      var el = fields[i], act = el.getAttribute('data-act');
      if (!LIVE_INPUT[act]) continue;
      try { trainAct(act, el.dataset, el); } catch (e) {}
    }
  }
  function flushOpen() {
    if (!bootReady) return;
    captureOpenInputs();
    persistOpen();
  }
  /** 离开训练页时先收下输入。详情、末组次数和换动作选择留在草稿里。 */
  function leaveTrainTab() {
    if (!bootReady || S.tab !== 'train') return;
    captureOpenInputs();
    if (S.train) S.train.more = '';
    persistOpen();
  }
  function dismissSwap() {
    var sw = S.train && S.train.swap;
    if (!sw) return;
    sw.show = false;
    sw.sel = '';
    sw.q = '';
    sw.weight = '';
    sw.weightTouched = false;
  }
  function clearOpenChrome() {
    var t = S.train;
    if (!t) return;
    t.log = null;
    t.gate = null;
    t.gates = null;
    t.miss = null;
    t.missBuffer = null;
    t.quickRetry = null;
    t.closeConfirm = null;
    t.more = '';
    t.open = false;
    t.rest = null;
    dismissSwap();
    clearRestSlot();
  }

  // ================= 云同步（GitHub 私有仓库） =================
  /**
   * 离线优先：所有读写都先落本机 localStorage，同步只是在后台把本机与云端合并。
   * 云端是私有仓库里的一个 JSON 文件，通过 GitHub Contents API 读写（带 sha 防覆盖，冲突时重新合并再写）。
   * 令牌只存在本机 training_sync_v1，不进入备份文件，也不会被同步到云端。
   */
  var Sync = (function () {
    var API = 'https://api.github.com', busy = false, again = false, timer = null;
    function cfg() {
      try {
        var c = JSON.parse(localStorage.getItem(SYNC_KEY)) || null;
        if (c && (!c.path || c.path === 'gzclp-data.json')) c.path = 'training-data.json';
        if (c && ('watchErr' in c || 'watchGen' in c || 'watchAt' in c)) {
          delete c.watchErr; delete c.watchGen; delete c.watchAt;
          setCfg(c);
        }
        return c;
      } catch (e) { return null; }
    }
    function setCfg(c) { if (c) localStorage.setItem(SYNC_KEY, JSON.stringify(c)); else localStorage.removeItem(SYNC_KEY); }
    function on() { var c = cfg(); return !!(c && c.token && c.owner && c.repo); }
    function b64enc(str) { var b = new TextEncoder().encode(str), bin = ''; for (var i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(bin); }
    function b64dec(x) { var bin = atob(String(x).replace(/\s/g, '')), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new TextDecoder().decode(u); }
    function filePath(c) { return '/repos/' + encodeURIComponent(c.owner) + '/' + encodeURIComponent(c.repo) + '/contents/' + (c.path || 'training-data.json').split('/').map(encodeURIComponent).join('/'); }
    function req(c, method, path, body) {
      var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null, t = ctl ? setTimeout(function () { ctl.abort(); }, 15000) : 0;
      var headers = { 'Authorization': 'Bearer ' + c.token, 'Accept': 'application/vnd.github+json' };
      if (body) headers['Content-Type'] = 'application/json';
      return fetch(API + path, { method: method, cache: 'no-store', headers: headers, body: body ? JSON.stringify(body) : undefined, signal: ctl ? ctl.signal : undefined })
        .then(function (r) { clearTimeout(t); return r.text().then(function (tx) { var j = null; try { j = tx ? JSON.parse(tx) : null; } catch (e) {} return { status: r.status, json: j }; }); },
          function () { clearTimeout(t); return { status: 0, json: null }; });
    }
    function errMsg(st) {
      if (st === 0) return '网络不通（GitHub 在当前网络下可能不稳定），数据已保存在本机，稍后自动重试';
      if (st === 401) return '令牌无效或已过期，请在设置里更换';
      if (st === 403) return '令牌权限不足（需要该仓库的 Contents 读写），或请求过于频繁';
      if (st === 404) return '找不到这个仓库，或令牌没有这个仓库的权限';
      if (st === 'public') return '这是公开仓库，训练数据会被所有人看到。为了安全只支持私有仓库';
      if (st === 'bad') return '云端文件内容损坏，已停止同步以免覆盖，请联系开发者';
      return 'GitHub 返回错误 ' + st;
    }
    /** 一次完整同步：拉取 → 合并 → 写回本机（有变化时）→ 推送（云端不同时） */
    function run(manual) {
      var c = cfg(); if (!on()) return Promise.resolve(false);
      var gate = readJson(KEY);
      // 本机档案读不出来时不同步，避免用空档案合并后写回本机和云端
      if (gate.status === 'error' || gate.status === 'corrupt') {
        if (manual) toast('本机数据暂时读不出来，已停止同步，以免用空档案覆盖');
        return Promise.resolve(false);
      }
      if (busy) { again = true; return Promise.resolve(false); }
      busy = true; c.state = 'syncing'; setCfg(c); refresh();
      var attempt = function (n) {
        var read = req(c, 'GET', filePath(c)).then(function (g) {
          if (g.status === 404 && (c.path || 'training-data.json') === 'training-data.json') {
            return req(c, 'GET', filePath(Object.assign({}, c, { path: 'gzclp-data.json' }))).then(function (old) {
              if (old.status === 200) old.legacyFile = true;
              return old;
            });
          }
          return g;
        });
        return read.then(function (g) {
          if (g.status !== 200 && g.status !== 404) throw g.status;
          var remote = null, sha = null, rawRemoteObj = null, remoteVer = null;
          if (g.status === 200) {
            if (!g.legacyFile) sha = g.json.sha;
            try { rawRemoteObj = JSON.parse(b64dec(g.json.content)); } catch (e) { throw 'bad'; }
            if (!GZ.usableDb(rawRemoteObj)) throw 'bad';
            remoteVer = rawRemoteObj.daysVersion;
            remote = GZ.normalize(rawRemoteObj);
          }
          var rawRead = readJson(KEY);
          if (rawRead.status === 'error' || rawRead.status === 'corrupt') throw 'keep-local';
          function finish(raw) {
            var localVer = raw && raw.daysVersion, local = GZ.normalize(raw || GZ.emptyProfile()), merged = GZ.mergeDb(local, remote);
            var remoteChanged = g.status === 200 && remoteVer !== remote.daysVersion;
            var localChanged = !!(raw && localVer !== local.daysVersion);
            var pulled = !GZ.sameDb(merged, local);
            if (pulled || !raw || localChanged) save(merged, { fromSync: true });
            if (remote && GZ.sameDb(merged, remote) && !g.legacyFile && !remoteChanged) return { pulled: pulled, pushed: false, n: merged.records.length };
            var body = { message: '同步训练数据 · ' + GZ.today() + ' · ' + merged.records.length + ' 条记录', content: b64enc(JSON.stringify(merged)) };
            if (sha) body.sha = sha;
            return req(c, 'PUT', filePath(c), body).then(function (pr) {
              if ((pr.status === 409 || pr.status === 422) && n < 2) return attempt(n + 1); // 云端刚被别的设备改过：重新拉取合并
              if (pr.status !== 200 && pr.status !== 201) throw pr.status;
              return { pulled: pulled, pushed: true, n: merged.records.length };
            });
          }
          var raw = rawRead.status === 'ok' ? rawRead.value : null;
          if (GZ.usableDb(raw)) return finish(raw);
          // localStorage 是空的时先看 IndexedDB，避免用空档案去覆盖还有记录的备份
          return idbGetOrNull(KEY).then(function (got) {
            if (!got.timedOut && GZ.usableDb(got.value)) { writeJson(KEY, got.value); return finish(got.value); }
            return finish(raw);
          });
        });
      };
      return attempt(0).then(function (res) {
        c = cfg(); if (!c) { busy = false; return false; }
        c.state = 'ok'; c.lastAt = Date.now(); c.lastErr = ''; c.count = res.n; setCfg(c); busy = false;
        if (manual) toast(res.pulled ? '已同步，合并了其他设备的更新' : '已同步');
        refresh(res.pulled);
        if (again) { again = false; run(); }
        return true;
      }, function (st) {
        busy = false;
        if (st === 'keep-local') {
          c = cfg(); if (c && c.state === 'syncing') { c.state = 'ok'; setCfg(c); }
          return false;
        }
        c = cfg(); if (!c) return false;
        c.state = 'err'; c.lastErr = errMsg(st); c.errAt = Date.now(); setCfg(c);
        if (manual) toast(c.lastErr);
        refresh(false);
        return false;
      });
    }
    function schedule() { if (!on()) return; clearTimeout(timer); timer = setTimeout(function () { run(); }, 2000); }
    /** 同步完成后刷新界面：拉到新数据就重算当前页；用户正在输入时不打断 */
    function refresh(pulled) {
      var a = document.activeElement, typing = a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT');
      if (pulled) {
        choosingFirst = GZ.needsOnboarding(load());
        // 拉到其他设备的训练后，若本机还没开始填当天的训练，重新定位到「下一次该练的训练日」
        var t = S.train, d = t.draft, touched = !!t.recordId || !!t.result || (t.swap && t.swap.show);
        if (d) Object.keys(d).forEach(function (k) { var e = d[k]; if (e && (e.v !== null && e.v !== undefined || e.done || e.w !== undefined || e.ex)) touched = true; });
        if (!touched) { t.day = null; t.draft = null; t.deload = undefined; }
      }
      if (typing) return;
      if (pulled || (S.tab === 'settings' && S.settings.view !== 'lib')) render(true);
    }
    /** 首次连接：先确认仓库存在且是私有的，再做第一次同步 */
    function connect(owner, repo, token) {
      var c = { owner: owner, repo: repo, token: token, path: 'training-data.json' };
      return req(c, 'GET', '/repos/' + encodeURIComponent(owner) + '/' + encodeURIComponent(repo)).then(function (r) {
        if (r.status !== 200) return errMsg(r.status);
        if (!r.json || r.json.private !== true) return errMsg('public');
        setCfg(c);
        return run(true).then(function (ok) { return ok ? '' : (cfg() || {}).lastErr || '同步失败'; });
      });
    }
    function disconnect() { clearTimeout(timer); setCfg(null); }
    return { cfg: cfg, on: on, run: run, schedule: schedule, connect: connect, disconnect: disconnect };
  })();
  function ago(ts) {
    if (!ts) return '从未';
    var s = Math.floor((Date.now() - ts) / 1000);
    return s < 60 ? '刚刚' : s < 3600 ? Math.floor(s / 60) + ' 分钟前' : s < 86400 ? Math.floor(s / 3600) + ' 小时前' : Math.floor(s / 86400) + ' 天前';
  }
  /** 训练页顶部的备份提醒：周日提醒导出到 iCloud；没开云同步且超过 7 天没备份时每天提醒 */
  function backupNag() {
    var bk = Number(localStorage.getItem(BK) || 0), days = bk ? (Date.now() - bk) / 86400000 : 999;
    if (localStorage.getItem(BK_DISMISS) === GZ.today()) return '';
    var c = Sync.cfg(), synced = Sync.on() && c.lastAt && Date.now() - c.lastAt < 3 * 86400000;
    var sunday = new Date().getDay() === 0 && days > 6, longNo = !synced && days > 7;
    var syncErr = Sync.on() && c.state === 'err' && (!c.lastAt || Date.now() - c.lastAt > 86400000);
    // 备份提醒已按需求移除，仅保留云同步连续失败的提醒
    if (!syncErr) return '';
    var msg = syncErr ? '云同步已超过 1 天没有成功：' + c.lastErr
      : sunday ? '今天周日，导出一份备份存到 iCloud「文件」作为第二重保险'
      : (bk ? Math.floor(days) + ' 天' : '一直') + '没有备份了，数据只存在这台设备上';
    return '<div class="bk-nag"><div class="flex1"><div class="bk-t">' + (syncErr ? '同步提醒' : '备份提醒') + '</div><div class="bk-s">' + esc(msg) + '</div></div>' +
      '<span class="bk-go" data-act="' + (syncErr ? 'bkset' : 'bkexport') + '">' + (syncErr ? '去设置' : '导出') + '</span><span class="bk-x" data-act="bkdismiss">×</span></div>';
  }
  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fmtSec(s) { s = Math.max(0, s); var m = Math.floor(s / 60), r = s % 60; return m + ':' + (r < 10 ? '0' : '') + r; }
  function toast(t) { var el = document.getElementById('toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(function () { el.classList.remove('show'); }, 1800); }
  function confirmBox(title, content, ok) { if (window.confirm(title + '\n\n' + content)) ok(); }
  function roleTag(r, badge) { return '<span class="tier r-' + esc(r || 'accessory') + '">' + esc(badge || r) + '</span>'; }
  /** 计划总览的完成详情、数据 → 记录的展开行，用同一套 HTML。 */
  function sessionRows(items) {
    return '<div class="sess-list">' + items.map(function (it) {
      return '<div class="sess-row">' + roleTag(it.role, it.badge) +
        '<div class="sess-main"><span class="sess-name">' + esc(it.name) + '</span><span class="sess-sub">' + esc(it.detail) + '</span>' +
        (it.context ? '<span class="sess-ctx">' + esc(it.context) + '</span>' : '') + '</div>' +
        '<div class="sess-right"><span class="jtag" style="color:' + it.color + '">' + esc(it.j) + '</span>' +
        (it.next ? '<span class="sess-next">' + esc(it.next) + '</span>' : '') + '</div></div>';
    }).join('') + '</div>';
  }
  function equipTag(e) {
    var suffix = e === '哑铃' ? '·单只' : e === '负重' ? '·外加' : '';
    return '<span class="equip-tag eq-' + esc(e) + '">' + esc(e + suffix) + '</span>';
  }
  function seg(items, cur, act, cls) {
    return '<div class="seg ' + (cls || '') + '">' + items.map(function (it, i) {
      return '<div class="seg-i ' + (it.on !== undefined ? (it.on ? 'on' : '') : (cur === i ? 'on' : '')) + '" data-act="' + act + '" data-i="' + i + '"' + (it.data || '') + '>' + it.html + '</div>';
    }).join('') + '</div>';
  }

  var S = {
    tab: 'train',
    train: { day: null, draft: null, recordId: null, deload: undefined, date: GZ.today(), bw: '', note: '', result: null, createdAt: null },
    edit: null,
    view: { pid: null },
    plan: { ov: 0, detail: null, cycle: 0, view: '', tpl: '' }, stats: { lift: 0, day: 0, ex: null }, data: { seg: 0, gtab: 0 }, review: { tab: 0, open: {}, rules: false, filter: 'all', weekOpen: {} }, settings: { d: 0, imp: false, view: '', libTab: 'lib', pattern: '', part: '', equip: '', q: '', baseQ: '', libDetail: '' },
  };
  function gateOnboard() { return recoveryNeeded || choosingFirst; }
  // 试用观测独立于档案与备份。只留开练来源、时间、匹配结果与有效保存的记录 ID。
  var observationKey = 'training_first_session_v1';
  var startSources = { recommendation: '伙伴推荐', related: '相关方案', library: '自主选择' };
  function observe(fn) {
    try {
      var state = JSON.parse(localStorage.getItem(observationKey));
      if (!state || state.cohort !== 'new') return;
      if (fn && fn(state) !== false) localStorage.setItem(observationKey, JSON.stringify(state));
      return state;
    } catch (_) { /* 观测失败不影响训练 */ }
  }
  function beginObservation() {
    if (observe()) return;
    try {
      localStorage.setItem(observationKey, JSON.stringify({ cohort: 'new', enteredAt: Date.now(), attempts: [], saves: [] }));
    } catch (_) {}
  }
  function observeLog() {
    observe(function (state) {
      if (!state.startedAt || state.firstLogAt || !FirstSession.summary({ entries: S.train.draft }).valid) return false;
      state.firstLogAt = Date.now();
    });
  }
  function observationSummary(db) {
    var m = FirstSession.metrics(observe(), db.records);
    if (!m.eligible) return '';
    return '<details class="sec-f"><summary>本机首练统计 · 不上传</summary>开练来源 ' + (startSources[m.source] || '—') +
      ' · 未匹配 ' + m.noMatchCount + ' / ' + m.attempts +
      ' 次 · 匹配到首次记录 ' + (m.matchToFirstLogMs == null ? '—' : Math.round(m.matchToFirstLogMs / 1000) + ' 秒') +
      ' · 首练保存 ' + (m.firstSaved ? '是' : '否') + ' · 七天复练 ' + (m.repeat7d ? '是' : '否') + '</details>';
  }

  var pickerDb, maxSettings = false;
  function restoreFile() {
    var input = document.createElement('input');
    input.type = 'file'; input.accept = '.json,application/json';
    input.onchange = function () { settingsAct('impfile', {}, input); };
    input.click();
    return false;
  }
  function startFirst(id, options) {
    if (!choosingFirst || recoveryNeeded) return false;
    options = options || {};
    var raw = rawLoad();
    if (!GZ.usableDb(raw)) { recoveryNeeded = true; return true; }
    var db = GZ.normalize(raw);
    if (!GZ.needsOnboarding(db)) {
      choosingFirst = false;
      toast('已有训练计划，已回到今天');
      return true;
    }
    var def = GZ.templateDef(db, id);
    if (!def) return false;
    if (def.needsMax) { maxSettings = true; return true; }
    try {
      var program = GZ.startProgram(db, def);
      // 只保留已确认计划的训练方向和场景，用于反馈和动作替代；自选不带入之前浏览的问卷。
      if (options.intent) program.trainingIntent = options.intent;
      if (options.place) program.trainingPlace = options.place;
    } catch (e) { toast(e.message); return false; }
    if (!save(db)) { toast('未能保存计划，请检查本机存储后重试'); return false; }
    observe(function (state) {
      state.startedAt = Date.now();
      state.source = options.source || 'library';
    });
    choosingFirst = false;
    S.tab = 'train';
    resetTrain();
    openSetLog(trainVM().items[0].slotId);
    persistOpen();
    return true;
  }
  var pickerOptions = {
    start: startFirst, restore: restoreFile, catalog: GZ.templateCatalog,
    preview: function (id) { return planAct('browse', { id: id }); },
    card: function (c) { return planCard(pickerDb || load(), c); },
    exerciseRow: function (slot, mode) { return planExerciseRow(pickerDb, slot, mode); },
    detail: function (id, options) { return GZ.templatePreview(pickerDb || load(), id, options); },
    onMatch: function (matched) { observe(function (s) { s.attempts.push({ at: Date.now(), matched: matched }); }); },
    partner: function () {
      return '<svg viewBox="0 0 400 400" width="100%" aria-hidden="true">' +
        CompanionCore.frameInner('happy', 0, null, { frozen: true, size: 'L' }) + '</svg>';
    },
    refresh: function () { if (choosingFirst && !recoveryNeeded) render(); }
  };
  var introPicker = PlanPicker.create(pickerOptions), libraryPicker = PlanPicker.create(pickerOptions).library();
  function renderPicker(picker) {
    pickerDb = load();
    try { return picker.render(); } finally { pickerDb = null; }
  }
  function renderOnboarding() {
    if (recoveryNeeded) return '<h1 class="pg-title">先恢复训练数据</h1><p class="sec-f">暂时无法确认本机的档案或未完成训练。原数据已保留，请重试或从备份恢复。</p>' +
      '<button class="btn-primary" data-act="retryread">重新读取</button><button class="btn-ghost" data-act="restorefile">恢复已有数据</button>';
    if (maxSettings) return '<h1 class="pg-title">5/3/1 · 最大重量</h1><p class="sec-f">这套计划按四项最大重量计算训练重量。如果还不确定，可以返回换一套。</p>' +
      maxFields(load().params) + '<button class="btn-primary" data-act="maxback">返回计划</button>';
    return renderPicker(introPicker);
  }
  function onboardAct(act, ds, el) {
    if (act === 'retryread') { location.reload(); return false; }
    if (act === 'restorefile') return restoreFile();
    if (act === 'maxback') { maxSettings = false; return true; }
    if (act === 'param' && maxSettings) return settingsAct(act, ds, el);
    if (act === 'browse') return introPicker.show(ds.id);
    return false;
  }
  var rest = { show: false, left: 0, total: 0, name: '', timer: null };

  // ================= 多计划：数据与回顾默认看当前计划，可切换查看其他计划 =================
  /** 数据页 / 回顾页取数用：默认当前计划；切换后是该计划的只读视图（规则、训练日、记录都属于它） */
  function viewDb() {
    var db = load(), pid = S.view.pid;
    if (pid && pid !== GZ.activePid(db)) { var v = GZ.planView(db, pid); if (v) return v; }
    S.view.pid = null;
    return db;
  }
  function viewingOther() { var db = load(); return !!S.view.pid && S.view.pid !== GZ.activePid(db) && !!GZ.planView(db, S.view.pid); }
  function historyReadOnly() {
    return viewingOther() || (GZ.activeProgram(load()) || {}).status === 'ended';
  }
  /** 页面顶部的计划上下文：只有一个计划时只显示名称；多个计划时可切换查看 */
  function planBar() {
    var db = load(), L = GZ.programList(db), cur = L.filter(function (p) { return p.active; })[0] || L[0];
    if (!cur) return '';
    var viewId = viewingOther() ? S.view.pid : cur.id, v = L.filter(function (p) { return p.id === viewId; })[0] || cur;
    if (L.length <= 1) return '<div class="plan-ctx"><span class="plan-ctx-l">当前计划</span><span class="plan-ctx-n">' + esc(cur.name) + '</span></div>';
    return '<label class="plan-ctx sel"><span class="plan-ctx-l">' + (v.active ? '当前计划' : '查看计划') + '</span><select data-act="viewplan" aria-label="选择要查看的计划">' +
      L.map(function (p) { return '<option value="' + esc(p.id) + '" ' + (p.id === viewId ? 'selected' : '') + '>' + esc(p.name + ' · ' + p.statusText + (p.sessions ? ' · ' + p.sessions + ' 次' : '')) + '</option>'; }).join('') + '</select></label>' +
      (v.active ? '' : '<div class="plan-ro">正在查看「' + esc(v.name) + '」（' + esc(v.statusText) + '），只读。记录的修改与删除需要回到当前计划。<span class="btn-small" data-act="viewcur">回到当前计划</span></div>');
  }
  /** 计划栏的操作：数据页与回顾页共用 */
  function viewAct(act, el) {
    if (act === 'viewplan') { var db = load(); S.view.pid = el.value === GZ.activePid(db) ? null : el.value; S.stats.lift = 0; S.stats.day = 0; S.stats.ex = null; S.review.share = null; S.review.open = {}; S.review.filter = 'all'; S.review.weekOpen = {}; return true; }
    if (act === 'viewcur') { S.view.pid = null; S.stats.lift = 0; S.stats.day = 0; S.stats.ex = null; S.review.share = null; S.review.filter = 'all'; S.review.weekOpen = {}; return true; }
    return null;
  }

  // ================= 训练 =================
  /** 切到别的训练日之前，把这一天已经填的组次、完成选择和减载记下来 */
  function rememberTrain() {
    var t = S.train;
    if (!t.day || t.recordId) return;
    if (!t.drafts) t.drafts = {};
    if (t.draft) t.drafts[t.day] = t.draft;
    if (!t.deloads) t.deloads = {};
    if (t.deload) t.deloads[t.day] = true; else delete t.deloads[t.day];
    if (!t.focusByDay) t.focusByDay = {};
    if (t.focus) t.focusByDay[t.day] = t.focus; else delete t.focusByDay[t.day];
  }
  function takeTrainDay(day) {
    var t = S.train, db = load();
    if (!t.drafts) t.drafts = {};
    t.day = day;
    t.draft = t.drafts[day] || GZ.blankDraft(db, day);
    t.drafts[day] = t.draft;
    t.deload = t.deloads && t.deloads[day] ? true : undefined;
    if (t.focusByDay && t.focusByDay[day]) { t.focus = t.focusByDay[day]; t.focusKey = day + '|'; }
    else { t.focus = null; t.focusKey = ''; }
    t.open = true; t.more = '';
  }
  function dropTrainDay(day) {
    var t = S.train;
    if (t.drafts) delete t.drafts[day];
    if (t.deloads) delete t.deloads[day];
    if (t.focusByDay) delete t.focusByDay[day];
  }
  function pendingTrainDay(days) {
    var drafts = S.train.drafts || {};
    return days.find(function (d) { return !d.done && GZ.sessionTouched({ draft: drafts[d.id] }); });
  }
  function clearTrainDays() {
    var t = S.train;
    t.drafts = {}; t.deloads = {}; t.focusByDay = {}; t.focus = null; t.focusKey = '';
  }
  function trainVM() {
    var db = load(), t = S.train;
    if (!t.day || !GZ.dayById(db, t.day)) t.day = GZ.recommend(db).day;
    if (!t.drafts) t.drafts = {};
    if (!t.draft) t.draft = t.recordId ? GZ.blankDraft(db, t.day) : (t.drafts[t.day] || GZ.blankDraft(db, t.day));
    if (!t.recordId) t.drafts[t.day] = t.draft;
    if (!t.recordId && t.deload === undefined && t.deloads && t.deloads[t.day]) t.deload = true;
    var vm = GZ.buildTrain(db, { day: t.day, recordId: t.recordId, draft: t.draft, deload: t.deload, date: t.date || shDate() });
    vm.trainingModel = (GZ.activeProgram(db) || {}).trainingModel;
    vm.programId = GZ.activePid(db);
    return vm;
  }
  function trainingStamp(date, vm) {
    if (vm.trainingModel) return date.slice(2).replace(/-/g, '.') + ' · 第 ' + vm.week + ' 轮 · ' + vm.day;
    return Home.sessionStamp(date, vm.weekInCycle, vm.cycle, vm.day, { isNextWeek: !!vm.isNextWeek });
  }
  function entry(slot) { var d = S.train.draft; return d[slot] || (d[slot] = { v: null, done: 0 }); }

  var CHEV = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M5.2 3.2L9 7l-3.8 3.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var GEAR = '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M8.1 1.9h3.8l.3 1.95c.62.15 1.2.4 1.72.74l1.86-.76 1.86 3.22-1.56 1.26c.12.5.2 1.04.2 1.59 0 .55-.08 1.09-.2 1.59l1.56 1.26-1.86 3.22-1.86-.76a5.9 5.9 0 0 1-1.72.74L11.9 18.1H8.1l-.3-1.95a5.9 5.9 0 0 1-1.72-.74l-1.86.76-1.86-3.22 1.56-1.26A5.8 5.8 0 0 1 3.66 10c0-.55.08-1.09.2-1.59L2.3 7.15 4.16 3.93l1.86.76c.52-.34 1.1-.59 1.72-.74L8.1 1.9Z" stroke="#141414" stroke-width="1.5" stroke-linejoin="round"/><circle cx="10" cy="10" r="2.4" stroke="#141414" stroke-width="1.5"/></svg>';
  var EXPAND = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="M5 7.2l4 4 4-4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var MORE = '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="8" r="1.4"/><circle cx="8" cy="8" r="1.4"/><circle cx="13" cy="8" r="1.4"/></svg>';
  var FOLD = '<svg width="12" height="8" viewBox="0 0 10 7" fill="none" aria-hidden="true"><path d="M2 5l3-3 3 3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var EDIT_IC = '<svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M8.5 1.8l1.7 1.7-5.9 5.9-2.2.5.5-2.2 5.9-5.9z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>';
  var IC_CHEV = '<svg class="sh-chev" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" stroke="#9CA3AF" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var IC_X = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="M4.5 4.5 13.5 13.5M13.5 4.5 4.5 13.5" stroke="#141414" stroke-width="1.7" stroke-linecap="round"/></svg>';
  var IC_CHECK = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true"><circle cx="9" cy="9" r="6.75" stroke="#141414" stroke-width="1.5"/><path d="M6.2 9.1 8.1 11l3.8-3.8" stroke="#141414" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var IC_NOTE = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="M3.5 5.2h11M3.5 9h7M3.5 12.8h5" stroke="#141414" stroke-width="1.5" stroke-linecap="round"/><path d="m11.5 12.8 3-3 1.4 1.4-3 3-1.8.4.4-1.8Z" stroke="#141414" stroke-width="1.35" stroke-linejoin="round"/></svg>';
  var IC_SWAP = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="M3.5 6.2h10.5l-2.4-2.4M14.5 11.8H4l2.4 2.4" stroke="#141414" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var IC_SKIP = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="M4.2 5.2 9.4 9 4.2 12.8V5.2ZM10.4 5.2 15.2 9l-4.8 3.8V5.2Z" stroke="#141414" stroke-width="1.45" stroke-linejoin="round"/></svg>';

  function homeIdentity() {
    var pp = Share.profile(load().params.shareProfile);
    return { name: (pp.name || '').trim() || 'Seven', avatar: pp.avatar || '' };
  }
  function goalStatusText(vm) {
    if (vm.editing) return '编辑记录';
    if (vm.locked) return '已完成';
    if (vm.filled > 0) return '进行中';
    if (vm.day === vm.recommended) return '待开练';
    return '可开练';
  }
  function ensureFocus(vm) {
    var t = S.train;
    var fkey = vm.day + '|' + (t.recordId || '');
    var missing = t.focus && !vm.items.some(function (x) { return x.slotId === t.focus; });
    if (t.focusKey !== fkey || missing || !t.focus) {
      var f0 = vm.items.filter(function (x) { return !(x.skip || x.logged); })[0];
      t.focus = f0 ? f0.slotId : (vm.items[0] ? vm.items[0].slotId : null);
      t.focusKey = fkey;
      t.open = !!t.focus;
      t.more = '';
    }
  }
  function avatarFace(id) {
    if (id.avatar) return '<img class="avatar-photo" src="' + id.avatar + '" alt="">';
    return '<div class="avatar-mark" aria-hidden="true"><span></span></div>';
  }
  function homeShell(live, inner, extra) {
    var enter = (S.train && S.train._listIn) ? ' qm-list-in' : '';
    if (S.train) S.train._listIn = false;
    return '<div class="muse-home' + enter + (live ? ' session-live' : ' session-ready') + '">' +
      '<div class="home-wash" aria-hidden="true"></div>' +
      '<div class="home-scroll">' + inner + '</div></div>' + (extra || '');
  }
  function flagHtml(it) {
    if (it.sub) return '<div class="ex-flags"><span class="ex-tag sub">替换 ' + esc(it.planName) + '</span></div>';
    if (it.changeNew) return '<div class="ex-flags"><span class="ex-tag new">新动作</span></div>';
    return '';
  }
  function weightHtml(it) {
    if (it.isCardio) return '<span class="weight num">' + esc(it.weightText) + '</span><span class="unit">分钟</span>';
    if (it.isBW) return '<span class="weight num">自重</span>';
    return '<span class="weight num' + (it.manual ? ' manual' : '') + '">' + esc(it.weightText) + '</span><span class="unit">' + esc(it.unitText) + '</span>';
  }
  function setPips(it) {
    var done = it.done || 0, n = it.sets || (it.dots ? it.dots.length : 0);
    if (!n || done <= 0 || setsLogged(it)) return '';
    var h = '<span class="set-pips" aria-hidden="true">';
    for (var i = 0; i < n; i++) {
      var cls = i < done ? 'done' : (i === done ? 'next' : 'todo');
      h += '<i class="' + cls + '"></i>';
    }
    return h + '</span><span class="sets-count">' + done + ' / ' + n + ' 组</span>';
  }
  function setsLogged(it) { return !!(it.logged && it.value !== '未完成'); }
  function doneMark() { return '<span class="ex-done" aria-label="已完成"></span>'; }
  function progCap(it) {
    if (it.skip) return '已跳过';
    if (it.preview) return it.preview.judgment;
    if (setsLogged(it)) return '';
    var n = it.sets || (it.dots ? it.dots.length : 0);
    return (it.done || 0) + '/' + n + ' · 点开记组';
  }
  function followMeta(it) {
    if (it.skip) return '<span class="follow-meta">已跳过</span>';
    if (it.preview) return '<span class="follow-meta"><b style="color:' + it.preview.color + '">' + esc(it.preview.judgment) + '</b></span>';
    var w = (it.isBW || it.isCardio) ? esc(it.weightText) : '<b>' + esc(it.weightText) + '</b> ' + esc(it.unitText);
    return '<span class="follow-meta">' + w + ' · ' + esc(it.repsText) + '</span>';
  }
  function museLog(it) {
    var h = '';
    if (it.editW) {
      h += '<div class="wedit"><div class="stepper"><div class="st-btn" data-act="wstep" data-slot="' + it.slotId + '" data-d="-1">−</div>' +
        '<input class="st-val wide num" inputmode="decimal" data-act="winput" data-slot="' + it.slotId + '" value="' + it.weightText + '" placeholder=" ">' +
        '<div class="st-btn" data-act="wstep" data-slot="' + it.slotId + '" data-d="1">+</div></div><span class="f-u">' + esc(it.unitText || 'kg') + '</span><span class="we-step">每次 ' + it.wStepText + ' kg</span>' +
        (it.manual ? '<span class="link we-reset" data-act="wreset" data-slot="' + it.slotId + '">恢复 ' + (it.baseText || it.autoText) + '</span>' : '') + '</div>';
    }
    if (!it.skip) {
      if (it.inputType !== 'sets' && it.inputType !== 'fixed' && it.inputType !== 'cardio') {
        h += '<div class="dots">' + it.dots.map(function (d) {
          return '<div class="dot ' + (d.on ? 'on ' : '') + (d.amrap ? 'amrap' : '') + '" data-act="dot" data-slot="' + it.slotId + '" data-i="' + d.i + '" data-rest="' + it.rest + '" data-name="' + esc(it.name) + '">' + (d.amrap ? (d.i + 1) + '+' : d.i + 1) + '</div>';
        }).join('') + '<div class="rest-btn" data-act="rest" data-rest="' + it.rest + '" data-name="' + esc(it.name) + '">休息 ' + it.restText + '</div></div>';
      }
      if (it.inputType === 'sets') h += setsBlock(it);
      else if (it.inputType === 'linear' || it.inputType === 'wave') h += repBlock(it);
      else if (it.inputType === 'fixed') h += fixedBlock(it);
      else if (it.inputType === 'cardio') h += cardioBlock(it);
      else if (it.inputType === 'amrap') {
        h += '<div class="inrow"><div class="flex1"><div class="in-label">末组次数</div><div class="in-hint">' + esc(it.amrapHint) + '</div></div><div class="stepper">' +
          '<div class="st-btn" data-act="step" data-slot="' + it.slotId + '" data-d="-1">−</div><input class="st-val num" inputmode="numeric" data-act="amrap" data-slot="' + it.slotId + '" value="' + (it.value === null || it.value === undefined ? '' : it.value) + '" placeholder="填写次数">' +
          '<div class="st-btn" data-act="step" data-slot="' + it.slotId + '" data-d="1">+</div></div></div>';
      }
      if (it.need5RM) h += '<div class="inrow"><div class="flex1"><div class="in-label">新 5RM</div><div class="in-hint">未达标时按新 5RM 的 85% 重置</div></div><div class="mini-wrap"><input class="mini-in num" inputmode="decimal" data-act="5rm" data-slot="' + it.slotId + '" value="' + esc(it.new5RM) + '" placeholder=" " aria-label="新 5RM"><span class="f-u">kg</span></div></div>';
      if (it.inputType === 'done') {
        h += '<div class="inrow col"><div class="seg seg-done"><div class="seg-i ' + (it.value === '完成' ? 'on ok' : '') + '" data-act="done" data-slot="' + it.slotId + '" data-v="完成">全部完成</div>' +
          '<div class="seg-i ' + (it.value === '未完成' ? 'on bad' : '') + '" data-act="done" data-slot="' + it.slotId + '" data-v="未完成">未完成</div></div>';
        if (it.amrapHint) h += '<div class="in-hint">' + esc(it.amrapHint) + '</div>';
        if (it.value === '未完成') h += '<div class="subrow"><span class="in-hint">实际总次数（选填，不填则这次不计入容量）</span><input class="mini-in num" inputmode="numeric" data-act="reps" data-slot="' + it.slotId + '" value="' + esc(it.reps2) + '" placeholder="次数"></div>';
        h += '</div>';
      }
      if (it.preview) {
        var p = it.preview;
        h += '<div class="verdict"><div class="v-ic" style="background:' + p.color + '">' + p.icon + '</div><span class="v-j" style="color:' + p.color + '">' + p.judgment + '</span>' +
          (p.sub ? '<span class="v-l">不影响 ' + esc(p.origName) + ' 的进阶</span>' : it.inputType === 'cardio' ? '<div class="v-next"><span class="v-l">下次</span><span class="num v-w">' + esc(p.nextStage) + '</span></div>' : p.judgment !== '减载' ? '<div class="v-next"><span class="v-l">下次</span><span class="num v-w">' + p.nextWeight + '</span><span class="v-u">kg</span>' + (p.stageChanged ? '<span class="v-stage">· ' + p.nextStage + '</span>' : '') + '</div>' : '<span class="v-l">按减载重量完成</span>') + '</div>' +
          (p.boost && p.adaptNote ? '<div class="v-adapt"><span class="v-adapt-t">多加一档</span>' + esc(p.adaptNote) + '</div>' : '');
      }
    }
    if (it.recSourceLabel || it.manual || it.plates || it.fail > 0) {
      h += '<div class="ex-sub">' + (it.recSourceLabel ? '<span>' + esc(it.recSourceLabel) + '</span>' : '') +
        (it.manual ? '<span class="accent">已手动调整 · 建议 ' + (it.baseText || it.autoText) + ' kg</span>' : '') +
        (it.plates ? '<span>' + it.plates + '</span>' : '') +
        (it.fail > 0 ? '<span class="amber">已预警 ' + it.fail + ' 次</span>' : '') + '</div>';
    }
    return h;
  }
  function ordinalText(i) { return (i < 9 ? '0' : '') + (i + 1); }
  function weightBlock(it) {
    var u = Home.weightUnit(it);
    if (it.isCardio) return '<span class="kg num">' + esc(it.weightText) + '</span><span class="unit">' + esc(u) + '</span>';
    if (it.isBW) return '<span class="kg bw">自重</span><span class="unit is-empty" aria-hidden="true"></span>';
    return '<span class="kg num' + (it.manual ? ' manual' : '') + '">' + esc(it.weightText) + '</span><span class="unit">' + esc(u) + '</span>';
  }
  function itemBySlot(vm, slot) {
    var hit = null;
    (vm && vm.items || []).forEach(function (x) { if (x.slotId === slot) hit = x; });
    return hit;
  }
  function unitWord(it) { return it && it.isCardio ? '分钟' : '次'; }
  function goalLabel(it, index) {
    var load = it && it.loads && it.loads[index];
    if (load && load.reps != null && isNaN(Number(load.reps))) return String(load.reps);
    var reps = SL.prescribedReps(it, index);
    if (reps == null) return SL.targetOf(it, index).text;
    return SL.isAmrapIndex(it, index) ? (reps + '+') : String(reps);
  }
  function headScheme(it) {
    if (!it || it.skip) return '已跳过';
    if (it.isCardio) return Home.schemeLine(it);
    var body = (it.sets != null ? it.sets : '') + ' 组';
    var base = it.badge ? (it.badge + ' · ' + body) : body;
    var q = Home.weightQualifier(it);
    return q ? (base + ' · ' + q) : base;
  }
  function amrapPendingIndex(it) {
    var n = it && it.done || 0;
    for (var i = n; i < (it && it.sets || 0); i++) if (SL.isAmrapIndex(it, i)) return i;
    return -1;
  }
  function gateIndex(it) {
    var g = S.train.gate;
    return g && g.slot === it.slotId ? g.index : -1;
  }
  function setButtons(it) {
    var done = it.done || 0;
    var gate = gateIndex(it);
    var current = done >= it.sets ? -1 : (gate >= 0 ? gate : done);
    var h = '<div class="qm-sets">';
    for (var i = 0; i < it.sets; i++) {
      var cls = i < done ? 'done' : (i === current ? 'current' : '');
      var amrap = SL.isAmrapIndex(it, i);
      var word = i < done ? '已记下，再点取消' : (i === done || i === gate ? '待记' : '未记');
      h += '<button type="button" class="qm-set ' + cls + '" data-act="qmset" data-slot="' + it.slotId + '" data-i="' + i + '" aria-label="第 ' + (i + 1) + ' 组，' + word + (amrap ? '，末组' : '') + '"><span class="qm-node">' + (i + 1) + (amrap ? '+' : '') + '</span></button>';
    }
    return h + '</div>';
  }
  function qmQuickEditBlock(it) {
    var t = S.train, done = it.done || 0;
    if (it.skip || done >= it.sets) return '';
    var qe = t.qEdit;
    if (!qe || qe.slot !== it.slotId) return '';
    var en = entry(it.slotId);
    SL.migrate(en, it);
    var pending = en.pending || SL.defaultPending(en, it);
    if (qe.kind === 'weight' && it.canAdjust) {
      var wVal = pending.weight != null && pending.weight !== '' ? pending.weight : it.weightText;
      var wUnit = it.unitText || 'kg';
      return '<div class="qm-qedit">' +
        '<div class="qm-qedit-head"><span class="qm-qedit-k">调整重量</span><div class="qm-qedit-acts">' +
        (it.manual ? '<button type="button" class="qm-qedit-reset" data-act="qmwreset" data-slot="' + it.slotId + '">恢复建议</button>' : '') +
        '<button type="button" class="qm-qedit-done" data-act="qmqdone" data-slot="' + it.slotId + '">完成</button></div></div>' +
        '<div class="qm-qedit-ctrl"><div class="stepper">' +
        '<button type="button" class="st-btn" data-act="qmstep" data-slot="' + it.slotId + '" data-k="weight" data-d="-1" aria-label="减轻重量">−</button>' +
        '<input class="st-val work-val num" inputmode="decimal" data-act="qmw" data-slot="' + it.slotId + '" value="' + esc(wVal) + '" placeholder="0" aria-label="当前重量">' +
        '<button type="button" class="st-btn" data-act="qmstep" data-slot="' + it.slotId + '" data-k="weight" data-d="1" aria-label="增加重量">+</button>' +
        '</div><span class="qm-qedit-u">' + esc(wUnit) + '</span></div></div>';
    }
    if (qe.kind === 'reps' && !SL.isAmrapIndex(it, done)) {
      var goal = SL.prescribedReps(it, done);
      var curR = (pending.touched && pending.reps !== '' && pending.reps != null) ? pending.reps : (goal != null ? goal : '');
      var isCustom = goal != null && String(curR) !== String(goal);
      var u = unitWord(it);
      var ph = it.isCardio ? '选择分钟' : '选择次数';
      return '<div class="qm-qedit">' +
        '<div class="qm-qedit-head"><span class="qm-qedit-k">第 ' + (done + 1) + ' 组次数</span><div class="qm-qedit-acts">' +
        (isCustom ? '<button type="button" class="qm-qedit-reset" data-act="qmrepsreset" data-slot="' + it.slotId + '">恢复目标</button>' : '') +
        '<button type="button" class="qm-qedit-done" data-act="qmqdone" data-slot="' + it.slotId + '">完成</button></div></div>' +
        '<div class="qm-qedit-ctrl"><div class="stepper">' +
        '<button type="button" class="st-btn" data-act="qmstep" data-slot="' + it.slotId + '" data-k="reps" data-d="-1" aria-label="减少 1 ' + u + '">−</button>' +
        '<select class="st-val st-select work-val num' + (String(curR).trim() === '' ? ' is-empty' : '') + '" data-act="qmreps" data-slot="' + it.slotId + '" aria-label="第 ' + (done + 1) + ' 组次数">' + repSelectOptions(curR, it.isCardio, ph) + '</select>' +
        '<button type="button" class="st-btn" data-act="qmstep" data-slot="' + it.slotId + '" data-k="reps" data-d="1" aria-label="增加 1 ' + u + '">+</button>' +
        '</div><span class="qm-qedit-u">' + esc(u) + '</span></div></div>';
    }
    return '';
  }
  function instrumentBlock(it) {
    var done = it.done || 0;
    var gate = gateIndex(it);
    var idx = gate >= 0 ? gate : Math.min(done, Math.max(0, (it.sets || 1) - 1));
    var en = entry(it.slotId);
    var isCurAmrap = SL.isAmrapIndex(it, idx);
    var hasCustomReps = !it.skip && done < it.sets && gate < 0 && !isCurAmrap && en && en.pending && en.pending.touched && en.pending.reps !== '' && en.pending.reps != null;
    var goalNum = hasCustomReps ? String(en.pending.reps) : goalLabel(it, idx);
    var canTapReps = !it.skip && done < it.sets;
    var qe = S.train.qEdit;
    var rOpen = !!(canTapReps && ((qe && qe.slot === it.slotId && qe.kind === 'reps') || (isCurAmrap && gate >= 0)));
    var goalHtml = canTapReps
      ? '<button type="button" class="qm-goal is-tap' + (rOpen ? ' is-editing' : '') + (hasCustomReps ? ' is-custom' : '') + '" data-act="qmqedit" data-slot="' + it.slotId + '" data-k="reps" aria-expanded="' + (rOpen ? 'true' : 'false') + '" aria-label="快速修改第 ' + (idx + 1) + ' 组次数"><strong>' + esc(goalNum) + '</strong><small>' + unitWord(it) + '</small></button>'
      : '<p class="qm-goal"><strong>' + esc(goalNum) + '</strong><small>' + unitWord(it) + '</small></p>';
    return '<div class="qm-train"><p class="qm-stage-label">第 ' + (idx + 1) + ' 组目标</p><div class="qm-instrument">' + goalHtml + setButtons(it) + '</div></div>';
  }
  function repSelectOptions(value, isCardio, placeholder) {
    var cap = SL.repCap(isCardio ? 'cardio' : 'amrap');
    var cur = value == null ? '' : String(value).trim();
    var ph = placeholder || (isCardio ? '选择分钟' : '选择次数');
    var h = '<option value=""' + (cur === '' ? ' selected' : '') + '>' + esc(ph) + '</option>';
    for (var n = 0; n <= cap; n++) {
      var s = String(n);
      h += '<option value="' + s + '"' + (cur === s ? ' selected' : '') + '>' + s + '</option>';
    }
    return h;
  }
  function actualBlock(it, mode) {
    var buf = (S.train.gates && S.train.gates[it.slotId]) || '';
    var empty = String(buf).trim() === '';
    var dis = empty ? ' disabled' : '';
    var ph = it.isCardio ? '选择分钟' : '选择次数';
    var slotCls = 'qm-actual-slot' + (mode === 'arm' ? ' qm-arm' : ' is-on') + (mode === 'closing' ? ' is-closing' : '');
    return '<div class="' + slotCls + '"><div class="qm-actual-clip"><div class="qm-actual-pad"><div class="qm-actual"><div class="qm-actual-field"><label for="qm-actual">实际次数</label><div class="qm-entry"><select id="qm-actual" class="num qm-select' + (empty ? ' is-empty' : '') + '" data-act="qreps" data-slot="' + it.slotId + '" aria-label="实际次数">' + repSelectOptions(buf, it.isCardio, ph) + '</select><small>' + unitWord(it) + '</small></div></div>' +
      '<button type="button" class="qm-confirm' + (empty ? '' : ' is-ready') + '" data-act="qmconfirm" data-slot="' + it.slotId + '"' + dis + '>记下末组</button></div></div></div></div>';
  }
  function resultRow(it) {
    var t = S.train, done = it.done || 0;
    if (it.skip || done >= it.sets) return '';
    var gateOn = t.gate && t.gate.slot === it.slotId;
    var closing = !gateOn && t._gateClose === it.slotId;
    var resting = !!(rest.show && rest.slot === it.slotId && restLeft() > 0 && !gateOn && !closing);
    var amrap = amrapPendingIndex(it) >= 0;
    var fields = '';
    if (gateOn || closing) {
      var mode = closing ? 'closing' : (t._gateArm === it.slotId ? 'arm' : 'on');
      if (mode === 'arm') t._gateArm = '';
      if (closing) t._gateClose = '';
      fields = actualBlock(it, mode);
      if (gateOn) {
        return fields + '<div class="qm-result split"><button type="button" data-act="qmcancel" data-slot="' + it.slotId + '">取消</button><button type="button" data-act="qmincomplete" data-slot="' + it.slotId + '">未完成</button></div>';
      }
    }
    var qedit = qmQuickEditBlock(it);
    var restArm = resting && t._restArm === it.slotId;
    if (restArm) t._restArm = '';
    var h = fields + qedit + '<div class="qm-result' + (resting || !amrap ? ' split' : '') + (!resting && !amrap ? ' pair' : '') + (resting ? (restArm ? ' qm-rest-arm' : ' is-resting') : '') + '">';
    if (resting) {
      h += '<button type="button" class="qm-rest" data-act="qmrest" data-slot="' + it.slotId + '" aria-label="组间休息，打开休息页">休息 <time>' + fmtSec(restLeft()) + '</time><span aria-hidden="true"> ›</span></button>';
      h += '<button type="button" data-act="qmincomplete" data-slot="' + it.slotId + '">未完成</button>';
    } else if (amrap) {
      h += '<button type="button" data-act="qmincomplete" data-slot="' + it.slotId + '">未完成</button>';
    } else {
      var fillLabel = it.inputType === 'sets' ? '按 ' + SL.prescribedReps(it, done) + ' 次补齐' : '全部完成';
      h += '<button type="button" class="qm-all" data-act="qmall" data-slot="' + it.slotId + '">' + esc(fillLabel) + '</button>';
      h += '<button type="button" data-act="qmincomplete" data-slot="' + it.slotId + '">未完成</button>';
    }
    return h + '</div>';
  }
  function retryBanner(it) {
    var r = S.train.quickRetry;
    if (!r || r.slot !== it.slotId) return '';
    return '<div class="qm-retry"><p>未能记下，原记录还在。</p><button type="button" data-act="qmretry" data-slot="' + it.slotId + '">重试</button></div>';
  }
  function collapsedRow(it, i) {
    return '<button type="button" class="qm-row" data-act="qmexpand" data-slot="' + it.slotId + '" aria-expanded="false" aria-label="' + esc(it.name) + '，展开快速菜单' + (it.skip ? '，已跳过' : '') + '">' +
      '<span class="qm-gutter"><span class="qm-ord">' + ordinalText(i) + '</span></span>' +
      '<span class="qm-row-content"><span class="qm-ident"><span class="qm-name">' + esc(it.name) + '<span class="qm-go" aria-hidden="true">›</span></span><span class="qm-wt">' + weightBlock(it) + '</span></span>' +
      '<span class="qm-meta"><span>' + esc(it.skip ? '已跳过' : Home.listSchemeLine(it)) + '</span></span>' + flagHtml(it) + '</span></button>';
  }
  function expandedHead(it, i) {
    var region = 'qm-panel-' + it.slotId;
    var canTapW = !it.skip && it.canAdjust && (it.done || 0) < it.sets;
    var qe = S.train.qEdit;
    var wOpen = !!(canTapW && qe && qe.slot === it.slotId && qe.kind === 'weight');
    var wtHtml = canTapW
      ? '<button type="button" class="qm-wt is-tap' + (wOpen ? ' is-editing' : '') + '" data-act="qmqedit" data-slot="' + it.slotId + '" data-k="weight" aria-expanded="' + (wOpen ? 'true' : 'false') + '" aria-label="快速修改重量">' + weightBlock(it) + '</button>'
      : '<span class="qm-wt">' + weightBlock(it) + '</span>';
    return '<div class="qm-head"><button type="button" class="qm-fold" data-act="qmcollapse" data-slot="' + it.slotId + '" aria-expanded="true" aria-controls="' + region + '" aria-label="收起' + esc(it.name) + '快速菜单"><span class="qm-num">' + ordinalText(i) + '</span>' + FOLD + '</button>' +
      '<div class="qm-head-content"><div class="qm-ident"><button type="button" class="qm-head-main" data-act="qmopen" data-slot="' + it.slotId + '" aria-label="进入' + esc(it.name) + '完整记录"><span class="qm-name">' + esc(it.name) + '<span class="qm-go" aria-hidden="true">›</span></span></button>' + wtHtml + '</div>' +
      '<button type="button" class="qm-head-sub" data-act="qmopen" data-slot="' + it.slotId + '" tabindex="-1" aria-hidden="true"><span class="qm-meta"><span>' + esc(headScheme(it)) + '</span></span>' + flagHtml(it) + '</button></div></div>';
  }
  function menuBody(it, inert) {
    var region = 'qm-panel-' + it.slotId;
    var panel = '<div class="qm-panel" id="' + region + '">' + (it.skip
      ? '<div class="qm-result"><button type="button" data-act="skip" data-slot="' + esc(it.slotId) + '">恢复本动作</button></div>'
      : instrumentBlock(it) + resultRow(it) + retryBanner(it)) + '</div>';
    return '<div class="qm-body"' + (inert ? ' inert aria-hidden="true"' : '') + '><div class="qm-body-inner"><div class="qm-reveal">' + panel + '</div></div></div>';
  }
  /** 原列表顺序。同一时间只展开一行；点收起行只展开，不打开详情。 */
  function exerciseStack(vm) {
    var t = S.train, h = '<div class="qm-list">';
    var collapseSlot = t._collapse && t._collapse.slot;
    var collapseFrom = t._collapseFrom || 0;
    vm.items.forEach(function (it, i) {
      var open = !!(t.open && it.slotId === t.focus);
      var collapsing = !open && collapseSlot === it.slotId;
      var from = open && t._expandSlot === it.slotId;
      h += '<section class="qm-item' + (open ? ' is-open' : '') + (from ? ' is-from' : '') + (collapsing ? ' is-collapsing' : '') + (it.skip ? ' is-skip' : '') + '" data-slot="' + it.slotId + '" data-done="' + (it.done || 0) + '" data-sets="' + (it.sets || 0) + '"' + (collapsing ? ' data-from="' + collapseFrom + '"' : '') + '>';
      if (open) h += expandedHead(it, i) + menuBody(it, false);
      else {
        h += collapsedRow(it, i);
        if (collapsing) h += menuBody(it, true);
      }
      h += '</section>';
    });
    h += '</div><p class="qm-live" aria-live="polite">' + esc(t._announce || '') + '</p>';
    t._announce = '';
    t._expandSlot = '';
    t._collapse = null;
    t._collapseFrom = 0;
    return h;
  }
  function homeAction(vm) {
    var t = S.train;
    var editing = !!vm.editing;
    var ready = vm.total > 0 && vm.filled === vm.total;
    if (t.saveFail && !editing) {
      return '<div class="qm-foot is-retry"><p class="save-fail-note">这次训练还没记到本机。可以再试一次。</p>' +
        '<button type="button" class="home-cta" data-act="submit">完成训练</button></div>';
    }
    if (editing && ready) {
      return '<div class="qm-foot"><button type="button" class="home-cta" data-act="submit">保存修改</button></div>';
    }
    return '';
  }
  function missValues(it) {
    var t = S.train, slot = it.slotId;
    var stored = t.missBuffer && t.missBuffer[slot];
    if (stored && stored.length === it.sets) return stored.slice();
    var en = entry(slot);
    SL.migrate(en, it);
    var values = [];
    for (var i = 0; i < it.sets; i++) values.push(en.groups && en.groups[i] ? String(en.groups[i].reps) : '');
    return values;
  }
  function unsentQuick() {
    var t = S.train;
    if (!t) return false;
    if (t.gate && t.gates && String(t.gates[t.gate.slot] || '').trim()) return true;
    if (t.log && t.log.screen === 'gate' && String(t.log.gateReps || '').trim()) return true;
    if (t.miss) return true;
    return false;
  }
  function openMiss(slot) {
    var vm = trainVM(), it = itemBySlot(vm, slot), t = S.train;
    if (!it) return;
    if (!t.missBuffer) t.missBuffer = {};
    if (!t.missBuffer[slot]) t.missBuffer[slot] = missValues(it);
    t.miss = { slot: slot, values: t.missBuffer[slot].slice() };
    t._missIn = true;
    if (t.log && t.log.more) t._sheetLeave = true;
    if (t.log) t.log.more = false;
  }
  function missSheet(it) {
    if (!it) return '';
    var values = (S.train.miss && S.train.miss.slot === it.slotId && S.train.miss.values) || missValues(it);
    var ready = values.every(function (v) { return String(v).trim() !== ''; });
    var rows = '';
    var missPh = '选择';
    for (var i = 0; i < it.sets; i++) {
      var vEmpty = String(values[i] == null ? '' : values[i]).trim() === '';
      rows += '<div class="qm-miss-row"><span>第 ' + (i + 1) + ' 组</span><span class="qm-miss-target">目标 ' + esc(goalLabel(it, i)) + '</span><select class="num qm-select' + (vEmpty ? ' is-empty' : '') + '" data-act="qmiss" data-slot="' + it.slotId + '" data-i="' + i + '" aria-label="第 ' + (i + 1) + ' 组实际次数">' + repSelectOptions(values[i], it.isCardio, missPh) + '</select><small>' + unitWord(it) + '</small></div>';
    }
    var missArm = !!S.train._missIn;
    S.train._missIn = false;
    return '<div class="qm-layer mask' + (missArm ? ' qm-arm' : ' is-on') + '" data-act="missclose"><section class="qm-miss' + (missArm ? '' : ' is-on') + '" data-stop="1" role="dialog" aria-modal="true" aria-labelledby="miss-title"><div class="qm-miss-head"><h3 id="miss-title">未完成</h3><button type="button" class="qm-x" data-act="missclose" aria-label="关闭">×</button></div>' +
      '<p class="qm-miss-info">' + esc(it.name) + ' · 按实际填写，未做填 0。已记下的次数会带出来；空项不代表达标。</p>' + rows +
      '<button type="button" class="qm-miss-save' + (ready ? ' is-ready' : '') + '" data-act="misssave" data-slot="' + it.slotId + '"' + (ready ? '' : ' disabled') + '>记下未完成</button>' +
      '<p class="qm-miss-foot">先补全空项，仅记录本动作未达到目标。不是整节「完成训练」。</p></section></div>';
  }
  function moreRow(act, icon, title, sub, extra) {
    return '<button type="button" class="sh-row" data-act="' + act + '"' + (extra || '') + '><span class="sh-ic">' + icon + '</span><span class="sh-txt"><span class="sh-t">' + title + '</span><span class="sh-s">' + sub + '</span></span>' + IC_CHEV + '</button>';
  }
  function moreSheet(it) {
    var en = entry(it.slotId);
    SL.migrate(en, it);
    var idx = Math.min((en.groups || []).length, Math.max(0, it.sets - 1));
    var amrap = amrapPendingIndex(it) >= 0;
    var targetSub = amrap ? ('未记组按目标补齐，末组 ' + goalLabel(it, it.sets - 1) + ' 须填实际') : '未记组按目标补齐';
    if (it.inputType === 'sets') targetSub = '未记组按每组 ' + SL.prescribedReps(it, idx) + ' 次补齐';
    var skipLabel = it.skip ? '恢复本动作' : '跳过本动作';
    var skipSub = it.skip ? '恢复后可以继续记这一项' : '本节不做此动作，不计入完成；可再恢复';
    var slot = ' data-slot="' + it.slotId + '"';
    var sheetArm = !!S.train._sheetIn;
    S.train._sheetIn = false;
    return '<div class="qm-layer mask' + (sheetArm ? ' qm-arm' : ' is-on') + '" data-act="logmoreclose"><section class="action-sheet' + (sheetArm ? '' : ' is-on') + '" data-stop="1" role="dialog" aria-modal="true" aria-labelledby="more-actions-title"><div class="sh-grabber" aria-hidden="true"></div><div class="sh-header"><div class="sh-title-wrap"><h3 id="more-actions-title">更多操作</h3><p>' + esc(it.name) + ' · 第 ' + (idx + 1) + ' / ' + it.sets + ' 组</p></div>' +
      '<button type="button" class="qm-x sh-close" data-act="logmoreclose" aria-label="关闭更多操作">' + IC_X + '</button></div><div class="sh-body"><div class="sh-group-label">记录本动作结果</div><div class="sh-card">' +
      moreRow('logtarget', IC_CHECK, '按目标完成', esc(targetSub), slot) +
      moreRow('logincomplete', IC_NOTE, '未完成', '补填各组实际次数，不按达标记满', slot) +
      '</div><div class="sh-group-label">调整本次训练</div><div class="sh-card">' +
      moreRow('openswap', IC_SWAP, '换动作', '替换当前动作，已记组留在原动作名下', slot) +
      moreRow('skip', IC_SKIP, skipLabel, esc(skipSub), slot) +
      '</div></div></section></div>';
  }
  var BACK = '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M12.2 4.2L6.4 10l5.8 5.8" stroke="#141414" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function subpageTop(backAct, backLabel, ariaLabel, rightHtml) {
    return '<div class="sub-top"><button type="button" class="sub-back lib-back" data-act="' + backAct + '" aria-label="' + esc(ariaLabel || ('返回' + backLabel)) + '">' + BACK + '<span>' + esc(backLabel) + '</span></button>' + (rightHtml || '') + '</div>';
  }
  function submitBar(vm) {
    if (!(vm.total > 0 && vm.filled === vm.total)) return '';
    return '<div class="submit-bar"><button type="button" class="sb-btn is-ready" data-act="submit">' + (vm.editing ? '保存修改' : '完成训练') + '</button></div>';
  }

  function logCtx(vm) {
    var t = S.train, it = vm.items.filter(function (x) { return x.slotId === t.log.slot; })[0];
    if (!it) return null;
    var en = entry(it.slotId);
    SL.migrate(en, it);
    en.pending = SL.defaultPending(en, it);
    return { it: it, en: en };
  }
  function putEntry(slot, next) {
    var en = entry(slot);
    Object.keys(en).forEach(function (k) { delete en[k]; });
    Object.assign(en, next);
  }
  function resultScreen(slotId, en, fallback) {
    if (en && (en.v === '未完成' || en.miss)) return 'miss';
    var it = itemBySlot(trainVM(), slotId);
    if (it && it.preview && (it.preview.judgment === '降阶' || it.preview.judgment === '退阶' || it.preview.judgment === '重置' || it.preview.judgment === '未完成' || it.preview.judgment === '减轻')) {
      return 'miss';
    }
    return fallback || 'done';
  }
  function openSetLog(slot, forced) {
    var t = S.train, vm = trainVM(), it = vm.items.filter(function (x) { return x.slotId === slot; })[0];
    if (!it) return;
    t.focus = slot;
    t.qEdit = null;
    if (t.day) { if (!t.focusByDay) t.focusByDay = {}; t.focusByDay[t.day] = slot; t.focusKey = t.day + '|' + (t.recordId || ''); }
    var en = entry(slot); SL.migrate(en, it);
    if (t.gates && String(t.gates[slot] || '').trim() !== '') {
      var wNow = en.pending && en.pending.weightTouched && en.pending.weight != null ? en.pending.weight : SL.setWeight(it, en, (en.groups || []).length);
      en.pending = Object.assign({}, en.pending || {}, { reps: t.gates[slot], weight: wNow, touched: true });
    }
    var screen = (forced === 'rest' ? 'work' : forced) || 'work';
    if (!forced && (en.groups || []).length >= it.sets) screen = resultScreen(slot, en, 'done');
    var fromList = !t.log;
    t.log = { slot: slot, screen: screen, correct: null, quickEdit: null };
    if (fromList) t._detailIn = true;
  }
  function detailRestRow(vm, it, index) {
    if (!rest.show || !rest.until) return '';
    if (rest.slot && rest.slot !== it.slotId) return '';
    var left = restLeft();
    if (left <= 0) return '';
    var urgent = left <= 10;
    var hint = '';
    if (Coach && index > 0 && index < it.sets) {
      rest.coach = {
        programId: vm.programId, item: it, editing: vm.editing, quiet: Coach.quietDay(vm),
        date: S.train.date, day: vm.day, doneIndex: index, deload: !!vm.deload, returning: returnedTo(vm, it)
      };
      var cue = Coach.restLine(Object.assign({}, rest.coach, { urgent: urgent, hidden: coachHidden() }));
      hint = '<div class="set-coach is-rest' + (urgent ? ' is-urgent' : '') + '">' +
        '<p class="set-coach-line" data-rest-coach="1" data-urgent="' + (urgent ? '1' : '0') + '">' + esc(cue.text) + '</p></div>';
    }
    return '<div class="detail-rest' + (urgent ? ' is-urgent' : '') + '" role="status" aria-label="组间休息倒计时">' +
      '<span class="detail-rest-left">休息 <time class="rest-clock num" aria-live="polite">' + fmtSec(left) + '</time></span>' +
      '<div class="detail-rest-acts">' +
      '<button type="button" data-act="logrest" data-d="-30" aria-label="减少 30 秒">−30</button>' +
      '<button type="button" data-act="logrest" data-d="30" aria-label="增加 30 秒">+30</button>' +
      '<button type="button" class="detail-rest-skip" data-act="logrestskip">跳过</button>' +
      '</div></div>' + hint;
  }
  function dumbbellChoice(db, inLog) {
    var fixed = GZ.fixedDumbbellMode(db);
    if (fixed === null) return '';
    if (inLog) {
      if (typeof GZ.activeProgram(db).fixedDumbbells === 'boolean') return '';
      return '<div class="effort" role="group" aria-label="这套计划的哑铃重量"><p>下次有更重的哑铃吗？<span>可在计划中修改</span></p>' +
        '<div class="effort-choices load-mode"><button type="button" data-act="fixedload" data-v="fixed">保持这副</button>' +
        '<button type="button" data-act="fixedload" data-v="adjustable">可以加重</button></div></div>';
    }
    return '<button type="button" class="load-choice" data-act="fixedload" aria-pressed="' + fixed + '">' +
      (fixed ? '已固定哑铃重量 · 改为可加重' : '只有一对哑铃？固定这套计划的重量') + '</button>';
  }
  function changeDumbbells(choice) {
    var db = load(), previous = GZ.fixedDumbbellMode(db);
    var fixed = choice ? choice === 'fixed' : !previous;
    if (previous === null || !GZ.setFixedDumbbells(db, fixed) || !save(db)) {
      toast('未能保存哑铃设置，请重试');
      return false;
    }
    toast(fixed ? '保持单只重量，先练次数和控制' : '各组达标后再建议加重');
    return true;
  }
  function lastGroupFeedback(en, prescribed) {
    return '<div class="effort" role="group" aria-label="末组感受，选填">' +
      '<p>末组还能做几次？<span>' + (prescribed ? '选填，不影响加重' : '选填') + '</span></p><div class="effort-choices">' +
      [['easy', '轻松', '4 次以上'], ['steady', '刚好', '2–3 次'], ['hard', '吃力', '0–1 次']].map(function (item) {
        return '<button type="button" data-act="logeffort" data-v="' + item[0] + '" aria-pressed="' + (en.effort === item[0]) +
          '">' + item[1] + '<small>' + item[2] + '</small></button>';
      }).join('') + '</div></div>';
  }
  function finalSetPrompts(it, en, reps) {
    var sc = it.scheme || {}, target = sc.repMax || sc.reps;
    var reached = Number(reps) >= target && (en.groups || []).length === it.sets - 1 &&
      (en.groups || []).every(function (g) { return Number(g.reps) >= target; });
    var effort = it.askEffort || reached || en.effort ? lastGroupFeedback(en, it.prescribedLoad) : '';
    return effort + (reached && it.equip === '哑铃' ? dumbbellChoice(load(), true) : '');
  }
  function renderSetLog(vm) {
    var ctx = logCtx(vm); if (!ctx) { S.train.log = null; return renderTrain(); }
    var t = S.train, it = ctx.it, en = ctx.en, screen = (t.log.screen === 'rest' ? 'work' : t.log.screen) || 'work';
    var index = (en.groups || []).length;
    var target = SL.targetOf(it, Math.min(index, it.sets - 1));
    var pending = en.pending || SL.defaultPending(en, it);
    var stamp = trainingStamp(t.date, vm);
    var enter = t._detailIn ? ' qm-enter' : '';
    t._detailIn = false;
    var h = '<div class="set-screen' + enter + ' screen-' + screen + '">';
    h += '<div class="set-wash" aria-hidden="true"></div>';
    var backAct = screen === 'correct' ? 'logwork' : 'logback';
    var listBackText = vm.isNextWeek ? '返回下周列表' : '返回今日列表';
    var backLabel = screen === 'correct' ? '取消更正，回到这一组' : listBackText;
    var showTopMeta = screen === 'work' || screen === 'correct' || screen === 'gate';
    h += '<div class="set-top"><button type="button" class="back-btn" data-act="' + backAct + '" aria-label="' + backLabel + '">' + BACK + '</button>';
    if (showTopMeta) h += '<p class="set-meta' + (vm.isNextWeek ? ' is-next-week' : '') + '">' + esc(stamp) + '</p>';
    h += '</div>';
    h += '<div class="set-scroll">';
    if (screen === 'done' || screen === 'miss') {
      var p = it.preview;
      var nxt = Home.nextExercise(vm, it.slotId);
      var exCue = Coach ? Coach.exerciseLine({ date: t.date, day: vm.day, slotId: it.slotId, item: it, screen: screen,
        programId: vm.programId, editing: vm.editing, hidden: coachHidden(), quiet: Coach.quietDay(vm), deload: !!vm.deload }) : null;
      var exEv = 'ex:' + t.date + ':' + vm.day + ':' + it.slotId + ':' + (it.done || 0) + ':' + (it.value != null ? it.value : '') + ':' + screen;
      if (exCue) {
        h += '<div class="set-coach is-' + screen + ' mood-' + exCue.mood + '">' +
          '<div class="set-coach-slot" id="companionSlot" data-comp-size="M" data-comp-scene="' + screen + '" data-comp-mood="' + exCue.mood + '" data-comp-event="' + esc(exEv) + '" aria-hidden="true"></div>' +
          '<p class="set-coach-line">' + esc(exCue.text) + '</p></div>';
      }
      h += '<p class="' + (screen === 'miss' ? 'miss-kicker' : 'done-kicker') + '">' + (screen === 'miss' ? '未达到目标' : '本动作已记下') + '</p><h2 class="set-name">' + esc(it.name) + '</h2>';
      h += '<p class="set-scheme">' + esc(Home.schemeLine(it)) + '</p>';
      h += logDots(it, en, it.sets);
      h += '<div class="set-log">';
      (en.groups || []).forEach(function (g, i) {
        var note = g.correctedFrom != null ? '已更正（原 ' + g.correctedFrom + ' 次）' : '';
        h += '<button type="button" class="set-log-row" data-act="logfix" data-i="' + i + '"><span>第 ' + (i + 1) + ' 组</span><b>' + esc(g.weight) + ' kg × ' + esc(g.reps) + '</b><span class="fix">' + (note || '更正') + '</span></button>';
      });
      h += '</div>';
      if (p) {
        h += '<div class="engine-card"><div class="engine-j">' + esc(p.judgment) + '</div>';
        var nextLoad = it.isCardio || it.isBW ? '' : '<b>' + esc(p.nextWeight) + '</b> ' + esc(it.unitText) + ' · ';
        h += '<div class="engine-next">' + (p.sub ? '本次替换不影响原动作进阶' : '下次练这个动作 · ' + nextLoad + esc(p.nextStage)) + '</div>';
        if (p.adaptNote) h += '<p>' + esc(p.adaptNote) + '</p>';
        h += '</div>';
      }
      h += '</div><div class="log-bottom">';
      if (nxt) h += '<button type="button" class="home-cta" data-act="lognext" data-slot="' + nxt.slotId + '">下一动作 · ' + esc(Home.shortLift(nxt.name)) + '</button>';
      else h += '<button type="button" class="home-cta" data-act="logback">' + listBackText + '</button>';
      if (nxt) h += '<button type="button" class="text-link" data-act="logback">' + listBackText + '</button>';
      h += '</div>';
    } else if (screen === 'correct') {
      var ci = t.log.correct || 0;
      var g = (en.groups || [])[ci] || { reps: 0, weight: it.weight };
      var shownReps = en.correctPending && en.correctPending.reps != null ? en.correctPending.reps : g.reps;
      var shownW = en.correctPending && en.correctPending.weight != null ? en.correctPending.weight : g.weight;
      h += '<h2 class="set-name">更正第 ' + (ci + 1) + ' 组</h2>';
      h += '<p class="set-scheme">' + esc(it.name) + ' · ' + esc(Home.schemeLine(it)) + '</p>';
      var corOk = shownReps != null && String(shownReps).trim() !== '';
      h += '<div class="origin-card"><span>原记录</span><b>' + esc(g.weight) + ' kg × ' + esc(g.correctedFrom != null ? g.correctedFrom : g.reps) + ' 次</b></div>';
      h += '<div class="correct-panel"><p class="block-label">更正次数</p>' + stepperHtml('correps', shownReps, it.isCardio ? '分钟' : '次') + '</div>';
      h += '<div class="correct-panel"><p class="block-label">重量</p>' + stepperHtml('corw', shownW, it.unitText || 'kg') + '</div>';
      h += '<p class="hint">保存后会标明已更正，并按更正后的记录重新计算进阶。</p>';
      h += '</div><div class="log-bottom">';
      h += '<button type="button" class="home-cta" data-act="logcorrectsave"' + (corOk ? '' : ' disabled') + '>保存更正</button>';
      h += '<div class="home-links">';
      if (ci === (en.groups || []).length - 1) h += '<button type="button" data-act="logundo">撤销这一组</button><i></i>';
      h += '<button type="button" data-act="logwork">返回</button></div></div>';
    } else if (screen === 'fail') {
      var fail = t.log.fail || { index: index, reps: pending.reps, weight: pending.weight };
      h += '<h2 class="set-name">第 ' + (fail.index + 1) + ' 组还没有记到本机</h2>';
      h += '<p class="hint">本机写入没有成功。不是云同步问题。你刚填的重量和次数都还在，可以再试一次。</p>';
      h += '<div class="origin-card"><span>仍保留的输入</span><b>' + esc(fail.weight) + ' kg × ' + esc(fail.reps) + ' 次</b><span>' + esc(it.name) + ' · 第 ' + (fail.index + 1) + ' 组</span></div>';
      h += '</div><div class="log-bottom">';
      h += '<button type="button" class="home-cta" data-act="logretry">再试一次</button>';
      h += '<button type="button" class="text-link" data-act="logwork">先留在本页</button></div>';
    } else if (screen === 'gate') {
      var rawGate = t.log.gateReps || '';
      var gateOk = String(rawGate).trim() !== '';
      var gateIdx = amrapPendingIndex(it);
      if (gateIdx < 0) gateIdx = Math.max(0, it.sets - 1);
      h += '<h2 class="set-name">' + esc(it.name) + '</h2>';
      h += '<p class="set-scheme">' + esc(Home.schemeLine(it)) + '</p>';
      h += '<p class="block-label">第 ' + (gateIdx + 1) + ' 组目标 ' + esc(goalLabel(it, gateIdx)) + ' ' + unitWord(it) + '</p>';
      h += '<div class="qm-actual detail"><div class="qm-actual-field"><label for="gate-actual">实际次数</label><div class="qm-entry"><select id="gate-actual" class="num qm-select' + (gateOk ? '' : ' is-empty') + '" data-act="gatereps" data-slot="' + it.slotId + '" aria-label="实际次数">' + repSelectOptions(rawGate, it.isCardio, it.isCardio ? '选择分钟' : '选择次数') + '</select><small>' + unitWord(it) + '</small></div></div></div>';
      h += '<p class="hint">未记的组按目标补齐。末组按你填的实际记下，不会预填目标。</p>';
      h += '</div><div class="log-bottom">';
      h += '<button type="button" class="home-cta" data-act="gateconfirm" data-slot="' + it.slotId + '"' + (gateOk ? '' : ' disabled') + '>记下末组</button>';
      h += '<button type="button" class="more-btn" data-act="gatecancel">取消</button></div>';
    } else {
      var cur = t.log && t.log.hold != null ? t.log.hold : Math.min(index, it.sets - 1);
      var amrap = SL.isAmrapIndex(it, cur);
      var showReps = t.log && t.log.hold != null ? (t.log.holdReps || '') : pending.reps;
      var viewTarget = SL.targetOf(it, cur);
      h += '<div class="set-head"><h2 class="set-name">' + esc(it.name) + '</h2><p class="set-scheme">' + esc(Home.schemeLine(it)) + '</p></div>';
      if (screen === 'work' && !(t.miss && t.miss.slot === it.slotId)) {
        var guide = exerciseGuide(load(), it.name);
        h += '<div class="ex-guide ex-log-guide">' + exerciseStage(guide, true) +
          '<details class="ex-tips"><summary>要点' + EXPAND + '</summary>' + exerciseCues(guide) + '</details></div>';
      }
      h += '<div class="set-path-wrap">' + logDots(it, en, cur) + '<p class="path-cap">第 ' + (cur + 1) + ' / ' + it.sets + ' 组</p></div>';
      h += detailRestRow(vm, it, index);
      var repUnit = it.isCardio ? '分钟' : '次';
      var repEmpty = showReps == null || String(showReps).trim() === '';
      var repPh = it.isCardio ? '选择分钟' : '选择次数';
      var wUnit = it.unitText || 'kg';
      var wVal = pending.weight == null ? '' : pending.weight;
      var qEdit = t.log && t.log.quickEdit || null;
      var canTapW = !it.isCardio && !!it.canAdjust;
      if (qEdit === 'weight' && !canTapW) qEdit = null;
      if (qEdit === 'reps' && amrap) qEdit = null;
      h += '<div class="rep-panel">';
      if (amrap) {
        var targetText = (t.log && t.log.iconHint)
          ? '末组请填实际次数'
          : ('目标 <em>' + esc(viewTarget.text) + '</em> ' + repUnit);
        h += '<div class="work-card is-amrap">';
        if (!it.isCardio) {
          h += '<div class="work-row work-weight"><div class="work-label"><span class="work-k">重量</span></div>';
          if (canTapW) {
            h += '<button type="button" class="work-ctrl is-static is-tap' + (qEdit === 'weight' ? ' is-editing' : '') + '" data-act="logqedit" data-k="weight" aria-expanded="' + (qEdit === 'weight' ? 'true' : 'false') + '" aria-label="快速修改重量">' +
              '<span class="work-static num' + (it.manual ? ' is-custom' : '') + '">' + esc(wVal) + '</span><span class="work-static-u">' + esc(wUnit) + '</span><span class="work-edit-ic" aria-hidden="true">' + EDIT_IC + '</span></button>';
          } else {
            h += '<div class="work-ctrl is-static">' +
              (it.isBW ? '<span class="work-static">自重</span>' : '<span class="work-static num">' + esc(wVal) + '</span><span class="work-static-u">' + esc(wUnit) + '</span>') +
              '</div>';
          }
          h += '</div>';
          if (qEdit === 'weight') {
            h += '<div class="work-qedit"><div class="work-qedit-head"><span class="work-qedit-k">调整重量</span><div class="work-qedit-acts">' +
              (it.manual ? '<button type="button" class="work-qedit-reset" data-act="logwreset">恢复建议</button>' : '') +
              '<button type="button" class="work-qedit-done" data-act="logqdone">完成</button></div></div>' +
              '<div class="work-qedit-ctrl"><div class="stepper">' +
              '<button type="button" class="st-btn" data-act="logstep" data-k="logw" data-d="-1" aria-label="减轻重量">−</button>' +
              '<input class="st-val work-val num" inputmode="decimal" data-act="logw" value="' + esc(wVal) + '" placeholder="0" aria-label="当前重量">' +
              '<button type="button" class="st-btn" data-act="logstep" data-k="logw" data-d="1" aria-label="增加重量">+</button>' +
              '</div><span class="work-static-u">' + esc(wUnit) + '</span></div></div>';
          }
        }
        h += '<div class="work-row work-reps"><div class="work-label"><span class="work-k">实际次数</span><span class="work-sub target">' + targetText + '</span></div>' +
          '<div class="work-ctrl"><select class="st-val st-select work-val num' + (repEmpty ? ' is-empty' : '') + '" data-act="logreps" aria-label="实际次数">' + repSelectOptions(repEmpty ? '' : showReps, it.isCardio, repPh) + '</select><span class="work-static-u">' + esc(repUnit) + '</span></div></div>';
        h += '</div>';
        if (t.log && t.log.iconHint) h += '<p class="hint">' + esc(SL.ICON_HINT) + '</p>';
        else h += '<p class="hint">至少 ' + esc(viewTarget.reps) + ' 次。按实际完成填写，多做如实记录。</p>';
      } else {
        var goalVal = viewTarget.reps != null && viewTarget.reps !== '' ? viewTarget.reps : (viewTarget.text || '');
        var hasCustomR = !!(pending.touched && !repEmpty);
        var displayReps = hasCustomR ? showReps : (goalVal !== '' ? goalVal : showReps);
        var repsCustom = hasCustomR && String(displayReps) !== String(goalVal);
        h += '<div class="work-card is-readonly"><div class="work-info-grid' + (it.isCardio ? ' is-single' : '') + '">';
        if (!it.isCardio) {
          if (canTapW) {
            h += '<button type="button" class="work-info-cell is-tap' + (qEdit === 'weight' ? ' is-editing' : '') + '" data-act="logqedit" data-k="weight" aria-expanded="' + (qEdit === 'weight' ? 'true' : 'false') + '" aria-label="快速修改当前重量">' +
              '<span class="work-info-k">当前重量<span class="work-edit-ic" aria-hidden="true">' + EDIT_IC + '</span></span>' +
              '<div class="work-info-val"><span class="work-info-n num' + (it.manual ? ' is-custom' : '') + '" data-live="w">' + esc(wVal) + '</span><span class="work-info-u">' + esc(wUnit) + '</span></div></button>';
          } else {
            h += '<div class="work-info-cell"><span class="work-info-k">' + (it.isBW ? '负重' : '当前重量') + '</span>' +
              '<div class="work-info-val">' +
              (it.isBW ? '<span class="work-info-n">自重</span>' : '<span class="work-info-n num">' + esc(wVal) + '</span><span class="work-info-u">' + esc(wUnit) + '</span>') +
              '</div></div>';
          }
        }
        h += '<button type="button" class="work-info-cell is-tap' + (qEdit === 'reps' ? ' is-editing' : '') + '" data-act="logqedit" data-k="reps" aria-expanded="' + (qEdit === 'reps' ? 'true' : 'false') + '" aria-label="快速修改本组次数">' +
          '<span class="work-info-k">' + (it.isCardio ? '本组目标' : '本组次数') + '<span class="work-edit-ic" aria-hidden="true">' + EDIT_IC + '</span></span>' +
          '<div class="work-info-val"><span class="work-info-n num' + (repsCustom ? ' is-custom' : '') + '" data-live="r">' + esc(displayReps) + '</span><span class="work-info-u">' + esc(repUnit) + '</span></div></button>';
        h += '</div>';
        if (qEdit === 'weight') {
          h += '<div class="work-qedit"><div class="work-qedit-head"><span class="work-qedit-k">调整重量</span><div class="work-qedit-acts">' +
            (it.manual ? '<button type="button" class="work-qedit-reset" data-act="logwreset">恢复建议</button>' : '') +
            '<button type="button" class="work-qedit-done" data-act="logqdone">完成</button></div></div>' +
            '<div class="work-qedit-ctrl"><div class="stepper">' +
            '<button type="button" class="st-btn" data-act="logstep" data-k="logw" data-d="-1" aria-label="减轻重量">−</button>' +
            '<input class="st-val work-val num" inputmode="decimal" data-act="logw" value="' + esc(wVal) + '" placeholder="0" aria-label="当前重量">' +
            '<button type="button" class="st-btn" data-act="logstep" data-k="logw" data-d="1" aria-label="增加重量">+</button>' +
            '</div><span class="work-static-u">' + esc(wUnit) + '</span></div></div>';
        } else if (qEdit === 'reps') {
          h += '<div class="work-qedit"><div class="work-qedit-head"><span class="work-qedit-k">调整本组次数</span><div class="work-qedit-acts">' +
            (repsCustom ? '<button type="button" class="work-qedit-reset" data-act="logrepsreset">恢复目标</button>' : '') +
            '<button type="button" class="work-qedit-done" data-act="logqdone">完成</button></div></div>' +
            '<div class="work-qedit-ctrl"><div class="stepper">' +
            '<button type="button" class="st-btn" data-act="logstep" data-k="logreps" data-d="-1" aria-label="减少 1 ' + repUnit + '">−</button>' +
            '<select class="st-val st-select work-val num' + (String(displayReps).trim() === '' ? ' is-empty' : '') + '" data-act="logreps" aria-label="本组次数">' + repSelectOptions(displayReps, it.isCardio, repPh) + '</select>' +
            '<button type="button" class="st-btn" data-act="logstep" data-k="logreps" data-d="1" aria-label="增加 1 ' + repUnit + '">+</button>' +
            '</div><span class="work-static-u">' + esc(repUnit) + '</span></div></div>';
        }
        h += '</div>';
      }
      h += '</div>';
      var samePrev = index > 0 && en.groups.every(function (g) { return g.reps === en.groups[0].reps && g.weight === en.groups[0].weight; });
      if (amrap && samePrev) {
        h += '<div class="set-log"><button type="button" class="set-log-row" data-act="logfix" data-i="' + (index - 1) + '"><span>第 1–' + index + ' 组</span><b>均 ' + esc(en.groups[0].weight) + ' kg × ' + esc(en.groups[0].reps) + '</b><span class="fix">更正</span></button></div>';
      } else if ((en.groups || []).length) {
        h += '<div class="set-log">';
        en.groups.forEach(function (g, i) {
          var note = g.correctedFrom != null ? '已更正（原 ' + g.correctedFrom + ' 次）' : '';
          h += '<button type="button" class="set-log-row" data-act="logfix" data-i="' + i + '"><span>第 ' + (i + 1) + ' 组</span><b>' + esc(g.weight) + ' kg × ' + esc(g.reps) + '</b><span class="fix">' + (note || '更正') + '</span></button>';
        });
        h += '</div>';
      }
      if (vm.trainingModel && !t.recordId && !it.sub && !en.ex && !vm.deload && screen === 'work') {
        if (cur === it.sets - 1 && (it.inputType === 'sets' || it.inputType === 'linear')) {
          h += '<div id="finalSetPrompts">' + finalSetPrompts(it, en, showReps) + '</div>';
        }
      }
      h += '</div><div class="log-bottom">';
      var can = !amrap || !repEmpty;
      h += '<button type="button" class="home-cta" data-act="logsave"' + (can ? '' : ' disabled') + '>记下第 ' + (cur + 1) + ' 组</button>';
      h += '<div class="more-wrap"><button type="button" class="more-btn" data-act="logmore" aria-haspopup="dialog" aria-expanded="' + (t.log.more ? 'true' : 'false') + '">' + MORE + '<span>更多</span></button></div>';
      h += '</div>';
    }
    h += '</div>';
    if (t.log.more && screen === 'work') h += moreSheet(it);
    if (t.closeConfirm && t.closeConfirm.slot === it.slotId) h += closeConfirmSheet();
    if (t.miss && t.miss.slot === it.slotId) h += missSheet(it);
    return h;
  }
  function logDots(it, en, current) {
    var h = '<div class="set-path" role="list">';
    var logged = (en.groups || []).length;
    for (var i = 0; i < it.sets; i++) {
      var done = i < logged;
      var now = !done && i === current;
      var amrap = SL.isAmrapIndex(it, i) && !done;
      var label = (i + 1) + (amrap ? '+' : '');
      var state = done ? '已记下，再点取消' : (now ? '当前' : '未记');
      h += '<button type="button" class="sp ' + (done ? 'done' : (now ? 'now' : '')) + '" data-act="logdot" data-i="' + i + '" aria-label="第 ' + (i + 1) + ' 组，' + state + (amrap ? '，末组' : '') + '">';
      h += '<span class="dot" aria-hidden="true"></span><span class="lab">' + label + '</span></button>';
    }
    return h + '</div>';
  }
  /** 关掉详情前，把末组输入收进这一项的 pending，避免随后的空白快照把次数删掉 */
  function foldLogInputs() {
    var log = S.train && S.train.log;
    if (!log || !log.slot || !S.train.draft) return;
    var reps = null;
    if (log.hold != null && log.holdReps != null && String(log.holdReps).trim() !== '') reps = log.holdReps;
    else if (log.gateReps != null && String(log.gateReps).trim() !== '') reps = log.gateReps;
    if (reps == null) return;
    var en = entry(log.slot);
    en.pending = Object.assign({}, en.pending || {}, { reps: reps, touched: true });
    if (S.train.gate && S.train.gate.slot === log.slot) {
      if (!S.train.gates) S.train.gates = {};
      S.train.gates[log.slot] = String(reps);
    }
  }
  function syncOpenDraftSlots(list, opts) {
    opts = opts || {};
    var t = S.train;
    if (!t || t.recordId || !list || !list.length) return;
    var touched = false;
    list.forEach(function (target) {
      var buckets = [];
      if (t.draft && t.day === target.dayId && t.draft[target.slotId]) buckets.push(t.draft[target.slotId]);
      if (t.drafts && t.drafts[target.dayId] && t.drafts[target.dayId][target.slotId] && buckets.indexOf(t.drafts[target.dayId][target.slotId]) < 0) {
        buckets.push(t.drafts[target.dayId][target.slotId]);
      }
      buckets.forEach(function (de) {
        if (!de || de.ex) return;
        if (opts.swap) {
          if (!(de.groups && de.groups.length)) {
            delete de.w;
            de.pending = null;
            touched = true;
          }
          return;
        }
        if (opts.clearW || target.cleared) {
          if (de.w != null) { delete de.w; touched = true; }
        } else if (target.weight != null) {
          if (de.w !== target.weight) { de.w = target.weight; touched = true; }
        }
        if (de.pending) {
          if (target.weight != null) de.pending.weight = target.weight;
          de.pending.weightTouched = false;
          touched = true;
        }
      });
    });
    if (touched && opts.persist) persistOpen();
  }
  function syncParamChangeToOpenDraft() {
    var t = S.train;
    if (!t || t.recordId) return;
    var touched = false;
    function sweep(d) {
      if (!d || typeof d !== 'object') return;
      Object.keys(d).forEach(function (k) {
        var de = d[k];
        if (!de || de.ex || !de.pending || de.pending.weightTouched) return;
        delete de.pending.weight;
        touched = true;
      });
    }
    sweep(t.draft);
    if (t.drafts) Object.keys(t.drafts).forEach(function (day) { sweep(t.drafts[day]); });
    if (touched) persistOpen();
  }
  function syncWeightToPlan(vm, it, en, weight, opts) {
    opts = opts || {};
    var t = S.train;
    if (!vm || !it || !en || t.recordId || vm.editing || vm.deload || it.sub || en.ex || !it.canAdjust || it.inputType === 'wave') return;
    var db = load();
    var res = opts.reset
      ? GZ.clearSlotAdjust(db, vm.day, it.slotId)
      : GZ.adjustSlot(db, vm.day, it.slotId, weight);
    if (!res || res.error) return;
    if (res.changed) save(db);
    if (res.synced && res.synced.length) {
      syncOpenDraftSlots(res.synced, { clearW: true });
    }
  }
  function normalizeLogWeight(ctx, vm) {
    if (!ctx || !ctx.en || !ctx.en.pending || ctx.it.inputType === 'wave') return;
    var clean = SL.syncWeight(ctx.en, ctx.it, ctx.en.pending.weight);
    if (clean == null) {
      var idx = Math.min((ctx.en.groups || []).length, Math.max(0, (ctx.it.sets || 1) - 1));
      ctx.en.pending.weight = SL.setWeight(ctx.it, ctx.en, idx);
    } else {
      ctx.en.pending.weight = clean;
      syncWeightToPlan(vm || trainVM(), ctx.it, ctx.en, clean);
    }
    ctx.en.pending.weightTouched = ctx.en.w != null;
  }
  function logField(key, value) {
    var vm = trainVM(), ctx = logCtx(vm); if (!ctx) return false;
    if (key === 'reps' && S.train.log && S.train.log.hold != null) {
      S.train.log.holdReps = value;
      return false;
    }
    ctx.en.pending = ctx.en.pending || SL.defaultPending(ctx.en, ctx.it);
    var prevVal = ctx.en.pending[key];
    ctx.en.pending[key] = value;
    if (key === 'reps') {
      ctx.en.pending.touched = true;
      var liveR = document.querySelector('.set-screen [data-live=r]');
      if (liveR && String(value).trim() !== '') {
        var idxR = Math.min((ctx.en.groups || []).length, Math.max(0, (ctx.it.sets || 1) - 1));
        var gR = SL.prescribedReps(ctx.it, idxR);
        liveR.textContent = value;
        liveR.classList.toggle('is-custom', gR != null && String(value) !== String(gR));
      }
    }
    if (key === 'weight') {
      if (String(value) !== String(prevVal)) ctx.en.pending.weightTouched = true;
      var clean = SL.syncWeight(ctx.en, ctx.it, value);
      if (clean != null) syncWeightToPlan(vm, ctx.it, ctx.en, clean);
      var idx = Math.min((ctx.en.groups || []).length, Math.max(0, (ctx.it.sets || 1) - 1));
      var shownW = clean != null ? GZ.fmtW(clean) : GZ.fmtW(SL.setWeight(ctx.it, ctx.en, idx));
      var big = document.querySelector('.set-screen .big-kg');
      if (big) big.textContent = shownW;
      var liveW = document.querySelector('.set-screen [data-live=w], .set-screen .work-weight .work-static');
      if (liveW) liveW.textContent = shownW;
    }
    return false;
  }
  function qmField(slot, key, value) {
    var vm = trainVM(), it = itemBySlot(vm, slot); if (!it) return false;
    var en = entry(slot); SL.migrate(en, it);
    en.pending = en.pending || SL.defaultPending(en, it);
    if (key === 'reps') {
      en.pending.reps = value;
      en.pending.touched = true;
      var goalEl = document.querySelector('.qm-item[data-slot="' + slot + '"] .qm-goal');
      var strongEl = goalEl && goalEl.querySelector('strong');
      if (strongEl && String(value).trim() !== '') {
        var goal = SL.prescribedReps(it, Math.min((en.groups || []).length, Math.max(0, (it.sets || 1) - 1)));
        strongEl.textContent = value;
        goalEl.classList.toggle('is-custom', goal != null && String(value) !== String(goal));
      }
    }
    if (key === 'weight') {
      var prevW = en.pending.weight;
      en.pending.weight = value;
      if (String(value) !== String(prevW)) en.pending.weightTouched = true;
      var clean = SL.syncWeight(en, it, value);
      if (clean != null) syncWeightToPlan(vm, it, en, clean);
      var idx = Math.min((en.groups || []).length, Math.max(0, (it.sets || 1) - 1));
      var kgEl = document.querySelector('.qm-item[data-slot="' + slot + '"] .qm-wt .kg');
      if (kgEl) kgEl.textContent = clean != null ? GZ.fmtW(clean) : GZ.fmtW(SL.setWeight(it, en, idx));
    }
    return false;
  }
  function qmStep(slot, key, delta) {
    var vm = trainVM(), it = itemBySlot(vm, slot); if (!it) return false;
    var en = entry(slot); SL.migrate(en, it);
    var bag = en.pending || (en.pending = SL.defaultPending(en, it));
    if (key === 'reps') {
      var goal = SL.prescribedReps(it, Math.min((en.groups || []).length, Math.max(0, (it.sets || 1) - 1)));
      var base = bag.reps === '' || bag.reps == null ? (goal != null ? goal : 0) : Number(bag.reps);
      bag.reps = SL.clampReps((isNaN(base) ? 0 : base) + Number(delta), it.inputType);
      bag.touched = true;
    } else {
      var dir = Number(delta) < 0 ? -1 : 1;
      var curW = bag.weight === '' || bag.weight == null || isNaN(Number(bag.weight)) ? it.weight : Number(bag.weight);
      bag.weight = GZ.nudgeWeight(it.name, it.equip, curW, dir, it.wStep);
      SL.syncWeight(en, it, bag.weight);
      syncWeightToPlan(vm, it, en, bag.weight);
      bag.weightTouched = it.inputType === 'wave' ? true : (en.w != null);
    }
    return true;
  }
  function commitOpenQuickEdit(slot) {
    var t = S.train;
    if (!t.qEdit || (slot && t.qEdit.slot !== slot)) return;
    var s = t.qEdit.slot;
    if (t.qEdit.kind === 'weight') {
      var wEl = document.querySelector('[data-act=qmw][data-slot="' + s + '"]');
      if (wEl) qmField(s, 'weight', wEl.value);
      var vm = trainVM(), it = itemBySlot(vm, s);
      if (it) normalizeLogWeight({ it: it, en: entry(s) }, vm);
    } else if (t.qEdit.kind === 'reps') {
      var rEl = document.querySelector('[data-act=qmreps][data-slot="' + s + '"]');
      if (rEl && String(rEl.value).trim() !== '') qmField(s, 'reps', rEl.value);
    }
    t.qEdit = null;
  }
  function commitOpenLogQuickEdit() {
    var t = S.train;
    if (!t.log || !t.log.quickEdit) return;
    if (t.log.quickEdit === 'weight') {
      var wEl = document.querySelector('[data-act=logw]');
      if (wEl) logField('weight', wEl.value);
      normalizeLogWeight(logCtx(trainVM()));
    } else if (t.log.quickEdit === 'reps') {
      var rEl = document.querySelector('[data-act=logreps]');
      if (rEl && String(rEl.value).trim() !== '') logField('reps', rEl.value);
    }
    t.log.quickEdit = null;
  }
  function logCorrectField(key, value) {
    var ctx = logCtx(trainVM()); if (!ctx) return false;
    var g = (ctx.en.groups || [])[S.train.log.correct || 0] || {};
    ctx.en.correctPending = ctx.en.correctPending || { reps: g.reps, weight: g.weight };
    ctx.en.correctPending[key] = value;
    if (key === 'reps') ctx.en.correctPending.touched = true;
    if (key === 'weight') ctx.en.correctPending.weightTouched = true;
    return false;
  }
  function logStep(ds) {
    var vm = trainVM(), ctx = logCtx(vm); if (!ctx) return false;
    var key = ds.k === 'logw' || ds.k === 'corw' ? 'weight' : 'reps';
    if (key === 'reps' && (ds.k === 'logreps') && S.train.log && S.train.log.hold != null) {
      var held = S.train.log.holdReps === '' || S.train.log.holdReps == null ? 0 : Number(S.train.log.holdReps);
      S.train.log.holdReps = SL.clampReps((isNaN(held) ? 0 : held) + Number(ds.d), ctx.it.inputType);
      return true;
    }
    var isCor = ds.k === 'correps' || ds.k === 'corw';
    var g = isCor ? ((ctx.en.groups || [])[S.train.log.correct || 0] || { reps: 0, weight: ctx.it.weight }) : null;
    var bag = isCor ? (ctx.en.correctPending || (ctx.en.correctPending = { reps: g.reps, weight: g.weight })) : (ctx.en.pending || (ctx.en.pending = SL.defaultPending(ctx.en, ctx.it)));
    if (key === 'reps') {
      var cur = bag.reps === '' || bag.reps == null ? 0 : Number(bag.reps);
      bag.reps = SL.clampReps((isNaN(cur) ? 0 : cur) + Number(ds.d), ctx.it.inputType);
      if (ds.k === 'logreps' || ds.k === 'correps') bag.touched = true;
    } else {
      var dir = Number(ds.d) < 0 ? -1 : 1;
      var curW = bag.weight === '' || bag.weight == null || isNaN(Number(bag.weight)) ? ctx.it.weight : Number(bag.weight);
      bag.weight = GZ.nudgeWeight(ctx.it.name, ctx.it.equip, curW, dir, ctx.it.wStep);
      if (isCor) {
        bag.weightTouched = true;
      } else {
        SL.syncWeight(ctx.en, ctx.it, bag.weight);
        syncWeightToPlan(vm, ctx.it, ctx.en, bag.weight);
        bag.weightTouched = ctx.it.inputType === 'wave' ? true : (ctx.en.w != null);
      }
    }
    return true;
  }
  function stepperChoice(en, it) {
    var field = document.querySelector('[data-act=logreps]');
    if (S.train.log && S.train.log.hold != null) return { reps: '', dirty: false };
    var reps = field ? (String(field.value).trim() === '' ? '' : field.value) : (en.pending && en.pending.reps);
    var dirty = !!(en.pending && en.pending.touched);
    var at = (en.groups || []).length;
    if (!dirty && en.pending && !SL.isAmrapIndex(it, at)) {
      var goal = SL.prescribedReps(it, at);
      if (goal != null && String(en.pending.reps) !== String(goal) && String(en.pending.reps).trim() !== '') dirty = true;
    }
    return { reps: reps, dirty: dirty };
  }
  function closeConfirmSheet() {
    var t = S.train;
    if (!t.closeConfirm) return '';
    var arm = !!t._sheetIn;
    t._sheetIn = false;
    return '<div class="qm-layer mask' + (arm ? ' qm-arm' : ' is-on') + '" data-act="closeconfirmno"><section class="action-sheet close-confirm' + (arm ? '' : ' is-on') + '" data-stop="1" role="dialog" aria-modal="true" aria-labelledby="close-title"><h3 id="close-title">记下后将完成本次训练</h3><p>这是本节最后一项的最后一组。确认后会写入本机，并进入「训练完成」。</p><button type="button" class="home-cta" data-act="closeconfirmyes">记下并完成</button><button type="button" class="close-cancel" data-act="closeconfirmno">取消</button></section></div>';
  }
  function onLogDot(index) {
    var t = S.train;
    if (t._writing || t._saving) return false;
    commitOpenLogQuickEdit();
    var ctx = logCtx(trainVM());
    if (!ctx || !t.log || t.log.screen === 'correct' || t.log.screen === 'fail') return false;
    var it = ctx.it, en = ctx.en;
    var choice = stepperChoice(en, it);
    var plan = SL.planIconTap(it, en, {
      index: index,
      stepperReps: choice.reps,
      stepperDirty: choice.dirty,
      closesSession: SL.iconWouldClose(trainVM().items, it, en, index)
    });
    if (plan.kind === 'noop') return false;
    if (plan.kind === 'select') return unlightTo(it, index, { surface: 'detail' });
    if (plan.kind === 'gate') {
      if (t.log.hold === plan.index) {
        t.log.hold = null;
        t.log.holdReps = '';
        t.log.iconHint = false;
        return true;
      }
      t.log.hold = plan.index;
      var seeded = t.gates && String(t.gates[it.slotId] || '').trim() !== '' ? String(t.gates[it.slotId]) : '';
      t.log.holdReps = seeded;
      t.log.iconHint = true;
      t.log.screen = 'work';
      t.log.more = false;
      return true;
    }
    if (plan.kind === 'confirm') {
      t.closeConfirm = { slot: it.slotId, additions: plan.additions, surface: 'detail' };
      t._sheetIn = true;
      t._focusDialog = true;
      return true;
    }
    return runBatch(it, plan.additions, { surface: 'detail' });
  }
  function acceptCloseConfirm() {
    var t = S.train;
    var c = t.closeConfirm;
    if (!c || t._writing || t._saving) return false;
    t.closeConfirm = null;
    t._sheetLeave = true;
    var it = itemBySlot(trainVM(), c.slot);
    if (!it) return false;
    return runBatch(it, c.additions, { surface: c.surface || 'list', screen: 'done' });
  }
  function dismissCloseConfirm() {
    var t = S.train;
    if (!t.closeConfirm) return false;
    t._sheetLeave = true;
    t.closeConfirm = null;
    return true;
  }
  function commitSet() {
    var t = S.train; if (t._writing || t._saving) return false;
    var ctx = logCtx(trainVM()); if (!ctx) return false;
    if (t.log && t.log.hold != null) {
      var heldField = document.querySelector('[data-act=logreps]');
      var rawHold = heldField ? heldField.value : (t.log.holdReps || '');
      if (String(rawHold).trim() === '') { toast('填写本次次数'); return false; }
      var heldReps = SL.clampReps(rawHold, ctx.it.inputType);
      if (heldReps == null) { toast('填写本次次数'); return false; }
      var heldAdds = additionsThrough(ctx.it, ctx.en, t.log.hold, heldReps);
      if (!heldAdds) return false;
      t.log.hold = null;
      t.log.holdReps = '';
      t.log.iconHint = false;
      return runBatch(ctx.it, heldAdds, { surface: 'detail', screen: 'done' });
    }
    var vm = trainVM(), ctx = logCtx(vm); if (!ctx) return false;
    var field = document.querySelector('[data-act=logreps]');
    var wField = document.querySelector('[data-act=logw]');
    var pending = ctx.en.pending || SL.defaultPending(ctx.en, ctx.it);
    if (field) pending.reps = String(field.value).trim() === '' ? '' : field.value;
    if (wField) {
      pending.weight = wField.value;
      var cleanCommitW = SL.syncWeight(ctx.en, ctx.it, wField.value);
      if (cleanCommitW != null) syncWeightToPlan(vm, ctx.it, ctx.en, cleanCommitW);
    }
    t._writing = true;
    var result = SL.commitGroup(ctx.en, ctx.it, pending, function (next) {
      var prev = JSON.parse(JSON.stringify(ctx.en));
      putEntry(ctx.it.slotId, next);
      var ok = persistOpen();
      if (!ok) putEntry(ctx.it.slotId, prev);
      return ok;
    });
    t._writing = false;
    if (!result.ok && result.reason === 'empty') { toast('填写本次次数'); return false; }
    if (!result.ok && result.reason === 'full') { t.log.screen = 'done'; return true; }
    if (!result.ok && result.reason === 'write') {
      t.log.screen = 'fail';
      t.log.fail = { index: (ctx.en.groups || []).length, reps: pending.reps, weight: pending.weight };
      return true;
    }
    if (!result.ok) return false;
    observeLog();
    if (t.log) t.log.quickEdit = null;
    if (result.entry && result.entry.groups && result.entry.groups[result.index]) {
      syncWeightToPlan(vm, ctx.it, result.entry, result.entry.groups[result.index].weight);
    }
    if (result.last) { clearRestSlot(ctx.it.slotId); t.log.screen = resultScreen(ctx.it.slotId, result.entry, 'done'); }
    else { t.log.screen = 'work'; beginRest(ctx.it.rest || 60, ctx.it.name, ctx.it.slotId); }
    return true;
  }
  function applyWrite(it, next, prev) {
    putEntry(it.slotId, next);
    var ok = persistOpen();
    if (!ok) putEntry(it.slotId, prev);
    else observeLog();
    return ok;
  }
  function clearRestSlot(slot) {
    if (rest.show && (!slot || rest.slot === slot)) {
      clearInterval(rest.timer); rest.timer = null; rest.show = false; rest.until = 0; rest.list = false;
      companionBus('rest', { on: false });
      var el = document.getElementById('rest'); if (el) el.innerHTML = '';
    }
  }
  function finishExercise(it, screen) {
    var t = S.train;
    clearRestSlot(it.slotId);
    t.gate = null;
    t.quickRetry = null;
    t.miss = null;
    if (t.missBuffer) delete t.missBuffer[it.slotId];
    if (t.gates) delete t.gates[it.slotId];
    t.focus = it.slotId;
    t.open = true;
    t.log = { slot: it.slotId, screen: screen || 'done', more: false };
  }
  function additionsThrough(it, en, through, lastReps) {
    var start = (en.groups || []).length;
    var additions = [];
    for (var i = start; i <= through; i++) {
      var reps = lastReps != null && i === through ? lastReps : SL.prescribedReps(it, i);
      if (reps == null) return null;
      additions.push({ index: i, reps: reps, weight: SL.setWeight(it, en, i) });
    }
    return additions;
  }
  function runBatch(it, additions, opts) {
    var t = S.train;
    opts = opts || {};
    if (t._writing || !it || !additions || !additions.length) return false;
    var en = entry(it.slotId);
    SL.migrate(en, it);
    var prev = JSON.parse(JSON.stringify(en));
    t._writing = true;
    var result = SL.commitBatch(en, it, additions, function (next) { return applyWrite(it, next, prev); });
    t._writing = false;
    if (!result.ok && result.reason === 'write') {
      var pending = { index: (prev.groups || []).length, reps: additions[additions.length - 1].reps, weight: additions[additions.length - 1].weight };
      if (opts.surface === 'detail') {
        t.log = t.log || { slot: it.slotId };
        t.log.slot = it.slotId; t.log.screen = 'fail'; t.log.more = false; t.log.fail = pending;
        t.log.retryBatch = { batch: additions, screen: opts.screen || 'done' };
      } else {
        t.quickRetry = { slot: it.slotId, batch: additions };
        t._announce = '未能记下';
      }
      return true;
    }
    if (!result.ok) { toast(result.reason === 'empty' ? '填写本次次数' : '这次没能记下'); return false; }
    t.quickRetry = null;
    t.qEdit = null;
    if (t.log) { t.log.retryBatch = null; t.log.quickEdit = null; }
    if (result.last) {
      var finScreen = opts.screen === 'miss' ? 'miss' : resultScreen(it.slotId, result.entry, opts.screen || 'done');
      finishExercise(it, finScreen);
      return true;
    }
    t.gate = null;
    t.focus = it.slotId;
    t.open = true;
    if (opts.surface !== 'detail') t.log = null;
    else if (t.log) {
      t.log.hold = null;
      t.log.holdReps = '';
      t.log.iconHint = false;
      t.log.screen = 'work';
      t.log.more = false;
    }
    beginRest(it.rest || 60, it.name, it.slotId, { list: opts.surface !== 'detail' });
    if (opts.surface !== 'detail') t._restArm = it.slotId;
    t._announce = '已记下';
    return true;
  }
  function unlightTo(it, index, opts) {
    var t = S.train;
    opts = opts || {};
    if (!it || t._writing || t._saving) return false;
    var en = entry(it.slotId);
    SL.migrate(en, it);
    var cur = (en.groups || []).length;
    if (index < 0 || index >= cur) return false;
    var prev = JSON.parse(JSON.stringify(en));
    var working = en, removed = null;
    for (var k = cur; k > index; k--) {
      var u = SL.undoLast(working, it);
      if (!u) break;
      working = u.entry;
      removed = u.removed;
    }
    if (opts.surface !== 'detail' || cur - index > 1 || SL.isAmrapIndex(it, index)) {
      working.pending = null;
    }
    t._writing = true;
    var ok = applyWrite(it, working, prev);
    t._writing = false;
    if (!ok) { toast('这一组还没从本机撤下'); return false; }
    if (removed && removed.weight != null) {
      syncWeightToPlan(trainVM(), it, working, removed.weight);
    }
    if (t.gate && t.gate.slot === it.slotId) { t._gateClose = it.slotId; t.gate = null; }
    if (opts.surface === 'detail' && t.log) {
      t.log.hold = null;
      t.log.holdReps = '';
      t.log.iconHint = false;
      t.log.correct = null;
      t.log.screen = 'work';
      t.log.more = false;
    }
    clearRestSlot(it.slotId);
    t._unlit = { slot: it.slotId, from: index, to: cur - 1 };
    t._announce = '已取消第 ' + (index + 1) + ' 组';
    return true;
  }
  function onQuickSet(slot, index) {
    commitOpenQuickEdit(slot);
    var it = itemBySlot(trainVM(), slot);
    if (!it || it.skip || S.train._writing || S.train._saving) return false;
    var en = entry(slot);
    SL.migrate(en, it);
    var hasDirty = !!(en.pending && en.pending.touched && en.pending.reps !== '' && en.pending.reps != null);
    var plan = SL.planIconTap(it, en, {
      index: index,
      stepperDirty: hasDirty,
      stepperReps: hasDirty ? en.pending.reps : '',
      closesSession: SL.iconWouldClose(trainVM().items, it, en, index)
    });
    if (plan.kind === 'noop') return false;
    if (plan.kind === 'select') return unlightTo(it, index, { surface: 'list' });
    if (plan.kind === 'gate') {
      if (S.train.gate && S.train.gate.slot === slot && S.train.gate.index === plan.index) {
        S.train._gateClose = slot;
        S.train.gate = null;
        return true;
      }
      S.train.gate = { slot: slot, index: plan.index };
      S.train.focus = slot;
      S.train.open = true;
      S.train._gateArm = slot;
      return true;
    }
    if (plan.kind === 'confirm') {
      S.train.closeConfirm = { slot: slot, additions: plan.additions, surface: 'list' };
      S.train.focus = slot;
      S.train.open = true;
      S.train._sheetIn = true;
      return true;
    }
    if (!plan.additions) { toast('这一组没有目标次数'); return false; }
    return runBatch(it, plan.additions, { surface: 'list' });
  }
  function confirmGate(slot, raw) {
    var t = S.train, it = itemBySlot(trainVM(), slot);
    if (!it) return false;
    if (String(raw).trim() === '') { toast('填写实际次数'); return false; }
    var reps = SL.clampReps(raw, it.inputType);
    if (reps == null) { toast('填写实际次数'); return false; }
    var gateIndex = t.gate && t.gate.slot === slot ? t.gate.index : (t.log && t.log.screen === 'gate' ? amrapPendingIndex(it) : -1);
    if (gateIndex < 0) gateIndex = amrapPendingIndex(it);
    if (gateIndex < 0) return false;
    var en = entry(slot);
    SL.migrate(en, it);
    if (gateIndex < (en.groups || []).length) return false;
    var additions = additionsThrough(it, en, gateIndex, reps);
    if (!additions) return false;
    var surface = t.log ? 'detail' : 'list';
    t.gate = null;
    if (t.gates) delete t.gates[slot];
    if (t.log) t.log.gateReps = '';
    return runBatch(it, additions, { surface: surface, screen: 'done' });
  }
  function completeAll(slot, surface) {
    var t = S.train, it = itemBySlot(trainVM(), slot);
    if (!it || it.skip) return false;
    var en = entry(slot);
    SL.migrate(en, it);
    var loggedNow = (en.groups || []).length;
    var pendingAmrap = -1;
    for (var ai = loggedNow; ai < it.sets; ai++) if (SL.isAmrapIndex(it, ai)) { pendingAmrap = ai; break; }
    if (pendingAmrap >= 0) {
      if (surface === 'detail') {
        t.log = t.log || { slot: slot };
        t.log.slot = slot; t.log.screen = 'gate'; t.log.more = false;
        if (t.log.gateReps == null) t.log.gateReps = '';
        t._focusDialog = false;
        return true;
      }
      t.gate = { slot: slot, index: pendingAmrap };
      t.focus = slot; t.open = true;
      return true;
    }
    if (loggedNow >= it.sets) { toast('这个动作已经记完'); return false; }
    var additions = additionsThrough(it, en, it.sets - 1, null);
    if (!additions || !additions.length) return false;
    if (SL.iconWouldClose(trainVM().items, it, en, it.sets - 1)) {
      t.closeConfirm = { slot: slot, additions: additions, surface: surface || 'list' };
      t._sheetIn = true;
      if (surface === 'detail' && t.log) t.log.more = false;
      return true;
    }
    return runBatch(it, additions, { surface: surface, screen: 'done' });
  }
  function saveActuals(slot, values) {
    var t = S.train, it = itemBySlot(trainVM(), slot);
    if (!it || t._writing) return false;
    var en = entry(slot);
    SL.migrate(en, it);
    var prev = JSON.parse(JSON.stringify(en));
    t._writing = true;
    var result = SL.commitActuals(en, it, values, { miss: true }, function (next) { return applyWrite(it, next, prev); });
    t._writing = false;
    if (!result.ok && result.reason === 'write') {
      t.quickRetry = { slot: slot, actuals: values.slice() };
      t.miss = { slot: slot, values: values.slice() };
      t._announce = '未能记下';
      return true;
    }
    if (!result.ok) { toast('每组都要填写实际次数，没做就填 0'); return false; }
    finishExercise(it, 'miss');
    return true;
  }
  function retryQuick() {
    var t = S.train;
    if (t.log && t.log.fail && t.log.fail.kind === 'correct') {
      var ci = t.log.fail.index != null ? t.log.fail.index : (t.log.correct || 0);
      t.log.correct = ci;
      var cctx = logCtx(trainVM());
      if (cctx) cctx.en.correctPending = { reps: t.log.fail.reps, weight: t.log.fail.weight, touched: true };
      var okCor = saveCorrection();
      if (okCor && t.log && t.log.screen !== 'fail') t.log.fail = null;
      return okCor;
    }
    if (t.log && t.log.retryBatch && t.log.retryBatch.batch) {
      var dit = itemBySlot(trainVM(), t.log.slot);
      return runBatch(dit, t.log.retryBatch.batch, { surface: 'detail', screen: t.log.retryBatch.screen || 'done' });
    }
    var r = t.quickRetry;
    if (!r) return commitSet();
    var it = itemBySlot(trainVM(), r.slot);
    if (!it) return false;
    if (r.actuals) return saveActuals(it.slotId, r.actuals);
    return runBatch(it, r.batch, { surface: 'list', screen: 'done' });
  }
  function saveCorrection() {
    var t = S.train; if (t._writing) return false;
    var vm = trainVM(), ctx = logCtx(vm); if (!ctx) return false;
    var bag = ctx.en.correctPending || {};
    var repsField = document.querySelector('[data-act=correps]');
    var wField = document.querySelector('[data-act=corw]');
    var reps = repsField ? repsField.value : bag.reps;
    var weight = wField ? wField.value : bag.weight;
    var corIdx = t.log.correct || 0;
    var next = SL.correctGroup(ctx.en, ctx.it, corIdx, reps, weight);
    if (!next) { toast('填写本次次数'); return false; }
    next.correctPending = null;
    t._writing = true;
    var prev = JSON.parse(JSON.stringify(ctx.en));
    putEntry(ctx.it.slotId, next);
    var ok = persistOpen();
    t._writing = false;
    if (!ok) { putEntry(ctx.it.slotId, prev); t.log.screen = 'fail'; t.log.fail = { kind: 'correct', index: corIdx, reps: reps, weight: weight }; return true; }
    observeLog();
    if (corIdx === (next.groups || []).length - 1 && next.groups[corIdx]) {
      syncWeightToPlan(vm, ctx.it, next, next.groups[corIdx].weight);
    }
    t.log.screen = (next.groups || []).length >= ctx.it.sets ? resultScreen(ctx.it.slotId, next, 'done') : 'work';
    t.log.correct = null;
    t.log.fail = null;
    return true;
  }
  function undoSet() {
    var vm = trainVM(), ctx = logCtx(vm); if (!ctx) return false;
    var undone = SL.undoLast(ctx.en, ctx.it);
    if (!undone) return false;
    var prev = JSON.parse(JSON.stringify(ctx.en));
    putEntry(ctx.it.slotId, undone.entry);
    var ok = persistOpen();
    if (!ok) { putEntry(ctx.it.slotId, prev); toast('这一组还没从本机撤下'); return false; }
    if (undone.removed && undone.removed.weight != null) {
      syncWeightToPlan(vm, ctx.it, undone.entry, undone.removed.weight);
    }
    clearRestSlot(ctx.it.slotId);
    S.train.log.screen = 'work'; S.train.log.correct = null;
    return true;
  }
  function nudgeLogRest(delta) {
    if (!rest.until) return false;
    var left = Math.max(5, restLeft() + delta);
    rest.until = Date.now() + left * 1000;
    rest.total = Math.max(rest.total, left);
    rest.left = left;
    tickRest();
    return false;
  }
  function stepperHtml(act, value, unit) {
    var empty = value == null || String(value).trim() === '';
    var isWeight = act === 'logw' || act === 'corw';
    if (!isWeight) {
      var isCardio = unit === '分钟';
      var ph = isCardio ? '选择分钟' : '选择次数';
      var sCls = 'st-val st-select num' + (empty ? ' is-empty' : '');
      return '<div class="rep-step"><button type="button" class="st-btn" data-act="logstep" data-k="' + act + '" data-d="-1" aria-label="减少">−</button>' +
        '<select class="' + sCls + '" data-act="' + act + '" aria-label="' + esc(unit) + '">' + repSelectOptions(empty ? '' : value, isCardio, ph) + '</select>' +
        '<button type="button" class="st-btn" data-act="logstep" data-k="' + act + '" data-d="1" aria-label="增加">+</button></div><p class="st-unit">' + esc(unit) + '</p>';
    }
    var mode = 'decimal';
    var cls = 'st-val wide num';
    var ph = ' ';
    return '<div class="rep-step"><button type="button" class="st-btn" data-act="logstep" data-k="' + act + '" data-d="-1" aria-label="减少">−</button>' +
      '<input class="' + cls + '" inputmode="' + mode + '" data-act="' + act + '" value="' + (empty ? '' : esc(value)) + '" placeholder="' + ph + '" aria-label="' + esc(unit) + '">' +
      '<button type="button" class="st-btn" data-act="logstep" data-k="' + act + '" data-d="1" aria-label="增加">+</button></div><p class="st-unit">' + esc(unit) + '</p>';
  }
  function companionGrowthTier(db) {
    if (!window.CompanionCore || !CompanionCore.growthStage) return 0;
    try {
      var cnt = Share && Share.allFacts ? Share.allFacts(db || load()).length : ((db || load()).records || []).length;
      return CompanionCore.growthStage(cnt).tier || 0;
    } catch (e) { return 0; }
  }
  function renderTrainHold(cur) {
    var paused = cur.status === 'paused';
    var gTier = companionGrowthTier();
    var body = '<header class="session-guide"><div class="pedestal"><div class="seven-frame"><button type="button" class="companion-slot" id="companionSlot" data-comp-growth="' + gTier + '" aria-label="训练伙伴，随机看一个动作"></button></div><span class="ground-shadow" aria-hidden="true"></span></div>' +
      '<p class="guide-title">' + (paused ? '这套计划先停着。' : '这套计划已经结束。') + '</p></header>' +
      '<section class="training-block"><div class="card hold-card"><div class="st-pill ' + (paused ? 'st-paused' : 'st-ended') + '">' + (paused ? '已暂停' : '已结束') + '</div>' +
      '<div class="hold-t">' + esc(cur.name) + '</div>' +
      '<div class="hold-s">记录和进度已保留。' + (paused ? '可以随时继续。' : '可以在数据里查看记录。') + '</div>' +
      GZ.programList(load()).filter(function (p) { return p.status === 'paused'; }).map(function (p) {
        return '<div class="plan-ops"><button class="btn-ghost solid" data-act="resumetpl" data-id="' + esc(p.id) + '">继续 · ' + esc(p.name) + '</button></div>';
      }).join('') + '<div class="plan-ops"><button class="btn-ghost" data-act="exploreplans">探索其他计划</button></div></div></section>';
    return homeShell(false, body, '');
  }
  var coachHistory, coachHistoryKey, returnTask = '';
  try { returnTask = sessionStorage.getItem('training_coach_return') || ''; } catch (_) {}
  window.addEventListener('storage', function (e) { if (e.key === KEY) coachHistory = null; });
  function coachHidden() { return document.visibilityState === 'hidden' || !!S.review.share; }
  function taskKey(vm, it) {
    return JSON.stringify([vm.programId, S.train.date, vm.day, it.slotId, it.done, it.name]);
  }
  function returnedTo(vm, it) { return it && returnTask === taskKey(vm, it); }
  function rememberReturn(vm, it) {
    returnTask = it ? taskKey(vm, it) : '';
    try { sessionStorage.setItem('training_coach_return', returnTask); } catch (_) {}
  }
  function homeCoachPrompt(db, vm, focusItem, started, ready) {
    var date = S.train.date || shDate();
    var key = [vm.programId, date, S.train.recordId].join('|');
    if (!coachHistory || key !== coachHistoryKey) {
      coachHistory = CompanionHistory.build(db, date, S.train.recordId);
      coachHistoryKey = key;
    }
    var trainedToday = coachHistory.trainedToday;
    if (!Coach) {
      return {
        text: vm.locked ? ('本周的 ' + vm.day + ' 已经完成。')
          : (vm.editing ? Home.guidePrompt({ editing: true, name: focusItem && focusItem.name })
          : (ready ? '今天的动作都记好了。' : '练完一组，再点亮对应组。')),
        mood: 'idle',
        trainedToday: trainedToday,
        todayRecId: coachHistory.todayRecId
      };
    }
    var badges = null, homeHint = null;
    if (coachHistory.progRecords && !started && !trainedToday && !vm.locked && !vm.editing && !vm.deload && Share && Share.badgeState) {
      try {
        badges = Share.badgeState(db);
        if (Goals && Goals.computeHomeHint) homeHint = Goals.computeHomeHint(db, vm, badges);
      } catch (e) {}
    }
    var resting = rest.show && restLeft() > 0 && itemBySlot(vm, rest.slot);
    if (resting && returnedTo(vm, resting)) focusItem = resting;
    var cue = Coach.homeLine({
      vm: vm, focusItem: focusItem, started: started, ready: ready,
      trainedToday: trainedToday, date: date, programId: vm.programId,
      totalRecords: coachHistory.totalRecords, progRecords: coachHistory.progRecords,
      history: coachHistory, lastDate: coachHistory.lastDate, badges: badges, homeHint: homeHint,
      restSeconds: resting ? restLeft() : 0, hidden: coachHidden(),
      returning: returnedTo(vm, focusItem)
    });
    if (vm.trainingModel && !started && !trainedToday && !vm.locked && !vm.editing) {
      var phase = GZ.trainingPhase(db);
      if (phase && phase.day === vm.day) cue.text = phase.label + ' · ' + cue.text;
    }
    cue.trainedToday = trainedToday;
    cue.todayRecId = coachHistory.todayRecId;
    return cue;
  }
  function renderTrain() {
    syncTrainToday();
    var db0 = load(), cur0 = GZ.activeProgram(db0);
    if (cur0 && cur0.status !== 'active' && !S.train.recordId) return renderTrainHold(cur0);
    maybeAutoClose();
    var t = S.train;
    if (t.celebrate) return renderCelebrate();
    if (t.result) return renderFinish();
    var vm = trainVM(), h = '';
    ensureFocus(vm);
    if (t.swap && t.swap.show) return renderSwap();
    if (t.log && !vm.locked) return renderSetLog(vm);
    var it = Home.focusItem(vm, t.focus);
    var started = Home.sessionStarted(vm);
    var ready = vm.total > 0 && vm.filled === vm.total;
    var homeCue = ready && !vm.editing && !vm.locked && !sessionReady(vm)
      ? { text: '还没有实际完成的组。至少记下一组才能保存。', mood: 'idle' }
      : homeCoachPrompt(db0, vm, it, started, ready);
    var nextDayPreview = !!(homeCue.trainedToday && !vm.isNextWeek && !vm.locked && !vm.editing && !started);
    var homeEv = homeCue.mood === 'comfort' ? ('comeback:' + (t.date || shDate())) : '';
    var gTier = companionGrowthTier(db0);
    h += '<div class="qm-stage"><div class="qm-pad qm-pad-top" aria-hidden="true"></div>';
    h += '<header class="session-guide"><div class="pedestal"><div class="seven-frame"><button type="button" class="companion-slot" id="companionSlot" data-comp-size="M" data-comp-scene="home" data-comp-mood="' + homeCue.mood + '" data-comp-event="' + esc(homeEv) + '" data-comp-growth="' + gTier + '" aria-label="训练伙伴，随机看一个动作"></button></div><span class="ground-shadow" aria-hidden="true"></span></div>';
    h += '<p class="guide-title" aria-live="polite">' + esc(homeCue.text) + '</p></header>';
    h += '<div class="qm-pad qm-pad-bottom" aria-hidden="true"></div></div>';
    h += '<section class="training-block" aria-label="训练">';
    if (!vm.editing) h += backupNag();
    var stampText = trainingStamp(t.date, vm);
    if (nextDayPreview) stampText = '下次预告 · ' + stampText.split(' · ').slice(1).join(' · ');
    if (vm.dayName && GZ.activePid(db0) !== GZ.LEGACY_PID) stampText += ' · ' + vm.dayName;
    h += '<div class="session-context' + (vm.isNextWeek ? ' is-next-week' : nextDayPreview ? ' is-preview' : '') + '"><p class="when-line">' + esc(stampText) + '</p>' +
      (nextDayPreview ? '<button type="button" class="preview-pill" data-act="shareopen" data-id="' + esc(homeCue.todayRecId) + '">今日已练 · 战报 ›</button>' : '') +
      (vm.isNextWeek ? '<span class="next-week-pill">本周已完成</span>' : '') + '</div>';
    if (vm.locked && vm.lockedInfo) {
      var L = vm.lockedInfo;
      var nextBtnLabel = (L.date === shDate() ? '预告 ' : '去练 ') + vm.recommended;
      h += '<div class="card locked"><div class="lk-head"><div class="lk-ic">✓</div><div class="flex1"><div class="lk-t">' + (vm.trainingModel ? '本轮 ' : '本周 ') + vm.day + ' 已完成</div><div class="lk-s">' + L.dateText + ' · 容量 ' + L.vol + ' kg</div></div></div>' +
        sessionRows(L.items) +
        '<div class="lk-tip">' + (vm.trainingModel ? '完成 ' + vm.round.leftText + ' 后进入下一轮' : '下周的 ' + vm.day + ' 会在本周 ' + vm.round.leftText + ' 完成后开放') + '</div>' +
        '<button type="button" class="btn-primary lk-share" data-act="shareopen" data-id="' + L.id + '">查看今日战报</button>' +
        '<div class="sheet-btns"><div class="btn-ghost" data-act="editLocked" data-id="' + L.id + '">修改这次</div><div class="btn-ghost solid" data-act="day" data-day="' + vm.recommended + '">' + esc(nextBtnLabel) + '</div></div></div>';
    } else if (!vm.locked) {
      if (vm.editing) h += '<button type="button" class="edit-cancel" data-act="cancelEdit">取消编辑</button>';
      h += exerciseStack(vm);
      h += homeAction(vm);
    }
    h += '</section>';
    var extra = '';
    if (t.miss) extra += missSheet(itemBySlot(vm, t.miss.slot));
    if (t.closeConfirm) extra += closeConfirmSheet();
    return homeShell(started && !vm.locked, h, extra);
  }

  function setsBlock(it) {
    var sc = it.scheme || {}, arr = it.setsIn || [], h = '<div class="in-hint set-hint">' + esc(it.amrapHint) + '</div>';
    for (var i = 0; i < it.sets; i++) {
      var v = arr[i];
      h += '<div class="inrow"><div class="flex1"><div class="in-label">第 ' + (i + 1) + ' 组</div><div class="in-hint">' + (sc.repMin || '') + '–' + (sc.repMax || '') + ' 次</div></div><div class="stepper">' +
        '<div class="st-btn" data-act="setrep" data-slot="' + it.slotId + '" data-i="' + i + '" data-d="-1">−</div>' +
        '<input class="st-val num" inputmode="numeric" data-act="setin" data-slot="' + it.slotId + '" data-i="' + i + '" value="' + (v === null || v === undefined ? '' : v) + '" placeholder="次数">' +
        '<div class="st-btn" data-act="setrep" data-slot="' + it.slotId + '" data-i="' + i + '" data-d="1">+</div></div></div>';
    }
    h += '<div class="rest-btn" data-act="rest" data-rest="' + it.rest + '" data-name="' + esc(it.name) + '">休息 ' + it.restText + '</div>';
    return h;
  }
  function repBlock(it) {
    var h = '';
    if (it.inputType === 'wave' && it.loads) {
      h += '<div class="load-list">' + it.loads.map(function (ld, i) {
        var last = i === it.loads.length - 1;
        return '<div class="load-row"><span>' + (ld.pct ? Math.round(ld.pct * 100) + '%' : ('第 ' + (i + 1) + ' 组')) + '</span><span class="num">' + GZ.fmtW(ld.weight) + ' × ' + ld.reps + (last && ld.amrap ? '+' : '') + '</span></div>';
      }).join('') + '</div>';
    }
    h += '<div class="inrow"><div class="flex1"><div class="in-label">' + (it.inputType === 'wave' ? '最后一组次数' : '末组次数') + '</div><div class="in-hint">' + esc(it.amrapHint) + '</div></div><div class="stepper">' +
      '<div class="st-btn" data-act="step" data-slot="' + it.slotId + '" data-d="-1">−</div><input class="st-val num" inputmode="numeric" data-act="amrap" data-slot="' + it.slotId + '" value="' + (it.value === null || it.value === undefined ? '' : it.value) + '" placeholder="填写次数">' +
      '<div class="st-btn" data-act="step" data-slot="' + it.slotId + '" data-d="1">+</div></div></div>';
    h += '<div class="inrow"><div class="flex1"><div class="in-label">前面的规定组没完成</div></div><label class="ios-sw"><input type="checkbox" data-act="miss" data-slot="' + it.slotId + '" ' + (it.miss ? 'checked' : '') + '><i></i></label></div>';
    return h;
  }
  function cardioBlock(it) {
    var hit = it.value !== null && it.value !== undefined && it.value !== '' && Number(it.value) >= Number(it.amrapTarget || 0);
    return '<div class="inrow col"><div class="seg seg-done"><div class="seg-i ' + (hit ? 'on ok' : '') + '" data-act="cardiodone" data-slot="' + it.slotId + '">完成</div></div></div>' +
      '<div class="inrow"><div class="flex1"><div class="in-label">实际分钟</div><div class="in-hint">' + esc(it.amrapHint) + '</div></div><div class="stepper">' +
      '<div class="st-btn" data-act="step" data-slot="' + it.slotId + '" data-d="-1">−</div><input class="st-val num" inputmode="numeric" data-act="amrap" data-slot="' + it.slotId + '" value="' + (it.value === null || it.value === undefined ? '' : it.value) + '" placeholder="填写分钟">' +
      '<div class="st-btn" data-act="step" data-slot="' + it.slotId + '" data-d="1">+</div></div></div>';
  }
  function fixedBlock(it) {
    return '<div class="inrow col"><div class="in-hint">' + esc(it.amrapHint) + '</div><div class="seg seg-done"><div class="seg-i ' + (it.value === '完成' ? 'on ok' : '') + '" data-act="done" data-slot="' + it.slotId + '" data-v="完成">全部完成</div></div>' +
      '<div class="rest-btn" data-act="rest" data-rest="' + it.rest + '" data-name="' + esc(it.name) + '">休息 ' + it.restText + '</div></div>';
  }
  function trainAct(act, ds, el) {
    var t = S.train, en, vm;
    switch (act) {
      case 'bkexport': exportFile(); return false;
      case 'bkdismiss': localStorage.setItem(BK_DISMISS, GZ.today()); return true;
      case 'bkset': leaveTrainTab(); S.tab = 'settings'; S.settings.view = ''; render(); setTimeout(function () { var x = document.getElementById('syncSec'); if (x) x.scrollIntoView({ block: 'start' }); }, 30); return false;
      case 'editLocked': return startEdit(ds.id);
      case 'openswap':
        closeSheets();
        t.more = ''; t.miss = null; t.closeConfirm = null;
        if (t.log) t.log.more = false;
        openSwap(ds.slot || (t.log && t.log.slot));
        t._subIn = true;
        return true;
      case 'closeswap': captureOpenInputs(); dismissSwap(); return true;
      case 'swapfit': if (t.swap.category && t.swap.category.locked) return false; t.swap.fit = ds.f; return true;
      case 'swapq': t.swap.q = el.value; updateSwapList(); return false;
      case 'swappick':
        var sw = t.swap;
        if (ds.name === sw.curName) { dismissSwap(); return true; }
        sw.sel = ds.name;
        var sr = GZ.recommendWeight(load(), ds.name, sw.slotRole, { preferLast: true, slot: sw.prescription });
        sw.weight = String(sr.weight); sw.weightTouched = false; sw.recText = sr.text; sw.recUnit = sr.unit; sw.recNote = sr.note; sw.recSourceLabel = sr.sourceLabel || ''; sw.selEquip = sr.equip;
        return true;
      case 'swapscope': t.swap.scope = ds.s; return true;
      case 'swapw': t.swap.weight = el.value; t.swap.weightTouched = true; return false;
      case 'swaprestore': return swapRestore();
      case 'swapok': return swapConfirm();
      case 'day':
        if (t.recordId || !ds.day || ds.day === t.day) return;
        if (unsentQuick() && !window.confirm('还有没提交的次数。离开后不会记入这次训练。')) return false;
        rememberTrain(); takeTrainDay(ds.day); return true;
      case 'focus':
      case 'row':
      case 'startlog':
      case 'qmexpand':
        var expandSlot = ds.slot || t.focus;
        if (!expandSlot) return false;
        if (t.open && t.focus && t.focus !== expandSlot && !motionReduce()) {
          var prevOpen = document.querySelector('.qm-item.is-open');
          t._collapse = { slot: t.focus };
          t._collapseFrom = prevOpen ? prevOpen.offsetHeight : 0;
        }
        t._expandSlot = expandSlot;
        t.focus = expandSlot;
        t.open = true;
        t.more = '';
        if (t.qEdit && t.qEdit.slot !== expandSlot) t.qEdit = null;
        if (t.day) { if (!t.focusByDay) t.focusByDay = {}; t.focusByDay[t.day] = expandSlot; t.focusKey = t.day + '|' + (t.recordId || ''); }
        t._focusSel = '.qm-fold[data-slot="' + expandSlot + '"]';
        return true;
      case 'qmcollapse':
        if (!motionReduce()) {
          var prevFold = document.querySelector('.qm-item.is-open');
          t._collapse = { slot: ds.slot || t.focus };
          t._collapseFrom = prevFold ? prevFold.offsetHeight : 0;
        }
        if (!ds.slot || t.focus === ds.slot) { t.open = false; t.qEdit = null; }
        t._focusSel = '.qm-row[data-slot="' + (ds.slot || t.focus) + '"]';
        return true;
      case 'qmqedit':
        var qSlot = ds.slot || t.focus;
        var qIt = itemBySlot(trainVM(), qSlot);
        if (!qIt || qIt.skip || (qIt.done || 0) >= qIt.sets) return false;
        var qKind = ds.k === 'weight' ? 'weight' : 'reps';
        if (qKind === 'weight' && !qIt.canAdjust) return false;
        if (qKind === 'reps' && SL.isAmrapIndex(qIt, qIt.done || 0)) {
          t.qEdit = null;
          if (t.gate && t.gate.slot === qSlot && t.gate.index === (qIt.done || 0)) {
            t._gateClose = qSlot;
            t.gate = null;
            return true;
          }
          t.gate = { slot: qSlot, index: qIt.done || 0 };
          t.focus = qSlot; t.open = true; t._gateArm = qSlot;
          return true;
        }
        if (t.qEdit && t.qEdit.slot === qSlot && t.qEdit.kind === qKind) {
          commitOpenQuickEdit(qSlot);
          return true;
        }
        commitOpenQuickEdit();
        if (t.gate) { t._gateClose = t.gate.slot; t.gate = null; }
        t.qEdit = { slot: qSlot, kind: qKind };
        t.focus = qSlot; t.open = true;
        return true;
      case 'qmqdone':
        commitOpenQuickEdit(ds.slot);
        return true;
      case 'qmstep': return qmStep(ds.slot, ds.k, ds.d);
      case 'qmw': return qmField(ds.slot, 'weight', el.value);
      case 'qmreps':
        qmField(ds.slot, 'reps', el.value);
        el.classList.toggle('is-empty', String(el.value).trim() === '');
        return false;
      case 'qmwreset':
        var rwVm = trainVM(), rwIt = itemBySlot(rwVm, ds.slot);
        if (!rwIt) return false;
        var rwEn = entry(ds.slot);
        delete rwEn.w;
        if (rwEn.pending) { delete rwEn.pending.weight; rwEn.pending.weightTouched = false; }
        syncWeightToPlan(rwVm, rwIt, rwEn, null, { reset: true });
        return true;
      case 'qmrepsreset':
        var rrIt = itemBySlot(trainVM(), ds.slot);
        if (!rrIt) return false;
        var rrEn = entry(ds.slot);
        if (rrEn.pending) {
          var rrGoal = SL.prescribedReps(rrIt, Math.min((rrEn.groups || []).length, Math.max(0, (rrIt.sets || 1) - 1)));
          rrEn.pending.reps = rrGoal != null ? rrGoal : '';
          rrEn.pending.touched = false;
        }
        return true;
      case 'qmopen':
        openSetLog(ds.slot || t.focus);
        return true;
      case 'qmset': return onQuickSet(ds.slot, Number(ds.i));
      case 'qmconfirm':
      case 'gateconfirm':
        var gateField = document.querySelector(act === 'gateconfirm' ? '[data-act=gatereps]' : '[data-act=qreps]');
        var gateRaw = gateField ? gateField.value : ((t.gates && t.gates[ds.slot]) || (t.log && t.log.gateReps) || '');
        return confirmGate(ds.slot || (t.log && t.log.slot), gateRaw);
      case 'qmcancel':
        if (t.gate) t._gateClose = t.gate.slot;
        t.gate = null;
        return true;
      case 'gatecancel':
        if (t.log) { t.log.screen = 'work'; t.log.more = false; }
        return true;
      case 'qreps':
        if (!t.gates) t.gates = {};
        t.gates[ds.slot] = el.value;
        var confirmEmpty = String(el.value).trim() === '';
        el.classList.toggle('is-empty', confirmEmpty);
        var confirmBtn = document.querySelector('.qm-confirm[data-slot="' + ds.slot + '"]');
        if (confirmBtn) {
          confirmBtn.disabled = confirmEmpty;
          confirmBtn.classList.toggle('is-ready', !confirmEmpty);
        }
        return false;
      case 'gatereps':
        if (t.log) t.log.gateReps = el.value;
        var gateEmptyNow = String(el.value).trim() === '';
        el.classList.toggle('is-empty', gateEmptyNow);
        var gateBtn = document.querySelector('[data-act=gateconfirm]');
        if (gateBtn) gateBtn.disabled = gateEmptyNow;
        return false;
      case 'qmall': return completeAll(ds.slot, 'list');
      case 'logtarget':
        if (t.log) t.log.more = false;
        return completeAll(ds.slot || (t.log && t.log.slot), 'detail');
      case 'qmincomplete':
      case 'logincomplete':
        openMiss(ds.slot || (t.log && t.log.slot));
        t._focusDialog = true;
        return true;
      case 'qmiss':
        if (!t.miss || t.miss.slot !== ds.slot) openMiss(ds.slot);
        t.miss.values[Number(ds.i)] = el.value;
        el.classList.toggle('is-empty', String(el.value).trim() === '');
        if (!t.missBuffer) t.missBuffer = {};
        t.missBuffer[ds.slot] = t.miss.values.slice();
        var missBtn = document.querySelector('.qm-miss-save');
        if (missBtn) {
          var missOk = t.miss.values.every(function (v) { return String(v).trim() !== ''; });
          missBtn.disabled = !missOk;
          missBtn.classList.toggle('is-ready', missOk);
        }
        return false;
      case 'missclose':
        if (t.miss) t._missLeave = true;
        t.miss = null;
        t._focusSel = '[data-act=qmincomplete], [data-act=logincomplete]';
        return true;
      case 'misssave':
        var missInputs = document.querySelectorAll('[data-act=qmiss]');
        var missVals = [];
        for (var msi = 0; msi < missInputs.length; msi++) missVals.push(missInputs[msi].value);
        if (!missVals.length && t.miss) missVals = t.miss.values.slice();
        return saveActuals(ds.slot || (t.miss && t.miss.slot), missVals);
      case 'qmrest':
        openSetLog(ds.slot, 'work');
        return true;
      case 'qmretry': return retryQuick();
      case 'logmore':
        if (t.log) {
          if (t.log.more) t._sheetLeave = true;
          else t._sheetIn = true;
          t.log.more = !t.log.more;
          t._focusDialog = !!t.log.more;
        }
        return true;
      case 'logmoreclose':
        if (t.log && t.log.more) t._sheetLeave = true;
        if (t.log) t.log.more = false;
        t._focusSel = '.more-btn';
        return true;
      case 'logback':
        if (t.log && t.log.screen === 'correct') {
          var cancelCtx = logCtx(trainVM());
          if (cancelCtx) cancelCtx.en.correctPending = null;
          t.log.screen = cancelCtx && (cancelCtx.en.groups || []).length >= cancelCtx.it.sets ? resultScreen(cancelCtx.it.slotId, cancelCtx.en, 'done') : 'work';
          t.log.correct = null;
          return true;
        }
        if (t.log && t.log.screen === 'work') {
          commitOpenLogQuickEdit();
          var backWEl = document.querySelector('[data-act=logw]');
          if (backWEl) logField('weight', backWEl.value);
          normalizeLogWeight(logCtx(trainVM()));
        }
        foldLogInputs();
        if (t.log) persistOpen();
        t._detailLeave = !!t.log;
        t._listIn = true;
        t.log = null; t.open = true; return true;
      case 'logwork':
        if (t.log) {
          var backDone = logCtx(trainVM());
          if (backDone) backDone.en.correctPending = null;
          t.log.screen = backDone && (backDone.en.groups || []).length >= backDone.it.sets ? resultScreen(backDone.it.slotId, backDone.en, 'done') : 'work';
          t.log.correct = null;
        }
        return true;
      case 'lognext': openSetLog(ds.slot); return true;
      case 'celskip':
        if (t._celTimer) { clearTimeout(t._celTimer); t._celTimer = null; }
        t.celebrate = null;
        t._finishIn = true;
        return true;
      case 'logfix': if (t.log) { commitOpenLogQuickEdit(); t.log.screen = 'correct'; t.log.correct = Number(ds.i); var cen = entry(t.log.slot); cen.correctPending = null; } return true;
      case 'logqedit':
        if (t.log) {
          var lqKind = ds.k === 'weight' ? 'weight' : 'reps';
          if (t.log.quickEdit === lqKind) {
            commitOpenLogQuickEdit();
          } else {
            commitOpenLogQuickEdit();
            t.log.quickEdit = lqKind;
          }
        }
        return true;
      case 'logqdone':
        commitOpenLogQuickEdit();
        return true;
      case 'logwreset':
        var lwVm = trainVM(), lwCtx = logCtx(lwVm);
        if (lwCtx) {
          delete lwCtx.en.w;
          if (lwCtx.en.pending) { delete lwCtx.en.pending.weight; lwCtx.en.pending.weightTouched = false; }
          syncWeightToPlan(lwVm, lwCtx.it, lwCtx.en, null, { reset: true });
        }
        return true;
      case 'logrepsreset':
        var lrCtx = logCtx(trainVM());
        if (lrCtx && lrCtx.en.pending) {
          var lrGoal = SL.prescribedReps(lrCtx.it, Math.min((lrCtx.en.groups || []).length, Math.max(0, (lrCtx.it.sets || 1) - 1)));
          lrCtx.en.pending.reps = lrGoal != null ? lrGoal : '';
          lrCtx.en.pending.touched = false;
        }
        return true;
      case 'logwedit':
        if (t.log) {
          if (t.log.wedit) {
            var editWEl = document.querySelector('[data-act=logw]');
            if (editWEl) logField('weight', editWEl.value);
            normalizeLogWeight(logCtx(trainVM()));
          }
          t.log.wedit = !t.log.wedit;
        }
        return true;
      case 'logstep': return logStep(ds);
      case 'logreps':
        logField('reps', el.value);
        var prompts = document.getElementById('finalSetPrompts');
        if (prompts) {
          var groupCtx = logCtx(trainVM());
          prompts.innerHTML = finalSetPrompts(groupCtx.it, groupCtx.en, el.value);
        }
        var logEmptyNow = String(el.value).trim() === '';
        el.classList.toggle('is-empty', logEmptyNow);
        var saveBtn = document.querySelector('[data-act=logsave]');
        if (saveBtn) saveBtn.disabled = logEmptyNow;
        return false;
      case 'logw': return logField('weight', el.value);
      case 'correps':
        logCorrectField('reps', el.value);
        var corEmptyNow = String(el.value).trim() === '';
        el.classList.toggle('is-empty', corEmptyNow);
        var corSaveBtn = document.querySelector('[data-act=logcorrectsave]');
        if (corSaveBtn) corSaveBtn.disabled = corEmptyNow;
        return false;
      case 'corw': return logCorrectField('weight', el.value);
      case 'logdot': return onLogDot(Number(ds.i));
      case 'closeconfirmyes': return acceptCloseConfirm();
      case 'closeconfirmno': return dismissCloseConfirm();
      case 'fixedload': return changeDumbbells(ds.v);
      case 'logeffort':
        en = entry(t.log.slot);
        if (en.effort === ds.v) delete en.effort;
        else en.effort = ds.v;
        document.querySelectorAll('[data-act=logeffort]').forEach(function (b) {
          b.setAttribute('aria-pressed', String(b.dataset.v === en.effort));
        });
        return false;
      case 'logsave': return commitSet();
      case 'logretry': return retryQuick();
      case 'logcorrectsave': return saveCorrection();
      case 'logundo': return undoSet();
      case 'logrest': return nudgeLogRest(Number(ds.d));
      case 'logrestskip': finishRest(false); return false;
      case 'expand':
        if (ds.slot && t.focus !== ds.slot) t.focus = ds.slot;
        t.open = ds.keep === '1' ? true : !t.open;
        t.more = '';
        return true;
      case 'me': return openSettings('train');
      case 'more': t.more = t.more === ds.slot ? '' : ds.slot; return true;
      case 'step':
        en = entry(ds.slot); vm = trainVM();
        var it = vm.items.filter(function (x) { return x.slotId === ds.slot; })[0];
        var tg = it.amrapTarget || it.reps;
        var v = en.v === null || en.v === '' || en.v === undefined ? (Number(ds.d) > 0 ? tg : tg - 1) : Number(en.v) + Number(ds.d);
        en.v = Math.max(0, Math.min(it.inputType === 'cardio' ? 300 : 60, v)); if (navigator.vibrate) navigator.vibrate(8); return true;
      case 'amrap': en = entry(ds.slot); vm = trainVM(); var ait = vm.items.filter(function (x) { return x.slotId === ds.slot; })[0]; en.v = el.value === '' ? null : Math.max(0, Math.min(ait && ait.inputType === 'cardio' ? 300 : 60, parseInt(el.value, 10) || 0)); return true;
      case '5rm': entry(ds.slot).new5RM = el.value; return true;
      case 'done': en = entry(ds.slot); en.v = en.v === ds.v ? null : ds.v; return true;
      case 'cardiodone':
        en = entry(ds.slot); vm = trainVM();
        var cit = vm.items.filter(function (x) { return x.slotId === ds.slot; })[0];
        var goalMin = Number(cit && (cit.amrapTarget || cit.reps)) || 0;
        en.v = en.v !== null && en.v !== '' && Number(en.v) >= goalMin ? null : goalMin;
        return true;
      case 'setrep':
        en = entry(ds.slot); vm = trainVM();
        var its = vm.items.filter(function (x) { return x.slotId === ds.slot; })[0];
        if (!en.sets) en.sets = [];
        var ix = Number(ds.i), base = (its.scheme && its.scheme.repMin) || its.reps || 8, cur = en.sets[ix];
        var nv = cur === null || cur === undefined || cur === '' ? (Number(ds.d) > 0 ? base : Math.max(0, base - 1)) : Number(cur) + Number(ds.d);
        en.sets[ix] = Math.max(0, Math.min(60, nv)); if (navigator.vibrate) navigator.vibrate(8); return true;
      case 'setin':
        en = entry(ds.slot); if (!en.sets) en.sets = [];
        en.sets[Number(ds.i)] = el.value === '' ? null : Math.max(0, Math.min(60, parseInt(el.value, 10) || 0)); return true;
      case 'miss': en = entry(ds.slot); en.miss = !!el.checked; return true;
      case 'reps': entry(ds.slot).reps = el.value; return true;
      case 'skip':
        if (t.log) t.log.more = false;
        en = entry(ds.slot);
        var skipVm = trainVM();
        var skipIt = skipVm.items.filter(function (x) { return x.slotId === ds.slot; })[0];
        var nLogged = (en.groups && en.groups.length) || en.done || 0;
        var skipCloses = !!(skipIt && !en.skip && SL.skipWouldClose(skipVm.items, skipIt));
        if (!en.skip && (nLogged || skipCloses)) {
          var skipBody = nLogged
            ? ('已记下 ' + nLogged + ' 组，跳过后本动作不计入完成，稍后可恢复。')
            : '跳过后本动作不计入完成，稍后可恢复。';
          if (skipCloses) {
            var remaining = Object.assign({}, t.draft);
            delete remaining[ds.slot];
            skipBody += FirstSession.summary({ entries: remaining }).valid ? '跳过后将完成本次训练。' : '没有实际完成的组，不会保存为一次训练。';
          }
          confirmBox('跳过这个动作？', skipBody, function () {
            en.skip = true; t.more = ''; t.log = null; persistOpen(); render();
          });
          return false;
        }
        en.skip = !en.skip; t.more = ''; t.log = null;
        if (skipIt) SL.syncEngine(en, skipIt);
        return true;
      case 'editW': en = entry(ds.slot); en.editW = !en.editW; t.open = true; t.more = ''; return true;
      case 'wstep':
        en = entry(ds.slot); vm = trainVM();
        var iw = vm.items.filter(function (x) { return x.slotId === ds.slot; })[0];
        var nw = GZ.nudgeWeight(iw.name, iw.equip, iw.weight, Number(ds.d), iw.wStep);
        SL.syncWeight(en, iw, nw);
        syncWeightToPlan(vm, iw, en, nw);
        if (en.pending) { en.pending.weight = nw; en.pending.weightTouched = en.w != null; }
        if (navigator.vibrate) navigator.vibrate(8); return true;
      case 'winput':
        en = entry(ds.slot); vm = trainVM();
        var iw2 = vm.items.filter(function (x) { return x.slotId === ds.slot; })[0];
        var cleanW2 = SL.syncWeight(en, iw2, el.value);
        if (cleanW2 != null) syncWeightToPlan(vm, iw2, en, cleanW2);
        if (en.pending) { en.pending.weight = cleanW2 != null ? cleanW2 : iw2.autoWeight; en.pending.weightTouched = en.w != null; }
        return true;
      case 'wreset':
        en = entry(ds.slot); vm = trainVM();
        var iw3 = vm.items.filter(function (x) { return x.slotId === ds.slot; })[0];
        delete en.w;
        syncWeightToPlan(vm, iw3, en, null, { reset: true });
        if (en.pending) {
          en.pending.weight = iw3 && iw3.baseWeight != null ? iw3.baseWeight : (iw3 ? iw3.autoWeight : en.pending.weight);
          en.pending.weightTouched = false;
        }
        return true;
      case 'dot':
        en = entry(ds.slot); vm = trainVM();
        var it2 = vm.items.filter(function (x) { return x.slotId === ds.slot; })[0], i = Number(ds.i);
        en.done = en.done === i + 1 ? i : i + 1;
        if (en.done === i + 1 && en.done < it2.sets) beginRest(Number(ds.rest), ds.name);
        return true;
      case 'rest': beginRest(Number(ds.rest), ds.name); return false;
      case 'cancelEdit': clearOpenChrome(); t.recordId = null; t.createdAt = null; t.day = null; t.draft = null; t.deload = undefined; t.date = GZ.today(); t.bw = ''; t.note = ''; t.focus = null; t.focusKey = ''; return true;
      case 'submit': submit(); return false;
      case 'overview': leaveTrainTab(); S.tab = 'plan'; S.plan.view = ''; S.plan.slot = null; S.plan.detail = null; S.stats.ex = null; render(); return false;
      case 'resumetpl': return planAct(act, ds);
      case 'exploreplans': leaveTrainTab(); S.tab = 'plan'; S.plan.view = 'lib'; return true;
      case 'opendetail':
        leaveTrainTab();
        var curOpen = GZ.activeProgram(load());
        S.tab = 'plan'; S.plan.view = 'browse'; S.plan.tpl = curOpen ? GZ.templateKey(curOpen.template) : '';
        render(); return false;
      case 'closeResult':
        if (t._celTimer) { clearTimeout(t._celTimer); t._celTimer = null; }
        t.result = null; t.celebrate = null; return true;
      case 'gotoStats': leaveTrainTab(); t.result = null; S.tab = 'stats'; S.data.seg = 0; return true;
      case 'gotoGoals': leaveTrainTab(); t.result = null; S.tab = 'stats'; S.data.seg = 2; S.data.gtab = Number(ds.gtab) === 1 ? 1 : 0; return true;
    }
  }
  function shDate(ms) {
    try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms || Date.now())); }
    catch (e2) { return GZ.today(); }
  }
  function companionBus(type, payload) {
    if (window.CompanionView) CompanionView.machine.dispatch(type, payload || {});
  }
  function sessionReady(vm) {
    return !!(vm && !vm.locked && !vm.editing && vm.total > 0 && vm.filled === vm.total &&
      FirstSession.summary({ entries: S.train.draft }).valid);
  }
  function kgComma(n) {
    return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function buildFinish(db, rec) {
    var s = GZ.sessionResult(db, rec.id);
    if (!s) return null;
    var rdn = GZ.roundInfo(db);
    var wDone = rdn.week > s.week;
    var isCont = GZ.progressionOf(db).id === 'gzclp';
    var dCyc = GZ.cycleOf(s.week, db.params).cycle;
    var nCyc = GZ.cycleOf(rdn.week, db.params).cycle;
    var cyc = GZ.cycleOf(s.week, db.params);
    var model = Home.completionModel(s, { cycleDone: !isCont && wDone && nCyc > dCyc, weekDone: wDone, cycle: dCyc });
    model.context = Home.sessionStamp(s.rec.date, isCont ? s.week : cyc.wc, isCont ? 1 : cyc.cycle, s.rec.day);
    model.logId = rec.id;
    model.actual = FirstSession.summary(rec);
    var next = pendingTrainDay(rdn.days) || rdn.days.find(function (d) { return d.id === rdn.next; });
    model.nextDay = next && next.name;
    model.nextDayId = next && next.id;
    model.advice = FirstSession.advice(s);
    var program = GZ.activeProgram(db);
    if (program && program.trainingModel) {
      model.context = trainingStamp(s.rec.date, { trainingModel: program.trainingModel, week: s.week, day: s.rec.day });
      model.roundProgress = (wDone ? rdn.total : rdn.done) + '/' + rdn.total;
      model.title = wDone ? '第 ' + s.week + ' 轮完成' : '训练完成';
      model.progressNote = FirstSession.progress(db, s, program.trainingIntent);
      if (wDone) model.nextPhase = GZ.trainingPhase(db);
    }
    model.day = s.rec.day;
    model.weekDone = !!wDone;
    model.cycleDone = !model.roundProgress && !isCont && wDone && nCyc > dCyc;
    model.cycle = dCyc;
    model.recap = Recap ? Recap.buildSessionRecap(db, rec.id) : null;
    return model;
  }
  function resetAfterSave(doneDay, keepDraftDay) {
    var t = S.train;
    if (!keepDraftDay) dropTrainDay(doneDay);
    t.recordId = null;
    t.createdAt = null;
    t.deload = undefined;
    t.draft = null;
    t.focus = null;
    t.focusKey = '';
    t.bw = '';
    t.note = '';
    t.day = doneDay;
    t.date = GZ.today();
    clearOpenChrome();
  }
  function persistNewSession(vm) {
    var t = S.train;
    if (t._saving) return false;
    t._saving = true;
    var db = load();
    var prevLifeCount = Share && Share.allFacts ? Share.allFacts(db).length : (db.records || []).length;
    var bw = t.bw ? Number(t.bw) : null;
    // 新建训练严格按用户实际完成保存时的当天日期落库，避免页面隔夜保活或跨天草稿把旧日期写进记录
    var sessionDate = GZ.today();
    t.date = sessionDate;
    var doneDay = t.day;
    var rec = GZ.saveRecord(db, {
      date: sessionDate, day: t.day, deload: vm.deload, note: t.note, bw: bw,
      entries: t.draft, createdAt: Date.now()
    });
    if (bw > 0) db.params.bodyWeight = bw;
    var persisted = save(db);
    t._saving = false;
    if (!persisted) {
      t.saveFail = true;
      t.log = null;
      t.result = null;
      t.celebrate = null;
      t.open = true;
      toast('这次训练还没记到本机');
      return false;
    }
    t.saveFail = false;
    if (FirstSession.summary(rec).valid) {
      observe(function (state) {
        if (!state.startedAt || state.saves.some(function (s) { return s.id === rec.id; })) return false;
        var at = Date.now();
        if (!state.firstLogAt) state.firstLogAt = at;
        if (state.saves.length && at - state.enteredAt > 7 * 86400000) return false;
        state.saves.push({ id: rec.id, date: sessionDate, at: at });
      });
    }
    var backfill = sessionDate !== shDate();
    resetAfterSave(doneDay);
    t.result = buildFinish(db, rec);
    // 原始 GZCLP 档案保留完成卡的快捷修改入口；新计划返回今天直接接下一练。
    if (t.result && (GZ.activePid(db) !== GZ.LEGACY_PID || pendingTrainDay(db.days))) t.day = t.result.nextDayId;
    var nextLifeCount = Share && Share.allFacts ? Share.allFacts(db).length : (db.records || []).length;
    var growthMilestone = window.CompanionCore && CompanionCore.didLevelUp ? CompanionCore.didLevelUp(prevLifeCount, nextLifeCount) : 0;
    if (navigator.vibrate) navigator.vibrate(20);
    if (SL.shouldCelebrate({ persisted: true, backfill: backfill }) && !motionReduce()) {
      var rHl = t.result && t.result.recap && t.result.recap.highlights ? t.result.recap.highlights : {};
      var celCue = Coach ? Coach.celebrateLine({
        date: sessionDate, programId: GZ.recPid(rec), hidden: coachHidden(), quiet: Coach.quietDay(vm),
        recordId: rec && rec.id,
        result: t.result,
        challengeDone: rHl.challengeDone || null,
        newSurprises: rHl.newSurprises || [],
        growthMilestone: growthMilestone
      }) : { headline: '这一练稳稳拿下！', subline: '已记在本机', levelUp: false, mood: 'happy' };
      companionBus('complete', { persisted: true, eventId: rec && rec.id ? ('session:' + rec.id) : '', redo: false, backfill: false, levelUp: !!celCue.levelUp });
      t.celebrate = { line: celCue.headline, subline: celCue.subline || '已记在本机', levelUp: !!celCue.levelUp, growthTier: companionGrowthTier(db) };
    } else {
      t.celebrate = null;
      t._finishIn = true;
    }
    persistOpen();
    return true;
  }
  function saveEdit() {
    var t = S.train;
    var vm = trainVM();
    if (t._saving) return false;
    if (!(vm.total > 0 && vm.filled === vm.total)) { toast('还有没记完的动作'); return false; }
    t._saving = true;
    var db = load();
    var bw = t.bw ? Number(t.bw) : null;
    var doneDay = t.day;
    var rec = GZ.saveRecord(db, {
      id: t.recordId, date: t.date, day: t.day, deload: vm.deload, note: t.note, bw: bw,
      entries: t.draft, createdAt: t.createdAt || Date.now()
    });
    if (bw > 0) db.params.bodyWeight = bw;
    var persisted = save(db);
    t._saving = false;
    if (!persisted) { toast('这次修改还没记到本机'); return false; }
    resetAfterSave(doneDay, true);
    t.result = null;
    t.celebrate = null;
    persistOpen();
    toast('已保存');
    return true;
  }
  function maybeAutoClose() {
    var t = S.train;
    if (!t || t._saving || t.recordId || t.saveFail || t.result || t.celebrate || t.closeConfirm) return false;
    var vm = trainVM();
    if (!sessionReady(vm)) return false;
    return persistNewSession(vm);
  }
  function renderCelebrate() {
    var cel = S.train.celebrate || {};
    var headline = cel.line || '这一练稳稳拿下！';
    var subline = cel.subline || '已记在本机';
    var mood = cel.levelUp ? 'surprise' : 'happy';
    var particles = '';
    if (!motionReduce()) {
      var pts = [[-72, -88, 0], [-42, -118, 60], [-12, -96, 110], [22, -124, 40], [58, -92, 90], [84, -62, 130], [-88, -44, 80], [38, -70, 150], [-58, -66, 170], [8, -140, 120]];
      particles = '<span class="celebrate-particles" aria-hidden="true">' + pts.map(function (p) { return '<i style="--dx:' + p[0] + 'px;--dy:' + p[1] + 'px;--d:' + p[2] + 'ms"></i>'; }).join('') + '</span>';
    }
    return '<div class="finish-celebrate" data-act="celskip" role="button" tabindex="0" aria-label="继续查看本次训练总结">' + particles +
      '<div class="pedestal"><div class="seven-frame"><div class="companion-slot" id="companionSlot" data-comp-size="L" data-comp-scene="celebrate" data-comp-mood="' + mood + '" data-comp-growth="' + (cel.growthTier || 0) + '" aria-hidden="true"></div></div><span class="ground-shadow" aria-hidden="true"></span></div>' +
      '<p class="celebrate-headline">' + esc(headline) + '</p>' +
      '<p class="celebrate-line">' + esc(subline) + '</p>' +
      '<p class="celebrate-skip">轻点继续</p></div>';
  }
  function renderFinish() {
    var r = S.train.result;
    if (!r) return '';
    var enter = S.train._finishIn ? ' is-in' : '';
    S.train._finishIn = false;
    var rc = r.recap || null;
    var hl = rc && rc.highlights && rc.highlights.primary ? rc.highlights.primary : null;
    var vs = rc && rc.highlights ? rc.highlights.vsSameDay : null;
    var isRust = hl && (hl.kind === 'pr' || hl.kind === 'upgrade');

    var topMeta = rc
      ? '<div class="fin-top"><span class="fin-plan-pill">' + esc(rc.identity.name) + ' · #' + rc.seq + ' 练</span><span class="fin-week-pill">' +
        (r.roundProgress ? '本轮 ' + esc(r.roundProgress) : '本周 ' + rc.matrix.weekDone + '/' + Math.max(1, rc.matrix.weekTotal)) + '</span></div>'
      : '';

    var pills = '';
    if (hl) {
      pills += '<span class="fin-pill ' + (isRust ? 'is-rust' : 'is-mint') + '">' + esc(hl.tag || '今日高光') + '</span>';
    }
    if (vs) {
      pills += '<span class="fin-pill ' + (vs.up ? 'is-mint' : 'is-muted') + '">' + esc(vs.shortText) + '</span>';
    }
    var hlHead = hl ? '<div class="fin-hl-head">' + esc(hl.headline) + '</div>' + (hl.detail ? '<div class="fin-hl-sub">' + esc(hl.detail) + '</div>' : '') : '';
    var actual = r.actual, loaded = r.volume > 0;
    var metrics = [];
    if (actual.sets && (loaded || actual.minutes)) metrics.push('实际完成 <b>' + actual.sets + '</b> 组');
    if (actual.minutes && loaded) metrics.push('有氧 <b>' + actual.minutes + '</b> 分钟');
    if (r.adds > 0) metrics.push('加重 <b>' + r.adds + '</b> 项');
    var heroCard = '<div class="fin-hero">' +
      (pills && loaded ? '<div class="fin-pills">' + pills + '</div>' + hlHead : '') +
      '<p class="finish-k">' + (loaded ? '本次容量' : actual.minutes ? '有氧时长' : '实际完成') + '</p>' +
      '<p class="finish-vol"><span class="num">' + (loaded ? kgComma(r.volume) : actual.minutes || actual.sets) +
      '</span> <small>' + (loaded ? 'kg' : actual.minutes ? '分钟' : '组') + '</small></p>' +
      '<div class="fin-kpis">' + metrics.map(function (m) {
        return '<span class="fin-kpi">' + m + '</span>';
      }).join('') + '</div>' +
      (r.progressNote ? '<p class="fin-hl-sub">' + esc(r.progressNote) + '</p>' : '') +
      (r.nextDay ? '<p class="fin-hl-sub">下一练 · ' + esc(r.nextDay) + '</p>' : '') +
      (r.advice ? '<p class="fin-hl-sub">' + esc(r.advice) + '</p>' : '') +
      (r.nextPhase ? '<p class="fin-hl-sub">下一轮 · ' + esc(r.nextPhase.label + '。' + r.nextPhase.advice) + '</p>' : '') + '</div>';

    var vizBlock = '';
    if (loaded && rc && RecapCards) {
      var topM = (rc.muscles && rc.muscles.ranked ? rc.muscles.ranked : []).slice(0, 3);
      var muscleChips = topM.length
        ? topM.map(function (m) { return '<span class="fin-m-chip' + (m.level >= 3 ? ' hi' : '') + '">' + esc(m.label) + ' <b>' + m.sets + '组</b></span>'; }).join('')
        : '<span class="fin-m-empty">本次以有氧/基础动作为主</span>';
      var anaCard = '<div class="fin-viz-card"><div class="fin-viz-h"><span>肌群刺激热力</span><span class="fin-viz-s">' + (rc.muscles ? rc.muscles.totalSets : 0) + ' 组</span></div>' +
        '<div class="fin-ana-wrap">' + RecapCards.anatomySvg(rc.muscles, 'light') + '</div>' +
        '<div class="fin-m-chips">' + muscleChips + '</div></div>';

      var lead = rc.curves && rc.curves[0] ? rc.curves[0] : null;
      var curveCard = '';
      if (lead) {
        var cHint = lead.added && lead.nextWeight && lead.nextWeight > lead.currentWeight
          ? '加重 → 下次 ' + GZ.fmtW(lead.nextWeight) + ' kg'
          : (lead.deltaFromStart > 0 ? '较起点 +' + GZ.fmtW(lead.deltaFromStart) + ' kg' : (lead.nextWeight ? '下次 ' + GZ.fmtW(lead.nextWeight) + ' kg' : '起点基准'));
        curveCard = '<div class="fin-viz-card"><div class="fin-viz-h"><span>主项走势</span><span class="fin-viz-badge">' + esc(lead.badge || '主项') + '</span></div>' +
          '<div class="fin-cv-name">' + esc(lead.name) + '</div>' +
          '<div class="fin-cv-w num">' + esc(GZ.fmtW(lead.currentWeight)) + ' <small>kg</small></div>' +
          '<div class="fin-cv-hint' + (lead.added ? ' is-rust' : '') + '">' + esc(cHint) + '</div>' +
          RecapCards.sparklineSvg(lead, 'light') + '</div>';
      } else {
        curveCard = '<div class="fin-viz-card"><div class="fin-viz-h"><span>计划节奏</span><span class="fin-viz-s">累计 #' + rc.seq + '</span></div>' +
          '<div class="fin-cv-name">' + esc(rc.identity.name) + '</div>' +
          '<div class="fin-cv-w num">' + kgComma(rc.cumVolume) + ' <small>kg</small></div>' +
          '<div class="fin-cv-hint">本计划累计总容量</div></div>';
      }
      vizBlock = '<div class="fin-viz-grid">' + anaCard + curveCard + '</div>';
    }

    var goalBlock = '';
    if (rc && rc.highlights) {
      var stmp = rc.highlights.socialStamp;
      var ch = rc.highlights.challenge;
      var pc = rc.highlights.periodChallenges;
      var nb = rc.highlights.newBadges && rc.highlights.newBadges[0];
      var ng = rc.highlights.nextGoal;
      if (stmp) {
        var isWarm = stmp.kind === 'challenge' || stmp.kind === 'surprise' || stmp.kind === 'period';
        var toTab = (stmp.kind === 'surprise' || stmp.kind === 'cycle' || stmp.kind === 'badge') ? '1' : '0';
        goalBlock = '<button type="button" class="fin-goal is-tap is-unlocked' + (isWarm ? ' is-warm' : '') + '" data-act="gotoGoals" data-gtab="' + toTab + '"><div class="fin-goal-top"><span class="fin-goal-k">' + esc(stmp.tag || '训练纪念') + '</span><span class="fin-goal-pct">已点亮 ›</span></div><div class="fin-goal-t">' + (stmp.e ? '<span class="fin-goal-e" aria-hidden="true">' + esc(stmp.e) + '</span> ' : '') + esc(stmp.title) + '</div>' + (stmp.desc ? '<div class="fin-goal-s">' + esc(stmp.desc) + '</div>' : '') + '</button>';
      } else if (nb) {
        goalBlock = '<button type="button" class="fin-goal is-tap is-unlocked" data-act="gotoGoals" data-gtab="1"><div class="fin-goal-top"><span class="fin-goal-k">新解锁荣誉</span><span class="fin-goal-pct">去看看 ›</span></div><div class="fin-goal-t">' + esc(nb.title) + '</div>' + (nb.desc ? '<div class="fin-goal-s">' + esc(nb.desc) + '</div>' : '') + '</button>';
      } else if (pc && (pc.week || pc.month)) {
        var activeP = (pc.week && !pc.week.achieved) ? pc.week : (pc.month || pc.week);
        goalBlock = '<button type="button" class="fin-goal is-tap' + (activeP.achieved ? ' is-unlocked' : '') + '" data-act="gotoGoals" data-gtab="0"><div class="fin-goal-top"><span class="fin-goal-k">' + esc(activeP.label + ' · ' + activeP.title) + '</span><span class="fin-goal-pct num">' + (activeP.achieved ? '已达成 ›' : (activeP.pct + '% ›')) + '</span></div>' +
          '<div class="fin-goal-track"><span style="width:' + Math.max(6, Math.min(100, activeP.pct)) + '%"></span></div>' +
          '<div class="fin-goal-s">' + esc(activeP.progressText) + '</div></button>';
      } else if (ch && ch.target > 0) {
        var deltaTag = ch.deltaInSession > 0 ? (' · 本次推进 +' + GZ.fmtW(ch.deltaInSession) + ' ' + ch.unit) : '';
        goalBlock = '<button type="button" class="fin-goal is-tap" data-act="gotoGoals" data-gtab="0"><div class="fin-goal-top"><span class="fin-goal-k">挑战标杆 · ' + esc(ch.title) + '</span><span class="fin-goal-pct num">' + ch.pct + '% ›</span></div>' +
          '<div class="fin-goal-track"><span style="width:' + Math.max(6, Math.min(100, ch.pct)) + '%"></span></div>' +
          '<div class="fin-goal-s">' + esc(ch.progressText + deltaTag) + '</div></button>';
      } else if (ng && ng.pct >= 85) {
        goalBlock = '<button type="button" class="fin-goal is-tap" data-act="gotoGoals" data-gtab="0"><div class="fin-goal-top"><span class="fin-goal-k">即将解锁 · ' + esc(ng.title) + '</span><span class="fin-goal-pct num">' + ng.pct + '% ›</span></div>' +
          '<div class="fin-goal-track"><span style="width:' + Math.max(6, Math.min(100, ng.pct)) + '%"></span></div>' +
          '<div class="fin-goal-s">' + esc(ng.summary) + '</div></button>';
      }
    }

    var rows = (r.rows || []).map(function (row) {
      var side = '';
      if (row.added) side += '<div class="finish-add">加重</div>';
      if (row.next && row.next.kind === 'kg') side += '<div class="finish-next-l">下次</div><div class="finish-next-w">' + esc(GZ.fmtW(row.next.value)) + ' <small>' + esc(row.next.unit || 'kg') + '</small></div>';
      else if (row.next && row.next.text) side += '<div class="finish-next-l">下次</div><div class="finish-next-w stage">' + esc(row.next.text) + '</div>';
      return '<div class="finish-row"><div class="finish-main"><div class="finish-name">' + esc(row.name) + '</div><div class="finish-sub">' + esc(row.result) + '</div></div>' + (side ? '<div class="finish-side">' + side + '</div>' : '') + '</div>';
    }).join('');

    return '<div class="finish-screen' + enter + '">' +
      topMeta +
      '<p class="finish-ctx">' + esc(r.context || '') + '</p>' +
      '<h1 class="finish-title">' + esc(r.title || '训练完成') + '</h1>' +
      heroCard +
      vizBlock +
      goalBlock +
      '<div class="finish-list fin-list-card"><div class="fin-list-h">本次动作与下次安排</div>' + rows + '</div>' +
      '<div class="finish-actions">' +
        '<button type="button" class="home-cta" data-act="shareopen" data-id="' + esc(r.logId) + '">生成小红书战报（3 张套图）</button>' +
        '<div class="finish-links">' +
          '<button type="button" data-act="closeResult">完成返回</button>' +
          '<button type="button" data-act="gotoStats">查看数据</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }
  function submit() {
    var db0 = load(), cur0 = GZ.activeProgram(db0);
    if (cur0 && cur0.status !== 'active' && !S.train.recordId) return toast(cur0.status === 'paused' ? '计划已暂停' : '计划已结束');
    var t = S.train;
    if (t.recordId) { if (saveEdit()) render(); return; }
    var vm = trainVM();
    if (vm.locked || !sessionReady(vm)) return;
    persistNewSession(vm);
    render();
  }
  function openSwap(slot) {
    var t = S.train, vm = trainVM(), it = vm.items.filter(function (x) { return x.slotId === slot; })[0];
    var ctx = GZ.swapContext(load(), t.day, slot);
    t.swap = { show: true, slotId: slot, dayId: t.day, slotRole: (ctx && ctx.role) || (it && it.role) || 'accessory', category: ctx.category, fit: 'plan', q: '', sel: '', scope: 'once', curName: it.name, planName: it.planName,
      isSub: it.sub, editing: !!t.recordId, rotates: ctx.rotates, week: ctx.week, weight: ctx.weightText, ctxW: ctx.weight, lastW: ctx.lastW,
      prescription: ctx.prescription, options: vm.trainingModel && !t.recordId ? GZ.exerciseOptions(load(), slot) : [] };
  }
  function swapLib() { var sw = S.train.swap; return GZ.buildLibrary(load(), { slotId: sw.slotId, category: sw.category, fit: sw.fit, q: sw.q, current: sw.curName }); }
  function swapRows(sw) {
    var lib = swapLib(), h = '';
    var options = !sw.q && sw.fit === 'plan' && !sw.isSub ? sw.options : null;
    if (options && options.length) {
      h = '<div class="sec-h">同类动作</div><div class="list">' + options.map(function (x) {
        return '<button type="button" class="cell variant" data-act="swappick" data-name="' + esc(x.name) +
          '" aria-pressed="' + (sw.sel === x.name) + '"><span class="flex1">' + esc(x.name) +
          '<small>' + esc(x.reason) + '</small></span>' + CHEV + '</button>';
      }).join('') + '</div><div class="sec-h">其他动作</div>';
      lib.list = lib.list.filter(function (x) { return !options.some(function (o) { return o.name === x.name; }); });
    }
    return h + '<div class="list">' + libRows(lib, { pick: true, sel: sw.sel, empty: '没有找到相关动作，请调整筛选或关键词' }) + '</div>';
  }
  function updateSwapList() {
    var el = document.getElementById('swapList'), sw = S.train.swap; if (!el) return;
    el.innerHTML = swapRows(sw);
    var sg = document.getElementById('swapSeg'); if (sg) sg.style.display = sw.q ? 'none' : '';
  }
  function renderSwap() {
    var t = S.train, sw = t.swap, cat = sw.category, h = '';
    var enter = t._subIn ? ' qm-enter' : '';
    t._subIn = false;
    var vm = trainVM();
    var backLabel = t.log ? '记组' : '今天';
    var backAria = t.log ? '返回记组页' : (vm && vm.isNextWeek ? '返回下周列表' : '返回今日列表');
    var rightAct = sw.isSub ? '<button type="button" class="sub-top-act" data-act="swaprestore">恢复 ' + esc(sw.planName) + '</button>' : '';
    h += '<div class="subpage swap-page' + enter + '">' +
      subpageTop('closeswap', backLabel, backAria, rightAct) +
      '<div class="sub-scroll' + (sw.sel ? ' has-foot' : '') + '">' +
      '<p class="sub-kicker">' + esc(cat.label) + ' · 当前 ' + esc(sw.curName) + (sw.planName !== sw.curName ? '（原 ' + esc(sw.planName) + '）' : '') + '</p>' +
      '<h1 class="sub-title">更换动作</h1>' +
      '<div class="search"><span class="search-ic">⌕</span><input class="search-in" data-act="swapq" value="' + esc(sw.q) + '" placeholder="搜索动作、部位或器械"></div>' +
      (cat.locked
        ? '<div class="sec-f t1-only">' + esc(cat.hint) + '</div>'
        : '<div id="swapSeg"' + (sw.q ? ' style="display:none"' : '') + '>' + seg(fitChoices(cat).map(function (x) { x.on = (x.data.indexOf('"' + sw.fit + '"') >= 0); return x; }), -1, 'swapfit') + '</div>' +
          (cat.hint ? '<div class="sec-f">' + esc(cat.hint) + '</div>' : '')) +
      '<div class="lib-list" id="swapList">' + swapRows(sw) + '</div>' +
      '</div>';
    if (sw.sel) {
      var guide = exerciseGuide(load(), sw.sel);
      h += '<div class="sub-foot swap-dock">';
      if (!sw.editing) h += seg([{ html: '仅本次', on: sw.scope === 'once', data: ' data-s="once"' }, { html: '以后都用', on: sw.scope === 'perm', data: ' data-s="perm"' }], -1, 'swapscope', 'swap-scope');
      h += '<div class="swap-rec">' + exerciseStage(guide, false) +
        '<div class="swap-info"><b>' + esc(sw.sel) + '</b><div class="swap-equip">' + esc(guide.equipLabel) + '</div>' +
        (sw.selEquip === '有氧' ? '' : '<div class="swap-rec-v num">推荐 ' + esc(sw.recText) + (sw.recUnit === '自重' ? '' : ' ' + esc(sw.recUnit)) + '</div>') +
        '<div class="swap-rec-n">' + esc(sw.recNote) + '</div></div></div>';
      if (sw.scope === 'perm' && !sw.editing && sw.selEquip !== '自重' && sw.selEquip !== '有氧') h += '<div class="list"><div class="cell"><span class="flex1">起始重量</span><input class="cell-in num" inputmode="decimal" data-act="swapw" value="' + esc(sw.weight) + '" placeholder=" "><span class="unit">' + esc(sw.recUnit) + '</span></div></div>';
      h += '<div class="sec-f">' + (sw.scope === 'once' || sw.editing
        ? '仅替换本次训练，不改变「' + esc(sw.planName) + '」的阶段和重量。'
        : '从第 ' + sw.week + (vm.trainingModel ? ' 轮' : ' 周') + '起替换，仍按「' + esc(sw.category.label) + '」进阶，保留历史记录。') + '</div>' +
        '<button type="button" class="btn-primary swap-ok" data-act="swapok">确认更换</button></div>';
    }
    return h + '</div>';
  }
  function loggedSwap(en) {
    return !!((en.groups && en.groups.length) || en.done || (en.v != null && en.v !== '') || (en.sets && en.sets.length) || (en.held && Object.keys(en.held).length));
  }
  function clearSlotTransient(slot) {
    var t = S.train;
    clearRestSlot(slot);
    if (t.gate && t.gate.slot === slot) t.gate = null;
    if (t.gates) delete t.gates[slot];
    if (t.miss && t.miss.slot === slot) t.miss = null;
    if (t.missBuffer) delete t.missBuffer[slot];
    if (t.quickRetry && t.quickRetry.slot === slot) t.quickRetry = null;
    if (t.closeConfirm && t.closeConfirm.slot === slot) t.closeConfirm = null;
    if (t.log && t.log.slot === slot) {
      var en = entry(slot);
      var it = itemBySlot(trainVM(), slot);
      t.log.hold = null;
      t.log.holdReps = '';
      t.log.iconHint = false;
      t.log.gateReps = '';
      t.log.correct = null;
      t.log.fail = null;
      t.log.retryBatch = null;
      t.log.more = false;
      t.log.wedit = false;
      t.log.screen = (it && (en.groups || []).length >= it.sets) ? 'done' : 'work';
    }
  }
  function retargetLogged(en, fromName, toName) {
    var stashed = SL.holdForSwap(en, fromName);
    var back = SL.restoreHeld(stashed, toName);
    var keep = stashed.held;
    Object.keys(en).forEach(function (k) { delete en[k]; });
    Object.assign(en, back, { held: keep });
  }
  function swapRestore() {
    var t = S.train, sw = t.swap;
    if (!sw || !sw.slotId) return false;
    var en = entry(sw.slotId);
    var had = !!((en.groups && en.groups.length) || en.done || (en.v != null && en.v !== '') || (en.sets && en.sets.length));
    var applyRestore = function () {
      var hadHeld = !!(en.held && en.held[sw.planName]);
      retargetLogged(en, sw.curName, sw.planName);
      delete en.ex;
      if (!hadHeld) en.w = null;
      dismissSwap();
      clearSlotTransient(sw.slotId);
      persistOpen();
      render();
    };
    if (had) {
      confirmBox('恢复原动作？', '已记下的组留在原来的动作上，不会算进「' + sw.planName + '」。', applyRestore);
      return false;
    }
    applyRestore();
    return false;
  }
  function swapConfirm() {
    var t = S.train, sw = t.swap, en = entry(sw.slotId);
    var wEl = document.querySelector('[data-act=swapw]'); if (wEl) sw.weight = wEl.value;
    var had = loggedSwap(en);
    if (sw.scope === 'once' || sw.editing) {
      var applyOnce = function () {
        var hadHeld = !!(en.held && en.held[sw.sel]);
        retargetLogged(en, sw.curName, sw.sel);
        en.ex = sw.sel;
        if (!hadHeld || sw.weightTouched) en.w = Number(sw.weight) || 0;
        toast('本次改为 ' + sw.sel + ' · ' + sw.recText + (sw.recUnit === '自重' ? '' : ' ' + sw.recUnit));
        dismissSwap(); clearSlotTransient(sw.slotId); persistOpen(); render();
      };
      if (had) {
        confirmBox('更换这个动作？', '已记下的组留在原来的动作上，不会算进新动作。换回来还能看到。', applyOnce);
        return false;
      }
      applyOnce();
      return false;
    }
    var applyPerm = function () {
      var w = parseFloat(sw.weight);
      if (isNaN(w) || w < 0) { toast('请填写起始重量'); return; }
      var db = load(), r = GZ.swapSlot(db, sw.dayId, sw.slotId, sw.sel, w);
      if (r && r.error) { toast(r.error); return; }
      if (!save(db)) { toast('这次更换还没记到本机'); return; }
      retargetLogged(en, sw.curName, sw.sel);
      delete en.ex; en.w = null; en.editW = false;
      toast(r && r.base ? '已更换为 ' + sw.sel : GZ.weekText(r.fromWeek, db.params) + '起改为 ' + sw.sel);
      dismissSwap(); clearSlotTransient(sw.slotId); persistOpen(); render();
    };
    if (had) {
      confirmBox('更换这个动作？', '已记下的组留在原来的动作上，不会算进新动作。换回来还能看到。', applyPerm);
      return false;
    }
    applyPerm();
    return false;
  }
  function startEdit(id) {
    var db = load(), rec = GZ.getRecord(db, id);
    if (!rec) return false;
    if (historyReadOnly() || GZ.recPid(rec) !== GZ.activePid(db)) {
      toast('这套计划的记录只读');
      return false;
    }
    var draft = GZ.editDraftFromRecord(db, rec);
    if (!draft) return false;
    S.edit = {
      recordId: id,
      day: rec.day,
      deload: !!rec.deload,
      draft: draft,
      date: rec.date || GZ.today(),
      bw: rec.bw != null ? String(rec.bw) : '',
      note: rec.note || '',
      createdAt: rec.createdAt,
      dirty: {},
      _subIn: true
    };
    return true;
  }
  function editVM() {
    var ed = S.edit;
    if (!ed) return null;
    var db = load();
    return GZ.buildTrain(db, { day: ed.day, recordId: ed.recordId, draft: ed.draft, deload: ed.deload });
  }
  function editPreviewLine(it) {
    if (!it || !it.preview || it.skip) return '';
    var parts = [];
    if (it.preview.volume > 0) parts.push('容量 ' + Math.round(it.preview.volume) + ' kg');
    if (it.preview.nextWeight != null && !it.isBW && !it.isCardio) {
      parts.push('下次 ' + GZ.fmtW(it.preview.nextWeight) + ' ' + (it.unitText || 'kg') + (it.preview.nextStage ? ' · ' + it.preview.nextStage : ''));
    } else if (it.preview.nextStage) {
      parts.push('下次 ' + it.preview.nextStage);
    }
    return parts.join(' · ');
  }
  function renderRecordEditPage() {
    var ed = S.edit;
    if (!ed) return '';
    var db = load(), vm = editVM();
    if (!vm) { S.edit = null; return ''; }
    var enter = ed._subIn ? ' qm-enter' : '';
    ed._subIn = false;
    var isGzclp = GZ.progressionOf(db).id === 'gzclp';
    var h = '<div class="subpage record-edit-page' + enter + '">' +
      subpageTop('editcancel', '取消', '取消修改', '<span class="re-top-tag">历史记录</span>') +
      '<div class="sub-scroll has-foot">' +
      '<div class="sub-kicker">' + esc(vm.day + ' ' + vm.dayName + ' · ' + GZ.weekText(vm.week, db.params)) + '</div>' +
      '<h1 class="sub-title">' + esc(GZ.dateLabel(ed.date)) + '</h1>';
    h += '<div class="list re-meta-card">' +
      '<div class="cell"><span class="re-lbl">训练日期</span><input type="date" class="re-date-in num" data-act="eddate" value="' + esc(ed.date) + '" aria-label="训练日期"></div>' +
      '<div class="cell"><span class="re-lbl">当日体重</span><div class="re-bw-wrap"><input class="cell-in num" inputmode="decimal" data-act="edbw" value="' + esc(ed.bw) + '" placeholder="选填" aria-label="当日体重"><span class="unit">kg</span></div></div>' +
      (isGzclp || ed.deload ? '<div class="cell"><span class="re-lbl">减载周</span><label class="ios-sw green"><input type="checkbox" data-act="eddeload" ' + (vm.deload ? 'checked' : '') + '><i></i></label></div>' : '') +
      '<div class="cell re-note-row"><span class="re-lbl">训练备注</span><input class="re-note-in" data-act="ednote" value="' + esc(ed.note) + '" placeholder="选填" aria-label="训练备注"></div>' +
      '</div>';
    h += '<div class="sec-h re-sec-h">训练内容 · ' + vm.filled + '/' + vm.total + ' 项</div>';
    h += vm.items.map(function (it) {
      var judge = it.skip ? '跳过' : (it.preview ? it.preview.judgment : '未填');
      var judgeColor = it.skip ? '#6B7280' : (it.preview ? it.preview.color : '#6B7280');
      var c = '<div class="re-card' + (it.skip ? ' is-skip' : '') + '" data-slot="' + esc(it.slotId) + '">' +
        '<div class="re-head">' +
        roleTag(it.role, it.badge) +
        '<div class="re-name-wrap"><div class="re-name">' + esc(it.name) + '</div>' +
        '<div class="re-scheme">' + esc(it.repsText + (it.sub ? ' · 替换 ' + it.planName : '')) + '</div></div>' +
        '<div class="re-head-r"><span class="jtag re-judge" style="color:' + judgeColor + '">' + esc(judge) + '</span>' +
        '<button type="button" class="re-skip-btn" data-act="edskip" data-slot="' + esc(it.slotId) + '">' + (it.skip ? '恢复' : '跳过') + '</button></div></div>';
      if (!it.skip) {
        c += '<div class="re-body">';
        if (!it.isBW && !it.isCardio && it.inputType !== 'wave') {
          c += '<div class="re-row"><div class="re-field-l"><span>重量</span>' +
            (it.manual && it.baseText ? '<button type="button" class="re-reset" data-act="edwreset" data-slot="' + esc(it.slotId) + '">恢复 ' + esc(it.baseText) + '</button>' : '') +
            '</div><div class="re-ctrl"><div class="stepper">' +
            '<button type="button" class="st-btn" data-act="edwstep" data-slot="' + esc(it.slotId) + '" data-d="-1" aria-label="减重">−</button>' +
            '<input class="st-val wide num" inputmode="decimal" data-act="edw" data-slot="' + esc(it.slotId) + '" value="' + esc(it.weightText) + '" aria-label="' + esc(it.name) + '重量">' +
            '<button type="button" class="st-btn" data-act="edwstep" data-slot="' + esc(it.slotId) + '" data-d="1" aria-label="加重">+</button>' +
            '</div><span class="re-unit">' + esc(it.unitText || 'kg') + '</span></div></div>';
        }
        if (it.inputType === 'wave' && it.loads && it.loads.length) {
          c += '<div class="re-loads">' + it.loads.map(function (l) {
            return '<span class="re-load-chip num">' + esc(l.pct) + '% · ' + esc(l.weightText) + '×' + esc(l.repsText) + '</span>';
          }).join('') + '</div>';
        }
        if (it.inputType === 'cardio') {
          c += '<div class="re-row"><span class="re-field-l">实际时长</span><div class="re-ctrl"><div class="stepper">' +
            '<button type="button" class="st-btn" data-act="edstep" data-slot="' + esc(it.slotId) + '" data-d="-5" aria-label="减 5 分钟">−</button>' +
            '<input class="st-val wide num" inputmode="numeric" data-act="edamrap" data-slot="' + esc(it.slotId) + '" value="' + (it.value != null ? esc(it.value) : '') + '" aria-label="' + esc(it.name) + '时长">' +
            '<button type="button" class="st-btn" data-act="edstep" data-slot="' + esc(it.slotId) + '" data-d="5" aria-label="加 5 分钟">+</button>' +
            '</div><span class="re-unit">分钟</span></div></div>';
        } else if (it.inputType === 'sets') {
          var sArr = it.setsIn || [];
          for (var si = 0; si < it.sets; si++) {
            var sv = sArr[si];
            c += '<div class="re-row"><span class="re-field-l">第 ' + (si + 1) + ' 组</span><div class="re-ctrl"><div class="stepper">' +
              '<button type="button" class="st-btn" data-act="edsetstep" data-slot="' + esc(it.slotId) + '" data-i="' + si + '" data-d="-1" aria-label="减 1 次">−</button>' +
              '<input class="st-val num" inputmode="numeric" data-act="edset" data-slot="' + esc(it.slotId) + '" data-i="' + si + '" value="' + (sv != null ? esc(sv) : '') + '" aria-label="' + esc(it.name) + '第' + (si + 1) + '组次数">' +
              '<button type="button" class="st-btn" data-act="edsetstep" data-slot="' + esc(it.slotId) + '" data-i="' + si + '" data-d="1" aria-label="加 1 次">+</button>' +
              '</div><span class="re-unit">次</span></div></div>';
          }
        } else if (it.inputType === 'done' || it.inputType === 'deload' || it.inputType === 'fixed') {
          var doneOpts = it.inputType === 'fixed'
            ? [{ html: '全部完成', on: it.value === '完成', data: ' data-slot="' + esc(it.slotId) + '" data-v="完成"' }]
            : [{ html: '全部完成', on: it.value === '完成', data: ' data-slot="' + esc(it.slotId) + '" data-v="完成"' },
               { html: '未完成', on: it.value === '未完成', data: ' data-slot="' + esc(it.slotId) + '" data-v="未完成"' }];
          c += '<div class="re-row re-row-seg"><span class="re-field-l">完成情况</span>' + seg(doneOpts, -1, 'eddone', 're-seg') + '</div>';
          if (it.value === '未完成') {
            c += '<div class="re-row"><span class="re-field-l">实际总次数</span><div class="re-ctrl">' +
              '<input class="cell-in num" inputmode="numeric" data-act="edreps" data-slot="' + esc(it.slotId) + '" value="' + esc(it.reps2) + '" placeholder="选填" aria-label="实际总次数">' +
              '<span class="re-unit">次</span></div></div>';
          }
        } else {
          c += '<div class="re-row"><span class="re-field-l">末组次数</span><div class="re-ctrl"><div class="stepper">' +
            '<button type="button" class="st-btn" data-act="edstep" data-slot="' + esc(it.slotId) + '" data-d="-1" aria-label="减 1 次">−</button>' +
            '<input class="st-val num" inputmode="numeric" data-act="edamrap" data-slot="' + esc(it.slotId) + '" value="' + (it.value != null ? esc(it.value) : '') + '" aria-label="' + esc(it.name) + '末组次数">' +
            '<button type="button" class="st-btn" data-act="edstep" data-slot="' + esc(it.slotId) + '" data-d="1" aria-label="加 1 次">+</button>' +
            '</div><span class="re-unit">次</span></div></div>';
          if (it.amrapHint) c += '<div class="re-hint">' + esc(it.amrapHint) + '</div>';
          if (it.inputType === 'linear' || it.inputType === 'wave') {
            c += '<div class="re-row re-row-sw"><span class="re-field-l">前面规定组未完成</span><label class="ios-sw"><input type="checkbox" data-act="edmiss" data-slot="' + esc(it.slotId) + '" ' + (it.miss ? 'checked' : '') + '><i></i></label></div>';
          }
          if (it.need5RM) {
            c += '<div class="re-row"><span class="re-field-l">新 5RM</span><div class="re-ctrl">' +
              '<input class="cell-in num" inputmode="decimal" data-act="ed5rm" data-slot="' + esc(it.slotId) + '" value="' + esc(it.new5RM) + '" placeholder="选填" aria-label="新 5RM">' +
              '<span class="re-unit">kg</span></div></div>';
          }
        }
        var pv = editPreviewLine(it);
        if (pv) c += '<div class="re-preview num">' + esc(pv) + '</div>';
        c += '</div>';
      }
      c += '</div>';
      return c;
    }).join('');
    h += '</div><div class="sub-foot"><div class="sub-actions">' +
      '<button type="button" class="btn-ghost" data-act="editcancel">取消</button>' +
      '<button type="button" class="btn-primary" data-act="editsave">保存修改</button>' +
      '</div></div></div>';
    return h;
  }
  function saveRecordEdit() {
    var ed = S.edit;
    if (!ed) return false;
    var db = load(), vm = GZ.buildTrain(db, { day: ed.day, recordId: ed.recordId, draft: ed.draft, deload: ed.deload });
    if (vm.filled === 0) { toast('至少保留一项记录'); return false; }
    var bw = ed.bw === '' ? null : Number(ed.bw);
    if (bw !== null && (isNaN(bw) || bw <= 20 || bw >= 300)) { toast('体重请在 20–300 kg 之间'); return false; }
    (vm.items || []).forEach(function (it) {
      var en = ed.draft[it.slotId];
      if (!en) return;
      if (ed.dirty[it.slotId] || !Array.isArray(en.groups) || !en.groups.length || en.skip) {
        GZ.syncEditEntry(en, it);
      }
    });
    GZ.saveRecord(db, {
      id: ed.recordId,
      date: ed.date || GZ.today(),
      day: ed.day,
      deload: vm.deload,
      note: ed.note || '',
      bw: bw,
      entries: ed.draft,
      createdAt: ed.createdAt
    });
    if (!save(db)) { toast('保存失败，请检查存储空间'); return false; }
    if (S.plan && S.plan.detail && S.plan.detail.id === ed.recordId) {
      var det = GZ.buildReview(load()).logs.filter(function (l) { return l.id === ed.recordId; })[0];
      S.plan.detail = det || null;
    }
    S.edit = null;
    toast('已保存修改，后续重量与阶段已重算');
    return true;
  }
  function editAct(act, ds, el) {
    var ed = S.edit;
    if (!ed) return false;
    if (act === 'editcancel') { S.edit = null; return true; }
    if (act === 'editsave') return saveRecordEdit();
    if (act === 'eddate') { ed.date = (el && el.value) || ed.date || GZ.today(); return true; }
    if (act === 'edbw') { ed.bw = el ? el.value : ''; return false; }
    if (act === 'ednote') { ed.note = el ? el.value : ''; return false; }
    if (act === 'eddeload') { ed.deload = !!(el && el.checked); return true; }
    var slot = ds && ds.slot;
    if (!slot) return false;
    var en = ed.draft[slot] || (ed.draft[slot] = { v: null, done: 0 });
    var vm = editVM(), it = vm && vm.items.filter(function (x) { return x.slotId === slot; })[0];
    if (!it) return false;
    ed.dirty[slot] = true;
    switch (act) {
      case 'edskip':
        en.skip = !en.skip;
        return true;
      case 'edwstep':
        var nw = GZ.nudgeWeight(it.name, it.equip, it.weight, Number(ds.d), it.wStep);
        SL.syncWeight(en, it, nw);
        return true;
      case 'edw':
        SL.syncWeight(en, it, el ? el.value : '');
        return true;
      case 'edwreset':
        delete en.w;
        return true;
      case 'edstep':
        var tg = it.amrapTarget || it.reps || 0;
        var cap = it.inputType === 'cardio' ? 300 : 60;
        var v = en.v === null || en.v === '' || en.v === undefined ? (Number(ds.d) > 0 ? tg : Math.max(0, tg - 1)) : Number(en.v) + Number(ds.d);
        en.v = Math.max(0, Math.min(cap, v));
        return true;
      case 'edamrap':
        var acap = it.inputType === 'cardio' ? 300 : 60;
        en.v = !el || el.value === '' ? null : Math.max(0, Math.min(acap, parseInt(el.value, 10) || 0));
        return true;
      case 'eddone':
        en.v = en.v === ds.v ? null : ds.v;
        if (en.v !== '未完成') delete en.reps;
        return true;
      case 'edreps':
        en.reps = el ? el.value : '';
        return true;
      case 'edmiss':
        en.miss = !!(el && el.checked);
        return true;
      case 'ed5rm':
        en.new5RM = el ? el.value : '';
        return true;
      case 'edsetstep':
        if (!Array.isArray(en.sets)) en.sets = [];
        var ix = Number(ds.i), base = (it.scheme && it.scheme.repMin) || it.reps || 8, cur = en.sets[ix];
        var nv = cur === null || cur === undefined || cur === '' ? (Number(ds.d) > 0 ? base : Math.max(0, base - 1)) : Number(cur) + Number(ds.d);
        en.sets[ix] = Math.max(0, Math.min(60, nv));
        return true;
      case 'edset':
        if (!Array.isArray(en.sets)) en.sets = [];
        en.sets[Number(ds.i)] = !el || el.value === '' ? null : Math.max(0, Math.min(60, parseInt(el.value, 10) || 0));
        return true;
    }
    return false;
  }
  function restLeft() { return rest.until ? Math.max(0, Math.ceil((rest.until - Date.now()) / 1000)) : 0; }
  function isInlineDetailRest() {
    if (!rest.show || !rest.until) return false;
    if (S.tab !== 'train' || !S.train.log) return false;
    var sc = S.train.log.screen || 'work';
    if (sc !== 'work' && sc !== 'rest') return false;
    return !rest.slot || rest.slot === S.train.log.slot;
  }
  function tickRest() {
    if (!rest.show || !rest.until) return;
    rest.left = restLeft();
    if (rest.left <= 0) { finishRest(true); return; }
    if (isInlineDetailRest()) {
      var barWrap = document.querySelector('.detail-rest');
      var num = barWrap ? barWrap.querySelector('.rest-clock') : document.querySelector('.rest-clock');
      if (num) num.textContent = fmtSec(rest.left);
      if (barWrap) barWrap.classList.toggle('is-urgent', rest.left > 0 && rest.left <= 10);
      var floatIn = document.getElementById('rest');
      if (floatIn && floatIn.innerHTML) floatIn.innerHTML = '';
      var restUrgent = rest.left > 0 && rest.left <= 10;
      var coachWrap = document.querySelector('.set-coach.is-rest');
      if (coachWrap) coachWrap.classList.toggle('is-urgent', restUrgent);
      var coachEl = document.querySelector('[data-rest-coach="1"]');
      if (coachEl && rest.coach && !coachHidden()) {
        var flag = restUrgent ? '1' : '0';
        if (coachEl.dataset.urgent !== flag) {
          coachEl.dataset.urgent = flag;
          var nextCue = Coach.restLine(Object.assign({}, rest.coach, { urgent: restUrgent }));
          if (nextCue && nextCue.text) coachEl.textContent = nextCue.text;
        }
      }
      return;
    }
    if (S.tab === 'train' && !S.train.log) {
      var hint = document.querySelector('.qm-rest time');
      if (hint) hint.textContent = fmtSec(rest.left);
      var floatEl = document.getElementById('rest');
      if (floatEl && floatEl.innerHTML) floatEl.innerHTML = '';
      return;
    }
    renderRest();
  }
  function finishRest(expired) {
    var hadInline = isInlineDetailRest();
    var listed = !!rest.list || (S.tab === 'train' && !S.train.log);
    clearInterval(rest.timer); rest.timer = null; rest.show = false; rest.until = 0; rest.list = false; companionBus('rest', { on: false });
    if (S.train.log && S.train.log.screen === 'rest') S.train.log.screen = 'work';
    renderRest();
    if (expired) { toast('休息结束'); if (navigator.vibrate) navigator.vibrate([200, 100, 200]); }
    rest.coach = null;
    if (hadInline || listed) {
      if (document.visibilityState === 'hidden') rest.needsRender = true;
      else render(true);
    }
  }
  function beginRest(sec, name, slot, opts) {
    rememberReturn(null, null);
    clearInterval(rest.timer); rest.show = true; rest.open = false; rest.total = sec; rest.name = name; rest.slot = slot || '';
    rest.list = !!(opts && opts.list);
    rest.until = Date.now() + sec * 1000; rest.left = sec; companionBus('rest', { on: true });
    if (rest.list || isInlineDetailRest()) {
      var el = document.getElementById('rest'); if (el) el.innerHTML = '';
    } else renderRest();
    rest.timer = setInterval(tickRest, 250);
  }
  function renderRest() {
    var el = document.getElementById('rest');
    if (!el) return;
    if (!rest.show || isInlineDetailRest() || (S.tab === 'train' && !S.train.log)) {
      if (el.innerHTML) el.innerHTML = '';
      return;
    }
    var pct = Math.max(0, Math.min(100, rest.left / (rest.total || 1) * 100));
    var app = document.querySelector('.app'), tb = document.getElementById('tabbar');
    var bottom = 12 + (app && tb ? app.getBoundingClientRect().bottom - tb.getBoundingClientRect().top : 60) + (S.tab === 'train' && !S.train.result ? 72 : 0);
    var urgent = rest.left > 0 && rest.left <= 10;
    var ringColor = urgent ? '#FF9F43' : '#fff';
    var box = el.querySelector('.rest-float');
    if (!box) {
      el.innerHTML = '<div class="rest-float rest-enter" style="bottom:' + Math.round(bottom) + 'px">' +
        '<div class="rest-cap" data-rest-toggle="1"><span class="rc-ring"><i></i></span><span class="rc-t num"></span><span class="rc-l">休息</span></div></div>';
      box = el.querySelector('.rest-float');
      box.addEventListener('animationend', function (ev) {
        if (ev.target === box) box.classList.remove('rest-enter');
      });
    } else {
      var nextBottom = Math.round(bottom) + 'px';
      if (box.style.bottom !== nextBottom) box.style.bottom = nextBottom;
    }
    var pop = box.querySelector('.rest-pop');
    if (rest.open) {
      var popTitle = rest.name + ' · 组间休息';
      if (!pop) {
        var wrap = document.createElement('div');
        wrap.innerHTML = '<div class="rest-pop"><div class="rp-n">' + esc(popTitle) + '</div><div class="rp-btns"><div class="rp-b" data-rest-adj="-30">−30 秒</div><div class="rp-b main" data-rest-stop="1">结束休息</div><div class="rp-b" data-rest-adj="30">+30 秒</div></div></div>';
        box.insertBefore(wrap.firstChild, box.firstChild);
      } else {
        var pn = pop.querySelector('.rp-n');
        if (pn && pn.textContent !== popTitle) pn.textContent = popTitle;
      }
    } else if (pop) {
      pop.remove();
    }
    var cap = box.querySelector('.rest-cap');
    if (cap) {
      var ring = cap.querySelector('.rc-ring');
      if (ring) ring.style.background = 'conic-gradient(' + ringColor + ' ' + pct + '%, rgba(255,255,255,0.25) 0)';
      var timeEl = cap.querySelector('.rc-t');
      var secText = fmtSec(rest.left);
      var secChanged = cap.dataset.sec !== String(rest.left);
      if (timeEl && timeEl.textContent !== secText) timeEl.textContent = secText;
      cap.classList.toggle('is-urgent', urgent);
      if (urgent && secChanged && cap.dataset.sec != null) {
        cap.classList.remove('is-nudge');
        void cap.offsetWidth;
        cap.classList.add('is-nudge');
      } else if (!urgent) {
        cap.classList.remove('is-nudge');
      }
      cap.dataset.sec = String(rest.left);
    }
  }

  // ================= 计划 =================
  function renderPlanDetailPage(d) {
    var p = S.plan, enter = p._subIn ? ' qm-enter' : '';
    p._subIn = false;
    return '<div class="subpage plan-detail-page' + enter + '">' +
      subpageTop('closeDetail', '计划', '返回计划总览') +
      '<div class="sub-scroll has-foot">' +
      '<h1 class="sub-title">' + esc(d.dateText) + '</h1>' +
      '<p class="sub-meta">' + esc(d.day) + ' ' + esc(d.dayName) + ' · ' + esc(d.weekText) + (Number(d.vol) > 0 ? ' · 容量 ' + esc(d.vol) + ' kg' : '') + '</p>' +
      '<div class="sess-card">' + sessionRows(d.items) + '</div>' +
      (d.note ? '<div class="note-box">' + esc(d.note) + '</div>' : '') +
      '</div><div class="sub-foot"><div class="sub-actions">' +
      '<button type="button" class="btn-ghost" data-act="shareopen" data-id="' + esc(d.id) + '">分享这次</button>' +
      (historyReadOnly() ? '' : '<button type="button" class="btn-primary" data-act="edit" data-id="' + esc(d.id) + '">修改这次</button>') +
      '</div></div></div>';
  }
  function dayHasOpenProgress(dayId) {
    var t = S.train;
    if (!t || t.recordId) return false;
    var draft = t.day === dayId ? t.draft : (t.drafts && t.drafts[dayId]);
    if (!draft) return false;
    return Object.keys(draft).some(function (k) {
      var en = draft[k];
      if (!en) return false;
      return !!((en.groups && en.groups.length) || en.done > 0 || GZ.entryHasData(en));
    });
  }
  function renderPlan() {
    var p = S.plan;
    if (p.detail) return renderPlanDetailPage(p.detail);
    if (p.slot) return renderSlotSheet();
    if (S.stats.ex) return renderExerciseSheet('计划');
    if (p.view === 'lib') return renderPlanLib();
    if (p.view === 'browse') return renderPlanBrowse();
    var db = load(), cur = GZ.activeProgram(db), vm = GZ.buildPlan(db, { cycle: p.cycle, date: shDate() }), h = '';
    var live = !cur || cur.status === 'active', holding = cur && cur.status === 'paused';
    var phase = GZ.trainingPhase(db);
    h += planStatusCard(cur);
    h += '<div class="list plan-lib-entry"><div class="cell tap" data-act="openlib" role="button"><span class="flex1">计划库</span><span class="chev">›</span></div></div>';
    if (live && phase) {
      var target = window.PlanCatalog.intents[cur.trainingIntent];
      var cadence = GZ.templateCatalog().find(function (c) { return c.id === GZ.templateKey(cur.template); });
      var frequencyNote = cadence && FirstSession.cadenceAdvice(db, cadence.frequencyMin, shDate());
      h += '<div class="card next-card phase-card"><div class="row"><div class="flex1"><span class="cap">' +
        (target ? esc(target.label) + ' · ' : '') + esc(phase.label) + '</span><div class="next-t">下一练 · ' + esc(vm.next.name) +
        '</div></div><button class="go-btn" data-act="go" data-day="' + esc(vm.next.day) + '">去训练</button></div>' +
        '<div class="prog"><div class="row between"><span class="cap">第 ' + phase.round + ' 轮' +
        (phase.weekInCycle ? ' · 周期内 ' + phase.weekInCycle + '/' + vm.weeksPerCycle : '') + '</span><span class="cap">' +
        vm.weekDone + ' / ' + vm.weekPlanned + ' 练</span></div><div class="bar"><div class="bar-in" style="width:' + vm.weekProgress + '%"></div></div></div>' +
        '<p class="hold-s">' + esc(phase.summary) + '</p><p class="hold-s">' + esc(phase.advice) + '</p>' +
        (cadence ? '<p class="hold-s">' + esc(cadence.recovery) + '</p>' : '') +
        (frequencyNote ? '<p class="hold-s">' + esc(frequencyNote) + '</p><button class="load-choice" data-act="openlib">查看其他计划</button>' : '') +
        dumbbellChoice(db) + '</div>';
    } else if (live) {
      h += '<div class="card next-card"><div class="row"><div class="flex1"><span class="cap">' + (vm.next.isNextWeek ? '下周训练 · 本周已完成' : '下一次训练') + '</span><div class="next-t"><span class="num accent">' + vm.next.day + '</span> ' + vm.next.name + '</div>' +
        '<span class="cap">' + vm.next.weekText + (vm.next.deload ? ' · 减载周' : '') + '</span></div><div class="go-btn" data-act="go" data-day="' + vm.next.day + '">去训练</div></div>' +
        (vm.continuous
          ? '<div class="prog"><div class="row between"><span class="cap">第 ' + vm.next.week + ' 周进度</span><span class="cap"><span class="num strong">' + vm.weekDone + '</span> / ' + vm.weekPlanned + ' 次 · ' + vm.weekProgress + '%</span></div>' +
            '<div class="bar"><div class="bar-in" style="width:' + vm.weekProgress + '%"></div></div><span class="cap total-cap">累计已完成 ' + vm.done + ' 次训练</span></div></div>'
          : '<div class="prog"><div class="row between"><span class="cap">本轮进度（' + vm.weeksPerCycle + ' 周 / 轮）</span><span class="cap"><span class="num strong">' + vm.cycleDone + '</span> / ' + vm.cyclePlanned + ' 次 · ' + vm.cycleProgress + '%</span></div>' +
            '<div class="bar"><div class="bar-in" style="width:' + vm.cycleProgress + '%"></div></div><span class="cap total-cap">累计已完成 ' + vm.done + ' 次训练</span></div></div>');
    } else {
      h += '<div class="card hold-card"><div class="hold-t">' + (holding ? '已暂停' : '已结束') + '</div><div class="hold-s">' + (holding ? '训练进度停在这里。要继续或结束，请到计划库打开这套计划。' : '这套计划已结束，下面是当时的记录。') + '</div></div>';
    }
    var wide = vm.days.length > 4;
    var matTitle = vm.continuous
      ? (vm.maxCycle > 1
        ? '<div class="cyc-nav"><span class="cyc-btn ' + (vm.canPrev ? '' : 'off') + '" data-act="cycle" data-d="-1">‹</span><span class="t cyc-label">' + vm.cycleText + '</span><span class="cyc-btn ' + (vm.canNext ? '' : 'off') + '" data-act="cycle" data-d="1">›</span></div>'
        : '<span class="t">训练进度 · ' + vm.cycleText + '</span>')
      : '<div class="cyc-nav"><span class="cyc-btn ' + (vm.canPrev ? '' : 'off') + '" data-act="cycle" data-d="-1">‹</span><span class="t cyc-label">' + vm.cycleText + (vm.isFuture ? ' · 预览' : vm.isCurCycle ? ' · 进行中' : '') + '</span><span class="cyc-btn ' + (vm.canNext ? '' : 'off') + '" data-act="cycle" data-d="1">›</span></div>';
    var doneInGrid = 0;
    vm.rows.forEach(function (row) {
      row.cells.forEach(function (c) { if (c.status === 'done') doneInGrid++; });
    });
    var gridSig = (cur ? cur.id : '') + '|' + vm.cycle + '|' + doneInGrid;
    var mixed = db.days.some(function (d) { return ['有氧', '自重'].indexOf(d.slots[0].equip) >= 0; });
    var gridLabel = mixed ? '首项安排' : db.params.progression === 'w531' ? '顶组 kg' : (vm.mainLabel || '主项') + ' 重量 kg';
    h += '<div class="card plan-matrix" data-plan-grid="' + esc(gridSig) + '"><div class="card-title">' + matTitle + '<span class="s">' + gridLabel + '</span></div><div class="grid-head' + (wide ? ' wide' : '') + '"><span class="gw"></span>' +
      vm.days.map(function (d) { return '<span class="gh num">' + d.id + '</span>'; }).join('') + '</div>';
    vm.rows.forEach(function (row, rIdx) {
      var wkLabel = phase ? row.week + '轮' : 'W' + (vm.continuous ? row.week : row.wc);
      h += '<div class="grid-row' + (wide ? ' wide' : '') + '"><div class="gw"><span class="num">' + wkLabel + '</span>' + (row.deload ? '<span class="dltag">减载</span>' : '') + '</div>' +
        row.cells.map(function (c, cIdx) {
          var isDone = c.status === 'done';
          var isDoing = !isDone && (c.status === 'next' || c.status === 'ready') && dayHasOpenProgress(c.day);
          var isNext = !isDone && !isDoing && c.status === 'next';
          var stateCls = c.status + (isDoing ? ' is-doing' : '');
          var dotCls = isDone ? 'is-done' : (isDoing ? 'is-doing' : (isNext ? 'is-next' : 'is-todo'));
          var stateText = isDone ? '已完成' : (isDoing ? '进行中' : (isNext ? '待开练' : '未开始'));
          return '<div class="gcell ' + stateCls + '" data-act="cell" data-day="' + c.day + '" data-status="' + c.status + '" data-id="' + (c.recordId || '') + '" data-r="' + rIdx + '" data-c="' + cIdx + '" aria-label="' + esc(wkLabel + ' ' + c.day + ' ' + stateText) + '"><span class="cw num">' + c.w + '</span>' +
            (isDone && c.dateShort ? '<span class="cd num">' + esc(c.dateShort) + '</span>' : '') +
            '<div class="cdot ' + dotCls + '" aria-hidden="true"></div></div>';
        }).join('') + '</div>';
    });
    h += '<div class="legend plan-legend">' +
      '<div class="lg"><span class="lg-dot is-done"></span>已完成</div>' +
      '<div class="lg"><span class="lg-dot is-doing"></span>进行中</div>' +
      '<div class="lg"><span class="lg-dot is-todo"></span>未开始</div>' +
      '</div></div>';
    var ov = vm.overview[p.ov];
    h += '<div class="card"><div class="card-title"><span class="t">当前状态</span><span class="s">点动作看趋势</span></div>' +
      seg(vm.overview.map(function (o) { return { html: '<span class="num">' + o.day + '</span>' }; }), p.ov, 'ov') +
      ov.slots.map(function (s) {
        return '<div class="ov-row tap" data-act="exopen" data-name="' + esc(s.name) + '" role="button" aria-label="查看' + esc(s.name) + '的数据趋势">' +
          roleTag(s.role, s.badge) +
          '<div class="ov-main"><span class="ovn">' + esc(s.name) + '</span><span class="ov-sub">' + s.stage + (s.fail > 0 ? '<span class="amber"> · 预警 ' + s.fail + '</span>' : '') + '</span></div>' +
          '<div class="ov-right"><span class="num ov-w">' + (s.isBW ? '自重' : s.weight) + (s.isCardio || s.isBW ? '' : '<span class="ov-u"> kg</span>') + '</span><span class="ov-last"><span style="color:' + s.lastColor + '">' + s.last + '</span>' + (s.gain ? '<span class="green"> ' + s.gain + '</span>' : '') + '</span></div>' +
          '<span class="chev">›</span></div>';
      }).join('') + '</div>';
    return h;
  }
  // ============ 计划页：单个位置的动作面板（调整重量 / 更换动作） ============
  function slotState(dayId, slotId) {
    var info = GZ.slotInfo(load(), dayId, slotId);
    if (!info) return null;
    return { day: dayId, slot: slotId, info: info, mode: 'info', w: String(info.weight), q: '', fit: 'plan' };
  }
  function updateSlotSwapList() {
    var el = document.getElementById('slotSwapList'), sl = S.plan && S.plan.slot;
    if (!el || !sl) return;
    var cat = sl.info && sl.info.category;
    el.innerHTML = '<div class="list">' + libRows(GZ.buildLibrary(load(), { category: cat, fit: sl.fit || 'plan', q: sl.q, current: sl.info.name }), { pick: true, empty: '没有找到' }) + '</div>';
    var sg = document.getElementById('slotSeg'); if (sg) sg.style.display = sl.q ? 'none' : '';
  }
  function renderSlotSheet() {
    var p = S.plan, sl = p.slot; if (!sl) return '';
    var info = sl.info, h = '', pick = sl.mode === 'pick';
    var enter = p._subIn ? ' qm-enter' : '';
    p._subIn = false;
    if (pick) {
      var cat = info.category;
      h += '<div class="subpage slot-page slot-sheet' + enter + '">' +
        subpageTop('slotpickback', '返回', '返回槽位设置') +
        '<div class="sub-scroll">' +
        '<p class="sub-kicker">' + esc(info.dayId) + ' · ' + esc(info.dayName) + ' · 当前 ' + esc(info.name) + '</p>' +
        '<h1 class="sub-title">更换动作</h1>' +
        '<div class="search"><span class="search-ic">⌕</span><input class="search-in" data-act="slotq" value="' + esc(sl.q) + '" placeholder="搜索动作、部位或器械"></div>' +
        (cat && !cat.locked ? '<div id="slotSeg"' + (sl.q ? ' style="display:none"' : '') + '>' + seg(fitChoices(cat).map(function (x) { x.on = x.data.indexOf('"' + (sl.fit || 'plan') + '"') >= 0; return x; }), -1, 'slotfit') + '</div>' : '') +
        '<div class="sec-f">' + esc(cat && cat.hint ? cat.hint : '') + '选中后从现在' + info.when + '这次开始用新动作。原动作的历史记录不受影响。</div>' +
        '<div class="lib-list" id="slotSwapList"><div class="list">' + libRows(GZ.buildLibrary(load(), { category: cat, fit: sl.fit || 'plan', q: sl.q, current: info.name }), { pick: true, empty: '没有找到' }) + '</div></div>' +
        '</div></div>';
      return h;
    }
    var changed = Math.abs((Number(sl.w) || 0) - info.weight) > 0.01;
    h += '<div class="subpage slot-page slot-sheet' + enter + '">' +
      subpageTop('slotclose', '计划', '返回计划总览') +
      '<div class="sub-scroll has-foot">' +
      '<p class="sub-kicker">' + esc(info.dayId) + ' · ' + esc(info.dayName) + '</p>' +
      '<div class="slot-head">' + (info.category ? '<span class="tier r-' + esc(info.role || 'accessory') + '">' + esc(info.category.label) + '</span>' : roleTag(info.role, info.badge)) + '<span class="slot-name">' + esc(info.name) + '</span>' + equipTag(info.equip) + '</div>' +
      exerciseFold(load(), info.name) +
      '<div class="slot-now"><div class="slot-wbox"><span class="num slot-wv">' + (info.canAdjust ? info.weightText : '自重') + '</span><span class="slot-wu">' + (info.canAdjust ? esc(info.unitText) : '') + '</span></div>' +
      '<div class="slot-meta"><span class="slot-reps">' + esc(info.repsText) + '</span>' +
      '<span class="slot-when">' + (info.adjusted ? '已手动调整 · ' : '') + '下次 ' + info.when + ' · ' + esc(info.weekText) + '</span></div></div>';
    if (info.canAdjust) {
      var stepNow = GZ.weightStepView(info.name, info.equip, Number(sl.w) || 0, info.wStep);
      h += '<div class="list"><div class="cell slot-adj"><span class="flex1">调整重量</span><div class="stepper">' +
        '<div class="st-btn" data-act="swstep" data-d="-1">−</div><input class="st-val num" inputmode="decimal" data-act="swin" value="' + esc(sl.w) + '" placeholder=" ">' +
        '<div class="st-btn" data-act="swstep" data-d="1">+</div></div><span class="f-u">' + esc(info.unitText || 'kg') + '</span></div></div>' +
        '<div class="sec-f">只改重量，阶段和失败次数都不变，也不会改动已有记录，之后照常按规则加重。' + (info.equip === '哑铃' ? ('每次 ' + esc(stepNow.text) + ' kg。') : '') + '</div>';
    }
    if (info.category && !info.category.locked) {
      h += '<div class="list"><div class="cell tap" data-act="slotpick"><span class="flex1">更换动作</span><span class="val">' +
        esc(info.category.label) + '</span><span class="chev">›</span></div>' +
        '</div>' +
        '<div class="sec-f">' + esc(info.why || info.category.hint) + '</div>';
    } else {
      h += '<div class="sec-f">' + esc(info.category ? info.category.label : '主项') + '固定在本训练日，训练时可以临时替换。</div>';
    }
    h += '</div><div class="sub-foot"><button type="button" class="btn-primary slot-ok" data-act="slotsw">' + (changed ? '改成 ' + (Number(sl.w) || 0) + (info.canAdjust ? ' ' + esc(info.unitText) : '') : '完成') + '</button></div></div>';
    return h;
  }
  function stPill(status) {
    var cls = status === 'active' ? 'st-active' : status === 'paused' ? 'st-paused' : status === 'ended' ? 'st-ended' : 'st-new';
    var text = status === 'active' ? '进行中' : status === 'paused' ? '已暂停' : status === 'ended' ? '已结束' : '未开始';
    return '<span class="st-pill ' + cls + '">' + text + '</span>';
  }
  function openInstance(db, tpl) {
    var key = GZ.templateKey(tpl), list = GZ.programList(db).filter(function (p) { return GZ.templateKey(p.template) === key && p.status !== 'ended'; });
    return list[0] || null;
  }
  function planStatusCard(cur) {
    if (!cur) return '';
    var name = cur.name === 'GZCLP · 8 周' ? 'GZCLP' : cur.name;
    return '<div class="card"><div class="row between"><div class="prog-name">' + esc(name) + '</div>' + stPill(cur.status) + '</div></div>';
  }
  function tplTags(c) {
    var level = c.experience[0];
    var bits = [level === '零基础' ? '零基础可练' : level === '初学者' ? '初学者起' : level, c.type, c.equipment.join('、')];
    return '<div class="tpl-tags">' + bits.map(function (t) { return '<span class="tpl-tag">' + esc(t) + '</span>'; }).join('') + '</div>';
  }
  function planCard(db, c) {
    var inst = openInstance(db, c.id);
    var ended = !inst && GZ.programList(db).some(function (p) { return GZ.templateKey(p.template) === c.id && p.status === 'ended'; });
    var saved = inst && GZ.programById(db, inst.id);
    var legacy = saved && (!saved.trainingModel || saved.ruleVersion !== c.ruleVersion);
    return '<div class="card lib-card tap" data-act="browse" data-id="' + c.id + '"><div class="row between"><span class="tpl-name">' + esc(inst && inst.name || c.name) + '</span>' + stPill(inst ? inst.status : (ended ? 'ended' : '')) + '</div>' +
      '<div class="tpl-days">' + (legacy ? '沿用原计划' : '每轮 ' + c.frequency + ' 练 · 每次约 ' + c.minutes + ' 分钟') +
      (inst && inst.sessions ? ' · 已练 ' + inst.sessions + ' 次' : '') + '</div>' +
      (legacy ? '' : tplTags(c) + (c.requirement ? '<div class="hold-s">' + esc(c.requirement) + '</div>' : '') +
      '<div class="tpl-blurb">' + esc(c.blurb) + '</div>') + '<div class="lib-more">查看安排 <span class="chev">›</span></div></div>';
  }
  function renderPlanLib() {
    return '<div class="lib-back" data-act="libback">‹ 计划</div><div class="pg-title">计划库</div>' + renderPlanLibBody();
  }
  function renderPlanLibBody() {
    var catalog = renderPicker(libraryPicker);
    if (libraryPicker.depth()) return catalog;
    // 已下架的实例不参与搜索、筛选和新建；沿用实例详情里的暂停、继续和结束。
    var published = new Set(GZ.templateCatalog().map(function (c) { return c.id; }));
    var legacy = GZ.programList(load()).filter(function (p) {
      return p.status !== 'ended' && !published.has(GZ.templateKey(p.template));
    });
    if (!legacy.length) return catalog;
    return '<div class="sec-h">我的旧计划</div><div class="list">' + legacy.map(function (p) {
      return '<div class="cell tap" role="button" data-act="browse" data-id="' + esc(GZ.templateKey(p.template)) +
        '"><span class="flex1">' + esc(p.name) + '</span>' + stPill(p.status) + '<span class="chev">›</span></div>';
    }).join('') + '</div><div class="sec-h">公开计划</div>' + catalog;
  }
  function renderPlanBrowse() {
    var db = load(), prev = GZ.templatePreview(db, S.plan.tpl);
    if (!prev) return '<div class="lib-back" data-act="libback">‹ 计划库</div><div class="pg-title">计划详情</div>';
    var inst = openInstance(db, prev.id);
    var h = '<div class="lib-back" data-act="backlib">‹ 计划库</div><div class="pg-title">' + esc(prev.name) + '</div>';
    var rolling = !inst || GZ.programById(db, inst.id).trainingModel;
    h += '<div class="card"><div class="row between"><span class="tpl-days">' + (rolling ? '每轮 ' + prev.days.length + ' 练' : '原计划 · ' + prev.days.length + ' 个训练日') + '</span>' + stPill(inst ? inst.status : '') + '</div>' +
      '<div class="tpl-blurb">' + (rolling ? esc(prev.blurb) : '保留开始时的动作和进阶规则。') + '</div>';
    if (inst) h += '<div class="hold-s">这套' + (inst.status === 'active' ? '正在进行' : '已暂停') + (inst.sessions ? '，已练 ' + inst.sessions + ' 次' : '') + '。</div>';
    var meta = GZ.templateCatalog().find(function (c) { return c.id === prev.id; });
    if (meta && rolling && (!inst || GZ.programById(db, inst.id).ruleVersion === meta.ruleVersion)) {
      h += tplTags(meta) + '<div class="hold-s">每次约 ' + meta.minutes + ' 分钟' + (meta.easier ? ' · ' + esc(meta.easier) : '') + '</div>';
      [meta.requirement, meta.recovery, meta.guidance, meta.reference].forEach(function (line) {
        if (line) h += '<div class="hold-s">' + esc(line) + '</div>';
      });
    }
    h += '<div class="plan-ops">' + (prev.needsMax
      ? '<button class="btn-ghost" data-act="setmax">需先设置四项最大重量 ›</button>'
      : browseOps(inst, prev.id)) + '</div></div>';
    prev.days.forEach(function (d) {
      h += '<div class="card"><div class="card-title"><span class="t"><span class="num">' + esc(d.id) + '</span> ' + esc(d.name) + '</span></div>';
      d.slots.forEach(function (s) { h += planExerciseRow(db, s, 'library'); });
      h += '</div>';
    });
    h += '<div class="sec-f">' + (prev.live
      ? '当前显示这套计划的实际安排与重量，在今日训练或计划页改过的重量会保持同步。'
      : '预览不会改变当前计划。开始后可以在训练中调整重量。') + '</div>';
    return h;
  }
  // ================= 工具：计划库 + 以后的计算器 =================
  function renderTools() {
    var p = S.plan;
    if (p.view === 'browse') return renderPlanBrowse();
    var h = '<div class="lib-back" data-act="openplan">‹ 计划</div><div class="sec-h" style="padding-top:6px">计划库</div>';
    h += renderPlanLibBody();
    h += '<div class="sec-h">计算器</div><div class="list">' +
      '<div class="cell"><span class="flex1">1RM 计算</span><span class="val">即将推出</span></div>' +
      '<div class="cell"><span class="flex1">BMI 计算</span><span class="val">即将推出</span></div></div>' +
      '<div class="sec-f">以后常用的健身小工具会放在这里，算完只看结果，不会改动你的计划和记录。</div>';
    return h;
  }
  function toolsAct(act, ds, el) { return planAct(act, ds, el); }
  function browseOps(inst, tpl) {
    if (!inst) return '<div class="btn-ghost solid" data-act="starttpl" data-id="' + tpl + '">开始</div>';
    if (inst.status === 'active') return '<div class="btn-ghost" data-act="pausecur">暂停</div><div class="btn-ghost op-end" data-act="endcur">结束</div>';
    return '<div class="btn-ghost solid" data-act="resumetpl" data-id="' + esc(inst.id) + '">继续</div><div class="btn-ghost op-end" data-act="endtpl" data-id="' + esc(inst.id) + '">结束</div>';
  }
  function goTrain(day) {
    if (!GZ.canTrain(load())) { toast('这套计划现在不能训练'); return false; }
    var t = S.train;
    if (!t.recordId && day && day !== t.day) { rememberTrain(); takeTrainDay(day); }
    S.tab = 'train'; return true;
  }
  // 草稿属于实例，暂停和换计划时留在本机，不写入模板、训练记录或云同步档案。
  function parkDraft(snap) {
    if (!GZ.sessionTouched(snap) || !snap.programId) return true;
    return writeJson(OPEN_KEY + ':' + snap.programId, snap);
  }
  function saveTransition(db) {
    var open = readJson(OPEN_KEY);
    if (open.status === 'error' || open.status === 'corrupt') return false;
    if (open.value && !parkDraft(open.value)) return false;
    return save(db);
  }
  function resumeDraft(pid) {
    var key = OPEN_KEY + ':' + pid, stored = readJson(key);
    if (!stored.value || stored.value.programId !== pid || !GZ.sessionTouched(stored.value)) return;
    restoredOpen = stored.value;
    tryRestoreOpen();
    if (persistOpen()) removeJson(key);
  }
  function resetTrain() {
    var t = S.train;
    t.saveFail = false;
    clearRestSlot();
    clearOpenChrome();
    t.recordId = null; t.createdAt = null; t.day = null; t.draft = null; t.deload = undefined; t.date = GZ.today(); t.bw = ''; t.note = ''; t.focus = null; t.result = null; t.celebrate = null; t.focusKey = '';
    clearTrainDays();
    S.plan.cycle = 0; S.plan.ov = 0; S.plan.slot = null; S.plan.detail = null;
    S.stats.lift = 0; S.stats.day = 0; S.stats.ex = null;
    S.view.pid = null;
    openBootUncertain = false;
    persistOpen();
  }
  function planAct(act, ds, el) {
    if (act === 'fixedload') return changeDumbbells();
    var p = S.plan;
    if (act === 'setmax') return openSettings('plan');
    if (act === 'swappick' && p.slot && p.slot.mode === 'pick') {
      var inf2 = p.slot.info;
      if (ds.name === inf2.name) { p.slot.mode = 'info'; return true; }
      var dbp = load(), rw = GZ.recommendWeight(dbp, ds.name, inf2.role, { preferLast: true });
      var rs = GZ.swapSlot(dbp, p.slot.day, p.slot.slot, ds.name, rw.weight);
      if (rs && rs.error) { toast(rs.error); return false; }
      save(dbp);
      syncOpenDraftSlots([{ dayId: p.slot.day, slotId: p.slot.slot }], { swap: true, persist: true });
      p.slot = slotState(p.slot.day, p.slot.slot);
      toast('已改为 ' + ds.name + (rw.unit === '自重' ? '' : ' · 起始 ' + rw.text + ' ' + rw.unit) + '，' + inf2.when + '生效'); return true;
    }
    if (act === 'ov') { p.ov = Number(ds.i); return true; }
    if (act === 'why') { p.why = !p.why; return true; }
    if (act === 'cycle') {
      var vm = GZ.buildPlan(load(), { cycle: p.cycle });
      var next = vm.cycle + Number(ds.d);
      if (next < 1 || next > vm.maxCycle) return false;
      p.cycle = next; return true;
    }
    if (act === 'go') { if (!goTrain(ds.day)) return false; return true; }
    if (act === 'exopen') { closeSheets(); S.stats.ex = ds.name; S.stats._subIn = true; return true; }
    if (act === 'exclose') { S.stats.ex = null; return true; }
    if (act === 'openplan') { S.tab = 'plan'; p.view = ''; p.slot = null; p.detail = null; render(); return false; }
    if (act === 'openlib') { p.view = 'lib'; return true; }
    if (act === 'libback') {
      if (libraryPicker.back()) return true;
      p.view = ''; if (S.tab === 'tools') S.tab = 'plan'; return true;
    }
    if (act === 'backlib') { p.view = 'lib'; return true; }
    if (act === 'browse') { p.tpl = ds.id; p.view = 'browse'; return true; }
    if (act === 'pausecur') {
      var cur = GZ.activeProgram(load());
      if (!cur || cur.status !== 'active') return false;
      confirmBox('暂停「' + cur.name + '」？', '暂停后不能记新的训练。进度和记录都保留，可以随时继续。', function () {
        var dbn = load();
        try { GZ.pauseProgram(dbn); } catch (err) { toast(err.message || '无法暂停'); return; }
        if (!saveTransition(dbn)) return toast('未能保存，请重试');
        resetTrain(); toast('已暂停'); render();
      });
      return false;
    }
    if (act === 'resumecur' || act === 'resumetpl') {
      var pid = act === 'resumetpl' ? ds.id : GZ.activePid(load());
      var target = GZ.programList(load()).filter(function (x) { return x.id === pid; })[0];
      if (!target || target.status !== 'paused') return false;
      var other = GZ.activeProgram(load());
      var extra = other && other.id !== target.id && other.status === 'active' ? '当前的「' + other.name + '」会暂停，记录和进度都保留。' : '';
      confirmBox('继续「' + target.name + '」？', '继续后可以记新的训练。' + extra, function () {
        var dbr = load();
        try { GZ.resumeProgram(dbr, pid); } catch (err) { toast(err.message || '无法继续'); return; }
        if (!saveTransition(dbr)) return toast('未能保存，请重试');
        resetTrain(); resumeDraft(pid); S.plan.view = ''; S.tab = 'train'; toast('已继续'); render();
      });
      return false;
    }
    if (act === 'endcur' || act === 'endtpl') {
      var eid = act === 'endtpl' ? ds.id : GZ.activePid(load());
      var ep = GZ.programList(load()).filter(function (x) { return x.id === eid; })[0];
      if (!ep || ep.status === 'ended') return false;
      confirmBox('结束「' + ep.name + '」？', '结束后不能再练这套，也不能恢复。记录仍可在数据里查看。', function () {
        var dbe = load();
        try { GZ.endProgram(dbe, eid); } catch (err) { toast(err.message || '无法结束'); return; }
        if (!save(dbe)) return toast('未能保存，请重试');
        removeJson(OPEN_KEY + ':' + eid);
        if (eid === GZ.activePid(dbe)) resetTrain();
        if (!GZ.templateCatalog().some(function (c) { return c.id === GZ.templateKey(ep.template); })) p.view = 'lib';
        toast('已结束'); render();
      });
      return false;
    }
    if (act === 'starttpl') {
      var cat = GZ.templateCatalog().filter(function (x) { return x.id === ds.id; })[0];
      if (!cat) return false;
      var curp = GZ.activeProgram(load());
      var note = curp && curp.status === 'active' ? '当前的「' + curp.name + '」会暂停，记录和进度都保留。' : '将从第一练开始，历史记录保留。';
      confirmBox('开始「' + cat.name + '」？', note, function () {
        var dbn = load(), def = GZ.templateDef(dbn, ds.id);
        if (!def) { toast('没有这套计划'); return; }
        if (openInstance(dbn, ds.id)) { toast('已有这套计划，请继续训练'); return; }
        try { GZ.startProgram(dbn, def); } catch (e) { toast(e.message); return; }
        if (!saveTransition(dbn)) return toast('未能保存，请重试');
        resetTrain(); S.plan.view = ''; S.tab = 'train'; toast('已开始 ' + def.name); render();
      });
      return false;
    }
    if (act === 'cell') {
      if (ds.status === 'done') {
        var det = GZ.buildReview(load()).logs.filter(function (l) { return l.id === ds.id; })[0];
        if (!det) return false;
        closeSheets();
        p.detail = det;
        p._subIn = true;
        return true;
      }
      if (ds.status === 'next' || ds.status === 'ready') { if (!goTrain(ds.day)) return false; return true; }
      toast('推演值：假设每次都加重'); return false;
    }
    if (act === 'slotsheet') {
      var st = slotState(ds.day, ds.slot);
      if (!st) return false;
      closeSheets();
      p.slot = st;
      p._subIn = true;
      return true;
    }
    if (act === 'slotclose') { p.slot = null; return true; }
    if (act === 'slotpickback') { if (p.slot) p.slot.mode = 'info'; return true; }
    if (act === 'slotpick') {
      if (p.slot.info.category && p.slot.info.category.locked) { toast(p.slot.info.category.label + '只能在训练时临时替换'); return false; }
      p.slot.mode = 'pick'; p.slot.q = ''; p.slot.fit = 'plan'; p._subIn = true; return true;
    }
    if (act === 'slotfit') { p.slot.fit = ds.f; return true; }
    if (act === 'slotq') { p.slot.q = el.value; updateSlotSwapList(); return false; }
    if (act === 'swstep') {
      var inf = p.slot.info, cur = Number(p.slot.w) || 0;
      p.slot.w = String(GZ.nudgeWeight(inf.name, inf.equip, cur, Number(ds.d), inf.wStep));
      return true;
    }
    if (act === 'swin') {
      p.slot.w = el.value;
      var okBtn = document.querySelector('.slot-ok');
      if (okBtn && p.slot.info) {
        var inf0 = p.slot.info, w0 = Number(p.slot.w);
        var changed0 = p.slot.w !== '' && !isNaN(w0) && w0 >= 0 && Math.abs(w0 - inf0.weight) >= 0.01;
        okBtn.textContent = changed0 ? ('改成 ' + w0 + (inf0.canAdjust ? ' ' + inf0.unitText : '')) : '完成';
      }
      return false;
    }
    if (act === 'slotsw') {
      var swEl = document.querySelector('[data-act=swin]');
      if (swEl) p.slot.w = swEl.value;
      var dbw = load(), wv = Number(p.slot.w), infw = p.slot.info;
      if (String(p.slot.w).trim() === '' || isNaN(wv) || wv < 0) { toast('请填写重量'); return false; }
      if (Math.abs(wv - infw.weight) < 0.01) { p.slot = null; return true; }
      var rr = GZ.adjustSlot(dbw, p.slot.day, p.slot.slot, wv);
      if (rr && rr.error) { toast(rr.error); return false; }
      save(dbw);
      syncOpenDraftSlots([{ dayId: p.slot.day, slotId: p.slot.slot, weight: rr.weight, cleared: rr.cleared }].concat(rr.synced || []), { clearW: true, persist: true });
      p.slot = slotState(p.slot.day, p.slot.slot);
      var syncHint = rr.synced && rr.synced.length ? ' · 已同步同计划同刺激动作' : '';
      toast(infw.name + ' 改为 ' + wv + (infw.canAdjust ? ' ' + infw.unitText : '') + ' · ' + infw.when + '生效' + syncHint); return true;
    }
    if (act === 'closeDetail') { p.detail = null; return true; }
    if (act === 'edit') { return startEdit(ds.id); }
  }

  // ================= 数据（多计划统一趋势规范） =================
  function statsPicker(items, cur, act, maxSeg) {
    if (items.length <= (maxSeg || 4)) return seg(items, cur, act);
    return '<div class="chip-row" role="tablist">' + items.map(function (it, i) {
      return '<button type="button" class="chip' + (i === cur ? ' on' : '') + '" data-act="' + act + '" data-i="' + i + '" aria-pressed="' + (i === cur) + '">' + it.html + '</button>';
    }).join('') + '</div>';
  }
  function renderStats(skipBar) {
    var db = viewDb(), s = GZ.buildStats(db), st = S.stats, k = s.kpi, prof = s.profile || { mode: 'strength' };
    var unit = db.params.__rounds ? '轮' : '周';
    if (!s.e1rm.length) st.lift = 0;
    else if (st.lift < 0 || st.lift >= s.e1rm.length) st.lift = 0;
    if (!s.weightTrend.length) st.day = 0;
    else if (st.day < 0 || st.day >= s.weightTrend.length) st.day = 0;
    var cur = s.e1rm[st.lift] || null;
    var h = skipBar ? '' : planBar();
    S._stats = s;
    var cards = (k && k.cards && k.cards.length) ? k.cards : [];
    h += '<div class="kpis">' + cards.map(function (c) {
      var valHtml = c.value === null || c.value === undefined
        ? '<span class="kv-na">暂无</span>'
        : '<div><span class="num kv' + (c.accent ? ' accent' : '') + '">' + esc(c.value) + '</span>' + (c.unit ? '<span class="ku">' + esc(c.unit) + '</span>' : '') + '</div>';
      var barHtml = c.progress != null ? '<div class="kbar"><div class="kin" style="width:' + c.progress + '%"></div></div>' : '';
      var subHtml = c.sub ? '<span class="ks">' + esc(c.sub) + '</span>' : '';
      return '<div class="kpi"><span class="k-l">' + esc(c.label) + '</span>' + valHtml + barHtml + subHtml + '</div>';
    }).join('') + '</div>';

    if (s.e1rm.length && cur) {
      var weeksN = cur.weeksN != null ? cur.weeksN : cur.n;
      var unitTxt = cur.unit || 'kg';
      var CC = Chart.COLORS || { main: '#2D8A5B', reg: '#E06A3C', ref: '#CBD0D8' };
      h += '<div class="card">' + statsPicker(s.e1rm.map(function (e) { return { html: esc(e.name) }; }), st.lift, 'lift', 4);
      h += '<span class="cap">最佳 e1RM</span><div class="hero"><span class="num hero-v">' + cur.best + '</span><span class="hero-u">' + (cur.n ? esc(unitTxt) : '') + '</span><span class="cap hero-d">' + esc(cur.bestDate) + '</span></div>';
      if (weeksN < 2) {
        var emptyTitle = weeksN === 1
          ? ('已记录 1 ' + unit + esc(cur.name) + '，再跨 1 ' + unit + '就能看到趋势')
          : ('再跨 2 ' + unit + '记录' + esc(cur.name) + '就能看到趋势');
        h += '<div class="empty-chart"><div class="ec-dots">' + [0, 1].map(function (i) { return '<i class="' + (i < weeksN ? 'on' : '') + '"></i>'; }).join('') + '</div>' +
          '<div class="ec-t">' + emptyTitle + '</div><div class="ec-s">' + esc(cur.emptyHint || '至少跨 2 个训练周记录才能画出趋势线') + '</div></div>';
      } else {
        h += '<canvas id="c_e1" class="cv"></canvas>' +
          '<div class="mini"><div class="mi"><span class="num mi-v">' + cur.slope + '</span><span class="mi-l">' + esc(unitTxt) + ' / ' + unit + '</span></div><div class="mi"><span class="num mi-v">' + cur.r2 + '</span><span class="mi-l">R²</span></div><div class="mi"><span class="num mi-v accent">' + cur.predict + '</span><span class="mi-l">第 ' + s.totalWeeks + ' ' + unit + '预测</span></div></div>';
      }
      if (cur.sampleTip && weeksN >= 2) h += '<div class="tip">' + esc(cur.sampleTip) + '</div>';
      else if (cur.vs1RM !== null && cur.vs1RM > 3) h += '<div class="tip">已超过录入 1RM ' + cur.vs1RM + '%，可以在设置里更新 1RM</div>';
      if (weeksN >= 2) {
        h += '<div class="legend"><div class="lg"><div class="sw" style="background:' + CC.main + '"></div>e1RM</div>' +
          (cur.hasReg ? '<div class="lg"><div class="sw dash" style="border-color:' + CC.reg + '"></div>回归趋势</div>' : '') +
          (cur.oneRM > 0 ? '<div class="lg"><div class="sw dash" style="border-color:' + CC.ref + '"></div>录入 1RM</div>' : '') + '</div>';
      }
      h += '<button class="ex-link" data-act="exopen" data-name="' + esc(cur.name) + '">查看「' + esc(cur.name) + '」的完整详情 ›</button></div>';
    }

    if (s.weightTrend.length) {
      var wt = s.weightTrend[st.day];
      h += '<div class="card"><div class="card-title"><span class="t">重量走势</span><span class="s">空心点为下次计划</span></div>' +
        statsPicker(s.weightTrend.map(function (d) { return { html: '<span class="num">' + esc(d.day) + '</span>' }; }), st.day, 'wday', 5) +
        '<canvas id="c_w" class="cv"></canvas><div class="legend">' + wt.cols.map(function (c, i) {
          return '<div class="lg"><div class="sw" style="background:' + Chart.PALETTE[i % Chart.PALETTE.length] + '"></div>' + esc(c.legend || c.name) + '</div>';
        }).join('') + '</div></div>';
    }

    if (prof.mode !== 'cardio' && s.volume && s.volume.stacks && s.volume.stacks.length) {
      h += '<div class="card"><div class="card-title"><span class="t">每' + unit + '容量</span><span class="s">重量 × 组 × 次</span></div><canvas id="c_v" class="cv"></canvas><div class="legend">' +
        s.volume.stacks.map(function (x) { return '<div class="lg"><div class="sw" style="background:' + x.color + '"></div>' + esc(x.name) + '</div>'; }).join('') + '</div></div>';
    }

    if (s.cardio) {
      var cSub = s.cardio.totalMinutes > 0 ? ('累计 ' + s.cardio.totalMinutes + ' 分钟') : '分钟';
      h += '<div class="card"><div class="card-title"><span class="t">每周有氧时长</span><span class="s">' + esc(cSub) + '</span></div><canvas id="c_cardio" class="cv"></canvas></div>';
    }

    h += '<div class="card"><div class="card-title"><span class="t">判定分布</span><span class="s">全部训练日</span></div><div class="row"><canvas id="c_p" class="cv-sq"></canvas><div class="pie-list">' +
      (s.pie.length ? s.pie.map(function (x) { return '<div class="pl"><div class="sw" style="background:' + x.color + '"></div><span class="pl-l">' + esc(x.label) + '</span><span class="num pl-v">' + x.value + '</span><span class="pl-p num">' + x.pct + '%</span></div>'; }).join('') : '<div class="cap">暂无判定</div>') + '</div></div></div>';

    var prTitle = prof.mode === 'cardio' ? '有氧 · 最长时长' : ((prof.hasCardio || prof.hasBodyweight) ? '动作 · 最佳纪录' : '动作 · 最高重量');
    var prFoot = prof.mode === 'cardio' ? '点任意有氧项目，查看它的时长走势与历史记录。' : '点任意一个动作，查看它的走势曲线、容量与历史记录。';
    h += '<div class="sec-h">' + prTitle + '</div><div class="list">' +
      (s.prs.length ? s.prs.map(function (x) {
        return '<div class="cell pr tap" data-act="exopen" data-name="' + esc(x.name) + '" role="button" aria-label="查看' + esc(x.name) + '的详情">' +
          roleTag(x.role, x.badge) + '<div class="pr-main"><span>' + esc(x.name) + '</span><span class="pr-sub">' + esc(x.day) + ' · ' + esc(x.date) + '</span></div>' +
          '<span class="num pr-w">' + esc(x.w) + '<span class="pr-u"> ' + esc(x.unit || 'kg') + '</span></span><span class="chev">›</span></div>';
      }).join('') : '<div class="empty-tip">完成训练后显示</div>') + '</div>' +
      (s.prs.length ? '<div class="sec-f">' + prFoot + '</div>' : '');
    if (s.bw.length >= 2) h += '<div class="sec-h">体重</div><div class="card"><canvas id="c_bw" class="cv short"></canvas></div>';
    return h;
  }
  function ctxOf(id) {
    var c = document.getElementById(id); if (!c) return null;
    var r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 2;
    c.width = r.width * dpr; c.height = r.height * dpr;
    var ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, w: r.width, h: r.height };
  }
  var _chartObserver = null, _chartScrollEl = null, _chartScrollFn = null;
  var _chartViewKey = '', _chartDone = {}, _cardRevealed = {};
  function cleanupChartReveal(resetView) {
    if (_chartObserver) { try { _chartObserver.disconnect(); } catch (e) {} _chartObserver = null; }
    if (_chartScrollEl && _chartScrollFn) { _chartScrollEl.removeEventListener('scroll', _chartScrollFn); _chartScrollEl = null; _chartScrollFn = null; }
    if (Chart.cancelAll) Chart.cancelAll();
    if (resetView) { _chartViewKey = ''; _chartDone = {}; _cardRevealed = {}; }
  }
  function drawSingleChart(id, progress) {
    var prog = progress == null ? 1 : progress;
    var c = ctxOf(id);
    if (!c) return;
    if (id.indexOf('c_ex_') === 0) {
      if (!S.stats || !S.stats.ex) return;
      var d = GZ.exerciseDetail(exerciseDb(), S.stats.ex); if (!d) return;
      var se = d.series, roles = d.roles || [], multi = roles.length > 1, CC = Chart.COLORS || { main: '#2D8A5B', mainFill: 'rgba(91,184,135,0.22)', reg: '#E06A3C', ref: '#CBD0D8' }, col = function (rk) { return ROLE_HEX[rk] || CC.main; };
      if (id === 'c_ex_w') {
        var sw = multi ? roles.map(function (rk) { return { color: col(rk), data: roleData(se, rk, 'perf'), width: 2.2, connect: true }; })
          : [{ color: CC.main, data: se.perf || [], width: 2.5, fill: CC.mainFill, connect: true }];
        Chart.line(c.ctx, c.w, c.h, { labels: se.labels || [], series: sw, emptyText: '暂无数据', progress: prog });
      } else if (id === 'c_ex_e') {
        var ser = [];
        if (d.ref > 0) ser.push({ color: CC.ref, data: (se.labels || []).map(function () { return d.ref; }), dashed: true, width: 1, dots: false });
        if (se.reg) ser.push({ color: CC.reg, data: se.reg, dashed: true, width: 1.5, dots: false, connect: true });
        if (multi) roles.forEach(function (rk) { if (rk !== d.primaryRole) ser.push({ color: col(rk), data: roleData(se, rk, 'e1rm'), width: 1.4, connect: true }); });
        ser.push({ color: multi ? col(d.primaryRole) : CC.main, data: multi ? roleData(se, d.primaryRole, 'e1rm') : (se.e1rm || []), width: 2.5, fill: multi ? undefined : CC.mainFill, connect: true });
        Chart.line(c.ctx, c.w, c.h, { labels: se.labels || [], series: ser, emptyText: '还没有可估算的记录', progress: prog });
      } else if (id === 'c_ex_v') {
        Chart.bars(c.ctx, c.w, c.h, { labels: se.labels || [], stacks: roles.map(function (rk) { return { name: (d.roleLabel && d.roleLabel[rk]) || rk, color: col(rk), data: roleData(se, rk, 'volume') }; }), emptyText: '暂无容量数据', progress: prog });
      }
      return;
    }
    if (S.tab === 'stats' && S.data.seg !== 0 && !S.stats.ex) return;
    var s = S._stats, st = S.stats, P = Chart.presets;
    if (!s) return;
    if (id === 'c_e1' && s.e1rm[st.lift]) P.e1rm(c.ctx, c.w, c.h, s.e1rm[st.lift], s.totalWeeks, prog);
    else if (id === 'c_w' && s.weightTrend[st.day]) P.weight(c.ctx, c.w, c.h, s.weightTrend[st.day], s.totalWeeks, prog);
    else if (id === 'c_v') P.volume(c.ctx, c.w, c.h, s.volume, prog);
    else if (id === 'c_cardio' && s.cardio && P.cardio) P.cardio(c.ctx, c.w, c.h, s.cardio, prog);
    else if (id === 'c_p') P.pie(c.ctx, c.w, c.h, s, prog);
    else if (id === 'c_bw') P.bw(c.ctx, c.w, c.h, s.bw, prog);
  }
  function drawStats(progress) {
    if (S.tab === 'stats' && S.data.seg !== 0 && !S.stats.ex) return;
    ['c_e1', 'c_w', 'c_v', 'c_cardio', 'c_p', 'c_bw'].forEach(function (id) {
      var p = progress != null ? progress : (_chartDone[id] ? 1 : 0);
      drawSingleChart(id, p);
    });
    if (S.stats && S.stats.ex) drawExercise(progress);
  }
  function drawExercise(progress) {
    ['c_ex_w', 'c_ex_e', 'c_ex_v'].forEach(function (id) {
      var p = progress != null ? progress : (_chartDone[id] ? 1 : 0);
      drawSingleChart(id, p);
    });
  }
  function startChartMotion() {
    cleanupChartReveal(false);
    var isEx = !!(S.stats && S.stats.ex);
    var isStats = !isEx && S.tab === 'stats' && S.data.seg === 0 && !S.review.wall;
    if (!isEx && !isStats) return;
    var viewKey = isEx ? ('ex:' + S.stats.ex + ':' + (S.view.pid || 'cur')) : ('stats:' + (S.view.pid || 'cur'));
    if (viewKey !== _chartViewKey) {
      _chartViewKey = viewKey;
      _chartDone = {};
      _cardRevealed = {};
    }
    var ids = isEx ? ['c_ex_w', 'c_ex_e', 'c_ex_v'] : ['c_e1', 'c_w', 'c_v', 'c_cardio', 'c_p', 'c_bw'];
    var canvases = ids.map(function (id) { return document.getElementById(id); }).filter(Boolean);
    if (motionReduce() || !Chart.animate || document.hidden) {
      canvases.forEach(function (el) { _chartDone[el.id] = true; drawSingleChart(el.id, 1); });
      return;
    }
    var body = document.getElementById('body');
    if (!body) {
      canvases.forEach(function (el) { _chartDone[el.id] = true; drawSingleChart(el.id, 1); });
      return;
    }
    var inView = function (el) {
      if (!el || !el.isConnected) return false;
      var br = body.getBoundingClientRect(), r = el.getBoundingClientRect();
      return r.height > 0 && r.top < br.bottom - 18;
    };
    var playCanvas = function (el) {
      var id = el.id;
      if (_chartDone[id]) { drawSingleChart(id, 1); return; }
      _chartDone[id] = true;
      Chart.animate(function (p) { if (document.getElementById(id)) drawSingleChart(id, p); }, { key: id, duration: 950 });
    };
    var revealCard = function (el, k) {
      if (_cardRevealed[k]) return;
      _cardRevealed[k] = true;
      el.classList.remove('scroll-wait');
      el.classList.add('scroll-in');
    };
    var pending = [];
    var blocks = body.querySelectorAll(isEx ? '.ex-page .ss-sec' : '.pg-stats .card, .pg-stats .list');
    blocks.forEach(function (el, idx) {
      var k = 'blk:' + idx;
      if (_cardRevealed[k]) return;
      if (inView(el)) {
        _cardRevealed[k] = true;
      } else {
        el.classList.add('scroll-wait');
        el.dataset.scrollKey = k;
        pending.push({ kind: 'card', el: el, key: k });
      }
    });
    canvases.forEach(function (el) {
      if (_chartDone[el.id]) {
        drawSingleChart(el.id, 1);
      } else if (inView(el)) {
        playCanvas(el);
      } else {
        drawSingleChart(el.id, 0);
        pending.push({ kind: 'chart', el: el, key: el.id });
      }
    });
    if (!pending.length) return;
    var checkPending = function () {
      var left = [];
      for (var i = 0; i < pending.length; i++) {
        var item = pending[i];
        if (!item.el.isConnected) continue;
        if (inView(item.el)) {
          if (item.kind === 'card') revealCard(item.el, item.key);
          else playCanvas(item.el);
          if (_chartObserver) try { _chartObserver.unobserve(item.el); } catch (e) {}
        } else {
          left.push(item);
        }
      }
      pending = left;
      if (!pending.length) {
        if (_chartObserver) { try { _chartObserver.disconnect(); } catch (e) {} _chartObserver = null; }
        if (_chartScrollEl && _chartScrollFn) { _chartScrollEl.removeEventListener('scroll', _chartScrollFn); _chartScrollEl = null; _chartScrollFn = null; }
      }
    };
    if (typeof IntersectionObserver !== 'undefined') {
      _chartObserver = new IntersectionObserver(function (entries) {
        var hit = false;
        entries.forEach(function (entry) { if (entry.isIntersecting) hit = true; });
        if (hit) checkPending();
      }, { root: body, rootMargin: '0px 0px -16px 0px', threshold: 0.08 });
      pending.forEach(function (item) { _chartObserver.observe(item.el); });
    }
    var rafPending = false;
    _chartScrollEl = body;
    _chartScrollFn = function () {
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(function () { rafPending = false; checkPending(); });
    };
    body.addEventListener('scroll', _chartScrollFn, { passive: true });
  }
  var ROLE_HEX = GZ.ROLE_COLORS || { main: '#2D8A5B', assist: '#8CCFA9', accessory: '#CBD0D8', cardio: '#3B6E9C' };
  /** 数据页可切到其他计划的只读快照；计划总览始终看当前计划，和当前状态同一份数据。 */
  function exerciseDb() {
    if (S.tab === 'stats') return viewDb();
    return load();
  }
  function roleData(se, rk, key) {
    var b = se.byRole && se.byRole[rk];
    return (b && b[key]) || [];
  }
  function fmtKg(v) { return GZ.fmtW(Math.round(v * 10) / 10); }
  function renderExerciseSheet(backLabel) {
    var db = exerciseDb(), d = GZ.exerciseDetail(db, S.stats.ex);
    if (!d) { S.stats.ex = null; return ''; }
    var label = backLabel || (S.tab === 'plan' ? '计划' : '趋势');
    var enter = S.stats._subIn ? ' qm-enter' : '';
    S.stats._subIn = false;
    var kp = function (l, v, u, sub) { return '<div class="ex-k"><span class="ex-kl">' + l + '</span><span class="ex-kv"><b class="num">' + v + '</b>' + (u ? '<i>' + u + '</i>' : '') + '</span><span class="ex-ks">' + sub + '</span></div>'; };
    var dt = function (x) { return x.slice(5).replace('-', '月') + '日'; };
    var perfLabel = d.isCardio ? '时长走势' : (d.bw ? '次数走势' : '重量走势');
    var kpis;
    if (d.isCardio) {
      kpis = !d.n
        ? '<div class="ex-kpis">' +
          kp('最长时长', '—', '', '尚未开始') +
          kp('累计时长', '0', '分钟', '尚未开始') +
          kp('均次时长', '—', '', '尚未开始') +
          kp('已记录训练', '0', '次', '尚未开始') + '</div>'
        : '<div class="ex-kpis">' +
          kp('最长时长', d.bestMinutes ? d.bestMinutes.v : '—', d.bestMinutes ? '分钟' : '', d.bestMinutes ? dt(d.bestMinutes.date) : '暂无') +
          kp('累计时长', d.totalMinutes, '分钟', '共 ' + d.n + ' 次') +
          kp('均次时长', d.avgMinutes, '分钟', '单次平均') +
          kp('记录次数', d.n, '次', '达标 ' + (d.okCount || 0) + ' 次') + '</div>';
    } else if (!d.n) {
      kpis = '<div class="ex-kpis">' +
        kp('最佳估算 1RM', '—', '', '尚未开始') +
        kp('最重训练重量', '—', '', '尚未开始') +
        kp('单次最高容量', '—', '', '尚未开始') +
        kp('已记录训练', '0', '次', '尚未开始') + '</div>';
    } else {
      var unit = d.bw ? '次' : d.unit.replace(' 单只', '').replace(' 外加', '');
      var bestWVal = d.bestWeight ? fmtKg(d.bestWeight.v) : '—';
      var bestWSub = d.bestWeight ? dt(d.bestWeight.date) : '暂无';
      kpis = '<div class="ex-kpis">' +
        kp(d.bw ? '最近次数' : '最佳重量', d.bw ? (d.points[d.points.length - 1].last !== null ? d.points[d.points.length - 1].last : d.points[d.points.length - 1].reps) : bestWVal, d.bw ? '次' : (d.bestWeight ? unit : ''), d.bw ? dt(d.lastDate) : bestWSub) +
        kp('估算 1RM', d.bestE1 ? fmtKg(d.bestE1.v) : '—', d.bestE1 ? unit : '', d.bw ? '自重不估算' : d.bestE1 ? '最佳 · ' + dt(d.bestE1.date) : '暂无') +
        kp('累计容量', d.bw ? '—' : (d.volume >= 1000 ? (d.volume / 1000).toFixed(2) : d.volume), d.bw ? '' : (d.volume >= 1000 ? 't' : 'kg'), d.bw ? '自重不计 kg' : '均 ' + d.avgVolume.toLocaleString('zh-CN') + ' kg / 次') +
        kp('记录次数', d.n, '次', d.adds ? '加重 ' + d.adds + ' 次' : '首次 ' + dt(d.firstDate)) + '</div>';
    }
    var e1sec = '';
    if (!d.isCardio && !d.bw) {
      var unitSlope = (d.unit || 'kg') + ' / 周';
      var delta = !d.n
        ? '<div class="mini"><div class="mi"><span class="num mi-v">—</span><span class="mi-l">首次至今 ' + esc(d.unit || 'kg') + '</span></div><div class="mi"><span class="num mi-v">—</span><span class="mi-l">' + esc(unitSlope) + '</span></div><div class="mi"><span class="num mi-v">—</span><span class="mi-l">R²</span></div>' + (d.ref ? '<div class="mi"><span class="num mi-v">—</span><span class="mi-l">对比录入 1RM</span></div>' : '') + '</div>'
        : (d.e1Delta === null ? '' : '<div class="mini"><div class="mi"><span class="num mi-v ' + (d.e1Delta > 0 ? 'accent' : '') + '">' + (d.e1Delta > 0 ? '+' : '') + d.e1Delta + '</span><span class="mi-l">首次至今 ' + esc(d.unit || 'kg') + '</span></div>' +
          (d.slope !== null ? '<div class="mi"><span class="num mi-v">' + (d.slope >= 0 ? '+' : '') + d.slope + '</span><span class="mi-l">' + esc(unitSlope) + '</span></div><div class="mi"><span class="num mi-v">' + d.r2 + '</span><span class="mi-l">R²</span></div>' : '<div class="mi"><span class="num mi-v">—</span><span class="mi-l">趋势需 3 次</span></div>') +
          (d.vsRef !== null ? '<div class="mi"><span class="num mi-v">' + (d.vsRef > 0 ? '+' : '') + d.vsRef + '%</span><span class="mi-l">对比录入 1RM</span></div>' : '') + '</div>');
      var CC = Chart.COLORS || { main: '#2D8A5B', reg: '#E06A3C', ref: '#CBD0D8' };
      e1sec = '<div class="ss-sec"><div class="ss-h"><span class="ss-t">估算 1RM 趋势</span>' + (d.latestE1 ? '<span class="ex-src">' + esc(d.e1Kind) + '</span>' : '') + '</div>' +
        '<canvas id="c_ex_e" class="cv"></canvas>' +
        '<div class="legend">' + ((d.roles || []).length > 1 ? d.roles.map(function (rk) { var lb = (d.roleLabel && d.roleLabel[rk]) || rk; return '<div class="lg"><div class="sw" style="background:' + (ROLE_HEX[rk] || CC.main) + '"></div>' + esc(lb) + (rk === d.primaryRole ? ' · 估算以此为准' : '') + '</div>'; }).join('') : '<div class="lg"><div class="sw" style="background:' + CC.main + '"></div>估算 1RM</div>') + (d.slope !== null ? '<div class="lg"><div class="sw dash" style="border-color:' + CC.reg + '"></div>回归趋势</div>' : '') + (d.ref > 0 ? '<div class="lg"><div class="sw dash" style="border-color:' + CC.ref + '"></div>录入 1RM</div>' : '') + '</div>' +
        delta + (d.tip ? '<p class="ss-hint">' + esc(d.tip) + '</p>' : '') + '</div>';
    } else if (d.bw) {
      e1sec = '<div class="ss-sec"><div class="ss-h"><span class="ss-t">估算 1RM</span></div><p class="ss-empty">' + esc(d.tip) + '</p></div>';
    }
    var volsec = (d.bw || d.isCardio) ? '' : '<div class="ss-sec"><div class="ss-h"><span class="ss-t">每次容量</span>' + (d.bestVolume ? '<span class="ex-src">最高 ' + d.bestVolume.v.toLocaleString('zh-CN') + ' kg</span>' : '') + '</div><canvas id="c_ex_v" class="cv"></canvas>' + ((d.roles || []).length > 1 ? '<div class="legend">' + d.roles.map(function (rk) { return '<div class="lg"><div class="sw" style="background:' + (ROLE_HEX[rk] || '#2D8A5B') + '"></div>' + esc((d.roleLabel && d.roleLabel[rk]) || rk) + '</div>'; }).join('') + '</div>' : '') + '</div>';
    var rows = d.n ? d.recent.map(function (p) {
      var main = d.isCardio ? (p.minutes + ' 分钟')
        : d.bw ? (p.last !== null ? '末组 ' + p.last + ' 次' : '共 ' + p.reps + ' 次')
        : fmtKg(p.weight) + ' ' + (d.unit || 'kg') + ' × ' + p.reps + ' 次';
      var e1Cell = d.isCardio ? '' : ('<span class="ex-e">' + (p.e1rm ? '<b class="num">' + fmtKg(p.e1rm) + '</b><i>1RM</i>' : '<i>—</i>') + '</span>');
      return '<div class="ex-row"><span class="ex-d num">' + p.md + '</span><span class="ex-m"><b>' + esc(main) + '</b><i>' + esc(p.day + ' · ' + p.stage + (p.volume ? ' · ' + Math.round(p.volume).toLocaleString('zh-CN') + ' kg' : '')) + '</i></span>' + e1Cell + '<span class="jtag" style="color:' + (GZ.JUDGE_COLORS ? GZ.JUDGE_COLORS[p.judgment] || '#6B7280' : '#6B7280') + '">' + esc(p.judgment) + '</span></div>';
    }).join('') : '';
    var hist = d.n
      ? '<div class="ss-sec"><div class="ss-h"><span class="ss-t">最近记录</span><span class="ex-src">共 ' + d.n + ' 次</span></div><div class="ex-rows">' + rows + '</div></div>'
      : '<div class="ss-sec"><div class="ss-h"><span class="ss-t">全部记录</span><span class="ex-src">共 0 次</span></div><p class="ss-empty">还没有训练记录。完成第一次训练后，这里会列出全部记录。</p></div>';
    var isGzEx = GZ.progressionOf(db).id === 'gzclp';
    var capN = Insight.REP_CAP || 10, maxN = Insight.MAX_REPS || 15;
    var methodNote = isGzEx
      ? '1RM 采用修正分段 Epley 公式：1 次直接取当前重量；2–' + capN + ' 次按 重量 × (1 + 次数 ÷ 30)；超过 ' + capN + ' 次按每多 1 次 +1.5% 衰减并在 ' + maxN + ' 次封顶，避免轻重量高次数虚高。T1 取当次所有有效工作组的最高估算值；T2 按实际完成次数 ÷ 组数；T3 按末组次数。自重动作不估算。'
      : '1RM 采用修正分段 Epley 公式：1 次直接取当前重量；2–' + capN + ' 次按 重量 × (1 + 次数 ÷ 30)；超过 ' + capN + ' 次按每多 1 次 +1.5% 衰减并在 ' + maxN + ' 次封顶，避免轻重量高次数虚高。主项与双重进阶取当次所有有效工作组的最高估算值；固定组次按单组有效次数折算。自重与有氧动作不估算。';
    var methodHtml = d.isCardio ? '' : ('<details class="quote-source ex-method"><summary>估算方法</summary><p>' + methodNote + '</p><p>估算值只用于看趋势，不是真实 1RM，也不会改变训练计划里的重量。</p></details>');
    return '<div class="subpage ex-page' + enter + '">' +
      subpageTop('exclose', label, '返回' + label) +
      '<div class="sub-scroll">' +
      '<h1 class="sub-title">' + esc(d.name) + '</h1>' +
      '<p class="ex-sub">' + (d.roles || []).map(function (rk) { return roleTag(rk, (d.roleLabel && d.roleLabel[rk]) || rk); }).join(' ') + '<span>' + esc(d.equip) + ' · ' + esc((d.days || []).join(' / ')) + ' · ' + d.n + ' 次记录</span></p>' +
      exerciseFold(db, d.name) +
      kpis +
      '<div class="ss-sec"><div class="ss-h"><span class="ss-t">' + perfLabel + '</span></div><canvas id="c_ex_w" class="cv"></canvas></div>' +
      e1sec + volsec + hist + methodHtml +
      '</div></div>';
  }
  function statsAct(act, ds, el) {
    var va = viewAct(act, el); if (va !== null) return va;
    if (act === 'lift') { S.stats.lift = Number(ds.i); delete _chartDone['c_e1']; return true; }
    if (act === 'wday') { S.stats.day = Number(ds.i); delete _chartDone['c_w']; return true; }
    if (act === 'exopen') { closeSheets(); S.stats.ex = ds.name; S.stats._subIn = true; return true; }
    if (act === 'exclose') { S.stats.ex = null; return true; }
  }

  // ================= 趋势：趋势（图表） / 复盘（记录 + 小结合并） =================
  function renderReportCards() {
    var db = viewDb(), rootDb = load();
    var mths = Monthly.months(db);
    var month = mths.length ? Monthly.build(db, mths[0], {}) : null;
    var lt = Goals ? Goals.collectLifetime(rootDb) : null;
    var periods = Goals ? Goals.computePeriodChallenges(rootDb, lt) : null;
    var monthCard = month
      ? '<button type="button" class="bento-card" data-act="monthopen" data-ym="' + month.ym + '">' +
        '<span class="bento-k"><i class="bento-dot sage"></i>月度报告</span>' +
        '<span class="bento-hero">' + esc(month.mon) + '</span>' +
        '<span class="bento-sub">' + month.days + ' 天 · ' + esc(month.volumeText) + ' t</span></button>'
      : '<div class="bento-card bento-quiet"><span class="bento-k"><i class="bento-dot sage"></i>月度报告</span><span class="bento-sub">暂无本月训练</span></div>';

    var wkP = periods && periods.week;
    var moP = periods && periods.month;
    var goalHero = wkP ? (wkP.achieved ? '本周满勤' : (wkP.secondaryAchieved ? '本周达标' : (wkP.current + ' / ' + wkP.target))) : '去看看';
    var goalSub = wkP
      ? ('本周 ' + wkP.current + '/' + wkP.target + ' 练' + (moP ? (' · ' + moP.label + ' ' + moP.current + '/' + moP.target) : ''))
      : '查看本周与本月挑战';
    var goalEntry = '<button type="button" class="bento-card" data-act="opengoals" data-gtab="0">' +
      '<span class="bento-k"><i class="bento-dot amber"></i>目标与成就</span>' +
      '<span class="bento-hero' + (wkP && (wkP.achieved || wkP.secondaryAchieved) ? ' sm' : '') + '">' + esc(goalHero) + '</span>' +
      '<span class="bento-sub">' + esc(goalSub) + '</span></button>';
    return '<div class="bento recap-bento">' + monthCard + goalEntry + '</div>';
  }
  var RECAP_ICON = { info: 'i', up: '↑', warn: '!', tip: '→', trend: '↗' };
  function renderRecap() {
    var db = viewDb(), vm = GZ.buildReview(db), r = S.review, rc = vm.recap || { status: {}, metrics: [], actions: [], lifts: [], weekGroups: [] }, h = '';
    S._review = vm;
    var gzReview = (db.params.progression || 'gzclp') === 'gzclp';
    var mainLab = rc.mainLabel || GZ.roleLabel(GZ.progressionOf(db).id, 'main');
    if (!vm.logs.length) {
      h += '<div class="card recap-diag"><div class="recap-top"><span class="recap-status info">刚开始</span></div>' +
        '<p class="recap-lead">完成第一次训练后，这里会生成节奏判断、下步建议和按' + (db.params.__rounds ? '轮' : '周') + '复盘。</p>' +
        (historyReadOnly()
          ? '<p class="cap">这套计划还没有训练记录。</p>'
          : '<button type="button" class="recap-empty-cta" data-act="sharetrain">去「今天」完成第一练 ›</button>') + '</div>';
      h += renderReportCards();
    } else {
      // 1) 阶段诊断：结论 + 近况结构 + 下步关注 + 主项成长（不复读趋势页数字）
      h += '<div class="card recap-diag"><div class="card-title"><span class="t">阶段复盘</span><button type="button" class="link recap-copy" data-act="copy">复制复盘</button></div>' +
        '<div class="recap-top"><span class="recap-status ' + esc(rc.status.tone || 'info') + '">' + esc(rc.status.label || '') + '</span></div>' +
        '<p class="recap-lead">' + esc(rc.status.text || '') + '</p>';
      if (rc.metrics.length) h += '<div class="recap-metrics">' + rc.metrics.map(function (m) {
        return '<div class="recap-m"><span class="num recap-mv">' + esc(m.value) + '</span><span class="recap-ml">' + esc(m.label) + '</span><span class="recap-ms">' + esc(m.sub) + '</span></div>';
      }).join('') + '</div>';
      if (rc.actions.length) h += '<div class="recap-sec-t">下步关注</div>' + rc.actions.map(function (i) {
        return '<div class="ins"><div class="ins-ic ' + esc(i.type) + '">' + (RECAP_ICON[i.type] || 'i') + '</div><span class="ins-t">' + esc(i.text) + '</span></div>';
      }).join('');
      if (rc.lifts.length) h += '<div class="recap-sec-t">' + esc(mainLab) + ' 成长 · 起始 → 下次</div><div class="recap-lifts">' + rc.lifts.map(function (x) {
        var gainText = x.gain === '±0' ? '持平' : x.gain + ' kg';
        return '<button type="button" class="recap-lift" data-act="exopen" data-name="' + esc(x.name) + '" aria-label="查看' + esc(x.name) + '的趋势详情"><span class="recap-lift-head"><span class="recap-lift-n">' + esc(x.name) + '</span><span class="recap-lift-g num' + (x.up ? ' up' : '') + '">' + esc(gainText) + '</span></span>' +
          '<span class="recap-lift-m num">' + esc(x.day) + ' · ' + esc(x.stage) + ' · ' + esc(x.start) + '→' + esc(x.next) + ' kg' + (x.fail ? ' · <em class="recap-lift-w">预警 ' + x.fail + '</em>' : '') + '</span></button>';
      }).join('') + '</div>';
      h += '</div>';
      // 2) 周期战报与成就（最新周已并入下方按周复盘，不再单独占一张大卡）
      h += renderReportCards();
      // 3) 按周复盘与训练记录
      var filter = r.filter || 'all';
      var dayIds = (db.days || []).map(function (d) { return d.id; });
      if (filter !== 'all' && filter !== 'warn' && dayIds.indexOf(filter) < 0) filter = 'all';
      var chips = [{ k: 'all', label: '全部' }].concat(dayIds.map(function (id) { return { k: id, label: id }; }));
      if (rc.hasWarn) chips.push({ k: 'warn', label: '仅看预警' });
      h += '<div class="sec-h">按' + (db.params.__rounds ? '轮' : '周') + '复盘与记录</div><div class="recap-chips" role="group" aria-label="筛选训练记录">' + chips.map(function (c) {
        return '<button type="button" class="chip' + (filter === c.k ? ' on' : '') + '" data-act="wfilter" data-f="' + esc(c.k) + '" aria-pressed="' + (filter === c.k) + '">' + esc(c.label) + '</button>';
      }).join('') + '</div>';
      var shown = 0;
      rc.weekGroups.forEach(function (g, idx) {
        var list = g.logs.filter(function (l) { return filter === 'all' ? true : filter === 'warn' ? l.warns > 0 : l.day === filter; });
        if (!list.length) return;
        shown++;
        var hasState = Object.prototype.hasOwnProperty.call(r.weekOpen, g.week);
        var wOpen = filter !== 'all' ? true : (hasState ? !!r.weekOpen[g.week] : idx < 2);
        h += '<div class="card recap-week"><div class="wk-top"><div class="recap-wk-head"><div class="row"><span class="wk-n">' + esc(GZ.weekText(g.week, db.params)) + '</span>' + (g.deload ? '<span class="dltag">减载</span>' : '') +
          (g.range ? '<span class="recap-range">' + esc(g.range) + '</span>' : '') + '</div><div class="row dflags">' +
          (g.days || []).map(function (d) { return '<span class="dflag num ' + (d.on ? 'on' : '') + '">' + esc(d.id) + '</span>'; }).join('') +
          '<span class="recap-focus ' + esc(g.focusTone || 'info') + '">' + esc(g.focus) + '</span></div></div>' +
          '<button type="button" class="wk-share" data-act="weekopen" data-week="' + g.week + '">' + (db.params.__rounds ? '分享本轮' : '分享周报') + '</button></div>' +
          '<div class="recap-week-bar"><span class="recap-week-vol num">' + esc(g.volText) + (g.dv ? '<em class="recap-dv ' + (g.dvUp ? 'up' : 'down') + '">' + esc(g.dv) + '</em>' : '') + '</span>' +
          '<button type="button" class="recap-wtoggle" data-act="wtoggle" data-week="' + g.week + '" data-open="' + (wOpen ? '1' : '0') + '" aria-expanded="' + wOpen + '">' + (wOpen ? '收起 ' + list.length + ' 次 ⌃' : '展开 ' + list.length + ' 次 ⌄') + '</button></div>';
        if (wOpen) {
          h += '<div class="list recap-logs">';
          list.forEach(function (l) {
            var op = !!r.open[l.id];
            h += '<div class="log"><div class="cell tap" data-act="toggle" data-id="' + l.id + '"><span class="num log-day">' + esc(l.day) + '</span><div class="log-meta"><span>' + esc(l.dayName) + '</span><span class="log-d">' + esc(l.dateText) + (l.deload ? ' · 减载' : '') + (l.bw ? ' · ' + esc(l.bw) + ' kg' : '') + '</span></div>' +
              '<div class="recap-log-r"><span class="recap-sum ' + esc(l.summary ? l.summary.type : 'info') + '">' + esc(l.summary ? l.summary.label : '') + '</span>' +
              '<span class="num log-v">' + kgComma(l.vol) + '<span class="log-u"> kg</span></span></div><span class="chev">' + (op ? '⌃' : '›') + '</span></div>';
            if (op) {
              h += '<div class="log-body">' + sessionRows(l.items) +
                (l.note ? '<div class="note-box">' + esc(l.note) + '</div>' : '') +
                '<div class="log-act"><span class="btn-small" data-act="shareopen" data-id="' + l.id + '">分享这次</span>' + (historyReadOnly() ? '' : '<span class="btn-small danger" data-act="del" data-id="' + l.id + '">删除</span><span class="btn-small rust" data-act="edit" data-id="' + l.id + '">修改</span>') + '</div></div>';
            }
            h += '</div>';
          });
          h += '</div>';
        }
        h += '</div>';
      });
      if (!shown) h += '<div class="empty-tip">这个筛选下还没有记录</div>';
      if (!historyReadOnly()) h += '<div class="sec-f" style="text-align:center">修改或删除任意一次记录，之后的重量与阶段会自动重算</div>';
    }
    // 4) 进阶规则速查（置底、默认收起）
    var rTitle = vm.ruleTitle || (gzReview ? 'GZCLP 规则速查' : '这套计划的进阶规则');
    h += '<div class="card"><div class="card-title rules-h" data-act="rules"><span class="t">' + esc(rTitle) + '</span><span class="link">' + (r.rules ? '收起' : '展开') + '</span></div>';
    if (r.rules) {
      var rList = vm.rules || GZ.progressionRules(db.params.progression).rules;
      var gList = vm.generalRules || GZ.progressionRules(db.params.progression).general;
      h += rList.map(function (g) { return '<div class="rg"><div class="rg-t">' + esc(g.title) + '</div>' + g.rows.map(function (x) { return '<div class="rr"><span class="r1 num">' + esc(x[0]) + '</span><span class="r2">' + esc(x[1]) + '</span><span class="r3">' + esc(x[2]) + '</span></div>'; }).join('') + '</div>'; }).join('') +
        gList.map(function (g) { return '<div class="gen">' + esc(g) + '</div>'; }).join('');
    } else {
      h += '<span class="cap">' + esc(vm.ruleSummary || (GZ.progressionOf(db).desc) || '') + '</span>';
    }
    h += '</div>';
    return h;
  }
  function renderData() {
    if (S.stats.ex) return renderExerciseSheet(S.data.seg === 1 ? '复盘' : '趋势');
    var h = S.data.seg === 2 ? '' : planBar();
    h += seg([{ html: '趋势' }, { html: '复盘' }, { html: '目标' }], S.data.seg, 'dseg');
    if (S.data.seg === 0) h += renderStats(true);
    else if (S.data.seg === 1) h += renderRecap();
    else h += renderGoalsHub();
    return h;
  }
  function openSettings(fromTab) {
    if (fromTab === 'train') leaveTrainTab();
    if (S.settings) { S.settings.view = ''; S.settings.returnTab = fromTab || 'stats'; }
    S.tab = 'settings';
    render();
    return false;
  }
  function dataAct(act, ds, el) {
    if (act === 'me') return openSettings('stats');
    if (act === 'dseg') { S.data.seg = Number(ds.i); return true; }
    if (act === 'gtab') { S.data.gtab = Number(ds.i) === 1 ? 1 : 0; return true; }
    var r = statsAct(act, ds, el); if (r !== undefined) return r;
    return reviewAct(act, ds, el);
  }
  function reviewAct(act, ds, el) {
    var va = viewAct(act, el); if (va !== null) return va;
    var r = S.review;
    if ((act === 'del' || act === 'edit') && historyReadOnly()) { toast('这套计划的记录只读'); return false; }
    if (act === 'shareopen') {
      closeSheets();
      r.share = { kind: 'day', id: ds.id, week: null, ym: null, pid: sharePidForTab(), page: Recap.DEFAULT_PAGE, theme: loadShareTheme(), style: loadShareStyle(), funVariant: 0, badgePick: null, badgeVariant: 0, image: null, blob: null };
      return true;
    }
    if (act === 'shareclose') { r.share = null; r.returnTo = null; return true; }
    if (act === 'weekopen') { closeSheets(); r.share = { kind: 'week', id: null, week: ds.week ? Number(ds.week) : null, ym: null, pid: sharePidForTab(), page: Recap.DEFAULT_PAGE, theme: loadShareTheme(), style: loadShareStyle(), funVariant: 0, image: null, blob: null }; return true; }
    if (act === 'weekpick') { if (r.share) { r.share.week = Number(el.value); r.share.id = null; r.share.ym = null; r.share.funVariant = 0; } return true; }
    if (act === 'monthopen') { closeSheets(); r.share = { kind: 'month', id: null, week: null, ym: ds.ym || null, pid: sharePidForTab(), page: Recap.DEFAULT_PAGE, theme: loadShareTheme(), style: loadShareStyle(), funVariant: 0, image: null, blob: null }; return true; }
    if (act === 'monthpick') { if (r.share) { r.share.ym = el.value; r.share.id = null; r.share.week = null; r.share.funVariant = 0; } return true; }
    if (act === 'sharekind') {
      if (r.share && (ds.kind === 'day' || ds.kind === 'week' || ds.kind === 'month') && ds.kind !== r.share.kind) {
        var curPayload = shareRecapPayload(r.share);
        var synced = Recap && Recap.syncKindTarget ? Recap.syncKindTarget(shareDb(r.share), curPayload, ds.kind) : {};
        r.share.kind = ds.kind;
        if (ds.kind === 'day' && synced.id) r.share.id = synced.id;
        if (ds.kind === 'week' && synced.week) r.share.week = synced.week;
        if (ds.kind === 'month' && synced.ym) r.share.ym = synced.ym;
      }
      return true;
    }
    if (act === 'sharepage') {
      if (r.share) { r.share.page = Recap.normPage(ds.page); }
      return true;
    }
    if (act === 'sharestyle') {
      if (r.share) { r.share.style = saveShareStyle(ds.style); }
      return true;
    }
    if (act === 'gtab') { S.data.gtab = Number(ds.i) === 1 ? 1 : 0; return true; }
    if (act === 'wallopen' || act === 'opengoals') {
      closeSheets();
      S.tab = 'stats';
      S.data.seg = 2;
      S.data.gtab = act === 'wallopen' ? 1 : (Number(ds.gtab) === 1 ? 1 : 0);
      return true;
    }
    if (act === 'wallclose') { r.wall = false; r.badgeCard = null; return true; }
    if (act === 'periodopen') {
      if (!Goals) return false;
      r.periodSheet = { scope: ds.scope === 'month' ? 'month' : 'week' };
      return true;
    }
    if (act === 'periodclose') { r.periodSheet = null; return true; }
    if (act === 'periodpick') {
      if (!Goals || !r.periodSheet) return false;
      var scP = r.periodSheet.scope;
      var dbP = load(), ltP = Goals.collectLifetime(dbP);
      var perP = Goals.computePeriodChallenges(dbP, ltP);
      var itemP = perP && perP[scP];
      var alt = itemP && itemP.alternatives && itemP.alternatives[Number(ds.i)];
      if (!alt) return false;
      GZ.setPeriodChallenge(dbP, scP, { key: alt.key, kind: alt.kind, target: alt.target });
      save(dbP);
      r.periodSheet = null;
      toast('已切换' + (scP === 'month' ? '本月' : '本周') + '挑战');
      return true;
    }
    if (act === 'periodreset') {
      if (!r.periodSheet) return false;
      var scR = r.periodSheet.scope;
      var dbR = load();
      GZ.clearPeriodChallenge(dbR, scR);
      save(dbR);
      r.periodSheet = null;
      toast('已恢复自动推荐');
      return true;
    }
    if (act === 'bcardopen') {
      var dbB = load();
      var itemB = findBadgeCardItem(dbB, ds.kind, ds.id);
      if (!itemB) return false;
      r.badgeCard = { kind: ds.kind || 'badge', id: ds.id, item: itemB, theme: loadShareTheme(), image: null, blob: null };
      return true;
    }
    if (act === 'bcardclose') { r.badgeCard = null; return true; }
    if (act === 'bcardtheme') {
      if (r.badgeCard) { r.badgeCard.theme = saveShareTheme(ds.theme); }
      return true;
    }
    if (act === 'bcardexport') { exportBadgeCard(false); return false; }
    if (act === 'bcardsystem') { exportBadgeCard(true); return false; }
    if (act === 'goalopen') {
      if (!Goals) return false;
      var dbG = load(), ltG = Goals.collectLifetime(dbG);
      var exs = Goals.exerciseChoices(dbG, ltG);
      var firstW = exs.filter(function (x) { return !x.isBW; })[0] || exs[0];
      r.goalSheet = {
        mode: 'exercise_weight',
        ex: firstW ? firstW.name : '平板卧推',
        target: firstW && firstW.best > 0 ? String(Math.ceil((firstW.best * 1.15) / 5) * 5) : '80'
      };
      return true;
    }
    if (act === 'goalclose') { r.goalSheet = null; return true; }
    if (act === 'goalmode') {
      if (!r.goalSheet) return false;
      var m = ds.mode || 'exercise_weight';
      r.goalSheet.mode = m;
      var dbM = load(), exM = Goals ? Goals.exerciseChoices(dbM) : [];
      if (m === 'cardio_monthly') {
        r.goalSheet.target = '300';
      } else if (m === 'exercise_reps') {
        var bw0 = exM.filter(function (x) { return x.isBW; })[0] || { name: '引体向上', best: 0 };
        r.goalSheet.ex = bw0.name;
        r.goalSheet.target = String(bw0.best >= 10 ? bw0.best + 2 : 10);
      } else {
        var w0 = exM.filter(function (x) { return !x.isBW; })[0] || { name: '平板卧推', best: 0 };
        r.goalSheet.ex = w0.name;
        r.goalSheet.target = String(w0.best > 0 ? Math.ceil((w0.best * 1.15) / 5) * 5 : 80);
      }
      return true;
    }
    if (act === 'goalex') {
      if (!r.goalSheet) return false;
      r.goalSheet.ex = el.value || '';
      var dbE = load(), exE = Goals ? Goals.exerciseChoices(dbE) : [];
      var hit = exE.filter(function (x) { return x.name === r.goalSheet.ex; })[0];
      if (hit) {
        if (r.goalSheet.mode === 'exercise_reps') r.goalSheet.target = String(hit.best >= 8 ? hit.best + 2 : 10);
        else r.goalSheet.target = String(hit.best > 0 ? Math.ceil((hit.best * 1.15) / 5) * 5 : 80);
      }
      return true;
    }
    if (act === 'goaltgt') {
      if (r.goalSheet) r.goalSheet.target = el.value;
      return false;
    }
    if (act === 'goalpick') {
      if (!Goals) return false;
      var dbP = load(), recsP = Goals.recommendChallenges(dbP);
      var idxP = Number(ds.i);
      var picked = recsP[idxP];
      if (!picked || !picked.spec) return false;
      GZ.setPinnedGoal(dbP, picked.spec);
      save(dbP);
      r.goalSheet = null;
      toast('已设挑战标杆：' + picked.title);
      return true;
    }
    if (act === 'goalcustom') {
      if (!r.goalSheet) return false;
      var dbC = load(), gs = r.goalSheet;
      var inp = document.getElementById('goalTargetIn');
      var rawVal = inp ? inp.value : gs.target;
      var val = Number(rawVal);
      if (!(val > 0)) { toast('请填一个大于 0 的数字'); return false; }
      var spec = gs.mode === 'cardio_monthly'
        ? { type: 'cardio_monthly', target: Math.round(val) }
        : gs.mode === 'exercise_reps'
          ? { type: 'exercise_reps', name: gs.ex, target: Math.round(val) }
          : { type: 'exercise_weight', name: gs.ex, target: Math.round(val * 10) / 10 };
      var normC = GZ.setPinnedGoal(dbC, spec);
      if (!normC) { toast('目标值超出合理范围'); return false; }
      save(dbC);
      r.goalSheet = null;
      var evC = Goals ? Goals.evaluateGoal(dbC, normC) : null;
      toast('已设挑战标杆：' + (evC ? evC.title : '自定义目标'));
      return true;
    }
    if (act === 'goalclear') {
      var dbCl = load();
      GZ.clearPinnedGoals(dbCl);
      save(dbCl);
      r.goalSheet = null;
      toast('已取消挑战标杆');
      return true;
    }
    if (act === 'badgeswap' || act === 'badgeagain') {
      if (!r.share || r.share.kind === 'week' || r.share.kind === 'month') return false;
      var curB = Share.build(shareDb(r.share), r.share.id, r.share);
      var nCand = curB && curB.badgeCands ? curB.badgeCands.length : 0;
      if (nCand <= 1) r.share.badgePick = (curB && curB.badges && curB.badges.length) ? [] : null;
      else { r.share.badgePick = null; r.share.badgeVariant = (r.share.badgeVariant || 0) + 1; }
      return true;
    }
    if (act === 'sharetheme') { if (r.share) r.share.theme = saveShareTheme(ds.theme); return true; }
    if (act === 'funswap' || act === 'funagain') { if (r.share) r.share.funVariant = (r.share.funVariant || 0) + 1; return true; }
    if (act === 'sharecopy') { var rcp = shareRecapPayload(r.share); if (rcp && rcp.captions) copyText(rcp.captions.concise, '小红书配文已复制'); return false; }
    if (act === 'shareexport') { exportShareImage(false); return false; }
    if (act === 'shareexportall') { exportSharePack(false); return false; }
    if (act === 'sharesystem') { exportSharePack(true); return false; }
    if (act === 'shareprofile') { r.returnTo = shareKeep(r.share); r.share = null; r.wall = false; S.stats.ex = null; S.tab = 'settings'; render(); setTimeout(function () { var x = document.getElementById('shareProfileSec'); if (x) x.scrollIntoView({ block: 'start' }); }, 30); return false; }
    if (act === 'sharetrain') { r.share=null; S.tab='train'; render(); return false; }
    if (act === 'rtab') { r.tab = Number(ds.i); return true; }
    if (act === 'wfilter') { r.filter = ds.f || 'all'; return true; }
    if (act === 'wtoggle') { r.weekOpen[ds.week] = ds.open !== '1'; return true; }
    if (act === 'rules') { r.rules = !r.rules; return true; }
    if (act === 'toggle') { r.open[ds.id] = !r.open[ds.id]; return true; }
    if (act === 'edit') { return startEdit(ds.id); }
    if (act === 'del') { confirmBox('删除这次训练？', '删除后，之后所有训练的重量与阶段会按规则重新推算。', function () { var db = load(); GZ.deleteRecord(db, ds.id); save(db); render(true); toast('已删除'); }); return false; }
    if (act === 'copy') {
      var v = S._review; if (!v) return false;
      var rc = v.recap || { status: {}, metrics: [], actions: [], lifts: [], weekGroups: [] };
      var lines = ['【阶段复盘】' + (rc.status.label || '') + '：' + (rc.status.text || '')];
      (rc.metrics || []).forEach(function (m) { lines.push('· ' + m.label + ' ' + m.value + '（' + m.sub + '）'); });
      if ((rc.actions || []).length) { lines.push('下步关注：'); rc.actions.forEach(function (i) { lines.push('· ' + i.text); }); }
      if ((rc.lifts || []).length) lines.push((rc.mainLabel || '主项') + '成长：' + rc.lifts.map(function (x) { return x.name + ' ' + x.start + '→' + x.next + 'kg（' + x.gain + '）'; }).join('；'));
      var cdb = viewDb();
      (rc.weekGroups || []).forEach(function (g) { lines.push(GZ.weekText(g.week, cdb.params) + '：' + g.sessions + '/' + g.total + ' 次，容量 ' + g.volText + (g.dv ? '（较上周 ' + g.dv + '）' : '') + '，' + g.focus); });
      copyText(lines.join('\n'), '已复制');
      return false;
    }
  }
  function copyText(txt, ok) {
    var done = function () { toast(ok); };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(txt).then(done, fallback); else fallback();
    function fallback() {
      var ta = document.createElement('textarea'); ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('复制失败'); } document.body.removeChild(ta);
    }
  }

  // ================= 成果分享（小红书 3:4 1080×1440 三图战报 · 曜黑/纸白双主题） =================
  function loadShareStyle() {
    try { return Share.normStyle(localStorage.getItem(SHARE_STYLE_KEY)); }
    catch (e) { return Share.DEFAULT_STYLE; }
  }
  function saveShareStyle(style) {
    var clean = Share.normStyle(style);
    try { localStorage.setItem(SHARE_STYLE_KEY, clean); } catch (e) {}
    return clean;
  }
  function loadShareTheme() {
    try { return Recap.normTheme(localStorage.getItem(SHARE_THEME_KEY)); }
    catch (e) { return Recap.DEFAULT_THEME; }
  }
  function saveShareTheme(theme) {
    var clean = Recap.normTheme(theme);
    try { localStorage.setItem(SHARE_THEME_KEY, clean); } catch (e) {}
    return clean;
  }
  /** 分享面板的计划数据源：从「今天 / 计划」打开始终锁定当前训练计划；仅在「数据」页查看其他计划时跟该计划走。 */
  function sharePidForTab() {
    return (S.tab === 'stats' && viewingOther()) ? S.view.pid : null;
  }
  function shareDb(sh) {
    var db = load();
    if (sh && sh.pid && sh.pid !== GZ.activePid(db)) {
      var v = GZ.planView(db, sh.pid);
      if (v) return v;
    }
    return db;
  }
  /** 跳去设置页（改名片）前记住当前分享面板，回来自动恢复；日 / 周 / 月共用 */
  function shareKeep(sh) {
    return { kind: sh.kind || 'day', id: sh.id, ym: sh.ym || null, week: sh.week || null, pid: sh.pid || null, page: Recap.normPage(sh.page), theme: Recap.normTheme(sh.theme || loadShareTheme()), style: Share.normStyle(sh.style), funVariant: sh.funVariant, badgePick: sh.badgePick, badgeVariant: sh.badgeVariant, from: S.tab };
  }
  function shareRestore(b) {
    return { kind: b.kind || 'day', id: b.id, ym: b.ym || null, week: b.week || null, pid: b.pid || null, page: Recap.normPage(b.page), theme: Recap.normTheme(b.theme || loadShareTheme()), style: Share.normStyle(b.style || loadShareStyle()), funVariant: b.funVariant || 0, badgePick: b.badgePick || null, badgeVariant: b.badgeVariant || 0, image: null, blob: null };
  }
  function shareRecapPayload(sh) {
    if (!sh || !Recap) return null;
    var db = shareDb(sh);
    if (sh.kind === 'month') return Recap.buildMonthRecap(db, sh.ym, sh);
    if (sh.kind === 'week') return Recap.buildWeekRecap(db, sh.week, sh);
    return Recap.buildSessionRecap(db, sh.id, sh);
  }
  function renderShareModal() {
    var sh = S.review.share;
    if (!sh) return '';
    if (!sh.kind) sh.kind = 'day';
    sh.page = Recap.normPage(sh.page);
    sh.theme = Recap.normTheme(sh.theme || loadShareTheme());
    var data = shareRecapPayload(sh);
    var empty = sh.kind === 'month' ? '还没有可生成月报的训练' : sh.kind === 'week' ? '还没有可生成周报的训练' : '这次没有可分享的训练';
    if (data) {
      if (sh.kind === 'day') { sh.id = data.recordId; sh.date = data.date; sh.day = data.day; sh.week = data.week; if (data.date) sh.ym = data.date.slice(0, 7); }
      if (sh.kind === 'week') sh.week = data.week;
      if (sh.kind === 'month') sh.ym = data.ym;
    }
    var db = shareDb(sh), period = '';
    var title = sh.kind === 'week' ? (db.params.__rounds ? '分享本轮训练' : '分享本周训练') : sh.kind === 'month' ? '分享本月训练' : '小红书训练战报';
    if (data && sh.kind === 'week' && data.weeks && data.weeks.length) {
      period = '<label class="share-period">' + esc(data.weekText) + ' ▾<select data-act="weekpick" aria-label="选择训练' + (db.params.__rounds ? '轮' : '周') + '">' +
        data.weeks.map(function (w) { return '<option value="' + w + '"' + (w === data.week ? ' selected' : '') + '>' + esc(GZ.weekText(w, db.params)) + '</option>'; }).join('') +
        '</select></label>';
    } else if (data && sh.kind === 'month' && data.months && data.months.length) {
      period = '<label class="share-period">' + esc(Monthly.ymText(data.ym)) + ' ▾<select data-act="monthpick" aria-label="选择月份">' +
        data.months.map(function (m) { return '<option value="' + m + '"' + (m === data.ym ? ' selected' : '') + '>' + esc(Monthly.ymText(m)) + '</option>'; }).join('') +
        '</select></label>';
    }
    var kinds = [['day', '这次'], ['week', db.params.__rounds ? '本轮' : '周报'], ['month', '月报']].map(function (k) {
      var on = sh.kind === k[0];
      return '<button type="button" class="share-kind-btn' + (on ? ' on' : '') + '" data-act="sharekind" data-kind="' + k[0] + '" role="tab" aria-selected="' + (on ? 'true' : 'false') + '">' + k[1] + '</button>';
    }).join('');
    var themes = Recap.THEMES.map(function (th) {
      var on = sh.theme === th.id;
      return '<button type="button" class="share-theme-btn' + (on ? ' on' : '') + '" data-act="sharetheme" data-theme="' + th.id + '" role="radio" aria-checked="' + (on ? 'true' : 'false') + '">' + th.label + '</button>';
    }).join('');
    var pages = Recap.PAGES.map(function (pg) {
      var on = sh.page === pg.id;
      return '<button type="button" class="share-style-btn' + (on ? ' on' : '') + '" data-act="sharepage" data-page="' + pg.id + '" role="radio" aria-checked="' + (on ? 'true' : 'false') + '">' + pg.short + '</button>';
    }).join('');
    var artLabel = sh.kind === 'week' ? '周报战报预览' : sh.kind === 'month' ? '月报战报预览' : '训练战报预览';
    var stageHtml = data
      ? '<div id="shareArtwork" class="share-art" aria-label="' + artLabel + '"><div class="share-art-placeholder"><span class="share-loading">正在生成预览…</span></div></div>'
      : '<div class="share-empty">' + empty + '</div>';
    return '<div class="mask share-mask" data-act="shareclose"><div class="sheet share-sheet" data-stop="1" role="dialog" aria-modal="true" aria-label="' + title + '">' +
      '<div class="share-head">' +
        '<div class="share-nav">' +
          '<button type="button" class="share-back" data-act="shareclose" aria-label="关闭分享预览">‹</button>' +
          '<span class="share-title">' + title + '</span>' +
          '<button type="button" class="share-profile" data-act="shareprofile">名片</button>' +
        '</div>' +
        '<div class="share-kind-row"><div class="share-kind-tabs" role="tablist" aria-label="分享类型">' + kinds + '</div>' + period + '<div class="share-theme-seg" role="radiogroup" aria-label="卡片主题">' + themes + '</div></div>' +
        '<div class="share-style-sec"><div class="share-styles" role="radiogroup" aria-label="套图页面">' + pages + '</div></div>' +
      '</div>' +
      '<div class="share-stage">' + stageHtml + '</div>' +
      '<div class="share-foot">' +
        '<div class="share-foot-grabber" aria-hidden="true"></div>' +
        '<div class="share-util-row">' +
          '<button type="button" class="share-util-btn" data-act="shareexportall" disabled>保存全套 3 张</button>' +
          '<button type="button" class="share-util-btn" data-act="sharecopy"' + (data ? '' : ' disabled') + '>复制小红书配文</button>' +
        '</div>' +
        '<div class="share-actions">' +
          '<button type="button" class="share-save" data-act="shareexport" disabled>保存当前张</button>' +
          '<button type="button" class="share-main" data-act="sharesystem" disabled>系统分享</button>' +
        '</div>' +
      '</div>' +
    '</div></div>';
  }

  // ================= 里程碑徽章墙 =================
  function fmtProg(p) {
    var v = p.v, t = p.t;
    return (Number.isInteger(v) ? v : v.toFixed(v < 10 ? 2 : 1).replace(/\.?0+$/, '')) + ' / ' + t.toLocaleString('zh-CN') + ' ' + p.u;
  }
  function findBadgeCardItem(rootDb, kind, id) {
    var prof = Share && Share.profile ? Share.profile(rootDb && rootDb.params && rootDb.params.shareProfile) : {};
    if (kind === 'surprise' && Goals) {
      var surp = Goals.computeSurprises(rootDb);
      var sp = surp.list.filter(function (x) { return x.id === id; })[0];
      if (!sp) return null;
      return { kind: 'surprise', tag: '意外惊喜', e: sp.e, title: sp.title, desc: sp.desc, date: sp.date, seq: sp.seq || 0, fact: sp.fact || sp.desc, profile: prof };
    }
    if (kind === 'cycle' && Goals) {
      var cyc = Goals.computeCycleStamps(rootDb);
      var cs = cyc.stamps.filter(function (x) { return x.id === id; })[0];
      if (!cs) return null;
      return { kind: 'cycle', tag: '周期通关', e: cs.e, title: cs.title, desc: cs.desc, date: cs.endDate, seq: 0, fact: cs.startDate + ' → ' + cs.endDate + ' · ' + cs.desc, profile: prof };
    }
    if (kind === 'period' && Goals) {
      var pst = Goals.computePeriodStamps(rootDb);
      var ps = pst.stamps.filter(function (x) { return x.id === id; })[0];
      if (!ps) return null;
      return { kind: 'period', tag: ps.tier === 'primary' ? '月度满贯' : '月度达标', e: ps.e, title: ps.title, desc: ps.desc, date: ps.date, seq: 0, fact: ps.desc, profile: prof };
    }
    var st = Share.badgeState(rootDb);
    var d = st.byId && st.byId[id];
    var e = st.earned && st.earned[id];
    if (!d || !e) return null;
    return { kind: 'badge', tag: '成就纪念', e: d.e, title: d.title, desc: d.desc, date: e.date, seq: e.seq || 0, fact: e.fact || d.desc, profile: prof };
  }
  function renderPeriodCard(item) {
    if (!item) return '';
    var pri = item.primary || { label: '主目标', target: item.target, targetText: item.targetText, achieved: item.achieved };
    var sec = item.secondary || { label: '次目标', target: Math.max(1, Math.round(item.target * 0.72)), targetText: '', pctPos: 72, achieved: item.secondaryAchieved };
    var statusBadge = item.achieved
      ? '<span class="pc-done-tag is-full">' + esc(pri.label) + '</span>'
      : (item.secondaryAchieved
        ? '<span class="pc-done-tag">' + esc(sec.label) + '</span>'
        : '<span class="pc-count num">' + esc(item.current + ' / ' + pri.target + ' 练') + '</span>');
    var fillW = item.current > 0 ? Math.max(6, Math.min(100, item.pct)) : 0;
    return '<div class="pc-card' + (item.achieved ? ' is-done' : (item.secondaryAchieved ? ' is-sec-done' : '')) + '">' +
      '<div class="pc-top">' +
        '<span class="pc-k"><i class="bento-dot' + ((item.achieved || item.secondaryAchieved) ? ' sage' : (item.scope === 'month' ? ' amber' : '')) + '"></i>' + esc(item.label) + (item.rangeText ? (' · ' + esc(item.rangeText)) : '') + '</span>' +
        statusBadge +
      '</div>' +
      '<div class="pc-track is-dual">' +
        '<span class="pc-fill" style="width:' + fillW + '%"></span>' +
        '<i class="pc-tick' + (sec.achieved ? ' is-hit' : '') + '" style="left:' + sec.pctPos + '%" aria-hidden="true"></i>' +
      '</div>' +
      '<div class="pc-tiers">' +
        '<span class="pc-tier-item' + (sec.achieved ? ' is-hit' : '') + '">' + (sec.achieved ? '✓ ' : '') + '次目标 · ' + esc(sec.targetText) + '</span>' +
        '<span class="pc-tier-item' + (pri.achieved ? ' is-hit is-main' : '') + '">' + (pri.achieved ? '✓ ' : '') + '主目标 · ' + esc(pri.targetText) + '</span>' +
      '</div>' +
    '</div>';
  }
  function renderGoalsHub() {
    var rootDb = load();
    var st = Share.badgeState(rootDb);
    var curated = Badges && Badges.curateWall ? Badges.curateWall(st) : { volumeTrivia: null, litPeak: [], litCount: 0, nextTargets: st.visibleNext || [] };
    var lt = Goals ? Goals.collectLifetime(rootDb) : null;
    var periods = Goals ? Goals.computePeriodChallenges(rootDb, lt) : null;
    var pStamps = Goals ? Goals.computePeriodStamps(rootDb, lt) : { count: 0, stamps: [] };
    var surp = Goals ? Goals.computeSurprises(rootDb, lt) : { count: 0, list: [] };
    var cyc = Goals ? Goals.computeCycleStamps(rootDb, lt) : { count: 0, stamps: [] };

    var litCards = [];
    (curated.litPeak || []).forEach(function (c) {
      litCards.push({
        kind: 'badge', id: c.id, e: c.e, title: c.title, desc: c.desc,
        date: c.date, seq: c.seq, warm: !!c.warm,
        badgeTag: c.tiersCleared > 1 ? ('已跃 ' + c.tiersCleared + ' 阶') : ''
      });
    });
    (pStamps.stamps || []).forEach(function (p) {
      litCards.push({
        kind: 'period', id: p.id, e: p.e, title: p.title, desc: p.desc,
        date: p.date || '', seq: 0, warm: true, badgeTag: p.tier === 'primary' ? '月度满贯' : '月度达标'
      });
    });
    (surp.list || []).forEach(function (s) {
      litCards.push({
        kind: 'surprise', id: s.id, e: s.e, title: s.title, desc: s.desc,
        date: s.date || '', seq: s.seq || 0, warm: true, badgeTag: '惊喜'
      });
    });
    (cyc.stamps || []).forEach(function (c) {
      litCards.push({
        kind: 'cycle', id: c.id, e: c.e, title: c.title, desc: c.desc,
        date: c.endDate || '', seq: 0, warm: true, badgeTag: '周期通关'
      });
    });
    litCards.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return (b.seq || 0) - (a.seq || 0);
    });

    var gtab = S.data.gtab === 1 ? 1 : 0;
    var h = '<div class="goals-hub">';
    h += '<div class="goals-tabs" role="tablist" aria-label="目标与已点亮切换">' +
      '<button type="button" role="tab" aria-selected="' + (gtab === 0 ? 'true' : 'false') + '" class="gtab-btn' + (gtab === 0 ? ' on' : '') + '" data-act="gtab" data-i="0">目标挑战</button>' +
      '<button type="button" role="tab" aria-selected="' + (gtab === 1 ? 'true' : 'false') + '" class="gtab-btn' + (gtab === 1 ? ' on' : '') + '" data-act="gtab" data-i="1">已点亮' + (litCards.length > 0 ? (' · ' + litCards.length) : '') + '</button>' +
    '</div>';

    if (gtab === 0) {
      if (periods) {
        h += '<div class="wall-g"><div class="wall-gt">阶段挑战</div>' +
          '<div class="pc-stack">' + renderPeriodCard(periods.week) + renderPeriodCard(periods.month) + '</div></div>';
      }

      var nextList = curated.nextTargets || [];
      if (nextList.length) {
        h += '<div class="wall-g"><div class="wall-gt">下一步解锁</div><div class="wall-near">' +
          nextList.map(function (d) {
            var p = st.prog[d.id];
            var pct = p ? Math.round((p.pct || 0) * 100) : 0;
            var sub = p && p.v > 0 ? fmtProg(p) : d.desc;
            return '<div class="wall-n"><span class="wall-e" aria-hidden="true">' + esc(d.e) + '</span><div class="wall-nt"><b>' + esc(d.title) + '</b><i>' + esc(sub) + '</i>' +
              (pct > 0 ? '<span class="wall-bar"><span style="width:' + Math.max(4, pct) + '%"></span></span>' : '') +
              '</div><span class="wall-pct num">' + (pct > 0 ? (pct + '%') : '待开启') + '</span></div>';
          }).join('') + '</div></div>';
      }
    } else {
      if (curated.volumeTrivia) {
        h += '<div class="trivia-pill"><span class="trivia-e" aria-hidden="true">' + esc(curated.volumeTrivia.e) + '</span><span class="trivia-t">' + esc(curated.volumeTrivia.text) + '</span></div>';
      }
      if (litCards.length) {
        h += '<div class="wall-g"><div class="wall-gt">精选荣誉' + (surp.count > 0 ? '与惊喜' : '') + '<span class="wall-gc">点按生成纪念卡</span></div><div class="wall-grid">' +
          litCards.map(function (c) {
            var dateStr = c.date ? c.date.slice(5).replace('-', '月') + '日' : '已点亮';
            var sub = c.badgeTag ? (c.badgeTag + ' · ' + dateStr) : dateStr;
            return '<button type="button" class="wall-b on is-tap' + (c.warm ? ' wall-surp' : '') + '" data-act="bcardopen" data-kind="' + esc(c.kind) + '" data-id="' + esc(c.id) + '">' +
              '<span class="wall-e" aria-hidden="true">' + esc(c.e) + '</span>' +
              '<b>' + esc(c.title) + '</b><i>' + esc(sub) + '</i>' +
              '<span class="wall-d">' + esc(c.desc) + '</span></button>';
          }).join('') + '</div></div>';
      } else {
        h += '<div class="wall-g"><div class="wall-lit-empty">完成第一次训练后，这里会慢慢亮起你的荣誉与惊喜。</div></div>';
      }
    }

    h += '</div>';
    return h;
  }
  function renderPeriodSheet() {
    var ps = S.review.periodSheet;
    if (!ps || !Goals) return '';
    var rootDb = load(), lt = Goals.collectLifetime(rootDb);
    var per = Goals.computePeriodChallenges(rootDb, lt);
    var item = per && per[ps.scope];
    if (!item) return '';
    var scopeName = ps.scope === 'month' ? '本月挑战' : '本周挑战';
    var alts = (item.alternatives || []).map(function (a, i) {
      return '<button type="button" class="gs-rec' + (a.active ? ' on' : '') + '" data-act="periodpick" data-i="' + i + '">' +
        '<div class="gs-rec-top"><span class="gs-rec-t">' + esc(a.e + ' ' + a.title) + '</span><span class="gs-rec-pct">' + (a.active ? '当前' : '切换') + '</span></div>' +
        (a.reason ? '<div class="gs-rec-s">' + esc(a.reason) + '</div>' : '') +
      '</button>';
    }).join('');
    var resetBtn = item.isCustom
      ? '<button type="button" class="gs-clear" data-act="periodreset">恢复系统自动推荐</button>'
      : '';
    return '<div class="mask" data-act="periodclose"><div class="sheet goal-sheet" data-stop="1" role="dialog" aria-modal="true" aria-label="切换' + scopeName + '">' +
      '<div class="gs-head"><div><div class="gs-title">换一个' + scopeName + '</div><div class="gs-sub">全部按你近期真实水平校准，完不成也没有任何损失</div></div>' +
      '<button type="button" class="qm-x" data-act="periodclose" aria-label="关闭">×</button></div>' +
      '<div class="gs-recs">' + alts + '</div>' +
      resetBtn +
    '</div></div>';
  }
  function renderBadgeCardModal() {
    var bc = S.review.badgeCard;
    if (!bc || !bc.item) return '';
    var curTh = Recap.normTheme(bc.theme || loadShareTheme());
    var themes = Recap.THEMES.map(function (th) {
      var on = curTh === th.id;
      return '<button type="button" class="share-theme-btn' + (on ? ' on' : '') + '" data-act="bcardtheme" data-theme="' + th.id + '" role="radio" aria-checked="' + (on ? 'true' : 'false') + '">' + th.label + '</button>';
    }).join('');
    return '<div class="mask share-mask" data-act="bcardclose"><div class="sheet share-sheet bcard-sheet" data-stop="1" role="dialog" aria-modal="true" aria-label="成就纪念卡">' +
      '<div class="share-head">' +
        '<div class="share-nav">' +
          '<button type="button" class="share-back" data-act="bcardclose" aria-label="关闭纪念卡">‹</button>' +
          '<span class="share-title">成就纪念卡</span>' +
          '<div class="share-theme-seg" role="radiogroup" aria-label="卡片主题">' + themes + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="share-stage"><div id="badgeCardArtwork" class="share-art" aria-label="成就纪念卡预览"><div class="share-art-placeholder"><span class="share-loading">正在生成纪念卡…</span></div></div></div>' +
      '<div class="share-foot">' +
        '<div class="share-actions">' +
          '<button type="button" class="share-save" data-act="bcardexport" disabled>保存纪念卡</button>' +
          '<button type="button" class="share-main" data-act="bcardsystem" disabled>系统分享</button>' +
        '</div>' +
      '</div>' +
    '</div></div>';
  }
  async function paintBadgeCardPreview() {
    var bc = S.review.badgeCard, box = document.getElementById('badgeCardArtwork');
    if (!bc || !bc.item || !box || !RecapCards || !RecapCards.drawBadgeCard) return;
    bc.image = null; bc.blob = null;
    var gen = (bc.generation || 0) + 1; bc.generation = gen;
    try {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      var canvas = document.createElement('canvas');
      await RecapCards.drawBadgeCard(canvas, bc.item, Recap.normTheme(bc.theme || loadShareTheme()));
      var blob = await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/png'); });
      if (S.review.badgeCard !== bc || bc.generation !== gen || !box.isConnected) return;
      if (!blob) throw new Error('导出失败');
      bc.blob = blob; bc.image = canvas.toDataURL('image/png');
      box.innerHTML = '';
      var img = new Image(); img.src = bc.image; img.alt = '成就纪念卡 · ' + bc.item.title;
      box.appendChild(img);
      document.querySelectorAll('[data-act="bcardexport"],[data-act="bcardsystem"]').forEach(function (b) { b.disabled = false; });
    } catch (e) { if (box.isConnected) box.textContent = '纪念卡生成失败，请关闭后重试。'; }
  }
  async function exportBadgeCard(useSystem) {
    var bc = S.review.badgeCard;
    if (!bc || !bc.blob) return;
    var fname = '成就纪念_' + String((bc.item && bc.item.title) || 'badge').replace(/[^\u4e00-\u9fa5A-Za-z0-9_-]/g, '') + '.png';
    if (useSystem && navigator.share && window.File) {
      try {
        var file = new File([bc.blob], fname, { type: 'image/png' });
        if (!navigator.canShare || navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: bc.item.title });
          return;
        }
      } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    var a = document.createElement('a');
    a.href = URL.createObjectURL(bc.blob);
    a.download = fname;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    toast('已保存纪念卡');
  }
  function renderGoalSheet() {
    var gs = S.review.goalSheet;
    if (!gs || !Goals) return '';
    var rootDb = load(), lt = Goals.collectLifetime(rootDb);
    var cur = Goals.getPinnedChallenge(rootDb, lt);
    var recs = Goals.recommendChallenges(rootDb, lt);
    var exs = Goals.exerciseChoices(rootDb, lt);
    var mode = gs.mode || 'exercise_weight';
    var filteredEx = mode === 'exercise_reps'
      ? exs.filter(function (x) { return x.isBW; })
      : exs.filter(function (x) { return !x.isBW; });
    if (!filteredEx.length) filteredEx = exs;
    var curEx = gs.ex || (filteredEx[0] ? filteredEx[0].name : '');
    var recHtml = recs.length
      ? '<div class="gs-sec"><div class="gs-k">为你推荐的硬核靶子</div><div class="gs-recs">' +
        recs.map(function (c, i) {
          var isCur = cur && cur.id === c.id;
          return '<button type="button" class="gs-rec' + (isCur ? ' on' : '') + '" data-act="goalpick" data-i="' + i + '">' +
            '<div class="gs-rec-top"><span class="gs-rec-t">' + esc(c.title) + '</span><span class="gs-rec-pct num">' + c.pct + '%</span></div>' +
            '<div class="gs-rec-s">' + esc(c.progressText) + '</div></button>';
        }).join('') + '</div></div>'
      : '';
    var modeTabs = [
      ['exercise_weight', '动作重量'],
      ['exercise_reps', '自重次数'],
      ['cardio_monthly', '月有氧']
    ].map(function (m) {
      return '<button type="button" class="gs-mode' + (mode === m[0] ? ' on' : '') + '" data-act="goalmode" data-mode="' + m[0] + '">' + m[1] + '</button>';
    }).join('');
    var exSelect = mode !== 'cardio_monthly'
      ? '<label class="gs-field"><span>动作</span><select data-act="goalex">' +
        filteredEx.map(function (x) {
          var bestTxt = x.best > 0 ? ('（最高 ' + GZ.fmtW(x.best) + (x.isBW ? '次' : 'kg') + '）') : '';
          return '<option value="' + esc(x.name) + '"' + (x.name === curEx ? ' selected' : '') + '>' + esc(x.name + bestTxt) + '</option>';
        }).join('') + '</select></label>'
      : '';
    var unitTxt = mode === 'cardio_monthly' ? '分钟 / 月' : (mode === 'exercise_reps' ? '次 / 组' : 'kg');
    var clearBtn = cur
      ? '<button type="button" class="gs-clear" data-act="goalclear">暂不设定标杆</button>'
      : '';
    return '<div class="mask" data-act="goalclose"><div class="sheet goal-sheet" data-stop="1" role="dialog" aria-modal="true" aria-label="选择挑战标杆">' +
      '<div class="gs-head"><div><div class="gs-title">挑战标杆</div><div class="gs-sub">无期限、只记历史最高纪录，随时可换可取消</div></div>' +
      '<button type="button" class="qm-x" data-act="goalclose" aria-label="关闭">×</button></div>' +
      recHtml +
      '<div class="gs-sec"><div class="gs-k">或自定义一个</div>' +
      '<div class="gs-modes">' + modeTabs + '</div>' +
      exSelect +
      '<label class="gs-field"><span>目标值 (' + unitTxt + ')</span><input id="goalTargetIn" type="number" inputmode="decimal" step="' + (mode === 'exercise_weight' ? '2.5' : '1') + '" min="1" value="' + esc(gs.target || '') + '" data-act="goaltgt" /></label>' +
      '<button type="button" class="gs-submit" data-act="goalcustom">设为我的挑战标杆</button>' +
      clearBtn +
      '</div></div></div>';
  }
  async function paintSharePreview() {
    var sh = S.review.share, box = document.getElementById('shareArtwork'); if (!sh || !box) return;
    sh.image = null; sh.blob = null;
    var generation = (sh.generation || 0) + 1; sh.generation = generation;
    try {
      var kind = sh.kind || 'day';
      var data = shareRecapPayload(sh); if (!data) return;
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      var canvas = document.createElement('canvas');
      await RecapCards.drawRecapCard(canvas, data, Recap.normPage(sh.page), Recap.normTheme(sh.theme || loadShareTheme()));
      var blob = await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/png'); });
      if (S.review.share !== sh || sh.generation !== generation || !box.isConnected) return;
      if (!blob) throw new Error('导出失败');
      sh.blob = blob; sh.image = canvas.toDataURL('image/png');
      var alt = '训练战报 · ' + (data.title || '');
      box.innerHTML = ''; var img = new Image(); img.src = sh.image; img.alt = alt; box.appendChild(img);
      if (!box._swipeBound) {
        box._swipeBound = true;
        var sx = 0, sy = 0;
        box.addEventListener('touchstart', function (ev) { if (ev.touches && ev.touches[0]) { sx = ev.touches[0].clientX; sy = ev.touches[0].clientY; } }, { passive: true });
        box.addEventListener('touchend', function (ev) {
          if (!ev.changedTouches || !ev.changedTouches[0] || !S.review.share) return;
          var dx = ev.changedTouches[0].clientX - sx, dy = ev.changedTouches[0].clientY - sy;
          if (Math.abs(dx) < 36 || Math.abs(dx) < Math.abs(dy)) return;
          var order = Recap.PAGES.map(function (p) { return p.id; });
          var cur = order.indexOf(Recap.normPage(S.review.share.page));
          var nxt = dx < 0 ? Math.min(order.length - 1, cur + 1) : Math.max(0, cur - 1);
          if (nxt !== cur) { S.review.share.page = order[nxt]; render(true); }
        }, { passive: true });
      }
      document.querySelectorAll('[data-act="shareexport"],[data-act="shareexportall"],[data-act="sharesystem"]').forEach(function (b) { b.disabled = false; });
    } catch (e) { if (box.isConnected) box.textContent = '图片生成失败，请关闭后重试。'; }
  }
  function shareFilename(sh, pageId) {
    var kind = sh.kind || 'day';
    var pIdx = pageId === 'body' ? 'P2部位负荷' : pageId === 'cycle' ? 'P3周期走势' : 'P1封面';
    if (kind === 'month') return '训练月报_' + sh.ym + '_' + pIdx + '.png';
    if (kind === 'week') return '训练周报_W' + sh.week + '_' + pIdx + '.png';
    return '训练战报_' + (sh.date || '') + '_' + (sh.day || '') + '_' + pIdx + '.png';
  }
  function downloadBlob(blob, filename) {
    var a = document.createElement('a'), url = URL.createObjectURL(blob);
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }
  function exportShareImage(system) {
    var sh = S.review.share; if (!sh || !sh.blob) { toast('图片正在生成，请稍候'); return; }
    var filename = shareFilename(sh, Recap.normPage(sh.page));
    var file = new File([sh.blob], filename, { type: 'image/png' });
    if (system && navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
      navigator.share({ files: [file], title: '训练战报' }).catch(function (e) { if (e.name !== 'AbortError') toast('系统分享暂不可用，已改为下载图片'); });
      return;
    }
    downloadBlob(sh.blob, filename);
    toast('已下载当前张 PNG；iPhone 也可长按预览图保存');
  }
  async function exportSharePack(system) {
    var sh = S.review.share; if (!sh) return;
    var data = shareRecapPayload(sh); if (!data) return;
    var theme = Recap.normTheme(sh.theme || loadShareTheme());
    try {
      var files = [], blobs = [];
      for (var i = 0; i < Recap.PAGES.length; i++) {
        var pid = Recap.PAGES[i].id;
        var c = document.createElement('canvas');
        await RecapCards.drawRecapCard(c, data, pid, theme);
        var b = await new Promise(function (resolve) { c.toBlob(resolve, 'image/png'); });
        if (!b) throw new Error('生成失败');
        var fn = shareFilename(sh, pid);
        blobs.push({ blob: b, name: fn });
        files.push(new File([b], fn, { type: 'image/png' }));
      }
      if (system && navigator.canShare && navigator.canShare({ files: files }) && navigator.share) {
        var cap = data.captions ? data.captions.concise : '';
        navigator.share({ files: files, title: '训练战报 · ' + (data.title || ''), text: cap }).catch(function (e) {
          if (e.name !== 'AbortError') toast('系统分享暂不可用，请点击保存图片');
        });
        return;
      }
      if (system && files.length && navigator.canShare && navigator.canShare({ files: [files[0]] }) && navigator.share) {
        navigator.share({ files: [files[0]], title: '训练战报 · ' + (data.title || '') }).catch(function () {});
        return;
      }
      blobs.forEach(function (item, idx) {
        setTimeout(function () { downloadBlob(item.blob, item.name); }, idx * 180);
      });
      toast(system ? '已下载全套 3 张 PNG，可直接发小红书' : '已保存全套 3 张 PNG（P1 / P2 / P3）');
    } catch (e) {
      toast('导出失败，请重试');
    }
  }
  function uploadShareAvatar(file) {
    if(!file)return;
    if(!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>10*1024*1024){toast('请选择不超过 10 MB 的 JPG、PNG 或 WebP');return;}
    var reader=new FileReader();reader.onload=function(){var img=new Image();img.onload=function(){
      var c=document.createElement('canvas');c.width=c.height=160;var x=c.getContext('2d'),sz=Math.min(img.width,img.height);x.drawImage(img,(img.width-sz)/2,(img.height-sz)/2,sz,sz,0,0,160,160);
      var db=load(),pp=Share.profile(db.params.shareProfile);pp.avatar=c.toDataURL('image/jpeg',0.8);db.params.shareProfile=pp;save(db);render(true);toast('头像已裁切并保存');
    };img.onerror=function(){toast('图片无法读取');};img.src=reader.result;};reader.readAsDataURL(file);
  }

  // ================= 设置 =================
  function lastBackup() { return Number(localStorage.getItem(BK) || 0); }
  function renderLibDetail(db, name) {
    var item = GZ.libFindIn(db, name), guide = window.GZExerciseGuide.get(name, item);
    var refRec = GZ.recommendWeight(db, name, null, { preferLast: false, baselineMode: 'none', pct: 0.65 });
    var base = GZ.libValue(db.exerciseBaselines, name);
    var weighted = refRec.equip !== '自重' && refRec.equip !== '有氧';
    var backTitle = S.settings.libTab === 'base' ? '我的基线' : '动作库';
    var weight = weighted ? '<div class="list lib-weights">' +
      '<label class="cell"><span class="flex1">我的基线' + (base ? '<small>' + esc(base.lastDate) + '</small>' : '') + '</span>' +
        '<input class="f-in num" inputmode="decimal" data-act="basew" data-name="' + esc(name) + '" value="' + (base ? esc(GZ.fmtW(base.lastWeight)) : '') + '" placeholder="未记录">' +
        '<span class="f-u">' + esc(refRec.unit) + '</span></label>' +
      '<div class="cell"><span class="flex1">1RM 换算参考</span><b class="num">' + esc(refRec.text + ' ' + refRec.unit) + '</b></div></div>' : '';
    return exerciseDetail(name, guide, item && item.part, 'libdetailback', backTitle,
      weight + '<div class="sec-f">' + esc(base ? '个人基线独立于任何训练计划，修改后立即保存；参考值按个人四大项 1RM 换算。' : refRec.note) + '</div>');
  }
  function renderLibrary() {
    var db = load(), st = S.settings;
    if (st.libDetail) return renderLibDetail(db, st.libDetail);
    var tab = st.libTab === 'base' ? 'base' : 'lib';
    var allLibCount = GZ.libUnique(db).length;
    var baseCount = Object.keys((db && db.exerciseBaselines) || {}).length;
    var h = '';
    h += '<div class="lib-back" data-act="libback">‹ 设置</div><div class="pg-title">' + (tab === 'base' ? '我的基线' : '动作库') + '</div>';
    h += seg([
      { html: '动作库 · ' + allLibCount, on: tab === 'lib', data: ' data-v="lib"' },
      { html: '我的基线' + (baseCount ? ' · ' + baseCount : ''), on: tab === 'base', data: ' data-v="base"' }
    ], -1, 'libtab', 'lib-seg');
    if (tab === 'base') {
      if (baseCount >= 5 || st.baseQ) {
        h += '<div class="search lib-search"><span class="search-ic">⌕</span><input class="search-in" data-act="baseq" value="' + esc(st.baseQ || '') + '" placeholder="搜索已记录动作、模式或器械">' +
          (st.baseQ ? '<button type="button" class="search-clr" data-act="baseqclear" aria-label="清除搜索">×</button>' : '') + '</div>';
      }
      h += '<div id="baseList">' + baselineRowsHtml(db, st.baseQ) + '</div>';
      if (baseCount) h += '<div class="sec-f">基线按动作本身记录，不区分训练计划或层级；点击动作可查看图解，修改重量后立即保存。</div>';
      return h;
    }
    var lib = GZ.buildLibrary(db, { catalog: true, pattern: st.pattern, part: st.part, equip: st.equip, q: st.q });
    var hasFilter = !!(st.q || st.pattern || st.part || st.equip);
    h += '<div class="search lib-search"><span class="search-ic">⌕</span><input class="search-in" data-act="libq" value="' + esc(st.q) + '" placeholder="搜索动作、部位或器械">' +
      (st.q ? '<button type="button" class="search-clr" data-act="libqclear" aria-label="清除搜索">×</button>' : '') + '</div>';
    h += chips([{ id: '', k: 'pattern', label: '全部模式', on: !st.pattern }].concat(lib.patterns.map(function (x) { return { id: x.id, k: 'pattern', label: x.label, n: x.n, on: st.pattern === x.id }; })), 'libfilter');
    if (st.pattern && lib.parts.length > 1) {
      h += chips([{ id: '', k: 'part', label: '全部部位', on: !st.part }].concat(lib.parts.map(function (x) { return { id: x.id, k: 'part', label: x.label, n: x.n, on: st.part === x.id }; })), 'libfilter');
    }
    h += chips([{ id: '', k: 'equip', label: '全部器械', on: !st.equip }].concat(lib.equips.map(function (x) { return { id: x.id, k: 'equip', label: x.id, n: x.n, on: st.equip === x.id }; })), 'libfilter');
    h += '<div class="lib-bar"><span id="libCount" class="lib-bar-n">共 ' + lib.list.length + ' 个动作</span>' +
      (hasFilter ? '<button type="button" class="lib-reset" data-act="libreset">重置筛选</button>' : '') + '</div>';
    h += '<div id="libList"><div class="list">' + libRows(lib, { catalog: true }) + '</div></div>';
    return h;
  }
  function maxFields(P) {
    return '<div class="list">' + GZ.LIFT_ORDER.map(function (k) {
      return '<label class="cell"><span class="flex1">' + GZ.LIFTS[k] + ' 1RM</span><input class="f-in num" inputmode="decimal" data-act="param" data-k="oneRM.' +
        k + '" value="' + esc(P.oneRM[k] || '') + '" placeholder="未设置"><span class="f-u">kg</span></label>';
    }).join('') + '</div>';
  }
  function renderSettings() {
    if (S.settings.view === 'lib') return renderLibrary();
    var db = load(), P = db.params, st = S.settings, h = '', curProgId = GZ.progressionOf(db).id, isCurGz = curProgId === 'gzclp', showTM = isCurGz || curProgId === 'w531', tmPct = Math.round((P.tmRatio || 0.9) * 100);
    var inp = function (k, v, unit, extra, ph) { return '<input class="f-in num" inputmode="decimal" data-act="param" data-k="' + k + '" ' + (extra || '') + ' value="' + v + '" placeholder="' + (ph || ' ') + '"><span class="f-u">' + unit + '</span>'; };
    var retTab = (S.settings && S.settings.returnTab) || 'stats';
    var retLabel = retTab === 'train' ? '今天' : (retTab === 'plan' ? '计划' : '趋势');
    h += '<div class="lib-back" data-act="meback">‹ ' + retLabel + '</div><div class="pg-title">我的</div>';
    h += '\u0000base\u0000';
    var cp = window.CompanionView ? CompanionView.pref() : { motion: true, comfort: true };
    h += '<div class="sec-h">训练伙伴</div><div class="list">' +
      '<div class="cell"><span class="flex1">角色动画</span><label class="ios-sw"><input type="checkbox" data-act="compmotion" ' + (cp.motion !== false ? 'checked' : '') + '><i></i></label></div>' +
      '<div class="cell"><span class="flex1">情绪陪伴</span><label class="ios-sw"><input type="checkbox" data-act="compcomfort" ' + (cp.comfort !== false ? 'checked' : '') + '><i></i></label></div></div>' +
      '<div class="sec-f">情绪陪伴只在你主动打开支持时使用。现在没有单独的求助入口，这个开关先记住选择。</div>';
    var pp = Share.profile(P.shareProfile);
    h += '<div class="sec-h" id="shareProfileSec">分享名片</div><div class="list profile-list">' +
      '<div class="cell"><span class="flex1">头像</span><label class="profile-avatar">' + (pp.avatar ? '<img src="' + pp.avatar + '" alt="头像">' : '<span>' + esc(pp.name.slice(0,1) || '我') + '</span>') + '<input type="file" accept="image/png,image/jpeg,image/webp" data-act="profileavatar"></label><span class="btn-small" data-act="profilenoavatar">移除</span></div>' +
      '<div class="cell"><label for="profileName" class="flex1">昵称</label><input id="profileName" class="profile-in" data-act="profiletext" data-k="name" maxlength="18" value="' + esc(pp.name) + '" placeholder="分享时显示的名字"></div>' +
      '<div class="cell col"><span class="flex1" style="margin-bottom:8px">性别</span>' +
      seg(GZ.ONBOARD_GENDER.map(function (g) { return { html: g.label, on: pp.gender === g.id, data: ' data-v="' + g.id + '"' }; }), -1, 'profilegender', 'mode-seg') + '</div>' +
      '<div class="cell"><label for="profileHandle" class="flex1">社媒 ID</label><input id="profileHandle" class="profile-in" data-act="profiletext" data-k="handle" maxlength="24" value="' + esc(pp.handle) + '" placeholder="可选，如 @seven"></div>' +
      '<div class="cell"><label for="profileSignature" class="flex1">个性签名</label><input id="profileSignature" class="profile-in" data-act="profiletext" data-k="signature" maxlength="48" value="' + esc(pp.signature) + '" placeholder="可选，写给坚持训练的自己"></div>' +
      '<div class="cell"><span class="flex1">卡片公开当天体重</span><label class="ios-sw green"><input type="checkbox" data-act="profileweight" ' + (pp.showWeight ? 'checked' : '') + '><i></i></label></div></div>' +
      '<div class="sec-f">昵称、性别、ID、头像、签名会出现在名片相关能力里。体重默认隐藏；不显示训练备注、云仓库或令牌。名片随私人云同步保存。输入后离开字段自动保存。</div>';
    h += '<div class="sec-h">基础数据底座 · 全计划共用</div>' + maxFields(P) + '<div class="list">' +
      '<div class="cell"><span class="flex1">当前体重</span>' + inp('bodyWeight', P.bodyWeight || '', 'kg', '', '可选') + '</div>' +
      '<div class="cell"><span class="flex1">取整档位</span>' + inp('rounding', P.rounding, 'kg') + '</div>' +
      '<div class="cell"><span class="flex1">杠铃杆重</span>' + inp('barWeight', P.barWeight, 'kg') + '</div></div>' +
      '<div class="sec-f">四大项 1RM、体重、器材参数与我的基线属于个人基础数据，独立于任何训练计划，切换计划保持不变。</div>' +
      '<div class="list"><div class="cell tap" data-act="openbase"><span class="flex1">我的基线</span><span class="val">' + baselineCountText(db) + '</span><span class="chev">›</span></div></div>';
    h += '\u0000adv\u0000';
    if (showTM || isCurGz) {
      h += '<div class="sec-h">当前计划参数</div><div class="list">' +
        (showTM ? '<div class="cell"><span class="flex1">TM 比例</span>' + inp('tmRatio', tmPct, '%', 'data-pct="1"') + '</div>' : '') +
        (isCurGz && P.steps ? GZ.STEP_KEYS.map(function (s) { return '<div class="cell"><span class="flex1">' + s.label + '</span>' + inp('steps.' + s.key, P.steps[s.key], 'kg') + '</div>'; }).join('') : '') +
        (isCurGz ? '<div class="cell"><span class="flex1">T3 加重阈值</span>' + inp('t3Threshold', P.t3Threshold, '次') + '</div>' : '') +
        '</div>';
    }
    if (isCurGz) {
      h += '<div class="sec-h">进阶规则</div>' +
        '<div class="list"><div class="cell"><span class="flex1">按末组次数自适应多档加重</span><label class="ios-sw green"><input type="checkbox" data-act="adaptsw" ' + (P.adaptive === true ? 'checked' : '') + '><i></i></label></div></div>' +
        '<div class="sec-f">' + GZ.ruleModeNote(P) + '</div>';
    } else {
      var pRules = GZ.progressionRules(curProgId, P.__rounds, GZ.activeProgram(db));
      h += '<div class="sec-h">当前计划进阶</div><div class="list"><div class="cell"><span class="flex1">策略</span><span class="val">' + esc(pRules.name) + '</span></div></div>' +
        '<div class="sec-f">' + esc(pRules.summary) + '</div>';
    }
    h += '\u0000act\u0000';
    h += '<div class="sec-h">动作</div><div class="list"><div class="cell tap" data-act="openlib"><span class="flex1">动作库</span><span class="val">' + GZ.libUnique(db).length + ' 个</span><span class="chev">›</span></div></div>';
    h += '\u0000sync\u0000';
    var sc = Sync.cfg();
    h += '<div class="sec-h" id="syncSec">云同步</div>';
    if (Sync.on()) {
      var stTxt = sc.state === 'syncing' ? '同步中…' : sc.state === 'err' ? '<span class="red">同步失败</span>' : '<span class="green">✓ 已同步</span> · ' + ago(sc.lastAt);
      h += '<div class="list"><div class="cell"><span class="flex1">状态</span><span class="val">' + stTxt + '</span></div>' +
        (sc.state === 'err' ? '<div class="cell"><span class="flex1 sync-err">' + esc(sc.lastErr) + (sc.lastAt ? '（上次成功 ' + ago(sc.lastAt) + '）' : '') + '</span></div>' : '') +
        '<div class="cell"><span class="flex1">私有仓库</span><span class="val">' + esc(sc.owner + '/' + sc.repo) + '</span></div>' +
        '<div class="cell tap" data-act="syncnow"><span class="flex1 accent">立即同步</span><span class="chev">›</span></div>' +
        '<div class="cell tap" data-act="synctoken"><span class="flex1 accent">更换令牌</span><span class="chev">' + (st.tok ? '⌃' : '›') + '</span></div>' +
        (st.tok ? '<div class="cell"><input class="f-v sync-in" id="syncToken2" type="password" autocomplete="off" placeholder="粘贴新的令牌 github_pat_…"><span class="btn-small" data-act="synctokdo">保存</span></div>' : '') +
        '<div class="cell tap" data-act="syncoff"><span class="flex1 red">断开云同步</span></div></div>' +
        '<div class="sec-f">打开网页、完成训练、修改设置后会自动同步；在多台设备上用，训练记录会自动合并。断开后本机数据保留。</div>';
    } else {
      h += '<div class="list">' +
        '<div class="cell"><span class="f-l sync-l">GitHub 用户名</span><input class="f-v sync-in" id="syncOwner" autocomplete="off" autocapitalize="off" value="' + esc((sc && sc.owner) || 'seven-pro-7') + '"></div>' +
        '<div class="cell"><span class="f-l sync-l">私有仓库</span><input class="f-v sync-in" id="syncRepo" autocomplete="off" autocapitalize="off" value="' + esc((sc && sc.repo) || 'seven-training-data') + '"></div>' +
        '<div class="cell"><span class="f-l sync-l">令牌</span><input class="f-v sync-in" id="syncToken" type="password" autocomplete="off" placeholder="github_pat_…"></div></div>' +
        '<button class="btn-primary add-btn" data-act="syncconnect">' + (st.connecting ? '连接中…' : '连接并同步') + '</button>' +
        '<div class="sec-f">数据存在你自己的 GitHub 私有仓库里。令牌只保存在这台设备上，只需要「这一个仓库的 Contents 读写」权限，不会进入备份文件。</div>';
    }
    h += '\u0000data\u0000';
    var bk = lastBackup(), stale = !bk || Date.now() - bk > 7 * 86400000;
    h += '<div class="sec-h">数据</div><div class="list">' +
      '<div class="cell tap" data-act="export"><span class="flex1 accent">导出备份文件</span><span class="val ' + (stale ? 'amber' : '') + '">' + GZ.backupLabel(bk) + '</span></div>' +
      '<div class="cell tap" data-act="copyjson"><span class="flex1 accent">复制备份文本</span><span class="chev">›</span></div>' +
      '<label class="cell tap"><span class="flex1 accent">从文件恢复</span><span class="chev">›</span><input type="file" accept=".json,application/json" data-act="impfile" style="display:none"></label>' +
      '<div class="cell tap" data-act="imp"><span class="flex1 accent">粘贴文本恢复</span><span class="chev">' + (st.imp ? '⌃' : '›') + '</span></div>' +
      (st.imp ? '<div class="cell"><div class="flex1"><textarea class="imp" id="impText" placeholder="粘贴导出的 JSON"></textarea><span class="btn-small rust" style="margin-top:8px" data-act="doImp">确认恢复（覆盖当前数据）</span></div></div>' : '') +
      '</div><div class="sec-f">共 ' + db.records.length + ' 条训练记录。' + (Sync.on() ? '已开启云同步；仍建议每周导出一次存到 iCloud「文件」，作为第二重备份。' : '数据只存在这台设备的浏览器里，建议开启云同步，或每周导出一次存到 iCloud「文件」。') + '</div>';
    h += observationSummary(db) + '\u0000danger\u0000';
    h += '<div class="list" style="margin-top:20px"><div class="cell tap" data-act="clear"><span class="flex1 red">清空训练记录</span></div></div>' +
      '<div class="sec-f">底座参数修改后立即保存；各计划历史记录与已开始槽位各自独立</div>';
    // 重新排列：常用在上，高级参数折叠
    var parts = {}, cur0 = 'base';
    h.split('\u0000').forEach(function (x, i) { if (i % 2 === 1) cur0 = x; else parts[cur0] = (parts[cur0] || '') + x; });
    var advHead = '<div class="list adv-head"><div class="cell tap" data-act="advtoggle"><span class="flex1">高级设置</span><span class="val">' + (isCurGz ? 'TM 比例 · 加重步幅 · 判定规则' : (showTM ? 'TM 比例 · 进阶策略' : '进阶策略')) + '</span><span class="chev">' + (st.adv ? '⌃' : '›') + '</span></div></div>';
    return (parts.base || '') + (parts.sync || '') + (parts.act || '') + (parts.data || '') + advHead + (st.adv ? '<div class="adv-body">' + (parts.adv || '') + '</div>' : '') + (parts.danger || '');
  }
  function setPath(o, p, v) { var ks = p.split('.'); for (var i = 0; i < ks.length - 1; i++) o = o[ks[i]]; o[ks[ks.length - 1]] = v; }
  function mutate(fn, tip) { var db = load(); fn(db); save(db); if (tip !== false) toast(tip || '已更新，数据已重算'); return true; }
  function markBackup() { localStorage.setItem(BK, String(Date.now())); }
  function exportFile() {
    var txt = JSON.stringify(load()), name = '训练备份_' + GZ.today() + '.json';
    var blob = new Blob([txt], { type: 'application/json' });
    try {
      var file = new File([blob], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: name }).then(function () { markBackup(); render(true); toast('已导出'); }, function () {});
        return;
      }
    } catch (e) {}
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    markBackup(); render(true); toast('已下载备份文件');
  }
  function importText(txt) {
    try {
      var inc = JSON.parse(txt);
      if (!GZ.usableDb(inc) || !inc.days.length || !Array.isArray(inc.records) ||
          inc.days.some(function (d) { return !d || !d.id || !Array.isArray(d.slots) || !d.slots.length; })) throw new Error('invalid');
      var db = GZ.replaceDb(load(), inc);
      if (!save(db)) { toast('恢复失败，请检查本机存储'); return; }
      try { localStorage.removeItem(observationKey); } catch (_) {}
      var resume = recoveryNeeded && restoredOpen && restoredOpen.programId === GZ.activePid(db);
      recoveryNeeded = choosingFirst = false;
      S.settings.imp = false; S.edit = null;
      S.tab = 'train';
      if (resume) tryRestoreOpen();
      else resetTrain();
      toast('恢复成功'); render(true);
    }
    catch (e) { toast('文件内容不正确'); }
  }
  function settingsAct(act, ds, el) {
    var st = S.settings, si = Number(ds.si);
    var slotMut = function (fn) { return mutate(function (db) { fn(db.days[st.d].slots[si], db); }); };
    switch (act) {
      case 'profiletext':
        return mutate(function(db) { var pp = Share.profile(db.params.shareProfile); pp[ds.k] = el.value; db.params.shareProfile = Share.profile(pp); }, '分享名片已保存');
      case 'profilegender':
        return mutate(function (db) { var pp = Share.profile(db.params.shareProfile); pp.gender = ds.v; db.params.shareProfile = Share.profile(pp); }, '性别已保存');
      case 'profileweight': return mutate(function(db) { var pp=Share.profile(db.params.shareProfile); pp.showWeight=el.checked; db.params.shareProfile=pp; }, el.checked ? '卡片会显示已记录的当天体重' : '卡片不再公开体重');
      case 'profilenoavatar': return mutate(function(db) { var pp=Share.profile(db.params.shareProfile); pp.avatar=''; db.params.shareProfile=pp; }, '头像已移除');
      case 'profileavatar':
        uploadShareAvatar(el.files && el.files[0]); return false;
      case 'param':
        var v = parseFloat(el.value); if (isNaN(v) || v < 0) return true; if (ds.pct) v = v / 100;
        if (!isFinite(v) || (/^(oneRM\.|barWeight$|rounding$)/.test(ds.k) && v <= 0)) { toast('请填写有效重量'); return true; }
        if (maxSettings) {
          var base = load();
          setPath(base.params, ds.k, v);
          if (!save(base)) toast('未能保存，请重试');
          return false;
        }
        mutate(function (db) { setPath(db.params, ds.k, v); });
        if (/^(oneRM\.|tmRatio$|rounding$|barWeight$)/.test(ds.k || '')) syncParamChangeToOpenDraft();
        return true;
      case 'adaptsw': return mutate(function (db) { db.params.adaptive = el.checked; }, el.checked ? '已开启：按末组次数自适应加重' : '已关闭：固定步幅加重');
      case 'openlib': st.view = 'lib'; st.libTab = 'lib'; st.q = ''; st.libDetail = ''; render(); return false;
      case 'openbase': st.view = 'lib'; st.libTab = 'base'; st.baseQ = ''; st.libDetail = ''; render(); return false;
      case 'libtab': st.libTab = ds.v === 'base' ? 'base' : 'lib'; st.libDetail = ''; return true;
      case 'libdetail': st.libDetail = ds.name; return true;
      case 'libdetailback': st.libDetail = ''; return true;
      case 'basew':
        var bv = parseFloat(el.value);
        if (!(bv > 0)) { toast('重量需要大于 0'); return true; }
        var berr = null;
        mutate(function (db) {
          var r = GZ.setBaseline(db, ds.name, bv, { source: 'manual' });
          if (r && r.error) berr = r.error;
        }, false);
        if (berr) { toast(berr); return true; }
        toast('基线已更新');
        return true;
      case 'libback': st.view = ''; st.libDetail = ''; render(); return false;
      case 'meback': S.tab = (S.settings && S.settings.returnTab) || 'stats'; render(); return false;
      case 'compmotion': if (window.CompanionView) CompanionView.setMotion(!!el.checked); return false;
      case 'compcomfort': if (window.CompanionView) CompanionView.setComfort(!!el.checked); return false;
      case 'libfilter':
        if (ds.k === 'pattern') {
          st.pattern = ds.v;
          if (ds.v && st.part && GZ.patternOfPart(st.part).id !== ds.v) st.part = '';
          if (!ds.v) st.part = '';
        } else st[ds.k] = ds.v;
        return true;
      case 'libreset':
        st.q = ''; st.pattern = ''; st.part = ''; st.equip = '';
        return true;
      case 'libqclear':
        st.q = '';
        return true;
      case 'libq':
        st.q = el.value;
        var libRes = GZ.buildLibrary(load(), { catalog: true, pattern: st.pattern, part: st.part, equip: st.equip, q: st.q });
        var ll = document.getElementById('libList'); if (ll) ll.innerHTML = '<div class="list">' + libRows(libRes, { catalog: true }) + '</div>';
        var lc = document.getElementById('libCount'); if (lc) lc.textContent = '共 ' + libRes.list.length + ' 个动作';
        return false;
      case 'baseqclear':
        st.baseQ = '';
        return true;
      case 'baseq':
        st.baseQ = el.value;
        var bl = document.getElementById('baseList'); if (bl) bl.innerHTML = baselineRowsHtml(load(), st.baseQ);
        return false;
      case 'libdel':
        confirmBox('删除「' + ds.name + '」？', '已经练过的记录会保留；正在使用它的训练位置仍按原名显示。', function () { var dbd = load(); GZ.removeCustomEx(dbd, ds.name); save(dbd); render(true); });
        return false;
      case 'advtoggle': st.adv = !st.adv; return true;
      case 'export': exportFile(); return false;
      case 'syncconnect':
        if (st.connecting) return false;
        var ow = (document.getElementById('syncOwner').value || '').trim(), rp2 = (document.getElementById('syncRepo').value || '').trim(), tk = (document.getElementById('syncToken').value || '').trim();
        if (!ow || !rp2) { toast('请填写用户名和仓库名'); return false; }
        if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(tk)) { toast('令牌格式不对：应以 github_pat_ 开头，请整串复制一次'); return false; }
        st.connecting = true; render(true);
        Sync.connect(ow, rp2, tk).then(function (err) { st.connecting = false; if (err) { Sync.disconnect(); toast(err); } else toast('云同步已开启'); render(true); });
        return false;
      case 'syncnow': Sync.run(true); return false;
      case 'synctoken': st.tok = !st.tok; return true;
      case 'synctokdo':
        var nt = (document.getElementById('syncToken2').value || '').trim();
        if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(nt)) { toast('令牌格式不对'); return false; }
        var cc = Sync.cfg(); Sync.connect(cc.owner, cc.repo, nt).then(function (err) { if (err) { var c0 = cc; localStorage.setItem(SYNC_KEY, JSON.stringify(c0)); toast(err); } else { st.tok = false; toast('令牌已更换'); } render(true); });
        return false;
      case 'syncoff': confirmBox('断开云同步？', '本机数据保留，云端仓库里的数据也不会删除。之后可以随时重新连接。', function () { Sync.disconnect(); render(true); toast('已断开'); }); return false;
      case 'copyjson': copyText(JSON.stringify(load()), '已复制，粘贴到文件传输助手保存'); markBackup(); setTimeout(function () { render(true); }, 50); return false;
      case 'impfile':
        var f = el.files && el.files[0]; if (!f) return false;
        var rd = new FileReader(); rd.onload = function () { confirmBox('从文件恢复？', '当前设备上的数据会被备份文件覆盖。', function () { importText(rd.result); }); }; rd.readAsText(f); el.value = ''; return false;
      case 'imp': st.imp = !st.imp; return true;
      case 'doImp': importText(document.getElementById('impText').value); return false;
      case 'clear': confirmBox('清空全部训练记录？', '参数与动作配置保留，记录无法恢复。', function () { mutate(function (db) { GZ.clearRecords(db); }, '已清空'); S.edit = null; S.train.draft = null; S.train.day = null; S.train.recordId = null; S.train.bw = ''; S.train.note = ''; clearTrainDays(); clearOpenChrome(); persistOpen(); render(true); }); return false;
    }
  }

  // ================= 框架 =================
  var RENDER = { train: renderTrain, plan: renderPlan, stats: renderData, tools: renderTools, settings: renderSettings };
  var ACT = { train: trainAct, plan: planAct, stats: dataAct, tools: toolsAct, settings: settingsAct };
  var PGCLS = { train: 'pg-train', plan: 'pg-plan', stats: 'pg-stats pg-review', tools: 'pg-tools pg-plan', settings: 'pg-settings' };
  /** 同时只留一层弹层。切 Tab、打开另一张卡之前清掉训练结算、详情、趋势、徽章墙和分享。 */
  function closeSheets() {
    if (S.train && S.train._celTimer) { clearTimeout(S.train._celTimer); S.train._celTimer = null; }
    S.train.result = null;
    S.train.celebrate = null;
    if (S.plan) { S.plan.detail = null; S.plan.slot = null; S.plan.guide = null; }
    S.stats.ex = null;
    S.review.wall = false;
    S.review.share = null;
    S.review.badgeCard = null;
    S.review.goalSheet = null;
    S.review.periodSheet = null;
    S.review.returnTo = null;
  }
  function motionReduce() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  function haptic(pattern) {
    try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) {}
  }
  var _segPillCache = {}, _progressCache = {}, _collapseSeen = {}, _lastLogScreen = '', _finishCountedFor = '', _numCache = {}, _listProgressPrev = 0, _planMatrixPresent = false, _planVisitSeq = 0, _lastPlanWaveSig = '';
  function motionKey(el, salt) {
    var path = [], node = el;
    while (node && node !== document.body && path.length < 5) {
      var idx = 0, sib = node;
      while ((sib = sib.previousElementSibling)) idx++;
      path.unshift(node.tagName + ':' + (node.className && typeof node.className === 'string' ? node.className.split(' ')[0] : '') + ':' + idx);
      node = node.parentElement;
    }
    return (salt || '') + '|' + path.join('>');
  }
  function stripMotionActs(root) {
    root.querySelectorAll('[data-act]').forEach(function (el) { el.removeAttribute('data-act'); });
    root.querySelectorAll('[id]').forEach(function (el) { el.removeAttribute('id'); });
  }
  function spawnDetailGhost() {
    var screen = document.querySelector('.set-screen');
    if (!screen) return;
    var g = screen.cloneNode(true);
    g.className = 'qm-detail-ghost' + (motionReduce() ? ' is-reduce' : '');
    stripMotionActs(g);
    g.setAttribute('aria-hidden', 'true');
    var app = document.querySelector('.app');
    if (app) app.appendChild(g);
    setTimeout(function () { if (g.parentNode) g.remove(); }, motionReduce() ? 180 : 260);
  }
  function spawnLayerGhost() {
    var layer = document.querySelector('.qm-layer.mask');
    if (!layer) return;
    var reduce = motionReduce();
    var app = document.querySelector('.app');
    if (!app) return;
    var mask = document.createElement('div');
    mask.className = 'qm-mask-ghost';
    app.appendChild(mask);
    var sheet = layer.querySelector('.action-sheet, .qm-miss');
    var g = null;
    if (sheet) {
      g = sheet.cloneNode(true);
      var miss = sheet.classList.contains('qm-miss');
      g.className = (miss ? 'qm-miss-ghost' : 'qm-sheet-ghost') + (reduce ? ' is-reduce' : '');
      stripMotionActs(g);
      g.setAttribute('aria-hidden', 'true');
      if (!reduce && !miss && S.train && S.train._sheetDrag) g.style.transform = S.train._sheetDrag;
      app.appendChild(g);
    }
    if (S.train) S.train._sheetDrag = '';
    requestAnimationFrame(function () {
      mask.classList.add('is-leaving');
      if (g) {
        g.style.transition = '';
        g.classList.add('is-leaving');
        if (!g.classList.contains('qm-miss-ghost')) g.style.transform = '';
      }
    });
    setTimeout(function () {
      if (mask.parentNode) mask.remove();
      if (g && g.parentNode) g.remove();
    }, reduce ? 180 : 280);
  }
  function spawnSubpageGhost(nextHtml) {
    var old = document.querySelector('#body .subpage, #body .set-screen');
    if (!old) return false;
    if (nextHtml && nextHtml.indexOf('subpage') >= 0 && nextHtml.indexOf(old.className.split(' ')[0]) >= 0) return false;
    if (nextHtml && old.classList.contains('set-screen') && nextHtml.indexOf('set-screen') >= 0) return false;
    var g = old.cloneNode(true);
    g.className = 'qm-subpage-ghost' + (motionReduce() ? ' is-reduce' : '');
    stripMotionActs(g);
    g.setAttribute('aria-hidden', 'true');
    var app = document.querySelector('.app');
    if (!app) return false;
    app.appendChild(g);
    setTimeout(function () { if (g.parentNode) g.remove(); }, motionReduce() ? 180 : 260);
    return true;
  }
  function spawnSheetGhost(nextHtml) {
    var oldSheet = document.querySelector('#body .sheet.share-sheet, #body .mask > .sheet');
    if (!oldSheet) return false;
    if (nextHtml && nextHtml.indexOf('share-sheet') >= 0 && oldSheet.classList.contains('share-sheet')) return false;
    if (nextHtml && nextHtml.indexOf('class="sheet"') >= 0 && !oldSheet.classList.contains('share-sheet')) return false;
    var layer = oldSheet.closest('.mask') || oldSheet.parentElement;
    var app = document.querySelector('.app');
    if (!app || !layer) return false;
    var reduce = motionReduce();
    var mask = document.createElement('div');
    mask.className = 'qm-mask-ghost';
    app.appendChild(mask);
    var g = oldSheet.cloneNode(true);
    g.className = 'qm-sheet-ghost';
    g.style.animation = 'none';
    stripMotionActs(g);
    g.setAttribute('aria-hidden', 'true');
    app.appendChild(g);
    requestAnimationFrame(function () {
      mask.classList.add('is-leaving');
      g.classList.add('is-leaving');
    });
    setTimeout(function () {
      if (mask.parentNode) mask.remove();
      if (g.parentNode) g.remove();
    }, reduce ? 180 : 280);
    return true;
  }
  function paintLitFeedback() {
    if (!S.train) return;
    if (!S.train._litPrev) S.train._litPrev = {};
    var prevMap = S.train._litPrev, reduce = motionReduce();
    var unlit = S.train._unlit;
    S.train._unlit = null;
    document.querySelectorAll('.qm-item').forEach(function (item) {
      var slot = item.getAttribute('data-slot') || '';
      if (!slot) return;
      var nodes = item.querySelectorAll('.qm-set');
      var total = nodes.length, done = item.querySelectorAll('.qm-set.done').length;
      if (!total) {
        total = Number(item.getAttribute('data-sets')) || 0;
        done = Number(item.getAttribute('data-done')) || 0;
      } else if (!reduce && prevMap[slot] != null && done > prevMap[slot]) {
        var deltaLit = done - prevMap[slot];
        nodes.forEach(function (node, i) {
          if (i >= prevMap[slot] && i < done) { node.classList.add('is-just-lit'); node.style.setProperty('--lit-delay', ((i - prevMap[slot]) * 55) + 'ms'); }
        });
        item.classList.add('is-set-lit');
        var trainBox = item.querySelector('.qm-train');
        if (trainBox) {
          var badge = document.createElement('span');
          badge.className = 'qm-lit-badge';
          badge.setAttribute('aria-hidden', 'true');
          badge.textContent = '✓ +' + deltaLit + ' 组';
          trainBox.appendChild(badge);
          badge.addEventListener('animationend', function () { if (badge.parentNode) badge.remove(); });
          setTimeout(function () { if (badge.parentNode) badge.remove(); }, 950);
        }
      } else if (!reduce && unlit && unlit.slot === slot) {
        nodes.forEach(function (node, i) {
          if (i >= unlit.from && i <= unlit.to) node.classList.add('is-just-unlit');
        });
      }
      if (total && done >= total && prevMap[slot] != null && prevMap[slot] < total && !reduce) item.classList.add('is-just-done');
      if (total) prevMap[slot] = done;
    });
    var path = document.querySelector('.set-path');
    if (path) {
      var slotKey = (S.train.log && S.train.log.slot) || '';
      var key = 'detail:' + slotKey;
      var dots = path.querySelectorAll('.sp');
      var dDone = path.querySelectorAll('.sp.done').length;
      if (!reduce && prevMap[key] != null && dDone > prevMap[key]) {
        dots.forEach(function (sp, i) {
          if (i >= prevMap[key] && i < dDone) { sp.classList.add('is-just-lit'); sp.style.setProperty('--lit-delay', ((i - prevMap[key]) * 55) + 'ms'); }
        });
        path.classList.add('is-set-lit');
        var capEl = document.querySelector('.set-screen .path-cap');
        if (capEl) capEl.classList.add('is-bump');
      } else if (!reduce && unlit && unlit.slot === slotKey) {
        dots.forEach(function (sp, i) {
          if (i >= unlit.from && i <= unlit.to) sp.classList.add('is-just-unlit');
        });
      }
      prevMap[key] = dDone;
    }
    var list = document.querySelector('.qm-list');
    if (list) {
      var items = list.querySelectorAll('.qm-item');
      var doneItems = 0;
      items.forEach(function (item) {
        var sets = item.querySelectorAll('.qm-set');
        if (sets.length && item.querySelectorAll('.qm-set.done').length >= sets.length) doneItems++;
        else if (item.querySelector('.ex-done')) doneItems++;
      });
      var h = items.length > 1 ? Math.max(0, (list.clientHeight - 52) * (doneItems / items.length)) : 0;
      if (reduce) {
        list.style.setProperty('--list-progress', h + 'px');
      } else {
        list.style.setProperty('--list-progress', Math.min(_listProgressPrev, Math.max(h, 0)) + 'px');
        void list.offsetHeight;
        requestAnimationFrame(function () { if (list.isConnected) list.style.setProperty('--list-progress', h + 'px'); });
      }
      _listProgressPrev = h;
    }
    var screenEl = document.querySelector('.set-screen');
    if (screenEl && S.train.log) {
      var sig = (S.train.log.slot || '') + ':' + (S.train.log.screen || 'work');
      if (_lastLogScreen && _lastLogScreen !== sig && !reduce) screenEl.classList.add('is-screen-in');
      _lastLogScreen = sig;
    }
  }
  function kickGlobalMotion() {
    var reduce = motionReduce();
    var tb = document.getElementById('tabbar');
    if (tb) {
      var on = tb.querySelector('.tb-item.on');
      var pill = tb.querySelector('.tab-pill');
      if (on && on.offsetWidth > 0) {
        if (!pill) { pill = document.createElement('span'); pill.className = 'tab-pill'; pill.setAttribute('aria-hidden', 'true'); tb.insertBefore(pill, tb.firstChild); }
        tb.classList.add('has-pill');
        pill.style.left = on.offsetLeft + 'px';
        pill.style.top = on.offsetTop + 'px';
        pill.style.width = on.offsetWidth + 'px';
        pill.style.height = on.offsetHeight + 'px';
        pill.style.opacity = '1';
      } else if (!on && pill) pill.style.opacity = '0';
    }
    document.querySelectorAll('.seg, .tabs').forEach(function (seg, segIdx) {
      var onEl = seg.querySelector('.seg-i.on, .tab.on');
      if (!onEl) return;
      var pill2 = seg.querySelector('.seg-pill');
      if (!pill2) { pill2 = document.createElement('span'); pill2.className = 'seg-pill'; pill2.setAttribute('aria-hidden', 'true'); seg.insertBefore(pill2, seg.firstChild); }
      seg.classList.add('has-pill');
      var sr = seg.getBoundingClientRect(), or_ = onEl.getBoundingClientRect();
      if (!sr.width) return;
      var key = motionKey(seg, 'seg' + segIdx);
      var prev = _segPillCache[key];
      var left = or_.left - sr.left, top = or_.top - sr.top;
      pill2.style.top = top + 'px';
      pill2.style.height = or_.height + 'px';
      if (prev && !reduce && (prev.left !== left || prev.width !== or_.width)) {
        pill2.style.left = prev.left + 'px';
        pill2.style.width = prev.width + 'px';
        void pill2.offsetWidth;
      }
      pill2.style.left = left + 'px';
      pill2.style.width = or_.width + 'px';
      _segPillCache[key] = { left: left, width: or_.width };
    });
    document.querySelectorAll('.bar-in, .kin, .wall-bar > span').forEach(function (bar, i) {
      var target = bar.style.width || '';
      if (!target || target.indexOf('%') < 0) return;
      var key = motionKey(bar, 'bar' + i);
      var prevW = _progressCache[key];
      _progressCache[key] = target;
      if (reduce || prevW === target) return;
      bar.style.width = prevW || '0%';
      void bar.offsetWidth;
      requestAnimationFrame(function () { if (bar.isConnected) bar.style.width = target; });
    });
    var seen = {};
    document.querySelectorAll('.recap-logs, .log-body, .adv-body').forEach(function (el) {
      var key = motionKey(el, 'collapse');
      seen[key] = 1;
      if (_collapseSeen[key] || reduce) return;
      var h0 = el.scrollHeight;
      if (h0 < 8) return;
      el.style.height = '0px';
      el.style.overflow = 'hidden';
      void el.offsetHeight;
      el.style.transition = 'height 260ms cubic-bezier(0.2, 0, 0, 1)';
      el.style.height = h0 + 'px';
      setTimeout(function () { if (el.isConnected) { el.style.height = ''; el.style.overflow = ''; el.style.transition = ''; } }, 280);
    });
    _collapseSeen = seen;
    var mat = document.querySelector('.plan-matrix');
    if (mat) {
      if (!_planMatrixPresent) { _planMatrixPresent = true; _planVisitSeq++; }
      var waveSig = _planVisitSeq + '|' + (mat.getAttribute('data-plan-grid') || '');
      if (waveSig !== _lastPlanWaveSig) {
        _lastPlanWaveSig = waveSig;
        if (!reduce) {
          var doneCells = mat.querySelectorAll('.gcell.done');
          var maxDiag = 1;
          doneCells.forEach(function (cell) {
            var r = Number(cell.getAttribute('data-r')) || 0;
            var c = Number(cell.getAttribute('data-c')) || 0;
            var d = r * 0.9 + c;
            if (d > maxDiag) maxDiag = d;
          });
          var step = Math.min(72, Math.max(42, Math.round(620 / Math.max(1, maxDiag))));
          doneCells.forEach(function (cell) {
            var r = Number(cell.getAttribute('data-r')) || 0;
            var c = Number(cell.getAttribute('data-c')) || 0;
            var delay = Math.round(50 + (r * 0.9 + c) * step);
            cell.style.setProperty('--wave-delay', delay + 'ms');
            cell.classList.add('is-wave-lit');
          });
        }
      }
    } else {
      _planMatrixPresent = false;
    }
    document.querySelectorAll('.finish-row').forEach(function (row, i) {
      row.style.setProperty('--row-delay', Math.min(i * 35, 180) + 'ms');
    });
    var volEl = document.querySelector('.finish-vol .num');
    if (volEl) {
      var raw = String(volEl.textContent || '').replace(/[^0-9]/g, '');
      var targetN = Number(raw);
      if (targetN > 0 && _finishCountedFor !== raw) {
        _finishCountedFor = raw;
        if (!reduce && typeof requestAnimationFrame !== 'undefined') {
          var startedAt = null;
          var stepFn = function (ts) {
            if (!volEl.isConnected) return;
            if (!startedAt) startedAt = ts;
            var p = Math.min(1, (ts - startedAt) / 480);
            var eased = 1 - Math.pow(1 - p, 3);
            volEl.textContent = kgComma(Math.round(targetN * eased));
            if (p < 1) requestAnimationFrame(stepFn);
          };
          requestAnimationFrame(stepFn);
        }
      }
    }
    document.querySelectorAll('.qm-goal strong, .set-screen .big-kg').forEach(function (el) {
      var key = motionKey(el, 'num');
      var val = String(el.textContent || '').trim();
      if (_numCache[key] != null && _numCache[key] !== val && !reduce) el.classList.add('is-bump');
      _numCache[key] = val;
    });
  }
  function paintLoggedLine() {
    if (!S.train) return;
    if (!S.train._dotScale) S.train._dotScale = {};
    var reduce = motionReduce();
    document.querySelectorAll('.qm-sets').forEach(function (sets) {
      var item = sets.closest('.qm-item');
      if (!item) return;
      var slot = item.getAttribute('data-slot') || '';
      var n = sets.querySelectorAll('.qm-set').length;
      var done = sets.querySelectorAll('.qm-set.done').length;
      var scale = (n <= 1 || done <= 1) ? 0 : (done - 1) / (n - 1);
      var prev = S.train._dotScale[slot];
      S.train._dotScale[slot] = scale;
      if (reduce || prev == null || prev === scale) {
        sets.style.setProperty('--logged', String(scale));
        return;
      }
      sets.style.setProperty('--logged', String(prev));
      void sets.offsetWidth;
      sets.style.setProperty('--logged', String(scale));
    });
  }
  function kickMotion() {
    if (!S.train || S.tab !== 'train') return;
    var reduce = motionReduce();
    var openItem = document.querySelector('.qm-item.is-open.is-from');
    if (openItem) {
      requestAnimationFrame(function () {
        requestAnimationFrame(function () { if (openItem.isConnected) openItem.classList.remove('is-from'); });
      });
    }
    kickMotion._n = (kickMotion._n || 0) + 1;
    var token = kickMotion._n;
    var collapsing = document.querySelector('.qm-item.is-collapsing');
    if (collapsing) {
      var body = collapsing.querySelector('.qm-body');
      if (reduce) {
        if (body) body.remove();
        collapsing.classList.remove('is-collapsing');
      } else {
        void collapsing.offsetHeight;
        requestAnimationFrame(function () {
          if (!collapsing.isConnected) return;
          collapsing.classList.add('is-collapse-go');
        });
        setTimeout(function () {
          if (token !== kickMotion._n || !collapsing.isConnected) return;
          if (body && body.parentNode) body.remove();
          collapsing.classList.remove('is-collapsing');
          collapsing.classList.remove('is-collapse-go');
        }, 260);
      }
    }
    var restRow = document.querySelector('.qm-result.qm-rest-arm');
    if (restRow) requestAnimationFrame(function () { restRow.classList.add('is-resting'); });
    document.querySelectorAll('.qm-actual-slot.qm-arm').forEach(function (slot) {
      if (reduce) slot.classList.add('is-on');
      else requestAnimationFrame(function () { requestAnimationFrame(function () { if (slot.isConnected) slot.classList.add('is-on'); }); });
    });
    document.querySelectorAll('.qm-actual-slot.is-closing').forEach(function (slot) {
      requestAnimationFrame(function () { if (slot.isConnected) slot.classList.remove('is-on'); });
      setTimeout(function () { if (slot.parentNode) slot.remove(); }, reduce ? 20 : 240);
    });
    document.querySelectorAll('.qm-layer.qm-arm').forEach(function (layer) {
      var panel = layer.querySelector('.action-sheet, .qm-miss');
      var go = function () {
        layer.classList.add('is-on');
        if (panel) panel.classList.add('is-on');
      };
      if (reduce) go();
      else requestAnimationFrame(go);
    });
    paintLoggedLine();
    paintLitFeedback();
  }
  kickMotion._n = 0;
  var SHARE_ACT = { shareopen: 1, shareclose: 1, sharepage: 1, sharestyle: 1, sharekind: 1, sharetheme: 1, funswap: 1, funagain: 1, badgeswap: 1, badgeagain: 1, sharecopy: 1, shareexport: 1, shareexportall: 1, sharesystem: 1, shareprofile: 1, weekopen: 1, weekpick: 1, monthopen: 1, monthpick: 1, wallopen: 1, wallclose: 1, opengoals: 1, gtab: 1, periodopen: 1, periodclose: 1, periodpick: 1, periodreset: 1, bcardopen: 1, bcardclose: 1, bcardtheme: 1, bcardexport: 1, bcardsystem: 1, goalopen: 1, goalclose: 1, goalpick: 1, goalmode: 1, goalex: 1, goaltgt: 1, goalcustom: 1, goalclear: 1 };
  var EDIT_ACT = { editcancel: 1, editsave: 1, eddate: 1, edbw: 1, eddeload: 1, ednote: 1, edskip: 1, edw: 1, edwstep: 1, edwreset: 1, edamrap: 1, edstep: 1, eddone: 1, edreps: 1, edmiss: 1, ed5rm: 1, edset: 1, edsetstep: 1 };
  var EDIT_LIVE_INPUT = { edbw: 1, ednote: 1, edw: 1, edamrap: 1, edreps: 1, ed5rm: 1, edset: 1 };
  function isSubpage() {
    if (S.plan.guide) return true;
    if (gateOnboard()) return false;
    if (S.edit) return true;
    if (S.tab === 'train') {
      var t = S.train;
      if (t.celebrate || t.result) return false;
      return !!(t.swap && t.swap.show);
    }
    if (S.tab === 'plan') return !!(S.plan.detail || S.plan.slot || S.stats.ex);
    if (S.tab === 'stats') return !!(S.stats.ex || S.review.wall);
    if (S.tab === 'settings') return S.settings.view === 'lib' && !!S.settings.libDetail;
    return false;
  }
  function routeStack() {
    if (gateOnboard()) return recoveryNeeded ? [] : Array(introPicker.depth() + Number(maxSettings)).fill('first');
    var st = [];
    if (S.tab === 'train') {
      var t = S.train;
      if (!(t.celebrate || t.result)) {
        if (t.log) st.push('train/log:' + t.log.slot);
        if (t.swap && t.swap.show) st.push('train/swap:' + t.swap.slotId);
      }
    } else if (S.tab === 'plan') {
      var p = S.plan;
      if (p.detail) st.push('plan/detail:' + p.detail.id);
      else if (p.slot) st = p.slot.mode === 'pick' ? ['plan/slot:' + p.slot.day + ':' + p.slot.slot, 'plan/slot-pick'] : ['plan/slot:' + p.slot.day + ':' + p.slot.slot];
      else if (S.stats.ex) st.push('plan/ex:' + S.stats.ex);
      else if (p.view === 'browse') st = ['plan/lib', 'plan/browse:' + p.tpl];
      else if (p.view === 'lib') st.push('plan/lib');
    } else if (S.tab === 'stats') {
      if (S.stats.ex) st.push('stats/ex:' + S.stats.ex);
      else if (S.review.wall) st.push('stats/wall');
    } else if (S.tab === 'settings') {
      if (S.settings.view === 'lib') {
        st.push('settings/lib');
        if (S.settings.libDetail) st.push('settings/lib/detail:' + S.settings.libDetail);
      }
    } else if (S.tab === 'tools') {
      if (S.plan.view === 'browse') st.push('tools/browse:' + S.plan.tpl);
    }
    if (S.plan.view === 'lib' && S.tab === 'plan' && libraryPicker.depth()) st.push('plan/filters');
    if (S.edit) st.push('edit/' + S.edit.recordId);
    return st;
  }
  var _histDepth = 0, _ignorePop = 0, _inPopstate = false;
  var _lastRoute = '', _lastDepth = 0, _scrollByRoute = {};
  function syncHistory() {
    if (_inPopstate || !window.history || !window.history.pushState) return;
    var target = routeStack().length + Number(!!S.plan.guide);
    try {
      while (_histDepth < target) {
        _histDepth++;
        window.history.pushState({ sevenDepth: _histDepth }, '');
      }
      if (_histDepth > target) {
        var diff = _histDepth - target;
        _histDepth = target;
        _ignorePop++;
        window.history.go(-diff);
      }
    } catch (err) {}
  }
  function dismissActiveMask() {
    if (!document.querySelector('.mask')) return false;
    if (S.review && S.review.share) { S.review.share = null; S.review.returnTo = null; render(true); return true; }
    if (S.tab === 'train' && S.train) {
      if (S.train.closeConfirm) { S.train.closeConfirm = null; persistOpen(); render(true); return true; }
      if (S.train.miss) { S.train._missLeave = true; S.train.miss = null; persistOpen(); render(true); return true; }
      if (S.train.log && S.train.log.more) { S.train._sheetLeave = true; S.train.log.more = false; persistOpen(); render(true); return true; }
    }
    if (S.tab === 'settings' && S.settings && S.settings.add) { S.settings.add = false; render(true); return true; }
    return false;
  }
  function render(keepScroll) {
    var _ghostDone = false;
    if (S.train && S.train._detailLeave) {
      spawnDetailGhost();
      _ghostDone = true;
      S.train._detailLeave = false;
    }
    if (S.train && (S.train._sheetLeave || S.train._missLeave)) {
      spawnLayerGhost();
      _ghostDone = true;
      S.train._sheetLeave = false;
      S.train._missLeave = false;
    }
    var body = document.getElementById('body'), y = body.scrollTop;
    var tb = document.getElementById('tabbar');
    var editing = !!S.edit;
    var trainHome = !gateOnboard() && !editing && S.tab === 'train';
    if (trainHome) {
      var dbPre = load(), curPre = GZ.activeProgram(dbPre);
      if (!(curPre && curPre.status !== 'active' && !S.train.recordId)) maybeAutoClose();
    }
    var subpage = isSubpage();
    var appEl = document.querySelector('.app');
    if (appEl) {
      var finishing = !!(S.train && (S.train.result || S.train.celebrate));
      appEl.classList.toggle('on-train', trainHome);
      appEl.classList.toggle('on-log', trainHome && !!(S.train && S.train.log) && !finishing && !subpage);
      appEl.classList.toggle('on-finish', trainHome && finishing);
      appEl.classList.toggle('on-subpage', subpage);
      appEl.classList.toggle('on-share', !!(S.review && (S.review.share || S.review.badgeCard)));
    }
    var theme = document.querySelector('meta[name="theme-color"]');
    if (theme) theme.setAttribute('content', '#F8F8F8');
    var guide = S.plan.guide;
    if (guide) {
      document.getElementById('navTitle').textContent = '动作图解';
      body.innerHTML = '<div class="pg-plan"><div class="page">' +
        exerciseDetail(guide.name, exerciseGuide(load(), guide.name), guide.summary, 'plan-guide-back', guide.backTitle) + '</div></div>';
      body.scrollTop = keepScroll ? y : 0;
      window.ExerciseStage.attachAll(body);
      if (!keepScroll) body.querySelector('.sub-back').focus({ preventScroll: true });
      syncHistory();
      return;
    }
    if (gateOnboard()) {
      if (tb) tb.style.display = 'none';
      document.getElementById('navTitle').textContent = recoveryNeeded ? '恢复数据' : maxSettings ? '设置' : introPicker.title();
      body.innerHTML = '<div class="pg-onboard"><div class="page">' +
        (!recoveryNeeded && !maxSettings && introPicker.depth() ? '<button type="button" class="lib-back" data-act="pick-back">‹ 返回</button>' : '') +
        renderOnboarding() + '</div></div>';
      body.scrollTop = keepScroll ? y : 0;
      introPicker.afterRender();
      navState();
      syncHistory();
      return;
    }
    if (tb) tb.style.display = '';
    var title = TABS.filter(function (t) { return t.id === S.tab; })[0].title;
    var isLib = S.tab === 'settings' && S.settings.view === 'lib';
    var planLib = !subpage && S.tab === 'plan' && S.plan.view === 'lib';
    var planBrowse = !subpage && (S.tab === 'plan' || S.tab === 'tools') && S.plan.view === 'browse';
    document.getElementById('navTitle').textContent = editing ? '修改记录' : isLib ? (S.settings.libTab === 'base' ? '我的基线' : '动作库') : planLib ? '计划库' : planBrowse ? '计划详情' : title;
    var bigTitle = S.tab === 'train' || S.tab === 'settings' || isLib || planLib || planBrowse || subpage
      ? ''
      : (S.tab === 'stats'
        ? '<div class="pg-head"><div class="pg-title">' + title + '</div><button type="button" class="gear-btn pg-gear" data-act="me" aria-label="设置">' + GEAR + '</button></div>'
        : '<div class="pg-title">' + title + '</div>');
    var shareHtml = S.review.share ? renderShareModal() : '';
    var badgeCardHtml = S.review.badgeCard ? renderBadgeCardModal() : '';
    var goalSheetHtml = S.review.goalSheet ? renderGoalSheet() : '';
    var periodSheetHtml = S.review.periodSheet ? renderPeriodSheet() : '';
    var shellCls = (PGCLS[S.tab] || ('pg-' + S.tab)) + (trainHome ? ' muse' : '');
    var contentHtml = editing ? renderRecordEditPage() : RENDER[S.tab]();
    var pageHtml = '<div class="' + shellCls + '"><div class="page' + (trainHome ? ' muse-page' : '') + '">' + bigTitle + contentHtml + '</div>' + shareHtml + badgeCardHtml + goalSheetHtml + periodSheetHtml + '</div>';
    if (!_ghostDone) {
      if (!spawnSubpageGhost(pageHtml)) spawnSheetGhost(pageHtml);
    }
    body.innerHTML = pageHtml;
    if (planLib || S.tab === 'tools') libraryPicker.afterRender();
    if (window.ExerciseStage) window.ExerciseStage.attachAll(body);
    if (isLib && !subpage) {
      body.querySelectorAll('[data-act="libfilter"].on').forEach(function (chip) {
        var row = chip.parentElement;
        row.scrollLeft = chip.getBoundingClientRect().left - row.getBoundingClientRect().left - 12;
      });
    }
    var nextStack = routeStack(), nextRoute = nextStack.join('|'), nextDepth = nextStack.length;
    if (nextRoute !== _lastRoute) {
      if (nextDepth > _lastDepth) {
        _scrollByRoute[S.tab + '|' + _lastRoute] = y;
        body.scrollTop = 0;
      } else if (nextDepth < _lastDepth && keepScroll) {
        body.scrollTop = _scrollByRoute[S.tab + '|' + nextRoute] || 0;
      } else {
        body.scrollTop = 0;
      }
      _lastRoute = nextRoute;
      _lastDepth = nextDepth;
    } else {
      body.scrollTop = keepScroll ? y : 0;
    }
    navState();
    var hl = S.tab === 'tools' ? 'plan' : (S.tab === 'settings' ? '' : S.tab);
    document.querySelectorAll('.tb-item').forEach(function (el) {
      var on = el.dataset.tab === hl;
      el.classList.toggle('on', on);
      el.setAttribute('aria-current', on ? 'page' : 'false');
    });
    if (editing) cleanupChartReveal(true);
    else if (S.stats.ex) requestAnimationFrame(startChartMotion);
    else if (S.tab === 'stats' && S.data.seg === 0 && !S.review.wall) requestAnimationFrame(startChartMotion);
    else cleanupChartReveal(true);
    if (S.review.share) paintSharePreview();
    if (S.review.badgeCard) paintBadgeCardPreview();
    if (trainHome && window.CompanionView) CompanionView.attach(document.getElementById('companionSlot'));
    else if (window.CompanionView) CompanionView.attach(null);
    if (S.train && S.train.celebrate && !S.train._celTimer) {
      var celMs = 2200;
      S.train._celTimer = setTimeout(function () {
        if (!S.train) return;
        S.train._celTimer = null;
        if (!S.train.celebrate) return;
        S.train.celebrate = null;
        S.train._finishIn = true;
        if (window.CompanionView && CompanionView.machine) CompanionView.machine.tick();
        render();
      }, celMs);
    }
    if (S.train && S.train._focusDialog) {
      S.train._focusDialog = false;
      var dialog = document.querySelector('#body [role="dialog"]');
      var closeBtn = dialog && (dialog.querySelector('.qm-x') || dialog.querySelector('button'));
      if (closeBtn && closeBtn.focus) closeBtn.focus();
    } else if (S.train && S.train._focusSel) {
      var focusEl = document.querySelector(S.train._focusSel);
      if (focusEl && focusEl.focus) {
        try { focusEl.focus({ preventScroll: true }); } catch (e) { focusEl.focus(); }
      }
      S.train._focusSel = '';
    }
    if (S.train && S.train._scrollLog) {
      S.train._scrollLog = false;
      var logEl = document.querySelector('.ex.current .ex-log, .ex.current');
      if (logEl && logEl.scrollIntoView) logEl.scrollIntoView({ block: 'nearest' });
    }
    kickMotion();
    kickGlobalMotion();
    syncHistory();
  }
  /** 导航栏：一滚动就出现滚动边缘效果；滚过大标题后才显示小标题（iOS 大标题导航的行为） */
  function navState() {
    var body = document.getElementById('body'), nav = document.querySelector('.nav'); if (!body || !nav) return;
    nav.classList.toggle('edge', body.scrollTop > 4);
    nav.classList.toggle('titled', body.scrollTop > 46);
  }
  function closePlanGuide() {
    var guide = S.plan.guide;
    if (!guide) return;
    S.plan.guide = null;
    window.ExerciseStage.destroyAll();
    render(true);
    var body = document.getElementById('body');
    body.scrollTop = guide.scroll;
    // 同一动作可能在同一日出现两次（如主项和 BBB），按行恢复焦点。
    var row = body.querySelectorAll('[data-act="plan-guide"]')[guide.index];
    if (row) row.focus({ preventScroll: true });
  }
  function handle(e, type) {
    var el = e.target.closest('[data-act]');
    if (!el) return;
    var tag = el.tagName, isField = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
    if (type === 'click' && isField) return;
    if (type === 'change' && !isField) return;
    if (type === 'click' && el.dataset.act === 'plan-guide') {
      var body = document.getElementById('body');
      S.plan.guide = {
        name: el.dataset.name, summary: el.dataset.summary, backTitle: gateOnboard() ? introPicker.title() : '计划详情',
        scroll: body.scrollTop, index: Array.prototype.indexOf.call(body.querySelectorAll('[data-act="plan-guide"]'), el)
      };
      render();
      return;
    }
    if (type === 'click' && el.dataset.act === 'plan-guide-back') return closePlanGuide();
    if (el.dataset.act.indexOf('pick-') === 0) {
      if (type !== 'click') return;
      var picker = choosingFirst ? introPicker : libraryPicker, before = picker.screen();
      if (picker.act(el.dataset.act, el.dataset)) render(before === picker.screen() && el.dataset.act !== 'pick-start');
      return;
    }
    // 次数、重量、体重、备注在输入过程中就落盘，不等失焦。失焦前切到后台时，这些值也还在。
    if (!gateOnboard() && !S.edit && S.tab === 'train' && window.CompanionView) {
      var ca = el.dataset.act;
      if (type === 'input' && { amrap: 1, winput: 1, '5rm': 1, reps: 1, setin: 1 }[ca]) {
        CompanionView.machine.dispatch('input');
        clearTimeout(companionBus._t);
        companionBus._t = setTimeout(function () { companionBus('inputEnd'); }, 800);
      } else if (type === 'click') {
        CompanionView.machine.dispatch({ dot: 1, step: 1, wstep: 1, setrep: 1, done: 1, cardiodone: 1, qmset: 1, qmall: 1, qmconfirm: 1, gateconfirm: 1, misssave: 1 }[ca] ? 'set' : 'activity');
      }
    }
    if (type === 'input' && !gateOnboard() && S.edit && EDIT_LIVE_INPUT[el.dataset.act]) {
      editAct(el.dataset.act, el.dataset, el);
      return;
    }
    if (type === 'input' && LIVE_INPUT[el.dataset.act] && !gateOnboard() && !S.edit && S.tab === 'train') {
      trainAct(el.dataset.act, el.dataset, el);
      persistOpen();
      return;
    }
    if (type === 'input' && ['swapq', 'libq', 'baseq', 'slotq', 'swin', 'qreps', 'qmiss', 'gatereps'].indexOf(el.dataset.act) < 0) return;
    if (type === 'change' && (el.dataset.act === 'swapq' || el.dataset.act === 'libq' || el.dataset.act === 'baseq' || el.dataset.act === 'slotq')) return;
    if (el.classList.contains('mask') && e.target.closest('[data-stop]')) return;
    var prevTab = S.tab;
    var actName = el.dataset.act;
    var wasEditing = !!S.edit;
    var res = (!gateOnboard() && EDIT_ACT[actName]) ? editAct(actName, el.dataset, el)
      : ((!gateOnboard() && SHARE_ACT[actName]) ? reviewAct(actName, el.dataset, el)
      : (gateOnboard() ? onboardAct(actName, el.dataset, el) : ACT[S.tab](actName, el.dataset, el)));
    if (!gateOnboard() && !wasEditing && !S.edit && S.tab === 'train') persistOpen();
    if (res && type === 'click' && { qmset: 1, qmall: 1, qmconfirm: 1, gateconfirm: 1, logsave: 1, misssave: 1, dot: 1, logdot: 1, done: 1, cardiodone: 1, edwstep: 1, edstep: 1, edsetstep: 1, eddone: 1 }[actName]) {
      var isLitAct = (actName === 'qmset' || actName === 'logdot' || actName === 'qmall' || actName === 'qmconfirm' || actName === 'gateconfirm' || actName === 'logsave') && !(S.train && S.train._unlit);
      haptic(isLitAct ? [14, 28, 10] : 8);
    }
    if (res && type === 'click' && (actName === 'submit' || actName === 'editsave')) haptic([12, 40, 12]);
    if (res) render(prevTab === S.tab && !gateOnboard());
  }
  /** 当前如果在二级页面里，返回上一级要触发的动作；根页面和轻弹层里不响应 */
  function parentBack() {
    if (document.querySelector('.mask')) return null;
    if (S.plan.guide) return { planGuide: true };
    if (gateOnboard()) {
      return !recoveryNeeded && (maxSettings || introPicker.depth()) ? { onboard: true } : null;
    }
    if (S.tab === 'plan' && S.plan.view === 'lib' && libraryPicker.depth()) return { filters: true };
    var back = document.querySelector('#body .lib-back, #body .set-top .back-btn');
    if (!back) return null;
    return { act: back.dataset.act, ds: back.dataset, el: back };
  }
  function runParentBack(back) {
    if (!back) return;
    if (back.planGuide) return closePlanGuide();
    if (back.onboard) { if (maxSettings) maxSettings = false; else introPicker.back(); render(); return; }
    if (back.filters) { libraryPicker.back(); render(); return; }
    var prevTab = S.tab, wasEditing = !!S.edit;
    if (prevTab === 'train' && !wasEditing) captureOpenInputs();
    var res = EDIT_ACT[back.act] ? editAct(back.act, back.ds, back.el)
      : (SHARE_ACT[back.act] ? reviewAct(back.act, back.ds, back.el) : ACT[S.tab](back.act, back.ds, back.el));
    if (!gateOnboard() && !wasEditing && !S.edit && (prevTab === 'train' || S.tab === 'train')) persistOpen();
    if (res) render(prevTab === S.tab && !gateOnboard());
  }
  /** 从屏幕左侧右滑，跟手退出当前目录，松手超过一段距离才回到上一级 */
  function bindSwipeBack() {
    var app = document.querySelector('.app');
    if (!app) return;
    var drag = null, swallow = false;
    app.addEventListener('click', function (e) {
      if (!swallow) return;
      swallow = false; e.preventDefault(); e.stopPropagation();
    }, true);
    app.addEventListener('pointerdown', function (e) {
      if (drag || (e.button != null && e.button !== 0)) return;
      if (e.target.closest('input, textarea, select, canvas, #rest, #tabbar')) return;
      var back = parentBack(); if (!back) return;
      var edge = app.getBoundingClientRect().left;
      if (e.clientX - edge > 44) return;
      var shell = document.querySelector('#body > div');
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0, back: back, shell: shell, on: false };
    });
    app.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.dx = dx; drag.dy = dy;
      if (!drag.on) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (Math.abs(dy) > Math.abs(dx) || dx < 10) { drag = null; return; }
        drag.on = true;
      }
      if (dx < 0) dx = 0;
      if (drag.shell) {
        drag.shell.style.transition = 'none';
        drag.shell.style.transform = 'translate3d(' + dx + 'px,0,0)';
        drag.shell.style.boxShadow = '-12px 0 28px rgba(0,0,0,.12)';
      }
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
    function finish(e) {
      if (!drag || e.pointerId !== drag.id) return;
      var d = drag; drag = null;
      if (d.on) { swallow = true; setTimeout(function () { swallow = false; }, 350); }
      var shell = d.shell, go = d.on && d.dx > 72;
      if (!shell) { if (go) runParentBack(d.back); return; }
      if (!go) {
        shell.style.transition = 'transform .22s ease';
        shell.style.transform = '';
        shell.style.boxShadow = '';
        return;
      }
      shell.style.transition = 'transform .18s ease';
      shell.style.transform = 'translate3d(100%,0,0)';
      setTimeout(function () { runParentBack(d.back); }, 170);
    }
    app.addEventListener('pointerup', finish);
    app.addEventListener('pointercancel', finish);
  }
  document.addEventListener('DOMContentLoaded', function () {
    var body = document.getElementById('body');
    body.addEventListener('click', function (e) { handle(e, 'click'); });
    body.addEventListener('change', function (e) { handle(e, 'change'); });
    body.addEventListener('input', function (e) { handle(e, 'input'); });
    body.addEventListener('scroll', navState, { passive: true });
    document.getElementById('tabbar').addEventListener('click', function (e) {
      var it = e.target.closest('.tb-item'); if (!it) return;
      var dest = it.dataset.tab;
      if (S.tab === dest && !(dest === 'plan' && S.plan.view)) {
        if (document.querySelector('#body .mask')) {
          dismissSwap();
          closeSheets();
          if (S.tab === 'train') persistOpen();
          render();
        }
        body.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      var prevTab = S.tab;
      var back = S.review.returnTo;
      var restore = back && prevTab === 'settings' && dest === back.from ? back : null;
      if (prevTab === 'train' && dest !== 'train') leaveTrainTab();
      S.edit = null;
      closeSheets();
      S.train.more = '';
      if (dest === 'plan') { S.plan.view = ''; S.plan.slot = null; S.plan.detail = null; }
      S.tab = dest;
      if (restore) {
        if (dest === 'stats') S.data.seg = 1;
        S.review.share = shareRestore(restore);
      }
      render();
      if (rest.show) renderRest();
    });
    document.getElementById('rest').addEventListener('click', function (e) {
      var a = e.target.closest('[data-rest-adj]'), s = e.target.closest('[data-rest-stop]');
      if (a) {
        var delta = Number(a.dataset.restAdj);
        var left = Math.max(5, restLeft() + delta);
        rest.until = Date.now() + left * 1000;
        rest.total = Math.max(rest.total, left);
        rest.left = left;
        tickRest();
      }
      if (s) finishRest(false);
      if (e.target.closest('[data-rest-toggle]')) { rest.open = !rest.open; renderRest(); }
    });
    var _hiddenAt = 0;
    function refreshCoachOnReturn() {
      if (!Coach || S.tab !== 'train' || gateOnboard() || S.edit || coachHidden() || !GZ.canTrain(load())) return;
      var t = S.train;
      if (!t || t.recordId || t.celebrate || t.result || (t.swap && t.swap.show)) return;
      var vm = trainVM();
      if (vm.locked || vm.editing || !Home.sessionStarted(vm) || vm.filled === vm.total) return;
      var resting = rest.show && restLeft() > 0 && itemBySlot(vm, rest.slot);
      var focusIt = resting || Home.focusItem(vm, t.focus);
      if (!focusIt || !(focusIt.done > 0 && focusIt.done < focusIt.sets)) return;
      var restEl = document.querySelector('[data-rest-coach="1"]');
      if (restEl && rest.coach && resting && restLeft() > 10) {
        rememberReturn(vm, resting);
        rest.coach.returning = true;
        var rCue = Coach.restLine(rest.coach);
        if (rCue && rCue.text) restEl.textContent = rCue.text;
        return;
      }
      if (t.log) return;
      var guideEl = document.querySelector('.guide-title');
      if (!guideEl) return;
      rememberReturn(vm, focusIt);
      var hCue = homeCoachPrompt(load(), vm, focusIt, true, false);
      if (hCue && hCue.text) guideEl.textContent = hCue.text;
    }
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') { _hiddenAt = Date.now(); flushOpen(); return; }
      var awayMs = _hiddenAt ? (Date.now() - _hiddenAt) : 0;
      _hiddenAt = 0;
      if (syncTrainToday() && S.tab === 'train') rest.needsRender = true;
      if (rest.show && rest.until) tickRest();
      if (rest.needsRender) { rest.needsRender = false; render(true); }
      if (awayMs >= 20000) refreshCoachOnReturn();
      var c = Sync.cfg(); if (Sync.on() && (!c.lastAt || Date.now() - c.lastAt > 30000)) Sync.run();
    });
    window.addEventListener('pageshow', function () {
      if (syncTrainToday() && S.tab === 'train') render(true);
    });
    window.addEventListener('pagehide', flushOpen);
    window.addEventListener('beforeunload', flushOpen);
    window.addEventListener('freeze', flushOpen);
    window.addEventListener('online', function () { if (Sync.on()) Sync.run(); });
    var rt; window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { if (S.stats.ex) drawExercise(); else if (S.tab === 'stats' && S.data.seg === 0) drawStats(); }, 120); });
    _histDepth = (window.history && window.history.state && typeof window.history.state.sevenDepth === 'number') ? window.history.state.sevenDepth : 0;
    window.addEventListener('popstate', function (e) {
      var stDepth = (e.state && typeof e.state.sevenDepth === 'number') ? e.state.sevenDepth : 0;
      if (_ignorePop > 0) {
        _ignorePop--;
        _histDepth = stDepth;
        syncHistory();
        return;
      }
      _histDepth = stDepth;
      if (dismissActiveMask()) {
        syncHistory();
        return;
      }
      var back = parentBack();
      if (back) {
        _inPopstate = true;
        runParentBack(back);
        _inPopstate = false;
      }
      syncHistory();
    });
    bindSwipeBack();
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && S.plan.guide) {
        closePlanGuide();
        e.preventDefault();
        return;
      }
      if (e.key === 'Escape' && S.edit) {
        S.edit = null;
        render(true);
        e.preventDefault();
        return;
      }
      if (!S.train || S.tab !== 'train') return;
      if (e.key === 'Escape') {
        if (S.train.miss) { S.train._missLeave = true; S.train.miss = null; persistOpen(); render(true); e.preventDefault(); return; }
        if (S.train.log && S.train.log.more) { S.train._sheetLeave = true; S.train.log.more = false; S.train._focusSel = '.more-btn'; persistOpen(); render(true); e.preventDefault(); return; }
        if (S.train.log && S.train.log.screen === 'gate') { S.train.log.screen = 'work'; persistOpen(); render(true); e.preventDefault(); return; }
        if (S.train.gate) { S.train._gateClose = S.train.gate.slot; S.train.gate = null; persistOpen(); render(true); e.preventDefault(); return; }
      }
      if (e.key !== 'Tab') return;
      var dialog = document.querySelector('#body [role="dialog"]');
      if (!dialog) return;
      var nodes = dialog.querySelectorAll('button:not([disabled]), input:not([disabled])');
      if (!nodes.length) return;
      var first = nodes[0], last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
      else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
    });
    (function lockAppGestures() {
      ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (ev) {
        document.addEventListener(ev, function (e) { e.preventDefault(); }, { passive: false });
      });
      document.addEventListener('wheel', function (e) {
        if (e.ctrlKey) e.preventDefault();
      }, { passive: false });
      var tStart = null;
      document.addEventListener('touchstart', function (e) {
        if (e.touches && e.touches.length > 1) {
          e.preventDefault();
          tStart = null;
          return;
        }
        if (e.touches && e.touches.length === 1) {
          tStart = { x: e.touches[0].clientX, y: e.touches[0].clientY, target: e.target };
        }
      }, { passive: false });
      document.addEventListener('touchmove', function (e) {
        if (e.touches && e.touches.length > 1) {
          e.preventDefault();
          return;
        }
        if (!tStart || !e.touches || !e.touches.length) return;
        var target = tStart.target;
        if (target && target.closest && target.closest('.chip-row, .share-art')) return;
        var dx = e.touches[0].clientX - tStart.x;
        var dy = e.touches[0].clientY - tStart.y;
        var appEl = document.querySelector('.app');
        if (appEl && parentBack() && tStart.x - appEl.getBoundingClientRect().left <= 44 && dx > 0 && Math.abs(dx) > Math.abs(dy)) {
          return;
        }
        if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 4) {
          e.preventDefault();
          return;
        }
        if (appEl && appEl.classList.contains('on-train') && !appEl.classList.contains('on-log') && !appEl.classList.contains('on-finish') && !appEl.classList.contains('on-subpage') && !document.querySelector('.mask')) {
          var hs = document.querySelector('.app.on-train .home-scroll');
          if (!hs || hs.scrollHeight <= hs.clientHeight + 1) {
            e.preventDefault();
          }
        }
      }, { passive: false });
      document.addEventListener('touchend', function () { tStart = null; }, { passive: true });
      document.addEventListener('touchcancel', function () { tStart = null; }, { passive: true });
    })();
    (function bindSheetDrag() {
      var drag = null;
      document.addEventListener('pointerdown', function (e) {
        var grab = e.target.closest && e.target.closest('.sh-grabber');
        if (!grab) return;
        var sheet = grab.closest('.action-sheet');
        if (!sheet) return;
        drag = { y: e.clientY, sheet: sheet };
      });
      document.addEventListener('pointermove', function (e) {
        if (!drag) return;
        var dy = Math.max(0, e.clientY - drag.y);
        drag.sheet.style.transform = 'translateY(' + dy + 'px)';
      });
      document.addEventListener('pointerup', function (e) {
        if (!drag) return;
        var dy = e.clientY - drag.y, sheet = drag.sheet;
        drag = null;
        if (dy > 48 && S.train && S.train.log) {
          S.train._sheetDrag = sheet.style.transform || '';
          S.train._sheetLeave = true;
          S.train.log.more = false;
          S.train._focusSel = '.more-btn';
          render(true);
        } else sheet.style.transform = '';
      });
    })();
    (function bindViewportKb() {
      var root = document.documentElement;
      var settleTimers = [];
      function isTextInput(el) {
        if (!el || el.nodeType !== 1) return false;
        var tag = el.tagName;
        if (tag === 'TEXTAREA') return true;
        if (tag !== 'INPUT') return false;
        var type = (el.type || 'text').toLowerCase();
        return type !== 'checkbox' && type !== 'radio' && type !== 'button' && type !== 'submit' && type !== 'reset' && type !== 'range' && type !== 'file';
      }
      function resetKb() {
        root.style.setProperty('--kb', '0px');
      }
      function liftKb() {
        if (document.hidden || !window.visualViewport) {
          resetKb();
          return;
        }
        var vv = window.visualViewport;
        var ih = window.innerHeight || root.clientHeight || 0;
        if (!ih || !vv.height || vv.height < 160 || !isTextInput(document.activeElement)) {
          resetKb();
          return;
        }
        var gap = Math.max(0, Math.round(ih - vv.height - (vv.offsetTop || 0)));
        if (gap < 100 || gap > ih * 0.55) {
          resetKb();
          return;
        }
        root.style.setProperty('--kb', Math.min(gap, Math.round(ih * 0.48)) + 'px');
      }
      function onResume() {
        resetKb();
        if (window.scrollY || window.scrollX) window.scrollTo(0, 0);
        if (rest.show && rest.until) tickRest();
        while (settleTimers.length) clearTimeout(settleTimers.pop());
        [60, 220, 500].forEach(function (ms) {
          settleTimers.push(setTimeout(function () {
            liftKb();
            if (!isTextInput(document.activeElement) && (window.scrollY || window.scrollX)) {
              window.scrollTo(0, 0);
            }
          }, ms));
        });
      }
      resetKb();
      if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', liftKb);
        window.visualViewport.addEventListener('scroll', liftKb);
      }
      document.addEventListener('focusin', function () { setTimeout(liftKb, 60); });
      document.addEventListener('focusout', function () {
        setTimeout(function () {
          if (!isTextInput(document.activeElement)) resetKb();
          else liftKb();
        }, 60);
      });
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) resetKb();
        else onResume();
      });
      window.addEventListener('pageshow', onResume);
      window.addEventListener('focus', onResume);
      window.addEventListener('resize', liftKb);
      window.addEventListener('orientationchange', onResume);
    })();
    boot().catch(function () { recoveryNeeded = true; }).then(function () {
      bootReady = true;
      if (!gateOnboard()) tryRestoreOpen();
      render();
      if (!openBootUncertain && restoredOpen) persistOpen();
      if (Sync.on() && !recoveryNeeded) Sync.run();
    });
  });
})();
