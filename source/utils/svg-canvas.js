// 面向微信小程序 Canvas 2D 的轻量级 SVG 矢量渲染器。
// 专为 exercise-motion.js 输出的 220×180 几何图元（g / path[M,L,Q,A,Z] / circle / ellipse）设计，
// 让全站 113 个动作图例在真机上以 60fps 丝滑动态播放，零图片闪烁、零 JSBridge 负担。

function parseAttrs(str) {
  const out = Object.create(null);
  const re = /([a-zA-Z-]+)\s*=\s*"([^"]*)"/g;
  let m;
  while ((m = re.exec(str))) out[m[1]] = m[2];
  return out;
}

// W3C SVG 规范：终点参数化椭圆弧 (x1, y1) -> (x2, y2) 转 Canvas 2D 椭圆弧绘制
function drawSvgArc(ctx, x1, y1, rx, ry, phiDeg, largeArcFlag, sweepFlag, x2, y2) {
  if (x1 === x2 && y1 === y2) return;
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  if (rx < 1e-6 || ry < 1e-6) {
    ctx.lineTo(x2, y2);
    return;
  }
  const phi = (phiDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const dx2 = (x1 - x2) / 2;
  const dy2 = (y1 - y2) / 2;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  let rxSq = rx * rx;
  let rySq = ry * ry;
  const x1pSq = x1p * x1p;
  const y1pSq = y1p * y1p;
  const lambda = x1pSq / rxSq + y1pSq / rySq;
  if (lambda > 1) {
    const scale = Math.sqrt(lambda);
    rx *= scale;
    ry *= scale;
    rxSq = rx * rx;
    rySq = ry * ry;
  }

  const sign = largeArcFlag === sweepFlag ? -1 : 1;
  const num = Math.max(0, rxSq * rySq - rxSq * y1pSq - rySq * x1pSq);
  const den = rxSq * y1pSq + rySq * x1pSq;
  const coef = den > 1e-12 ? sign * Math.sqrt(num / den) : 0;
  const cxp = coef * ((rx * y1p) / ry);
  const cyp = coef * (-(ry * x1p) / rx);

  const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;

  function vecAngle(ux, uy, vx, vy) {
    const dot = ux * vx + uy * vy;
    const len = Math.sqrt((ux * ux + uy * uy) * (vx * vx + vy * vy)) || 1;
    let ang = Math.acos(Math.max(-1, Math.min(1, dot / len)));
    if (ux * vy - uy * vx < 0) ang = -ang;
    return ang;
  }

  const ux = (x1p - cxp) / rx;
  const uy = (y1p - cyp) / ry;
  const vx = (-x1p - cxp) / rx;
  const vy = (-y1p - cyp) / ry;

  const startAngle = vecAngle(1, 0, ux, uy);
  let deltaAngle = vecAngle(ux, uy, vx, vy);
  if (!sweepFlag && deltaAngle > 0) deltaAngle -= Math.PI * 2;
  else if (sweepFlag && deltaAngle < 0) deltaAngle += Math.PI * 2;

  const steps = Math.max(4, Math.ceil(Math.abs(deltaAngle) / (Math.PI / 12)));
  for (let i = 1; i <= steps; i++) {
    const a = startAngle + (deltaAngle * i) / steps;
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    const px = cx + rx * cosA * cosPhi - ry * sinA * sinPhi;
    const py = cy + rx * cosA * sinPhi + ry * sinA * cosPhi;
    ctx.lineTo(px, py);
  }
}

function tracePath(ctx, d) {
  ctx.beginPath();
  const tokens = d.match(/[MLQAZmlqaz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return;
  let i = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  const num = () => parseFloat(tokens[i++]);
  while (i < tokens.length) {
    const tk = tokens[i];
    if (/^[A-Za-z]$/.test(tk)) {
      cmd = tk;
      i++;
    }
    if (cmd === 'M') {
      cx = num();
      cy = num();
      sx = cx;
      sy = cy;
      ctx.moveTo(cx, cy);
      cmd = 'L';
    } else if (cmd === 'L') {
      cx = num();
      cy = num();
      ctx.lineTo(cx, cy);
    } else if (cmd === 'Q') {
      const qx = num();
      const qy = num();
      cx = num();
      cy = num();
      ctx.quadraticCurveTo(qx, qy, cx, cy);
    } else if (cmd === 'A') {
      const rx = num();
      const ry = num();
      const rot = num();
      const laf = num();
      const sf = num();
      const nx = num();
      const ny = num();
      drawSvgArc(ctx, cx, cy, rx, ry, rot, laf, sf, nx, ny);
      cx = nx;
      cy = ny;
    } else if (cmd === 'Z' || cmd === 'z') {
      ctx.closePath();
      cx = sx;
      cy = sy;
    } else {
      i++;
    }
  }
}

function paintShape(ctx, attrs, baseOpacity) {
  const fill = attrs.fill;
  const stroke = attrs.stroke;
  if (fill && fill !== 'none') {
    const fillOp = attrs['fill-opacity'] != null ? parseFloat(attrs['fill-opacity']) : 1;
    ctx.globalAlpha = baseOpacity * (isNaN(fillOp) ? 1 : fillOp);
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke && stroke !== 'none') {
    const sw = attrs['stroke-width'] != null ? parseFloat(attrs['stroke-width']) : 1;
    ctx.globalAlpha = baseOpacity;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = isNaN(sw) ? 1 : sw;
    if (attrs['stroke-dasharray']) {
      const dash = attrs['stroke-dasharray'].split(/[\s,]+/).map(Number).filter((n) => !isNaN(n) && n >= 0);
      if (ctx.setLineDash) ctx.setLineDash(dash);
    } else if (ctx.setLineDash) {
      ctx.setLineDash([]);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = baseOpacity;
}

/**
 * 将 exercise-motion.js 的 frameInner SVG 字符串绘制到 Canvas 2D。
 * 源坐标系固定为 220×180，自动按 aspectFit 居中缩放填满 (width, height)。
 */
function renderMotionToCanvas(ctx, svgInner, width, height) {
  if (!ctx || !svgInner || !width || !height) return;
  ctx.save();
  ctx.clearRect(0, 0, width, height);

  const scale = Math.min(width / 220, height / 180);
  const ox = (width - 220 * scale) / 2;
  const oy = (height - 180 * scale) / 2;
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const stack = [{ opacity: 1 }];
  const tagRe = /<(\/?)(g|path|circle|ellipse)([^>]*?)(\/?)>/g;
  let m;
  while ((m = tagRe.exec(svgInner))) {
    const closing = m[1] === '/';
    const tag = m[2];
    const rawAttrs = m[3];
    const selfClose = m[4] === '/';

    if (closing) {
      if (tag === 'g' && stack.length > 1) {
        stack.pop();
        ctx.restore();
      }
      continue;
    }

    const attrs = parseAttrs(rawAttrs);
    const parentOp = stack[stack.length - 1].opacity;

    if (tag === 'g') {
      ctx.save();
      let nextOp = parentOp;
      if (attrs.opacity != null) {
        const op = parseFloat(attrs.opacity);
        if (!isNaN(op)) nextOp *= op;
      }
      if (attrs.transform) {
        const tr = /translate\(\s*([-+]?\d*\.?\d+)[\s,]+([-+]?\d*\.?\d+)\s*\)/.exec(attrs.transform);
        if (tr) ctx.translate(parseFloat(tr[1]) || 0, parseFloat(tr[2]) || 0);
      }
      if (attrs['stroke-linecap']) ctx.lineCap = attrs['stroke-linecap'];
      if (attrs['stroke-linejoin']) ctx.lineJoin = attrs['stroke-linejoin'];
      if (!selfClose) stack.push({ opacity: nextOp });
      else ctx.restore();
      continue;
    }

    if (tag === 'path' && attrs.d) {
      tracePath(ctx, attrs.d);
      paintShape(ctx, attrs, parentOp);
    } else if (tag === 'circle') {
      const cx = parseFloat(attrs.cx) || 0;
      const cy = parseFloat(attrs.cy) || 0;
      const r = parseFloat(attrs.r) || 0;
      if (r > 0) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        paintShape(ctx, attrs, parentOp);
      }
    } else if (tag === 'ellipse') {
      const cx = parseFloat(attrs.cx) || 0;
      const cy = parseFloat(attrs.cy) || 0;
      const rx = parseFloat(attrs.rx) || 0;
      const ry = parseFloat(attrs.ry) || 0;
      if (rx > 0 && ry > 0) {
        ctx.beginPath();
        if (typeof ctx.ellipse === 'function') {
          ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        } else {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(rx, ry);
          ctx.arc(0, 0, 1, 0, Math.PI * 2);
          ctx.restore();
        }
        paintShape(ctx, attrs, parentOp);
      }
    }
  }

  ctx.restore();
}

module.exports = { renderMotionToCanvas };
