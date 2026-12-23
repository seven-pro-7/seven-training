// 只消费传入的全计划统计；绘制与微信的图片加载、权限、导出分开。
const Cards = require('./recap-cards');
const PAPER = Cards.paletteOf('light');
const FONT = 'Inter, "Noto Sans SC", ui-sans-serif, system-ui, "PingFang SC", sans-serif';
const TAU = 2 * Math.PI;

function text(ctx, value, x, y, size, color, weight = 500, align = 'left', width) {
  let str = String(value);
  ctx.font = `${weight} ${size}px ${FONT}`;
  if (width && ctx.measureText(str).width > width) {
    let cut = '';
    for (const c of Array.from(str)) {
      if (ctx.measureText(cut + c + '…').width > width) break;
      cut += c;
    }
    str = cut + '…';
  }
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.textAlign = align;
  ctx.fillText(str, x, y);
}

function empty(ctx, w, h, message, p) {
  text(ctx, message, w / 2, h / 2, 12, p.sub, 500, 'center', w);
}

function muscleMap(lifetime) {
  const map = {};
  if (lifetime.totalSets > 0) {
    (lifetime.regions || []).forEach(r => { if (r.sets > 0) map[r.id] = r; });
  }
  return map;
}

function figure(ctx, side, x, y, w, h, map, p) {
  const scale = Math.min(w / 200, h / 340);
  ctx.save();
  ctx.translate(x + (w - scale * 200) / 2, y + (h - scale * 340) / 2);
  ctx.scale(scale, scale);
  Cards.drawFigureCanvas(ctx, side, 0, 0, 200, 340, map, p);
  ctx.restore();
}

