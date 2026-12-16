/* First-run choices are ephemeral. Starting and restoring belong to the host. */
(function () {
  'use strict';
  var serial = 0;
  var titles = {
    goals: '训练目标', conditions: '训练安排', hello: '训练伙伴', related: '全身训练',
    result: '匹配结果', empty: '调整条件', list: '计划库', filters: '筛选计划',
    preview: '计划详情', week: '整周安排'
  };
  var icons = {
    arrow: 'M4 12h16m-7-7 7 7-7 7',
    down: 'm6 9 6 6 6-6',
    close: 'm6 6 12 12M18 6 6 18',
    swap: 'm16 3 4 4-4 4M4 7h16M8 21l-4-4 4-4m12 4H4',
    restore: 'M3 4v6h6M4 9a9 9 0 1 1 .5 7m7.5-9v5l3 2',
    library: 'M4 4v16M9 4v16m5-15 6 14',
    search: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0Zm-2 5L21 21',
    filters: 'M3 7h4m5 0h9M3 17h9m5 0h4M7 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M12 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
    check: 'm4 12 5 5L20 6',
    again: 'M20 4v6h-6M4 20v-6h6M4 9a8.5 8.5 0 0 1 15-2l1 3m0 5a8.5 8.5 0 0 1-15 2l-1-3',
    calendar: 'M7 3v4M17 3v4M3 10h18M6 5h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V8q0-3 3-3Zm2 10h1m4 0h3',
    fat: 'M3 7q0-3 3-3h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3ZM7 10q5-5 10 0m-5 2 2-3',
    muscle: 'M4 20q-1-9 4-16l5 1-1 4-3-1v6c6-6 14-2 11 3q-3 5-16 3Zm5-6-1 2',
    upper: 'M9 4q3 4 6 0l6 3-2 5-3-1v9H8v-9l-3 1-2-5Z',
    strength: 'm7 17 10-10M3 13l8 8M2 17l5 5m6-19 8 8m-4-9 5 5',
    posture: 'M14.5 5.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM3 9q9 5 18 0m-9 3v4m-4 5 4-5 4 5',
    health: 'M12 21v-5M3 9q8 0 9 7-9 1-9-7ZM21 3q0 10-9 10 0-10 9-10Z',
    hips: 'M7 3C9 9 2 12 6 21M17 3c-2 6 5 9 1 18M6 11l6 5 6-5m-6 5v5M7 6h10',
    core: 'M5 3q4 9 0 18M19 3q-4 9 0 18M12 6v12M9 9h6m-6 5h6',
    back: 'M8 3v3L3 9l2 7m11-13v3l5 3-2 7M7 11l2 10m8-10-2 10m-3-11v6'
  };
  function icon(key) {
    return '<svg class="pk-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' + icons[key] + '"/></svg>';
  }
  function esc(text) {
    return String(text == null ? '' : text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function btn(act, html, cls, attrs) {
    return '<button type="button" class="pk-btn ' + (cls || '') + '" data-act="pick-' + act + '"' + (attrs || '') + '>' + html + '</button>';
  }
  function value(v) { return ' data-v="' + esc(v) + '"'; }
  function pressed(on) { return ' aria-pressed="' + !!on + '"'; }
  function introHead(step, text) {
    return '<div class="pk-progress" role="img" aria-label="第 ' + step + ' 步，共 2 步"><span class="pk-done"></span><span' +
      (step === 2 ? ' class="pk-done"' : '') + '></span></div><h1>' + text + '</h1>';
  }
  function foot(html) { return '<div class="pk-foot">' + html + '</div>'; }

  // The two views share the same goal ids, even where the wording changes.
  var views = [
    [
      ['fat', '减脂期间，保持肌肉和力量'], ['muscle', '增加肌肉，练得壮一点'],
      ['upper', '重点练胸、肩和背'], ['strength', '增加力量，举得更重'],
      ['posture', '练习肩背发力和身体控制'], ['health', '恢复规律训练的习惯']
    ],
    [
      ['posture', '练习肩背发力和身体控制'], ['fat', '减脂期间，保持肌肉和力量'],
      ['hips', '塑造臀腿线条'], ['core', '练出更有力量的腰腹'],
      ['back', '改善肩背线条'], ['muscle', '增肌增重，让身体更有力量'],
      ['health', '恢复规律训练的习惯']
    ]
  ];
  var states = ['从没练过', '刚学会基本动作', '能独立训练', '长期系统训练'];
  function metadata(c) {
    return '每周 ' + c.frequency + ' 练 · 每次约 ' + c.minutes + ' 分钟 · ' + c.equipment.join('、');
  }
  function create(opts) {
    var catalog = window.PlanCatalog, fields = catalog.filters, intents = catalog.intents;
    function options(key) { return fields.find(function (f) { return f.key === key; }).options; }
    var id = 'plan-picker-' + (++serial);
    var pages = ['goals'], intro = true, timer = null;
    var tab = 0, all = false, goals = [], answers = {}, gear = [];
    var direct, matches, index, gap;
    var query = '', filters = {}, draft, field = 0, libraryItems, cards;
    function screen() { return pages[pages.length - 1]; }
    function depth() { return pages.length - 1; }
    function cancel() { clearTimeout(timer); timer = null; }
    function back() {
      if (!depth()) return false;
      cancel();
      pages.pop();
      return true;
    }
    function library() {
      cancel();
      intro = false;
      pages = ['list'];
      return api;
    }
    function show(planId) {
      if (!intro) return opts.preview(planId);
      direct = opts.catalog().find(function (c) { return c.id === planId; });
      if (!direct) return false;
      pages.push('preview');
      return true;
    }
    function priorities() {
      if (!goals.length) return '先选一个主目标，还可以再选一个次目标。';
      function tag(key, rank) {
        var name = (rank ? '次目标' : '主目标') + ' · ' + intents[key].label;
        return btn('remove', name + icon('close'), 'pk-remove', value(key) + ' aria-label="取消' + name + '"');
      }
      return tag(goals[0], 0) + (goals.length === 1 ? '<span>还可以选一个次目标</span>' :
        btn('swap', icon('swap'), '', ' aria-label="互换主次目标"') + tag(goals[1], 1));
    }
    function goalScreen() {
      var rows = views[tab];
      if (all) rows = rows.concat(views[1 - tab].filter(function (row) {
        return !views[tab].some(function (item) { return item[0] === row[0]; });
      }));
      return introHead(1, '最近，你最想改善什么？') +
        '<div class="pk-priority" aria-live="polite">' + priorities() + '</div>' +
        '<div class="pk-tabs" role="group" aria-label="浏览方向">' +
        btn('tab', '男性方向', 'pk-tab', value(0) + pressed(!tab)) +
        btn('tab', '女性方向', 'pk-tab', value(1) + pressed(tab)) + '</div>' +
        '<div class="pk-box pk-goals">' + rows.map(function (item) {
          var key = item[0], rank = goals.indexOf(key);
          return btn('goal', icon(key) + item[1] + '<span class="pk-rank" aria-hidden="true">' + (rank < 0 ? '' : rank + 1) + '</span>',
            'pk-goal', value(key) + pressed(rank >= 0));
        }).join('') + '</div><div class="pk-pair">' +
        btn('all', (all ? '收起全部方向' : '查看全部方向') + icon('down'), 'pk-all', ' aria-expanded="' + all + '"') +
        btn('unsure', '还不确定，先试试', 'pk-note') + '</div>' +
        foot(btn('next', '下一步' + icon('arrow'), 'pk-cta', goals.length ? '' : ' disabled') +
          '<div class="pk-links">' + btn('list', icon('library') + '直接选计划') + btn('restore', icon('restore') + '恢复已有数据') + '</div>');
    }
    function toggleGoal(key) {
      var rank = goals.indexOf(key);
      if (rank !== -1) goals.splice(rank, 1);
      else if (intents[key]) goals.splice(1, 1, key);
    }

    function question(key, label, cls, choices, extra) {
      return '<section class="pk-question" data-question="' + key + '" role="group" aria-label="' + label + '"><h2>' + label +
        '</h2><div class="pk-options ' + cls + '">' + choices.map(function (item, i) {
          var v = item.value, text = item.label;
          if (key === 'experience') text = states[i];
          if (key === 'frequency') text = v + ' 次';
          if (key === 'minutes') text = v + ' 分钟';
          var selected = key === 'equipment' ? gear.indexOf(v) >= 0 : answers[key] === v;
          return btn('answer', esc(text), 'pk-choice', ' data-key="' + key + '"' + value(v) + pressed(selected));
        }).join('') + (extra || '') + '</div></section>';
    }
    function recommendations() {
      var main = intents[goals[0]] || {}, secondary = intents[goals[1]] || {};
      return catalog.match(opts.catalog(), Object.assign({}, answers, {
        intent: goals[0], goal: main.goal, part: main.part,
        secondary: secondary.goal, secondaryPart: secondary.part,
        equipment: gear, barbell: answers.barbell === 'yes'
      }));
    }
    function missing(askBarbell) {
      if (!answers.place) return '场地';
      if (!gear.length) return '可用器材';
      if (answers.frequency == null) return '每周频次';
      if (!answers.minutes) return '单次时长';
      if (!answers.experience) return '力量训练经验';
      if (askBarbell && !answers.barbell) return '杠铃经验';
      return '';
    }
    function conditions() {
      var h = introHead(2, '这周怎么安排？') +
        '<p class="pk-note pk-target">' + (goals.length ? '想练的方向：' + goals.map(function (g) { return intents[g].label; }).join('、') : '先从基础力量训练开始') + '</p>' +
        question('place', '在哪里练？', '', options('place'));
      if (answers.place === '健身房') {
        h += question('equipment', '哪些器材可以用？可多选', 'pk-gear', options('equipment'));
      } else if (answers.place === '在家') {
        h += question('dumbbells', '家里有哪种哑铃？', '', [
          { value: 'fixed', label: '一对固定重量' }, { value: 'adjustable', label: '可调或多对' },
          { value: 'other', label: '没有成对哑铃' }
        ]);
        if (answers.dumbbells === 'other') {
          return h + '<p class="pk-warning" role="status">目前的居家计划都需要一对哑铃。只有壶铃、弹力带或徒手时，暂时没有合适的计划。</p>' +
            foot(btn('list', '浏览计划库', 'pk-cta'));
        }
      }
      h += question('frequency', '每周最多能稳定练几次？', 'pk-options-days', [{ value: 1 }].concat(options('frequency')),
        btn('unsure-days', '次数还不确定', 'pk-short', pressed(answers.frequency === 0))) +
        question('minutes', '每次最多能留多久？', 'pk-options-time', options('minutes')) +
        question('experience', '力量训练练过吗？', '', options('experience'));
      var askBarbell = !missing() && recommendations().askBarbell;
      if (askBarbell) h += question('barbell', '能独立完成杠铃深蹲、卧推和硬拉吗？', '', [
        { value: 'yes', label: '能独立完成' }, { value: 'no', label: '还在学或不确定' }
      ]);
      var need = missing(askBarbell);
      return h + foot((need ? '<div class="pk-hint pk-note" role="status">请选择' + need + '</div>' : '') +
        btn('match', '召唤训练伙伴', 'pk-cta', need ? ' disabled' : ''));
    }
    function answer(key, v) {
      if (key === 'equipment') {
        if (gear.indexOf(v) < 0) gear.push(v);
        else gear.splice(gear.indexOf(v), 1);
        if (gear.indexOf('杠铃') < 0) delete answers.barbell;
        return;
      }
      if (key === 'place' && answers.place !== v) {
        gear = v === '健身房' ? ['器械'] : [];
        delete answers.dumbbells;
        delete answers.barbell;
      }
      if (key === 'experience' && answers.experience !== v) delete answers.barbell;
      if (key === 'dumbbells') gear = v === 'other' ? [] : ['哑铃'];
      answers[key] = key === 'frequency' || key === 'minutes' ? Number(v) : v;
    }
    function summary() {
      var names = goals.map(function (g) { return intents[g].label; }).join('、') || '基础力量';
      return esc(names + ' · ' + answers.place) + '<br>' +
        (answers.frequency ? '每周最多 ' + answers.frequency + ' 次 · ' : '') + answers.minutes + ' 分钟内';
    }
    function match() {
      gap = recommendations();
      if (missing(gap.askBarbell)) return;
      matches = gap.matches;
      index = 0;
      if (opts.onMatch) opts.onMatch(matches.length > 0);
      pages.push(!matches.length ? 'empty' : reduced() ? 'result' : 'hello');
    }
    function reason(c) {
      var main = intents[goals[0]], secondary = intents[goals[1]];
      var text = main ? main.why : '先熟悉几个基本动作，再根据记录调整重量。';
      if (secondary && catalog.supports(c, secondary.goal, secondary.part)) text += '也能兼顾' + secondary.label + '。';
      if (answers.frequency > c.frequency) text += '你每周最多能练 ' + answers.frequency + ' 次，先安排 ' + c.frequency + ' 次。';
      return text;
    }
    function relatedText() {
      return '这套全身训练有' + gap.related.evidence + '，但不是' + intents[goals[0]].label + '专项。';
    }
    function noMatch() {
      var h = '<h1>暂时没有完全匹配的计划</h1><div class="pk-box pk-gap"><p>' + summary() + '</p>';
      if (gap.adjustments.length) h += '<p class="pk-note">保持其他条件不变，以下调整可以找到计划：</p>' +
        gap.adjustments.map(function (a) {
          var text = a.key === 'minutes' ? '每次留出 ' + a.value + ' 分钟' : '每周安排 ' + a.value + ' 次';
          return btn('adjust', text + icon('arrow'), 'pk-alt', value(a.key));
        }).join('');
      if (gap.related) h += '<p class="pk-reason">' + esc(relatedText()) + '</p>' + btn('related', '看看全身训练' + icon('arrow'), 'pk-alt');
      if (!gap.adjustments.length && !gap.related) {
        var explanation = goals[0] === 'core' && answers.experience === '零基础'
          ? '目前还没有适合零基础的腰腹专项计划。'
          : '现有计划无法同时满足你的目标和训练条件。';
        h += '<p class="pk-note">' + explanation + '可以返回修改，或自行查看计划要求。</p>';
      }
      return h + '</div>' + foot(btn('back', '修改训练安排', 'pk-cta') +
        '<div class="pk-links">' + btn('list', '直接选计划') + '</div>');
    }
    function partner() { return '<div class="pk-partner" aria-hidden="true">' + opts.partner() + '</div>'; }
    function reduced() {
      return (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) ||
        (window.CompanionView && window.CompanionView.pref().motion === false);
    }
    function meet() {
      return '<div class="pk-meet" role="status">' + partner() + '<h1>今天，一起从<br>' + esc(matches[0].name) +
        '开始吧</h1><div class="pk-note">' + summary() + '</div></div>' + btn('skip', '跳过' + icon('arrow'), 'pk-skip');
    }
    function dayHtml(day, i) {
      return '<section class="pk-box pk-day"><h2><span>' + (i ? '第 ' + (i + 1) + ' 练' : '今天') + '</span>' + esc(day.name) + '</h2>' +
        day.slots.map(function (slot) {
          var rest = screen() === 'week' && slot.rest ? '<br>组间休息 ' + slot.rest + ' 秒' : '';
          return '<div class="pk-move"><b>' + esc(slot.name) + '</b><span class="pk-note">' + esc(slot.text) + rest + '</span></div>';
        }).join('') + '</section>';
    }
    function source() {
      if (pages.indexOf('preview') >= 0) return 'library';
      return pages.indexOf('related') >= 0 ? 'related' : 'recommendation';
    }
    function current() {
      if (source() === 'library') return direct;
      return source() === 'related' ? gap.related.plan : matches[index];
    }
    function planOptions() {
      return { source: source(), fixedDumbbells: answers.dumbbells === 'fixed' && current().place.indexOf('在家') >= 0 };
    }
    function planScreen() {
      var selected = current();
      var result = screen() === 'result', week = screen() === 'week';
      var options = planOptions(), detail = opts.detail(selected.id, options);
      if (!detail || !detail.days.length) return '<h1>暂时无法查看这套计划</h1>' + btn('back', '返回重选');
      var h = result ? '<div class="pk-reveal" role="status">' + partner() + '<h1>' + esc(reason(selected)) + '</h1></div>' : '';
      h += '<section class="pk-box pk-plan"><h2>' + esc(detail.name) + '</h2><div class="pk-meta">' + esc(metadata(selected)) + '</div>';
      if (options.source === 'related') h += '<p class="pk-warning">' + esc(relatedText()) + '</p>';
      h += '<p class="pk-note">' + esc(selected.requirement) + '</p>';
      if (!week) h += '<p class="pk-reason">' + esc(detail.blurb) + '</p>';
      if (detail.needsMax) h += '<p class="pk-warning">这套计划需要四项最大重量，可先设置或换个方案。</p>';
      h += '</section>' + (week ? detail.days : detail.days.slice(0, 1)).map(dayHtml).join('');
      if (options.fixedDumbbells) h += '<p class="pk-reason">按单只重量记录。保留这对哑铃的重量，先把每组次数做稳，不自动加重。</p>';
      else if (selected.progression === 'dual') h += '<p class="pk-reason">先在范围内增加次数。负重动作每组都做到上限，再尝试加一档。</p>';
      if (selected.guidance) h += '<p class="pk-note pk-easier">' + esc(selected.guidance) + '</p>';
      h += '<p class="pk-note pk-easier">' + esc(selected.easier) + '</p>';
      if (week) h += '<p class="pk-note pk-easier">' + esc(selected.reference) + '</p>';
      if (result) h += btn('back', '修改训练安排', 'pk-alt');
      var links = week ? btn('back', '收起整周') : btn('week', icon('calendar') + '查看整周');
      if (result) links += matches.length > 1 ? btn('another', icon('again') + '换一个方案') : btn('list', icon('library') + '探索其他计划');
      return h + foot(btn('start', (detail.needsMax ? '设置四项最大重量' : '开始今天的训练') + icon('arrow'), 'pk-cta') + '<div class="pk-links">' + links + '</div>');
    }

    function chips() {
      return fields.map(function (f) {
        var item = f.options.find(function (o) { return filters[f.key] === o.value; });
        return item ? btn('clear', esc(item.label) + icon('close'), 'pk-remove',
          value(f.key) + ' aria-label="移除' + esc(f.label + '：' + item.label) + '"') : '';
      }).join('');
    }
    function results() {
      var items = catalog.search(libraryItems, query, filters);
      var reset = query || Object.keys(filters).length ? btn('reset', '清空全部', 'pk-alt') : '';
      var h = '<div class="pk-pair pk-count"><span class="pk-note" aria-live="polite">共 ' + items.length + ' 套计划</span>' + reset + '</div>';
      if (!items.length) return h + '<div class="pk-empty"><h2>没有找到符合条件的计划</h2><p class="pk-note">试试其他关键词，或移除部分筛选条件。</p></div>';
      return h + items.map(function (c) { return cards[c.id]; }).join('');
    }
    function libraryScreen() {
      // The host has one DB snapshot while rendering. Reuse it across keystrokes.
      libraryItems = opts.catalog();
      cards = Object.create(null);
      libraryItems.forEach(function (c) { cards[c.id] = opts.card(c); });
      var chosen = chips();
      return (intro ? '<h1>计划库</h1>' : '') +
        '<div class="pk-pair"><label class="pk-search">' + icon('search') +
        '<input type="search" enterkeyhint="search" placeholder="搜索计划、动作或部位" aria-label="搜索计划、动作或部位" value="' + esc(query) + '"></label>' +
        btn('filters', icon('filters') + '筛选', 'pk-filter pk-choice', pressed(!!chosen)) + '</div>' +
        (chosen ? '<div class="pk-chips">' + chosen + '</div>' : '') + '<div class="pk-results">' + results() + '</div>';
    }
    function filterPanel() {
      var group = fields[field], total = catalog.search(opts.catalog(), query, draft).length;
      function choice(item) {
        var on = draft[group.key] === item.value;
        return btn('filter', esc(item.label) + (on ? icon('check') : ''), 'pk-value', value(item.value) + pressed(on));
      }
      return (intro ? '<h1>筛选计划</h1>' : '') +
        '<div class="pk-box pk-filter-panel"><div class="pk-fields"><div role="group" aria-label="筛选条件">' +
        fields.map(function (f, i) {
          var dot = draft[f.key] ? '<span class="pk-dot" role="img" aria-label="已筛选"></span>' : '';
          return btn('field', esc(f.label) + dot, 'pk-field', value(i) + pressed(field === i));
        }).join('') + '</div><div class="pk-values" role="group" aria-label="' + esc(group.label) + '">' +
        choice({ label: '不限' }) + group.options.map(choice).join('') + '</div></div>' +
        '<div class="pk-pair pk-apply">' + btn('reset', '重置') + btn('apply', '查看 ' + total + ' 套计划', 'pk-cta', ' aria-live="polite"') + '</div></div>';
    }
    function render() {
      var name = screen();
      var views = {
        goals: goalScreen, conditions: conditions, hello: meet, empty: noMatch,
        result: planScreen, week: planScreen, preview: planScreen, related: planScreen, list: libraryScreen, filters: filterPanel
      };
      return '<div class="plan-picker pk-' + name + '" id="' + id + '">' + views[name]() + '</div>';
    }
    function act(action, ds) {
      var v = ds && ds.v;
      switch (action) {
        case 'pick-tab': tab = Number(v); all = false; break;
        case 'pick-all': all = !all; break;
        case 'pick-goal':
        case 'pick-remove': toggleGoal(v); break;
        case 'pick-swap': goals.reverse(); break;
        case 'pick-unsure': goals = []; pages.push('conditions'); break;
        case 'pick-next': if (goals.length) pages.push('conditions'); break;
        case 'pick-answer': answer(ds.key, v); break;
        case 'pick-unsure-days': answers.frequency = 0; break;
        case 'pick-match': if (screen() === 'conditions' && !missing()) match(); break;
        case 'pick-skip':
          if (screen() === 'hello') {
            cancel();
            pages[depth()] = 'result';
          }
          break;
        case 'pick-adjust':
          var adjustment = gap.adjustments.find(function (a) { return a.key === v; });
          if (!adjustment) return false;
          answer(v, adjustment.value);
          back();
          if (!missing(recommendations().askBarbell)) match();
          break;
        case 'pick-related': if (gap.related) pages.push('related'); break;
        case 'pick-another': index = (index + 1) % matches.length; break;
        case 'pick-week': pages.push('week'); break;
        case 'pick-start': return opts.start(current().id, planOptions());
        case 'pick-restore': return opts.restore();
        case 'pick-list': pages.push('list'); break;
        case 'pick-back': return back();
        case 'pick-filters': draft = Object.assign({}, filters); pages.push('filters'); break;
        case 'pick-field': field = Number(v); break;
        case 'pick-filter':
          var group = fields[field];
          var option = group.options.find(function (o) { return String(o.value) === v; });
          if (!option || option.value === draft[group.key]) delete draft[group.key];
          else draft[group.key] = option.value;
          break;
        case 'pick-clear': delete filters[v]; break;
        case 'pick-apply': filters = draft; return back();
        case 'pick-reset':
          if (screen() === 'filters') draft = {};
          else { filters = {}; query = ''; }
          break;
        default: return false;
      }
      return true;
    }
    function bindSearch(root) {
      var input = root.querySelector('input[type="search"]');
      var list = root.querySelector('.pk-results');
      function accessibleCards() {
        list.querySelectorAll('div[data-act="browse"]').forEach(function (item) {
          item.tabIndex = 0;
          item.setAttribute('role', 'button');
        });
      }
      function search() {
        if (input.value === query) return;
        query = input.value;
        // Keep the live field, selection and Chinese IME session intact.
        list.innerHTML = results();
        accessibleCards();
      }
      input.oninput = function (e) { if (!e.isComposing) search(); };
      input.oncompositionend = search;
      input.onkeydown = function (e) { if (e.key === 'Enter' && !e.isComposing) input.blur(); };
      list.onkeydown = function (e) {
        if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('div[data-act="browse"]')) {
          e.preventDefault();
          e.target.click();
        }
      };
      accessibleCards();
    }
    function afterRender() {
      var root = document.getElementById(id), page = screen();
      if (!root) return;
      if (page === 'list') bindSearch(root);
      if (page === 'hello' && !timer) {
        timer = setTimeout(function () {
          timer = null;
          if (screen() !== page || !document.getElementById(id)) return;
          pages[depth()] = 'result';
          if (opts.refresh) opts.refresh();
          else {
            document.getElementById(id).outerHTML = render();
            afterRender();
          }
        }, 1500);
      }
    }
    var api = {
      render: render, act: act, afterRender: afterRender, back: back, depth: depth,
      show: show, library: library, screen: screen, isIntro: function () { return intro; },
      isRoot: function () { return !depth(); }, title: function () { return titles[screen()]; }
    };
    return api;
  }
  window.PlanPicker = { create: create };
})();
