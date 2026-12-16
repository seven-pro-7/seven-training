/* First-run choices are ephemeral. Starting and restoring belong to the host. */
(function () {
  'use strict';
  var serial = 0;
  var titles = {
    goals: '训练目标', conditions: '训练安排', hello: '训练伙伴', related: '全身训练',
    result: '匹配结果', empty: '调整条件', list: '计划库', filters: '筛选计划',
    preview: '计划详情', week: '一轮安排', unavailable: '家庭训练'
  };
  var icons = {
    arrow: 'M4 12h16m-7-7 7 7-7 7',
    close: 'm6 6 12 12M18 6 6 18',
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
    hips: 'M7 3C9 9 2 12 6 21M17 3c-2 6 5 9 1 18M6 11l6 5 6-5m-6 5v5M7 6h10',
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

  var goalNotes = {
    muscle: '增加肌肉，让身体更有型', fat: '减脂期间，保持肌肉和力量',
    strength: '练好主要动作，逐渐举得更重', hips: '重点训练臀部和腿部',
    upper: '增强上肢力量，练出上半身轮廓'
  };
  var experience = [
    ['零基础', '刚刚开始', '还不熟悉基本动作'],
    ['初学者', '有一些基础', '能独立完成常见动作'],
    ['有经验', '持续训练中', '熟悉负重和进阶']
  ];
  function metadata(c) {
    var range = c.frequencyMin + (c.frequencyMin === c.frequencyMax ? '' : '–' + c.frequencyMax);
    return '每轮 ' + c.frequency + ' 练 · 建议每周 ' + range + ' 次 · ' + c.equipment.join('、');
  }
  function create(opts) {
    var catalog = window.PlanCatalog, fields = catalog.filters, intents = catalog.intents;
    var id = 'plan-picker-' + (++serial);
    var pages = ['goals'], intro = true, timer = null;
    var goal = '', answers = {};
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
    function goalScreen() {
      return introHead(1, '最近，你最想实现什么改变？') +
        '<div class="pk-box pk-goals" role="group" aria-label="选择一个训练目标">' +
        Object.keys(goalNotes).map(function (key) {
          return btn('goal', icon(key) + '<span>' + esc(intents[key].label) +
            '<span class="pk-note">' + goalNotes[key] + '</span></span><span class="pk-rank" aria-hidden="true">' +
            (goal === key ? icon('check') : '') + '</span>', 'pk-goal', value(key) + pressed(goal === key));
        }).join('') + '</div>' + btn('unsure', '还不确定，先从基础训练开始', 'pk-unsure') +
        foot(btn('next', '下一步' + icon('arrow'), 'pk-cta', goal ? '' : ' disabled') +
          '<div class="pk-links">' + btn('list', icon('library') + '直接选计划') + btn('restore', icon('restore') + '恢复已有数据') + '</div>');
    }
    function question(key, label, choices) {
      return '<section class="pk-question" data-question="' + key + '" role="group" aria-label="' + esc(label) + '"><h2>' + label +
        '</h2><div class="pk-options">' + choices.map(function (item) {
          var text = esc(item[1]) + (item[2] ? '<span class="pk-note">' + esc(item[2]) + '</span>' : '');
          return btn('answer', text, 'pk-choice', ' data-key="' + key + '"' + value(item[0]) + pressed(answers[key] === item[0]));
        }).join('') + '</div></section>';
    }
    function recommendations() {
      var main = intents[goal] || {};
      return catalog.match(opts.catalog(), Object.assign({}, answers, {
        intent: goal, goal: main.goal, part: main.part
      }));
    }
    function missing() {
      if (!answers.place) return '场地';
      if (answers.frequency == null) return '每周频次';
      if (!answers.experience) return '力量训练经验';
      return '';
    }
    function conditions() {
      var h = introHead(2, '平时怎么安排训练？') +
        '<p class="pk-note pk-target">目标：' + (goal ? esc(intents[goal].label) : '基础力量') + '</p>' +
        question('place', '通常在哪里练？', [['健身房', '健身房'], ['在家', '家庭']]) +
        question('frequency', '每周大概练几次？', [[2, '2 次'], [3, '3 次'], [4, '4 次'], [5, '5 次以上'], [1, '通常只有 1 次'], [0, '还不确定']]) +
        question('experience', '你的力量训练经验？', experience);
      var need = missing();
      return h + foot((need ? '<div class="pk-hint pk-note" role="status">请选择' + need + '</div>' : '') +
        btn('match', '召唤我的训练伙伴', 'pk-cta', need ? ' disabled' : ''));
    }
    function summary() {
      return esc((goal ? intents[goal].label : '基础力量') + ' · ' + answers.place) +
        (answers.frequency === 5 ? ' · 每周 5 次及以上' : answers.frequency ? ' · 每周约 ' + answers.frequency + ' 次' : '');
    }
    function match() {
      gap = recommendations();
      if (missing()) return;
      matches = gap.matches;
      index = 0;
      if (opts.onMatch) opts.onMatch(matches.length > 0);
      pages.push(!matches.length ? 'empty' : reduced() ? 'result' : 'hello');
    }
    function reason(c) {
      var main = intents[goal];
      var text = main ? main.why : '先熟悉几个基本动作，再根据记录调整重量。';
      if (answers.frequency > c.frequencyMax) text += '建议先每周练 ' + c.frequencyMax + ' 次，多出的时间留给恢复。';
      else if (answers.frequency && answers.frequency < (c.preferredFrequency || c.frequency)) text += '没练完的部分下周接着练，不用补课。';
      return text;
    }
    function relatedText() {
      return '这套全身训练有' + gap.related.evidence + '，但不是' + (goal === 'hips' ? '臀腿' : '胸肩背') + '专项。';
    }
    function noMatch() {
      var h = '<h1>暂时没有完全匹配的计划</h1><div class="pk-box pk-gap"><p>' + summary() + '</p>';
      if (gap.adjustments.length) h += '<p class="pk-note">保持其他条件不变，以下调整可以找到计划：</p>' +
        gap.adjustments.map(function (a) {
          var text = '如果能练到每周 ' + a.value + ' 次';
          return btn('adjust', text + icon('arrow'), 'pk-alt', value(a.key));
        }).join('');
      if (gap.related) h += '<p class="pk-reason">' + esc(relatedText()) + '</p>' + btn('related', '看看全身训练' + icon('arrow'), 'pk-alt');
      if (!gap.adjustments.length && !gap.related) {
        var explanation = answers.frequency === 1 ? '目前没有适合每周只练一次的完整计划。' : '现有计划无法同时满足你的目标和训练条件。';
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
      return { source: source(), intent: source() === 'recommendation' ? goal : '', place: source() === 'library' ? '' : answers.place };
    }
    function unavailable() {
      return '<h1>目前的家庭计划需要一对哑铃</h1><p class="pk-reason">只有弹力带、壶铃或徒手时，暂时没有匹配的完整计划。可以换个场地，或先看看计划库。</p>' +
        foot(btn('conditions', '修改训练安排', 'pk-cta') + '<div class="pk-links">' + btn('list', '浏览计划库') + '</div>');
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
      h += '<p class="pk-reason">' + esc(selected.recovery) + '</p>';
      if (detail.progression === 'dual' && !selected.ruleVersion) h += '<p class="pk-note pk-easier">先增加次数。每组都做到上限且动作稳定，再试下一档。</p>';
      if (selected.place.indexOf('在家') >= 0) h += '<p class="pk-note pk-easier">哑铃按单只重量记录。各组达到上限后，可以在记组时选择保持重量。</p>';
      if (selected.guidance) h += '<p class="pk-note pk-easier">' + esc(selected.guidance) + '</p>';
      h += '<p class="pk-note pk-easier">' + esc(selected.easier) + '</p>';
      if (week) h += '<p class="pk-note pk-easier">' + esc(selected.reference) + '</p>';
      if (result) h += btn('back', '修改训练安排', 'pk-alt');
      if (options.place === '在家' && !week) h += btn('no-gear', '家里没有哑铃？', 'pk-alt');
      var links = week ? btn('back', '收起安排') : btn('week', icon('calendar') + '查看完整安排');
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
        goals: goalScreen, conditions: conditions, hello: meet, empty: noMatch, unavailable: unavailable,
        result: planScreen, week: planScreen, preview: planScreen, related: planScreen, list: libraryScreen, filters: filterPanel
      };
      return '<div class="plan-picker pk-' + name + '" id="' + id + '">' + views[name]() + '</div>';
    }
    function act(action, ds) {
      var v = ds && ds.v;
      switch (action) {
        case 'pick-goal': if (intents[v]) goal = v; break;
        case 'pick-unsure': goal = ''; pages.push('conditions'); break;
        case 'pick-next': if (goal) pages.push('conditions'); break;
        case 'pick-no-gear': pages.push('unavailable'); break;
        case 'pick-conditions': pages = ['goals', 'conditions']; break;
        case 'pick-answer': answers[ds.key] = ds.key === 'frequency' ? Number(v) : v; break;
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
          answers[v] = adjustment.value;
          back();
          if (!missing()) match();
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
