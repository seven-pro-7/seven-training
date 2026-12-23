// 输入先左列（推力、拉力、臀腿）再右列（进阶、动作次数或有氧时长、训练天数）。
const ORDER = [0, 3, 4, 5, 2, 1];
const GREEN = '#2D8A5B';
const GRID = 'rgba(45,138,91,0.27)';

function draw(ctx, w, h, axes, progress = 1, selectedId) {
  if (!ctx || w <= 0 || h <= 0) return;
  const cx = w / 2, cy = h / 2;
  const radius = Math.max(1, Math.min(76, cx - 10, cy - 8));
  const step = h / 3;
  const p = Math.max(0, Math.min(1, progress));
  // animateCanvas 已做缓出；仅在尾段轻微回弹，峰值始终止于外圈。
  const scale = p + 2 * Math.pow(p, 6) * (1 - p);
  const points = ORDER.map((index, i) => {
    const angle = (i - 2) * Math.PI / 3;
    const dx = radius * Math.cos(angle), dy = radius * Math.sin(angle);
    const { ratio, first, id } = axes[index];
    const valid = Number.isFinite(ratio) && ratio >= 0 && ratio <= 1;
    const k = valid ? Math.min(1, ratio * scale) : 0;
    return { dx, dy, valid, first, selected: id === selectedId, peak: ratio === 1 && !first, x: cx + dx * k, y: cy + dy * k };
  });

  function stroke(color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  function dot(x, y, r, color) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.lineCap = ctx.lineJoin = 'round';
  if (ctx.createRadialGradient) {
    const r = Math.min(radius * 1.35, cx, cy);
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    glow.addColorStop(0, '#D8F0E4');
    glow.addColorStop(0.74, 'rgba(227,244,235,0.47)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    dot(cx, cy, r, glow);
  }
  for (let ring = 1; ring <= 4; ring++) {
    ctx.beginPath();
    points.forEach(({ dx, dy }, i) => {
      const x = cx + dx * ring / 4, y = cy + dy * ring / 4;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.closePath();
    stroke(ring === 4 ? 'rgba(45,138,91,0.4)' : GRID, ring === 4 ? 1.1 : 0.8);
  }
  points.forEach(({ dx, dy, selected }, i) => {
    const x = cx + dx, y = cy + dy;
    const side = dx < 0 ? -1 : 1;
    const rowY = cy + (ORDER[i] % 3 - 1) * step;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(x, y);
    stroke(selected ? GREEN : GRID, selected ? 1.5 : 0.85);
    dot(x, y, 2, '#8CCFA9');
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + side * Math.abs(y - rowY), rowY);
    ctx.lineTo(side < 0 ? 0 : w, rowY);
    stroke(selected ? GREEN : 'rgba(45,138,91,0.33)', selected ? 1.5 : 0.8);
  });

  // 缺测不作 0，也不跨缺口连线；六轴齐全才闭合填色。
  if (p > 0 && points.some(pt => pt.valid)) {
    ctx.beginPath();
    if (points.every(pt => pt.valid)) {
      points.forEach(({ x, y }, i) => {
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
      ctx.closePath();
      const fill = ctx.createLinearGradient(cx, cy - radius, cx, cy + radius);
      fill.addColorStop(0, 'rgba(91,184,135,0.58)');
      fill.addColorStop(0.6, 'rgba(91,184,135,0.35)');
      fill.addColorStop(1, 'rgba(91,184,135,0.67)');
      ctx.fillStyle = fill;
      ctx.fill();
    } else {
      points.forEach((pt, i) => {
        const next = points[(i + 1) % points.length];
        if (!pt.valid || !next.valid) return;
        ctx.moveTo(pt.x, pt.y);
        ctx.lineTo(next.x, next.y);
      });
    }
    stroke(GREEN, 2);
    points.forEach(({ x, y, valid, first, peak, selected }) => {
      if (!valid) return;
      if (peak || selected) dot(x, y, 8, 'rgba(91,184,135,0.3)');
      dot(x, y, selected ? 5 : peak || first ? 4.2 : 3.25, first ? '#FFFFFF' : GREEN);
      stroke(first ? GREEN : '#FFFFFF', first ? 2 : 1.35);
    });
  }
  ctx.restore();
}

module.exports = { draw };
