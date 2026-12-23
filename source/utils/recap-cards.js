/* 小红书 3:4（1080×1440）三图战报矢量渲染引擎（曜黑 / 纸白双主题）
 * 供 Web Canvas 2D 与小程序 Canvas 2D 共用；纯矢量绘图，零外部图片依赖。
 * 额外导出 anatomySvg / sparklineSvg 供 Web 完成页即时微可视化使用。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./recap'), require('./engine'));
  } else {
    root.GZRecapCards = factory(root.GZRecap, root.GZ);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Recap, GZ) {
  'use strict';

  var W = 1080, H = 1440, PAD = 64, INW = W - PAD * 2;
  var FONT_STACK = 'Inter, "Noto Sans SC", "PingFang SC", "Helvetica Neue", system-ui, -apple-system, sans-serif';

  var PALETTES = {
    dark: {
      id: 'dark',
      isDark: true,
      bg: '#121619',
      bgGlow: 'rgba(91,184,135,0.13)',
      gridDot: 'rgba(255,255,255,0.045)',
      card: '#161B1F',
      cardAlt: '#1D2429',
      border: '#263037',
      borderStrong: '#384650',
      ink: '#F5F7F8',
      ink2: '#C2CCD4',
      sub: '#9AA6B2',
      muted: '#7F8C98',
      mint: '#5BB887',
      mintBright: '#6EE7A8',
      mintMid: '#3C8E64',
      mintDim: '#214534',
      mintSoft: 'rgba(91,184,135,0.16)',
      mintTint: 'rgba(91,184,135,0.15)',
      mintGlow: 'rgba(110,231,168,0.28)',
      rust: '#FF7A45',
      rustSoft: 'rgba(255,122,69,0.18)',
      rustTint: 'rgba(255,122,69,0.16)',
      bodyBase: '#1F262C',
      bodyStroke: '#38444E',
      barTrack: '#222A30',
      chartFillTop: 'rgba(110,231,168,0.26)',
      chartFillBot: 'rgba(110,231,168,0.01)',
      badgeInk: '#121619'
    },
    light: {
      id: 'light',
      isDark: false,
      bg: '#F8F8F8',
      bgGlow: 'rgba(91,184,135,0.10)',
      gridDot: 'rgba(20,20,20,0.04)',
      card: '#FFFFFF',
      cardAlt: '#F3F3F4',
      border: '#E8E8EE',
      borderStrong: '#CBD0D8',
      ink: '#141414',
      ink2: '#374151',
      sub: '#6B7280',
      muted: '#6B7280',
      mint: '#5BB887',
      mintBright: '#2D8A5B',
      mintMid: '#8CCFA9',
      mintDim: '#D8F0E4',
      mintSoft: '#E3F4EB',
      mintTint: 'rgba(91,184,135,0.12)',
      mintGlow: 'rgba(91,184,135,0.22)',
      rust: '#E06A3C',
      rustSoft: '#FCEEE7',
      rustTint: 'rgba(224,106,60,0.12)',
      bodyBase: '#EBEBEF',
      bodyStroke: '#CBD0D8',
      barTrack: '#F3F3F4',
      chartFillTop: 'rgba(91,184,135,0.22)',
      chartFillBot: 'rgba(91,184,135,0.01)',
      badgeInk: '#141414'
    }
  };

  function paletteOf(theme) {
    return PALETTES[theme === 'light' ? 'light' : 'dark'];
  }
  function comma(n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); }
  function fmtW(w) { return GZ && GZ.fmtW ? GZ.fmtW(w) : String(Math.round((Number(w) || 0) * 10) / 10); }

  function setFont(ctx, size, weight) {
    ctx.font = (weight || 400) + ' ' + size + 'px ' + FONT_STACK;
  }
  function drawText(ctx, str, x, y, size, color, weight, align) {
    setFont(ctx, size, weight);
    ctx.fillStyle = color;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(String(str == null ? '' : str), x, y);
    ctx.textAlign = 'left';
  }
  function ellipsis(ctx, str, maxW) {
    str = String(str || '');
    if (ctx.measureText(str).width <= maxW) return str;
    var out = '';
    var chars = Array.from(str);
    for (var i = 0; i < chars.length; i++) {
      if (ctx.measureText(out + chars[i] + '…').width > maxW) break;
      out += chars[i];
    }
    return out + '…';
  }
  function wrapLines(ctx, str, maxW, maxLines) {
    var chars = Array.from(String(str || ''));
    var lines = [], cur = '';
    for (var i = 0; i < chars.length; i++) {
      var ch = chars[i];
      if (ch === '\n') { lines.push(cur); cur = ''; continue; }
      if (ctx.measureText(cur + ch).width > maxW && cur) {
        lines.push(cur); cur = ch;
      } else cur += ch;
    }
    if (cur) lines.push(cur);
    if (maxLines && lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      lines[maxLines - 1] = ellipsis(ctx, lines[maxLines - 1], maxW);
    }
    return lines;
  }
  function roundPath(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function fillRound(ctx, x, y, w, h, r, fill, stroke, lineW) {
    roundPath(ctx, x, y, w, h, r);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineW || 1.5; ctx.stroke(); }
  }
  function drawPill(ctx, text, x, y, opts) {
    opts = opts || {};
    var size = opts.size || 20;
    var weight = opts.weight || 600;
    var px = opts.px || 16;
    var h = opts.h || (size + 16);
    setFont(ctx, size, weight);
    var tw = Math.ceil(ctx.measureText(text).width);
    var pw = tw + px * 2;
    fillRound(ctx, x, y, pw, h, h / 2, opts.bg, opts.border, opts.border ? 1.5 : 0);
    drawText(ctx, text, x + px, y + Math.round((h - size) / 2) - 1, size, opts.color, weight);
    return pw;
  }

  function heatColor(level, P) {
    if (level >= 3) return P.mintBright;
    if (level === 2) return P.mint;
    if (level === 1) return P.mintDim;
    return P.bodyBase;
  }

  // ==================== 通用背景与页眉页脚 ====================
  function drawBackdrop(ctx, P, glowX, glowY) {
    ctx.fillStyle = P.bg;
    ctx.fillRect(0, 0, W, H);
    if (ctx.createRadialGradient) {
      var grd = ctx.createRadialGradient(glowX || W * 0.72, glowY || 360, 40, glowX || W * 0.72, glowY || 360, 620);
      grd.addColorStop(0, P.bgGlow);
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, W, H);
    }
    // 微妙工程点阵质感（仅在顶半部与边角若隐若现，增加精密运动仪表氛围）
    ctx.fillStyle = P.gridDot;
    for (var gx = 36; gx < W; gx += 44) {
      for (var gy = 36; gy < 420; gy += 44) {
        ctx.fillRect(gx, gy, 2.5, 2.5);
      }
    }
  }

  function drawHeader(ctx, P, recap, pageIdx, pageSub) {
    var planName = (recap.identity && recap.identity.name) ? recap.identity.name : '训练计划';
    var progName = (recap.identity && recap.identity.progName) ? recap.identity.progName : '';
    var pw = drawPill(ctx, planName, PAD, 50, {
      size: 20, weight: 700, px: 16, h: 36, bg: P.mintTint, color: P.mintBright
    });
    if (progName && progName !== planName) {
      drawText(ctx, progName, PAD + pw + 14, 58, 20, P.muted, 600);
    }
    // 右上角页码与日期
    var rightText = 'P' + pageIdx + '/3' + (pageSub ? ' · ' + pageSub : '');
    drawText(ctx, rightText, W - PAD, 58, 22, P.muted, 600, 'right');
    // 细分隔线
    ctx.fillStyle = P.border;
    ctx.fillRect(PAD, 108, INW, 1.5);
  }

  function drawFooter(ctx, P, leftText, rightText) {
    ctx.fillStyle = P.border;
    ctx.fillRect(PAD, 1304, INW, 1.5);
    setFont(ctx, 22, 400);
    var maxLeft = rightText ? INW - 260 : INW;
    var lines = wrapLines(ctx, leftText || '', maxLeft, 2);
    lines.forEach(function (ln, i) {
      drawText(ctx, ln, PAD, 1330 + i * 32, 22, P.muted, 400);
    });
    if (rightText) {
      drawText(ctx, rightText, W - PAD, 1332, 21, P.mint, 600, 'right');
    }
  }

  // ==================== 矢量前后双视角人体肌群热力图 ====================
  // 所有坐标定义在 200x340 标准化画布中，支持任意缩放与平移
  function buildAnatomyShapes() {
    return {
      front: {
        // 轮廓骨架（头、颈、躯干、四肢底色）
        head: { cx: 100, cy: 26, rx: 16, ry: 20 },
        neck: [[92, 44], [108, 44], [111, 58], [89, 58]],
        torsoBase: [[64, 62], [136, 62], [126, 158], [74, 158]],
        pelvis: [[74, 156], [126, 156], [130, 184], [100, 194], [70, 184]],
        // 肌肉分区（带 region 键）
        muscles: [
          // 肩（左右前中束）
          { r: 'shoulders', pts: [[64, 62], [46, 72], [44, 96], [62, 92], [69, 76]] },
          { r: 'shoulders', pts: [[136, 62], [154, 72], [156, 96], [138, 92], [131, 76]] },
          // 胸（左右胸大肌）
          { r: 'chest', pts: [[70, 66], [98, 68], [98, 102], [68, 99], [65, 82]] },
          { r: 'chest', pts: [[130, 66], [102, 68], [102, 102], [132, 99], [135, 82]] },
          // 核心（腹直肌 + 腹斜肌）
          { r: 'core', pts: [[78, 106], [122, 106], [119, 156], [81, 156]] },
          // 手臂（左右上臂 + 前臂）
          { r: 'arms', pts: [[44, 98], [60, 95], [56, 142], [40, 138]] },
          { r: 'arms', pts: [[156, 98], [140, 95], [144, 142], [160, 138]] },
          { r: 'arms', pts: [[40, 144], [55, 147], [46, 194], [33, 190]] },
          { r: 'arms', pts: [[160, 144], [145, 147], [154, 194], [167, 190]] },
          // 股四头（左右大腿前侧）
          { r: 'quads', pts: [[71, 184], [97, 194], [94, 260], [72, 258], [66, 218]] },
          { r: 'quads', pts: [[129, 184], [103, 194], [106, 260], [128, 258], [134, 218]] },
          // 小腿前侧（关联小腿区域）
          { r: 'calves', pts: [[73, 266], [92, 266], [88, 326], [76, 326]] },
          { r: 'calves', pts: [[127, 266], [108, 266], [112, 326], [124, 326]] }
        ]
      },
      back: {
        head: { cx: 100, cy: 26, rx: 16, ry: 20 },
        neck: [[92, 44], [108, 44], [111, 58], [89, 58]],
        torsoBase: [[64, 62], [136, 62], [126, 158], [74, 158]],
        pelvis: [[74, 156], [126, 156], [130, 184], [100, 194], [70, 184]],
        muscles: [
          // 肩后束
          { r: 'shoulders', pts: [[64, 62], [46, 72], [44, 96], [62, 92], [69, 76]] },
          { r: 'shoulders', pts: [[136, 62], [154, 72], [156, 96], [138, 92], [131, 76]] },
          // 背（斜方肌 + 背阔肌左右）
          { r: 'back', pts: [[84, 56], [116, 56], [131, 76], [100, 108], [69, 76]] },
          { r: 'back', pts: [[66, 86], [98, 110], [96, 152], [75, 146], [67, 116]] },
          { r: 'back', pts: [[134, 86], [102, 110], [104, 152], [125, 146], [133, 116]] },
          // 手臂（三头 + 后臂）
          { r: 'arms', pts: [[44, 98], [60, 95], [56, 142], [40, 138]] },
          { r: 'arms', pts: [[156, 98], [140, 95], [144, 142], [160, 138]] },
          { r: 'arms', pts: [[40, 144], [55, 147], [46, 194], [33, 190]] },
          { r: 'arms', pts: [[160, 144], [145, 147], [154, 194], [167, 190]] },
          // 臀与后链（臀大肌 + 腘绳肌）
          { r: 'glutes_ham', pts: [[72, 156], [99, 158], [98, 196], [70, 190]] },
          { r: 'glutes_ham', pts: [[128, 156], [101, 158], [102, 196], [130, 190]] },
          { r: 'glutes_ham', pts: [[71, 200], [96, 202], [93, 259], [73, 258]] },
          { r: 'glutes_ham', pts: [[129, 200], [104, 202], [107, 259], [127, 258]] },
          // 小腿（腓肠肌）
          { r: 'calves', pts: [[73, 266], [92, 266], [94, 294], [87, 326], [76, 326], [70, 294]] },
          { r: 'calves', pts: [[127, 266], [108, 266], [106, 294], [113, 326], [124, 326], [130, 294]] }
        ]
      }
    };
  }
  var ANATOMY = buildAnatomyShapes();

  function drawPolySmooth(ctx, pts, ox, oy, sx, sy) {
    if (!pts || pts.length < 3) return;
    ctx.beginPath();
    var n = pts.length;
    for (var i = 0; i < n; i++) {
      var prev = pts[(i - 1 + n) % n];
      var cur = pts[i];
      var next = pts[(i + 1) % n];
      var x0 = ox + (prev[0] + cur[0]) / 2 * sx;
      var y0 = oy + (prev[1] + cur[1]) / 2 * sy;
      var cx = ox + cur[0] * sx;
      var cy = oy + cur[1] * sy;
      var x1 = ox + (cur[0] + next[0]) / 2 * sx;
      var y1 = oy + (cur[1] + next[1]) / 2 * sy;
      if (i === 0) ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(cx, cy, x1, y1);
    }
    ctx.closePath();
  }

  function drawFigureCanvas(ctx, sideKey, ox, oy, w, h, byId, P) {
    var fig = ANATOMY[sideKey];
    var sx = w / 200, sy = h / 340;
    // 头
    ctx.beginPath();
    if (ctx.ellipse) {
      ctx.ellipse(ox + fig.head.cx * sx, oy + fig.head.cy * sy, fig.head.rx * sx, fig.head.ry * sy, 0, 0, Math.PI * 2);
    } else {
      ctx.arc(ox + fig.head.cx * sx, oy + fig.head.cy * sy, fig.head.rx * sx, 0, Math.PI * 2);
    }
    ctx.fillStyle = P.bodyBase;
    ctx.fill();
    ctx.strokeStyle = P.bodyStroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 颈部、躯干与骨盆底形
    [fig.neck, fig.torsoBase, fig.pelvis].forEach(function (poly) {
      drawPolySmooth(ctx, poly, ox, oy, sx, sy);
      ctx.fillStyle = P.bodyBase;
      ctx.fill();
    });

    // 各肌肉热力块
    fig.muscles.forEach(function (m) {
      var info = byId && byId[m.r];
      var lv = info ? info.level : 0;
      drawPolySmooth(ctx, m.pts, ox, oy, sx, sy);
      ctx.fillStyle = heatColor(lv, P);
      ctx.fill();
      ctx.strokeStyle = lv >= 2 ? P.bg : P.bodyStroke;
      ctx.lineWidth = lv >= 2 ? 2 : 1.2;
      ctx.stroke();
    });
  }

  // ==================== P1: 突破封面卡 ====================
  function drawP1Cover(ctx, recap, P) {
    drawBackdrop(ctx, P, W * 0.78, 320);
    drawHeader(ctx, P, recap, 1, recap.shortDate || '');

    var seqPrefix = recap.seqPrefix || '#';
    var seqText = seqPrefix + recap.seq;
    // 右侧巨型系列编号
    drawText(ctx, seqText, W - PAD, 128, 108, P.id === 'dark' ? 'rgba(245,247,248,0.14)' : 'rgba(20,20,20,0.09)', 700, 'right');
    var seqSub = recap.kind === 'day' ? ('本计划第 ' + recap.seq + ' 练') : (recap.kind === 'week' ? (recap.identity.rolling ? '本轮训练复盘' : '周度训练复盘') : '月度出勤复盘');
    drawText(ctx, seqSub, W - PAD, 240, 20, P.muted, 600, 'right');

    // 左侧身份与课次标题
    var kicker = recap.identity.name + ' · ' + recap.weekText + (recap.kind === 'day' && recap.matrix ? ' · ' + recap.matrix.weekDone + '/' + recap.matrix.weekTotal + ' 练' : '');
    setFont(ctx, 23, 500);
    drawText(ctx, ellipsis(ctx, kicker, INW - 220), PAD, 138, 23, P.mintBright, 600);
    setFont(ctx, 50, 700);
    drawText(ctx, ellipsis(ctx, recap.title, INW - 220), PAD, 180, 50, P.ink, 700);

    // ===== Hero 突破仪表主卡 =====
    var heroY = 286, heroH = 446;
    fillRound(ctx, PAD, heroY, INW, heroH, 28, P.card, P.border, 1.5);
    // 顶部细薄荷高光线
    fillRound(ctx, PAD + 28, heroY, 140, 4, 2, P.mintBright);

    var hl = recap.highlights && recap.highlights.primary ? recap.highlights.primary : { kind: 'steady', tag: '训练落盘', headline: recap.title, detail: '' };
    var isRustTag = hl.kind === 'pr' || hl.kind === 'upgrade';
    var tagW = drawPill(ctx, hl.tag || '今日高光', PAD + 32, heroY + 30, {
      size: 20, weight: 700, px: 16, h: 38,
      bg: isRustTag ? P.rustTint : P.mintTint,
      color: isRustTag ? P.rust : P.mintBright
    });
    if (recap.highlights && recap.highlights.vsSameDay) {
      var vs = recap.highlights.vsSameDay;
      drawPill(ctx, vs.shortText, PAD + 32 + tagW + 12, heroY + 30, {
        size: 19, weight: 600, px: 14, h: 38,
        bg: vs.up ? P.mintTint : P.cardAlt,
        color: vs.up ? P.mintBright : P.muted
      });
    }

    setFont(ctx, 38, 700);
    drawText(ctx, ellipsis(ctx, hl.headline || '', INW - 64), PAD + 32, heroY + 86, 38, P.ink, 700);
    if (hl.detail) {
      setFont(ctx, 22, 400);
      drawText(ctx, ellipsis(ctx, hl.detail, INW - 64), PAD + 32, heroY + 136, 22, P.muted, 400);
    }

    // 巨型容量与右侧三联 KPI
    var volY = heroY + 188;
    var volLabel = recap.kind === 'week' ? (recap.identity.rolling ? '本轮累计容量' : '本周累计容量') : recap.kind === 'month' ? '本月累计容量' : '本次训练容量';
    drawText(ctx, volLabel, PAD + 32, volY, 20, P.muted, 600);
    var volStr = comma(recap.volume);
    var volSz = 128;
    setFont(ctx, volSz, 700);
    while (volSz > 78 && ctx.measureText(volStr).width > 560) {
      volSz -= 8;
      setFont(ctx, volSz, 700);
    }
    drawText(ctx, volStr, PAD + 28, volY + 30, volSz, P.ink, 700);
    var vw = ctx.measureText(volStr).width;
    drawText(ctx, 'kg', PAD + 28 + vw + 14, volY + 30 + Math.round(volSz * 0.58), 36, P.muted, 700);

    // 右侧竖排统计胶囊
    var kpiX = W - PAD - 236, kpiW = 204;
    var kpis = [
      { k: '有效组数', v: recap.sets + ' 组', c: P.ink },
      { k: '加重突破', v: recap.adds > 0 ? (recap.adds + ' 项') : '平稳推进', c: recap.adds > 0 ? P.rust : P.ink2 }
    ];
    kpis.forEach(function (kp, idx) {
      var ky = volY + 16 + idx * 78;
      fillRound(ctx, kpiX, ky, kpiW, 66, 16, P.cardAlt, P.border, 1);
      drawText(ctx, kp.k, kpiX + 16, ky + 10, 17, P.muted, 500);
      drawText(ctx, kp.v, kpiX + 16, ky + 32, 24, kp.c, 700);
    });

    // 底部容量结构分段条（展示各动作占比构成）
    var segY = heroY + 372, segW = INW - 64, segH = 14;
    fillRound(ctx, PAD + 32, segY, segW, segH, 7, P.barTrack);
    var rows = (recap.rows || []).filter(function (r) { return Number(r.volume) > 0; });
    var totalV = Number(recap.volume) || 0;
    if (totalV > 0 && rows.length) {
      var sx = PAD + 32;
      var shades = [P.mintBright, P.mint, P.mintMid, P.mintDim, P.borderStrong];
      rows.slice(0, 5).forEach(function (r, i) {
        var rw = Math.max(8, Math.round(segW * (r.volume / totalV)) - 3);
        if (sx + rw > PAD + 32 + segW) rw = PAD + 32 + segW - sx;
        if (rw > 4) fillRound(ctx, sx, segY, rw, segH, 5, shades[i % shades.length]);
        sx += rw + 3;
      });
    }
    var segLabels = rows.slice(0, 3).map(function (r) {
      var pct = totalV > 0 ? Math.round(r.volume / totalV * 100) : 0;
      return r.name + ' ' + pct + '%';
    }).join('  ·  ');
    setFont(ctx, 19, 500);
    drawText(ctx, ellipsis(ctx, segLabels, segW), PAD + 32, segY + 26, 19, P.muted, 500);

    // ===== 中下部：双栏重点主项爬坡卡 =====
    var midY = 760, midH = 264;
    var curves = (recap.curves || []).slice(0, 2);
    if (curves.length) {
      var colW = curves.length === 1 ? INW : Math.floor((INW - 20) / 2);
      curves.forEach(function (cv, idx) {
        var cx = PAD + idx * (colW + 20);
        fillRound(ctx, cx, midY, colW, midH, 24, P.card, P.border, 1.5);
        var bText = cv.badge || '主项';
        setFont(ctx, 16, 600);
        var bW = Math.ceil(ctx.measureText(bText).width) + 24;
        setFont(ctx, 25, 700);
        drawText(ctx, ellipsis(ctx, cv.name, colW - 60 - bW), cx + 24, midY + 22, 25, P.ink, 700);
        drawPill(ctx, bText, cx + colW - 24 - bW, midY + 20, {
          size: 16, weight: 600, px: 12, h: 30, bg: P.cardAlt, color: P.muted
        });
        var wText = fmtW(cv.currentWeight) + ' kg';
        drawText(ctx, wText, cx + 24, midY + 64, 42, P.ink, 700);
        var nextHint = cv.added && cv.nextWeight && cv.nextWeight > cv.currentWeight
          ? ('加重 → 下次 ' + fmtW(cv.nextWeight) + ' kg')
          : (cv.deltaFromStart > 0 ? ('较起点 +' + fmtW(cv.deltaFromStart) + ' kg') : (cv.nextWeight ? '下次目标 ' + fmtW(cv.nextWeight) + ' kg' : '已记入本计划走势'));
        drawText(ctx, nextHint, cx + 24, midY + 118, 19, cv.added ? P.rust : P.mintBright, 600);
        drawMiniCurveCanvas(ctx, cv, cx + 24, midY + 154, colW - 48, 86, P);
      });
    } else {
      // 无负重主项时展示前 3 部位刺激条
      fillRound(ctx, PAD, midY, INW, midH, 24, P.card, P.border, 1.5);
      drawText(ctx, '今日部位刺激分布', PAD + 28, midY + 24, 24, P.ink, 700);
      (recap.muscles.ranked || []).slice(0, 3).forEach(function (m, i) {
        var ry = midY + 76 + i * 56;
        drawText(ctx, m.label, PAD + 28, ry, 22, P.ink, 600);
        drawText(ctx, m.sets + ' 组 · ' + m.share + '%', W - PAD - 28, ry, 21, P.mintBright, 700, 'right');
        fillRound(ctx, PAD + 148, ry + 8, INW - 360, 12, 6, P.barTrack);
        fillRound(ctx, PAD + 148, ry + 8, Math.max(16, Math.round((INW - 360) * m.share / 100)), 12, 6, P.mint);
      });
    }

    // ===== 底部高光条：社交印章（挑战达成/意外惊喜/周期通关/里程碑） / 挑战标杆 / 刺激摘要 =====
    var botY = 1052, botH = 220;
    fillRound(ctx, PAD, botY, INW, botH, 24, P.card, P.border, 1.5);
    var socialStamp = recap.highlights && recap.highlights.socialStamp;
    var challenge = recap.highlights && recap.highlights.challenge;
    var newBadge = recap.highlights && recap.highlights.newBadges && recap.highlights.newBadges[0];
    var nextGoal = recap.highlights && recap.highlights.nextGoal;
    if (socialStamp) {
      var warmStamp = socialStamp.kind === 'challenge' || socialStamp.kind === 'surprise';
      drawPill(ctx, socialStamp.tag || '训练纪念', PAD + 28, botY + 26, {
        size: 19, weight: 700, px: 16, h: 36,
        bg: warmStamp ? P.rustTint : P.mintTint,
        color: warmStamp ? P.rust : P.mintBright
      });
      setFont(ctx, 36, 700);
      drawText(ctx, ellipsis(ctx, socialStamp.title || '', INW - 56), PAD + 28, botY + 80, 36, P.ink, 700);
      setFont(ctx, 21, 400);
      drawText(ctx, ellipsis(ctx, socialStamp.desc || '由本机真实训练累计解锁', INW - 56), PAD + 28, botY + 134, 21, P.muted, 400);
    } else if (newBadge) {
      drawPill(ctx, '新解锁里程碑', PAD + 28, botY + 26, { size: 19, weight: 700, px: 16, h: 36, bg: P.mintTint, color: P.mintBright });
      drawText(ctx, newBadge.title, PAD + 28, botY + 80, 36, P.ink, 700);
      setFont(ctx, 21, 400);
      drawText(ctx, ellipsis(ctx, newBadge.desc || '由本机真实训练累计解锁', INW - 56), PAD + 28, botY + 134, 21, P.muted, 400);
    } else if (challenge && challenge.target > 0) {
      drawText(ctx, '挑战标杆 · ' + challenge.title, PAD + 28, botY + 26, 20, P.muted, 600);
      drawText(ctx, challenge.pct + '%', W - PAD - 28, botY + 24, 28, P.mintBright, 700, 'right');
      drawText(ctx, challenge.title, PAD + 28, botY + 66, 32, P.ink, 700);
      fillRound(ctx, PAD + 28, botY + 122, INW - 56, 16, 8, P.barTrack);
      fillRound(ctx, PAD + 28, botY + 122, Math.max(24, Math.round((INW - 56) * Math.min(100, challenge.pct) / 100)), 16, 8, P.mintBright);
      setFont(ctx, 21, 500);
      drawText(ctx, ellipsis(ctx, challenge.progressText, INW - 56), PAD + 28, botY + 156, 21, P.muted, 500);
    } else if (nextGoal && nextGoal.pct >= 85) {
      drawText(ctx, '即将解锁 · ' + nextGoal.title, PAD + 28, botY + 26, 20, P.muted, 600);
      drawText(ctx, nextGoal.pct + '%', W - PAD - 28, botY + 24, 28, P.mintBright, 700, 'right');
      drawText(ctx, nextGoal.title, PAD + 28, botY + 66, 32, P.ink, 700);
      fillRound(ctx, PAD + 28, botY + 122, INW - 56, 16, 8, P.barTrack);
      fillRound(ctx, PAD + 28, botY + 122, Math.max(24, Math.round((INW - 56) * Math.min(100, nextGoal.pct) / 100)), 16, 8, P.mintBright);
      drawText(ctx, nextGoal.summary, PAD + 28, botY + 156, 21, P.muted, 500);
    } else {
      var mHead = recap.kind === 'week' ? (recap.identity.rolling ? '本轮肌群刺激焦点' : '本周肌群刺激焦点') : recap.kind === 'month' ? '本月肌群刺激焦点' : '今日肌群刺激焦点';
      drawText(ctx, mHead, PAD + 28, botY + 26, 20, P.muted, 600);
      drawText(ctx, recap.muscles.activeCount + ' 个部位 · 共 ' + recap.muscles.totalSets + ' 组', W - PAD - 28, botY + 26, 20, P.mintBright, 600, 'right');
      var topM = (recap.muscles.ranked || []).slice(0, 4);
      var px = PAD + 28;
      topM.forEach(function (m) {
        var pw = drawPill(ctx, m.label + ' ' + m.sets + '组', px, botY + 76, {
          size: 22, weight: 700, px: 18, h: 46,
          bg: m.level >= 3 ? P.mintTint : P.cardAlt,
          color: m.level >= 3 ? P.mintBright : P.ink
        });
        px += pw + 12;
      });
      drawText(ctx, '累计完成 ' + recap.totalSessions + ' 练 · 累计容量 ' + comma(recap.cumVolume) + ' kg', PAD + 28, botY + 152, 21, P.muted, 500);
    }

    drawFooter(ctx, P, recap.honestFun, '右滑看部位热力 ›');
  }

  function drawMiniCurveCanvas(ctx, cv, x, y, w, h, P) {
    var pts = (cv.points || []).slice();
    if (!pts.length) return;
    var vals = pts.map(function (p) { return p.weight; });
    if (cv.nextWeight) vals.push(cv.nextWeight);
    var minV = Math.min.apply(null, vals);
    var maxV = Math.max.apply(null, vals);
    var span = Math.max(2.5, maxV - minV);
    minV = Math.max(0, minV - span * 0.25);
    maxV = maxV + span * 0.2;
    var totalN = pts.length + (cv.nextWeight ? 1 : 0);
    var padX = 12, padY = 12;
    var plotW = w - padX * 2, plotH = h - padY * 2;
    function ptXY(idx, val) {
      var tx = totalN <= 1 ? x + padX + plotW * 0.5 : x + padX + plotW * (idx / (totalN - 1));
      var ty = y + padY + plotH * (1 - (val - minV) / Math.max(1, maxV - minV));
      return [tx, ty];
    }

    // 柔和填充
    if (pts.length >= 2) {
      ctx.beginPath();
      pts.forEach(function (p, i) {
        var xy = ptXY(i, p.weight);
        if (i === 0) ctx.moveTo(xy[0], xy[1]);
        else ctx.lineTo(xy[0], xy[1]);
      });
      var lastXY = ptXY(pts.length - 1, pts[pts.length - 1].weight);
      var firstXY = ptXY(0, pts[0].weight);
      ctx.lineTo(lastXY[0], y + h);
      ctx.lineTo(firstXY[0], y + h);
      ctx.closePath();
      if (ctx.createLinearGradient) {
        var lg = ctx.createLinearGradient(0, y, 0, y + h);
        lg.addColorStop(0, P.chartFillTop);
        lg.addColorStop(1, P.chartFillBot);
        ctx.fillStyle = lg;
      } else ctx.fillStyle = P.mintTint;
      ctx.fill();

      // 实线
      ctx.beginPath();
      pts.forEach(function (p, i) {
        var xy = ptXY(i, p.weight);
        if (i === 0) ctx.moveTo(xy[0], xy[1]);
        else ctx.lineTo(xy[0], xy[1]);
      });
      ctx.strokeStyle = P.mintBright;
      ctx.lineWidth = 3.5;
      ctx.stroke();
    }

    // 虚线预告下次
    if (cv.nextWeight && pts.length) {
      var a = ptXY(pts.length - 1, pts[pts.length - 1].weight);
      var b = ptXY(pts.length, cv.nextWeight);
      ctx.save();
      if (ctx.setLineDash) ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.strokeStyle = cv.added ? P.rust : P.muted;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
      ctx.beginPath();
      ctx.arc(b[0], b[1], 5, 0, Math.PI * 2);
      ctx.fillStyle = P.card;
      ctx.fill();
      ctx.strokeStyle = cv.added ? P.rust : P.muted;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    // 节点
    pts.forEach(function (p, i) {
      var xy = ptXY(i, p.weight);
      if (p.isToday || i === pts.length - 1) {
        ctx.beginPath();
        ctx.arc(xy[0], xy[1], 10, 0, Math.PI * 2);
        ctx.fillStyle = P.mintGlow;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(xy[0], xy[1], 5.5, 0, Math.PI * 2);
        ctx.fillStyle = P.mintBright;
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(xy[0], xy[1], 3.5, 0, Math.PI * 2);
        ctx.fillStyle = P.mint;
        ctx.fill();
      }
    });
  }

  // ==================== P2: 部位热力与负荷拆解卡 ====================
  function drawP2Body(ctx, recap, P) {
    drawBackdrop(ctx, P, W * 0.28, 360);
    drawHeader(ctx, P, recap, 2, '部位热力与负荷');

    drawText(ctx, recap.title, PAD, 128, 42, P.ink, 700);
    drawText(ctx, '总有效 ' + recap.sets + ' 组 · ' + comma(recap.volume) + ' kg', W - PAD, 140, 23, P.mintBright, 700, 'right');

    // ===== 上半部：人体前后双视角肌群热力图 + 右侧部位排行 =====
    var anaY = 196, anaH = 446;
    fillRound(ctx, PAD, anaY, INW, anaH, 28, P.card, P.border, 1.5);

    // 左侧双人体剪影（正面 + 背面）
    var figW = 200, figH = 340;
    drawFigureCanvas(ctx, 'front', PAD + 34, anaY + 34, figW, figH, recap.muscles.byId, P);
    drawFigureCanvas(ctx, 'back', PAD + 256, anaY + 34, figW, figH, recap.muscles.byId, P);
    drawText(ctx, '正面 FRONT', PAD + 34 + figW / 2, anaY + 386, 18, P.muted, 600, 'center');
    drawText(ctx, '背面 BACK', PAD + 256 + figW / 2, anaY + 386, 18, P.muted, 600, 'center');

    // 中间竖分隔线
    ctx.fillStyle = P.border;
    ctx.fillRect(PAD + 492, anaY + 32, 1.5, anaH - 64);

    // 右侧部位组数榜单
    var rx = PAD + 522, rw = INW - 552;
    drawText(ctx, '主要刺激部位', rx, anaY + 30, 22, P.ink, 700);
    drawText(ctx, '按真实有效组数', rx + rw, anaY + 32, 18, P.muted, 500, 'right');

    var ranked = (recap.muscles.ranked || []).slice(0, 5);
    if (!ranked.length) {
      drawText(ctx, '本次记录以有氧或未分类动作为主', rx, anaY + 110, 21, P.muted, 400);
    } else {
      var maxS = ranked[0].sets || 1;
      ranked.forEach(function (m, idx) {
        var my = anaY + 78 + idx * 62;
        drawText(ctx, m.label, rx, my, 23, P.ink, 700);
        drawText(ctx, m.sets + ' 组 · ' + m.share + '%', rx + rw, my + 2, 20, m.level >= 3 ? P.mintBright : P.ink2, 700, 'right');
        fillRound(ctx, rx, my + 34, rw, 10, 5, P.barTrack);
        var bw = Math.max(14, Math.round(rw * (m.sets / maxS)));
        fillRound(ctx, rx, my + 34, bw, 10, 5, heatColor(m.level, P));
      });
    }

    // 热力图例（右下角）
    var legY = anaY + anaH - 46;
    drawText(ctx, '热力', rx, legY, 17, P.muted, 500);
    var levels = [
      { lv: 0, t: '未练' }, { lv: 1, t: '低' }, { lv: 2, t: '中' }, { lv: 3, t: '高' }
    ];
    var lx = rx + 52;
    levels.forEach(function (item) {
      fillRound(ctx, lx, legY + 2, 16, 16, 4, heatColor(item.lv, P), item.lv === 0 ? P.bodyStroke : null, 1);
      drawText(ctx, item.t, lx + 22, legY, 17, P.muted, 500);
      lx += 74;
    });

    // ===== 下半部：动作课次明细 + 单组微型柱谱 =====
    var listY = 668, listH = 610;
    fillRound(ctx, PAD, listY, INW, listH, 28, P.card, P.border, 1.5);
    var secT = recap.kind === 'day' ? '动作编排与单组负荷谱' : '各课次负荷与结构拆解';
    drawText(ctx, secT, PAD + 28, listY + 26, 23, P.ink, 700);
    drawText(ctx, '按实际顺序 · 柱高=单组容量', W - PAD - 28, listY + 29, 18, P.muted, 500, 'right');

    var rows = (recap.rows || []).slice(0, 6);
    var maxSetVol = 1;
    rows.forEach(function (r) {
      (r.setVols || []).forEach(function (v) { if (v > maxSetVol) maxSetVol = v; });
    });
    var pitch = rows.length ? Math.min(86, Math.floor((listH - 96) / rows.length)) : 86;
    rows.forEach(function (r, idx) {
      var ry = listY + 78 + idx * pitch;
      if (idx > 0) {
        ctx.fillStyle = P.border;
        ctx.fillRect(PAD + 28, ry - 10, INW - 56, 1);
      }
      // 左侧动作名与组次
      var nameMaxW = 360;
      setFont(ctx, 25, 700);
      var dispName = ellipsis(ctx, r.name, r.added ? nameMaxW - 64 : nameMaxW);
      drawText(ctx, dispName, PAD + 28, ry + 4, 25, P.ink, 700);
      if (r.added) {
        var nw = ctx.measureText(dispName).width;
        drawPill(ctx, '加重', PAD + 28 + nw + 10, ry + 3, {
          size: 16, weight: 700, px: 10, h: 26, bg: P.rustTint, color: P.rust
        });
      }
      setFont(ctx, 19, 400);
      drawText(ctx, ellipsis(ctx, r.metaLine || '', 380), PAD + 28, ry + 38, 19, P.muted, 400);

      // 中间单组柱谱
      var bars = (r.setVols || []).slice(0, 8);
      var sparkX = PAD + 432, sparkW = 228, sparkH = Math.min(46, pitch - 26);
      var sparkBaseY = ry + 10 + sparkH;
      if (bars.length) {
        var gap = 5;
        var bw = Math.min(24, Math.max(8, Math.floor((sparkW - gap * (bars.length - 1)) / bars.length)));
        var totalBW = bars.length * bw + (bars.length - 1) * gap;
        var bx0 = sparkX + Math.round((sparkW - totalBW) / 2);
        bars.forEach(function (sv, bi) {
          var ratio = maxSetVol > 0 ? sv / maxSetVol : 0;
          var bh = Math.max(6, Math.round(sparkH * ratio));
          var isPeak = ratio >= 0.8;
          fillRound(ctx, bx0 + bi * (bw + gap), sparkBaseY - bh, bw, bh, 4, isPeak ? P.mintBright : (ratio >= 0.45 ? P.mint : P.mintDim));
        });
      }

      // 右侧动作容量与下次重量
      drawText(ctx, comma(r.volume) + ' kg', W - PAD - 28, ry + 4, 27, P.ink, 700, 'right');
      var subR = r.nextWeight ? ('下次 ' + fmtW(r.nextWeight) + ' kg') : (r.sets ? (r.sets + ' 组') : '');
      if (subR) drawText(ctx, subR, W - PAD - 28, ry + 38, 18, r.added ? P.rust : P.muted, 600, 'right');
    });

    drawFooter(ctx, P, '肌群热力按动作库解剖分类与真实有效组数着色，无主观估算。', '右滑看计划走势 ›');
  }

  // ==================== P3: 计划周期与力量走势卡 ====================
  function drawP3Cycle(ctx, recap, P) {
    drawBackdrop(ctx, P, W * 0.5, 860);
    drawHeader(ctx, P, recap, 3, '计划周期与力量走势');

    drawText(ctx, recap.identity.fullLabel, PAD, 128, 40, P.ink, 700);
    drawText(ctx, '累计 ' + recap.totalSessions + ' 练', W - PAD, 138, 24, P.mintBright, 700, 'right');

    // ===== 上半部：计划周期出勤点阵 =====
    var matY = 194, matH = 426;
    fillRound(ctx, PAD, matY, INW, matH, 28, P.card, P.border, 1.5);
    var mat = recap.matrix || { dayIds: [], rows: [], weekDone: 0, weekTotal: 0 };
    drawText(ctx, '周期出勤矩阵', PAD + 28, matY + 26, 23, P.ink, 700);
    var matSub = recap.kind === 'month'
      ? (recap.weekText + ' · 本月出勤 ' + (recap.seq || 0) + ' 练')
      : (recap.weekText + ' · 已完成 ' + mat.weekDone + '/' + Math.max(1, mat.weekTotal));
    drawText(ctx, matSub, W - PAD - 28, matY + 29, 19, P.muted, 600, 'right');

    var cols = mat.dayIds.length || 4;
    var rows = mat.rows || [];
    var labelColW = 76;
    var gridX = PAD + 28 + labelColW;
    var gridW = INW - 56 - labelColW;
    var cellGap = 10;
    var cellW = Math.floor((gridW - cellGap * (cols - 1)) / cols);
    var headerY = matY + 74;

    // 列头（A1 B1 A2 B2 或各计划实际训练日）
    mat.dayIds.forEach(function (did, ci) {
      drawText(ctx, did, gridX + ci * (cellW + cellGap) + cellW / 2, headerY, 20, P.muted, 700, 'center');
    });

    var gridTop = headerY + 34;
    var availGridH = 204;
    var rowCount = Math.max(1, rows.length);
    var rowGap = 10;
    var cellH = Math.min(42, Math.floor((availGridH - rowGap * (rowCount - 1)) / rowCount));
    var usedGridH = rowCount * cellH + (rowCount - 1) * rowGap;
    gridTop += Math.max(0, Math.floor((availGridH - usedGridH) / 2));

    rows.forEach(function (rw, ri) {
      var ry = gridTop + ri * (cellH + rowGap);
      drawText(ctx, rw.label, PAD + 28, ry + Math.round((cellH - 19) / 2), 19, rw.week === mat.focusWeek ? P.ink : P.muted, rw.week === mat.focusWeek ? 700 : 500);
      rw.cells.forEach(function (cell, ci) {
        var cx = gridX + ci * (cellW + cellGap);
        if (cell.status === 'today') {
          fillRound(ctx, cx, ry, cellW, cellH, 9, P.mintBright, P.ink, 2);
          drawText(ctx, '本次', cx + cellW / 2, ry + Math.round((cellH - 16) / 2), 16, P.badgeInk, 700, 'center');
        } else if (cell.status === 'done') {
          fillRound(ctx, cx, ry, cellW, cellH, 9, P.mint);
        } else if (cell.status === 'deload') {
          fillRound(ctx, cx, ry, cellW, cellH, 9, P.mintDim, P.mint, 1.5);
          drawText(ctx, '减载', cx + cellW / 2, ry + Math.round((cellH - 15) / 2), 15, P.mintBright, 600, 'center');
        } else if (cell.status === 'next') {
          fillRound(ctx, cx, ry, cellW, cellH, 9, P.cardAlt, P.mint, 1.5);
          drawText(ctx, '下练', cx + cellW / 2, ry + Math.round((cellH - 15) / 2), 15, P.mint, 600, 'center');
        } else {
          fillRound(ctx, cx, ry, cellW, cellH, 9, P.cardAlt, P.border, 1);
        }
      });
    });

    // 底部 3 联计划累计 KPI
    var sumY = matY + matH - 94;
    var sumW = Math.floor((INW - 56 - 24) / 3);
    var sumItems = [
      { k: '截至本次累计容量', v: comma(recap.cumVolume) + ' kg', c: P.ink },
      { k: '累计达成加重', v: recap.cumAdds + ' 次', c: recap.cumAdds > 0 ? P.rust : P.ink },
      { k: '进阶规则', v: recap.identity.progName, c: P.mintBright }
    ];
    sumItems.forEach(function (it, idx) {
      var sx = PAD + 28 + idx * (sumW + 12);
      fillRound(ctx, sx, sumY, sumW, 70, 16, P.cardAlt, P.border, 1);
      drawText(ctx, it.k, sx + 16, sumY + 11, 16, P.muted, 500);
      setFont(ctx, 23, 700);
      drawText(ctx, ellipsis(ctx, it.v, sumW - 32), sx + 16, sumY + 35, 23, it.c, 700);
    });

    // ===== 下半部：核心主项力量爬坡曲线 =====
    var chartY = 646, chartH = 632;
    fillRound(ctx, PAD, chartY, INW, chartH, 28, P.card, P.border, 1.5);
    drawText(ctx, '主项力量爬坡走势', PAD + 28, chartY + 26, 23, P.ink, 700);
    drawText(ctx, '实线=已记录工作重量 · 虚线=下次计划', W - PAD - 28, chartY + 29, 18, P.muted, 500, 'right');

    var curves = (recap.curves || []).slice(0, 2);
    if (!curves.length) {
      drawText(ctx, '完成更多负重主项训练后，这里将自动呈现力量爬坡曲线。', PAD + 28, chartY + 120, 23, P.muted, 400);
    } else {
      var eachH = curves.length === 1 ? (chartH - 104) : Math.floor((chartH - 120) / 2);
      curves.forEach(function (cv, idx) {
        var cy = chartY + 76 + idx * (eachH + 18);
        drawDetailedCurvePanel(ctx, cv, PAD + 28, cy, INW - 56, eachH, P, recap.identity.rolling);
      });
    }

    drawFooter(ctx, P, '数据仅来源于本计划的真实训练记录，计划间彼此独立。', '3/3');
  }

  function drawDetailedCurvePanel(ctx, cv, x, y, w, h, P, rolling) {
    fillRound(ctx, x, y, w, h, 20, P.cardAlt, P.border, 1);
    drawText(ctx, cv.name, x + 22, y + 18, 25, P.ink, 700);
    setFont(ctx, 25, 700);
    var nw = Math.ceil(ctx.measureText(cv.name).width);
    drawPill(ctx, cv.badge || '主项', x + 22 + nw + 12, y + 17, {
      size: 16, weight: 600, px: 11, h: 28, bg: P.card, color: P.muted
    });

    var rightStr = cv.deltaFromStart > 0
      ? ('较起点 +' + fmtW(cv.deltaFromStart) + ' kg')
      : (cv.points.length <= 1 ? '首记基准 ' + fmtW(cv.currentWeight) + ' kg' : '当前 ' + fmtW(cv.currentWeight) + ' kg');
    drawText(ctx, rightStr, x + w - 22, y + 20, 21, cv.deltaFromStart > 0 ? P.mintBright : P.ink2, 700, 'right');

    var pts = cv.points || [];
    var vals = pts.map(function (p) { return p.weight; });
    if (cv.nextWeight) vals.push(cv.nextWeight);
    var minV = Math.min.apply(null, vals);
    var maxV = Math.max.apply(null, vals);
    var span = Math.max(5, maxV - minV);
    minV = Math.max(0, Math.floor((minV - span * 0.25) / 2.5) * 2.5);
    maxV = Math.ceil((maxV + span * 0.25) / 2.5) * 2.5;

    var plotX = x + 76, plotY = y + 66, plotW = w - 114, plotH = h - 110;
    // 水平参考线（3 条）
    for (var gi = 0; gi <= 2; gi++) {
      var gy = plotY + plotH * (gi / 2);
      var gv = Math.round((maxV - (maxV - minV) * (gi / 2)) * 10) / 10;
      ctx.fillStyle = P.border;
      ctx.fillRect(plotX, gy, plotW, 1);
      drawText(ctx, fmtW(gv), plotX - 12, gy - 9, 17, P.muted, 500, 'right');
    }

    var totalN = pts.length + (cv.nextWeight ? 1 : 0);
    function ptXY(idx, val) {
      var tx = totalN <= 1 ? plotX + plotW * 0.5 : plotX + plotW * (idx / (totalN - 1));
      var ty = plotY + plotH * (1 - (val - minV) / Math.max(1, maxV - minV));
      return [tx, ty];
    }

    if (pts.length >= 2) {
      ctx.beginPath();
      pts.forEach(function (p, i) {
        var xy = ptXY(i, p.weight);
        if (i === 0) ctx.moveTo(xy[0], xy[1]);
        else ctx.lineTo(xy[0], xy[1]);
      });
      var lxy = ptXY(pts.length - 1, pts[pts.length - 1].weight);
      var fxy = ptXY(0, pts[0].weight);
      ctx.lineTo(lxy[0], plotY + plotH);
      ctx.lineTo(fxy[0], plotY + plotH);
      ctx.closePath();
      if (ctx.createLinearGradient) {
        var lg = ctx.createLinearGradient(0, plotY, 0, plotY + plotH);
        lg.addColorStop(0, P.chartFillTop);
        lg.addColorStop(1, P.chartFillBot);
        ctx.fillStyle = lg;
      } else ctx.fillStyle = P.mintTint;
      ctx.fill();

      ctx.beginPath();
      pts.forEach(function (p, i) {
        var xy = ptXY(i, p.weight);
        if (i === 0) ctx.moveTo(xy[0], xy[1]);
        else ctx.lineTo(xy[0], xy[1]);
      });
      ctx.strokeStyle = P.mintBright;
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    if (cv.nextWeight && pts.length) {
      var a = ptXY(pts.length - 1, pts[pts.length - 1].weight);
      var b = ptXY(pts.length, cv.nextWeight);
      ctx.save();
      if (ctx.setLineDash) ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.strokeStyle = cv.added ? P.rust : P.muted;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
      ctx.beginPath();
      ctx.arc(b[0], b[1], 6, 0, Math.PI * 2);
      ctx.fillStyle = P.cardAlt;
      ctx.fill();
      ctx.strokeStyle = cv.added ? P.rust : P.muted;
      ctx.lineWidth = 3;
      ctx.stroke();
      drawText(ctx, fmtW(cv.nextWeight), b[0], b[1] - 26, 17, cv.added ? P.rust : P.muted, 700, 'center');
      drawText(ctx, '下次', b[0], plotY + plotH + 10, 16, cv.added ? P.rust : P.muted, 600, 'center');
    }

    pts.forEach(function (p, i) {
      var xy = ptXY(i, p.weight);
      var isLast = p.isToday || i === pts.length - 1;
      if (isLast) {
        ctx.beginPath();
        ctx.arc(xy[0], xy[1], 13, 0, Math.PI * 2);
        ctx.fillStyle = P.mintGlow;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(xy[0], xy[1], 6.5, 0, Math.PI * 2);
        ctx.fillStyle = P.mintBright;
        ctx.fill();
        drawText(ctx, fmtW(p.weight) + 'kg', xy[0], xy[1] - 30, 18, P.ink, 700, 'center');
      } else {
        ctx.beginPath();
        ctx.arc(xy[0], xy[1], 4.5, 0, Math.PI * 2);
        ctx.fillStyle = P.mint;
        ctx.fill();
      }
      var showLabel = isLast || i === 0 || (pts.length <= 5) || (i % 2 === 0);
      if (showLabel) {
        drawText(ctx, rolling ? p.week + '轮' : 'W' + p.week, xy[0], plotY + plotH + 10, 16, isLast ? P.ink : P.muted, isLast ? 700 : 500, 'center');
      }
    });
  }

  // ==================== 单枚成就纪念卡（3:4 社交海报） ====================
  async function drawBadgeCard(canvas, item, themeId) {
    if (!canvas || !item) return null;
    var theme = Recap.normTheme(themeId);
    var P = paletteOf(theme);
    canvas.width = W;
    canvas.height = H;
    var ctx = canvas.getContext('2d');
    var warm = item.kind === 'surprise' || item.kind === 'challenge';
    var acc = warm ? P.rust : P.mintBright;
    var accSoft = warm ? P.rustSoft : P.mintSoft;
    var accInk = warm ? P.rust : P.mint;

    drawBackdrop(ctx, P, W / 2, 470);

    // 顶部眉标与日期
    var tagText = item.tag || (item.kind === 'surprise' ? '意外惊喜' : item.kind === 'cycle' ? '周期通关' : '成就纪念');
    drawPill(ctx, tagText, PAD, 88, { size: 22, bg: accSoft, color: accInk, px: 20, h: 42 });
    var dateStr = item.date ? String(item.date).replace(/-/g, '.') : '';
    if (dateStr) {
      drawText(ctx, dateStr, W - PAD, 98, 24, P.muted, 600, 'right');
    }

    // 中央纪念徽章圆环与柔和底光
    var cx = W / 2, cy = 470;
    if (ctx.createRadialGradient) {
      var rad = ctx.createRadialGradient(cx, cy, 40, cx, cy, 240);
      rad.addColorStop(0, warm ? (P.isDark ? 'rgba(240,122,72,0.22)' : 'rgba(216,78,29,0.16)') : P.mintGlow);
      rad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rad;
      ctx.beginPath();
      ctx.arc(cx, cy, 240, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.beginPath();
    ctx.arc(cx, cy, 152, 0, Math.PI * 2);
    ctx.fillStyle = P.card;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = acc;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, 134, 0, Math.PI * 2);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = P.border;
    ctx.stroke();

    ctx.save();
    setFont(ctx, 132, 600);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = P.ink;
    ctx.fillText(String(item.e || '🏅'), cx, cy + 8);
    ctx.restore();

    // 标题与说明
    setFont(ctx, 62, 700);
    var titleLines = wrapLines(ctx, String(item.title || '成就达成'), W - PAD * 2 - 40, 2);
    var ty = 678;
    titleLines.forEach(function (ln) {
      drawText(ctx, ln, cx, ty, 62, P.ink, 700, 'center');
      ty += 78;
    });

    var descText = String(item.desc || '');
    if (descText) {
      setFont(ctx, 28, 500);
      var descLines = wrapLines(ctx, descText, W - PAD * 2 - 80, 3);
      var dy = ty + 18;
      descLines.forEach(function (ln) {
        drawText(ctx, ln, cx, dy, 28, P.sub, 500, 'center');
        dy += 42;
      });
    }

    // 底部真实纪录事实卡
    var cardY = 980, cardH = 228;
    fillRound(ctx, PAD, cardY, W - PAD * 2, cardH, 32, P.card, P.border, 2);
    drawPill(ctx, '真实纪录', PAD + 36, cardY + 34, { size: 20, bg: accSoft, color: accInk, px: 16, h: 36 });
    if (item.seq) {
      drawText(ctx, '终身第 #' + item.seq + ' 练达成', W - PAD - 36, cardY + 42, 22, P.muted, 600, 'right');
    }
    var factText = String(item.fact || (dateStr ? ('于 ' + dateStr + ' 点亮这枚纪念') : '每一步真实记录都算数'));
    setFont(ctx, 34, 700);
    var factLines = wrapLines(ctx, factText, W - PAD * 2 - 72, 2);
    var fy = cardY + 104;
    factLines.forEach(function (ln) {
      drawText(ctx, ln, PAD + 36, fy, 34, P.ink, 700, 'left');
      fy += 46;
    });

    // 底部署名（仅展示用户自己填写的名片，不印产品名）
    var prof = item.profile || {};
    var sigParts = [];
    if (prof.name) sigParts.push(prof.name);
    if (prof.handle) sigParts.push(prof.handle);
    if (sigParts.length) {
      drawText(ctx, sigParts.join(' · '), cx, H - 108, 24, P.muted, 500, 'center');
    } else if (prof.signature) {
      drawText(ctx, prof.signature, cx, H - 108, 24, P.muted, 500, 'center');
    }

    return { w: W, h: H, kind: 'badge', theme: theme };
  }

  // ==================== 统一绘图入口 ====================
  async function drawRecapCard(canvas, recap, pageId, themeId) {
    if (!canvas || !recap) return null;
    var page = Recap.normPage(pageId);
    var theme = Recap.normTheme(themeId);
    var P = paletteOf(theme);
    canvas.width = W;
    canvas.height = H;
    var ctx = canvas.getContext('2d');
    if (page === 'body') drawP2Body(ctx, recap, P);
    else if (page === 'cycle') drawP3Cycle(ctx, recap, P);
    else drawP1Cover(ctx, recap, P);
    return { w: W, h: H, page: page, theme: theme };
  }

  // ==================== Web 完成页内联 SVG 生成器 ====================
  function polyToSvgPath(pts) {
    var n = pts.length;
    var d = '';
    for (var i = 0; i < n; i++) {
      var prev = pts[(i - 1 + n) % n];
      var cur = pts[i];
      var next = pts[(i + 1) % n];
      var x0 = ((prev[0] + cur[0]) / 2).toFixed(1);
      var y0 = ((prev[1] + cur[1]) / 2).toFixed(1);
      var x1 = ((cur[0] + next[0]) / 2).toFixed(1);
      var y1 = ((cur[1] + next[1]) / 2).toFixed(1);
      d += (i === 0 ? 'M' + x0 + ' ' + y0 : '') + ' Q' + cur[0] + ' ' + cur[1] + ' ' + x1 + ' ' + y1;
    }
    return d + ' Z';
  }

  function anatomySvg(muscles, themeId) {
    var P = paletteOf(themeId || 'light');
    var byId = (muscles && muscles.byId) || {};
    function renderOne(sideKey, offsetX) {
      var fig = ANATOMY[sideKey];
      var s = '<g transform="translate(' + offsetX + ',0)">';
      s += '<ellipse cx="' + fig.head.cx + '" cy="' + fig.head.cy + '" rx="' + fig.head.rx + '" ry="' + fig.head.ry + '" fill="' + P.bodyBase + '" stroke="' + P.bodyStroke + '" stroke-width="2"/>';
      [fig.neck, fig.torsoBase, fig.pelvis].forEach(function (poly) {
        s += '<path d="' + polyToSvgPath(poly) + '" fill="' + P.bodyBase + '"/>';
      });
      fig.muscles.forEach(function (m) {
        var lv = (byId[m.r] && byId[m.r].level) || 0;
        var fill = heatColor(lv, P);
        var stroke = lv >= 2 ? P.card : P.bodyStroke;
        s += '<path d="' + polyToSvgPath(m.pts) + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + (lv >= 2 ? 2.4 : 1.5) + '"/>';
      });
      s += '</g>';
      return s;
    }
    return '<svg viewBox="0 0 416 340" class="fin-ana-svg" aria-hidden="true">' + renderOne('front', 0) + renderOne('back', 216) + '</svg>';
  }

  function sparklineSvg(cv, themeId) {
    if (!cv || !cv.points || !cv.points.length) return '';
    var P = paletteOf(themeId || 'light');
    var pts = cv.points;
    var vals = pts.map(function (p) { return p.weight; });
    if (cv.nextWeight) vals.push(cv.nextWeight);
    var minV = Math.min.apply(null, vals);
    var maxV = Math.max.apply(null, vals);
    var span = Math.max(2.5, maxV - minV);
    minV = Math.max(0, minV - span * 0.25);
    maxV = maxV + span * 0.25;
    var W0 = 180, H0 = 66, px = 12, py = 10;
    var totalN = pts.length + (cv.nextWeight ? 1 : 0);
    function xy(i, v) {
      var x = totalN <= 1 ? W0 / 2 : px + (W0 - px * 2) * (i / (totalN - 1));
      var y = py + (H0 - py * 2) * (1 - (v - minV) / Math.max(1, maxV - minV));
      return [Number(x.toFixed(1)), Number(y.toFixed(1))];
    }
    var coords = pts.map(function (p, i) { return xy(i, p.weight); });
    var lineD = coords.map(function (c, i) { return (i === 0 ? 'M' : 'L') + c[0] + ' ' + c[1]; }).join(' ');
    var areaD = coords.length >= 2 ? (lineD + ' L' + coords[coords.length - 1][0] + ' ' + H0 + ' L' + coords[0][0] + ' ' + H0 + ' Z') : '';
    var svg = '<svg viewBox="0 0 ' + W0 + ' ' + H0 + '" class="fin-spark-svg" aria-hidden="true">';
    if (areaD) svg += '<path d="' + areaD + '" fill="' + P.mintTint + '"/>';
    if (coords.length >= 2) svg += '<path d="' + lineD + '" fill="none" stroke="' + P.mint + '" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>';
    if (cv.nextWeight && coords.length) {
      var last = coords[coords.length - 1];
      var nxt = xy(pts.length, cv.nextWeight);
      var nc = cv.added ? P.rust : P.muted;
      svg += '<line x1="' + last[0] + '" y1="' + last[1] + '" x2="' + nxt[0] + '" y2="' + nxt[1] + '" stroke="' + nc + '" stroke-width="2" stroke-dasharray="4 3"/>';
      svg += '<circle cx="' + nxt[0] + '" cy="' + nxt[1] + '" r="3.5" fill="' + P.card + '" stroke="' + nc + '" stroke-width="2"/>';
    }
    coords.forEach(function (c, i) {
      var isLast = i === coords.length - 1;
      if (isLast) svg += '<circle cx="' + c[0] + '" cy="' + c[1] + '" r="7" fill="' + P.mintGlow + '"/><circle cx="' + c[0] + '" cy="' + c[1] + '" r="3.8" fill="' + P.mintBright + '"/>';
      else svg += '<circle cx="' + c[0] + '" cy="' + c[1] + '" r="2.5" fill="' + P.mint + '"/>';
    });
    svg += '</svg>';
    return svg;
  }

  return {
    W: W,
    H: H,
    PALETTES: PALETTES,
    paletteOf: paletteOf,
    drawFigureCanvas: drawFigureCanvas,
    drawRecapCard: drawRecapCard,
    drawBadgeCard: drawBadgeCard,
    anatomySvg: anatomySvg,
    sparklineSvg: sparklineSvg
  };
});
