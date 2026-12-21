'use strict';

var GZ = require('./engine.js');
var CompanionCore = require('./companion-core.js');
var CompanionHistory = require('./companion-history.js');
var CompanionCoach = require('./companion-coach.js');
var Goals = require('./goals.js');

var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
var svgCache = Object.create(null);

function encodeBase64Utf8(str) {
  var bytes = [];
  for (var i = 0; i < str.length; i++) {
    var c = str.charCodeAt(i);
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      var c2 = str.charCodeAt(++i);
      var cp = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
      bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  var out = '';
  for (var j = 0; j < bytes.length; j += 3) {
    var b0 = bytes[j];
    var b1 = j + 1 < bytes.length ? bytes[j + 1] : 0;
    var b2 = j + 2 < bytes.length ? bytes[j + 2] : 0;
    var n = (b0 << 16) | (b1 << 8) | b2;
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] +
      (j + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') +
      (j + 2 < bytes.length ? B64[n & 63] : '=');
  }
  return out;
}

function createWxPicker() {
  var memory = {};
  var storage = {
    get: function () {
      if (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
        try {
          var raw = wx.getStorageSync(CompanionCoach.STORAGE_KEY);
          if (raw) return typeof raw === 'string' ? JSON.parse(raw) : raw;
        } catch (e) {}
      }
      return memory;
    },
    set: function (v) {
      memory = v || {};
      if (typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function') {
        try { wx.setStorageSync(CompanionCoach.STORAGE_KEY, JSON.stringify(memory)); } catch (e) {}
      }
    }
  };
  return CompanionCoach.createPicker(storage);
}

var picker = createWxPicker();

function normalizeMood(mood) {
  var allowed = { idle: 1, listen: 1, happy: 1, surprise: 1, comfort: 1, sleep: 1 };
  return allowed[mood] ? mood : 'idle';
}

function svgDataUri(mood, opts) {
  opts = opts || {};
  var st = normalizeMood(mood);
  var size = (opts.size === 'S' || opts.size === 'L') ? opts.size : 'M';
  var px = Number(opts.px) || (size === 'L' ? 132 : size === 'S' ? 84 : 112);
  var growthTier = Math.max(0, Math.min(3, Number(opts.growthTier) || 0));
  var key = st + '|' + size + '|' + px + '|' + growthTier;
  if (svgCache[key]) return svgCache[key];

  var inner = CompanionCore.frameInner(
    st,
    0,
    CompanionCore.targetOf(st),
    { frozen: true, size: size, growthTier: growthTier }
  );
  var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="' + px + '" height="' + px + '">' + inner + '</svg>';
  var uri = 'data:image/svg+xml;base64,' + encodeBase64Utf8(svg);
  svgCache[key] = uri;
  return uri;
}

function growthInfo(db) {
  var total = db && Array.isArray(db.records) ? db.records.length : 0;
  return CompanionCore.growthStage(total);
}

function homeHintOf(db, vm, date) {
  if (!Goals || typeof Goals.homeHint !== 'function') return null;
  try { return Goals.homeHint(db, vm, date); } catch (e) { return null; }
}

function buildHomeCue(db, vm, opts) {
  opts = opts || {};
  var date = opts.date || GZ.todayStr();
  var hist = CompanionHistory.build(db, date);
  var g = growthInfo(db);
  var badges = [];
  try {
    if (GZ && typeof GZ.buildBadges === 'function') badges = GZ.buildBadges(db) || [];
  } catch (e) {}
  var cue = CompanionCoach.homeLine({
    vm: vm,
    date: date,
    nowMs: opts.nowMs || Date.now(),
    focusItem: opts.focusItem || null,
    started: !!opts.started,
    ready: !!opts.ready,
    returning: !!opts.returning,
    restSeconds: Number(opts.restSeconds) || 0,
    trainedToday: hist.trainedToday,
    totalRecords: hist.totalRecords,
    progRecords: hist.progRecords,
    lastDate: hist.lastDate,
    history: hist,
    homeHint: homeHintOf(db, vm, date),
    badges: badges,
    picker: opts.picker || picker
  });
  var mood = normalizeMood(cue && cue.mood);
  return {
    id: cue && cue.id || '',
    bucket: cue && cue.bucket || '',
    text: (cue && cue.text) || '',
    mood: mood,
    growthTier: g.tier,
    src: svgDataUri(mood, { size: 'M', growthTier: g.tier })
  };
}

function buildRestCue(db, vm, item, restSeconds, opts) {
  opts = opts || {};
  var date = opts.date || GZ.todayStr();
  var g = growthInfo(db);
  var cue = CompanionCoach.restLine({
    vm: vm,
    item: item,
    date: date,
    restSeconds: Number(restSeconds) || 0,
    returning: !!opts.returning,
    picker: opts.picker || picker
  });
  var mood = normalizeMood(cue && cue.mood);
  return {
    id: cue && cue.id || '',
    bucket: cue && cue.bucket || '',
    text: (cue && cue.text) || '',
    mood: mood,
    growthTier: g.tier,
    src: svgDataUri(mood, { size: 'S', growthTier: g.tier })
  };
}

function buildExerciseCue(db, vm, item, opts) {
  opts = opts || {};
  var date = opts.date || GZ.todayStr();
  var g = growthInfo(db);
  var cue = CompanionCoach.exerciseLine({
    item: item,
    day: vm && vm.day,
    slotId: item && item.slotId,
    deload: !!(vm && vm.deload),
    screen: opts.screen || '',
    date: date,
    picker: opts.picker || picker
  });
  var mood = normalizeMood(cue && cue.mood);
  return {
    id: cue && cue.id || '',
    bucket: cue && cue.bucket || '',
    text: (cue && cue.text) || '',
    mood: mood,
    growthTier: g.tier,
    src: svgDataUri(mood, { size: 'S', growthTier: g.tier })
  };
}

function buildCelebrateCue(db, result, opts) {
  opts = opts || {};
  var g = growthInfo(db);
  var cue = CompanionCoach.celebrateLine({
    result: result,
    recordId: opts.recordId || (result && result.logId) || 'session',
    growthMilestone: g.isMilestone ? g.count : 0,
    picker: opts.picker || picker
  });
  var mood = normalizeMood(cue && cue.mood);
  return {
    id: cue && cue.id || '',
    bucket: cue && cue.bucket || '',
    text: (cue && cue.text) || '今天练完了。',
    headline: (cue && cue.headline) || (cue && cue.text) || '今天练完了。',
    subline: (cue && cue.subline) || '已记在本机',
    levelUp: !!(cue && cue.levelUp),
    mood: mood,
    growthTier: g.tier,
    src: svgDataUri(mood, { size: 'L', growthTier: g.tier })
  };
}

var TAP_MOODS = ['happy', 'listen', 'surprise'];

function nextTapMood(currentMood, growthTier) {
  var idx = TAP_MOODS.indexOf(currentMood);
  var next = TAP_MOODS[(idx + 1) % TAP_MOODS.length];
  return {
    mood: next,
    src: svgDataUri(next, { size: 'M', growthTier: growthTier || 0 })
  };
}

function svgStringToDataUri(svg) {
  if (!svg) return '';
  return 'data:image/svg+xml;base64,' + encodeBase64Utf8(svg);
}

module.exports = {
  svgDataUri: svgDataUri,
  svgStringToDataUri: svgStringToDataUri,
  growthInfo: growthInfo,
  buildHomeCue: buildHomeCue,
  buildRestCue: buildRestCue,
  buildExerciseCue: buildExerciseCue,
  buildCelebrateCue: buildCelebrateCue,
  nextTapMood: nextTapMood
};
