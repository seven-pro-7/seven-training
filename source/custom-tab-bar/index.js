const authGate = require('../utils/auth-gate.js');

Component({
  data: {
    // 每个 Tab 页各有一个实例，等页面同步选中项和遮挡状态后再显示。
    blocked: true,
    selected: 0,
    list: [
      { pagePath: 'pages/train/train', text: '今天' },
      { pagePath: 'pages/plan/plan', text: '计划' },
      { pagePath: 'pages/stats/stats', text: '数据' }
    ]
  },
  methods: {
    switchTab(e) {
      const index = Number(e.currentTarget.dataset.index);
      const { blocked, selected, list } = this.data;
      if (blocked || this._switching || index === selected || !list[index]) return;
      // 复用当前页的登录弹窗、滚动锁与 tab-state，自动跳转不经过此点击入口。
      const pages = getCurrentPages();
      const page = pages[pages.length - 1];
      if (!page || page.route !== list[selected].pagePath) return;
      authGate.browse(page, () => {
        const stack = getCurrentPages();
        if (stack[stack.length - 1] !== page || this._switching) return;
        this._switching = true;
        wx.switchTab({
          url: '/' + list[index].pagePath,
          complete: () => { this._switching = false; }
        });
      });
    }
  }
});
