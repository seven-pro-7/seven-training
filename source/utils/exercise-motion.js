// 220 x 180 参数化几何关节人偶动作引擎（方案 D · 现代几何关节人偶风）。
// 统一透视（侧面杠铃端视圆片 / 正面 V 型分段躯干）、刚性二连杆 IK 与解剖约束。
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./exercise-guide'));
  else root.GZExerciseMotion = factory(root.GZExerciseGuide);
})(typeof window !== 'undefined' ? window : this, function (Guide) {
  'use strict';

  const ink = '#141414';
  const near = '#1F2428';
  const far = '#BFC5CE';
  const pin = '#FFFFFF';
  const steel = '#9CA3AF';
  const steelLight = '#CBD0D8';
  const pad = '#EBEBEF';
  const floorColor = '#E8E8EE';
  const mintFill = '#5BB887';
  const mintStroke = '#2D8A5B';
  const rust = '#E06A3C';
  const floor = 166;

  const motions = Object.create(null);
  const round = n => Math.round(n * 10) / 10;
  const add = ([x, y], dx, dy) => [x + dx, y + dy];
  const mirror = ([x, y]) => [220 - x, y];
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const polar = (a, length, degrees) => {
    const r = degrees * Math.PI / 180;
    return [a[0] + length * Math.cos(r), a[1] + length * Math.sin(r)];
  };

  // 刚性二连杆 IK：bend=+1 顺时针偏移（面向右时肘向后/下弯），bend=-1 逆时针偏移（膝向前弯）。
  function ik2(a, b, l1, l2, bend) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const d = Math.max(0.01, Math.min(l1 + l2 - 0.01, Math.hypot(dx, dy)));
    const cos = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
    const ang = Math.atan2(dy, dx) + bend * Math.acos(cos);
    return [a[0] + l1 * Math.cos(ang), a[1] + l1 * Math.sin(ang)];
  }
  const joint = (a, b, length, side) => ik2(a, b, length, length, side);
  const xy = p => round(p[0]) + ',' + round(p[1]);

  function line(a, b, w = 2, c = ink) {
    return `<path d="M${xy(a)}L${xy(b)}" stroke="${c}" stroke-width="${w}"/>`;
  }
  function disc([x, y], r, fill, stroke = 'none', sw = 1.5) {
    return `<circle cx="${round(x)}" cy="${round(y)}" r="${round(r)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
  }
  function oval([x, y], rx, ry, fill, stroke = 'none', sw = 1.4) {
    return `<ellipse cx="${round(x)}" cy="${round(y)}" rx="${round(rx)}" ry="${round(ry)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
  }
  function jointPin(p, r) {
    return `<circle cx="${round(p[0])}" cy="${round(p[1])}" r="${r}" fill="${pin}" stroke="${near}" stroke-width="1.4"/>`;
  }

  // 外凸锥形胶囊肢体路径（圆弧 sweep=0 保持饱满轮廓）。
  function limbPath(a, b, rA, rB, bL = 0.5, bR = 0.5) {
    const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1;
    const ux = dx / d, uy = dy / d, nx = -uy, ny = ux;
    const p1 = [a[0] + nx * rA, a[1] + ny * rA];
    const p2 = [b[0] + nx * rB, b[1] + ny * rB];
    const p3 = [b[0] - nx * rB, b[1] - ny * rB];
    const p4 = [a[0] - nx * rA, a[1] - ny * rA];
    const mL = [a[0] + ux * d * 0.42 + nx * (rA * 0.6 + rB * 0.4 + bL), a[1] + uy * d * 0.42 + ny * (rA * 0.6 + rB * 0.4 + bL)];
    const mR = [a[0] + ux * d * 0.42 - nx * (rA * 0.6 + rB * 0.4 + bR), a[1] + uy * d * 0.42 - ny * (rA * 0.6 + rB * 0.4 + bR)];
    return `M${xy(p1)}Q${xy(mL)} ${xy(p2)}A${round(rB)},${round(rB)} 0 0 0 ${xy(p3)}Q${xy(mR)} ${xy(p4)}A${round(rA)},${round(rA)} 0 0 0 ${xy(p1)}Z`;
  }
  function limb(a, b, rA, rB, fill, bL = 0.5, bR = 0.5) {
    return `<path d="${limbPath(a, b, rA, rB, bL, bR)}" fill="${fill}"/>`;
  }
  function footPath(ankle, toe) {
    const dx = toe[0] - ankle[0], dy = toe[1] - ankle[1], d = Math.hypot(dx, dy) || 1;
    const ux = dx / d, uy = dy / d, upX = uy, upY = -ux;
    const heel = [ankle[0] - ux * 4.2 - upX * 3.1, ankle[1] - uy * 4.2 - upY * 3.1];
    const soleF = [toe[0] - upX * 3.1, toe[1] - upY * 3.1];
    const toeT = [toe[0] + upX * 1.2, toe[1] + upY * 1.2];
    const instep = [ankle[0] + ux * d * 0.36 + upX * 2.8, ankle[1] + uy * d * 0.36 + upY * 2.8];
    const heelB = [ankle[0] - ux * 4.2 + upX * 1.1, ankle[1] - uy * 4.2 + upY * 1.1];
    return `M${xy(heelB)}L${xy(instep)}Q${xy(toeT)} ${xy(soleF)}L${xy(heel)}Q${xy([heel[0] - ux * 1.2, heel[1] + upY * 1.2])} ${xy(heelB)}Z`;
  }

  // 器械绘制原语（统一克制墨线 + 浅灰垫面）
  const cushion = (a, b, w = 8) => line(a, b, w + 3, ink) + line(a, b, w, pad);
  const post = (x, y) => line([x, y], [x, floor], 2, steel) + line([x - 10, floor], [x + 10, floor], 2.2, steel);
  const bench = (a, b) => line([a[0] + 6, a[1] + 2], [a[0] + 6, floor], 2.2, '#6B7280') +
    line([b[0] - 6, b[1] + 2], [b[0] - 6, floor], 2.2, '#6B7280') +
    line([a[0] - 2, floor], [b[0] + 2, floor], 2.2, '#6B7280') + cushion(a, b, 7);
  const seat = ([x, y], back = 0) => line([x, y + 10], [x, floor], 2.2, '#6B7280') +
    line([x - 12, floor], [x + 14, floor], 2.2, '#6B7280') +
    cushion([x - 13, y + 10], [x + 22, y + 10], 7) +
    (back ? cushion([x - 12, y + 4], [x - 12 - back, y - 42], 7) : '');
  const rack = (x, smith, barX) => {
    let out = post(x, 28) + line([x, 56], [x + 12, 56], 2, steel) + line([x + 12, 56], [x + 12, 50], 2, steel);
    if (smith) {
      const rx = barX != null ? barX : x + 30;
      out += post(x + 60, 28) + line([x, 28], [x + 60, 28], 2, steel) + line([rx, 28], [rx, floor], 2.6, steelLight);
    }
    return out;
  };
  const hanging = () => post(48, 30) + post(172, 30) + line([48, 30], [172, 30], 3.5, ink);
  const tower = (x, y, handle) => {
    let out = post(x, 18) + line([x - 6, 20], [x - 6, 156], 1.8, steelLight);
    for (let i = 0; i < 5; i++) out += cushion([x - 8, 154 - 6 * i], [x + 6, 154 - 6 * i], 3);
    return out + line([x, y], handle, 1.5, '#6B7280') + disc([x, y], 4.8, pad, ink, 1.4) + disc([x, y], 1.5, ink);
  };

  // 侧面端视杠铃片（半透白心，避免挡死身体且透视准确）
  function sidePlate(p, r = 13, ez = false) {
    return `<circle cx="${round(p[0])}" cy="${round(p[1])}" r="${r}" fill="#FFFFFF" fill-opacity=".76" stroke="${ink}" stroke-width="2.2"/>` +
      `<circle cx="${round(p[0])}" cy="${round(p[1])}" r="${round(r * 0.62)}" fill="none" stroke="#6B7280" stroke-width="1.1"/>` +
      (ez ? `<circle cx="${round(p[0])}" cy="${round(p[1])}" r="4.2" fill="none" stroke="${ink}" stroke-width="1.3"/>` : '') +
      `<circle cx="${round(p[0])}" cy="${round(p[1])}" r="3" fill="${ink}"/>`;
  }
  // 正面横杠（仅用于正面动作：相扑硬拉、杠铃耸肩）
  function frontBar(p, span = 44) {
    let out = line(add(p, -span - 7, 0), add(p, span + 7, 0), 3, ink);
    for (const d of [-1, 1]) {
      out += cushion(add(p, span * d, -9), add(p, span * d, 9), 5);
    }
    return out;
  }
  function db(p, angle = 0) {
    const a = polar(p, 5.5, angle), b = polar(p, -5.5, angle);
    const cap = q => line(polar(q, -4.5, angle + 90), polar(q, 4.5, angle + 90), 4.8, ink);
    return line(a, b, 2.5, ink) + cap(a) + cap(b);
  }
  const weightBelt = h => line(h, add(h, 0, 26), 1.8, ink) + sidePlate(add(h, 0, 26), 8.5);

  // 侧面默认远肢微移；正面以 x=110 镜像。
  function body(s, h, k, a, e, w, opts) {
    return Object.assign({
      s, h, k, a, e, w,
      back: '', prop: '',
      foot: add(a, 12, 1),
      anterior: 'right'
    }, opts);
  }
  function front(s, h, k, a, e, w, opts) {
    return body(s, h, k, a, e, w, Object.assign({ front: true }, opts));
  }

  // 方案 D 几何人偶渲染器
  function figure(p, target, t) {
    const { s, h, k, a, e, w, front: isFront } = p;
    const op = (0.56 + 0.4 * t).toFixed(2);
    const musclePath = d => `<path d="${d}" fill="${mintFill}" fill-opacity="${op}" stroke="${mintStroke}" stroke-width="1"/>`;
    const muscleDot = (q, r) => `<circle cx="${round(q[0])}" cy="${round(q[1])}" r="${r}" fill="${mintFill}" fill-opacity="${op}" stroke="${mintStroke}" stroke-width="1.1"/>`;

    if (isFront) {
      const sR = add(s, 15, 0), sL = mirror(sR);
      const hR = add(h, 9, 0), hL = mirror(hR);
      const kR = k, kL = p.fk || mirror(kR);
      const aR = a, aL = p.fa || mirror(aR);
      const eR = e, eL = p.fe || mirror(eR);
      const wR = w, wL = p.fw || mirror(wR);
      const head = p.head || add(s, 0, -19);
      const waistY = round(s[1] + (h[1] - s[1]) * 0.66);
      const chestPoly = `M${xy(add(sL, 2, -2))}L${xy(add(sR, -2, -2))}L${round(119)},${waistY - 2}L${round(101)},${waistY - 2}Z`;
      const pelvisPoly = `M${round(101)},${waistY + 1}L${round(119)},${waistY + 1}L${round(hR[0] + 1)},${round(hR[1] + 2)}L${round(hL[0] - 1)},${round(hL[1] + 2)}Z`;

      let out = '';
      // 双腿
      out += limb(hL, kL, 6.2, 4.3, near) + limb(kL, aL, 4.1, 2.6, near);
      out += limb(hR, kR, 6.2, 4.3, near) + limb(kR, aR, 4.1, 2.6, near);
      out += oval([aL[0] - 2, Math.min(floor - 2, aL[1] + 2)], 5.8, 2.4, near);
      out += oval([aR[0] + 2, Math.min(floor - 2, aR[1] + 2)], 5.8, 2.4, near);
      // 分段几何躯干 + 白色腰缝 + 圆头
      out += `<path d="${chestPoly}" fill="${near}" stroke="${near}" stroke-width="5" stroke-linejoin="round"/>`;
      out += `<path d="${pelvisPoly}" fill="${near}" stroke="${near}" stroke-width="4" stroke-linejoin="round"/>`;
      out += `<path d="M99,${waistY}L121,${waistY}" stroke="${pin}" stroke-width="1.8"/>`;
      out += disc(head, 7.0, near);
      // 正面目标肌群
      if (target.includes('胸')) {
        out += musclePath(limbPath([102, s[1] + 5], [108, s[1] + 14], 4.2, 3.6)) +
          musclePath(limbPath([118, s[1] + 5], [112, s[1] + 14], 4.2, 3.6));
      }
      if (target.includes('背')) {
        out += musclePath(limbPath([99, s[1] + 4], [103, waistY - 4], 3.8, 2.6)) +
          musclePath(limbPath([121, s[1] + 4], [117, waistY - 4], 3.8, 2.6));
      }
      if (target.includes('斜方')) {
        out += musclePath(limbPath(add(s, -3, -6), add(sL, 2, -1), 3.2, 2.6)) +
          musclePath(limbPath(add(s, 3, -6), add(sR, -2, -1), 3.2, 2.6));
      }
      if (target.includes('股')) {
        out += musclePath(limbPath(mix(hL, kL, 0.2), mix(hL, kL, 0.8), 3.6, 2.5)) +
          musclePath(limbPath(mix(hR, kR, 0.2), mix(hR, kR, 0.8), 3.6, 2.5));
      }
      if (target.includes('臀')) {
        out += muscleDot([hL[0] - 2, hL[1]], 4.6) + muscleDot([hR[0] + 2, hR[1]], 4.6);
      }
      // 双臂
      out += limb(sL, eL, 4.6, 3.2, near) + limb(eL, wL, 3.1, 2.3, near);
      out += limb(sR, eR, 4.6, 3.2, near) + limb(eR, wR, 3.1, 2.3, near);
      if (target.includes('肩')) {
        out += muscleDot(sL, 5.0) + muscleDot(sR, 5.0);
      }
      if (target.includes('臂')) {
        out += musclePath(limbPath(mix(sL, eL, 0.2), mix(sL, eL, 0.8), 2.5, 2.0)) +
          musclePath(limbPath(mix(sR, eR, 0.2), mix(sR, eR, 0.8), 2.5, 2.0));
      }
      // 关节点
      out += jointPin(eL, 2.3) + jointPin(eR, 2.3) + jointPin(kL, 2.5) + jointPin(kR, 2.5);
      if (!target.includes('肩')) out += jointPin(sL, 2.4) + jointPin(sR, 2.4);
      return out + p.prop;
    }

    // 侧面几何人偶
    const head = p.head || mix(s, h, -0.36);
    const fk = p.fk || add(k, -5, -1);
    const fa = p.fa || add(a, -6, -1);
    const ffoot = p.ffoot || (p.fa ? add(fa, 11, 1) : add(p.foot, -6, -1));
    const fe = p.fe || add(e, -5, -1);
    const fw = p.fw || add(w, -4, -1);
    const fh = add(h, -4, -1);
    const fs = add(s, -4, -1);

    const waist = mix(s, h, 0.66);
    const dx = s[0] - h[0], dy = s[1] - h[1], dl = Math.hypot(dx, dy) || 1;
    const ux = dx / dl, uy = dy / dl;
    // 躯干前侧法线（站立面向右或仰卧头在左时指向躯干前侧）
    const sign = p.anterior === 'prone-left' ? -1 : 1;
    const fx = -uy * sign, fy = ux * sign;
    const offsetBody = (q, along, frontAmt) => [q[0] + ux * along + fx * frontAmt, q[1] + uy * along + fy * frontAmt];

    let out = '';
    // 远侧肢体
    out += limb(fh, fk, 6.4, 4.4, far) + limb(fk, fa, 4.2, 2.6, far) + `<path d="${footPath(fa, ffoot)}" fill="${far}"/>`;
    out += limb(fs, fe, 4.2, 3.0, far) + limb(fe, fw, 3.0, 2.2, far);
    // 分段几何躯干 + 白色腰缝 + 圆头
    out += limb(s, waist, 7.6, 5.6, near, sign > 0 ? 1.5 : 0.5, sign > 0 ? 0.5 : 1.5);
    out += limb(waist, h, 5.6, 7.4, near, 0.5, 1.0);
    out += `<path d="M${xy([waist[0] + fx * 8, waist[1] + fy * 8])}L${xy([waist[0] - fx * 8, waist[1] - fy * 8])}" stroke="${pin}" stroke-width="1.6"/>`;
    out += disc(head, 7.0, near);
    // 近侧腿
    out += limb(h, k, 6.8, 4.5, near) + limb(k, a, 4.4, 2.7, near) + `<path d="${footPath(a, p.foot)}" fill="${near}"/>`;
    // 目标肌群高亮（内嵌轮廓）
    if (target.includes('胸')) {
      out += musclePath(limbPath(offsetBody(s, -4, 4.5), offsetBody(mix(s, h, 0.44), 0, 4.2), 3.8, 3.0, 1.0, 0.8));
    }
    if (target.includes('背')) {
      out += musclePath(limbPath(offsetBody(s, -6, -4.5), offsetBody(mix(s, h, 0.65), 0, -3.8), 4.0, 2.8, 0.8, 1.0));
    }
    if (target.includes('腹')) {
      out += musclePath(limbPath(offsetBody(mix(s, h, 0.34), 0, 4.4), offsetBody(h, 4, 4.0), 3.3, 2.8));
    }
    if (target.includes('斜方')) {
      out += musclePath(limbPath(mix(s, head, 0.3), offsetBody(s, -8, -4.0), 3.4, 2.8));
    }
    if (target.includes('股')) {
      out += musclePath(limbPath(mix(h, k, 0.2), mix(h, k, 0.8), 4.2, 2.8, 1.6, 0));
    }
    if (target.includes('腿后')) {
      out += musclePath(limbPath(mix(h, k, 0.22), mix(h, k, 0.8), 3.8, 2.5, 0, 1.6));
    }
    if (target.includes('小腿')) {
      out += musclePath(limbPath(mix(k, a, 0.16), mix(k, a, 0.66), 3.2, 2.1, 0, 1.5));
    }
    if (target.includes('臀')) {
      const glutePos = offsetBody(h, -2, -4.8);
      out += `<ellipse cx="${round(glutePos[0])}" cy="${round(glutePos[1])}" rx="5.2" ry="6.0" fill="${mintFill}" fill-opacity="${op}" stroke="${mintStroke}" stroke-width="1"/>`;
    }
    // 近侧臂
    out += limb(s, e, 4.6, 3.2, near) + limb(e, w, 3.1, 2.3, near);
    if (target.includes('肩')) {
      out += muscleDot(s, 5.0);
    }
    if (target.includes('臂')) {
      out += musclePath(limbPath(mix(s, e, 0.2), mix(s, e, 0.78), 2.5, 2.0, 0.8, 0.8));
    }
    // 方案 D 标志性关节点
    out += jointPin(s, 2.6) + jointPin(e, 2.2) + jointPin(h, 2.8) + jointPin(k, 2.5);
    return out + p.prop;
  }

  function arrow(a, b, curve) {
    const c = curve || mix(a, b, 0.5);
    const angle = Math.atan2(b[1] - c[1], b[0] - c[0]) * 180 / Math.PI;
    return `<path d="M${xy(a)}Q${xy(c)} ${xy(b)}" stroke="${rust}" stroke-width="1.8" stroke-dasharray="4 3.5"/>` +
      line(b, polar(b, 6.2, angle + 148), 1.9, rust) + line(b, polar(b, 6.2, angle - 148), 1.9, rust);
  }

  // t=0 拉长位，t=1 收缩位。轨迹独立于时间，静帧也能看清发力方向。
  function register(names, target, path, pose, options = {}) {
    names.split(' ').forEach((name, i) => {
      const g = Guide.get(name);
      if (g.fallback) throw new Error('缺少图解：' + name);
      motions[g.motionId] = Object.assign({
        name,
        target,
        path: arrow(...path),
        pose: (t, alternate) => pose(t, i, alternate),
        tempo: g.tempo
      }, options);
    });
  }

  // 1. 深蹲家族（端视圆片杠铃 + 真实深蹲架 / 史密斯竖直导轨对齐）
  register('杠铃深蹲 前蹲 箱式深蹲 泽奇深蹲 史密斯深蹲 高脚杯深蹲', '股臀', [[154, 96], [154, 46]], (t, i) => {
    const frontSq = i === 1, box = i === 2, zercher = i === 3, smith = i === 4, goblet = i === 5;
    const a = [smith ? 124 : 114, 162];
    const h = mix([[83, 126], [89, 127], [77, 124], [86, 127], [92, 126], [90, 128]][i], [108, 92], t);
    const s = mix([[115, 88], [104, 85], [110, 88], [104, 85], [109, 86], [105, 86]][i], [111, 48], t);
    const k = ik2(h, a, 36, 35, -1);
    const barP = frontSq ? add(s, 7, -3) : zercher ? add(s, 15, 17) : goblet ? add(s, 18, 5) : add(s, -5, -2);
    const e = frontSq ? add(s, 23, -2) : zercher ? add(s, 15, 17) : goblet ? add(s, 11, 20) : add(s, -12, 16);
    const w = frontSq ? add(s, 7, -3) : zercher ? add(s, 25, -1) : goblet ? add(s, 18, 5) : add(barP, 2, 1);
    const back = (goblet ? '' : rack(smith ? 74 : 64, smith, smith ? barP[0] : null)) +
      (box ? bench([46, 136], [88, 136]) : '');
    return body(s, h, k, a, e, w, {
      head: add(s, 6, -16),
      extRot: !frontSq && !zercher && !goblet,
      back,
      prop: goblet ? db(w, 86) : sidePlate(barP, 13)
    });
  });

  // 2. 单腿蹲 / 弓步蹲（杠铃弓步改用端视圆片）
  register('保加利亚分腿蹲 哑铃分腿蹲 哑铃弓步蹲 杠铃弓步', '股臀', [[168, 118], [168, 72]], (t, i) => {
    const rear = i === 0, step = i >= 2, loaded = i === 3;
    const h = mix([106, 128], [step ? 86 : 114, 96], t);
    const s = add(h, 6, -42);
    const a = [step ? 142 - 50 * t : 142, 162];
    const fa = [rear ? 54 : 68, rear ? 124 : 158];
    const barP = add(s, -5, -2);
    const e = loaded ? add(s, -12, 16) : add(s, -1, 22);
    const w = loaded ? add(barP, 2, 1) : add(s, 1, 43);
    return body(s, h, ik2(h, a, 35, 35, -1), a, e, w, {
      head: add(s, 5, -16),
      extRot: loaded,
      straightArm: !loaded,
      fa,
      fk: ik2(h, fa, 35, 35, -1),
      ffoot: add(fa, rear ? -11 : 10, rear ? 2 : 4),
      back: rear ? bench([28, 132], [66, 132]) : (loaded ? '' : db(add(w, -8, -2), 0)),
      prop: loaded ? sidePlate(barP, 12.5) : db(w, 0)
    });
  });

  // 3. 硬拉 / 髋铰链家族（固定直臂长度 + 端视圆片）
  register('传统硬拉 罗马尼亚硬拉 直腿硬拉 赤字硬拉 架上拉 六角杠硬拉 哑铃罗马尼亚硬拉 杠铃早安式',
    '臀腿后', [[164, 142], [164, 88]], (t, i) => {
      const deficit = i === 3 ? 8 : 0, rackPull = i === 4, trap = i === 5, dbell = i === 6, good = i === 7;
      const a = [106, 162 - deficit];
      const h = mix([[80, 122], [80, 102], [88, 97], [78, 120], [86, 102], [88, 126], [82, 102], [80, 102]][i], [106, 94 - deficit], t);
      const angle = [-22, -20, -8, -20, -36, -30, -25, -18][i];
      const s = polar(h, 44, angle + (-87 - angle) * t);
      const barP = good ? add(s, -5, -2) : [s[0] + (trap ? 1 : 4), s[1] + 44];
      const w = good ? add(barP, 2, 1) : barP;
      const e = good ? add(s, -12, 15) : ik2(s, w, 22.5, 22.5, 1);
      let back = deficit ? cushion([76, 162], [134, 162], 6) : '';
      if (rackPull) back = post(64, 54) + line([64, 128], [146, 128], 3.5, steel);
      if (good) back = rack(56, false);
      let prop = good ? sidePlate(barP, 12.5) : dbell ? db(w, 0) : sidePlate(w, 14);
      if (trap) {
        prop = line(add(w, -26, 5), add(w, 26, 5), 3.2, ink) + line(w, add(w, 0, 5), 2.4, ink) + sidePlate(add(w, 0, 5), 13);
      }
      return body(s, h, ik2(h, a, 35, 34, -1), a, e, w, {
        head: polar(s, 15, angle + (-87 - angle) * t + 6),
        extRot: good,
        straightArm: !good,
        back, prop
      });
    });

  // 4. 相扑硬拉（正面 V 型几何躯干 + 正面横杠）
  register('相扑硬拉', '股臀', [[190, 144], [190, 92]], t => {
    const h = [110, 130 - 33 * t], s = [110, h[1] - 35 - 7 * t];
    const kR = [145 - 15 * t, 126], aR = [147, 162];
    const wR = [123, s[1] + 44], eR = [124, s[1] + 22];
    return front(s, h, kR, aR, eR, wR, {
      straightArm: true,
      prop: frontBar([110, wR[1]], 54)
    });
  });

  // 5. 臀推 / 臀桥（自然屈肘扶杠）
  register('臀推 臀桥', '臀', [[106, 136], [106, 100]], (t, i) => {
    const bridge = i === 1;
    const s = bridge ? [62, 154] : [62, 120];
    const h = polar(s, 45, bridge ? -22 * t : 36 * (1 - t));
    const a = [145, 162];
    const w = bridge ? [104, 160] : add(h, 0, -3);
    const e = ik2(s, w, 23, 22, 1);
    return body(s, h, ik2(h, a, 35, 35, -1), a, e, w, {
      head: add(s, -17, -2),
      back: bridge ? '' : bench([26, 130], [68, 130]),
      prop: bridge ? '' : sidePlate(w, 12)
    });
  }, { lift: 28 });

  // 6. 山羊挺身（躯干局部坐标系固定双臂交叉于胸前，俯卧旋转不反折）
  register('山羊挺身', '臀背', [[174, 126], [160, 58], [188, 84]], t => {
    const h = [109, 104], ang = 40 - 84 * t;
    const s = polar(h, 44, ang);
    const e = polar(s, 20, ang + 148);
    const w = polar(s, 16, ang + 76);
    return body(s, h, [86, 128], [63, 152], e, w, {
      head: polar(s, 15, ang + 4),
      foot: [56, 160],
      back: line([45, floor], h, 4.5, steelLight) + post(105, 110) + cushion([88, 129], [108, 108], 7) + disc([63, 145], 6.5, pad, ink)
    });
  });

  // 7. 绳索后踢
  register('绳索后踢', '臀', [[90, 148], [38, 112], [54, 146]], t => {
    const h = [110, 96], s = [136, 60];
    const a = polar(h, 64, 96 + 42 * t);
    const k = ik2(h, a, 33, 33, -1);
    const w = [180, 68], e = ik2(s, w, 24, 24, 1);
    return body(s, h, k, a, e, w, {
      head: add(s, 10, -14),
      foot: polar(a, 11, 24 + 34 * t),
      fk: [115, 129], fa: [110, 162], ffoot: [122, 163],
      back: tower(181, 150, a),
      prop: disc(a, 4.6, steelLight, ink)
    });
  });

  // 8. 腿举 / 腿举提踵
  register('腿举 腿举提踵', '股', [[148, 86], [184, 50]], (t, i) => {
    const calf = i === 1;
    const h = [88, 138], s = [56, 106];
    const a = calf ? [136, 90] : mix([114, 112], [136, 90], t);
    const foot = polar(a, 12, calf ? -102 + 60 * t : -84);
    const p = add(foot, 4, -3);
    const w = [76, 144], e = ik2(s, w, 23, 23, 1);
    return body(s, h, ik2(h, a, 35, 35, -1), a, e, w, {
      head: [46, 95],
      foot,
      back: line([66, floor - 2], [192, 38], 4, steelLight) + post(79, 142) + cushion([44, 108], [88, 152], 7) +
        cushion(add(p, -22, -22), add(p, 22, 22), 7) + sidePlate(add(p, 20, 16), 9)
    });
  });
  motions.leg_press_calf_raise.target = '小腿';

  // 9. 哈克深蹲
  register('哈克深蹲', '股', [[60, 88], [28, 56]], t => {
    const h = mix([112, 132], [85, 105], t), s = add(h, -31, -31), a = [129, 158];
    const w = add(s, 13, 2), e = ik2(s, w, 21, 21, 1);
    return body(s, h, ik2(h, a, 34, 34, -1), a, e, w, {
      head: add(s, -10, -13),
      foot: [140, 152],
      back: line([22, 56], [128, 162], 4, steelLight) + cushion(add(s, -11, 5), add(h, -11, 5), 7) +
        cushion(add(s, -8, 0), add(s, 6, -14), 7) + cushion([124, 165], [166, 123], 7)
    });
  });

  // 10. 坐姿腿弯举 / 坐姿腿屈伸 / 单腿腿屈伸
  register('坐姿腿弯举 坐姿腿屈伸 单腿腿屈伸', '股', [[164, 146], [180, 110], [180, 135]], (t, i) => {
    const h = [85, 119], s = [82, 76], k = [121, 119];
    const shinAng = 6 + 92 * (i ? 1 - t : t);
    const a = polar(k, 35, shinAng);
    const w = [89, 121], e = ik2(s, w, 23, 23, 1);
    return body(s, h, k, a, e, w, {
      head: [82, 60],
      fa: i === 2 ? [112, 156] : null,
      foot: polar(a, 11, shinAng - 82),
      back: seat(h, 5) + line(k, a, 3.6, steelLight) + disc(k, 5.5, pad, ink),
      prop: disc(add(a, i ? 6 : -6, -3), 6.5, pad, ink)
    });
  });
  motions.seated_leg_curl.target = '腿后';
  motions.seated_leg_curl.path = arrow([180, 110], [164, 146], [180, 135]);

  // 11. 俯卧腿弯举（修复旧版反折手肘与倒置脚掌）
  register('俯卧腿弯举', '腿后', [[47, 122], [74, 70], [38, 80]], t => {
    const s = [160, 116], h = [118, 112], k = [84, 118];
    const shinAng = 172 + 108 * t;
    const a = polar(k, 35, shinAng);
    // 俯卧双手抓前扶手，手肘自然向下后方微屈（cross < 0）
    const w = [180, 138], e = ik2(s, w, 20, 20, 1);
    return body(s, h, k, a, e, w, {
      head: [178, 113],
      anterior: 'prone-left',
      foot: polar(a, 11, shinAng - 86),
      back: bench([84, 128], [174, 128]) + line([180, 128], [180, 142], 2.5, ink) + line(k, a, 3.6, steelLight),
      prop: disc(add(a, 0, -6), 6.5, pad, ink)
    });
  });

  // 12. 腿外展 / 腿内收（正面分段几何人偶）
  register('腿外展 腿内收', '臀', [[132, 98], [160, 98]], (t, i) => {
    const x = 123 + 33 * (i ? 1 - t : t);
    const s = [110, 64], h = [110, 108], kR = [x, 126], aR = [x, 160];
    const wR = [138, 108], eR = ik2([125, 64], wR, 24, 24, -1);
    const block = add(kR, i ? -7 : 7, 0);
    return front(s, h, kR, aR, eR, wR, {
      back: seat([110, 108]) + cushion([110, 98], [110, 56], 24) +
        line([110, 124], block, 4, steelLight) + line([110, 124], mirror(block), 4, steelLight),
      prop: cushion(block, add(block, 0, 11), 6) + cushion(mirror(block), add(mirror(block), 0, 11), 6)
    });
  });
  motions.hip_adduction.target = '股';
  motions.hip_adduction.path = arrow([160, 98], [132, 98]);

  // 13. 提踵 / 坐姿提踵（修复坐姿提踵反折手肘 + 真实脚跟下沉/踮起）
  register('提踵 坐姿提踵', '小腿', [[152, 156], [152, 138]], (t, i) => {
    const seated = i === 1;
    const a = [116, 159 - 11 * t];
    const k = add(a, 0, -34);
    const h = seated ? [80, 123] : add(k, 0, -34);
    const s = add(h, 0, -43);
    const padAnchor = seated ? k : s;
    const w = seated ? add(k, -4, -6) : add(s, 14, -4);
    const e = ik2(s, w, 22, 22, 1);
    return body(s, h, k, a, e, w, {
      head: add(s, 2, -16),
      foot: [129, 157],
      back: post(60, 22) + line([60, padAnchor[1] - 9], add(padAnchor, 0, -9), 3.6, steelLight) +
        cushion(add(padAnchor, -11, -10), add(padAnchor, 8, -10), 6) +
        cushion([125, 162], [142, 162], 6) + (seated ? seat(h) : '')
    });
  });

  // 14. 卧推与仰卧臂屈伸家族（端视圆片 + J 型轨迹 + 手肘自然下沉 + 史密斯竖轨对齐）
  register('平板卧推 暂停卧推 窄距卧推 上斜卧推 史密斯卧推 哑铃卧推 上斜哑铃卧推 仰卧臂屈伸 仰卧哑铃臂屈伸',
    '胸', [[122, 102], [108, 66], [120, 82]], (t, i) => {
      const narrow = i === 2, incline = i === 3 || i === 6, smith = i === 4;
      const dumbbell = [5, 6, 8].includes(i), extension = i >= 7;
      const s = incline ? [76, 94] : [74, 117];
      const h = incline ? [112, 120] : [118, 120];
      const k = [148, 125], a = [149, 162];
      let w, e;
      if (extension) {
        e = [70, 93];
        w = polar(e, 22, 174 + 84 * t);
      } else if (incline) {
        w = mix([94, 82], [84, 50], t);
        e = ik2(s, w, 23, 22, 1);
      } else if (smith) {
        w = [84, 102 - 30 * t];
        e = ik2(s, w, 23, 22, 1);
      } else {
        w = mix([narrow ? 97 : 93, 102], [78, 72], t);
        e = ik2(s, w, 23, 22, 1);
      }
      const fw = add(w, -6, -2);
      const fe = add(e, -6, -2);
      let back = '';
      if (incline) {
        back = line([54, 96], [54, floor], 2.2, '#6B7280') + line([126, 130], [126, floor], 2.2, '#6B7280') +
          line([46, floor], [134, floor], 2.2, '#6B7280') + cushion([50, 88], [108, 128], 7) + cushion([108, 128], [136, 128], 7);
      } else {
        back = bench([44, 128], [136, 128]);
      }
      if (!dumbbell && !extension) back = rack(smith ? 54 : 44, smith, smith ? w[0] : null) + back;
      if (dumbbell) back += db(fw, extension ? 75 : 0);
      const prop = dumbbell ? db(w, extension ? 75 : 0) : sidePlate(w, extension ? 10 : narrow ? 11.5 : 13, extension);
      return body(s, h, k, a, e, w, {
        head: incline ? [63, 82] : [55, 116],
        fw, fe, back, prop
      });
    }, { lift: 10 });
  motions.paused_bench_press.pause = 0.31;
  motions.close_grip_bench.target = '臂胸';
  for (const id of ['skull_crusher', 'lying_db_extension']) {
    motions[id].target = '臂';
    motions[id].path = arrow([42, 92], [68, 56], [42, 64]);
  }
  for (const id of ['incline_barbell_bench', 'incline_dumbbell_bench']) {
    motions[id].path = arrow([122, 82], [112, 46]);
  }

  // 15. 坐姿器械推胸 / 胸部支撑划船 / 坐姿划船
  register('坐姿器械推胸 胸部支撑划船 坐姿划船', '胸', [[112, 52], [154, 52]], (t, i) => {
    const row = i >= 1, cable = i === 2;
    const s = [92, 75], h = [91, 119];
    const w = [104 + 34 * (row ? 1 - t : t), 80 + (row ? 16 : 0)];
    const e = ik2(s, w, 24, 23, 1);
    let back = seat(h, row ? 0 : 4);
    if (cable) back += tower(185, 114, w) + cushion([150, 161], [168, 138], 6);
    else back += post(171, 32) + line([171, 32], w, 3.6, steelLight) + (row ? cushion([104, 78], [104, 100], 6) : '');
    return body(s, h, cable ? [125, 126] : [124, 120], cable ? [152, 150] : [130, 162], e, w, {
      head: [94, 59],
      back,
      prop: line(add(w, 0, -8), add(w, 0, 8), 3.6, ink)
    });
  });
  for (const id of ['chest_supported_row', 'seated_cable_row']) {
    motions[id].target = '背';
    motions[id].path = arrow([154, 62], [114, 62]);
  }

  // 16. 双杠臂屈伸 / 负重双杠臂屈伸
  register('双杠臂屈伸 负重双杠臂屈伸', '胸臂', [[160, 94], [160, 48]], (t, i) => {
    const w = [110, 88];
    const s = [120 - 8 * t, 85 - 39 * t];
    const h = add(s, -12, 42);
    const k = add(h, 4, 26), a = add(h, -24, 28);
    const e = ik2(s, w, 23, 22, 1);
    return body(s, h, k, a, e, w, {
      head: add(s, 6, -15),
      foot: add(a, -7, 8),
      back: post(66, 82) + line([66, 82], [136, 82], 3.5, steel) + (i ? weightBelt(h) : ''),
      prop: post(148, 88) + line([92, 88], [148, 88], 3.5, ink)
    });
  });

  // 17. 俯卧撑 / 反向划船（反向划船统一仰卧头在左、肘自然向背后/下方拉）
  register('俯卧撑', '胸臂', [[182, 146], [182, 102]], t => {
    const a = [44, 160], s = polar(a, 108, -7 - 18 * t), h = mix(s, a, 0.42);
    const w = [146, 163], e = ik2(s, w, 24, 23, 1);
    return body(s, h, mix(h, a, 0.5), a, e, w, {
      head: add(s, 17, -4),
      foot: [54, 164],
      straightLeg: true
    });
  }, { lift: 24 });
  register('反向划船', '背臂', [[52, 138], [52, 98]], t => {
    const a = [174, 160], s = polar(a, 104, -165 + 18 * t), h = mix(s, a, 0.42);
    const w = [100, 94], e = ik2(s, w, 24, 23, 1);
    return body(s, h, mix(h, a, 0.5), a, e, w, {
      head: add(s, -16, -6),
      foot: [168, 149],
      straightLeg: true,
      back: post(58, 94) + line([58, 94], [126, 94], 3.5, ink)
    });
  }, { lift: 18 });

  // 18. 夹胸 / 飞鸟类（正面分段几何人偶：夹胸收于胸前，反向飞鸟展至双侧）
  register('绳索夹胸 蝴蝶机夹胸 蝴蝶机反向飞鸟 平板哑铃飞鸟 反向飞鸟', '胸', [[168, 56], [126, 66], [148, 48]], (t, i) => {
    const reverse = i === 2 || i === 4, machine = i === 1 || i === 2, flat = i === 3, bent = i === 4;
    const f = reverse ? t : 1 - t; // f=1 展开，f=0 胸前合拢
    const s = [110, bent ? 84 : machine ? 72 : 58], h = [110, bent ? 108 : s[1] + 42];
    const sR = add(s, 15, 0);
    const eR = polar(sR, 20, 52 * (1 - f) + 3 * f);
    const wR = polar(eR, 20, 174 * (1 - f) - 4 * f);
    let back = '', prop = '';
    if (machine) {
      back = seat(h) + post(46, 28) + line([46, 28], [174, 28], 3, steel) + cushion([110, 64], [110, 102], 22);
      for (const p of [wR, mirror(wR)]) {
        back += line([110, 28], add(p, 0, -20), 2.8, steelLight) + line(add(p, 0, -20), p, 2.8, ink);
        prop += line(add(p, 0, -7), add(p, 0, 7), 3.6, ink);
      }
    } else if (i === 0) {
      back = tower(26, 56, mirror(wR)) + tower(194, 56, wR);
    } else {
      prop = db(wR, 82) + db(mirror(wR), 98);
      if (flat) back = cushion([110, 32], [110, 134], 26) + line([78, 134], [142, 134], 4, steelLight);
    }
    return front(s, h, [132, machine ? 126 : 129], [131, 162], eR, wR, {
      head: bent ? [110, 72] : add(s, 0, -19),
      back, prop
    });
  });
  for (const id of ['machine_reverse_fly', 'bent_over_reverse_fly']) {
    motions[id].target = '肩背';
    motions[id].path = arrow([128, 66], [170, 56], [150, 48]);
  }

  // 19. 推举家族（全部改用纯侧面方案 D，彻底告别旧版正面雪人感，端视圆片 + 让头过顶）
  register('站姿实力推 杠铃推举 坐姿器械推肩 坐姿哑铃推肩 站姿哑铃推肩 阿诺德推举',
    '肩', [[150, 66], [148, 24]], (t, i) => {
      const seated = i === 1 || i === 2 || i === 3 || i === 5;
      const barbell = i <= 1, machine = i === 2, arnold = i === 5;
      const a = seated ? [126, 162] : [108, 162];
      const k = seated ? [122, 125] : [110, 129];
      const h = seated ? [86, 120] : mix([111, 98], [109, 97], t);
      const s = seated ? [85, 76] : mix([106, 58], [108, 56], t);
      const head = seated ? add(s, 2 + 2 * t, -16) : mix([104, 42], [111, 41], t);
      const wStart = arnold ? add(s, 18, 2) : add(s, 14, 4);
      const wEnd = add(s, 3, -36);
      const w = mix(wStart, wEnd, t);
      const e = ik2(s, w, 20, 19, 1);
      let back = seated ? seat(h, 4) : '';
      if (barbell) back += rack(i === 0 ? 60 : 54, false);
      if (machine) back += post(158, 26) + line([158, 26], w, 3.6, steelLight);
      const prop = barbell ? sidePlate(w, i === 0 ? 11.5 : 12.5) :
        machine ? line(add(w, -7, 0), add(w, 7, 0), 3.6, ink) :
        db(w, arnold ? 85 * (1 - t) : 0);
      return body(s, h, k, a, e, w, {
        head,
        back: back + (!barbell && !machine ? db(add(w, -6, -1), arnold ? 85 * (1 - t) : 0) : ''),
        prop
      });
    });
  for (const id of ['seated_barbell_press', 'machine_shoulder_press', 'seated_dumbbell_press', 'arnold_press']) {
    motions[id].path = arrow([138, 80], [136, 36]);
  }

  // 20. 划船家族（关键修复：全部使用 bend=+1，手肘向后上方拉过肋骨，绝不反折！）
  register('杠铃划船 俯身划船 潘德雷划船 T杠划船 单臂哑铃划船 哑铃俯身划船',
    '背', [[154, 126], [140, 92]], (t, i) => {
      const bent = i === 1, pendlay = i === 2, tbar = i === 3, supported = i === 4, dbRow = i === 5;
      const a = [104, 162];
      const h = [84, supported ? 100 : pendlay ? 106 : 102];
      const torsoAng = [-40, -28, -8, -36, -10, -42][i];
      const s = polar(h, 44, torsoAng);
      const wStart = add(s, 3, 43);
      const wEnd = add(h, [23, 18, 28, 24, 18, 20][i], -4);
      const w = mix(wStart, wEnd, t);
      const e = ik2(s, w, 23, 22, 1); // +1 确保手肘向后上方收紧，符合人体工学
      const k = ik2(h, a, 35, 35, -1);
      let back = '', prop = sidePlate(w, bent ? 12 : 13.5);
      if (pendlay) prop = sidePlate(w, 14);
      if (tbar) prop = line([36, floor - 2], w, 3.6, ink) + sidePlate(add(w, 4, 0), 10);
      if (supported) back = bench([48, 134], [164, 134]);
      if (supported || dbRow) prop = db(w, -18);
      if (dbRow) back += db(add(w, -8, -2), -18);
      const supOpts = supported ? {
        fk: [86, 128], fa: [56, 128], ffoot: [46, 128],
        fw: [146, 127], fe: ik2(add(s, -4, -1), [146, 127], 23, 22, 1)
      } : {};
      return body(s, h, k, a, e, w, Object.assign({
        head: polar(s, 15, torsoAng + 8),
        back, prop
      }, supOpts));
    });

  // 21. 引体向上 / 高位下拉家族（正面几何分段躯干 + 刚性 2 连杆 IK，拉至上胸自然沉肘）
  register('引体向上 负重引体向上 反握引体向上 助力引体向上 高位下拉 对握高位下拉 反握高位下拉',
    '背', [[178, 78], [178, 32]], (t, i) => {
      const seated = i >= 4, assisted = i === 3;
      const width = [34, 34, 22, 30, 36, 20, 24][i];
      const s = [110, seated ? 78 : 74 - 38 * t], h = add(s, 0, 40);
      const sR = add(s, 15, 0);
      const wR = [110 + width, seated ? 34 + 46 * t : 30];
      const eR = ik2(sR, wR, 23, 22, 1);
      const kR = add(h, seated ? 22 : 12, seated ? 8 : 26);
      const aR = add(kR, seated ? 0 : 6, seated ? 34 : 18);
      let back = hanging(), prop = '';
      if (seated) {
        const grip = [110, wR[1]];
        back = seat(h) + tower(44, 17, [110, 17]) + disc([110, 17], 4.8, pad, ink) + line([110, 17], grip, 1.5, '#6B7280') +
          cushion([84, 118], [136, 118], 6);
        prop = line(add(grip, -width - 6, 0), add(grip, width + 6, 0), 3.6, ink);
        if (i === 5) prop += line(wR, add(wR, 0, -9), 3.6, ink) + line(mirror(wR), mirror(add(wR, 0, -9)), 3.6, ink);
      }
      if (assisted) back += post(154, 68) + cushion(add(kR, -34, 7), add(kR, 14, 7), 6);
      if (i === 1) prop = weightBelt(h);
      return front(s, h, kR, aR, eR, wR, {
        head: add(s, 0, -16),
        back, prop
      });
    });
  for (const id of ['lat_pulldown', 'neutral_lat_pulldown', 'underhand_lat_pulldown']) {
    motions[id].path = arrow([176, 30], [176, 78]);
  }

  // 22. 龙门架直臂下压 / 面拉 / 绳索下压 / 绳索三头 / 绳索弯举
  register('直臂下压 面拉 绳索下压 绳索三头屈伸 绳索弯举', '臂', [[150, 78], [150, 112]], (t, i) => {
    const straight = i === 0, face = i === 1, rope = i === 3, curl = i === 4;
    const s = [straight ? 115 : 104, 56], h = [97, 98];
    let e = add(s, 3, 23);
    let w = polar(e, 23, curl ? 72 - 134 * t : -14 + 92 * t);
    if (straight) {
      w = polar(s, 43, -24 + 108 * t);
      e = ik2(s, w, 23, 22, 1);
    }
    if (face) {
      e = [126 - 35 * t, 55 + 5 * Math.sin(Math.PI * t)];
      w = polar(e, 22, -4 - 28 * t);
    }
    const fork = rope || face;
    const fw = add(w, fork ? -5 - 12 * t : -8, -2);
    const grip = fork ? add(mix(w, fw, 0.5), face ? 14 : 6, face ? 0 : -12) : w;
    const prop = fork ? line(grip, w, 2.8, ink) + line(grip, fw, 2.8, ink) + disc(w, 3.6, ink) + disc(fw, 3.6, ink) :
      line(add(w, -12, 0), add(w, 6, 0), 3.6, ink);
    return body(s, h, [106, 130], [98, 162], e, w, {
      head: add(s, 3, -16),
      extRot: face,
      fw,
      back: tower(185, curl ? 154 : face ? 45 : 16, grip),
      prop
    });
  });
  motions.straight_arm_pulldown.target = '背';
  motions.straight_arm_pulldown.path = arrow([162, 40], [136, 114], [176, 86]);
  motions.face_pull.target = '肩背';
  motions.face_pull.path = arrow([158, 28], [122, 22]);
  motions.cable_curl.path = arrow([144, 102], [138, 54], [160, 82]);

  // 23. 弯举家族（杠铃 / EZ / 牧师凳全部改用端视圆片）
  register('杠铃弯举 EZ杆弯举 哑铃弯举 锤式弯举 牧师凳弯举 上斜哑铃弯举', '臂',
    [[154, 104], [148, 44], [176, 70]], (t, i) => {
      const ez = i === 1, hammer = i === 3, preacher = i === 4, incline = i === 5, seated = preacher || incline;
      const h = seated ? [100, 118] : [103, 96];
      const s = incline ? [76, 84] : preacher ? [104, 74] : [104, 54];
      const e = preacher ? add(s, 17, 17) : add(s, 2, 24);
      const w = polar(e, 23, preacher ? 42 - 118 * t : 76 - 136 * t);
      let back = seated ? seat(h, incline ? 24 : 0) : '';
      if (preacher) back += post(128, 104) + cushion([102, 82], [130, 110], 7);
      const angle = hammer ? 90 : 72 * (1 - t);
      const useBar = i < 2 || preacher;
      if (!useBar) back += db(add(w, -8, -2), angle);
      return body(s, h, seated ? [134, 125] : [107, 129], seated ? [138, 162] : [104, 162], e, w, {
        head: incline ? [66, 71] : add(s, 2, -16),
        back,
        prop: useBar ? sidePlate(w, 10, ez || preacher) : db(w, angle)
      });
    });

  // 24. 过头臂屈伸家族
  register('过头绳索臂屈伸 哑铃颈后臂屈伸', '臂', [[68, 56], [112, 16], [64, 16]], (t, i) => {
    const dbExt = i === 1;
    const s = dbExt ? [108, 68] : [122, 60], h = dbExt ? [108, 108] : [98, 98];
    const e = add(s, dbExt ? 2 : 16, dbExt ? -21 : -16);
    const w = polar(e, 22, (dbExt ? 142 : 162) + 124 * t);
    return body(s, h, [128, 130], [123, 162], e, w, {
      head: add(s, dbExt ? 4 : 10, -15),
      fa: dbExt ? [90, 162] : [68, 162],
      fk: dbExt ? [94, 130] : [80, 128],
      back: dbExt ? '' : tower(39, 124, w),
      prop: dbExt ? db(w, 86) : line(w, add(w, -11, -4), 3.6, ink)
    });
  });

  // 25. 侧平举 / 前平举（侧平举采用精修方案 D 正面，前平举采用侧面）
  register('哑铃侧平举 绳索侧平举 哑铃前平举', '肩', [[156, 102], [176, 52], [178, 82]], (t, i) => {
    const side = i !== 2, cable = i === 1;
    const s = [110, 54], h = [110, 96];
    const ang = 80 - 78 * t;
    if (side) {
      const sR = [125, 54];
      const eR = polar(sR, 22, ang), wR = polar(eR, 21, ang - 12);
      const opts = cable ? {
        fe: [74, 72], fw: [50, 68],
        back: tower(49, 142, wR),
        prop: disc(wR, 4, pad, ink)
      } : {
        prop: db(wR, 90 - ang + 15) + db(mirror(wR), -(90 - ang + 15))
      };
      return front(s, h, [121, 129], [122, 162], eR, wR, Object.assign({ head: [110, 35] }, opts));
    }
    const e = polar(s, 22, ang), w = polar(e, 21, ang - 10);
    return body(s, h, [112, 129], [108, 162], e, w, {
      head: [110, 37],
      back: db(add(w, -7, -1), 0),
      prop: db(w, 0)
    });
  });

  // 26. 耸肩（正面分段几何人偶）
  register('哑铃耸肩 杠铃耸肩', '斜方', [[156, 94], [156, 72]], (t, i) => {
    const s = [110, 57 - 8 * t], h = [110, 99];
    const eR = [128, s[1] + 22], wR = [130, s[1] + 44];
    return front(s, h, [122, 130], [125, 162], eR, wR, {
      head: [110, 34],
      straightArm: true,
      prop: i ? frontBar([110, wR[1]], 42) : db(wR, 90) + db(mirror(wR), 90)
    });
  });

  // 27. 卷腹 / 仰卧举腿 / 死虫式
  register('卷腹 仰卧举腿 死虫式', '腹', [[48, 132], [70, 98], [46, 110]], (t, i, alternate) => {
    const h = [108, 154];
    const s = polar(h, 45, 180 + (i === 0 ? 36 * t : 0));
    let k = [134, 126], a = [158, 162];
    let e = add(s, 14, -18), w = add(s, -6, -12);
    const head = add(s, -16, -4 - (i === 0 ? 8 * t : 0));
    const opts = { head, back: line([20, floor - 1], [192, floor - 1], 3.5, steelLight) };
    if (i === 1) {
      k = polar(h, 34, -8 - 80 * t);
      a = polar(k, 34, -4 - 80 * t);
      e = add(s, 22, 6);
      w = add(s, 45, 7);
      opts.straightArm = true;
      opts.straightLeg = true;
    }
    if (i === 2) {
      const arm = alternate ? 0 : t, leg = alternate ? t : 0;
      e = polar(s, 23, -90 - 78 * arm);
      w = polar(e, 22, -92 - 78 * arm);
      opts.fe = polar(s, 23, -90 - 78 * leg);
      opts.fw = polar(opts.fe, 22, -92 - 78 * leg);
      k = polar(h, 34, -90 + 78 * leg);
      a = polar(k, 34, -4 * leg);
      opts.fk = polar(h, 34, -90 + 78 * arm);
      opts.fa = polar(opts.fk, 34, -4 * arm);
      opts.straightArm = true;
    }
    return body(s, h, k, a, e, w, opts);
  }, { lift: 22 });
  motions.lying_leg_raise.path = arrow([186, 142], [124, 76], [182, 82]);
  motions.dead_bug.path = arrow([150, 106], [180, 134]);
  motions.dead_bug.startAtZero = true;

  // 28. 绳索跪姿卷腹（躯干局部坐标系固定头与抓绳肘，彻底避免碰撞）
  register('绳索跪姿卷腹', '腹', [[144, 58], [162, 102], [166, 68]], t => {
    const h = [96, 126], ang = -68 + 66 * t;
    const s = polar(h, 42, ang);
    const head = polar(s, 15, ang + 14);
    const w = polar(s, 17, ang - 16);
    const e = polar(s, 21, ang + 52);
    return body(s, h, [112, 160], [76, 161], e, w, {
      head,
      foot: [66, 161],
      back: tower(187, 18, w),
      prop: line(w, add(w, -10, 4), 3.4, ink)
    });
  });

  // 29. 悬垂举腿（身体居中垂于单杠正下方，头微前出便于识别）
  register('悬垂举腿', '腹', [[148, 148], [180, 98], [178, 144]], t => {
    const s = [110, 74], h = [110, 114 - 4 * t];
    const legAng = 88 - 98 * t;
    const k = polar(h, 30, legAng - 6);
    const a = polar(k, 28, legAng + 8);
    return body(s, h, k, a, [110, 52], [110, 30], {
      head: [115, 59],
      straightArm: true,
      back: hanging(),
      foot: polar(a, 11, legAng - 80)
    });
  });

  // 30. 健腹轮
  register('健腹轮', '腹', [[120, 122], [176, 122]], t => {
    const k = [65, 160], h = polar(k, 34, -86 + 58 * t), s = polar(h, 44, -26 + 21 * t);
    const reach = Math.sqrt(Math.max(100, 44 * 44 - Math.pow(154 - s[1], 2)));
    const w = [s[0] + reach, 154];
    const e = ik2(s, w, 23, 22, 1);
    return body(s, h, k, [31, 160], e, w, {
      foot: [21, 163],
      head: add(s, 15, -7),
      straightArm: true,
      prop: sidePlate(w, 11)
    });
  }, { lift: 22 });

  // 31. 绳索伐木
  register('绳索伐木', '腹', [[72, 26], [160, 82]], t => {
    const s = [102 + 14 * t, 56], h = [110, 98];
    const w = mix([74, 34], [148, 86], t);
    const e = ik2(s, w, 23, 22, 1);
    return body(s, h, [130, 129], [142, 162], e, w, {
      head: add(s, 2, -16),
      straightArm: true,
      fa: [76, 162], fk: [88, 129], ffoot: [66, 163],
      fe: ik2(add(s, -10, 0), w, 23, 22, 1), fw: add(w, -4, -3),
      back: tower(33, 19, w),
      prop: line(add(w, -6, 3), add(w, 6, -5), 3.6, ink)
    });
  });

  // 32. 有氧连续交替动作（踏板相差半周）
  function stride(t, opposite) {
    const theta = Math.PI * (t + (opposite ? 1 : 0));
    return [Math.cos(theta), Math.sin(theta)];
  }
  register('步行', '股臀', [[145, 90], [178, 90]], (t, i, alternate) => {
    const [step, swing] = stride(t, alternate);
    const h = [108, 97 - 3 * swing * swing], s = add(h, 3, -43);
    // 前脚落地后向后承重，另一条腿小幅离地向前摆，无腾空期。
    const a = [108 + 20 * step, 162 - 8 * Math.max(0, -swing)];
    const fa = [104 - 20 * step, 161 - 8 * Math.max(0, swing)];
    const e = polar(s, 22, 99 + 27 * step), fe = polar(add(s, -4, -1), 22, 99 - 27 * step);
    return body(s, h, ik2(h, a, 35, 34, -1), a, e, polar(e, 21, 74 + 27 * step), {
      head: add(s, 2, -16),
      fa, fk: ik2(add(h, -4, -1), fa, 35, 34, -1),
      fe, fw: polar(fe, 21, 74 - 27 * step)
    });
  }, { continuous: true });

  register('跑步机匀速 跑步机坡走 楼梯机', '股臀', [[58, 82], [86, 58]], (t, i, alternate) => {
    const [step, swing] = stride(t, alternate), stairs = i === 2, slope = i === 1;
    const h = [106, (stairs ? 77 : 90) - 4 * Math.abs(swing)], s = add(h, 9, -41);
    function leg(d) {
      const x = d * step, lift = Math.max(0, d * swing);
      return stairs ? [108 + 16 * x, 125 - 12 * x - 18 * lift] : [107 + 26 * x, 151 - (slope ? 7 * x : 0) - (i ? 12 : 26) * lift];
    }
    const a = leg(1), fa = leg(-1);
    const e = polar(s, 22, 94 + 42 * step), fe = polar(s, 22, 94 - 42 * step);
    let back = post(180, 64) + line([156, 56], [184, 68], 5, steelLight) + line([146, 76], [180, 76], 2.8, ink);
    if (stairs) {
      back += line([64, floor], [162, 90], 5, steelLight);
      for (const p of [a, fa]) back += cushion(add(p, -10, 9), add(p, 18, 9), 5);
    } else back += cushion([32, slope ? 164 : 159], [184, slope ? 140 : 159], 7);
    return body(s, h, ik2(h, a, 33, 33, -1), a, e, polar(e, 21, 3 + 34 * step), {
      head: add(s, 5, -16),
      fa, fk: ik2(h, fa, 33, 33, -1), fe, fw: polar(fe, 21, 3 - 34 * step), back
    });
  }, { continuous: true });

  register('单车 椭圆机', '股', [[142, 110], [143, 148], [162, 129]], (t, i, alternate) => {
    const [x, y] = stride(t, alternate), ellip = i === 1;
    const h = ellip ? [99, 91] : [87, 84], s = ellip ? [107, 48] : [112, 49];
    const a = [108 + (ellip ? 28 : 17) * x, 129 + 16 * y];
    const fa = [220 - a[0], 129 - 16 * y];
    const w = ellip ? [146 - 11 * x, 57] : [152, 65];
    const fw = ellip ? [146 + 11 * x, 57] : [147, 64];
    let back = line([38, floor - 1], [182, floor - 1], 4.5, steelLight) + line([159, floor - 2], [154, 62], 3.5, ink) + disc([157, 138], 23, pad, ink);
    if (!ellip) {
      back += line(h, [108, 134], 4, ink) + cushion([72, 94], [99, 94], 5) +
        line([105, 134], [156, 94], 4, steelLight) + disc([108, 134], 13, steelLight, ink);
    }
    for (const [foot, hand] of [[a, w], [fa, fw]]) {
      const pedal = add(foot, 5, 6);
      back += line(ellip ? hand : [108, 134], pedal, 2.8, steel) + line(add(pedal, -13, 0), add(pedal, 13, 0), 3.6, ink);
      if (ellip) back += line(hand, add(hand, 0, -13), 4, ink);
    }
    return body(s, h, ik2(h, a, 34, 34, -1), a, ik2(s, w, 23, 23, 1), w, {
      head: add(s, 7, -15),
      fa, fk: ik2(h, fa, 34, 34, -1), fe: ik2(s, fw, 23, 23, 1), fw, back
    });
  }, { continuous: true });

  register('划船机', '股背', [[138, 70], [64, 70]], t => {
    const h = [102 - 38 * Math.min(1, t * 1.6), 118], a = [128, 136];
    const s = polar(h, 44, -64 - 40 * t);
    const w = [Math.min(166, s[0] + 44) - 30 * Math.max(0, 2 * t - 1), 94];
    const e = ik2(s, w, 24, 23, 1);
    return body(s, h, ik2(h, a, 34, 34, -1), a, e, w, {
      head: polar(s, 15, -64 - 40 * t + 6),
      foot: [137, 128],
      back: post(40, 140) + line([26, 140], [162, 140], 5, steelLight) + cushion(add(h, -14, 12), add(h, 14, 12), 6) +
        disc([173, 134], 29, pad, ink) + disc([173, 134], 19, steelLight, ink) + line([173, 105], w, 1.5, '#6B7280') +
        cushion([122, 150], [142, 122], 5)
    });
  });

  // 33. 入门自重动作：用实际支点区分同类动作，避免套用负重器械图例。
  register('椅子起坐 徒手深蹲', '股臀', [[63, 112], [80, 74]], (t, i) => {
    const chair = i === 0, a = [114, 162];
    // 椅上先前倾移重心再起身；徒手蹲下时双臂向前平举。
    const rise = chair ? Math.max(0, (t - 0.2) / 0.8) : t;
    const h = mix(chair ? [78, 126] : [89, 123], [112, 92], rise);
    const lean = chair ? 8 + 28 * Math.min(1, t / 0.2) : 35;
    const s = polar(h, 44, -88 + lean * (1 - rise));
    const angle = chair ? 3 : 3 + 80 * t;
    const e = polar(s, 22, angle), w = polar(e, 21, angle - 3);
    return body(s, h, ik2(h, a, 36, 34, -1), a, e, w, {
      head: add(s, 4 + 5 * (1 - rise), -16),
      back: chair ? bench([52, 137], [96, 137]) + cushion([52, 135], [48, 85], 6) : ''
    });
  });
  motions.chair_sit_to_stand.startAtZero = true;

  const wall = x => line([x + 3, 23], [x + 3, floor], 6, steelLight) + line([x, 23], [x, floor], 2, steel);
  register('靠墙俯卧撑', '胸臂', [[125, 27], [92, 27]], t => {
    const a = [78, 162], s = polar(a, 111, -65 - 14 * t), h = mix(s, a, 0.39);
    const w = [143, 59];
    return body(s, h, mix(h, a, 0.5), a, ik2(s, w, 23, 22, 1), w, {
      head: mix(s, h, -0.38), fw: add(w, 0, -1), back: wall(145)
    });
  });

  register('跪姿俯卧撑', '胸臂', [[187, 147], [187, 111]], t => {
    const k = [79, 160], a = [45, 160], s = polar(k, 78, -12 - 22 * t);
    const h = mix(s, k, 0.56), w = [147, 163];
    return body(s, h, k, a, ik2(s, w, 24, 23, 1), w, {
      foot: [34, 162], back: line([26, 165], [188, 165], 3.5, steelLight)
    });
  }, { lift: 24 });

  register('肩背活动', '肩背', [[149, 40], [119, 40]], t => {
    const s = [100, 53], h = [100, 96], w = add(s, 43 - 33 * t, 1 + 19 * t);
    return body(s, h, [102, 129], [100, 162], ik2(s, w, 22, 21, 1), w);
  }, { startAtZero: true });

  register('鸟狗式', '腹臀', [[161, 146], [193, 122], [185, 144]], (t, i, alternate) => {
    const h = [98, 124], s = [143, 120];
    // 每次先回到四点支撑再换边；近侧手臂与远侧腿同步伸展。
    const arm = alternate ? 0 : t, leg = alternate ? t : 0;
    const w = polar(s, 43, 90 - 82 * arm), fw = polar(add(s, -4, -1), 43, 90 - 82 * leg);
    const k = polar(h, 36, 90 + 88 * leg), fk = polar(add(h, -4, -1), 36, 90 + 88 * arm);
    const a = add(k, -34, 0), fa = add(fk, -34, 0);
    return body(s, h, k, a, mix(s, w, 0.5), w, {
      head: add(s, 16, -10), foot: add(a, -10, 2),
      fe: mix(add(s, -4, -1), fw, 0.5), fw, fk, fa, ffoot: add(fa, -10, 2),
      back: line([36, 165], [184, 165], 3.5, steelLight)
    });
  }, { lift: 30, startAtZero: true });
  motions.bird_dog.path += arrow([52, 146], [21, 112], [28, 139]);

  register('站姿提踵', '小腿', [[83, 160], [83, 137]], t => {
    // 前掌固定，以脚尖为支点抬高脚跟；手只轻扶墙面。
    const foot = [114, 163], a = polar(foot, 13, 184 + 46 * t);
    const k = add(a, 1, -34), h = add(a, 0, -68), s = add(h, 0, -43);
    const fw = [139, 57];
    return body(s, h, k, a, add(s, 1, 22), add(s, 7, 42), {
      head: add(s, 2, -16), foot, fw, fe: ik2(add(s, -4, -1), fw, 23, 22, 1), back: wall(141)
    });
  }, { startAtZero: true });

  function resolve(key, opts) {
    return motions[key] || motions[Guide.get(key, opts && opts.meta).motionId];
  }
  function draw(m, t, opts, alternate) {
    const still = opts && opts.reducedMotion;
    const p = m.pose(still ? 1 : t, still ? false : alternate);
    let inner = line([16, floor], [204, floor], 1.5, floorColor) + p.back;
    if (still) {
      const ghost = m.pose(0, false);
      inner += `<g opacity=".2">${ghost.back}${figure(ghost, m.target, 0)}</g>`;
    }
    const intensity = m.continuous ? (1 - Math.cos(Math.PI * (t + (alternate ? 1 : 0)))) / 2 : t;
    inner += figure(p, m.target, still ? 1 : intensity);
    if (!opts || !opts.thumbnail) inner += m.path;
    return `<g transform="translate(0 ${-(m.lift || 0)})" fill="none" stroke-linecap="round" stroke-linejoin="round">${inner}</g>`;
  }

  function renderSvg(key, phase, opts) {
    const t = Math.max(0, Math.min(1, Number(phase) || 0));
    return '<svg xmlns="http://www.w3.org/2000/svg" width="220" height="180" viewBox="0 0 220 180">' +
      draw(resolve(key, opts), t, opts, false) + '</svg>';
  }
  function frameInner(key, seconds, opts) {
    const m = resolve(key, opts);
    const cycle = Math.max(0, Number(seconds) || 0) / m.tempo;
    const alternate = Math.floor(cycle) % 2 === 1;
    const u = m.startAtZero ? (cycle + 0.5) % 1 : cycle % 1;
    if (m.continuous) return draw(m, u, opts, alternate);
    const ease = x => (1 - Math.cos(Math.PI * x)) / 2;
    const end = 0.5 + (m.pause || 0.15);
    const t = u < 0.15 ? 1 : u < 0.5 ? 1 - ease((u - 0.15) / 0.35) : u < end ? 0 : ease((u - end) / (1 - end));
    return draw(m, t, opts, alternate);
  }
  // 供验收脚本检查全部动作的关节弯曲方向、骨长稳定性与视口边界。
  function _inspect(key, phase) {
    const m = resolve(key);
    const p = m.pose(phase, false);
    const lift = m.lift || 0;
    const head = p.head || (p.front ? add(p.s, 0, -19) : mix(p.s, p.h, -0.36));
    return {
      front: !!p.front,
      anterior: p.anterior,
      extRot: !!p.extRot,
      straightArm: !!p.straightArm,
      straightLeg: !!p.straightLeg,
      lift,
      s: p.s, h: p.h, k: p.k, a: p.a, e: p.e, w: p.w, head,
      upperArm: dist(p.front ? add(p.s, 15, 0) : p.s, p.e),
      forearm: dist(p.e, p.w),
      thigh: dist(p.front ? add(p.h, 9, 0) : p.h, p.k),
      shin: dist(p.k, p.a),
      torso: dist(p.s, p.h)
    };
  }
  return { renderSvg, frameInner, ids: () => Object.keys(motions), _inspect };
});
