const Motion = require('../../utils/exercise-motion.js');
const Guide = require('../../utils/exercise-guide.js');
const { renderMotionToCanvas } = require('../../utils/svg-canvas.js');

Component({
  properties: {
    guide: {
      type: Object,
      value: null,
      observer() {
        this.syncMotion();
      }
    },
    motionId: {
      type: String,
      value: '',
      observer() {
        this.syncMotion();
      }
    },
    compact: {
      type: Boolean,
      value: false
    },
    showTips: {
      type: Boolean,
      value: false
    },
    autoPlay: {
      type: Boolean,
      value: true
    }
  },

  data: {
    paused: false,
    slow: false,
    tipsOpen: false,
    canvasReady: false,
    fallbackSrc: ''
  },

  lifetimes: {
    attached() {
      this._time = 0;
      this._lastTs = 0;
      this._rafId = null;
      this._timer = null;
      this._alive = true;
      this._canvas = null;
      this._ctx = null;
      this._w = 0;
      this._h = 0;
      this._motionKey = '';
      this.syncMotion();
    },
    ready() {
      this.initCanvas();
    },
    detached() {
      this._alive = false;
      this.stopLoop();
      this._canvas = null;
      this._ctx = null;
    }
  },

  pageLifetimes: {
    show() {
      if (this._alive && !this.data.paused && this._ctx) {
        this._lastTs = 0;
        this.startLoop();
      }
    },
    hide() {
      this.stopLoop();
    }
  },

  methods: {
    resolveMotionKey() {
      const propId = (this.properties.motionId || '').trim();
      if (propId) return propId;
      const g = this.properties.guide;
      if (g && g.motionId) return g.motionId;
      if (g && g.name) return Guide.get(g.name).motionId;
      return '';
    },

    syncMotion() {
      const key = this.resolveMotionKey();
      const g = this.properties.guide;
      const fallbackSrc = (g && g.src) || '';
      const changed = key !== this._motionKey;
      this._motionKey = key;
      const patch = { fallbackSrc };
      if (changed) {
        this._time = 0;
        this._lastTs = 0;
        patch.tipsOpen = false;
        patch.paused = !this.properties.autoPlay;
      }
      this.setData(patch);
      if (this._ctx && key) {
        this.paintFrame();
        if (!this.data.paused) this.startLoop();
      }
    },

    initCanvas() {
      if (!this._alive || typeof this.createSelectorQuery !== 'function') return;
      const query = this.createSelectorQuery();
      query.select('#stageCanvas').fields({ node: true, size: true }).exec((res) => {
        if (!this._alive) return;
        const item = res && res[0];
        if (!item || !item.node || !item.width || !item.height) return;
        const canvas = item.node;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        let dpr = 2;
        try {
          if (wx.getWindowInfo) dpr = wx.getWindowInfo().pixelRatio || 2;
          else if (wx.getSystemInfoSync) dpr = wx.getSystemInfoSync().pixelRatio || 2;
        } catch (e) {}
        dpr = Math.min(3, Math.max(1, dpr));
        canvas.width = Math.round(item.width * dpr);
        canvas.height = Math.round(item.height * dpr);
        ctx.scale(dpr, dpr);
        this._canvas = canvas;
        this._ctx = ctx;
        this._w = item.width;
        this._h = item.height;
        this.setData({ canvasReady: true });
        this.paintFrame();
        if (!this.data.paused) this.startLoop();
      });
    },

    paintFrame() {
      if (!this._ctx || !this._motionKey) return;
      try {
        const inner = Motion.frameInner(this._motionKey, this._time, { reducedMotion: false });
        renderMotionToCanvas(this._ctx, inner, this._w, this._h);
      } catch (e) {}
    },

    step(now) {
      if (!this._alive || this.data.paused || !this._ctx) {
        this.stopLoop();
        return;
      }
      const ts = typeof now === 'number' && now > 0 ? now : Date.now();
      if (this._lastTs) {
        const dtMs = Math.min(100, Math.max(0, ts - this._lastTs));
        this._time += dtMs / (this.data.slow ? 2000 : 1000);
      }
      this._lastTs = ts;
      this.paintFrame();
      this.scheduleNext();
    },

    scheduleNext() {
      if (!this._alive || this.data.paused) return;
      if (this._canvas && typeof this._canvas.requestAnimationFrame === 'function') {
        this._rafId = this._canvas.requestAnimationFrame((ts) => {
          this._rafId = null;
          this.step(ts);
        });
      } else {
        this._timer = setTimeout(() => {
          this._timer = null;
          this.step(Date.now());
        }, 33);
      }
    },

    startLoop() {
      if (!this._alive || this.data.paused || !this._ctx || this._rafId || this._timer) return;
      this._lastTs = 0;
      this.scheduleNext();
    },

    stopLoop() {
      if (this._rafId && this._canvas && typeof this._canvas.cancelAnimationFrame === 'function') {
        try { this._canvas.cancelAnimationFrame(this._rafId); } catch (e) {}
      }
      this._rafId = null;
      if (this._timer) {
        clearTimeout(this._timer);
        this._timer = null;
      }
      this._lastTs = 0;
    },

    onTogglePlay() {
      const nextPaused = !this.data.paused;
      this.setData({ paused: nextPaused });
      if (nextPaused) this.stopLoop();
      else this.startLoop();
    },

    onToggleSlow() {
      this.setData({ slow: !this.data.slow });
    },

    onToggleTips() {
      this.setData({ tipsOpen: !this.data.tipsOpen });
    }
  }
});
