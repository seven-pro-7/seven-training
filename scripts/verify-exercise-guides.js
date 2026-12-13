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
// 人体工学自检：全部 105 个动作的肘/膝屈曲方向、骨长稳定与视口边界。
const cross2 = (a,b,c) => (b[0]-a[0])*(c[1]-b[1]) - (b[1]-a[1])*(c[0]-b[0]);
for (const x of GZ.LIB) {
  const samples = [0, 0.25, 0.5, 0.75, 1].map(t => Motion._inspect(x.name, t));
  for (const p of samples) {
    for (const pt of [p.head, p.s, p.h, p.k, p.a, p.e, p.w]) {
      const y = pt[1] - p.lift;
      assert.ok(pt[0] >= 4 && pt[0] <= 216 && y >= 2 && y <= 176, `视口越界: ${x.name}`);
    }
    if (!p.front) {
      if (!p.extRot && !p.straightArm) {
        assert.ok(cross2(p.s, p.e, p.w) <= 15, `手肘反折: ${x.name}`);
      }
      if (!p.straightLeg) {
        assert.ok(cross2(p.h, p.k, p.a) >= -15, `膝关节反折: ${x.name}`);
      }
    }
  }
  const bones = samples[0].front
    ? ['upperArm', 'forearm', 'shin', 'torso']
    : (samples[0].extRot ? ['forearm', 'thigh', 'shin', 'torso'] : ['upperArm', 'forearm', 'thigh', 'shin', 'torso']);
  for (const bone of bones) {
    const vals = samples.map(s => s[bone]);
    assert.ok(Math.min(...vals) >= 10 && Math.max(...vals) / Math.min(...vals) <= 1.35, `骨长异常(${bone}): ${x.name}`);
  }
}
console.log(`通过：${names.length} 个动作、${pictures.length} 份 SVG、双周期插值、人体工学校验、旧名与自定义回退`);
