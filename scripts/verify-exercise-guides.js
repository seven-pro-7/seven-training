// node scripts/verify-exercise-guides.js — JS 端穷举，标准库 XML 解析器复核导出的单帧。
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const GZ = require('../source/utils/engine');
const Recap = require('../source/utils/recap');
const Guide = require('../source/utils/exercise-guide');
const Motion = require('../source/utils/exercise-motion');
const names = GZ.libUnique().map(x => x.name);
assert.equal(names.length, GZ.LIB.length);
assert.deepEqual(Guide.allNames().sort(), names.slice().sort());
assert.deepEqual(Motion.ids().sort(), names.map(n => Guide.get(n).motionId).sort());
const pictures = [], sequences = new Set();
function valid(svg, name) {
  assert.doesNotMatch(svg, /NaN|Infinity|undefined|null|<image|href=|[^\x00-\x7F]/, name);
  assert.match(svg, /<path d="M[-\d.,]+L[-\d.,]+"/, name);
  assert.match(svg, /#2D8A5B/, name);
}
for (const x of GZ.LIB) {
  const n = x.name, g = Guide.get(n);
  assert.ok(!g.fallback && g.equipLabel && g.primary.length && Array.isArray(g.secondary), n);
  assert.ok(g.cues.length === 3 && g.cues.every(Boolean) && g.tempo > 0, n);
  assert.notEqual(GZ.patternOfPart(x.part).id, 'other', n);
  if (x.equip !== '有氧') assert.ok(Recap.regionOfPart(x.part), n);
  const first = Motion.renderSvg(n,0), last = Motion.renderSvg(g.motionId,1);
  assert.notEqual(first,last,n);
  assert.equal(first, Motion.renderSvg(g.motionId,0));
  const still = Motion.renderSvg(n,1,{reducedMotion:true});
  assert.match(still,/opacity=".2"/);
  assert.match(still,/#E06A3C/);
  assert.equal(Motion.frameInner(n,.25,{reducedMotion:true}), Motion.frameInner(n,g.tempo+.25,{reducedMotion:true}));
  const thumb = Motion.renderSvg(n,.65,{thumbnail:true});
  assert.doesNotMatch(thumb,/stroke-dasharray/);
  pictures.push(first,last,still,thumb);
  const frames = new Set();
  for (let step=0; step<=80; step++) {
    const frame = Motion.frameInner(n,step*g.tempo/40);
    valid(frame,n);
    frames.add(frame);
  }
  assert.ok(frames.size >= 12,n);
  sequences.add(first+last+g.tempo);
}
assert.equal(sequences.size,names.length);
pictures.forEach(svg => valid(svg,'svg'));
const xml = spawnSync('python3',['-c','import sys, xml.etree.ElementTree as ET; ET.parse(sys.stdin)'],
  {input:'<root>'+pictures.join('')+'</root>'});
assert.equal(xml.status,0,String(xml.stderr));
assert.equal(GZ.libFindIn(null,'早安式体前屈').name,'杠铃早安式');
assert.equal(Motion.renderSvg('早安式体前屈',.5),Motion.renderSvg('杠铃早安式',.5));
const db = GZ.defaults(false);
db.exerciseBaselines = {'早安式体前屈':{lastWeight:37.5,source:'manual'}};
const old = GZ.buildLibrary(db,{catalog:true,q:'早安式体前屈',current:'早安式体前屈'}).list;
assert.equal(old.length,1);
assert.ok(old[0].current && old[0].name==='杠铃早安式');
assert.equal(old[0].rec,'37.5');
assert.deepEqual(Object.keys(db.exerciseBaselines),['早安式体前屈']);
GZ.setBaseline(db,'杠铃早安式',40);
assert.deepEqual(Object.keys(db.exerciseBaselines),['早安式体前屈']);
for (const name of ['杠铃早安式','早安式体前屈']) {
  assert.equal(GZ.recommendWeight(db,name,'T3',{preferLast:false}).weight,40);
}
const custom = Guide.get('自定义推胸',{part:'上肢·水平推',equip:'哑铃'});
assert.ok(custom.fallback && custom.equipLabel.includes('参考示意'));
assert.equal(custom.refName,'哑铃卧推');
assert.ok(Guide.get('constructor').fallback);
const squat = s => Motion.frameInner('杠铃深蹲',s);
assert.equal(squat(0),squat(.44));
assert.equal(squat(1.5),squat(1.94));
assert.equal(squat(0),squat(3));
console.log(`通过：${names.length} 个动作、${pictures.length} 份 SVG、双周期插值、旧名与自定义回退`);
