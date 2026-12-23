const Guide = require('./exercise-guide');
const Motion = require('./exercise-motion');

// renderSvg 只输出 ASCII。用本地 data URI，不写用户文件，也不依赖网络。
function picture(id, thumbnail, phase = 0.7) {
  const svg = thumbnail
    ? Motion.renderSvg(id, phase, { thumbnail: true })
    : Motion.renderSvg(id, 1, { reducedMotion: true });
  if (!wx.arrayBufferToBase64) return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  const bytes = new Uint8Array(svg.length);
  for (let i = 0; i < svg.length; i++) bytes[i] = svg.charCodeAt(i);
  return 'data:image/svg+xml;base64,' + wx.arrayBufferToBase64(bytes.buffer);
}

function detail(name, meta) {
  const guide = Guide.get(name, meta);
  return {
    name, motionId: guide.motionId, src: picture(guide.motionId, false), equipLabel: guide.equipLabel,
    primary: guide.primary.join('、'), secondary: guide.secondary.join('、'),
    cues: guide.cues, simpleCue: guide.simpleCue, reference: guide.fallback ? guide.refName : ''
  };
}

// 列表只存图键和摘要；图片按页缓存、分批过桥，搜索和切换筛选时不重发整库 SVG。
function list(page, items) {
  let batch = {}, size = 0;
  const rows = items.map((item) => {
    const guide = Guide.get(item.name, item);
    const id = guide.motionId, key = 'thumbs.' + id;
    if (!page.data.thumbs[id] && !batch[key]) {
      batch[key] = picture(id, true);
      size += batch[key].length;
      if (size >= 96 * 1024) {
        page.setData(batch);
        batch = {};
        size = 0;
      }
    }
    return Object.assign({}, item, { motionId: id });
  });
  if (size) page.setData(batch);
  return rows;
}

// 纪录卡指向实际动作，未知动作不借用其他动作的示意图。
function recordThumbnail(name, meta) {
  const guide = Guide.get(name, meta);
  if (guide.fallback) return '';
  const phase = { barbell_back_squat: 0.03, barbell_rdl: 0.17, barbell_bench_press: 0.57, seated_dumbbell_press: 0.94 };
  return picture(guide.motionId, true, phase[guide.motionId]);
}

module.exports = { detail, list, recordThumbnail };
