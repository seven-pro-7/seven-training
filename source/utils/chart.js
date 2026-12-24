/**
 * 极简 Canvas2D 图表（小程序 canvas type="2d" 与 H5 canvas 共用）· Apple 浅色风格
 * 基础：line / bars(堆叠，圆角) / donut
 * 预设：e1rm / weight / volume / pie / bw —— 两端调用同一份配置，保证视觉一致
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GZChart = api;
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';
  var FONT = 'Inter, "Noto Sans SC", -apple-system, "PingFang SC", "Helvetica Neue", sans-serif';
  var THEME = {
    grid: '#E8E8EE', axis: '#6B7280', text: '#374151', label: '#141414',
    hole: '#FFFFFF', track: '#F3F3F4', font: '11px ' + FONT
  };
  var COLORS = {
    main: '#2D8A5B',
    mainFill: 'rgba(91,184,135,0.22)',
    reg: '#E06A3C',
    ref: '#CBD0D8',
    bw: '#2D8A5B',
    bwFill: 'rgba(91,184,135,0.18)',
    cardio: '#3B6E9C'
  };
  var ACCENT = COLORS.main, REG = COLORS.reg;
  var PALETTE = ['#2D8A5B', '#E06A3C', '#3B6E9C', '#6B7280', '#9CA3AF'];
  var ROLE_COLORS = {
    main: '#2D8A5B',
    assist: '#E06A3C',
    accessory: '#3B6E9C',
    cardio: '#3B6E9C'
  };
  function roleColor(rk) { return ROLE_COLORS[rk] || COLORS.main; }
  function roleSeriesData(se, rk, field) {
    var b = se && se.byRole && se.byRole[rk];
    return (b && Array.isArray(b[field])) ? b[field] : [];
  }

  function niceRange(min, max, ticks) {
    if (min === max) { min -= 5; max += 5; }
    var span = max - min, step = Math.pow(10, Math.floor(Math.log(span / ticks) / Math.LN10));
    var err = span / ticks / step;
    if (err >= 7.5) step *= 10; else if (err >= 3.5) step *= 5; else if (err >= 1.5) step *= 2;
    return { lo: Math.floor(min / step) * step, hi: Math.ceil(max / step) * step, step: step };
  }
  function fmt(v) {
    if (Math.abs(v) >= 10000) return (v / 1000).toFixed(0) + 'k';
    if (Math.abs(v) >= 1000) return (v / 1000).toFixed(1) + 'k';
    return Math.round(v * 10) / 10 + '';
  }
  function clear(ctx, W, H) { ctx.clearRect(0, 0, W, H); }
  function empty(ctx, W, H, text) {
    ctx.fillStyle = THEME.axis; ctx.font = '13px ' + FONT;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text || '暂无数据', W / 2, H / 2);
  }
  function dash(ctx, d) { if (ctx.setLineDash) ctx.setLineDash(d); }

  // 网格在左，数值标签在右（Apple Health 风格）
  function axes(ctx, W, H, pad, r, labels, xAt) {
    ctx.font = THEME.font; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    for (var v = r.lo; v <= r.hi + 1e-9; v += r.step) {
      var y = pad.t + (H - pad.t - pad.b) * (1 - (v - r.lo) / (r.hi - r.lo));
      ctx.strokeStyle = THEME.grid; ctx.lineWidth = 0.5; dash(ctx, v === r.lo ? [] : [2, 3]);
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(W - pad.r, y); ctx.stroke();
      ctx.fillStyle = THEME.axis; ctx.fillText(fmt(v) + (r.suffix || ''), W - pad.r + 6, y);
    }
    dash(ctx, []);
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    // 按最宽标签与相邻点间距决定隔几个显示一个，保证不挤在一起（点少时全显示）
    var maxW = 0; labels.forEach(function (lb) { maxW = Math.max(maxW, ctx.measureText(lb).width); });
    var gap = labels.length > 1 ? Math.abs(xAt(1) - xAt(0)) : 1e9;
    var every = Math.max(1, Math.ceil((maxW + 10) / Math.max(gap, 1)));
    labels.forEach(function (lb, i) {
      if (i % every !== 0) return;
      // 第一个标签居中会被左边缘截掉，夹在可见范围内
      var hw = ctx.measureText(lb).width / 2, x = Math.max(xAt(i), hw + 1);
      ctx.fillStyle = THEME.axis; ctx.fillText(lb, x, H - pad.b + 7);
    });
  }

  function line(ctx, W, H, o) {
    clear(ctx, W, H);
    var progress = o.progress == null ? 1 : Math.max(0, Math.min(1, o.progress));
    var vals = [];
    o.series.forEach(function (s) { s.data.forEach(function (v) { if (v !== null && v !== undefined && !isNaN(v)) vals.push(v); }); });
    if (!vals.length) return empty(ctx, W, H, o.emptyText);
    var pad = { l: 6, r: 34, t: 14, b: 22 };
    var r = niceRange(Math.min.apply(null, vals), Math.max.apply(null, vals), 3);
    var n = o.labels.length, cw = (W - pad.l - pad.r - 12);
    var xAt = function (i) { return pad.l + 6 + (n <= 1 ? cw / 2 : cw * i / (n - 1)); };
    var yAt = function (v) { return pad.t + (H - pad.t - pad.b) * (1 - (v - r.lo) / (r.hi - r.lo)); };
    axes(ctx, W, H, pad, r, o.labels, xAt);
    if (progress < 1 && ctx.save) { ctx.save(); ctx.beginPath(); ctx.rect(0, 0, Math.max(0, (pad.l + 8) + (W - pad.l) * progress), H); if (ctx.clip) ctx.clip(); }
    o.series.forEach(function (s) {
      var pts = [];
      s.data.forEach(function (v, i) { if (v !== null && v !== undefined && !isNaN(v)) pts.push([xAt(i), yAt(v), i]); });
      if (s.fill && pts.length > 1) {
        var g = ctx.createLinearGradient(0, pad.t, 0, H - pad.b);
        g.addColorStop(0, s.fill); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.beginPath(); ctx.moveTo(pts[0][0], H - pad.b);
        pts.forEach(function (p) { ctx.lineTo(p[0], p[1]); });
        ctx.lineTo(pts[pts.length - 1][0], H - pad.b); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
      }
      ctx.strokeStyle = s.color; ctx.lineWidth = s.width || 2; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      dash(ctx, s.dashed ? [4, 4] : []);
      ctx.beginPath(); var prev = -2;
      pts.forEach(function (p) {
        if (prev === -2 || (!s.connect && p[2] !== prev + 1)) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
        prev = p[2];
      });
      ctx.stroke(); dash(ctx, []);
      if (s.dots !== false) {
        pts.forEach(function (p) {
          var hollow = s.hollowFrom !== undefined && p[2] >= s.hollowFrom;
          ctx.beginPath(); ctx.arc(p[0], p[1], hollow ? 3.4 : 3.2, 0, Math.PI * 2);
          ctx.fillStyle = hollow ? THEME.hole : s.color; ctx.fill();
          ctx.strokeStyle = hollow ? s.color : THEME.hole; ctx.lineWidth = hollow ? 1.6 : 1.4; ctx.stroke();
        });
      }
      if (s.labelLast && pts.length && progress >= 1) {
        var lp = pts[pts.length - 1];
        ctx.fillStyle = s.color; ctx.font = '600 10px ' + FONT; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
        ctx.fillText(s.labelLast, lp[0], lp[1] - 6);
      }
    });
    if (progress < 1 && ctx.restore) ctx.restore();
  }

  function topRound(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h);
    ctx.beginPath(); ctx.moveTo(x, y + h); ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r); ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h); ctx.closePath(); ctx.fill();
  }
  function bars(ctx, W, H, o) {
    clear(ctx, W, H);
    var progress = o.progress == null ? 1 : Math.max(0, Math.min(1, o.progress));
    var n = o.labels.length, sums = [];
    for (var i = 0; i < n; i++) sums.push(o.stacks.reduce(function (a, s) { return a + (s.data[i] || 0); }, 0));
    var mx = Math.max.apply(null, sums.concat([0]));
    if (mx <= 0) return empty(ctx, W, H, o.emptyText);
    var pad = { l: 6, r: 34, t: 16, b: 22 };
    var r = niceRange(0, mx, 3); r.lo = 0;
    var cw = (W - pad.l - pad.r) / n, bw = Math.min(18, cw * 0.5);
    var xAt = function (k) { return pad.l + cw * k + cw / 2; };
    var hAt = function (v) { return (H - pad.t - pad.b) * v / (r.hi - r.lo); };
    axes(ctx, W, H, pad, r, o.labels, xAt);
    for (var k = 0; k < n; k++) {
      var y = H - pad.b, top = -1;
      var stagger = n > 1 ? Math.min(0.4, (n - 1) * 0.04) : 0;
      var start = n > 1 ? stagger * (k / (n - 1)) : 0;
      var span = Math.max(0.2, 1 - stagger);
      var rawP = progress >= 1 ? 1 : Math.max(0, Math.min(1, (progress - start) / span));
      var pk = rawP >= 1 ? 1 : 1 - Math.pow(1 - rawP, 2);
      o.stacks.forEach(function (s, si) { if ((s.data[k] || 0) > 0) top = si; });
      o.stacks.forEach(function (s, si) {
        var h = hAt(s.data[k] || 0) * pk; if (h <= 0) return;
        ctx.fillStyle = s.color;
        if (si === top) topRound(ctx, xAt(k) - bw / 2, y - h, bw, h, 4); else ctx.fillRect(xAt(k) - bw / 2, y - h, bw, h);
        y -= h;
      });
      if (sums[k] > 0 && o.showTotal !== false && pk > 0.94) {
        ctx.fillStyle = THEME.text; ctx.font = '500 10px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.fillText(fmt(sums[k]), xAt(k), y - 3);
      }
    }
  }

  function donut(ctx, W, H, o) {
    clear(ctx, W, H);
    var progress = o.progress == null ? 1 : Math.max(0, Math.min(1, o.progress));
    var total = o.items.reduce(function (a, b) { return a + b.value; }, 0);
    var cx = W / 2, cy = H / 2, R = Math.min(W, H) / 2 - 4, lw = R * 0.26, rr = R - lw / 2;
    ctx.lineWidth = lw; ctx.lineCap = 'butt';
    ctx.strokeStyle = THEME.track; ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke();
    if (total) {
      var a = -Math.PI / 2, gap = o.items.length > 1 ? 0.04 : 0;
      var budget = Math.PI * 2 * progress;
      o.items.forEach(function (it) {
        var sweep = Math.PI * 2 * it.value / total;
        var drawSweep = Math.max(0, Math.min(sweep, budget));
        if (drawSweep > gap) { ctx.strokeStyle = it.color; ctx.beginPath(); ctx.arc(cx, cy, rr, a + gap / 2, a + drawSweep - gap / 2); ctx.stroke(); }
        a += sweep;
        budget -= sweep;
      });
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = THEME.label; ctx.font = '700 24px ' + FONT;
    ctx.fillText(total ? (progress < 1 ? String(Math.round(total * progress)) : (o.center || String(total))) : '0', cx, cy - 6);
    ctx.fillStyle = THEME.axis; ctx.font = '11px ' + FONT; ctx.fillText(o.sub || '', cx, cy + 15);
  }

  // ---------- 预设 ----------
  function weekLabels(n) { var a = []; for (var i = 1; i <= n; i++) a.push('W' + i); return a; }
  function sliceRange(arr, start, end) {
    if (!Array.isArray(arr)) return [];
    var s = start > 0 ? start : 0, e = end > s ? end : arr.length;
    return arr.slice(s, e);
  }

  // 按实际日期间隔绘制累计值。休息日保持水平，不在没有训练时插值增长。
  function journey(ctx, W, H, points, metric, progress) {
    clear(ctx, W, H);
    if (!points.length) return;
    var first = points[0], last = points[points.length - 1], key = metric.key;
    var divisor = metric.divisor || 1, total = last[key] / divisor;
    var range = key === 'rate' ? { lo: 0, hi: 100, step: 25, suffix: '%' } : niceRange(0, total, 4);
    if (key === 'sessions' && total < 4) range = { lo: 0, hi: total, step: 1 };
    var pad = { l: 8, r: 36, t: 14, b: 25 }, base = H - pad.b, right = W - pad.r - 6;
    var span = last.day - first.day;
    function xAt(day) { return pad.l + (right - pad.l) * (span ? (day - first.day) / span : 0.5); }
    function yAt(value) { return base - (base - pad.t) * value / divisor / range.hi; }
    axes(ctx, W, H, pad, range, [], xAt);
    var crossYear = first.date.slice(0, 4) !== last.date.slice(0, 4);
    function stamp(day, align) {
      var date = new Date(day * 86400000).toISOString().slice(crossYear ? 0 : 5, 10).replace(/-/g, '/');
      ctx.textAlign = align; ctx.fillStyle = THEME.axis;
      ctx.fillText(date, xAt(day), base + 8);
    }
    stamp(first.day, span ? 'left' : 'center');
    if (span >= 4 && !crossYear) stamp(first.day + Math.round(span / 2), 'center');
    if (span) stamp(last.day, 'right');

    ctx.save();
    if (progress < 1) {
      ctx.beginPath(); ctx.rect(0, 0, W * progress, H); ctx.clip();
    }
    var start = null, prevY, marks = [], prevCount = 0;
    var stride = total < 20 ? 5 : total < 50 ? 10 : total < 100 ? 25 : Math.max(50, range.step);
    ctx.beginPath();
    points.forEach(function (row) {
      if (row[key] == null) return;
      var x = xAt(row.day), y = yAt(row[key]);
      if (start === null) { start = x; ctx.moveTo(x, y); }
      else { ctx.lineTo(x, prevY); ctx.lineTo(x, y); }
      if (key === 'sessions') {
        var mark = Math.floor(row.sessions / stride) * stride;
        if (mark > prevCount && x < right - 18 && x > pad.l + 23 && y > 22 &&
            (!marks.length || x - marks[marks.length - 1].x > 60)) {
          marks.push({ x: x, y: y, label: '第 ' + mark + ' 练' });
        }
        prevCount = row.sessions;
      } else if (metric.peakDate === row.date && x < right - 18 && y > 22) {
        marks.push({ x: x, y: y, label: '单日最高' });
      }
      prevY = y;
    });
    if (start !== null) {
      ctx.lineJoin = 'round'; ctx.strokeStyle = ACCENT; ctx.lineWidth = 2.2; ctx.stroke();
      var g = ctx.createLinearGradient(0, pad.t, 0, base);
      g.addColorStop(0, COLORS.mainFill); g.addColorStop(1, 'rgba(91,184,135,0)');
      ctx.lineTo(xAt(last.day), base); ctx.lineTo(start, base); ctx.closePath();
      ctx.fillStyle = g; ctx.fill();
      function dot(x, y, radius, color) {
        ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
      }
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      marks.forEach(function (m) {
        dot(m.x, m.y, 5, THEME.hole); dot(m.x, m.y, 3.5, REG);
        ctx.fillStyle = THEME.label; ctx.fillText(m.label, Math.min(right - 36, Math.max(32, m.x - 10)), m.y - 8);
      });
      dot(xAt(last.day), prevY, 9, COLORS.mainFill);
      dot(xAt(last.day), prevY, 6, THEME.hole);
      dot(xAt(last.day), prevY, 4, ACCENT);
    }
    ctx.restore();
  }
  var presets = {
    journey: journey,
    e1rm: function (ctx, W, H, e, weeks, progress) {
      if (!e) return empty(ctx, W, H, '完成主项记录后生成');
      var series = [];
      var hasReg = e.hasReg !== undefined ? !!e.hasReg : (e.n >= 2 && Array.isArray(e.regLine) && e.regLine.some(function (v) { return v !== null && v !== undefined; }));
      if (e.oneRM > 0) series.push({ color: COLORS.ref, data: e.series.map(function () { return e.oneRM; }), dashed: true, width: 1, dots: false });
      if (hasReg) series.push({ color: REG, data: e.regLine, dashed: true, width: 1.5, dots: false, labelLast: e.predict });
      series.push({ color: ACCENT, data: e.series, width: 2.5, fill: COLORS.mainFill });
      line(ctx, W, H, { labels: weekLabels(weeks), series: series, emptyText: '完成主项记录后生成', progress: progress });
    },
    weight: function (ctx, W, H, d, weeks, progress) {
      if (!d || !d.cols || !d.cols.length) return empty(ctx, W, H, '暂无负重动作');
      line(ctx, W, H, { labels: weekLabels(weeks), progress: progress, series: d.cols.map(function (col, i) {
        return { color: PALETTE[i % PALETTE.length], data: col.data, width: i === 0 ? 2.5 : 1.6, hollowFrom: d.nextIdx, connect: true };
      }) });
    },
    volume: function (ctx, W, H, v, progress) {
      var s = v && v.windowStart > 0 ? v.windowStart : 0;
      var e = v && v.windowEnd > s ? v.windowEnd : (v && v.labels ? v.labels.length : 0);
      bars(ctx, W, H, {
        labels: sliceRange(v.labels, s, e),
        stacks: (v.stacks || []).map(function (st) { return { name: st.name, color: st.color, data: sliceRange(st.data, s, e) }; }),
        emptyText: '还没有容量数据', progress: progress
      });
    },
    cardio: function (ctx, W, H, c, progress) {
      if (!c) return empty(ctx, W, H, '还没有有氧时长数据');
      var s = c.windowStart > 0 ? c.windowStart : 0;
      var e = c.windowEnd > s ? c.windowEnd : (c.labels ? c.labels.length : 0);
      bars(ctx, W, H, {
        labels: sliceRange(c.labels, s, e),
        stacks: [{ name: '有氧时长', color: COLORS.cardio || '#3B6E9C', data: sliceRange(c.data, s, e) }],
        emptyText: '还没有有氧时长数据', progress: progress
      });
    },
    pie: function (ctx, W, H, s, progress) { donut(ctx, W, H, { items: s.pie, center: String(s.pieTotal), sub: '次判定', progress: progress }); },
    bw: function (ctx, W, H, bw, progress) { line(ctx, W, H, { labels: bw.map(function (b) { return b.date.slice(5); }), progress: progress, series: [{ color: COLORS.bw, data: bw.map(function (b) { return b.v; }), width: 2, fill: COLORS.bwFill }] }); },
    exPerf: function (ctx, W, H, d, progress) {
      if (!d || !d.series) return empty(ctx, W, H, '暂无数据');
      var se = d.series, roles = Array.isArray(d.roles) ? d.roles : [], multi = roles.length > 1;
      var sw = multi
        ? roles.map(function (rk) { return { color: roleColor(rk), data: roleSeriesData(se, rk, 'perf'), width: 2.2, connect: true }; })
        : [{ color: COLORS.main, data: se.perf || d.weights || [], width: 2.5, fill: COLORS.mainFill, connect: true }];
      line(ctx, W, H, { labels: se.labels || [], series: sw, emptyText: '暂无数据', progress: progress });
    },
    exE1rm: function (ctx, W, H, d, progress) {
      if (!d || !d.series) return empty(ctx, W, H, '还没有可估算的记录');
      var se = d.series, roles = Array.isArray(d.roles) ? d.roles : [], multi = roles.length > 1;
      var labels = se.labels || [], ser = [];
      if (d.ref > 0 && labels.length) {
        ser.push({ color: COLORS.ref, data: labels.map(function () { return d.ref; }), dashed: true, width: 1, dots: false });
      }
      if (se.reg) {
        ser.push({ color: COLORS.reg, data: se.reg, dashed: true, width: 1.5, dots: false, connect: true });
      }
      if (multi) {
        roles.forEach(function (rk) {
          if (rk !== d.primaryRole) {
            ser.push({ color: roleColor(rk), data: roleSeriesData(se, rk, 'e1rm'), width: 1.4, connect: true });
          }
        });
      }
      ser.push({
        color: multi ? roleColor(d.primaryRole) : COLORS.main,
        data: multi ? roleSeriesData(se, d.primaryRole, 'e1rm') : (se.e1rm || []),
        width: 2.5,
        fill: multi ? undefined : COLORS.mainFill,
        connect: true
      });
      line(ctx, W, H, { labels: labels, series: ser, emptyText: '还没有可估算的记录', progress: progress });
    },
    exVolume: function (ctx, W, H, d, progress) {
      if (!d || !d.series) return empty(ctx, W, H, '暂无容量数据');
      var se = d.series, roles = Array.isArray(d.roles) ? d.roles : [];
      var stacks = roles.length
        ? roles.map(function (rk) {
          return {
            name: (d.roleLabel && d.roleLabel[rk]) || rk,
            color: roleColor(rk),
            data: roleSeriesData(se, rk, 'volume')
          };
        })
        : [{ name: '单次容量', color: COLORS.main, data: se.volume || [] }];
      bars(ctx, W, H, { labels: se.labels || [], stacks: stacks, emptyText: '暂无容量数据', progress: progress });
    }
  };

  var _chartAnims = {}, _chartSeq = 0;
  function cancelKey(key) {
    var rec = _chartAnims[key];
    if (!rec) return;
    if (rec.raf && typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(rec.raf);
    delete _chartAnims[key];
  }
  function cancelAll() {
    Object.keys(_chartAnims).forEach(cancelKey);
  }
  function animate(draw, opts) {
    opts = opts || {};
    var duration = opts.duration || 950;
    var key = opts.key || '__default__';
    if (typeof requestAnimationFrame === 'undefined' || typeof cancelAnimationFrame === 'undefined') { draw(1); return function () {}; }
    cancelKey(key);
    var token = ++_chartSeq;
    var rec = { token: token, raf: 0 };
    _chartAnims[key] = rec;
    var started = null;
    var frame = function (ts) {
      if (!_chartAnims[key] || _chartAnims[key].token !== token) return;
      if (!started) started = ts;
      var p = Math.min(1, (ts - started) / duration);
      var eased = 1 - Math.pow(1 - p, 3);
      draw(eased);
      if (p < 1) rec.raf = requestAnimationFrame(frame);
      else delete _chartAnims[key];
    };
    rec.raf = requestAnimationFrame(frame);
    return function () { if (_chartAnims[key] && _chartAnims[key].token === token) cancelKey(key); };
  }

  return { line: line, bars: bars, donut: donut, presets: presets, THEME: THEME, PALETTE: PALETTE, COLORS: COLORS, ROLE_COLORS: ROLE_COLORS, animate: animate, cancelAll: cancelAll };
});
