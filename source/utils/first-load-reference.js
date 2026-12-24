// Baechle & Earle, Fitness Weight Training (3rd ed.), tables 4.2/4.3.
// These are trial loads for 12–15 reps, not percentages of a 1RM.
// See docs/first-training.md for applicability, exclusions and product conversions.
const limits = { female: 64, male: 79 };
const references = {
  '坐姿器械推胸': { exercise: 'Chest press', female: 0.27, male: 0.55 },
  '坐姿器械推肩': { exercise: 'Shoulder press', female: 0.20, male: 0.35 },
  '坐姿划船': { exercise: 'Seated row', female: 0.20, male: 0.40 },
  '站姿哑铃推肩': { exercise: 'Standing press', female: 0.22, male: 0.38, pair: true },
  '哑铃俯身划船': { exercise: 'Bent-over row', female: 0.35, male: 0.45, pair: true },
  '锤式弯举': { exercise: 'Biceps curl', female: 0.23, male: 0.30, pair: true }
};

const onsiteNotes = {
  '腿举': '先确认空车阻力。不要把其他腿举机的读数当作要加的杠铃片；按现场实际负重记录。',
  '高脚杯深蹲': '先徒手试蹲，能稳住再双手捧一只轻哑铃，记录这一只的重量。',
  '哑铃罗马尼亚硬拉': '先徒手熟悉屈髋，再选能控制的一对哑铃，按单只记录。',
  '哑铃分腿蹲': '先徒手扶稳试做，需要负重时再拿一对轻哑铃，按单只记录。'
};

function eligible(profile) {
  return !!profile && (profile.gender === 'female' || profile.gender === 'male') &&
    Number.isFinite(profile.bodyWeight) && profile.bodyWeight >= 30 && profile.bodyWeight <= 300;
}

function hint(name, equip) {
  return onsiteNotes[name] || (equip === '哑铃'
    ? '先用能控制的轻哑铃试做，按单只记录实际重量。'
    : '先调好器械，用能控制的轻档试做，按本机的实际配重记录。');
}

// Limit this fallback to explicitly requested, non-prescribed beginner sets.
// `snap` uses the engine's physical dumbbell ladder (not a plan's progression step).
function estimate(slot, profile, step, snap) {
  const { name, equip, scheme } = slot;
  if (!profile || slot.prog !== 'dual' || !scheme || scheme.fixedDumbbells || scheme.nativeLoad ||
      !['器械', '哑铃'].includes(equip) || !(step > 0)) return null;
  const base = { step, equip, unit: equip === '哑铃' ? 'kg 单只' : 'kg' };
  const onsite = { ...base, kind: 'onsite', weight: null, source: '现场试重',
    calculation: '', refName: '', note: hint(name, equip) };
  const ref = references[name];
  if (!eligible(profile) || !ref || !!ref.pair !== (equip === '哑铃') ||
      !(scheme.repMin >= 8 && scheme.repMax <= 15)) return onsite;

  const { gender, bodyWeight } = profile;
  const kg = Math.min(limits[gender], bodyWeight);
  const factor = ref[gender];
  // For a pair only: divide the reference total equally and leave a 20% margin.
  // The margin is a product safeguard, not a published or validated coefficient.
  const raw = kg * factor * (ref.pair ? 0.8 / 2 : 1);
  const weight = ref.pair ? snap(raw, step, 'floor') : Math.floor((raw + 1e-9) / step) * step;
  if (!(weight > 0)) return onsite;
  const cap = kg < bodyWeight ? `按表中上限 ${kg} kg 计算。` : '';
  const conversion = ref.pair ? ' ÷ 2 × 0.8' : '';
  return {
    ...base, kind: ref.pair ? 'estimate' : 'direct', weight,
    source: '《Fitness Weight Training》第 3 版，表 ' + (gender === 'female' ? '4.2' : '4.3'),
    refName: ref.exercise,
    calculation: `${cap}${kg} × ${factor}${conversion} = ${Number(raw.toFixed(3))} kg，按${ref.pair ? '单只哑铃' : step + ' kg '}档位向下取整。`,
    note: (ref.pair ? '相近动作总重对半分，再保守下调 20%，是产品估算，不是教材原值。' : '') +
      '参考表针对健康成人初学者试做 12–15 次。按计划次数试做，保留约 2–3 次余力，实际档位以现场为准。'
  };
}

// One suggested step only. The caller must obtain confirmation before changing an unlogged set.
function suggest(trial, currentWeight, feeling, reps, minReps, nudgeDumbbell) {
  const w = Number(currentWeight);
  if (!trial || trial.fixed || !(trial.step > 0) || !Number.isFinite(w) || !(w > 0) ||
      !['light', 'ok', 'heavy'].includes(feeling) || !Number.isFinite(reps) || reps < 0 || !(minReps > 0)) {
    return { weight: null, note: '请先确认实际重量和次数。' };
  }
  const down = feeling === 'heavy' || reps < minReps;
  if (!down && feeling === 'ok') return { weight: w, note: '保持这个重量，留出约 2–3 次余力。' };
  const dir = down ? -1 : 1;
  const next = trial.equip === '哑铃' && nudgeDumbbell
    ? nudgeDumbbell(w, dir, trial.step)
    : Number((w + dir * trial.step).toFixed(2));
  if (!(next > 0)) return { weight: null, note: '没有更轻的可用档位时，先停下或换个动作。' };
  return { weight: next, note: down ? '建议减一档，动作不稳就先停下。' : '动作稳定且明显轻松，可以再加一档。' };
}

module.exports = { estimate, eligible, hint, suggest };
