// 获取 canvas 2d 上下文（含 dpr 适配与小程序 Canvas 缓动动画支持）
const _activeAnims = {};

function getCtx(page, id, attempt) {
  const tryNo = attempt || 0;
  return new Promise((resolve) => {
    wx.createSelectorQuery().in(page).select('#' + id).fields({ node: true, size: true }).exec((res) => {
      const hit = res && res[0];
      if (!hit || !hit.node || !hit.width || !hit.height) {
        if (tryNo < 3) {
          setTimeout(() => getCtx(page, id, tryNo + 1).then(resolve), 32);
          return;
        }
        return resolve(null);
      }
      const c = hit.node, w = hit.width, h = hit.height;
      const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      const dpr = info.pixelRatio || 2;
      c.width = w * dpr;
      c.height = h * dpr;
      const ctx = c.getContext('2d');
      ctx.scale(dpr, dpr);
      resolve({ ctx, w, h, node: c });
    });
  });
}

function cancelCanvasAnim(key) {
  const rec = _activeAnims[key];
  if (!rec) return;
  rec.cancelled = true;
  if (rec.raf && rec.node && typeof rec.node.cancelAnimationFrame === 'function') {
    try { rec.node.cancelAnimationFrame(rec.raf); } catch (e) {}
  }
  delete _activeAnims[key];
}

function cancelAllCanvasAnims(prefix) {
  const p = typeof prefix === 'string' ? prefix : '';
  Object.keys(_activeAnims).forEach((k) => {
    if (!p || k.indexOf(p) === 0) cancelCanvasAnim(k);
  });
}

function animateCanvas(node, draw, opts) {
  if (typeof draw !== 'function') {
    throw new TypeError('animateCanvas(node, draw, opts) requires draw to be a function');
  }
  opts = opts || {};
  const key = opts.key || '__canvas__';
  const duration = opts.duration || 950;
  cancelCanvasAnim(key);
  if (!node || typeof node.requestAnimationFrame !== 'function') {
    draw(1);
    return;
  }
  const rec = { node, raf: 0, cancelled: false };
  _activeAnims[key] = rec;
  const started = Date.now();
  const step = () => {
    if (rec.cancelled) return;
    const p = Math.min(1, (Date.now() - started) / duration);
    const eased = 1 - Math.pow(1 - p, 3);
    draw(eased);
    if (p < 1) {
      rec.raf = node.requestAnimationFrame(step);
    } else {
      delete _activeAnims[key];
    }
  };
  rec.raf = node.requestAnimationFrame(step);
}

module.exports = { getCtx, animateCanvas, cancelCanvasAnim, cancelAllCanvasAnims };
