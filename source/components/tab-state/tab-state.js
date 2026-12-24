// 由页面一次性合并所有遮挡条件；关闭上层弹窗不会误露出下层的导航。
Component({
  options: { virtualHost: true },
  properties: {
    selected: Number,
    blocked: Boolean
  },
  lifetimes: {
    ready() { this.syncTabBar(); }
  },
  pageLifetimes: {
    show() { this.syncTabBar(); }
  },
  observers: {
    'selected, blocked'() { this.syncTabBar(); }
  },
  methods: {
    syncTabBar() {
      const { selected, blocked } = this.data;
      let bar = this.getTabBar && this.getTabBar();
      // 部分运行环境只在 Page 暴露 getTabBar，后台页更新不能影响当前页。
      if (!bar && typeof getCurrentPages === 'function') {
        const pages = getCurrentPages();
        const page = pages[pages.length - 1];
        bar = page && page.getTabBar && page.getTabBar();
        if (!bar || page.route !== bar.data.list[selected].pagePath) return;
      }
      if (!bar) return;
      if (bar.data.selected !== selected || bar.data.blocked !== blocked) {
        bar.setData({ selected, blocked });
      }
    }
  }
});
