// 页面重绘只保留同一动作的播放进度；离屏、隐藏和手动暂停期间不推进时钟。
(function () {
  'use strict';
  const motion = window.GZExerciseMotion;
  const media = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  const stages = new Map();
  const observer = window.IntersectionObserver && new IntersectionObserver(entries => {
    for (const entry of entries) {
      const stage = stages.get(entry.target);
      if (!stage) continue;
      stage.visible = entry.isIntersecting;
      schedule(stage);
    }
  });

  function paint(stage) {
    const html = motion.frameInner(stage.id, stage.time, { reducedMotion: stage.still });
    if (html !== stage.frame) stage.svg.innerHTML = stage.frame = html;
  }
  function schedule(stage) {
    if (stage.still || stage.paused || document.hidden || !stage.visible) {
      cancelAnimationFrame(stage.raf);
      stage.raf = stage.last = 0;
    } else if (!stage.raf) stage.raf = requestAnimationFrame(stage.tick);
  }
  function refresh(stage) {
    stage.still = !!(media && media.matches) || window.CompanionView.pref().motion === false;
    const label = stage.paused ? '播放' : '暂停';
    stage.play.setAttribute('aria-label',label);
    stage.play.textContent = label;
    stage.play.hidden = stage.slow.hidden = stage.still;
    stage.slow.setAttribute('aria-pressed',String(stage.half));
    paint(stage);
    schedule(stage);
  }
  function destroyAll() {
    if (observer) observer.disconnect();
    stages.forEach((stage,el) => {
      cancelAnimationFrame(stage.raf);
      el.removeEventListener('click',stage.click);
    });
    stages.clear();
  }
  function attachAll(root) {
    const previous = Array.from(stages.values());
    destroyAll();
    (root || document).querySelectorAll('.ex-stage[data-motion]').forEach((el,index) => {
      const id = el.dataset.motion, old = previous[index];
      const prior = old && old.id === id ? old : {time:0,paused:false,half:false};
      const stage = {
        id, time:prior.time, paused:prior.paused, half:prior.half,
        play:el.querySelector('[data-ex-play]'), slow:el.querySelector('[data-ex-slow]'),
        svg:el.querySelector('.ex-figure svg'), visible:!observer, last:0, raf:0
      };
      stage.tick = now => {
        if (!el.isConnected) return;
        if (stage.last) stage.time += Math.min(100,now-stage.last) / (stage.half ? 2000 : 1000);
        stage.last = now;
        stage.raf = 0;
        paint(stage);
        schedule(stage);
      };
      stage.click = event => {
        if (stage.still) return;
        if (event.target.closest('[data-ex-slow]')) stage.half = !stage.half;
        else if (event.target.closest('[data-ex-play],.ex-figure')) stage.paused = !stage.paused;
        else return;
        event.stopPropagation();
        refresh(stage);
      };
      stages.set(el,stage);
      el.addEventListener('click',stage.click);
      if (observer) observer.observe(el);
      refresh(stage);
    });
  }
  const refreshAll = () => stages.forEach(refresh);
  if (media && media.addEventListener) media.addEventListener('change',refreshAll);
  else if (media && media.addListener) media.addListener(refreshAll);
  document.addEventListener('visibilitychange',refreshAll);
  window.addEventListener('storage',refreshAll);
  window.ExerciseStage = {attachAll,destroyAll,refreshAll};
})();