// 每个轴从 0 组起，以组数最多的轴为外圈，不设置能力分或默认填充面积。
function radar(ctx, w, h, axes) {
  const peak = Math.max(0, ...axes.map(a => a.sets));
  if (!peak || axes.length < 3) return empty(ctx, w, h, '暂无可分类组数', PAPER);
  const cx = w / 2, cy = h / 2;
  const counts = w >= 116 && h >= 160 && axes.length <= 6;
  const radius = Math.max(1, Math.min(cx - 28, cy - (counts ? 50 : 36)));
  const points = axes.map((a, i) => {
    const angle = TAU * i / axes.length;
    return { x: Math.sin(angle), y: -Math.cos(angle), ratio: a.sets / peak };
  });
  function polygon(ratio, stroke, fill) {
    ctx.beginPath();
    points.forEach((pt, i) => {
      const r = radius * (ratio == null ? pt.ratio : ratio);
      const x = cx + r * pt.x, y = cy + r * pt.y;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
  ctx.lineWidth = 1;
  [1, 2 / 3, 1 / 3].forEach(r => polygon(r, PAPER.borderStrong));
  points.forEach(pt => {
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + radius * pt.x, cy + radius * pt.y);
    ctx.stroke();
  });
  ctx.lineWidth = 1.5;
  polygon(null, PAPER.mintBright, PAPER.chartFillTop);
  points.forEach((pt, i) => {
    if (pt.ratio > 0) {
      ctx.beginPath();
      ctx.arc(cx + pt.x * radius * pt.ratio, cy + pt.y * radius * pt.ratio, 2.5, 0, TAU);
      ctx.fillStyle = PAPER.mintBright;
      ctx.fill();
    }
    const x = cx + pt.x * (radius + (counts ? 10 : 14));
    const y = cy + pt.y * (radius + (counts ? 36 : 17));
    const maxWidth = 2 * Math.min(x, w - x, 24);
    text(ctx, axes[i].label, x, counts ? y - 7 : y, 11, PAPER.ink, 500, 'center', maxWidth);
    if (counts) text(ctx, `${axes[i].sets} 组`, x, y + 7, 11, PAPER.mintBright, 600, 'center', maxWidth);
  });
  if (!counts) text(ctx, `外圈 ${peak} 组`, cx, Math.min(h - 7, cy + radius + 42), 11, PAPER.sub, 500, 'center', w);
}

function cardio(ctx, w, h, lifetime, p) {
  if (!lifetime.cardioMinutes) return empty(ctx, w, h, '暂无有氧记录', p);
  const weekly = lifetime.weeklyMinutes || [];
  const peak = Math.max(0, ...weekly);
  const top = 38, bottom = h - 24;
  text(ctx, lifetime.recent ? '近 30 天有氧' : '近 12 周有氧', 0, 12, 13, p.ink, 600);
  if (!peak) return empty(ctx, w, h, '近 12 周暂无记录', p);
  text(ctx, `${peak} 分钟`, 0, top, 11, p.sub);
  const step = w / weekly.length;
  const height = Math.max(1, bottom - top - 10);
  ctx.fillStyle = p.borderStrong;
  ctx.fillRect(0, bottom, w, 1);
  ctx.fillStyle = p.mintBright;
  weekly.forEach((minutes, i) => {
    const bar = minutes / peak * height;
    if (bar > 0) ctx.fillRect(step * (i + 0.16), bottom - bar, step * 0.68, bar);
  });
  text(ctx, lifetime.recent ? '29 天前' : '11 周前', 0, h - 8, 11, p.sub);
  text(ctx, '本周', w, h - 8, 11, p.sub, 500, 'right');
}

// 使用 getCtx 已完成 DPR 缩放的逻辑像素，不重置画布尺寸或累积变换。
function drawPortrait(ctx, width, height, lifetime, mode) {
  if (!ctx || !width || !height) return;
  const data = lifetime || {};
  ctx.save();
  ctx.fillStyle = PAPER.card;
  ctx.fillRect(0, 0, width, height);
  if (mode === 'cardio') {
    cardio(ctx, width, height, data, PAPER);
  } else if (!data.totalSets) {
    empty(ctx, width, height, '暂无已确认的力量组', PAPER);
  } else if (mode === 'radar') {
    radar(ctx, width, height, data.radar || []);
  } else {
    const map = muscleMap(data);
    if (!Object.keys(map).length) empty(ctx, width, height, '暂无可分类组数', PAPER);
    else figure(ctx, mode === 'back' ? 'back' : 'front', 0, 0, width, height, map, PAPER);
  }
  ctx.restore();
}

function identity(ctx, profile, date, avatar, p) {
  const name = (profile.name || '').trim() || '训练者';
  ctx.save();
  ctx.beginPath();
  ctx.arc(38, 38, 18, 0, TAU);
  ctx.clip();
  ctx.fillStyle = p.mintSoft;
  ctx.fillRect(20, 20, 36, 36);
  if (avatar && avatar.width && avatar.height) {
    const size = Math.min(avatar.width, avatar.height);
    ctx.drawImage(avatar, (avatar.width - size) / 2, (avatar.height - size) / 2, size, size, 20, 20, 36, 36);
  } else {
    text(ctx, Array.from(name)[0], 38, 38, 17, p.mintBright, 700, 'center');
  }
  ctx.restore();
  text(ctx, name, 68, date ? 29 : 38, 17, p.ink, 700, 'left', 168);
  if (date) text(ctx, `首次训练 ${date.replace(/-/g, '.')}`, 68, 50, 11, p.sub);
  text(ctx, '训练角色', 340, 38, 22, p.ink, 700, 'right');
}

function metrics(ctx, data, p) {
  const items = [];
  if (data.totalSets || data.cardioMinutes) {
    items.push(['累计训练 · 次', data.sessions]);
  } else {
    if (Number.isFinite(data.trainedDays)) items.push(['近 12 周训练 · 天', data.trainedDays]);
    if (Number.isFinite(data.advances)) items.push(['动作推进 · 次', data.advances]);
  }
  if (data.totalSets) items.push([data.partial ? '已确认力量组' : '力量训练 · 组', data.totalSets]);
  if (data.cardioMinutes) items.push(['有氧 · 分钟', data.cardioMinutes]);
  // 自重训练的容量可能反推出体重；含自重时连容量这一栏也不绘制。
  if (!data.hasBodyweight && data.totalSets && data.volume > 0) {
    items.push(['训练容量 · kg', data.volume]);
  }
  const step = Math.min(76, 196 / items.length);
  items.forEach(([label, value], i) => {
    const y = 174 + step * (i - (items.length - 1) / 2);
    const n = value.toLocaleString('en-US');
    text(ctx, label, 340, y - 15, 11, p.sub, 500, 'right');
    text(ctx, n, 340, y + 8, n.length > 7 ? 17 : 26, i ? p.ink : p.mintBright, 700, 'right', 116);
  });
}

function highlights(ctx, data, p) {
  const honors = (data.showcase || []).slice(0, 4);
  const top = (data.regions || []).filter(r => r.sets > 0)
    .sort((a, b) => b.sets - a.sets).slice(0, 4);
  const items = honors.length ? honors : top.map(r => ({ title: r.label, value: `${r.sets} 组` }));
  text(ctx, honors.length ? '代表荣誉' : items.length ? '常练部位' : '训练荣誉', 20, 328, 15, p.ink, 700);
  text(ctx, `共 ${data.honorCount} 项荣誉`, 340, 328, 12, p.sub, 500, 'right');
  if (!items.length) return text(ctx, '暂无可展示的荣誉', 180, 387, 12, p.sub, 500, 'center');
  items.forEach((item, i) => {
    const x = 20 + (i % 2) * 166;
    const y = items.length > 2 ? 358 + Math.floor(i / 2) * 48 : 378;
    const width = items.length === 1 ? 320 : 154;
    text(ctx, item.title, x, y, 13, p.ink, 600, 'left', width);
    text(ctx, item.value, x, y + 18, 12, p.mintBright, 600, 'left', width);
  });
}

// 海报按 360 × 480 排版，以 3 倍像素直接绘制，预览和相册使用同一张 PNG。
function drawPoster(canvas, profile, lifetime, theme, avatar) {
  const data = lifetime || {};
  const p = theme === 'dark' ? Cards.paletteOf('dark') : PAPER;
  canvas.width = Cards.W;
  canvas.height = Cards.H;
  const ctx = canvas.getContext('2d');
  ctx.scale(Cards.W / 360, Cards.H / 480);
  ctx.fillStyle = p.isDark ? p.bg : p.card;
  ctx.fillRect(0, 0, 360, 480);
  identity(ctx, profile || {}, data.firstDate, avatar, p);
  if (!data.sessions && !data.totalSets && !data.cardioMinutes) {
    empty(ctx, 360, 480, '暂无训练记录', p);
    return;
  }
  ctx.fillStyle = p.border;
  [68, 308, 444].forEach(y => ctx.fillRect(20, y, 320, 0.75));
  const map = muscleMap(data);
  ctx.save();
  ctx.translate(20, 80);
  if (Object.keys(map).length) {
    figure(ctx, 'front', 0, 0, 96, 168, map, p);
    figure(ctx, 'back', 96, 0, 96, 168, map, p);
    // 与 recap-cards 的 heatColor 一致，0 组为中性底色，1–3 级均为薄荷色。
    text(ctx, '0 组', 30, 178, 11, p.sub);
    [p.bodyBase, p.mintDim, p.mint, p.mintBright].forEach((color, i) => {
      ctx.fillStyle = color;
      ctx.fillRect(60 + i * 19, 174, 16, 8);
    });
    text(ctx, '组数多', 168, 178, 11, p.sub, 500, 'right');
  } else if (data.cardioMinutes) {
    cardio(ctx, 188, 186, data, p);
  } else if (!data.totalSets) {
    // 旧记录可能只保留整项结果；保留履历，不补画组数和肌群。
    text(ctx, '累计训练 · 次', 0, 58, 15, p.sub, 500);
    const sessions = data.sessions.toLocaleString('en-US');
    text(ctx, sessions, 0, 110, sessions.length > 4 ? 48 : 64, p.mintBright, 700, 'left', 195);
  } else {
    empty(ctx, 188, 186, '暂无可分类组数', p);
  }
  ctx.restore();
  metrics(ctx, data, p);
  text(ctx, data.headline || '', 20, 285, 15, p.ink, 700, 'left', 320);
  highlights(ctx, data, p);
  text(ctx, '所有计划 · 全部时间', 20, 461, 11, p.sub);
  if (data.partial && data.totalSets) text(ctx, '仅统计已确认的组数', 340, 461, 11, p.sub, 500, 'right');
}

module.exports = { drawPortrait, drawPoster };
