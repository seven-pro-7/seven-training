/** 训练伙伴语料。每行是一条独立句式；不靠替换数字、动作名或拼接前后缀扩容。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionCopy = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  var pools = {};

  // 句式标识不依赖池名、数组位置、标点或占位符名称，编辑和跨池复用不会重置冷却。
  function fingerprint(text) {
    var s = text.replace(/\{\w+\}/g, '#').replace(/[\s，。！：、；…“”「」·！？,.!?]/g, '');
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return (h >>> 0).toString(36);
  }

  function add(bucket, topic, lines, tone) {
    var pool = pools[bucket] || (pools[bucket] = []);
    lines.trim().split('\n').forEach(function (line) {
      var text = line.trim();
      if (!text) return;
      var fields = (text.match(/\{\w+\}/g) || []).map(function (field) { return field.slice(1, -1); });
      var subject = /喝|补水|水杯/.test(text) ? 'water' : topic;
      pool.push({ id: fingerprint(text), text: text, topic: subject, tone: tone || 'normal', fields: fields });
    });
  }

  add('homeLocked', 'plan', `
这一轮的 {day} 已经记好了。
{day} 的记录可以回看了。
这次 {day} 已保存，回顾里见。
本轮已有 {day} 的训练记录。
`);
  add('homeNextWeek', 'plan', `
本周已经练完，下周先看{task}。
这是下周的安排，开场是{task}。
本周收工了。下周从{task}起步。
下周的第一项在这里：{task}。
下周见，先帮你记着{task}。
先翻到下周，第一项是{task}。
下周轮到{task}开场，不急着今天练。
这周的课表记齐了，下周先来{task}。
下周课表已就位，排头的是{task}。
这一周告一段落，下周先练{task}。
下周预告：{task}打头阵。
提前看一眼下周的起点：{task}。
下周再来，从{task}接上。
本周打卡完毕。下周第一笔留给{task}。
`);
  add('homeNextWeekDeload', 'plan', `
本周已完成，下周减载，先看{task}。
下周是减载周，第一项是{task}。
下周按减载安排，从{task}开始。
`);
  add('homeReadyNextWeek', 'log', `
下周这一练都已记好，核对后可以保存。
下周课表的这节训练填齐了。
下周这节的记录已经齐了。
`);
  add('homeWeekFinal', 'progress', `
本周还剩这一练，先看{task}。
这周的最后一节，从{task}开始。
本周收尾日，第一项是{task}。
本周课表翻到最后一练，先做{task}。
本周就剩这节了，开场是{task}。
这周的最后一练，轮到{task}打头阵。
本周收官，先从{task}接上。
这节练完就能收好本周课表，先来{task}。
这周还有一节，排在最前面的是{task}。
本周最后一练的起点：{task}。
这一周练到最后一节了，先看{task}。
本周还差一练，第一笔留给{task}。
先来{task}，今天是本周计划的最后一练。
{task}开场，这一节给本周收尾。
`);
  add('homeChallenge', 'progress', `
你的挑战「{goalTitle}」还差 {remain}，今天按课表来。
距离「{goalTitle}」还有 {remain}，不必急着追。
标杆「{goalTitle}」还差 {remain}。先按计划练。
`);
  add('celChallenge', 'progress', `
挑战标杆达成：{goalTitle}！
这次拿下了「{goalTitle}」。
记在今天：「{goalTitle}」挑战完成！
`);
  add('celSurprise', 'progress', `
意外惊喜：「{surpriseTitle}」点亮！
收获彩蛋纪念：{surpriseTitle}。
藏在记录里的惊喜——「{surpriseTitle}」。
`);
  add('celGrowth', 'progress', `
第 {n} 练到了，已经一起走了这么远。
刚好第 {n} 次训练，今天值得记住。
训练日记翻到了第 {n} 练！
`);
  add('celRound', 'progress', `
这一轮的训练都记好了。
本轮最后一练，辛苦了！
这一轮的记录齐了。
最后一项落笔，本轮收官。
这一轮计划打完勾了。
本轮训练告一段落。
这次保存，给这一轮画个句号。
本轮课表记到最后一节了。
又走完了一个训练轮。
这一轮的每次训练都有记录了。
本轮最后一节，已存好。
收好这轮的记录，下轮再见。
本轮的最后一笔写好了。
这轮练完了，翻页前先看战报。
`);
  add('homeRegular', 'plan', `
今天先练{task}。
课表第一项：{task}。
今天有 {total} 项，从{task}开始。
这一练从{task}起步。
准备好了就从{task}开始。
翻开今天的课表，先看{task}。
今天的安排从{task}开始。
训练清单放好了，头一项是{task}。
照今天的顺序，先是{task}。
今天的开场交给{task}。
出发前对一下目标：{task}。
第一项的目标是{task}。
这次先看第一项：{task}。
{task}，这是今天的第一项。
{task}，从这里开始记。
{task}排在今天的最前面。
{task}，今天共安排了 {total} 项。
看下今天的起点：{task}。
`);
  add('homeRegular', 'company', `
又见面了。今天先来{task}。
今天也陪你练，从{task}开始。
一项一项来，先看{task}。
先把注意力放在{task}上。
慢慢来，今天先做{task}。
给自己留点时间，先从{task}开始。
今天一起记，先是{task}。
不用一口气想完 {total} 项，先看{task}。
我在这儿，第一项是{task}。
今天也按你的节奏来。先看{task}。
能来就很好，今天从{task}开始。
{task}，我来帮你记。
{task}，准备好再开始。
`);
  add('homeRegular', 'log', `
记录本翻到新一页，开篇是{task}。
搭子签到。今天的第一项：{task}。
我带了笔，你带了自己。先练{task}。
今天我值班，先报个{task}。
{task}，记账的事交给我。
课表我先看了，打头阵的是{task}。
`, 'buddy');
  add('homeRegular', 'company', `
搭子已就位，今日片头：{task}。
今天由{task}率先登场。
`, 'egg');
  add('homeTimeMorning', 'company', `早上好，先看今天的{task}。`);
  add('homeTimeNoon', 'company', `午间这一练，从{task}开始。`);
  add('homeTimeEvening', 'company', `晚上好，第一项安排了{task}。`);
  add('homeTimeNight', 'company', `夜里来练，先看看{task}。`);
  add('homeFirstPlan', 'plan', `
新计划第一项：{task}。
这套计划的首练，从{task}开始。
第一次练这套，先看{task}。
`);
  add('homeComeback', 'company', `
又见面了，这套计划先从{task}接上。
上次练这套是 {gapDays} 天前，今天先看{task}。
欢迎回来，今天的第一项是{task}。
好久没一起练这套了，先来{task}。
`);
  add('homeNearGoal', 'progress', `
按目标完成{lift}，有机会解锁「{goalTitle}」。
{lift}按计划达标，就有机会拿到「{goalTitle}」。
今天{lift}达标，有望点亮「{goalTitle}」。
`);
  add('homeNearCount', 'progress', `
先练{lift}，完成本次训练有望解锁「{goalTitle}」。
从{lift}开始，离「{goalTitle}」还差一练。
`);
  add('history', 'history', `
{lift}：{history}。这次目标 {goal}。
{history}，今天{lift}计划 {goal}。
这次{lift}看 {goal}，{history}。
{lift}，{history}；本次安排 {goal}。
今天{lift}目标 {goal}。还记得吗？{history}。
{lift}的记录里，{history}。今天是 {goal}。
翻到{lift}了，{history}。今天看 {goal}。
今天给{lift}定的目标是 {goal}，{history}。
{lift}计划 {goal}。给你个参考：{history}。
说到{lift}，{history}。这回安排 {goal}。
{lift}这次按 {goal} 记目标。{history}。
看一眼{lift}的记录：{history}。这回计划 {goal}。
{history}。轮到{lift}，今天看 {goal}。
{lift}这回是 {goal}。还记得吗？{history}。
这项{lift}计划 {goal}，对照记录：{history}。
又到{lift}了。今天计划 {goal}，{history}。
{lift}小回顾：{history}。本次看 {goal}。
{lift}今天的目标是 {goal}，参考记录：{history}。
{history}。今天又见到{lift}了，目标 {goal}。
接着记{lift}，{history}。这次看 {goal}。
练{lift}前看一眼：{history}，今天计划 {goal}。
{lift}计划 {goal}。和之前对照一下：{history}。
这套里的{lift}，{history}。今天排了 {goal}。
回到{lift}这页，{history}。这回是 {goal}。
给今天的{lift}留个对照：目标 {goal}，{history}。
{lift}以前怎么记的？{history}。今天计划 {goal}。
看，{lift}这一项，{history}。本次目标 {goal}。
课表上的{lift}是 {goal}。翻到记录了，{history}。
{lift}又排上了，目标 {goal}。{history}。
今天又要练{lift}，目标 {goal}。我记得{history}。
{lift}这回的课表目标：{goal}。{history}。
对照一下{lift}：{history}，本次目标 {goal}。
{history}。{lift}今天的安排是 {goal}。
这次{lift}计划 {goal}。之前呢？{history}。
{lift}计划看 {goal}，过往实记：{history}。
{lift}：{history}，这次课表写的是 {goal}。
{history}。这回{lift}定了 {goal} 的目标。
{lift}这页留着呢，{history}。这次计划 {goal}。
`);
  add('month', 'history', `
这套本月已练 {count} 次。今天先看{task}。
本月这套记了 {count} 练，今天从{task}开始。
{task}。这套计划本月已有 {count} 次记录。
本月这套计划已记 {count} 练。先来{task}。
本月这套练过 {count} 次了，开场是{task}。
{task}打头阵。这套本月已练 {count} 次。
这套计划本月已有 {count} 练，先看{task}。
先从{task}开始。本月这套已打卡 {count} 次。
这套本月的记录有 {count} 条。先做{task}。
本月这套已记下 {count} 次训练，今天先练{task}。
我数了数，这套本月练了 {count} 次。先看{task}。
这套计划本月已练 {count} 回。今天从{task}开始。
`);
  add('homeDeload', 'plan', `
减载日，今天从{task}开始。
这次按减载安排，先做{task}。
今天的减载课表从{task}起步。
`);
  add('homeNextDeload', 'next', `
减载日，下一项是{task}。
接着看减载安排：{task}。
按减载课表，轮到{task}了。
`);
  add('restNormalDeload', 'progress', `
减载日，{lift}记到第 {done} 组了。
这次是减载安排，下一组目标 {target}。
{lift}按减载课表继续，还剩 {leftSets} 组。
按减载计划，第 {nextSet} 组是 {target}。
{lift}已记 {done}/{sets} 组，今天是减载日。
减载日不赶进度，接着是第 {nextSet} 组。
`);
  add('restUrgentDeload', 'target', `
计时快到了，减载目标 {target}。
减载日，接着是{lift}第 {nextSet} 组。
第 {nextSet} 组还是减载安排，按自己的节奏来。
`);
  add('homeStartedPartialCardio', 'progress', `
{lift}已记 {done} 段，下一段目标 {target}。
有氧还剩 {leftSets} 段，按实际时长记。
接下来是{lift}第 {nextSet} 段。
`);
  add('restNormalCardio', 'break', `
有氧间歇中，下一段计划 {target}。
{lift}的计时还在走，接着是第 {nextSet} 段。
先歇一会儿，还有 {leftSets} 段有氧。
`);
  add('restUrgentCardio', 'target', `
间歇快结束了，下一段目标 {target}。
倒计时快到了，接下来是{lift}。
下段有氧计划 {target}，按实际时间记。
`);
  add('homeReady', 'log', `
今天的课表都记过了，核对后就可以保存。
这次的记录齐了，确认一下吧。
今天的项目都处理好了，等你保存。
已经记到最后一项了，收尾前看一眼。
本次记录待确认，没问题就保存吧。
从第一项到最后一项，都记好了。
看看有没有要改的，确认后结束训练。
这次训练可以收尾了，别忘了保存。
记录已备好，最后由你确认。
今天这份记录，检查完就能保存。
先对一下今天的记录，再结束本次训练。
需要调整的话，保存前还能改。
课表上没有待记录的项目了。
这一练可以结束了，先检查下记录。
记录都在这儿了，保存后再回顾。
收尾前，看看有没有漏记的内容。
今天的清单记到底了，可以保存了。
确认记录无误，就给今天画个句号。
这节课的记录已经整理好了。
到最后一步了，核对一下本次训练。
`);
  add('homeReady', 'company', `
这一练辛苦了，记录等你确认。
收尾不用赶，再看看今天记的内容。
这一页先记到这里，保存时你来把关。
今天陪你记到这儿，确认后就能收工。
歇会儿，再给这份记录做个确认。
剩下的是核对记录，不是加练。
辛苦了，最后再看一遍这张清单吧。
练到这里，别忘了留下这次记录。
给今天留个纪念，确认后保存吧。
`);
  add('homeReady', 'log', `
我记完了，轮到你签字啦。
记录员交卷，请你过目。
纸笔先收起来，等你确认保存。
压轴项目：核对今天的记录。
最后请队长检查一下记录。
`, 'buddy');
  add('homeTrainedToday', 'plan', `
今天已练，下一练从{task}开始。
下次的第一项是{task}。
提前看看下一练：{task}。
今天收工，下回先练{task}。
下次见面，先从{task}起步。
这次已保存，下次先看{task}。
下次的课表排好了，开场是{task}。
下一练预告：{task}。
今天已有记录，下回轮到{task}。
下一节先做{task}，今天不急。
下回的起点在这里：{task}。
想看下次练什么？先从{task}开始。
下次训练先安排了{task}。
给下回留个提示：{task}。
{task}是下次的第一项。
{task}留到下一练。
{task}，这是下次的开场安排。
这次先到这里。下回从{task}开始。
往后看一练，排头的是{task}。
下一次的目标先看{task}。
今天练过了，先预览下回的{task}。
下一练开头，记的是{task}。
再来训练时，先看看{task}。
今天已有一练，接下来预告{task}。
预览下次的起步目标：{task}。
下节课从这里接上：{task}。
先看一眼下回的第一项：{task}。
`);
  add('homeTrainedToday', 'company', `
下集预告：{task}先登场。
替你夹个书签，下回先看{task}。
下次我还在，开场记{task}。
今天打卡了，给你透个底：下次先练{task}。
下回见，{task}排第一。
`, 'buddy');
  add('homeTrainedTodayDeload', 'plan', `
下次按减载安排，先看{task}。
下一练是减载，第一项是{task}。
今天已记，下回减载从{task}开始。
`);
  add('exMiss', 'log', `
{lift}这次没达到目标，按实际情况记就好。
这次{lift}先记到这里，记录不必凑整。
跟计划有出入也没关系，{lift}照实记。
{lift}的实际记录，比填满目标更重要。
今天的{lift}没达标，也值得留下记录。
`);
  add('exReset', 'plan', `
{lift}下次计划调整到 {nextWeight}。
按计划，{lift}下回用 {nextWeight}。
这次记好了，下回{lift}计划 {nextWeight}。
下次做{lift}，课表上是 {nextWeight}。
{lift}这项记好了。下次目标重量 {nextWeight}。
下一练的{lift}安排了 {nextWeight}。
{lift}下回从 {nextWeight} 开始记。
先对一下{lift}下一次的安排：{nextWeight}。
下回轮到{lift}时，计划重量是 {nextWeight}。
这一笔已记，{lift}下次调到 {nextWeight}。
给下回留个提醒：{lift}用 {nextWeight}。
{lift}下次的重量有调整，看看 {nextWeight}。
记下这次，{lift}下一次按 {nextWeight} 安排。
下一回的重量已更新：{lift}，{nextWeight}。
下回再练{lift}，先看 {nextWeight} 这个目标。
{lift}这行已记录，下次看 {nextWeight}。
提前翻一页，下一次{lift}是 {nextWeight}。
{lift}下回计划用到的重量：{nextWeight}。
接下来这项的安排变了，{lift}下回 {nextWeight}。
下次课表提示：{lift}，计划 {nextWeight}。
{lift}今天记到这里，下回按 {nextWeight} 来。
已记好。再练{lift}时，目标调整为 {nextWeight}。
下回的{lift}先记住这个数：{nextWeight}。
下次见到{lift}，别忘了重量改成 {nextWeight}。
{lift}的下一栏，计划写的是 {nextWeight}。
先收好今天的记录。{lift}下回看 {nextWeight}。
下次{lift}计划有变，重量是 {nextWeight}。
给{lift}留个书签：下次 {nextWeight}。
{lift}下次按新重量 {nextWeight} 安排。
这次的{lift}已记录，下回目标定在 {nextWeight}。
`);
  add('exStageChange', 'plan', `
{lift}的下一阶段是 {nextStage}。
下次{lift}按新安排：{nextStage}。
{lift}这次已记，接下来是 {nextStage}。
`);
  add('exDeload', 'log', `
减载日的{lift}记好了。
{lift}已记入这次减载训练。
这次按减载安排，{lift}已记录。
本轮减载，{lift}这一项记完了。
`);
  add('celFirst', 'log', `
第一练，给自己留个纪念！
从今天开始，有了第一份训练记录。
`);
  add('celBadge', 'progress', `
解锁「{badgeTitle}」！
新里程碑达成：{badgeTitle}
这次点亮了「{badgeTitle}」
徽章墙添了「{badgeTitle}」
`);
  add('celPR', 'progress', `
{prLift}刷新个人纪录！
今天的新高来自{prLift}
新纪录诞生：{prLift}
把这一刻留给{prLift}的新纪录
{prLift}有了新的个人最佳
`);
  add('celCycle', 'progress', `
第 {cycle} 轮收官，辛苦了！
这一轮训练画上了句号
第 {cycle} 轮的最后一练已记好
一起走完了又一个周期
`);
  add('celWeek', 'progress', `
本周课表收官！
这一周的训练记齐了
本周最后一练，辛苦了
这周的训练清单打完勾了
本周训练告一段落
一周的记录都在这里了
今天给这一周画个句号
本周训练，记到最后一项
这周的训练到这里收尾
又陪你走完了一周训练
周计划的最后一页记好了
这一周的课表完成打卡
`);
  add('celAdds', 'progress', `
这一练有 {adds} 项达成加重！
本次加重项数：{adds}
有 {adds} 个动作拿到加重资格
今天的记录里有 {adds} 项加重
收工，{adds} 项迎来新重量
这次有 {adds} 项达到加重标准
训练记好了，{adds} 项可以加重
这份成绩单里，{adds} 项上调重量
本次有 {adds} 项达到加重条件
给这 {adds} 项加重留个纪念
{adds} 项加重，今天值得记一笔
{adds} 个动作的重量有新安排了
{adds} 项进入加重名单
{adds} 项可以往上加了，辛苦了
{adds} 项加重，记进这次训练
{adds} 项达标，下次计划加重
{adds} 项加重是今天的亮点
这次训练留下了 {adds} 项加重记录
看看今天哪 {adds} 项达成了加重
这回有 {adds} 项要换新重量了
记下这一刻：{adds} 项加重
加重清单上多了 {adds} 项
训练结束，计划上调 {adds} 项重量
今天的加重记录共有 {adds} 项
这节课有 {adds} 个动作可以加重
这次课表里，{adds} 项要加重量了
下回再练时，{adds} 项会加重
辛苦了，这次拿下 {adds} 项加重
`);
  add('celSteady', 'company', `
训练收工，辛苦了！
把今天这一练留在这里
又多了一次见面的记录
这节课记好了，下次见
今天的训练有了新的一页
这一练结束，给自己一点掌声
今天来练的时间，值得记下来
收好今天的记录，安心休息吧
这次训练画上句号了
又为自己留出了一次训练的时间
今天的清单收好了
一起记下了这一练
辛苦了，回顾一下今天吧
这份记录，留给下次的自己
这一练是属于你的时间
今天的打卡，收到！
又一张训练记录诞生了
这一页写完，下次接着来
给这次训练留个脚印
新的一练，已经记进日历
今天先到这儿，感谢一起训练
这次的训练有迹可循了
练过的今天，有记录为证
下次再见，今天的记录我收好了
今天这一趟，给自己点个赞
为这一次到场鼓掌
这节训练到这里就收尾了
`);
  add('celSteady', 'log', `
本次记账完毕，搭子下班！
记录员收笔，下回见
你负责练，我负责记。合作愉快！
今天的训练日记又多一篇
这次收工，记得带走好心情
`, 'buddy');

  // 波浪进阶的 nextWeight 是下一次顶组，不是整项或首组重量。
  add('waveUpgrade', 'plan', `
{lift}下一轮，计划顶组 {nextWeight}。
计划已上调，下回{lift}顶组 {nextWeight}。
{lift}这轮记好了，下次顶组目标 {nextWeight}。
这次达到加重条件，下一次顶组 {nextWeight}。
{lift}记下了，下次的顶组安排在 {nextWeight}。
下轮{lift}的第一堂，顶组计划 {nextWeight}。
下一次顶组计划 {nextWeight}，每组重量看课表。
下次练{lift}时，顶组会排到 {nextWeight}。
接下来的{lift}，顶组预计 {nextWeight}。
{lift}新一轮的首练顶组是 {nextWeight}。
`);

  // 高频任务：仅在匹配相应组序、阶段和目标时展示。
  add('homeStartedPartial', 'progress', `
{lift}已记 {done}/{sets} 组。
这组算上，{lift}做了 {done} 组。
{sets} 组里，已勾上 {done} 组。
{lift}练到第 {done} 组了。
第 {done} 组收尾，后面还有 {leftSets} 组。
{lift}又记一组，进度 {done}/{sets}。
{done} 组已记，接着是第 {nextSet} 组。
这一组过后，{lift}还剩 {leftSets} 组。
刚记下的是{lift}第 {done} 组。
{lift}共 {sets} 组，刚做完第 {done} 组。
这就有 {done} 组了，歇一歇。
{lift}这一项，已有 {done} 组记录。
想核对进度？现在是 {done}/{sets} 组。
第 {done} 组刚画上勾，先缓缓。
算到刚才那组，进度是 {done}/{sets}。
{lift}一共 {sets} 组，下组排第 {nextSet}。
{done} 组做完了，余下 {leftSets} 组慢慢来。
这组一记，下一组就排到第 {nextSet} 组了。
{lift}进度到这儿：{done}/{sets} 组。
练过 {done} 组，还剩 {leftSets} 组，心里有数了吧？
刚才那组也算在 {done} 组里了。
第 {done} 组到这儿，接下来先休息。
{lift}这次安排了 {sets} 组，已做 {done} 组。
又往前走了一组，还剩 {leftSets} 组。
刚做完的是第 {done} 组，{target} 留给下组。
从第 {nextSet} 组接着练就好。
{lift}这一栏，已经亮了 {done} 组。
刚结束第 {done} 组，下组看 {target}。
这项练了 {done} 组，后面还是{lift}。
{done}/{sets} 组，正好歇个脚。
到第 {done} 组为止，都记下了。
{lift}每做一组记一组，现在有 {done} 组了。
第 {done} 组到这儿就算记完了。
{lift}这边，做过的 {done} 组都在。
已做 {done} 组，下组目标是 {target}。
`);
  add('homeStartedPartial', 'log', `
{lift}这组记好了。
第 {done} 组，帮你记下了。
这一笔记在{lift}里了。
{lift}添了一条新记录。
刚才那组，记作第 {done} 组。
{lift}的记录里已经有这组了。
这组不用再记了，已算进 {done} 组。
{lift}记到这里，轮到休息了。
第 {done} 组已记，下组练完再来。
这组记在第 {done} 组，跟你数的一样吗？
{lift}刚刚多了一个勾。
这组记妥了，下一笔是第 {nextSet} 组。
记下这组，{lift}还有 {leftSets} 组要练。
{lift}的 {done} 组都记好了，安心歇会儿。
{lift}的记录添到第 {done} 组了，慢慢来。
不用默数组数，我这儿记着 {done} 组。
{lift}这组有记录了，先喝口水？
第 {done} 组已记，回头看也找得到。
你刚勾上了{lift}第 {done} 组。
这组记好了，下组的 {target} 也在这儿。
记到哪儿了？{lift}第 {done} 组。
这一笔算上，{lift}还差 {leftSets} 组。
第 {done} 组有了，下一笔等你练完再记。
{lift}这组已经记过，歇会儿再继续。
这次勾的是第 {done} 组，共 {sets} 组。
`);
  add('homeStartedPartial', 'remaining', `
{lift}还剩 {leftSets} 组。
再做 {leftSets} 组，{lift}就练完了。
余下 {leftSets} 组，按自己的节奏来。
{lift}还有 {leftSets} 组，下组是第 {nextSet} 组。
还有 {leftSets} 组，眼下先想着下一组就好。
这项还要做几组？{leftSets} 组。
{lift}还有 {leftSets} 组，先不急着接上。
算上下一组，后面一共 {leftSets} 组。
还有 {leftSets} 组，下一组目标 {target}。
练完余下 {leftSets} 组，这一项就结束了。
{lift}后面的 {leftSets} 组，一组一组来。
{sets} 组的安排里，还有 {leftSets} 组没做。
还剩 {leftSets} 组，歇够了再数下一组。
从第 {nextSet} 组算起，还要练 {leftSets} 组。
{lift}没到最后一组，还有 {leftSets} 组。
往后数还有 {leftSets} 组，给自己留点余地。
{lift}离收尾还有 {leftSets} 组。
做过的已经记好，还要练 {leftSets} 组。
这项还有 {leftSets} 组，歇会儿再往下练。
余下 {leftSets} 组里，第一组的目标是 {target}。
{lift}还有 {leftSets} 组等着，先顾好休息。
不用自己做减法，这项还剩 {leftSets} 组。
第 {done} 组之后，计划里还有 {leftSets} 组。
还要练 {leftSets} 组，下一组也是{lift}。
{lift}这次还剩 {leftSets} 组要记。
刚又勾掉一组，清单上还剩 {leftSets} 组。
距离做完这 {sets} 组，还差 {leftSets} 组。
后面 {leftSets} 组，从第 {nextSet} 组慢慢接上。
{lift}余下 {leftSets} 组，记得给自己留点空当。
这一项还有 {leftSets} 组，先看下组怎么排。
`);
  add('homeStartedPartial', 'next', `
下一组是{lift}第 {nextSet} 组。
休息过后，接着练{lift}。
轮到第 {nextSet} 组了，准备好再开始。
第 {nextSet} 组的目标是 {target}。
{lift}下组练完，就有 {nextSet} 组了。
回来接第 {nextSet} 组就行。
待会儿还是{lift}，目标 {target}。
第 {nextSet} 组之前，给自己一点休息。
下一组练什么？接着做{lift}。
{lift}继续，下一个要记的是第 {nextSet} 组。
下组是第 {nextSet} 组，不用从头数。
歇好再开第 {nextSet} 组，目标 {target}。
接下来这组，算在剩下的 {leftSets} 组里。
第 {nextSet} 组先放这儿，等你准备好。
{lift}这项还没结束，下一组见。
下一组排第 {nextSet}，练的还是{lift}。
等你想继续了，就从{lift}第 {nextSet} 组开始。
下一个勾，留给第 {nextSet} 组。
歇一歇，回来还有{lift}要练。
{sets} 组里，接下来做第 {nextSet} 组。
第 {nextSet} 组怎么安排？{lift}，{target}。
下一组练完，记在第 {nextSet} 组这里。
待会儿接着来，第 {nextSet} 组不用赶。
{lift}下一组，等休息好了再说。
第 {done} 组记到这儿，第 {nextSet} 组等你回来。
手头这项还是{lift}，先不用换。
第 {nextSet} 组什么时候开始，由你决定。
{lift}下组还不是末组，慢慢来。
你歇你的，第 {nextSet} 组等会儿再练。
{lift}再来一组的话，就是第 {nextSet} 组。
下一组的位置给你留好了：第 {nextSet} 组。
还有 {leftSets} 组，先把下一组的目标看一眼。
歇够了就接第 {nextSet} 组，做完再记。
先看下组：{lift}，计划做 {target}。
`);
  add('homeStartedPartial', 'target', `
{lift}下组目标：{target}。
下一组照这儿看：{target}。
第 {nextSet} 组，计划做 {target}。
下组做多少？目标是 {target}。
{target}，这是下一组的安排。
{lift}下一组按 {target} 来准备。
歇会儿再练，下一组看 {target}。
记完第 {done} 组，给你提个醒：下组 {target}。
下组目标 {target}，练完照实记。
还有 {leftSets} 组要练，眼前这组看 {target}。
不用往回翻，下一组是 {target}。
下组看 {target}，做完再记实际次数。
先看一眼计划：{lift}下组 {target}。
惦记着第 {nextSet} 组做多少？计划是 {target}。
下组还是{lift}，这回看 {target}。
趁着休息，看看下组的目标：{target}。
下组写着 {target}，等你歇好再开练。
想先知道下组做多少？{target}。
{lift}下组定的是 {target}，不用急。
这一组已经记好，{target} 是下一组的。
下组参考 {target}，记录按实际来。
待会儿做第 {nextSet} 组时，看 {target} 就行。
计划里，下一组{lift}的目标是 {target}。
下组有个数作参考：{target}。
{lift}还剩 {leftSets} 组，下组先看 {target}。
下组的数帮你记着呢，{target}。
{target} 留给下一组，眼下先休息。
准备接着练了？下组目标是 {target}。
第 {done} 组记好了，接着按 {target} 准备。
{lift}下组看 {target}，做多少记多少。
往下看一组：第 {nextSet} 组，目标 {target}。
下组要记的次数，练完再填。目标 {target}。
先歇着，回来再看下组的 {target}。
接下来练{lift}，计划给的是 {target}。
下组目标 {target}，要是忘了就回来瞧一眼。
`);
  add('homeStartedPartial', 'break', `
第 {done} 组结束，歇会儿吧。
{lift}先歇一歇，喝口水？
想多歇一会儿也行，第 {nextSet} 组不赶。
刚练完{lift}这组，先给自己留点空。
下组是 {target}，眼下可以先不想次数。
还有 {leftSets} 组，休息多久你来定。
{lift}这组到这儿，接下来喘口气。
歇到想继续了，再做第 {nextSet} 组。
第 {done} 组和第 {nextSet} 组之间，留点时间给自己。
水在手边的话，练第 {nextSet} 组前可以喝一口。
{lift}还没练完，不妨先缓一缓。
这组记下了，{lift}稍后再续。
想听会儿歌吗？第 {nextSet} 组可以等。
想安静一会儿？{done} 组都记好了。
{lift}这组过后，按你习惯的节奏歇。
先把第 {nextSet} 组放一放，歇好了再接。
{done}/{sets} 组，给自己一个小间歇。
下组 {target}，现在正好喝口水。
{lift}还有 {leftSets} 组，口渴了就先喝点水。
第 {done} 组已经记下，歇着就不用惦记了。
接着练之前，要不要再缓缓？下组是第 {nextSet} 组。
{lift}这项可以慢慢练，歇够再继续。
`);
  add('homeStartedPartial', 'company', `
你管练，我帮你记到第 {done} 组了。
{lift}还有 {leftSets} 组，咱们一组组来。
想不起第几组就看这儿：刚做完第 {done} 组。
你按自己的节奏练，{lift}的组数我记着。
第 {nextSet} 组见，我在这儿等你。
想歇就安心歇，{done} 组我都记下了。
{lift}这组练完了，陪你歇会儿。
你决定什么时候继续，我记着下组是 {target}。
不用一边歇一边数，后面还有 {leftSets} 组。
{lift}练到哪儿，咱们就记到哪儿。
第 {done} 组记好了，给自己留点从容。
接下来这 {leftSets} 组，也陪你慢慢记。
我帮你看着进度，{done}/{sets} 组。
先不想后面的 {leftSets} 组也没关系。
你回来时，我会记得下一组是第 {nextSet} 组。
{lift}这组算上，咱们已经记了 {done} 组。
歇一歇也好，{target} 的目标留到下组再看。
这项还剩 {leftSets} 组，咱们不赶进度。
下组{lift}练完，咱们再添一笔。
`);
  add('homeStartedPartial', 'log', `
{lift}这组入账，签收人是我。
第 {done} 组收到，今天的记账员还在岗。
你出力，我出个勾。{lift}这组记了。
{lift}的小本本上，又添了一笔。
第 {done} 组记好了，这活儿我熟。
{lift}这组有名有姓，排第 {done}。
这组没白数，{done} 组都在账上。
{lift}这组盖个章，省得回头咱俩都忘了。
第 {done} 组归队，下一个勾先欠着。
咱俩对个账，{lift}记了 {done} 组。
`, 'buddy');
  add('homeStartedPartial', 'progress', `
灵魂一问：第几组了？答：刚做完第 {done} 组。
{done}/{sets} 组，今天的数学题我来做。
铁馆常见谜题解开了，刚才是第 {done} 组。
{lift}进度报个数：{done} 组啦。
{done} 组，先说好，刚才那组算进去了。
`, 'buddy');
  add('homeStartedPartial', 'remaining', `
数到哪儿不重要，我算好了，还剩 {leftSets} 组。
{lift}还剩 {leftSets} 组，别急着跟它道别。
还有 {leftSets} 组，咱不跟隔壁比进度。
{lift}还有 {leftSets} 组戏份呢。
本场算术到此结束，答案是还剩 {leftSets} 组。
`, 'buddy');
  add('homeStartedPartial', 'next', `
下组还是{lift}，又见面了，老朋友。
第 {nextSet} 组在排队，没催你。
{lift}还要返场，先歇会儿。
下一位，有请第 {nextSet} 组。
{lift}下组见，咱们中场歇歇。
`, 'buddy');
  add('homeStartedPartial', 'target', `
下组小抄递过来啦：{target}。
{target} 是下组的事，这会儿先当个闲人。
下组目标 {target}，不考背诵，随时能看。
{lift}下组做多少？我替你瞄了眼，{target}。
组间播报：下组 {target}。播报完了，接着歇。
`, 'buddy');
  add('homeStartedPartial', 'break', `
第 {done} 组记上了，水杯该有点存在感了。
{lift}先靠边站，轮到你歇会儿。
第 {nextSet} 组之前，给发呆留个位置。
这会儿不练{lift}，练练怎么悠闲喝水。
{done} 组入账，咱俩当会儿观众？
第 {nextSet} 组又不会跑，安心歇。
{lift}暂停营业，歇好了再开张。
还有 {leftSets} 组，先跟水杯碰一个？
第 {done} 组结束，组间闲聊可以开始了。
{lift}稍后继续，先看看歌单里有啥。
`, 'buddy');
  add('homeStartedPartial', 'company', `
第 {done} 组咱俩分工明确，你练我数。
{lift}还有 {leftSets} 组，我这搭子不早退。
下组第 {nextSet} 组。放心，我没去别处串场。
{lift}这组我负责记，你负责选首歌？
记组数这事儿包我身上，已经 {done} 组了。
你先歇，我替你盯着那 {leftSets} 组。
{lift}这组记好了，搭子要不要喝口水？
下组 {target}，先透露一下，免得你惦记。
第 {nextSet} 组见，我就不跟你抢休息位了。
`, 'buddy');
  add('homeStartedPartial', 'log', `
{lift}组间邮局：第 {done} 组已盖戳。
第 {done} 组已入册，史官搁笔喝水去了。
第 {done} 组悄悄搬进了训练日记。
`, 'egg');
  add('homeStartedPartial', 'progress', `
小票请收好：{lift}，共计 {done} 组。
组间电台为您报数：{done} 组整。
第 {done} 组片尾字幕：主演，你。记账，我。
`, 'egg');
  add('homeStartedPartial', 'next', `
开往第 {nextSet} 组的列车，等你上车再发。
第 {nextSet} 组正在后台候场，幕布你来拉。
第 {nextSet} 组发来好友申请。歇好了再通过。
`, 'egg');
  add('homeStartedPartial', 'break', `
{lift}插播一条广告：水，渴了就喝。
{lift}按下暂停键，背景音乐你来挑。
第 {nextSet} 组前的空白，借给云朵飘一会儿。
`, 'egg');
  add('homeStartedPartial', 'remaining', `
侦探合上笔记本：还剩 {leftSets} 组，破案了。
{lift}连载中，还剩 {leftSets} 组，更新听你的。
`, 'egg');
  add('homeStartedPartial', 'target', `
纸条从门缝塞了进来：下组 {target}。
翻开组间菜单，下一道是{lift}，{target}。
`, 'egg');
  add('homeStartedPartial', 'company', `
{lift}第 {done} 组，场边小猫点了点头。
{lift}这组记好了，记账小熊申请喝口蜂蜜水。
`, 'egg');
  add('homeStartedPartial', 'progress', `
看{lift}这一行，进度已经到 {done}/{sets} 了。
练了几组{lift}？连刚才那组在内，{done} 组。
{lift}计划练 {sets} 组，前 {done} 组都亮了。
刚点亮第 {done} 组，下一组还练{lift}。
这次{lift}的 {done} 组里，已经算上刚做的了。
{lift}练到这儿，做了 {done} 组，还留着 {leftSets} 组。
对一下组数：{lift}做完了第 {done} 组。
`);
  add('homeStartedPartial', 'log', `
{lift}刚添的那个勾，对应第 {done} 组。
这次点亮的是{lift}，现在一共记了 {done} 组。
第 {done} 组记在{lift}名下，下一组也记在这儿。
{lift}前 {done} 组都有了，不用再点。
刚才那组记在哪儿？{lift}这一行，第 {done} 组。
{lift}的组数跟着更新了，已记 {done} 组。
等下组做完，再点亮{lift}第 {nextSet} 组。
`);
  add('homeStartedPartial', 'remaining', `
{lift}这一行，还有 {leftSets} 组等着点亮。
接下来的 {leftSets} 组，先从{lift}第 {nextSet} 组练起。
不算刚做完的，{lift}还要练 {leftSets} 组。
看一眼余下的安排：{lift}还有 {leftSets} 组。
{lift}从第 {nextSet} 组到第 {sets} 组还没练。
把已记的 {done} 组扣掉，这项还剩 {leftSets} 组。
{lift}还差 {leftSets} 组才到计划的 {sets} 组。
`);
  add('homeStartedPartial', 'next', `
接着练哪一组？{lift}第 {nextSet} 组。
{lift}的下一个目标，是点亮第 {nextSet} 组。
这项从哪儿接上？第 {done} 组已记，从第 {nextSet} 组练起。
下一组不用换动作，还是{lift}。
{lift}一共排了 {sets} 组，接下来轮到第 {nextSet} 组。
下次点亮{lift}时，就记到第 {nextSet} 组了。
先看{lift}第 {nextSet} 组，后面的暂时不用管。
`);
  add('homeStartedPartial', 'target', `
{lift}第 {nextSet} 组，课表上写的是 {target}。
前 {done} 组已经记下，下一组把 {target} 当作目标。
想对一下次数？{lift}接下来这组是 {target}。
{lift}下组先看计划的 {target}，练完再填实际次数。
刚点亮第 {done} 组，{target} 是下一组要做的。
从余下的 {leftSets} 组里先看一组：目标 {target}。
{lift}接着练到第 {nextSet} 组时，目标是 {target}。
`);
  add('homeStartedPartialLast', 'remaining', `
{lift}只剩最后一组了。
再做一组，{lift}就练完了。
第 {nextSet} 组是这个动作的最后一组。
{lift}还差一组就齐了。
{sets} 组的安排，还剩一组。
刚练完第 {done} 组，这项只剩一组。
{lift}还要做几组？就一组。
这项练到第 {nextSet} 组就结束。
{lift}剩的这一组，歇好再练。
{done} 组已记，还有一组就做完这项了。
{lift}的 {sets} 组里，只剩末组。
离练完{lift}，还有一组。
做完第 {nextSet} 组，这个动作就可以收尾了。
{lift}这项还留着最后一组。
还剩一组{lift}，不必急着做完。
再记一组，{lift}就凑齐 {sets} 组了。
{lift}还有最后一组要练，目标 {target}。
做到第 {done} 组，离这项结束只差一组。
{lift}这一轮还剩一组，按你的节奏来。
{lift}只差第 {nextSet} 组，做完就能画句号。
剩下这一组，正好给{lift}收个尾。
{lift}不用再往后数了，下组就是末组。
这项还差一组，接下来做第 {nextSet} 组。
{lift}余下一组，给自己留点休息时间。
再练一组，这 {sets} 组就都做过了。
`);
  add('homeStartedPartialLast', 'progress', `
{lift}已记 {done}/{sets} 组，下组收尾。
第 {done} 组记好，这个动作就差最后一组。
{lift}倒数第二组做完了。
已练 {done} 组，再一组就结束这项。
{lift}的记录里，只差第 {nextSet} 组了。
这组算上，{lift}只剩末组没记。
{done}/{sets} 组，这项最后一组留到歇好再做。
刚做完{lift}倒数第二组，先喝口水？
前 {done} 组记下了，这项下组就收尾。
{lift}又添一个勾，还差最后一个。
这项已做 {done} 组，最后一组目标 {target}。
{lift}这次共 {sets} 组，下一组就练完了。
计划做 {sets} 组，这一项就剩一组没练。
从第 {done} 组往后，就到这项的末组了。
{lift}记到第 {done} 组，等你来收尾。
`);
  add('homeStartedPartialLast', 'log', `
{lift}这笔记好了，下一笔是这项最后一组。
第 {done} 组已记，等你练完这项再记最后一组。
{lift}只剩末组要记，先休息一下。
刚才那组已算进去，{lift}还剩一组。
这一项记到 {done}/{sets}，下组就齐了。
`);
  add('homeStartedPartialLast', 'next', `
下一组给{lift}收尾。
待会儿是{lift}最后一组。
歇好再做第 {nextSet} 组，这项就结束了。
{lift}下组练完，这项就可以打勾了。
下组是第 {nextSet} 组，也是这一项的末组。
休息过后，回来收个尾，{lift}还有一组。
{lift}最后一组，准备好再开始。
接下来这项怎么排？{lift}再练一组。
第 {nextSet} 组做完，再勾上这项的最后一组。
{lift}下一个勾，就是这项最后一个。
接下来用第 {nextSet} 组结束这个动作。
{lift}这项，下一组做完就够了。
想继续时，回来练{lift}的最后一组。
下组轮到{lift}收尾，不赶时间。
这项的最后一组排在第 {nextSet} 组。
{lift}末组练完，别忘了回来记一笔。
下一组练什么？{lift}的最后一组。
{lift}最后一组怎么排？第 {nextSet} 组，{target}。
{lift}就练到下一组，做完照实记。
轮到{lift}末组了，先看看目标吧。
第 {nextSet} 组是这项的收尾，不急着开练。
下一组后，{lift}这项就不用再数了。
等休息够了，再给{lift}画个句号。
待会儿练第 {nextSet} 组，给{lift}收个尾。
`);
  add('homeStartedPartialLast', 'target', `
{lift}最后一组，目标 {target}。
这项还剩一组，计划做 {target}。
这项第 {nextSet} 组收尾，目标是 {target}。
{lift}下组就结束，次数看 {target}。
这个动作最后一组做多少？{target}。
{target} 是这项末组的目标，练完如实记。
先歇歇，{lift}剩下那组看 {target}。
这项下组收尾，按 {target} 来准备。
{lift}还要再来一组，目标定在 {target}。
末组的数不用猜，这项计划是 {target}。
前 {done} 组已记，这项收尾组看 {target}。
{lift}最后一组按计划是 {target}，不着急。
这项的末组目标 {target}，做多少记多少。
下组看 {target}，做完就结束这个动作。
给{lift}收尾前，先看一眼目标：{target}。
{target}，这项最后一组可以照着看。
歇好再练这项最后一组，目标 {target}。
接下来第 {nextSet} 组，按 {target} 给这项收尾。
{lift}最后还排了一组，计划是 {target}。
这项还差最后一个勾，下组目标 {target}。
`);
  add('homeStartedPartialLast', 'break', `
{lift}最后一组之前，歇一歇吧。
这项剩第 {nextSet} 组了，喝口水再说。
不用急着结束{lift}，先缓一会儿。
第 {done} 组过后，给这项末组留个间歇。
{lift}还剩最后一组，想多歇会儿也行。
要不要喝点水？接下来是{lift}末组。
这项末组看 {target}，现在先安心休息。
{lift}最后一组什么时候开始，你说了算。
离做完{lift}还有一组，先喘口气。
先享受一会儿空闲，再做{lift}最后一组。
{done}/{sets} 组，歇好了再把这一项练完。
就算{lift}只剩一组，休息也可以照常。
给自己一点时间，回来就是{lift}末组。
歇一会儿，这项就剩第 {nextSet} 组了。
{lift}的最后一组先放放，休息一下。
这项就剩一组，等歇够了再看 {target}。
`);
  add('homeStartedPartialLast', 'company', `
{lift}最后一组，咱们慢慢来。
我帮你数着呢，{lift}就剩一组。
第 {done} 组我记下了，陪你歇到这项末组。
{lift}下组收尾，咱们练完再记。
你先歇，这项最后一个勾留给第 {nextSet} 组。
还惦记着组数吗？{lift}下组就练完了。
等你回来，咱们把{lift}最后一组记上。
这项最后一组的目标我记着：{target}。
{lift}只剩一组，也按自己喜欢的节奏来。
这项做到 {done}/{sets} 了，最后一组见。
`);
  add('homeStartedPartialLast', 'remaining', `
{lift}还有一组，告别仪式稍后举行。
数来数去，{lift}还真就剩一组了。
{lift}还有一组，先别跟它挥手。
{lift}还剩几组？这回伸一根手指就够。
{lift}离下班还差一组，你先歇歇。
{sets} 组的账，就差这项最后一笔。
{lift}只剩一组，组间数学突然简单了。
还有多少{lift}？一组，不多报。
`, 'buddy');
  add('homeStartedPartialLast', 'log', `
{lift}这页小账本，差最后一个勾。
第 {done} 组收下了，这项再来一组就齐活。
{lift}记到 {done}/{sets}，最后那格给你留着。
`, 'buddy');
  add('homeStartedPartialLast', 'progress', `
刚才是{lift}倒数第二组，没数岔。
{lift}开始倒数：一。就剩这组啦。
{done} 组入账，这项下组就能合上本子了。
`, 'buddy');
  add('homeStartedPartialLast', 'next', `
下组{lift}谢幕，咱先去场边歇会儿。
第 {nextSet} 组一做完，这动作就能打卡下班。
{lift}下组就撤，先别急着送客。
这项练到第 {nextSet} 组就行，咱不加戏。
`, 'buddy');
  add('homeStartedPartialLast', 'target', `
{lift}末组小抄来了：{target}。
这项剩一组，{target}。小本本上这么写的。
{lift}压轴那组做多少？瞧这儿，{target}。
这项末组看 {target}，练完我等你报数。
`, 'buddy');
  add('homeStartedPartialLast', 'break', `
{lift}最后一组在等，水杯也在等。
{lift}就剩一组了，咱照样有空发个呆。
歇够再跟{lift}说再见，它还欠你一组。
`, 'buddy');
  add('homeStartedPartialLast', 'company', `
我掰着手指算了，{lift}再一组就齐。
{lift}末组见，搭子在这儿给你看着本子。
{lift}还有一组，咱把告别词留到下组。
`, 'buddy');
  add('homeStartedPartialLast', 'next', `
{lift}剧组通知：下一组拍最后一幕。
下一站，{lift}终点。歇好再发车。
{lift}片尾曲已点好，下组练完再放。
`, 'egg');
  add('homeStartedPartialLast', 'remaining', `
{lift}集章册，还差一枚就满了。
{lift}拼图还剩一块，就在下一组。
`, 'egg');
  add('homeStartedPartialLast', 'break', `
{lift}大结局前，先播一段喝水花絮。
{lift}收尾组正在泡茶，说你不必赶。
`, 'egg');
  add('homeStartedPartialLast', 'log', `
第 {done} 组落笔，这一章还差最后一行。
`, 'egg');
  add('homeStartedPartialLast', 'target', `
{lift}终曲由第 {nextSet} 组演奏，曲目《 {target} 》。
`, 'egg');
  add('homeStartedPartialLast', 'company', `
{lift}还有最后一组，小猫先把掌声存起来。
`, 'egg');
  add('homeStartedPartialLast', 'progress', `
书签夹在{lift}倒数第二组，翻页就是末组。
`, 'egg');
  add('homeStartedPartialLast', 'progress', `
{lift}这一行亮了 {done} 组，还差末组。
做到哪儿了？{lift}前 {done} 组已记，下组收尾。
{lift}倒数第二组刚点亮，接下来是第 {nextSet} 组。
前 {done} 组做完，{lift}就剩收尾这组了。
{lift}离计划的 {sets} 组还差一个勾。
算上刚做完的第 {done} 组，这个动作还剩一组。
{lift}刚记到 {done}/{sets}，只等最后一组了。
{lift}这次练 {sets} 组，第 {done} 组之后就到末组了。
`);
  add('homeStartedPartialLast', 'log', `
{lift}最后一个勾，等第 {nextSet} 组做完再点。
看{lift}的记录，只有末组还空着。
刚勾上倒数第二组，{lift}再记一组就全了。
{lift}前面的都记下了，末组练完再填次数。
第 {done} 组刚点亮，下一个勾就能记全这项。
{lift}的末组还没记，前 {done} 组都在这儿。
等下一组练完，就能点亮{lift}的最后一组。
{lift}还差哪一笔？最后的第 {nextSet} 组。
`);
  add('homeStartedPartialLast', 'next', `
{lift}练到第几组收尾？就是接下来的第 {nextSet} 组。
接着练哪一组？轮到{lift}末组了。
下组还是{lift}，也是这个动作的最后一组。
{lift}的安排到第 {sets} 组为止，还剩一组。
等你准备好，接下来就给{lift}收尾。
再练第 {nextSet} 组，{lift}就按计划做满 {sets} 组了。
{lift}下组练完，这一行就能全部点亮。
轮到第 {nextSet} 组了，做完这项就告一段落。
`);
  add('homeStartedPartialLast', 'target', `
{lift}末组练多少？第 {nextSet} 组计划 {target}。
只剩一组{lift}了，先对一下目标：{target}。
第 {done} 组已经点亮，这项末组计划 {target}。
{lift}下组收尾，{target} 是计划数，练完照实填。
还差一组就满 {sets} 组，收尾这组看 {target}。
{target}，这是{lift}最后一个勾对应的目标。
想看这项怎么收尾？第 {nextSet} 组做 {target}。
{lift}剩下那组的目标在这儿：{target}。
`);
  add('homeStartedPartialAmrap', 'next', `
{lift}下组是尽力组，做几次就记几次。
第 {nextSet} 组是尽力组，练完照实记。
接下来练{lift}尽力组，记实际次数。
下组是尽力组，目标 {target}，次数照实填。
第 {done} 组已记，接下来的尽力组也如实填。
{lift}轮到尽力组了，练完记实际次数。
到第 {nextSet} 组，做了多少就填多少。
{lift}下一组记什么？你实际做的次数。
下组 {target}，数到几就记几。
待会儿是第 {nextSet} 组，次数按实际来。
{lift}尽力组，练完再填你做了几次。
下一组{lift}，记下你做到的次数就好。
这组记好了，{lift}下组按实际次数填。
第 {nextSet} 组按自己的节奏练，按实际次数记。
到尽力组了，目标 {target}，做几次记几次。
`);
  add('homeStartedPartialAmrap', 'log', `
{lift}下组做了几次，就写几次。
第 {nextSet} 组的次数，等练完再如实填。
{lift}尽力组只记实际做过的次数。
下组不用先填 {target}，做完按实际记。
第 {nextSet} 组练完，记你数到的那个数。
{lift}下一笔，留着记尽力组的实际次数。
{done} 组记好了，下组照你做的次数填。
尽力组怎么记？{lift}做几次，记几次。
第 {nextSet} 组不必凑整，照实记录就好。
{lift}下组练完，趁还记得，照实填上次数。
下组哪怕跟 {target} 不同，也按实际次数记。
第 {nextSet} 组做完，先回想做了几次，再照实填。
{lift}尽力组单独记，只填这一组做的次数。
记第 {nextSet} 组时，看做了几次，不用照抄目标。
{lift}下组实际做多少，记录里就是多少。
前 {done} 组有记录了，尽力组练完也如实记。
{lift}下组记实际次数，不用把前面的加进来。
第 {nextSet} 组记好后，看看跟实际次数对不对。
下组目标是 {target}，记的时候填实际数字。
{lift}尽力组练到哪儿，次数就记到哪儿。
`);
  add('homeStartedPartialAmrap', 'target', `
{target} 是下组目标，实际做几次就记几次。
{lift}尽力组目标 {target}，练完如实填。
下组看 {target}，记的时候以实际次数为准。
第 {nextSet} 组计划 {target}，做完如实记。
目标写着 {target}，记录写你做了多少次。
{lift}下组目标 {target}，照实记就好，不用凑数。
尽力组看 {target}，填写时只写实际次数。
下组做的和 {target} 不一样也没关系，照实记。
{target} 给你作参考，下一组按实际次数填。
下组 {target}，具体记几次，练完才知道。
{lift}尽力组看目标，记的是实际次数。
先看下组目标 {target}，练完再填做了几次。
第 {nextSet} 组参考 {target}，记下实际结果就好。
下组就算没到 {target}，也照实填。
{lift}下组做几次不用先定，练完如实记。
下组先看 {target}，再把实际次数记到第 {nextSet} 组。
看见 {target} 了？尽力组做完记实际次数。
计划上是 {target}，记录里填实际次数就好。
尽力组目标 {target}，具体做了几次就填几次。
{lift}下组按自己的节奏，和目标有出入也照实记。
`);
  add('homeStartedPartialAmrap', 'break', `
先歇歇，{lift}尽力组做完照实记。
第 {nextSet} 组不急着开始，结束后记实际次数。
下组 {target}，歇好再练，做几次记几次。
{lift}尽力组前，安心歇会儿，练完照实填。
第 {done} 组过后缓一缓，下组记实际次数。
{lift}下组是尽力组，歇够再练，练完如实记。
休息时不用估次数，第 {nextSet} 组练完照实记。
喝口水再说，{lift}下组记实际次数就行。
先把 {target} 放一放，下组练完记真实次数。
歇到准备好了，再练第 {nextSet} 组，照实记次数。
`);
  add('homeStartedPartialAmrap', 'company', `
{lift}尽力组不用跟谁比，做几次记几次。
第 {nextSet} 组，咱们照实记，不凑数。
{lift}下组做多少都如实记，别给自己压力。
下组目标 {target}，练完告诉我实际做了几次。
{lift}尽力组，按你自己的感觉来，次数照实填。
第 {nextSet} 组先不用填，练完咱们照实记。
你先歇，{lift}下组做多少咱就记多少。
下组不用猜自己能做几次，{lift}练完如实记。
{target} 不是要交的答卷，下组按实际次数记。
{lift}下组尽力就好，次数咱们如实记。
`);
  add('homeStartedPartialAmrap', 'log', `
{lift}尽力组，咱记个流水账，做几次写几次。
第 {nextSet} 组如实记，咱不搞四舍五入。
{lift}下组是单数也好，双数也好，照实记。
下组 {target}，小本本上写你真做的次数。
{lift}尽力组别跟数字客气，是几就填几。
第 {nextSet} 组练完报个实数，我好记账。
`, 'buddy');
  add('homeStartedPartialAmrap', 'target', `
{target} 是下组小抄，交卷写实际次数。
下组目标 {target}，咱不凑吉利数，照实记。
{lift}下组别抄计划，抄你自己做出来的数。
下组目标 {target}，记账这事儿听你数的。
`, 'buddy');
  add('homeStartedPartialAmrap', 'next', `
{lift}下组是尽力组，报个真数，咱好落笔。
第 {nextSet} 组先练再报数，咱不提前开奖。
`, 'buddy');
  add('homeStartedPartialAmrap', 'break', `
{lift}尽力组前，先歇不竞猜，练完照实记。
下组 {target}，先喝水，回来练完照实记。
`, 'buddy');
  add('homeStartedPartialAmrap', 'company', `
{lift}下组你负责练，我等你报真实次数。
第 {nextSet} 组数到几就记几，咱不玩猜谜。
{lift}下组几次？别问我，等你练完照实填。
{lift}尽力组照实记，数字不用加滤镜。
`, 'buddy');
  add('homeStartedPartialAmrap', 'log', `
{lift}尽力组，史官只写你真做过的次数。
{lift}尽力组小票：数量一栏，实做几次填几次。
`, 'egg');
  add('homeStartedPartialAmrap', 'next', `
第 {nextSet} 组的谜底，练完揭晓，是几就填几。
`, 'egg');
  add('homeStartedPartialAmrap', 'target', `
下组 {target}，算盘珠子只认你真做过的次数。
下组 {target} 是预告，正片照实拍，次数照实记。
`, 'egg');
  add('homeStartedPartialAmrap', 'break', `
第 {nextSet} 组前，占卜师放假了。练完照实记。
`, 'egg');
  add('homeStartedPartialAmrap', 'company', `
{lift}下组，猫掌印章只盖在实做次数旁边。
`, 'egg');
  add('restNormal', 'progress', `
{lift}已记 {done}/{sets} 组，歇会儿。
第 {done} 组记好了，先休息。
{lift}做到第 {done} 组了。
这组算上，已完成 {done} 组。
{lift}共 {sets} 组，这组已记。
进度是 {done}/{sets} 组，时间留给你。
先歇口气，刚才是第 {done} 组。
算上这次，{lift}一共做了 {done} 组。
{sets} 组里，已有 {done} 组打了勾。
刚刚记下的是第 {done} 组。
{lift}又记一组，还剩 {leftSets} 组。
{lift}这组没漏，已算进进度里。
{lift}这组结束，进度往前走了一格。
现在停在第 {done} 组和第 {nextSet} 组之间。
{done} 组已完成，后面还有 {leftSets} 组。
这组过后，{lift}进度是 {done}/{sets}。
{lift}刚做完第 {done} 组，后面还有几组。
记到第 {done} 组，正好歇一歇。
{lift}的 {sets} 组里，又完成了一组。
做完的 {done} 组都记在这儿了。
`);
  add('restNormal', 'next', `
歇过这段，接着做第 {nextSet} 组。
下一组还是{lift}。
{lift}第 {nextSet} 组，等你歇好再说。
休息过后，从第 {nextSet} 组接上。
接下来轮到{lift}第 {nextSet} 组。
第 {done} 组已记，下一组是第 {nextSet} 组。
先歇一会儿，下一组接着练{lift}。
下一组在这里等你：{lift}，{target}。
想先看下一组？第 {nextSet} 组，{target}。
第 {nextSet} 组往后还有安排，不急。
这一段休息，留在第 {nextSet} 组之前。
{lift}先停一停，稍后再接着做。
歇到合适的时候，再开始第 {nextSet} 组。
不用急着开始第 {nextSet} 组，先缓一缓。
{lift}下组排第 {nextSet}，后面还有。
第 {nextSet} 组的安排已经列好了。
{lift}还没收尾，歇好了再续上。
等会儿继续，组数从 {nextSet} 接着数。
下一组做什么？{lift}，目标 {target}。
`);
  add('restNormal', 'remaining', `
{lift}还剩 {leftSets} 组，慢慢来。
还有 {leftSets} 组，先把这段休息留足。
剩下的 {leftSets} 组，一组一组来。
这组记好后，{lift}还留着 {leftSets} 组。
算上下一组，还有 {leftSets} 组要做。
已记 {done} 组，余下 {leftSets} 组等你歇好。
接下来的 {leftSets} 组都是{lift}。
{lift}共 {sets} 组，还有 {leftSets} 组没做。
还剩 {leftSets} 组，下一组排第 {nextSet}。
后面还有 {leftSets} 组，不用一口气做完。
{lift}余下的组数：{leftSets} 组。
这 {leftSets} 组里，先看下一组就好。
休息一下，再回来做余下的 {leftSets} 组。
第 {done} 组之后，还有 {leftSets} 组。
还有 {leftSets} 组要做，下组目标 {target}。
{lift}这边还有 {leftSets} 组，不必赶时间。
剩下 {leftSets} 组，从第 {nextSet} 组继续。
后面的 {leftSets} 组先放一放，歇口气。
{sets} 组的安排里，余下 {leftSets} 组待做。
`);
  add('restNormal', 'target', `
下一组目标是 {target}。
{lift}下一组，计划做 {target}。
第 {nextSet} 组的目标：{target}。
歇会儿再看，下一组写的是 {target}。
{target} 是下组目标，先休息。
这组记好了，下组按计划是 {target}。
下一组打算做多少？计划是 {target}。
先看一眼下组安排：{lift}，{target}。
休息后接第 {nextSet} 组，目标 {target}。
{lift}还要继续，下组目标 {target}。
后面还有 {leftSets} 组，下一组看 {target}。
下一组给你留个提示：目标 {target}。
第 {done} 组之后，计划是 {target}。
下组的 {target} 是目标，记录按实际来。
{lift}下组做多少，先参考 {target}。
记完这组，下一组的目标是 {target}。
目标先放在这儿：下组 {target}。
下组计划 {target}，歇好了再开始。
从休息回到{lift}时，目标是 {target}。
第 {nextSet} 组计划做 {target}，时间你来定。
`);
  add('restNormal', 'break', `
第 {done} 组结束，给自己一点空当。
{lift}先歇一歇，想喝水就喝点。
这段休息在第 {nextSet} 组之前，不用赶。
已记 {done} 组，现在可以放空一会儿。
{lift}暂停片刻，等你准备好再继续。
第 {done} 组做完了，留点时间缓一缓。
第 {nextSet} 组前想歇多久，看你自己。
这会儿是{lift}的组间休息。
还有 {leftSets} 组，想多歇会儿也可以。
休息从第 {done} 组记好这一刻开始。
第 {nextSet} 组不急，先给自己留点时间。
{lift}做到了这里，停下来喘口气吧。
刚做完第 {done} 组，有空喝口水。
现在休息，下组 {target}，不必着急。
{lift}的下一组，可以等你歇够了再做。
第 {done} 组和下一组之间，留点空白。
先不用惦记那 {leftSets} 组，歇一歇。
做第 {nextSet} 组之前，想静一静也好。
{lift}这组已结束，接下来是休息时间。
这段时间归你，第 {nextSet} 组稍后再做。
{lift}还有几组，按你的节奏往下做。
第 {nextSet} 组什么时候开始，你来定。
后面 {leftSets} 组不用赶，先歇够。
下组计划 {target}，开始时间不必卡点。
计时给你作参考，{lift}等歇好再继续。
第 {done} 组告一段落，下一组不赶时间。
剩下 {leftSets} 组，照自己的步调来。
{lift}先做到这儿，等会儿再往下接。
还有 {leftSets} 组，现在只管休息。
{lift}的这一小段空闲，留给你。
第 {done} 组之后，正好停下来喝口水。
想多缓一缓？第 {nextSet} 组可以等等。
{done}/{sets} 组，先在这儿歇脚。
下一组 {target}，现在不用急着准备。
把{lift}暂时放一边，享受这段休息。
第 {nextSet} 组开始前，还有时间歇会儿。
{lift}还剩 {leftSets} 组，现在可以歇一阵。
这组记完了，{lift}待会儿见。
`);
  add('restNormal', 'company', `
{lift}这组我记好了，你歇会儿。
组数我帮你记着，已经 {done} 组了。
你先休息，我把下组目标放这儿：{target}。
第 {nextSet} 组，等你说可以再开始。
{lift}还剩 {leftSets} 组，我们慢慢来。
陪你歇一会儿，下组还是{lift}。
不用在心里数了，刚做完第 {done} 组。
第 {done} 组已记，咱们在这儿停一停。
{lift}还要接着练，我陪你歇口气。
想确认进度？现在是 {done}/{sets} 组。
还记得做到哪儿吗？第 {done} 组已完成。
下组的 {target} 我记着，先歇会儿。
余下 {leftSets} 组，我接着帮你数。
等你回来，咱们从第 {nextSet} 组继续。
{lift}的进度我帮你留在第 {done} 组了。
歇你的，下一组是第 {nextSet} 组，我记着。
我们先歇口气，{lift}待会儿接着做。
{done} 组有记录了，剩下的陪你接着记。
你定休息节奏，我记{lift}的组数。
给你留句话：下组 {target}，不急。
`);
  add('restNormal', 'log', `
第 {done} 组的记录已经收好了。
{lift}这组已记，不用重复记。
想核对的话，刚记的是第 {done} 组。
这组算在{lift}的 {sets} 组里。
{done} 组都有记录，下一组做完再记。
刚才这组，记作{lift}第 {done} 组。
记录里又添了一组{lift}。
先记到这里：{done}/{sets} 组。
{lift}这组记完，下一笔是第 {nextSet} 组。
第 {done} 组已经记下，歇会儿再往下写。
{lift}的记录到这里，共 {done} 组。
下次记组时，就到第 {nextSet} 组了。
这组有记录了，{lift}还没结束。
第 {done} 组收好，下一组照实际完成的记。
{lift}已记 {done} 组，剩下的做完再填。
刚做的这一组，在记录里排第 {done}。
{lift}下组计划 {target}，做了多少就记多少。
这会儿不用再填，已记到第 {done} 组。
{lift}的记录里，这组也算上了。
进度记下了，还差 {leftSets} 组做完这个动作。
`);
  add('restNormal', 'progress', `
{lift}这组，妥妥记上了。
数到哪儿了？第 {done} 组，我替你接上了。
这组也算上，咱有 {done} 组了。
{lift}的进度条又挪了一格。
刚那组入账，账面上 {done} 组。
组数不用掰手指，{done}/{sets} 组啦。
{lift}又划掉一组，歇会儿呗。
第 {done} 组打个勾，给发呆腾个空。
问就是 {done} 组，刚那组没漏。
{lift}今天这页，写到第 {done} 组了。
`, 'buddy');
  add('restNormal', 'next', `
下一个登场的，还是{lift}这位老熟人。
第 {nextSet} 组先排着队，咱歇咱的。
{lift}还得见几面，中间先散个会。
待会儿接第 {nextSet} 组，别从头数啊。
下组练啥？巧了，还是{lift}。
第 {nextSet} 组先晾一会儿，不碍事。
{lift}还没演完，先插播一段休息。
预告一下，第 {nextSet} 组是 {target}。
第 {nextSet} 组在候场，你才是定开场的。
{lift}稍后继续，这会儿咱算中场。
`, 'buddy');
  add('restNormal', 'remaining', `
报个数，还剩 {leftSets} 组，没算刚那组。
{lift}还有 {leftSets} 组，先不跟它打照面。
剩下 {leftSets} 组，咱分开聊。
你要问还有几组，我这儿写着 {leftSets} 组。
还有 {leftSets} 组，咱先跟水杯碰个面。
{lift}还剩 {leftSets} 组，没到告别环节。
再做几组来着？{leftSets} 组，给你算好了。
后面那 {leftSets} 组，先让它们坐会儿。
{lift}还有 {leftSets} 组戏份，慢慢演。
剩下 {leftSets} 组，先别一股脑儿惦记。
`, 'buddy');
  add('restNormal', 'target', `
小抄给你递上：下组 {target}。
{lift}下一组点的单是 {target}。
下组多少来着？我瞄了一眼，{target}。
休息归休息，下组 {target} 我给你记着。
下组计划 {target}，回头咱按实际的算。
第 {nextSet} 组的小纸条上写着 {target}。
先剧透一句，下一组目标 {target}。
下组目标是 {target}，不用背，回来再看。
{lift}下组菜单：{target}，开练时间自选。
下组 {target}，这会儿的目标是歇会儿。
`, 'buddy');
  add('restNormal', 'break', `
第 {done} 组完事，水杯在哪儿呢？
{lift}先靠边站，休息时间到了。
下组排第 {nextSet}，咱先歇个正经的。
{lift}先往后排，歇脚这事儿优先。
刚记完第 {done} 组，发会儿呆也挺好。
{lift}先按暂停，歌倒是可以接着听。
第 {nextSet} 组之前，咱有个喝水的空儿。
{lift}歇个场，给耳机里那首歌点时间。
第 {done} 组收工，换休息上班。
还有 {leftSets} 组，先给自己放个小假。
第 {nextSet} 组又不赶车，歇够再走。
{lift}暂时不叫号，你慢慢来。
还有 {leftSets} 组，咱不跟秒针比速度。
第 {nextSet} 组的开场锣，你说敲再敲。
{lift}就在这儿，又不会自己跑掉。
先歇着，第 {nextSet} 组不算你迟到。
{lift}下组啥时候开？听你的。
后面 {leftSets} 组没约具体几点，别赶。
第 {nextSet} 组是下一站，咱不赶末班车。
{lift}这会儿放个慢镜头，缓一缓。
第 {done} 组和下组之间，夹个茶歇。
{lift}还在节目单上，先歇一段。
第 {nextSet} 组之前，允许脑袋空空。
{lift}先别想了，看看水杯还剩多少。
这组记完，{lift}进入闲聊时间。
{done} 组记好，咱给秒针留点独处时间。
`, 'buddy');
  add('restNormal', 'company', `
你歇着，我值班。{lift}已记 {done} 组。
数数这活儿归我，第 {done} 组记好了。
{lift}这组我收了，不收手续费。
你跟水杯聊，我看着第 {nextSet} 组。
我这记性今天用来记组数了，{done} 组。
忘了做到哪儿就问我，{done}/{sets} 组。
{lift}还没完，咱俩都先歇口气。
第 {nextSet} 组等你点头，我不替你喊开始。
还剩 {leftSets} 组，算术题我替你做了。
{lift}的账我来管，你负责挑首歌。
`, 'buddy');
  add('restNormal', 'log', `
第 {done} 组，记在小本本上了。
{lift}这组入账，没给你凑整。
刚才那组{lift}，记在本上比记在脑子里省事。
{done} 组白纸黑字，不靠脑子硬记。
第 {done} 组有据可查，放心歇。
{lift}这组记好了，省得回头猜。
组数对个账：已记 {done} 组，还剩 {leftSets} 组。
这笔是第 {done} 组，下笔歇完再说。
{lift}这页又多一行，字我替你写了。
你做一组我记一组，刚到第 {done} 组。
`, 'buddy');
  add('restNormal', 'progress', `
{lift}列车停靠第 {done} 组站，本站可歇脚。
咔嚓，第 {done} 组的票根收好了。
{lift}进度盖章：{done}/{sets} 组。印泥未干。
第 {done} 组已装订，书签夹在下一页。
来自铁馆的明信片：{lift}又做完一组。
第 {done} 组落袋，口袋里传来一声叮。
`, 'egg');
  add('restNormal', 'next', `
下集预告：{lift}原班人马回归。
第 {nextSet} 组正在幕布后面偷看。
广播找人：第 {nextSet} 组，请到休息区等候。
{lift}续集已排片，开场时间由你选。
第 {nextSet} 组寄来一张便签：我不急。
`, 'egg');
  add('restNormal', 'remaining', `
{leftSets} 组在门外排队，队形相当整齐。
{lift}还有 {leftSets} 组库存，按组取用。
剩下 {leftSets} 组，躲在日程表里没出声。
{lift}连载中，后面还有 {leftSets} 组。
本段路书：{lift}还有 {leftSets} 站，每站一组。
`, 'egg');
  add('restNormal', 'target', `
铁馆电台为您播报：下组目标 {target}。
纸飞机落地，展开写着：下组 {target}。
第 {nextSet} 组的信封里，装着目标 {target}。
本店今日小黑板：{lift}下组 {target}。
`, 'egg');
  add('restNormal', 'break', `
第 {done} 组结束，水杯申请单独见你。
{lift}幕间休息，前排观众请坐稳。
第 {nextSet} 组前，发呆频道免费开放。
{lift}按下暂停，背景音乐获得独奏机会。
第 {done} 组谢幕，休息时间悄悄溜上台。
`, 'egg');
  add('restNormal', 'log', `
第 {done} 组已收入《铁馆小事记》。
{lift}这组刚签收，收件人是训练日记。
第 {done} 组的回执：已收到，免回信。
{lift}记录员小熊在第 {done} 组旁画了个勾。
咚，第 {done} 组投进了记录箱。
`, 'egg');
  add('restNormal', 'company', `
第 {nextSet} 组来敲门，我说你在休假。
{lift}暂停营业，店主正在喝水或发呆。
组间天气：第 {done} 组过后，局部有闲。
{lift}还有 {leftSets} 组，数数的小羊先下班了。
`, 'egg');
  add('restNormal', 'progress', `
歇会儿，{lift}刚练完计划里的第 {done} 组。
这段休息前，{lift}已经做了 {done} 组。
{lift}进度报给你：做完 {done} 组，还剩 {leftSets} 组。
歇会儿吧，计划的 {sets} 组已经练了 {done} 组。
刚才那组是第几组？{lift}第 {done} 组。
{lift}这次先记到 {done}/{sets}，待会儿接着练。
第 {done} 组刚结束，{lift}还有 {leftSets} 组在计划里。
`);
  add('restNormal', 'break', `
现在是{lift}第 {done} 组后的休息时间。
两组{lift}之间，给自己留个间歇。
先歇着，{lift}第 {nextSet} 组等这段休息过后再练。
第 {done} 组练完了，下一组{lift}不用急着接。
趁着休息对一下进度：{lift}，{done}/{sets} 组。
组间先缓一缓，待会儿{lift}的目标是 {target}。
{lift}练过 {done} 组了，这会儿就安心歇着吧。
`);
  add('restNormal', 'next', `
歇完接哪组？{lift}的第 {nextSet} 组。
这段间歇过后，{lift}就练到第 {nextSet} 组了。
刚练的是{lift}，休息后还是这个动作。
下组排在第 {nextSet}，做完再记到{lift}里。
{lift}第 {done} 组和第 {nextSet} 组之间，咱们歇会儿。
等会儿从第 {nextSet} 组练起，这项一共 {sets} 组。
想看休息后的安排？接着做{lift}，目标 {target}。
`);
  add('restNormal', 'remaining', `
这段休息之后，{lift}还有 {leftSets} 组要练。
{lift}还要做 {leftSets} 组，下一组也算在里面。
余下的 {leftSets} 组里，咱们先看第 {nextSet} 组。
算到第 {done} 组为止，{lift}还差 {leftSets} 组。
{lift}剩多少？歇好再练 {leftSets} 组。
还有 {leftSets} 组才练完{lift}，先歇一阵吧。
{lift}计划里的 {sets} 组，还留了 {leftSets} 组在后面。
`);
  add('restNormal', 'target', `
组间给你报个目标：{lift}下组 {target}。
暂时不用记次数，第 {nextSet} 组先看目标 {target}。
{lift}下一组做多少？休息后按 {target} 准备。
这次歇完，轮到第 {nextSet} 组，计划是 {target}。
待会儿的 {target}，是{lift}下一组的目标。
{lift}第 {done} 组已记，下组计划做 {target}。
你歇着，我来报下组目标：{target}。
`);
  add('restNormalBeforeLast', 'next', `
下一组是{lift}的最后一组。
休息过后，{lift}就到收尾这组了。
第 {nextSet} 组做完，这个动作就结束了。
接下来是{lift}第 {sets} 组，也是最后一组。
{lift}还要做一组，歇好再收尾。
下组做完，{lift}的组数就齐了。
这是{lift}最后一段组间休息。
等会儿做第 {nextSet} 组，给这个动作收尾。
接下来只剩{lift}的收尾组。
{lift}的最后一组，等你准备好了再做。
`);
  add('restNormalBeforeLast', 'progress', `
{lift}已记 {done} 组，还差一组。
{done}/{sets} 组，下一组完成这个动作。
刚记下的是{lift}倒数第二组。
第 {done} 组已完成，这个动作还剩一组。
{lift}这组记好，就剩最后一组了。
{sets} 组的安排，只剩一组没做。
{lift}已做到倒数第二组，先休息。
记到第 {done} 组了，下组是这个动作的末组。
再做一组，{lift}就满 {sets} 组了。
{lift}进度 {done}/{sets}，歇会儿再收尾。
`);
  add('restNormalBeforeLast', 'remaining', `
{lift}还剩一组，不急。
这个动作还剩 {leftSets} 组，留到休息后做。
离做完{lift}还有一组。
剩下的这一组，排在第 {nextSet}。
{lift}的 {sets} 组里，只剩末组了。
第 {nextSet} 组是这个动作剩下的唯一一组。
{lift}再做一组就可以告一段落。
还差哪一组？{lift}第 {nextSet} 组。
剩下这一组做完，刚好是 {sets} 组。
这个动作还剩一组，计划做 {target}。
`);
  add('restNormalBeforeLast', 'target', `
{lift}最后一组的目标是 {target}。
收尾这组计划做 {target}，先歇会儿。
下组 {target}，做完就结束{lift}。
第 {nextSet} 组是末组，目标 {target}。
{lift}还有一组，目标看这里：{target}。
这个动作的末组，按计划是 {target}。
最后一组做多少？{lift}计划 {target}。
下组给这个动作收尾，目标 {target}。
休息后还剩一组，参考目标 {target}。
{lift}这组收尾，{target} 是参考目标。
末组目标先放这儿：{target}，不着急。
已记 {done} 组，余下一组计划 {target}。
这个动作最后一组，先看一眼目标 {target}。
{target} 是末组目标，做完按实际记。
歇好再做最后一组{lift}，目标 {target}。
收尾前的小提示：下一组目标 {target}。
{lift}最后一组，计划里写的是 {target}。
这个动作下组就结束，计划做 {target}。
第 {sets} 组收尾，计划做 {target}。
收尾这组要做多少？目标是 {target}。
`);
  add('restNormalBeforeLast', 'break', `
先歇一歇，再给{lift}收尾。
{lift}还剩一组，休息时间照常留。
这是第 {nextSet} 组前的休息，歇够再收尾。
末组之前，{lift}先暂停一会儿。
刚做完第 {done} 组，缓一缓再做末组。
{lift}等会儿收尾，这会儿可以喝口水。
做最后一组{lift}之前，给自己一点时间。
第 {nextSet} 组就到末组了，想多歇会儿也行。
{lift}快结束了，这段休息不必缩短。
还差一组做完{lift}，现在先放松一会儿。
{lift}还差这一组，照自己的节奏来。
第 {nextSet} 组收尾，不用卡着时间开始。
{lift}的最后一组也可以慢慢准备。
末组计划 {target}，等歇够了再做。
这个动作剩 {leftSets} 组，不用急着做完。
想再缓一会儿，{lift}末组可以等。
计时只是参考，歇好再做最后一组{lift}。
第 {done} 组之后，留足时间再给动作收尾。
先休息，再按计划做{lift}的最后一组。
余下这组{lift}，你准备好了再开始。
`);
  add('restNormalBeforeLast', 'company', `
{lift}剩下这组，我陪你慢慢来。
我帮你数着，{lift}还有一组。
第 {done} 组我记好了，咱们歇会儿再收尾。
给你留个提醒：下组是{lift}末组。
你先休息，末组目标我记着：{target}。
{lift}的组数对过了，还剩一组。
等你歇好了，咱们做完这组{lift}。
下一组排第 {nextSet}，正好给这个动作收尾。
还有几组？{lift}只剩最后一组。
{lift}最后这组，你来定什么时候开始。
`);
  add('restNormalBeforeLast', 'log', `
{lift}的记录只差最后一组了。
这组已记，下次记的就是{lift}末组。
第 {done} 组收好了，最后一组做完再记。
{lift}还空着一组，歇好了再做。
已记 {done}/{sets} 组，末组照实际完成的填。
{lift}下一笔记录，就到第 {sets} 组了。
前面 {done} 组都记好了，还剩收尾这一组。
记录到{lift}倒数第二组，先停一停。
下组记完，{lift}的 {sets} 组就都记全了。
末组目标 {target}，记录时填实际次数就好。
`);
  add('restNormalBeforeLast', 'next', `
{lift}还剩一组，等会儿跟它道个别。
再来一组，{lift}这页就能翻过去了。
下一位，{lift}的压轴选手，第 {nextSet} 组。
{lift}还得见一面，见完就算齐活。
等会儿第 {nextSet} 组，给这个动作画个句号。
{lift}就剩个尾巴，歇好了再收。
这回数得清，{lift}还有一组。
{lift}只排到第 {nextSet} 组，下一组齐活。
{lift}的收尾戏，咱歇完再开场。
先歇会儿，{lift}还有最后一次出场。
`, 'buddy');
  add('restNormalBeforeLast', 'progress', `
小账一算，{done} 组入账，还差一组。
{lift}的进度条，就差最后一格。
第 {done} 组打勾，下一勾就能收好这一页。
{lift}这边只差一组就凑齐 {sets} 组了。
数到 {done} 了，这个动作再数一组就行。
{lift}倒数第二组，已在小本本上就位。
刚那组一记，{lift}只剩一个空格啦。
{done}/{sets} 组，这个动作快翻篇了。
{lift}还差一笔，先把笔搁下。
这组算上，离 {sets} 组就差一组啦。
`, 'buddy');
  add('restNormalBeforeLast', 'target', `
{lift}的收尾菜单：{target}，稍后上桌。
末组小抄到了：{target}，看完不用背。
最后一组做多少来着？计划上是 {target}。
{lift}下组目标 {target}，做完咱就翻篇。
压轴这组写着 {target}，歇会儿再碰面。
这个动作就剩一组，报个目标：{target}。
第 {nextSet} 组收尾，{target} 是计划，不是欠条。
末组预告：{lift}，{target}，开场待定。
{target}，这是收尾组给你留的纸条。
下组给{lift}收尾，目标我替你看了：{target}。
`, 'buddy');
  add('restNormalBeforeLast', 'break', `
{lift}还剩一组，水还是可以慢慢喝。
末组先等等，第 {done} 组刚下班呢。
{lift}快收尾了，休息可没打折。
还差一组{lift}，不差这点休息时间。
第 {nextSet} 组压轴，压轴的都得等一等。
{lift}的最后一组，先让它听会儿歌。
还剩 {leftSets} 组，正好腾出空来发个呆。
{lift}只差一组，咱又不赶着交卷。
想喝口水？{lift}的末组没意见。
最后一组{lift}在候场，咱俩先坐会儿。
`, 'buddy');
  add('restNormalBeforeLast', 'company', `
我来报幕：下组是{lift}的收尾组。
你歇会儿，我替你看着{lift}最后这组。
{lift}只剩一组，这回我不用掰手指了。
第 {done} 组给你记上了，剩一组咱慢慢来。
下组做完{lift}，咱俩就不用数它了。
{lift}再做一组，我就给这页打个大勾。
谁来定末组几点开？练{lift}的你。
核对完毕，{lift}的确就剩一组。
咱把第 {nextSet} 组留到歇够了再收尾。
{lift}这章只剩一行，我给你留着。
`, 'buddy');
  add('restNormalBeforeLast', 'next', `
{lift}最终回，播出时间听你的。
第 {nextSet} 组带着句号，站在这个动作末尾。
{lift}的小剧场只剩最后一幕。
下站是{lift}终点站，发车时间未定。
{lift}还有一组彩蛋，片尾字幕稍等。
`, 'egg');
  add('restNormalBeforeLast', 'progress', `
{lift}的最后一块拼图，藏在第 {nextSet} 组。
第 {done} 枚章盖好，集齐还差一组。
{lift}的书签已经夹到倒数第二页。
本期{lift}连载还剩一话，歇会儿再读。
{lift}还剩一组，正独自坐在等候席。
`, 'egg');
  add('restNormalBeforeLast', 'target', `
铁馆晚报头条：{lift}末组目标 {target}。
收尾组发来电报：目标 {target}，不急复。
第 {nextSet} 组的谢幕单上写着 {target}。
{lift}末组的邀请函：目标 {target}，时间自选。
末组盲盒开出一张目标卡：{target}。
`, 'egg');
  add('restNormalBeforeLast', 'break', `
{lift}的句号正在休息室里打盹。
第 {nextSet} 组要压轴，水杯先上台串场。
数组数的小熊举牌：{lift}还剩一组。
{lift}末组门口挂了块牌子：稍后见。
{lift}还剩一组，幕间曲由你点播。
`, 'egg');
  add('restNormalBeforeLast', 'progress', `
{lift}已记 {done} 组，歇过这一段就到末组了。
第 {done} 组刚练完，休息后给{lift}收尾。
前 {done} 组都练过了，{lift}只差末组没做。
{lift}倒数第二组已记，现在是组间休息。
算上刚才那组，离练满 {sets} 组只差一组。
{lift}这次做了 {done} 组，歇好再接最后一组。
还要练几组{lift}？前 {done} 组已记，再来一组。
{lift}进度到 {done}/{sets} 了，休息后还剩一组。
`);
  add('restNormalBeforeLast', 'break', `
{lift}末组前的这段时间，留给你休息。
就剩第 {nextSet} 组了，这项收尾前照常歇会儿。
现在歇一会儿，待会儿就是{lift}的最后一组。
{lift}还留了一组，歇到想继续再收尾。
倒数第二组和末组之间，{lift}先停一停。
第 {done} 组之后这段休息，正好在{lift}末组前。
最后一组{lift}不用赶着做，先歇够吧。
{lift}剩下的一组，等你休息过后再接上。
`);
  add('restNormalBeforeLast', 'next', `
休息后接哪组？{lift}末组，也就是第 {nextSet} 组。
这段间歇过去，就轮到{lift}最后一组。
{lift}接下来练第 {nextSet} 组，练完这项就收尾了。
待会儿还是{lift}，再练一组就够 {sets} 组了。
歇好接着做{lift}，剩的就是收尾这一组。
这项还要练到第 {sets} 组，也就是下一组。
下组练完再记，{lift}的组数就齐了。
{lift}只剩一组要做，等会儿从第 {nextSet} 组接上。
`);
  add('restNormalBeforeLast', 'target', `
先歇会儿，{lift}下组收尾，目标定在 {target}。
末组前对一下计划：{lift}第 {nextSet} 组，{target}。
这段休息后还有一组{lift}，计划做 {target}。
{lift}末组的次数先参考 {target}，做完再记。
第 {done} 组练完了，收尾那组的目标是 {target}。
还差一组就练完{lift}，下组看 {target}。
休息后怎么收尾？这项第 {nextSet} 组计划 {target}。
{target} 是{lift}最后一组的安排，歇好再练。
`);
  add('restNormalBeforeAmrap', 'log', `
第 {nextSet} 组尽力就好，次数照实填。
下组目标 {target}，记录看实际完成次数。
{lift}尽力组做完，记下实际次数就好。
休息后是尽力组，第 {nextSet} 组按实数记。
下组计划 {target}，做完记你自己的次数。
{lift}下一组，停在哪次就记到哪次。
第 {nextSet} 组是尽力组，记下做完的次数。
{target} 是目标，尽力组的记录按实际来。
下组做多少，{lift}这一栏就填多少。
第 {done} 组记好了，下一组尽力后照实记。
{lift}尽力组不必凑整，次数照实写。
下组目标 {target}，实际次数不同也照实填。
尽力组在第 {nextSet} 组，做完再填次数。
{lift}下组尽力就好，按做完的次数记。
这组已记，{lift}下组记实际完成了几次。
第 {nextSet} 组不必预填，尽力后按实数记。
下组计划 {target}，等做完再填实际次数。
{lift}下组是尽力组，不用照抄目标次数。
做完第 {nextSet} 组，把实际次数记在这儿。
`);
  add('restNormalBeforeAmrap', 'target', `
下组是尽力组，{target} 作参考，照实记。
{lift}下组目标 {target}，次数如实记录。
尽力组目标 {target}，不必凑数，做几次记几次。
下组的 {target} 是计划，做完多少就填多少。
下组计划 {target}，记录里填做完的总次数。
下组写着 {target}，多做的次数也记上。
{lift}尽力组没到目标也照实记。
下组参考 {target}，每次做完的都算上。
{lift}尽力组，和目标有出入也按实际填。
第 {nextSet} 组目标 {target}，记录时看完成数。
先看目标 {target}，尽力组做完再记实数。
下组目标 {target}，不多算也不漏记。
尽力组要填多少？做几次就记几次，目标 {target}。
{target} 是下组提示，停下来时数到几就记几。
计划里的 {target} 不用硬凑，下组照实记。
`);
  add('restNormalBeforeAmrap', 'next', `
接下来是{lift}尽力组，记下你做了几次。
{lift}下组尽力，结束时记住做了几次。
歇好再做第 {nextSet} 组，尽力后如实记。
{lift}轮到尽力组了，做完再填实数。
第 {nextSet} 组按自己的情况来，次数照实记。
第 {done} 组之后是尽力组，记实际次数就行。
下一组{lift}，量力而行，填实际次数。
休息过后做{lift}尽力组，按完成数填。
第 {nextSet} 组做多少现在不用定，结束再记。
下组是{lift}尽力组，记你实际做到的次数。
`);
  add('restNormalBeforeAmrap', 'break', `
{lift}尽力组不用勉强，做到哪儿记到哪儿。
第 {nextSet} 组留有余力也可以，做几次记几次。
下组计划 {target}，不必勉强，实际多少记多少。
{lift}下一组尽力而为，停下时按实数记。
歇够再做{lift}尽力组，做完照实填。
第 {nextSet} 组不必追数字，记下实际次数。
下组目标 {target}，量力就好，记录按实数来。
{lift}下组不必追整数，完成几次就填几次。
第 {nextSet} 组何时结束你来定，次数如实记。
{lift}尽力组，按自己的节奏做，照实记。
`);
  add('restNormalBeforeAmrap', 'company', `
{lift}下组做了几次，回来告诉我就好。
你先歇会儿，第 {nextSet} 组做完咱们记实数。
{lift}尽力组这笔，等你做完按实际记。
下组目标我记着：{target}，你填完成数就好。
第 {done} 组已收好，下组尽力，咱们如实记。
{lift}下一组，我等你回来报实际次数。
第 {nextSet} 组是尽力组，我们只记做完的次数。
下组 {target}，不管做了几次，照实告诉我。
先歇好，{lift}尽力组的次数咱们做完再记。
{lift}尽力组留给你来定，做了几次就记几次。
`);
  add('restNormalBeforeAmrap', 'log', `
{lift}下组尽力，咱有几次写几次。
第 {nextSet} 组不用凑个整十，咱照实填。
下组目标 {target}，交卷时写自己的答案。
{lift}尽力组，每做完一次都算数，记上就好。
第 {nextSet} 组数到哪儿，小本本就写到哪儿。
{lift}下一组尽力，报个实数就齐活。
下组计划 {target}，别抄题，填实际次数。
{lift}尽力组，咱不凑整也不抹零。
第 {nextSet} 组做几次记几次，不用挑吉利数。
{lift}下组的账，做完咱照实算。
`, 'buddy');
  add('restNormalBeforeAmrap', 'target', `
{target} 是下组预告，正片演了几次记几次。
下组 {target}，计划不催人，咱照实记。
{lift}尽力组，目标归目标，记录填实数。
下组计划 {target}，咱照实记，不挑好看的数。
计划写着 {target}，下组账单你按实数开。
下组目标 {target}，记账听你的，做几次写几次。
`, 'buddy');
  add('restNormalBeforeAmrap', 'break', `
{lift}下组尽力，不拼到见底，做几次记几次。
第 {nextSet} 组留点余地也成，次数别漏记。
{lift}尽力组不是考试，咱照实填。
歇好了再聊{lift}尽力组，做完报实数。
`, 'buddy');
  add('restNormalBeforeAmrap', 'company', `
你数次数，我记账，第 {nextSet} 组实报实记。
{lift}下组做多少就报多少，我不加戏。
下组 {target}，我管记计划，你报实际次数。
{lift}尽力组的数字，我不猜，等你照实说。
第 {done} 组收到了，下组尽力，咱报实数。
{lift}下组见，回来带个实际次数就行。
`, 'buddy');
  add('restNormalBeforeAmrap', 'log', `
{lift}尽力组的算盘不抹零，几次记几次。
第 {nextSet} 组的小本子只收实数，不收想象力。
{lift}尽力组点名，每次做完的都来报到。
铁馆邮局等你寄来{lift}尽力组的实际次数。
`, 'egg');
  add('restNormalBeforeAmrap', 'target', `
下组目标 {target} 坐观众席，记分牌写实际次数。
{target} 是预告片，下组做几次就拍板记几次。
`, 'egg');
  add('restNormalBeforeAmrap', 'company', `
记账猫伸出爪子：{lift}尽力组，做几次记几次。
第 {nextSet} 组不设评委，只请你照实报次数。
`, 'egg');
  add('restNormalBeforeAmrap', 'break', `
{lift}尽力组没有加时赛，停在哪次记哪次。
`, 'egg');
  add('restUrgent', 'clock', `
{lift}的休息计时快到了。
还剩几秒，下一组是第 {nextSet} 组。
这段休息快结束了，下组目标 {target}。
{lift}还有几秒休息时间。
第 {done} 组后的休息接近尾声。
计时快到了，{lift}等你歇好再做。
第 {nextSet} 组前的休息还剩几秒。
快到提醒时间了，下组{lift}。
休息倒计时不到一会儿了，已记 {done} 组。
剩下这几秒，先看看下组目标 {target}。
{lift}的组间计时进入最后十秒。
休息计时将结束，接下来是第 {nextSet} 组。
离计时结束还有几秒，{lift}不急。
提醒快到了，下组计划做 {target}。
第 {done} 组已记，这段休息快到点了。
计时快走完了，{lift}还剩 {leftSets} 组。
再过几秒，就到{lift}的休息提醒了。
第 {nextSet} 组之前，计时还有一点。
{lift}的休息时间还剩不到半分钟。
这段计时快结束了，进度 {done}/{sets} 组。
倒计时快归零了，下一组 {target}。
{lift}的休息提醒就要到了，慢慢来。
还有几秒到点，刚记完第 {done} 组。
快到休息结束的时间了，{lift}稍后继续。
第 {nextSet} 组快到了，计时只作参考。
休息计时接近尾声，目标是 {target}。
最后几秒也算休息，{lift}等会儿再做。
{lift}这段间歇，计时还剩几秒。
离提醒还有几秒，后面还有 {leftSets} 组。
倒计时到了尾声，第 {nextSet} 组等你准备好。
{lift}的计时快结束了，想多歇会儿也行。
这段休息还剩一点，下组是{lift}。
计时快到了，先给你报个进度：{done} 组。
休息快到点，下一组排在第 {nextSet}。
{target} 是下组目标，休息还剩几秒。
计时剩下这几秒，{lift}先放一放。
第 {done} 组和下组之间的计时快到了。
{lift}休息倒计时，最后几秒了。
这段计时快到头了，还剩 {leftSets} 组。
提醒之前还有几秒，第 {nextSet} 组不急。
{lift}快到休息提醒时间，先歇完这几秒。
计时即将结束，下组安排是{lift}，{target}。
再歇几秒，第 {nextSet} 组等你。
这一段快计完了，{lift}已做 {done} 组。
休息剩最后几秒，下组计划 {target}。
{lift}的提醒快到了，开始时间你定。
快到点了，你刚做完的是第 {done} 组。
计时快结束，第 {nextSet} 组可以晚点开始。
休息计时还有几秒，{lift}已记 {done}/{sets} 组。
{lift}这次计时快到了，不用赶着开始。
快到提醒的时刻了，{lift}还有 {leftSets} 组。
下组目标 {target}，还可以歇几秒。
距离计时结束不远了，下一组继续{lift}。
第 {nextSet} 组前的倒计时，走到最后几秒了。
{lift}的计时快归零，歇多久由你决定。
计时快停了，刚才那组记在第 {done} 组。
这几秒过后，{lift}的休息计时就结束了。
组间提醒将至，下组参考 {target}。
第 {done} 组后这段休息，还剩一点时间。
快到点了，{lift}可以等你歇够。
`);
  add('restUrgent', 'next', `
下一组接着做{lift}。
歇好后就是第 {nextSet} 组。
{lift}第 {nextSet} 组，准备好再开始。
下一组安排在这里：{lift}，{target}。
等这段休息过去，继续第 {nextSet} 组。
{lift}刚记完一组，下组仍是这个动作。
接下来做什么？{lift}第 {nextSet} 组。
下组是第 {nextSet} 组，一共 {sets} 组。
这段休息之后，轮到{lift}了。
第 {nextSet} 组就在下一步，不着急。
下组提示：继续{lift}，目标 {target}。
喝完水也不迟，下组是第 {nextSet} 组。
等会儿从{lift}第 {nextSet} 组接上。
下组的动作没换，还是{lift}。
记到第 {done} 组，下组从 {nextSet} 数起。
休息快好了，下组继续练{lift}。
第 {nextSet} 组，等你觉得合适再做。
下面这组是{lift}，先给你提个醒。
下一组的安排可以先看一眼：{target}。
{lift}第 {nextSet} 组，等计时结束再说。
下组排第 {nextSet}，计划是 {target}。
{lift}还剩 {leftSets} 组，下组继续。
第 {nextSet} 组前的休息，不用掐着秒结束。
一会儿还是{lift}，先歇完这段。
下一组是{lift}，可以慢慢准备。
轮到第 {nextSet} 组之前，先把时间留给自己。
{lift}接下来这一组，按计划是 {target}。
给你标一下位置：接下来是第 {nextSet} 组。
下组该做{lift}了，歇够了再继续。
等你想继续时，从第 {nextSet} 组开始。
接着是哪一组？{lift}第 {nextSet} 组。
下一组先认个数：第 {nextSet} 组。
{lift}的下一组，等你把这段休息用完。
接下来的一组，目标给你放这儿：{target}。
第 {done} 组之后，下一组仍然是{lift}。
这段倒计时过后，安排的是第 {nextSet} 组。
下组练{lift}，实际开始时间看你。
第 {nextSet} 组排好了，先不急着做。
{lift}下组见，剩下几秒好好歇。
下一组就在这里，{lift}，第 {nextSet}/{sets} 组。
休息过后还有{lift}，目标 {target}。
你准备好时，接回第 {nextSet} 组。
第 {nextSet} 组是下一组，次数看 {target}。
下组的动作是{lift}，计时快到了。
这几秒之后，咱们接着数第 {nextSet} 组。
{lift}接着做，还是等歇一会儿，你来定。
第 {nextSet} 组前，想多休息就多歇会儿。
歇到合适再回到{lift}，下组目标 {target}。
`);
  add('restUrgent', 'target', `
下一组目标 {target}，给你提个醒。
{lift}下组计划：{target}。
第 {nextSet} 组想做多少？目标是 {target}。
下组参考 {target}，准备好再做。
{target}，这是休息后那一组的目标。
{lift}的下一组，计划里写着 {target}。
看一眼下组目标：{target}。
第 {nextSet} 组的计划次数是 {target}。
目标放在这儿，下组 {target}。
这段休息之后，计划做 {target}。
做完 {done} 组了，下一组目标 {target}。
下组给你留的参考是 {target}。
{lift}下组做多少？计划 {target}。
第 {nextSet} 组，先记个目标：{target}。
下一组是 {target} 的安排，不必赶时间。
{target} 是下组计划，次数按实际记录。
接下来这组{lift}，目标看这里：{target}。
休息快结束，顺便看看下组的 {target}。
下组计划做 {target}，先把这几秒歇完。
{lift}还剩 {leftSets} 组，下一组目标 {target}。
下组的次数，可以先参考 {target}。
第 {nextSet} 组计划 {target}，不急着开始。
{target} 是下一组的目标，不用提前填。
这次休息完，{lift}下组参考 {target}。
下组次数想确认一下？目标 {target}。
刚刚那组已记，下一组安排 {target}。
第 {done} 组后，下一组的计划是 {target}。
下组目标先看好：{target}，时间你来定。
{lift}下一组计划 {target}，歇够再说。
还有几秒休息，下一组以 {target} 作参考。
下组的 {target} 是目标，做几次就记几次。
第 {nextSet} 组目标 {target}，可以稍后再做。
这段计时后，接着是 {target} 的目标。
{lift}下组目标 {target}，实际次数你来记。
下组看这一行就好：第 {nextSet} 组，{target}。
还剩 {leftSets} 组，先看下一组的目标 {target}。
等会儿继续时，目标是 {target}。
{lift}下组按计划做 {target}，休息不赶。
歇着也能先看看：下组 {target}。
下一组目标 {target}，做完再记实数。
计划给第 {nextSet} 组定的目标是 {target}。
提醒你一下，下组写的是 {target}。
{target} 是接下来一组的参考次数。
下组 {target}，不必等到开始才看目标。
下组目标 {target}，想多歇会儿也可以。
{lift}这边，下一组计划做 {target}。
休息还剩一点，第 {nextSet} 组目标 {target}。
下组还没开始，{target} 只是计划次数。
给你报一下下组安排：目标 {target}。
下组是{lift}，先按 {target} 作打算。
`);
  add('restUrgent', 'progress', `
{lift}目前完成 {done}/{sets} 组。
刚才那组记好了，现在是 {done} 组。
休息到这里，进度是 {done}/{sets} 组。
{lift}已完成 {done} 组，下一组稍后继续。
第 {done} 组已结束，还剩 {leftSets} 组。
这次{lift}共 {sets} 组，下组是第 {nextSet} 组。
进度提醒：已经做完第 {done} 组。
这组也记上了，{lift}还剩 {leftSets} 组。
{sets} 组当中，刚刚做完第 {done} 组。
{lift}做到了这里，下组排第 {nextSet}。
已记 {done} 组，歇好再往下接。
{lift}的进度在第 {done} 组，没记错。
做到哪儿了？已经完成 {done}/{sets} 组。
第 {done} 组记好，接下来是第 {nextSet} 组。
{lift}计划 {sets} 组，已记下 {done} 组。
现在歇的是第 {done} 组后的这段。
已完成 {done} 组，下一组看 {target}。
{lift}刚做完一组，休息也快到点了。
当前进度 {done}/{sets} 组，不急着往下走。
这段休息前，{lift}刚记到第 {done} 组。
{done} 组已经有记录，剩下 {leftSets} 组待做。
刚做完第 {done} 组，下一组继续这个动作。
{lift}这会儿已记 {done} 组，还有时间歇。
对一下组数：已做 {done} 组，共 {sets} 组。
做完的这组是第 {done} 组，先缓一缓。
{lift}还在进行中，已完成 {done} 组。
前面 {done} 组已记，接着从第 {nextSet} 组算。
第 {done} 组和第 {nextSet} 组之间，计时快到了。
{lift}的 {sets} 组里，下一组排第 {nextSet}。
已记到第 {done} 组，余下的按节奏来。
你刚记完{lift}，下组还是这个动作。
做完这组，进度到了 {done}/{sets}。
{lift}现在还差 {leftSets} 组做完。
已完成的组数是 {done}，下组不用重数。
进度先留在第 {done} 组，歇好再接上。
{lift}刚记好第 {done} 组，下组目标 {target}。
共 {sets} 组，接下来轮到第 {nextSet} 组。
第 {done} 组已做完，休息时间可以自己定。
{lift}做到第 {done} 组了，慢慢准备就好。
{done}/{sets} 组，给你留个进度提醒。
`);
  add('restUrgent', 'remaining', `
{lift}还剩 {leftSets} 组，准备好再继续。
把下组算在内，还剩 {leftSets} 组。
还要做 {leftSets} 组，先不急着开始。
剩下 {leftSets} 组，从第 {nextSet} 组接上。
{lift}的余下组数是 {leftSets} 组。
这段休息后，这个动作还有 {leftSets} 组。
共 {sets} 组，做完刚才那组还剩 {leftSets} 组。
{lift}还剩多少？还有 {leftSets} 组。
余下 {leftSets} 组，先看下组怎么安排。
还有 {leftSets} 组，下组计划做 {target}。
第 {done} 组记下后，这个动作还剩 {leftSets} 组。
{lift}余下的 {leftSets} 组，按自己的步调来。
后面还排了 {leftSets} 组，下一组是第 {nextSet} 组。
剩下的 {leftSets} 组，等歇好了再做。
{lift}还有 {leftSets} 组，计时结束也不用赶。
做完 {done} 组了，余下 {leftSets} 组慢慢来。
离这个动作结束还有 {leftSets} 组。
剩下 {leftSets} 组待做，眼下还有几秒休息。
{lift}在计划里还有 {leftSets} 组没做。
给你算好组数了，还剩 {leftSets} 组。
接着做{lift}，剩下 {leftSets} 组不着急。
还剩 {leftSets} 组，等你准备好再开始计数。
后面是 {leftSets} 组{lift}，稍后继续。
还有 {leftSets} 组，先把余下的休息时间用完。
已记 {done} 组，{lift}还有 {leftSets} 组。
下组算在剩下的 {leftSets} 组里。
余下 {leftSets} 组，想多歇几秒也行。
从第 {nextSet} 组开始，还剩 {leftSets} 组。
{lift}这边，做完余下 {leftSets} 组就结束了。
还有 {leftSets} 组，休息时间按需要留。
`);
  add('restUrgent', 'break', `
{lift}不必卡着倒计时开始。
第 {nextSet} 组什么时候做，听你的。
到点了也可以歇会儿，下组 {target}。
计时给你作参考，{lift}按自己的节奏来。
第 {done} 组后想再歇会儿，也没关系。
{lift}的计时快到了，不等于现在就得做。
第 {nextSet} 组可以等，先看看自己歇好了没。
想多留点时间，{lift}就稍后再继续。
下组计划 {target}，休息不用掐秒。
{lift}准备好了再接着做，时间你定。
不用跟着秒数走，下组是第 {nextSet} 组。
还有 {leftSets} 组，计时到了也能再缓缓。
{lift}下组几点开始，按你需要来。
歇过这几秒，再决定要不要做第 {nextSet} 组。
下组目标 {target}，不用赶着接上。
{lift}可以稍等，准备好再回去做。
第 {nextSet} 组前，还想休息就继续歇。
{lift}这一段计时，给你作个时间参考。
计时归零后，第 {nextSet} 组也不用马上开始。
歇多久看你，下组计划是 {target}。
第 {done} 组已记，下一组照自己的节奏来。
{lift}不用赶在提醒时开始。
现在还在休息，第 {nextSet} 组慢慢准备。
{lift}下组开始前，你可以多留一点空当。
倒计时只是提醒，后面那 {leftSets} 组不急。
第 {nextSet} 组不设开场时间，歇够就好。
下组目标是 {target}，准备时间自己把握。
等你觉得歇够，{lift}再往下做。
先感受一下歇好了没，再接第 {nextSet} 组。
{lift}的休息时间，想留长一点也可以。
还有几秒，{lift}不用提前开始。
第 {nextSet} 组的节奏由你定，计时快到了。
休息结束的提醒，不是{lift}的开始口令。
想再歇一会儿？下组 {target}，不用赶。
{lift}按你习惯的节奏继续就好。
第 {nextSet} 组可以缓一缓再接上。
这一段快到点了，{lift}不赶时间。
先留足组间休息，再回到第 {nextSet} 组。
{lift}的下一组，你说准备好了再开始。
计时过了也没关系，歇好再做{lift}。
{lift}还在休息，剩几秒慢慢歇。
第 {nextSet} 组前，想喝水还可以喝一口。
{lift}一会儿继续，先歇到计时结束。
再给自己几秒钟，下组目标 {target}。
第 {done} 组刚过，想缓一缓就再歇会儿。
这几秒还是你的休息时间，下组{lift}。
余下的休息不用省，第 {nextSet} 组稍后再做。
{lift}的下一组前，还有一点空闲。
还有 {leftSets} 组，趁现在歇口气。
休息还没结束，下组 {target}，慢慢来。
{lift}这组间歇，还够你缓几秒。
先休息到位，再接第 {nextSet} 组。
{lift}先停在这儿，剩下几秒留给自己。
这段休息还有一点，第 {done} 组已经记好。
下组是{lift}，这会儿可以再歇口气。
第 {nextSet} 组开始前，水可以慢慢喝。
快到点也不用省这几秒，{lift}稍后继续。
还可以再歇一会儿，{lift}剩 {leftSets} 组。
下组计划 {target}，先顾好这段休息。
{lift}这段休息，按你需要的时长来。
先把这几秒留作休息，再考虑第 {nextSet} 组。
{lift}快到点了，想喝水就先喝点。
休息还有几秒，{done} 组的进度已记好。
第 {nextSet} 组之前，给自己留个准备的空当。
下组目标 {target}，现在还可以放空几秒。
{lift}等会儿再接上，这段时间先歇着。
几秒后计时结束，第 {nextSet} 组前可以再缓缓。
{lift}先不着急，歇完再看下组安排。
第 {done} 组之后的休息，想延长一点也行。
{lift}组间还有几秒，歇好了再见。
`);
  add('restUrgent', 'company', `
{lift}还有几秒休息，我陪你等。
组数不用心算，我记到第 {done} 组了。
下一组是第 {nextSet} 组，我给你留个提醒。
你先歇着，下组的 {target} 我记着。
等你准备好，我们接着记{lift}。
给你报个数，{lift}还有 {leftSets} 组。
我们先歇完这几秒，下组继续{lift}。
第 {done} 组我记好了，可以慢慢准备。
咱们下组接着做{lift}，不赶。
下组目标帮你放在这儿了：{target}。
第 {nextSet} 组等你，我先帮你看着时间。
怕忘了组数？刚才是第 {done} 组。
{lift}的组数我数着，你照自己的节奏走。
你来定什么时候继续，下一组是第 {nextSet} 组。
下组做多少来着？计划上是 {target}。
{lift}的进度我给你记好了，{done}/{sets} 组。
提前说一声，接下来还是{lift}。
咱们刚记到第 {done} 组，休息还剩几秒。
{lift}这组收好了，下一组做完我再记。
你不用记着倒计时，{lift}快到点了。
还有 {leftSets} 组，接下来我继续帮你数。
再陪你歇一会儿，下一组目标 {target}。
给你留个位置：下组从第 {nextSet} 组接起。
我们到第 {done} 组了，等你歇好再往下走。
{lift}下组排第 {nextSet}，先告诉你一声。
想核对下组目标的话，这里是 {target}。
还有几秒，咱们慢慢等第 {nextSet} 组。
你先准备，{lift}做到哪儿我帮你记着。
记得上组做完了吗？第 {done} 组已经记好了。
{lift}计时快到了，我在这儿等你回来。
`);
  add('restUrgent', 'log', `
第 {done} 组的记录已经在这儿了。
{lift}上组已记，下一组做完再填。
这次记的是第 {done} 组，组数接得上。
记录到 {done}/{sets} 组，休息快到点了。
{lift}的下一笔记录是第 {nextSet} 组。
刚才那组有记录，{lift}可以接着做。
第 {done} 组只需记一次，已经记好了。
下组计划 {target}，记录时填实际次数。
{lift}已记 {done} 组，刚刚那组也在里面。
接下来记第 {nextSet} 组，做完再回来。
刚才那组已算进{lift}的进度里。
记录里有 {done} 组，余下 {leftSets} 组等你。
第 {done} 组这笔收好了，不必再记。
{lift}下组目标 {target}，照实际完成的填。
这组已经记在第 {done} 组的位置了。
等第 {nextSet} 组做完，再记下这一组的次数。
{lift}记录停在第 {done} 组，下组接着记。
想对一下记录？刚做完的是{lift}第 {done} 组。
已记的 {done} 组里，包含刚结束的这组。
下次记组数，就从第 {nextSet} 组接着往下。
{lift}有 {done} 组记录了，下组不必提前填。
上组记录已收好，下组参考 {target}。
第 {done} 组记完了，剩下几秒安心歇。
{lift}上组没漏记，接下来第 {nextSet} 组。
现在已记 {done} 组，下一组按实际次数来。
{lift}刚刚这笔已记，等歇好再继续。
下组先看目标 {target}，做完再填记录。
计时快到，{lift}的记录已更新到第 {done} 组。
第 {nextSet} 组还没记，等你做完再填。
这段休息前的{lift}，已经记下来了。
`);
  add('restUrgent', 'clock', `
{lift}进入组间休息的最后十秒，下组 {target}。
再过几秒就提醒你，接的是第 {nextSet} 组。
计时快到零了，{lift}已记到第 {done} 组。
第 {nextSet} 组前这段间隔，表上只剩几秒了。
快到点了，给你看下组安排：{lift}，{target}。
`);
  add('restUrgent', 'next', `
第 {done} 组刚记过，待会儿接的是{lift}。
下一组不换动作，{lift}的目标是 {target}。
想先看组号？等会儿轮到第 {nextSet} 组。
歇完接{lift}，这次在第 {nextSet} 组记数。
眼下先看第 {nextSet} 组，整项共 {sets} 组。
`);
  add('restUrgent', 'target', `
倒数时先看个数：第 {nextSet} 组计划 {target}。
{lift}的次数不用往前翻，下组是 {target}。
第 {done} 组已经过去了，接下来以 {target} 为目标。
等会儿做多少不用猜，课表上是 {target}。
趁计时还没归零，报个下组计划：{lift} {target}。
`);
  add('restUrgent', 'progress', `
算上刚才那组，{lift}已记 {done}/{sets} 组。
趁还在倒数，对一下进度：第 {done} 组已记。
{sets} 组是总数，刚才那组排第 {done}。
到这次休息为止，{lift}有 {done} 组记录。
现在是组间，前面记了 {done} 组，后面还排了 {leftSets} 组。
`);
  add('restUrgent', 'remaining', `
余下 {leftSets} 组怎么接？歇完从第 {nextSet} 组起。
{lift}还有 {leftSets} 组未记，计时快结束了。
前 {done} 组都算上了，还差 {leftSets} 组记完。
下组计划 {target}，这项连下组在内还剩 {leftSets} 组。
离记满 {sets} 组还差 {leftSets} 组，歇好了再接。
`);
  add('restUrgent', 'break', `
不必一到零就做{lift}，给自己留点余地。
第 {nextSet} 组想晚点练？不用追着倒数走。
下组看 {target}，剩下这几秒也留给休息吧。
{lift}还有 {leftSets} 组，休息可以比计时长。
等提醒到了，再决定何时开始第 {nextSet} 组。
`);
  add('restUrgent', 'log', `
刚才点亮的是第 {done} 组，下一笔还记{lift}。
下组计划 {target}，练完再填具体做了几次。
等第 {nextSet} 组练完再点亮，不用到点就记。
第 {done} 组有记录了，{lift}这笔不用补。
再记时看准组号：第 {nextSet} 组，目标 {target}。
`);
  add('restUrgent', 'company', `
趁还有几秒，跟你对一下：{lift}，第 {nextSet} 组。
{lift}我数到 {done} 组了，你安心歇到点。
我帮你看了课表，接下来这组是 {target}。
我们还有 {leftSets} 组{lift}要记，先歇完这几秒。
时间我来报，接不接第 {nextSet} 组你来定。
`);
  add('restUrgent', 'clock', `
快数到零了，{lift}下组排第 {nextSet}。
休息提醒前，先看一眼还差几组：{leftSets} 组。
第 {done} 组已点亮，这段倒数也只剩几秒。
先歇过最后几秒，再看{lift}下组的 {target}。
这一轮计时快完了，下一笔记第 {nextSet} 组。
`);
  add('restUrgent', 'target', `
上组的次数已记，{target} 是下一组的计划。
接下来练{lift}，先对一下课表上的 {target}。
先对准第 {nextSet} 组，再看它的目标：{target}。
已记 {done}/{sets} 组，眼前的目标是 {target}。
{lift}还没换项，下组给你排的是 {target}。
`);
  add('restUrgent', 'next', `
歇完往哪儿接？第 {nextSet} 组，计划 {target}。
倒计时后接原来的动作，{lift}还剩 {leftSets} 组。
上一组是第 {done} 组，歇够了接第 {nextSet} 组。
一会儿再练{lift}时，认准第 {nextSet} 组就行。
准备接下组的话，先看动作名：{lift}。
`);
  add('restUrgent', 'progress', `
{lift}已经点亮 {done} 组，下一组等会儿再记。
刚记下第 {done} 组，给你报个下组目标：{target}。
这项的 {sets} 组里，前 {done} 组都记过了。
{lift}练到哪了？刚结束第 {done} 组，正歇着。
这一项练了多少？已记 {done} 组，计划共 {sets} 组。
`);
  add('restUrgent', 'remaining', `
这次提醒之后，{lift}还有 {leftSets} 组的安排。
还有 {leftSets} 组没点亮，休息到点也可以等等。
第 {nextSet} 组也算上，{lift}往下还有 {leftSets} 组。
再记 {leftSets} 组就能记齐{lift}了，这几秒不急。
往下还有 {leftSets} 组要记，先给你报下一组的 {target}。
`);
  add('restUrgent', 'log', `
上组已经点过了，{lift}接下来记第 {nextSet} 组。
第 {nextSet} 组练完，按这组做的次数记就好。
快到点了，先对一下刚记的组号：第 {done} 组。
{lift}已填 {done} 组，练完下组再添记录。
{target} 不用先填进去，下一组做过再记。
`);
  add('restUrgent', 'break', `
{lift}下组目标 {target}，不用一边倒数一边赶。
这几秒歇完还想再等？第 {nextSet} 组不催你。
到点只提醒时间，{lift}什么时候接上都行。
先让这段倒计时走完，{leftSets} 组慢慢记。
第 {done} 组之后歇多久，不用只看表上的数。
`);
  add('homeReturn', 'next', `
回来啦，{lift}接第 {nextSet} 组。
下一个要记的是{lift}第 {nextSet} 组。
从第 {nextSet} 组继续练{lift}吧。
刚才练到哪儿了？{lift}该做第 {nextSet} 组了。
接下来轮到第 {nextSet} 组，动作是{lift}。
{lift}第 {nextSet} 组，准备好了就开始。
接着练的话，从{lift}第 {nextSet} 组起。
{lift}练到这儿了，下组目标 {target}。
记着呢，下一组是第 {nextSet} 组。
这一段接着做{lift}，从第 {nextSet} 组开始。
{lift}往下练，就到第 {nextSet} 组了。
找到刚才的位置了，{lift}第 {nextSet} 组。
第 {nextSet} 组还没记，先看这组就好。
准备接第 {nextSet} 组吗？这组是{lift}。
要继续吗？下一个是{lift}第 {nextSet} 组。
咱们从这儿接上：第 {nextSet} 组，{lift}。
{lift}第 {nextSet} 组还在等你，按自己的节奏来。
往下是第 {nextSet} 组，继续之前可以再歇会儿。
先看动作，再看次数：{lift}，{target}。
第 {nextSet} 组还没填，正好从这儿接上。
接着刚才的安排，下一组练{lift}。
不用往回找，{lift}从第 {nextSet} 组接着来。
第 {nextSet} 组做完，回来记在这里就行。
要不要接着做{lift}？这组计划 {target}。
{lift}的下一组在这儿，第 {nextSet} 组。
先对一下组号：这次轮到第 {nextSet} 组。
{lift}接着做，算上这组还有 {leftSets} 组。
按刚才的顺序，该到{lift}第 {nextSet} 组了。
下一组练什么？{lift}，第 {nextSet} 组。
看这里，{lift}第 {nextSet} 组还空着。
第 {nextSet} 组就在这页，想继续时随时来。
如果接着做，轮到第 {nextSet} 组了。
继续之前，先认准{lift}第 {nextSet} 组。
{lift}还没记完，下一个组号是 {nextSet}。
这一项是{lift}，从这里往下练就行。
你回来得正好，这里能接着记第 {nextSet} 组。
接着上回的位置，练{lift}，记第 {nextSet} 组。
眼前这组怎么练？{lift}，计划 {target}。
第 {nextSet} 组，等你想练了再开始。
不用从头数，下一个空位就是第 {nextSet} 组。
下组接哪儿？就从{lift}这里往下做。
这项接下来要练第 {nextSet} 组，你来定开始时间。
第 {nextSet} 组的位置找到了，继续做{lift}吧。
{lift}，第 {nextSet} 组。练完这组再来看记录。
接下来这组是{lift}，不用另找地方记。
{lift}练到第几组了？下一组是第 {nextSet} 组。
想从刚才的地方继续？接第 {nextSet} 组。
还在这一页，接下去记{lift}第 {nextSet} 组。
{lift}到第 {nextSet} 组了，先看看这组的安排。
要开始下一组的话，这次练的是{lift}。
练前核对一下：{lift}第 {nextSet} 组，共 {sets} 组。
{lift}这儿还留着第 {nextSet} 组，接上吧。
下次填次数时，记在第 {nextSet} 组就好。
今天的{lift}，往下该记第 {nextSet} 组。
回来就能接上，轮到{lift}了。
`);
  add('homeReturn', 'target', `
{lift}下组目标是 {target}。
接着来，第 {nextSet} 组计划做 {target}。
{lift}第 {nextSet} 组，目标 {target}。
下组做多少？{lift}按计划是 {target}。
回来先看这一组：第 {nextSet} 组，{target}。
现在练的是{lift}，下一组看 {target}。
{target}，这是第 {nextSet} 组的目标。
轮到{lift}了，这组安排了 {target}。
第 {nextSet} 组就按 {target} 来，做完再记。
想接上进度的话，下组是{lift} {target}。
这组的数在这里：{lift}，{target}。
下组计划是 {target}，实际做了多少就记多少。
{lift}继续吗？下组给你排了 {target}。
接下来要做的是{lift}，计划 {target}。
第 {nextSet} 组做多少？计划写的是 {target}。
{lift}这组有个小目标：{target}。
对一下计划，{lift}下一组是 {target}。
这次从第 {nextSet} 组接上，打算做 {target}。
欢迎回来，下一组目标 {target}。
做{lift}前再看一眼：这组 {target}。
{lift}的第 {nextSet} 组在这儿，计划 {target}。
下一组怎么安排？第 {nextSet} 组做 {target}。
先看眼下的目标，{lift}做 {target}。
{target} 是计划，等你回来填实际次数。
接下来这组{lift}，按 {target} 准备。
想确认次数？第 {nextSet} 组是 {target}。
回到{lift}，这组以 {target} 为目标。
做之前看这行就够了：第 {nextSet} 组，{target}。
下组做 {target}，练完还在这里记{lift}。
{lift}这组计划 {target}，什么时候开始你定。
还记得下组吗？目标放这儿了：{target}。
第 {nextSet} 组先看次数，目标是 {target}。
下一个小目标在这里，{lift} {target}。
要继续练{lift}的话，这组计划 {target}。
数字不用背，下一组是 {target}。
接第 {nextSet} 组吧，这组给你排了 {target}。
{lift}的目标不用往回翻，下组 {target}。
计划里，第 {nextSet} 组的次数是 {target}。
第 {nextSet} 组计划 {target}，实际次数等你填。
{lift}要接哪一组？第 {nextSet} 组，{target}。
给你留个提示，下一组练{lift}，目标 {target}。
下一组先对次数：{target}，动作是{lift}。
当前目标 {target}，做的是第 {nextSet} 组。
{lift}的次数安排在这儿，下组 {target}。
这组计划做 {target}，还想歇会儿也可以。
要找下组次数的话，看这里：{target}。
第 {nextSet} 组按 {target} 准备，不用赶。
继续{lift}之前，和你对个数：{target}。
这次该记第 {nextSet} 组了，目标 {target}。
这组练什么、做多少？{lift}，{target}。
从这里续上，{lift}安排的是 {target}。
下一组是 {target}，想好了再开始。
你现在看到的是第 {nextSet} 组，计划 {target}。
你回到{lift}第 {nextSet} 组了，这组 {target}。
第 {nextSet} 组目标 {target}，做完再回来记。
现在只看下一组就好，目标 {target}。
还在{lift}这一项，下组按 {target} 来。
下组次数给你带来了：第 {nextSet} 组，{target}。
{lift}，{target}。这就是接下来的一组。
下组这样排：{lift}，第 {nextSet} 组做 {target}。
接下来按这行练：第 {nextSet} 组，{target}。
{lift}做多少来着？下组计划 {target}。
回到计划上，接下来是第 {nextSet} 组，{target}。
{lift}这项还剩 {leftSets} 组，下组 {target}。
下组目标记不清也没事，这里写着 {target}。
第 {nextSet} 组可以接着做了，计划 {target}。
开始前对一对，{lift}，这组 {target}。
{lift}这组要做几次？目标 {target}。
正要练下一组吗？给你提个醒，{target}。
{target}，这是{lift}下一组要看的次数。
第 {nextSet} 组就在眼前，次数按 {target} 准备。
{lift}准备接上了？这一组的目标是 {target}。
组号和次数都在这儿：第 {nextSet} 组，{target}。
下组轮到{lift}，计划里写着 {target}。
这一项还要记 {leftSets} 组，先看下组的 {target}。
{target} 是这组的安排，想继续就从这儿来。
接上第 {nextSet} 组时，记得目标是 {target}。
下组计划做 {target}，练完来记{lift}吧。
刚才的计划还在，{lift}这组 {target}。
次数给你放前面：{target}，{lift}第 {nextSet} 组。
`);
  add('homeReturn', 'progress', `
{lift}已经记了 {done} 组，往下接就好。
一共 {sets} 组，眼下该做第 {nextSet} 组。
刚才记到哪儿？账上有 {done} 组了。
{lift}共 {sets} 组，已记 {done} 组。
进度还在，记了 {done} 组，接第 {nextSet} 组。
看一眼进度：{lift}还有 {leftSets} 组待记。
{sets} 组里记下了 {done} 组，接着来吧。
回到{lift}，第 {nextSet} 组在等，这项共 {sets} 组。
目前记了 {done} 组，下组的目标是 {target}。
{lift}这项有 {sets} 组，咱们一组一组来。
从记录看，{lift}下一个空位是第 {nextSet} 组。
这项记下了 {done} 组，还有 {leftSets} 组。
想看看练到哪儿了？已记 {done} 组。
{lift}安排了 {sets} 组，下组做 {target}。
继续之前报个数：{done} 组已记。
记录和计划放一起看，已记 {done} 组，共 {sets} 组。
这项一共 {sets} 组，从第 {nextSet} 组往下练。
回到{lift}的记录，已填 {done} 组。
计划 {sets} 组，还有 {leftSets} 组没填。
我这儿记着 {done} 组，下一组是{lift}。
给你对一下进度：第 {nextSet} 组，共 {sets} 组。
{lift}的记录停在这里，已记 {done} 组。
组数不用重算，接着第 {nextSet} 组走。
要接着记的话，已有 {done} 组在这儿了。
{lift}的 {sets} 组里，还有 {leftSets} 组待做。
现在是第 {nextSet} 组，算上这组还剩 {leftSets} 组。
这项的进度我来报，已记 {done} 组。
{done} 组记在这儿了，下一组按 {target} 准备。
先认一下位置，{lift}排到第 {nextSet} 组了。
你回来了，{lift}的进度还在这儿。
给你捋一下，{lift}共 {sets} 组，接第 {nextSet} 组。
想知道还有多少？记了 {done} 组，剩 {leftSets} 组。
这一项记了 {done} 组，还在练{lift}。
一共要记 {sets} 组，现在轮到第 {nextSet} 组。
已记的 {done} 组算在内，这项总共 {sets} 组。
组号我替你看过了，接着第 {nextSet} 组记。
{lift}已记 {done} 组，这组准备做 {target}。
查进度看这儿，{sets} 组里已记 {done} 组。
进度给你留着呢，下一笔是{lift}。
{lift}这项还没记全，下一个是第 {nextSet} 组。
`);
  add('homeReturn', 'remaining', `
{lift}还剩 {leftSets} 组，按自己的节奏来。
还有几组？算上下一组是 {leftSets} 组。
剩下 {leftSets} 组，从第 {nextSet} 组开始。
{lift}还有 {leftSets} 组要记，随时能接上。
这项还差 {leftSets} 组记完，下一组 {target}。
还有 {leftSets} 组，先顾眼前这一组就好。
把这组也算进去，{lift}还剩 {leftSets} 组。
这里还空着 {leftSets} 组，下一笔记第 {nextSet} 组。
今天这项还剩 {leftSets} 组，准备好再练。
往下看，还有 {leftSets} 组{lift}。
还要记 {leftSets} 组，下一组目标先看 {target}。
{lift}没记的还有 {leftSets} 组，咱们接着来。
接着练吧，剩下的 {leftSets} 组在这里记。
回来啦，这一项还有 {leftSets} 组。
{lift}还差 {leftSets} 组记完，这组计划 {target}。
数过了，接下来要记的还有 {leftSets} 组。
剩余 {leftSets} 组里，眼前这组计划 {target}。
{lift}还要做 {leftSets} 组，不用急着开始。
第 {nextSet} 组起，还有 {leftSets} 组等你记。
还剩 {leftSets} 组，练完一组就记一组吧。
{lift}还剩多少？计划里的 {leftSets} 组还没记。
再记 {leftSets} 组，这项的记录就齐了。
还有 {leftSets} 组没记，眼前这组算在里头。
这项剩 {leftSets} 组，想接上就从这里开始。
{lift}还要记 {leftSets} 组，咱们心里有个数。
还剩 {leftSets} 组要做，眼下轮到第 {nextSet} 组。
这一项还留着 {leftSets} 组，练完再填就好。
下组目标 {target}，算上这组还剩 {leftSets} 组。
回到记录里，{lift}还有 {leftSets} 组空着。
还差 {leftSets} 组记完，照你的节奏练吧。
`);
  add('homeReturn', 'log', `
{lift}第 {nextSet} 组，练过了就可以记了。
下一笔记{lift}，计划是 {target}。
第 {nextSet} 组做了多少，就在这里填多少。
这儿能接着记，{lift}还有 {leftSets} 组。
练到第 {nextSet} 组时，回来填个次数就行。
如果刚做完{lift}，这里正好能记一组。
第 {nextSet} 组留给你填，目标是 {target}。
这次要记的是{lift}，先看一下组号。
{lift}记到哪儿了？第 {nextSet} 组还没填。
{lift}这组练完再记，目标先看 {target}。
想补记吗？这里是{lift}第 {nextSet} 组。
{done} 组已经记下，往后就在这儿填。
轮到填第 {nextSet} 组了，没练的话先不急。
下一条记录写什么？{lift}的实际次数。
计划是 {target}，记录时按你做的来。
{lift}做完一组，回来正好记在这儿。
继续记{lift}吧，已有 {done} 组记在这里。
再记一组的话，记在第 {nextSet} 组这里。
这里还留着 {leftSets} 组的位置，慢慢填。
{lift}的记录还开着，接着记就好。
要记次数的话，先对一下是不是第 {nextSet} 组。
练完了吗？{lift}这组可以在这儿记。
下一个待填的数，是第 {nextSet} 组做的次数。
{lift}这一页，已经记进来 {done} 组。
等这组练完，记个实际次数，计划是 {target}。
下一笔从第 {nextSet} 组写起，等你练好。
这项总共记 {sets} 组，第 {nextSet} 组等你填。
还想继续记{lift}？位置给你留着。
{lift}第 {nextSet} 组，做完回来报个数吧。
想核对记录的话，这一项已记 {done} 组。
`);
  add('homeReturn', 'company', `
欢迎回来，咱们接着练{lift}。
我还在这儿，陪你从第 {nextSet} 组继续。
组数我来记，你看下组目标就好：{target}。
{lift}这组，等你准备好咱们再开始。
回来看看也行，第 {nextSet} 组不着急。
我替你记着位置呢，{lift}第 {nextSet} 组。
{lift}还有 {leftSets} 组，陪你接着练。
想练的时候，咱们从{lift}这儿续上。
不用惦记组号，我记着是第 {nextSet} 组。
这组的目标帮你找好了，{target}。
我陪你看看计划，{lift}下组 {target}。
又见面啦，第 {nextSet} 组就在手边。
下组是{lift}，按你觉得合适的节奏来。
咱们先看眼下这组，计划做 {target}。
进度我记着，你来定第 {nextSet} 组什么时候做。
{lift}这组你来练，组数交给我。
跟你对个组号，咱们到第 {nextSet} 组了。
你只管按自己的节奏练，{done} 组我记好了。
{lift}这项还在，想接着练就从这里来。
还在这儿陪你呢，下组目标 {target}。
练到哪儿都能回来，眼下是第 {nextSet} 组。
陪你把这项往下记，还有 {leftSets} 组。
打算继续了？咱们下组练{lift}。
你要找的下一组在这儿，{lift}，{target}。
这组不催你，等你回来记第 {nextSet} 组。
下组计划 {target}，咱们按你的节奏走。
又回到{lift}了，一起看看这组吧。
我来报下一组：{lift}，第 {nextSet} 组。
还有 {leftSets} 组要记，我陪你一组组来。
接着练吧，{lift}做完了在这儿碰头。
`);
  add('homeReturn', 'break', `
{lift}第 {nextSet} 组，想再歇歇也没关系。
先缓一缓还是继续？下组目标 {target}。
歇够了再接着练{lift}，不赶时间。
第 {nextSet} 组不急，想歇就歇一会儿。
如果想多休息会儿，{lift}这组可以等等。
还有 {leftSets} 组，休息多久由你定。
先看好下组次数，{target}，歇好了再做。
{lift}这组不用马上开始，照自己的节奏来。
想再缓口气就缓口气，接下来第 {nextSet} 组。
回来不一定要马上练，{lift}等你准备好。
歇会儿也能接上，下一组是第 {nextSet} 组。
下组 {target}，先歇歇还是现在练都行。
{lift}还有 {leftSets} 组，留点时间给自己。
需要的话先喝口水，下组练{lift}。
第 {nextSet} 组的安排在这儿，休息好了再看。
现在接着练也好，再等等也好，下组是{lift}。
{target} 是下一组的目标，不用急着做。
想歇到什么时候都行，{lift}从这组接上。
第 {nextSet} 组可以稍后再来，组号我记着。
等你觉得合适了，再接{lift}第 {nextSet} 组。
`);
  add('homeReturn', 'next', `
搭子回来了，{lift}第 {nextSet} 组接上！
练到哪儿来着？我知道，第 {nextSet} 组！
来，咱俩串个词，下组练{lift}。
{lift}第 {nextSet} 组，认准这个号就行。
省你一句「第几组了」，下组第 {nextSet} 组。
组号没跑远，第 {nextSet} 组就在这儿。
接头地点没变，{lift}第 {nextSet} 组。
到谁了？到{lift}第 {nextSet} 组了。
座位帮你占好了，第 {nextSet} 组这桌。
你问我接哪儿？{lift}第 {nextSet} 组，准没错。
刚好轮到{lift}，第 {nextSet} 组请就位。
看这儿看这儿，{lift}该接第 {nextSet} 组啦。
给搭子引个路，往这边走，第 {nextSet} 组。
又碰头啦，这回在第 {nextSet} 组。
谁说铁馆没路标？这儿写着{lift}第 {nextSet} 组。
`, 'buddy');
  add('homeReturn', 'company', `
你练{lift}，我练数数，分工挺好。
我没挪窝，咱们还在{lift}这儿。
我负责报幕，接下来请出{lift}！
老地方见，{lift}第 {nextSet} 组这儿。
换我当一回书签，夹在第 {nextSet} 组。
当你的场边搭子，先报一声第 {nextSet} 组。
你一来，{lift}的搭子就齐了。
{lift}这组我陪练，动手记数那种。
你管练，我管别把第 {nextSet} 组数岔了。
要找{lift}的搭子？算我一个。
{lift}这边还有我，专职报组号。
`, 'buddy');
  add('homeReturn', 'log', `
小本本摊好了，等你记第 {nextSet} 组。
第 {nextSet} 组的格子空着，等你添一笔。
{lift}这笔账，练多少咱写多少。
{lift}练完喊我，给你记上这组。
这组{lift}你亲自练，记账的活儿归我。
下笔之前对个号，{lift}第 {nextSet} 组吧？
第 {nextSet} 组做了几次，回头跟我交个底。
一支笔，一本账，等你这组{lift}。
咱这本子实在，{lift}做几次就写几次。
`, 'buddy');
  add('homeReturn', 'target', `
报菜名：{lift}一份，这组 {target}。
小抄递过来啦，第 {nextSet} 组，{target}。
下组多少？这题我会，{target}。
偷看一眼计划，{lift}这组 {target}。
举个小牌子提醒你：下组 {target}。
这组的答案写手心啦：{lift}，{target}。
不考记性，直接公布下组目标：{target}。
这组不卖关子，{lift}直接报数：{target}。
第 {nextSet} 组有请，目标 {target}，掌声先欠着。
下组 {target}，这句不用背，回来随时看。
递你张小纸条，{lift}这组写着 {target}。
铁馆小广播：第 {nextSet} 组，目标 {target}。
给你透个底，下组练{lift}，计划 {target}。
下组 {target}，记不住再问我一遍也行。
`, 'buddy');
  add('homeReturn', 'progress', `
替你瞧了眼本子，{lift}记了 {done} 组。
账本在我这儿，白纸黑字记了 {done} 组。
算术题交给我，记了 {done} 组，余 {leftSets} 组。
翻了翻小本本，{sets} 组里已记 {done} 组。
{lift}的账我管着，已经入账 {done} 组。
组数这事儿包我身上，咱记了 {done} 组。
我这儿账对上了，下笔该记第 {nextSet} 组。
`, 'buddy');
  add('homeReturn', 'remaining', `
掰着指头一算，{lift}还剩 {leftSets} 组。
算上眼前这组，还有 {leftSets} 组，没多算啊。
给你报个余数，{lift}还有 {leftSets} 组。
剩下 {leftSets} 组，咱们一笔一笔销账。
{lift}还有 {leftSets} 组，我接着当记分员。
这项还差 {leftSets} 组记满，我先把笔拿好。
`, 'buddy');
  add('homeReturn', 'break', `
别看我，我不催，{lift}歇够了再练。
我可以再站会儿岗，第 {nextSet} 组不急。
{lift}在这儿呢，咱不跟钟表比赛。
咱这儿没催场的，第 {nextSet} 组你说了算。
等你点头再开练，{lift}又不会溜走。
先歇还是先练？{lift}这组听你的。
`, 'buddy');
  add('homeReturn', 'next', `
列车到站，{lift}第 {nextSet} 组，请带好自己。
第 {nextSet} 组探出头来：找我吗？
欢迎回到第 {nextSet} 组，片头曲已跳过。
门牌号是第 {nextSet} 组，敲门的是{lift}。
灯光师，把那束光给{lift}第 {nextSet} 组。
电梯叮一声，到了第 {nextSet} 组。
地图上有颗星，标着{lift}第 {nextSet} 组。
`, 'egg');
  add('homeReturn', 'company', `
第 {nextSet} 组的书签长腿了，跑来接你。
{lift}的前排观众已到，只有我，票没白买。
铁馆电台又见面啦，下首曲子叫《{lift}》。
{lift}搭子从口袋里冒了个头：我在！
`, 'egg');
  add('homeReturn', 'target', `
本集预告：{lift}登场，目标 {target}。
拆开锦囊，里面写着「下组 {target}」。
鸽子捎来一张纸条：{lift}，{target}。
侦探找到了线索，第 {nextSet} 组目标 {target}。
今日暗号分两句，{lift}，{target}。
揭开幸运饼干的谜底：下组 {target}。
`, 'egg');
  add('homeReturn', 'log', `
今日特约撰稿人是你，题目《{lift}》。
羽毛笔蘸好墨了，等第 {nextSet} 组的故事。
第 {nextSet} 组还在铅笔稿里，等你来定稿。
小票还没打完，{lift}等着添一行。
`, 'egg');
  add('homeReturn', 'progress', `
松鼠清点过了，藏好的记录有 {done} 组。
进度条悄悄报数：已经记了 {done} 组。
`, 'egg');
  add('homeReturn', 'remaining', `
水晶球里映着{lift}，还剩 {leftSets} 组。
数羊暂停，改数{lift}，还剩 {leftSets} 组。
`, 'egg');
  add('homeReturn', 'break', `
{lift}坐上了小板凳，说它不急。
第 {nextSet} 组在门口晒太阳，你慢慢来。
`, 'egg');
  add('homeReturn', 'progress', `
回到今天的列表，{lift}已经点亮 {done} 组。
刚才在这里记的是第 {done} 组，下一组 {target}。
{lift}的进度没断，前 {done} 组都还在。
这项已记 {done}/{sets} 组，第 {nextSet} 组还空着。
数一下亮着的组，{lift}这儿是 {done} 组。
`);
  add('homeReturn', 'next', `
回到{lift}这一行，下个空位是第 {nextSet} 组。
接着刚才那组往下看，轮到{lift}了。
第 {nextSet} 组是接下来要记的，前面已记 {done} 组。
刚才练的是{lift}，现在该接第 {nextSet} 组了。
今天这项接着练的话，先看第 {nextSet} 组的 {target}。
`);
  add('homeReturn', 'target', `
这组的目标单独列给你：{lift}，{target}。
前面记了 {done} 组，这次要看的次数是 {target}。
{lift}接下来的目标，课表上写的是 {target}。
在找第 {nextSet} 组的次数吗？这回排了 {target}。
组数和次数一起看：还有 {leftSets} 组，下组 {target}。
`);
  add('homeReturn', 'log', `
刚练完一组的话，点亮{lift}的第 {nextSet} 组吧。
第 {done} 组已经点过，接着记不用从头来。
{lift}这行能接着填，做了几次就填几次。
计划 {target}，实际做的次数不同也照实记。
来补刚才那组？这项目前已经填了 {done} 组。
`);
  add('homeReturn', 'remaining', `
{lift}这一行还空着 {leftSets} 组，做完一组点亮一组。
离计划的 {sets} 组还差多少？有 {leftSets} 组待记。
想看还有多少没记？从这里数，有 {leftSets} 组。
下一个空位算在内，{lift}还要记 {leftSets} 组。
先看剩下的 {leftSets} 组怎么接：下组目标 {target}。
`);
  add('homeReturn', 'company', `
我把刚才的进度报给你：{lift}，{done}/{sets} 组。
要查次数吗？我这儿有下组的计划：{target}。
{lift}那一行我还记得，已经填到第 {done} 组了。
咱们接着看今天的安排，第 {nextSet} 组练{lift}。
还想记一组吗？我陪你对下组号，第 {nextSet} 组。
`);
  add('homeReturn', 'break', `
先看看进度也好，{lift}已记 {done} 组，不催你练。
第 {nextSet} 组等会儿再做也行，计划是 {target}。
想停一会儿，记住下组接{lift}就行。
还剩 {leftSets} 组没填，等你练过了再回来。
不急，先看看计划再决定要不要练{lift}这组。
`);
  add('homeReturn', 'next', `
看过上一组了？接下来第 {nextSet} 组，目标 {target}。
继续{lift}就从第 {nextSet} 组数，不用从头算。
要接着刚才的记录，找{lift}第 {nextSet} 组就好。
共 {sets} 组，接下来该点亮的是第 {nextSet} 组。
接下来这一组在哪儿？看{lift}第 {nextSet} 组。
`);
  add('homeReturn', 'progress', `
{lift}刚才那笔算进去了，现在有 {done} 组。
今天这一项记到哪儿了？前 {done} 组都已点亮。
计划 {sets} 组，已记 {done} 组，接下来练{lift}。
从已填的组数看，{lift}还有 {leftSets} 组没记。
回来核对一下：刚才第 {done} 组，接着第 {nextSet} 组。
`);
  add('homeReturn', 'target', `
{lift}已记到第 {done} 组，下组次数可以参考 {target}。
要对照上组次数的话，第 {nextSet} 组的目标是 {target}。
这次先看要做多少，{target}，动作还是{lift}。
回到课表，{lift}第 {nextSet} 组写的是 {target}。
记组之前可以先对照一下，下组计划 {target}。
`);
  add('homeReturn', 'remaining', `
这里数的是{lift}这一项，还有 {leftSets} 组待填。
第 {done} 组已经算过了，余下 {leftSets} 组没记。
回到{lift}，没点亮的 {leftSets} 组等你来记。
离这项记全还有 {leftSets} 组，下一笔从第 {nextSet} 组起。
{lift}要记齐 {sets} 组，还得再记 {leftSets} 组。
`);
  add('homeReturn', 'log', `
如果练到了第 {nextSet} 组，就把这组的次数记上吧。
{lift}已经留了 {done} 组记录，不必重复点亮。
接着填次数时，选{lift}这一项就对了。
第 {nextSet} 组先留空也行，练过再填实数。
来记{lift}了吗？先对照已填的 {done} 组看看。
`);
  add('homeReturn', 'company', `
我和你从刚才那组往下数，接着是第 {nextSet} 组。
{lift}这组目标 {target}，练完我们再对实际次数。
我替你算了下，这项 {sets} 组里还差 {leftSets} 组。
你想接着练，我就从{lift}第 {nextSet} 组陪你记。
回来找进度的话，我这儿最近一笔是第 {done} 组。
`);
  add('homeReturn', 'break', `
等你想往下练，{lift}这组的目标在这儿：{target}。
不急着填满 {sets} 组，先看眼下的第 {nextSet} 组。
想歇着看看课表也行，正练到{lift}这一项。
第 {done} 组已经记下，先歇还是接着练都可以。
{lift}练到这儿，下一组什么时候接由你决定。
`);
  add('homeReturn', 'target', `
回来看第 {nextSet} 组的安排？这组计划 {target}。
这次回来要找的数在这儿：{lift}下组 {target}。
要和计划比一比吗？眼前这组的目标是 {target}。
刚才填到第 {done} 组，后面这组计划做 {target}。
组号没记清？第 {nextSet} 组，{lift}，目标 {target}。
`);
  add('restReturn', 'next', `
回来啦，还在休息，下组是{lift}第 {nextSet} 组。
倒计时还在走，歇好再接第 {nextSet} 组。
{lift}第 {nextSet} 组先等等，还有休息时间。
现在是组间休息，接下来练{lift}。
还有时间歇一歇，下一组排在第 {nextSet}。
{lift}这边还在计时，休息后接第 {nextSet} 组。
趁着休息认一下组号，下一组是第 {nextSet} 组。
第 {nextSet} 组还没到，先把这段休息留给自己。
先歇着，倒计时结束后再看{lift}这组。
休息还没结束，{lift}接着要做第 {nextSet} 组。
回来看看进度？还在歇，下一组是第 {nextSet} 组。
计时还在继续，不急着开始{lift}。
{lift}要接哪一组？歇过了接第 {nextSet} 组。
第 {nextSet} 组在休息之后，眼下先缓口气。
正歇着呢，等会儿从{lift}这里往下练。
下组是第 {nextSet} 组，倒计时还没走完。
这会儿还在休息，{lift}的组号先看好。
计时没停，回来先歇，接着是第 {nextSet} 组。
下一个要记的是{lift}，现在还有时间休息。
不用马上练，第 {nextSet} 组前还有一段休息。
{lift}第 {nextSet} 组就在后面，先安心歇着。
休息的时间还没到点，下组练{lift}。
等这段倒计时走完，再接{lift}第 {nextSet} 组。
现在不用接着做，歇好再来第 {nextSet} 组。
下组的顺序先告诉你：歇完是{lift}。
第 {nextSet} 组前的休息还在计时，慢慢来。
先歇一会儿，{lift}从第 {nextSet} 组接着练。
这段休息之后，咱们回到{lift}。
还可以再歇歇，轮到第 {nextSet} 组再记。
{lift}下组在这儿，先等休息倒计时。
回到组间休息，下一组记在第 {nextSet} 组。
休息中，给你报一下下组：{lift}第 {nextSet} 组。
还有一会儿才到点，接下来做的是{lift}。
计时走着呢，先看一眼第 {nextSet} 组的安排。
下组接{lift}，现在这段时间用来休息。
歇着也能对个组号，下一组是第 {nextSet} 组。
{lift}第 {nextSet} 组之前，还能歇一会儿。
先休息，等你想继续时就从第 {nextSet} 组来。
休息还有时间，这次要接上的是{lift}。
回来不用赶，倒计时后才是第 {nextSet} 组。
休息这会儿先认个位置：{lift}，第 {nextSet} 组。
还在组间，接下来是{lift}，歇够再开始。
要等哪一组？倒计时后接第 {nextSet} 组。
先歇完这一段，再回来做{lift}第 {nextSet} 组。
下组动作是{lift}，休息计时还没停。
现在还在歇，准备好再往第 {nextSet} 组走。
组间休息没过完，{lift}第 {nextSet} 组在后面。
{lift}从哪儿接？歇好就从第 {nextSet} 组接。
接下来的第 {nextSet} 组，等你休息完再记。
先把这段休息过完，下组该练{lift}了。
回来对一下，歇完轮到{lift}第 {nextSet} 组。
第 {nextSet} 组的安排可以先看，倒计时还在走。
休息之后接着做{lift}，不用往前翻。
还有时间，先告诉你等会儿练第 {nextSet} 组。
这组{lift}不必现在做，休息还在计时。
下组接在这段休息后面，组号是 {nextSet}。
待会儿练什么？现在先歇，下组练{lift}。
第 {nextSet} 组先排着，休息时间还有呢。
{lift}还没到开练的时候，倒计时在走。
这会儿是休息，过一会儿是{lift}第 {nextSet} 组。
`);
  add('restReturn', 'target', `
休息还在计时，{lift}下组目标 {target}。
趁着休息看看计划，第 {nextSet} 组做 {target}。
{lift}这组计划 {target}，先歇够了再说。
倒计时还没结束，下组按 {target} 准备。
先缓口气，下组是{lift}，目标 {target}。
回来啦，歇着先看个数：下组 {target}。
还有时间休息，第 {nextSet} 组的目标是 {target}。
{target} 是下组的安排，眼下还在歇。
休息之后练什么？{lift}，计划 {target}。
不急，倒计时在走，下一组做 {target}。
{lift}下组做多少？休息时看这里：{target}。
这会儿是休息时间，先记个目标：{target}。
第 {nextSet} 组计划 {target}，现在继续休息。
歇好再接着做，{lift}这组看 {target}。
下组目标放这儿了，{target}，你接着歇。
计时还在走，提前看下第 {nextSet} 组：{target}。
休息中，下组{lift}的次数是 {target}。
还有一会儿，先和你对个数：下组 {target}。
等歇好了，{lift}接第 {nextSet} 组，目标 {target}。
倒计时这段先不练，下组是 {target}。
想看下组次数？还在休息，目标是 {target}。
下组计划 {target}，休息时间还有呢。
休息没结束，先看看{lift}的目标：{target}。
现在歇着就好，第 {nextSet} 组安排了 {target}。
还有时间缓一缓，{lift}下组做 {target}。
下组按 {target} 来，等休息好了再开始。
计时没停，{lift}的目标也在这儿：{target}。
第 {nextSet} 组做多少来着？先歇着，计划 {target}。
这段休息里，记住下组 {target} 就够了。
接着歇吧，下组练{lift}，计划是 {target}。
下组目标 {target}，现在还不用开始。
休息时间看一眼：{lift}第 {nextSet} 组，{target}。
{lift}下一组 {target}，倒计时给你留着呢。
还是组间休息，下一组以 {target} 为目标。
先让计时走着，第 {nextSet} 组的计划是 {target}。
下组 {target}，眼下这段休息还没过完。
做{lift}之前还有时间歇，下组目标 {target}。
现在可以安心休息，下一组的数是 {target}。
给你捎个下组目标：{target}。还在计时呢。
歇会儿再说，第 {nextSet} 组按 {target} 打算。
回来先不忙，{lift}下组是 {target}，还在歇。
休息过后，这组{lift}计划做 {target}。
下组的 {target} 先放一放，继续休息吧。
看倒计时就好，第 {nextSet} 组目标 {target}。
{target}，这是歇完要接的那组。
想提前看看？休息过后是{lift} {target}。
组间歇一歇，顺便看下组次数：{target}。
{lift}先不急着练，下一组目标给你：{target}。
等倒计时走完，再按 {target} 准备下组。
这会儿歇着，下组是第 {nextSet} 组，做 {target}。
趁倒计时还在，看看{lift}下组的 {target}。
{lift}准备做 {target}，先歇会儿再开始。
下组要记第 {nextSet} 组，计划 {target}，先休息。
这段先歇，下一段练{lift}，目标 {target}。
{target} 是下一组的目标，休息时间另算。
还在休息，{lift}这一组按计划是 {target}。
休息时能先看好次数，第 {nextSet} 组是 {target}。
等会儿这组练{lift}，计划 {target}，接着歇吧。
休息还没到点，给你留个数：{target}。
第 {nextSet} 组先看目标 {target}，歇好了再练。
在歇呢，等会儿轮到{lift}，做 {target}。
这组做几次不必猜，歇后目标 {target}。
{lift}下组 {target}，还有时间慢慢准备。
倒计时走完也不用赶，下组计划 {target}。
要看计划的话，休息后接第 {nextSet} 组，{target}。
休息还有一段，下组的次数先报给你：{target}。
{target}，留给休息之后的这组{lift}。
这会儿继续歇，下组安排的是 {target}。
想对一下目标吗？歇完做{lift}，{target}。
先不忙着数，第 {nextSet} 组等歇好了做 {target}。
休息倒计时还没完，下一组瞄准 {target}。
歇着先看这行：{lift}下组按 {target} 来。
下组要做 {target}，给自己留好这段休息。
还在倒数呢，{lift}下一组的计划是 {target}。
歇完接的第 {nextSet} 组，按 {target} 准备就好。
先休息，等会儿练{lift}时再看目标 {target}。
倒计时里先看计划，下组做 {target}。
下组目标写在这儿：{target}。现在是休息时间。
现在不用开始，歇过了再做{lift}，计划 {target}。
`);
  add('restReturn', 'progress', `
{lift}记了 {done} 组，现在还在休息。
休息中，进度是 {sets} 组里已记 {done} 组。
倒计时在走，记录里已经有 {done} 组。
这项共 {sets} 组，歇好接第 {nextSet} 组。
趁休息对个数，已记 {done} 组，剩 {leftSets} 组。
{lift}这边共 {sets} 组，眼下先歇一歇。
还有休息时间，刚才的进度是已记 {done} 组。
组数不用再算了，记了 {done} 组，接着歇吧。
已记 {done} 组，休息后轮到第 {nextSet} 组。
还没到点，{lift}进度是 {done} 组已记。
休息时看这里，{lift}总共安排了 {sets} 组。
记录里有 {done} 组，先让倒计时继续。
{lift}共 {sets} 组，休息后还有 {leftSets} 组。
歇着呢，给你报个进度，记完了 {done} 组。
这项的 {sets} 组里已填 {done} 组，还能再歇会儿。
现在还在休息，组数已经记到 {done} 组。
第 {nextSet} 组等会儿再来，这项一共 {sets} 组。
{done} 组在本子上了，接下来先休息。
给你留着进度呢，{lift}休息后接第 {nextSet} 组。
还在计时，这一项记了 {done} 组，目标共 {sets} 组。
休息还没完，先看记录：{done} 组已记。
{lift}目前记了 {done} 组，你可以接着歇。
这会儿歇着，数一数还有 {leftSets} 组没记。
记过的有 {done} 组，歇完下组做 {target}。
休息中，下一组是第 {nextSet} 组，总共 {sets} 组。
进度我记着，{done} 组了，先休息吧。
先歇一歇，{lift}一共要记 {sets} 组。
还有时间歇着，{done} 组的记录都在这儿。
目前已记 {done} 组，休息过后接着填。
休息倒计时没停，{lift}这儿已记 {done} 组。
`);
  add('restReturn', 'remaining', `
{lift}还剩 {leftSets} 组，现在继续休息。
还有 {leftSets} 组要记，歇够了再来。
剩下的 {leftSets} 组，从这段休息之后算起。
想知道还剩几组？歇完还有 {leftSets} 组。
倒计时还在走，这项还有 {leftSets} 组。
{lift}还有 {leftSets} 组空着，趁现在歇一歇。
休息过后还有 {leftSets} 组，先看下一组就好。
这项还差 {leftSets} 组记完，眼下不急。
算上歇完要做的这组，还有 {leftSets} 组。
这一段先休息，{lift}还有 {leftSets} 组等你。
这会儿还在歇，往下有 {leftSets} 组待记。
休息后从第 {nextSet} 组起，还剩 {leftSets} 组。
剩下几组我帮你数过了，{leftSets} 组，继续歇。
{lift}还剩 {leftSets} 组，倒计时还没到头。
等你歇好了，咱们再接着记这 {leftSets} 组。
下组在休息之后，连它一起还剩 {leftSets} 组。
再记 {leftSets} 组这项就齐了，先歇会儿。
还有 {leftSets} 组，歇好先做计划里的 {target}。
放心休息，余下的 {leftSets} 组记在这儿呢。
{lift}还有 {leftSets} 组要练，先把休息留足。
`);
  add('restReturn', 'log', `
第 {nextSet} 组还不用填，眼下是休息时间。
休息倒计时还在，下笔要记的是{lift}。
这会儿先歇着，练完回来记第 {nextSet} 组。
还在休息，{lift}这组等做完再记。
想核对记录？计时还在走，已记 {done} 组。
第 {nextSet} 组的空位留着呢，安心休息。
先歇，等下组练完再填，目标是 {target}。
{lift}这边还能接着记，倒计时没结束。
休息时翻翻记录也行，这项已记 {done} 组。
下一笔是第 {nextSet} 组，先歇好再练。
要看这项的记录吗？还在歇，已记 {done} 组。
组间休息中，{lift}下一个要填的是第 {nextSet} 组。
倒计时走着，先不忙记那 {leftSets} 组。
这会儿歇着，等第 {nextSet} 组做完再添一笔。
{lift}的记录在这里，休息时间也还在。
下组计划 {target}，先休息，练完按实际次数记。
记录不用急着填，第 {nextSet} 组前还有段休息。
休息完再往下记，{lift}已经填了 {done} 组。
计时还没结束，等会儿从第 {nextSet} 组接着记。
下笔要填的是{lift}的次数，先歇好了再练。
还在歇呢，记录里接下来是第 {nextSet} 组。
趁着休息看眼本子，{lift}记了 {done} 组。
{leftSets} 组等着记，先留出这段休息。
这段休息后再练，练过了回来记{lift}。
第 {nextSet} 组还空着，倒计时结束再说吧。
`);
  add('restReturn', 'break', `
回来得及，{lift}这段休息还没结束。
{lift}的休息倒计时还在走，慢慢来。
等会儿才是第 {nextSet} 组，还有时间喝口水。
这会儿给自己留点空，{lift}还在休息中。
先别忙着接第 {nextSet} 组，休息还有一会儿。
{lift}这组前的休息还剩点时间。
歇着就好，等会儿再看第 {nextSet} 组。
回来先看看倒计时，{lift}不用赶着练。
第 {nextSet} 组前还有时间，想喝水的话正好。
这段时间还是留给休息的，下组练{lift}。
还没到休息结束的时候，第 {nextSet} 组先放一放。
{lift}的组间休息还在继续，可以缓缓。
现在是第 {nextSet} 组之前的空当，歇会儿吧。
计时还在，你可以先不想{lift}这组。
第 {nextSet} 组不赶这一会儿，等你歇好。
还有点休息时间，等会儿再回来练{lift}也行。
歇着的时候不用盯着第 {nextSet} 组，位置还在。
{lift}这边还没到点，你接着休息吧。
让倒计时接着走，第 {nextSet} 组稍后再来。
下组目标 {target}，这会儿可以什么也不做。
{lift}还在倒计时，回来看看就好。
休息还没走完，第 {nextSet} 组可以晚点开始。
先给自己一点喘息的时间，下组做{lift}。
眼下还在歇，等会儿再惦记那 {leftSets} 组。
第 {nextSet} 组之前，这段休息按你的节奏来。
还有一会儿可以放松一下，下一项是{lift}。
休息时间还在，{lift}的次数待会儿看也行。
{lift}先等等，计时还没走到头。
离第 {nextSet} 组还有段休息，先松口气吧。
还在倒数，歇好之前不必急着做{lift}。
想再歇会儿？第 {nextSet} 组前还有时间。
这段休息没有中断，下组还是从{lift}接上。
你有时间歇一歇，等会儿再接第 {nextSet} 组。
现在先休息，想看下组时认准{lift}。
第 {nextSet} 组前的倒计时还没完，先坐会儿也行。
下组 {target}，现在离休息结束还有一会儿。
{lift}还有休息时间，想缓缓就再缓缓。
不用赶着起身，歇完再看第 {nextSet} 组。
这会儿不必数次数，{lift}还在休息呢。
`);
  add('restReturn', 'company', `
歇着吧，我帮你看着时间，下组练{lift}。
你接着休息，我先报下组号：第 {nextSet} 组。
我还在计时，陪你歇到{lift}下一组。
{lift}这一段咱们先歇，时间还没到。
第 {nextSet} 组先不急，我陪你再歇会儿。
倒计时我看着，你瞧瞧下组目标：{target}。
组号交给我记，你歇好了接第 {nextSet} 组。
还在休息呢，我把{lift}下组的安排留在这儿。
时间还在走，放宽心，{lift}这组不催你。
咱们还有时间歇，等会儿练第 {nextSet} 组。
{lift}下组 {target}，我陪你等倒计时。
回来坐一会儿吧，歇完咱们接着练{lift}。
先歇，剩下 {leftSets} 组我帮你记着。
你歇你的，第 {nextSet} 组的时间我帮你看着。
计时在走，我也在，下组是{lift}。
第 {nextSet} 组的事等会儿说，咱们先歇会儿。
你想趁休息看进度的话，我这儿记了 {done} 组。
先不打扰你休息，下组 {target}，记在这儿了。
休息中，替你看过了，下组是{lift}第 {nextSet} 组。
咱们还在歇，再往下就是第 {nextSet} 组。
把计时交给我，{lift}等你歇好了再练。
{lift}这组我记着呢，眼下可以安心休息。
趁你歇着，我先报个目标：下组 {target}。
还在计时，我陪你等一等再接第 {nextSet} 组。
咱们在{lift}这儿歇一会儿，倒计时还在走。
给你看着表呢，第 {nextSet} 组还不用开始。
还没歇到点，咱们下组练{lift}，目标 {target}。
还有 {leftSets} 组我陪你练，现在先休息。
下组计划 {target}，时间我看着，你慢慢歇。
你回来啦，正好陪你歇到第 {nextSet} 组前。
`);
  add('restReturn', 'break', `
表还走着呢，{lift}先靠边歇会儿。
这段休息是你的，{lift}可不能抢。
还在倒数，给第 {nextSet} 组放个小短假。
还早一会儿，{lift}这组先别叫号。
表还在跑，咱俩先歇着，下组练{lift}。
这会儿练什么？练休息，待会儿才是{lift}。
别让{lift}占了休息的座，咱还没到点。
现在是歇着的正经时间，第 {nextSet} 组稍等。
第 {nextSet} 组的事不急，倒计时还没下班。
{lift}先晾一会儿，休息时间还够喝口水。
先歇着，{lift}这边没人吹开场哨。
这点休息咱留着，别急着送给第 {nextSet} 组。
`, 'buddy');
  add('restReturn', 'next', `
第 {nextSet} 组还在候场，咱接着歇。
还没到点，第 {nextSet} 组先在门外等着。
歇好了再见第 {nextSet} 组，让它排会儿队。
第 {nextSet} 组的开场白，等歇完再念。
等等再上场，{lift}前面还有休息呢。
{lift}第 {nextSet} 组先别急，搭子还在休息。
第 {nextSet} 组的号还没叫到，再歇口气。
先请休息上场，再请{lift}第 {nextSet} 组。
倒计时没走完，{lift}在后头探头呢。
组间小憩还没散场，下场是{lift}。
第 {nextSet} 组还没轮上，歇着也是按计划来。
下一个是{lift}，眼下先把休息这项练好。
还没到点呢，先跟第 {nextSet} 组打个招呼。
歇够再开局，{lift}第 {nextSet} 组等着你呢。
`, 'buddy');
  add('restReturn', 'target', `
歇着听我报个菜名：{lift}，{target}。
倒计时里插播一句，下组目标 {target}。
给休息配行字幕：下组{lift}，{target}。
趁歇着抄个答案，第 {nextSet} 组，{target}。
休息间隙递个小抄，{lift}目标 {target}。
下组 {target}，我说完了，你接着歇。
还没开练，先听预告：下组 {target}。
{lift}的目标先剧透一下，歇完做 {target}。
歇会儿，顺便瞄眼小黑板：下组 {target}。
还在休息，免费附赠下组计划：{target}。
{target} 是待会儿的事，现在的任务是歇。
还有空歇会儿，先透露个数字：下组 {target}。
`, 'buddy');
  add('restReturn', 'company', `
你管歇，我管表，待会儿咱练{lift}。
{lift}下组还早着点，我先陪你看会儿表。
回来查岗啦？表在走，下组练{lift}。
计时员在岗，搭子请歇，下组{lift}。
你歇着，我看着第 {nextSet} 组，保证它不插队。
暂时轮到我干活了，计时呢，下组是{lift}。
计时这活儿我熟，{lift}你歇好再接。
{lift}还在休息，我这儿秒针倒挺忙。
你歇你的，我替第 {nextSet} 组看一会儿门。
计时员报到，{lift}第 {nextSet} 组还得等会儿。
这回我来数秒，你歇着，下组第 {nextSet} 组。
表我带着呢，歇完一起接第 {nextSet} 组。
我正忙着数秒，你忙着歇，下组练{lift}。
时间我瞧着呢，歇好了叫上我记{lift}。
`, 'buddy');
  add('restReturn', 'progress', `
趁休息翻个账本，{done} 组，记得明明白白。
歇着不耽误查账，{lift}已记 {done} 组。
休息中，顺手给你盘了盘，账上 {done} 组。
表归表，账归账，休息中，已记 {done} 组。
趁歇着对个暗号：已记 {done} 组，剩 {leftSets} 组。
`, 'buddy');
  add('restReturn', 'log', `
记账的笔也歇会儿，下笔写第 {nextSet} 组。
{lift}的本子先合上，休息还没结束呢。
休息时间只翻本子不动笔，已记 {done} 组。
第 {nextSet} 组先欠我一笔，等歇完练了再记。
歇着歇着，先帮你翻到第 {nextSet} 组这一页。
铁馆小账房还在计时，下笔记{lift}。
`, 'buddy');
  add('restReturn', 'remaining', `
先歇，剩下 {leftSets} 组我替你盯着呢。
算完了，歇完还有 {leftSets} 组，算术归我。
还有 {leftSets} 组，先歇，咱不抢表的活儿。
余下 {leftSets} 组都得等，休息排在前头。
`, 'buddy');
  add('restReturn', 'break', `
{lift}被按了暂停键，秒针还在小跑。
第 {nextSet} 组挂了块牌子：午休中，勿催。
第 {nextSet} 组想插队，被倒计时拦住了。
{lift}钻进了沙发，倒计时结束再出来。
{lift}借走了吊床，说要陪你歇到点。
`, 'egg');
  add('restReturn', 'next', `
幕间休息中，下一幕《第 {nextSet} 组》。
{lift}在候车室，休息结束再发车。
休息还没谢幕，{lift}在台侧探头。
云朵飘过休息区，下一站是{lift}。
第 {nextSet} 组正在后台补妆，幕间休息继续。
休息这一章还没读完，书签夹在第 {nextSet} 组。
`, 'egg');
  add('restReturn', 'target', `
休息电台点歌成功，下一首《{lift} {target} 》。
休息日历翻开一角，下一页写着 {target}。
休息时间收到密电：下组{lift}，{target}。
休息彩蛋敲开了，里面是下组目标 {target}。
休息站的路牌写着：前方{lift}，{target}。
倒计时吐出一张预告票：第 {nextSet} 组，{target}。
`, 'egg');
  add('restReturn', 'company', `
小闹钟值班中，第 {nextSet} 组在外面等你。
你歇着，秒针在替{lift}跑圈。
小猫趴在第 {nextSet} 组上，陪你歇会儿。
秒针在加班，咱俩在歇，下组是{lift}。
`, 'egg');
  add('restReturn', 'remaining', `
树懒慢悠悠地报数：歇完还有 {leftSets} 组。
休息区门口排着 {leftSets} 组，个个都很安静。
`, 'egg');
  add('restReturn', 'log', `
记事本伸了个懒腰，歇完记第 {nextSet} 组。
第 {nextSet} 组的空格在打盹，歇完再叫它。
`, 'egg');
  add('restReturn', 'progress', `
沙漏一边漏沙一边报账：已记 {done} 组。
倒计时客串会计，报出 {done} 组已记。
`, 'egg');
  add('restReturn', 'clock', `
切回来还是这段倒计时，{lift}已记 {done} 组。
第 {done} 组之后的休息还没到点，先歇着。
表上是组间剩下的时间，歇完接第 {nextSet} 组。
{lift}的休息计时没重来，下一组看 {target}。
{lift}刚填到第 {done} 组，离休息提醒还有时间。
`);
  add('restReturn', 'progress', `
回来看看练到哪儿？第 {done} 组记完了，正在休息。
{lift}已记 {done}/{sets} 组，这会儿是组间。
还在歇，点亮的 {done} 组里已经算上刚才那组。
休息前填到第 {done} 组，歇完从第 {nextSet} 组接。
计时没结束，{lift}的前 {done} 组都有记录了。
`);
  add('restReturn', 'target', `
看完倒计时，也可以顺便看看下组目标：{target}。
第 {done} 组后的休息还在继续，下一个目标是 {target}。
{lift}的次数先给你报好，休息后目标 {target}。
回来查计划？组间可以先看看下组要做的 {target}。
还有时间看清下组安排：{lift}，第 {nextSet} 组，{target}。
`);
  add('restReturn', 'next', `
这段倒计时隔在第 {done} 组和第 {nextSet} 组之间。
回来先接着歇，动作没换，还是{lift}。
第 {nextSet} 组要记在哪儿？歇完还记在{lift}这儿。
{lift}一共排了 {sets} 组，歇完接第 {nextSet} 组。
倒计时结束后要做什么？继续{lift}，目标 {target}。
`);
  add('restReturn', 'remaining', `
组间对一下，{lift}离记满还差 {leftSets} 组。
休息结束再往下练，余下 {leftSets} 组不用赶。
{sets} 组里还剩 {leftSets} 组待填，计时仍在继续。
休息完要接的第 {nextSet} 组，也算在余下 {leftSets} 组里。
还有 {leftSets} 组没点亮，先歇，下一组看 {target}。
`);
  add('restReturn', 'log', `
刚才那组{lift}点过了，现在看休息时间就好。
倒计时还在走，第 {done} 组这笔不用再填。
等你歇完练过第 {nextSet} 组，再回来点亮它。
第 {done} 组的次数已经记下，这会儿先休息。
歇着可以先对照计划，{target} 不用提前记进去。
`);
  add('restReturn', 'company', `
你回来啦，{lift}这段休息我还在计时呢。
陪你歇会儿，顺便对一下：第 {done} 组已记。
我看着倒计时呢，歇完咱们接{lift}第 {nextSet} 组。
我们刚记完一组{lift}，还有时间休息。
你想先歇着也行，第 {nextSet} 组的目标我记着：{target}。
`);
  add('restReturn', 'break', `
回来看一眼就好，{lift}还在两组之间。
第 {done} 组后这段空当还没过，留着休息吧。
看过下组的 {target}，就可以接着歇了。
{lift}的倒计时不用一直盯着，歇够再练。
这会儿还有时间，先不忙着点第 {nextSet} 组。
`);
  add('restReturn', 'clock', `
{lift}这边显示的倒数，是这一组之后的休息时间。
离提醒还有一会儿，练完的是第 {done} 组。
还没数到零，{lift}的下一组可以待会儿再看。
还在倒数，顺便看眼课表：第 {nextSet} 组，{target}。
计时器还在走，这项有 {leftSets} 组等你记。
`);
  add('restReturn', 'target', `
回来看次数吗？{lift}歇完要接的这组是 {target}。
{target} 是下组目标，先让这段组间休息走完。
现在是休息，等会儿第 {nextSet} 组再看 {target}。
这项还剩 {leftSets} 组，歇完那组的目标是 {target}。
趁休息对照一下：第 {done} 组已记，下组计划 {target}。
`);
  add('restReturn', 'progress', `
上组也在记录里了，休息中看进度是 {done}/{sets} 组。
这段间歇前，咱们已经记到{lift}第 {done} 组。
刚才点亮第 {done} 组，接下来是休息时间。
想趁组间看看进度？{sets} 组里还有 {leftSets} 组没记。
{lift}这项记了 {done} 组，歇完接着看 {target}。
`);
  add('restReturn', 'next', `
歇好接哪儿？按刚才的记录，该轮到第 {nextSet} 组。
还在{lift}的组间休息，待会儿接第 {nextSet} 组。
下组没换项，休息后继续记{lift}的次数。
从第 {done} 组往下接，先休息，再练{lift}。
趁着组间，先和你确认下一个位置：第 {nextSet} 组。
`);
  add('restReturn', 'remaining', `
你还有时间歇，余下 {leftSets} 组从第 {nextSet} 组算起。
歇完还有几组要填？这项的空位有 {leftSets} 个。
刚才那组不用再算，休息过后还余 {leftSets} 组。
还差 {leftSets} 组记完{lift}，先留点时间休息。
还有 {leftSets} 组才记满 {sets} 组，组间不用赶。
`);
  add('restReturn', 'log', `
先看倒计时，{lift}的记录等下组练完再添。
你在第 {done} 组填的次数还在，接着休息吧。
{lift}下组计划 {target}，歇好练完再写实际次数。
这会儿是组间，点亮第 {nextSet} 组的事留到练完。
回来看有没有漏记？休息前那组{lift}已记上。
`);
  add('restReturn', 'company', `
我看了下，{lift}已记 {done} 组，计时也还在走。
你接着歇，我先把下组次数找给你：{target}。
咱们还在第 {done} 组后的休息里，下一组练{lift}。
我们歇完再接着记，{lift}还有 {leftSets} 组呢。
休息时不想记数字也行，我记得下组是第 {nextSet} 组。
`);
  add('homeStartedNext', 'next', `
下一项是{task}。
接下来练这个：{task}。
轮到这项了：{task}。
往下看一项，{task}。
下一项的安排在这儿：{task}。
准备好了就接上{task}。
接下来该做哪项？{task}。
下面练什么？{task}。
想接着练，可以从这项开始：{task}。
下面这项留给你：{task}。
再往下是{task}。
先看一眼接下来练什么：{task}。
一项一项来，这会儿是{task}。
想好接下来练什么了吗？计划里是{task}。
这回换到{task}。
下个动作怎么开始，先看这里：{task}。
接着练的话，眼下这项是{task}。
下一项已经列好了，{task}。
待会儿练的是{task}。
接下来做什么，看看这项：{task}。
继续今天的训练，从这儿接上：{task}。
下一项先过个目：{task}。
往下接哪项？这项就行：{task}。
现在可以转到下一项了：{task}。
`);
  add('homeStartedNext', 'target', `
下一项的起点是{task}。
先看第一组怎么排：{task}。
下一项先照这个目标来：{task}。
下一项怎么起头？{task}。
接下来，首组的参考是{task}。
这一项从哪儿起步？{task}。
接下来先看一组就好：{task}。
这是下一项的开场：{task}。
练之前心里有个数，{task}。
先对一下这项的次数：{task}。
下个动作，先看首组目标：{task}。
按计划，下一项这样开始：{task}。
给你提个醒，下一项目标是{task}。
`);
  add('homeStartedNext', 'plan', `
计划里接着排的是{task}。
照今天的安排，下一项是{task}。
训练单往下看，{task}。
下面这项，计划是这样写的：{task}。
今天还排了{task}。
下一项照着这行看就好：{task}。
翻到计划的下一项，{task}。
这次训练接下来安排了{task}。
计划里还有这一项等着你：{task}。
下一段训练从这里接上：{task}。
你接下来要用的计划在这儿：{task}。
先把下一项列出来：{task}。
接下来看这行就够了，{task}。
`);
  add('homeStartedNext', 'company', `
我帮你看着计划，接下来是{task}。
不急，歇好了再来{task}。
下一项我给你找好了：{task}。
你定什么时候开始，下一项是{task}。
咱们接着看，{task}。
练完咱们再记。接下来是{task}。
想歇会儿也行，回来接着练{task}。
先给你报下一项：{task}。
下一项不用记在脑子里，{task}。
我来念计划，你按自己的节奏来：{task}。
待会儿从这儿接着练就行：{task}。
下一项先放这儿，{task}。
跟你对一下接下来的安排：{task}。
歇多久你说了算，下一项是{task}。
先看看安排，再决定何时开始：{task}。
下一项不用翻，我给你放这儿了：{task}。
你准备好时，咱们就接着练{task}。
先不往远了看，接下来是{task}。
要是想稍停一下，回来就看这项：{task}。
练到哪儿记到哪儿，接下来是{task}。
我帮你把下一项单列出来了：{task}。
接下来是{task}，按你的节奏就好。
咱们先把这项看清楚：{task}。
想先看一眼目标？下一项是{task}。
下一个动作我来提醒你，{task}。
你接着练，我接着记。下一项：{task}。
`);
  add('homeStartedNext', 'log', `
接下来可以记这项：{task}。
前面的记录都在，下一项是{task}。
已经记下的先放一边，接着看{task}。
记录里还有这项待填：{task}。
下一笔可以从这里开始：{task}。
这项还没记，{task}。
按实记就好，下一项目标是{task}。
想继续记训练？接下来是{task}。
下一行留给{task}。
要接着记吗？下一项是{task}。
已记的不用重填，下一项看这里：{task}。
下一个要记的动作是{task}。
训练记到这儿，接下来轮到{task}。
`);
  add('homeStartedNext', 'remaining', `
还没记的动作里，先看{task}。
剩下的慢慢来，下一项是{task}。
等着记录的还有这项：{task}。
往后还有什么？先看这项：{task}。
没记的部分，从这里接上就好：{task}。
接下来这项还是空的：{task}。
训练单上待记的一项是{task}。
还有动作没记，接下来是{task}。
待会儿可以接着做{task}。
今天还没记到这项：{task}。
剩下的先看眼前这一项：{task}。
从没记的里面挑一项？可以练{task}。
还有这一项可以接着练：{task}。
`);
  add('homeStartedNext', 'progress', `
已记 {filled} 项，下一项是{task}。
共 {total} 项，记了 {filled} 项。接下来是{task}。
今天已有 {filled} 项记录，该看这项了：{task}。
训练单上记了 {filled} 项，往下看{task}。
目前记到哪儿了？已记 {filled} 项，待记{task}。
{total} 项里已有 {filled} 项记下了。下一项：{task}。
已记 {filled} 项，想继续就接上{task}。
这次安排了 {total} 项，接下来练{task}。
记下的 {filled} 项都在，接着看{task}。
已记 {filled} 项。接下来练什么？{task}。
有 {filled} 项记在本子上了，下面是{task}。
记录已有 {filled} 项，下一笔留给{task}。
今天共 {total} 项，这会儿轮到{task}。
`);
  add('homeStartedNext', 'next', `
下一个上场的是{task}。
该谁了？点个名，{task}。
换个节目，下面请看{task}。
下一项来打招呼了：{task}。
下一位别排队了，请进：{task}。
好，镜头给到下一项：{task}。
下个动作来报到了，{task}。
`, 'buddy');
  add('homeStartedNext', 'company', `
我当回报幕员，接下来是{task}。
老搭档，下一项给你摆这儿了：{task}。
不催你，先报个菜名：{task}。
你歇你的，我先把下一项念了：{task}。
脑子可以歇着，下一项我记得：{task}。
铁馆搭子来报信，下一项是{task}。
你管开练，我管报项。{task}。
我负责喊名字，{task}。
歇好了招呼一声，咱接着练{task}。
不卖关子，下一项就是{task}。
`, 'buddy');
  add('homeStartedNext', 'plan', `
瞄一眼小抄，{task}。
今天的菜单上还有{task}。
偷看一眼剧本，下面是{task}。
来，照着训练单念一遍：{task}。
`, 'buddy');
  add('homeStartedNext', 'log', `
本子翻好了，下一笔记{task}。
笔没盖上，下一项还有{task}。
`, 'buddy');
  add('homeStartedNext', 'progress', `
刚数了数，记了 {filled} 项。下一位，{task}。
本上已经有 {filled} 项啦，接着瞧{task}。
`, 'buddy');
  add('homeStartedNext', 'remaining', `
看谁还在场边等着，{task}。
还有一位在等叫号，{task}。
`, 'buddy');
  add('homeStartedNext', 'target', `
考考记性，下项练啥？答案是{task}。
`, 'buddy');
  add('homeStartedNext', 'next', `
本站停靠：{task}。
幕布拉开，接下来登场的是{task}。
训练电台，下面播送{task}。
下一集预告：{task}。
`, 'egg');
  add('homeStartedNext', 'plan', `
打开下一封密信，里面写着{task}。
翻开口袋地图，下一站是{task}。
`, 'egg');
  add('homeStartedNext', 'company', `
来自下一项的明信片：{task}。
小纸条从本子里滑出来了：{task}。
`, 'egg');
  add('homeStartedNext', 'log', `
铅笔在空白处画了个箭头，指向{task}。
`, 'egg');
  add('homeStartedNext', 'target', `
刮开下一项，目标露出来了：{task}。
`, 'egg');
  add('homeStartedNext', 'remaining', `
候场区传来敲门声，是{task}。
`, 'egg');
  add('homeStartedNext', 'next', `
从哪儿接着练？{task}。
下一项来了，{task}。
换到哪一项了？{task}。
{task}。这是接下来要练的。
想往下练了？轮到{task}。
换个动作，先看这里：{task}。
下一项练什么，直接看这儿：{task}。
今天接着练的是{task}。
要继续的话，就从这里起头：{task}。
{task}。等你准备好就可以开始。
`);
  add('homeStartedNext', 'target', `
换项前，先看看目标：{task}。
这一项头一组练多少？{task}。
{task}。先看这一组的安排。
下一项的动作和次数都在这儿：{task}。
刚换到这项，先对个数：{task}。
接下来按什么目标练？{task}。
先把这项的起步目标摆出来：{task}。
{task}。这是计划给的参考。
`);
  add('homeStartedNext', 'plan', `
课表上轮到这一行了：{task}。
今天这份计划，接着练{task}。
顺着训练单看下来，该练{task}。
{task}。这是课表上的下一项。
想看看后面的安排？先是{task}。
今天练到哪项了？课表上是{task}。
接着看今天的清单：{task}。
下一项怎么排的，给你念念：{task}。
`);
  add('homeStartedNext', 'company', `
咱们一回只看一项，先看{task}。
我陪你接着练，下面是{task}。
{task}。先看看，不急着开始。
歇会儿再看也行，下个动作是{task}。
你想继续时，就看这一项：{task}。
我在这儿等你，回来接着练{task}。
先说说眼前这项吧，{task}。
按你自己的步调来，接着是{task}。
{task}。你想开始了，咱们就练。
怕忘了下一项？我帮你记着呢：{task}。
`);
  add('homeStartedNext', 'log', `
换项了，下面要记的是{task}。
下一笔记什么？先看安排：{task}。
这项目标是{task}。练完照实记。
{task}。练了多少，待会儿再记。
接下来这行等你来填：{task}。
先看课表，练过再记。{task}。
`);
  add('homeStartedNext', 'remaining', `
待记的清单上还有{task}。
{task}。这一项还没填。
今天还有什么没记？{task}。
剩下的项目里，轮到{task}。
从待记的这一行继续吧：{task}。
还空着的这栏是{task}。
`);
  add('homeStartedNext', 'progress', `
今天记了几项？{filled} 项。接着练{task}。
已记 {filled} 项，接下来换到{task}。
这次共 {total} 项，眼下看{task}。
记下 {filled} 项了。下一行是{task}。
{task}。目前已记 {filled} 项。
清单共 {total} 项，下一笔记{task}。
已记 {filled} 项，轮到{task}。
{filled} 项已有记录，下面练{task}。
`);
  add('homeStartedNext', 'company', `
报项这事我包了，接下来是{task}。
搭子帮你翻课表，翻到了{task}。
`, 'buddy');
  add('homeStartedNext', 'next', `
接力棒传到这儿了，{task}。
下一项，咱们请出{task}。
`, 'buddy');
  add('homeNextCardio', 'next', `
接下来是有氧，{task}。
轮到有氧了，这次是{task}。
换到有氧这项，{task}。
下面这段时间留给{task}。
现在可以转到有氧了，{task}。
接下来练什么有氧？{task}。
`);
  add('homeNextCardio', 'plan', `
今天的有氧安排是{task}。
训练单往下翻，有一项有氧：{task}。
按今天的计划，接下来做{task}。
待会儿的有氧这样排：{task}。
这次训练还安排了有氧：{task}。
`);
  add('homeNextCardio', 'target', `
下一项看时长：{task}。
这段有氧计划做多久？{task}。
有氧这项，先看看目标：{task}。
先跟你对一下有氧时长，{task}。
下一项是{task}，这是计划时长。
`);
  add('homeNextCardio', 'company', `
歇好了再接上这段有氧，{task}。
我先把有氧的安排放这儿：{task}。
有氧什么时候开始由你定，计划是{task}。
不赶时间，准备好再开始{task}。
咱们接着看有氧这段，{task}。
`);
  add('homeNextCardio', 'remaining', `
还有一段有氧没记，{task}。
接着练的话，还有{task}。
没记的项目里还有有氧，{task}。
`);
  add('homeNextCardio', 'log', `
接下来可以记有氧了：{task}。
下一笔留给有氧，计划做{task}。
有氧计划是{task}，结束后照实际记。
`);
  add('homeNextCardio', 'next', `
有氧来接班了，{task}。
给有氧腾个位置，下一项是{task}。
`, 'buddy');
  add('homeNextCardio', 'target', `
这回看表，计划是{task}。
`, 'buddy');
  add('homeNextCardio', 'company', `
我来报时长，你定开场。{task}。
有氧没催你，我先替它报个到：{task}。
`, 'buddy');
  add('homeNextCardio', 'plan', `
今天的有氧菜单就写在这儿：{task}。
`, 'buddy');
  add('homeNextCardio', 'log', `
记事本翻到有氧这页了，{task}。
`, 'buddy');
  add('homeNextCardio', 'next', `
下一站，有氧站。请看站牌：{task}。
`, 'egg');
  add('homeNextCardio', 'plan', `
分针领到了一张节目单：{task}。
`, 'egg');
  add('exSteady', 'log', `
{lift}记好了。
刚记下的是{lift}。
{lift}这项已经有记录了。
这一笔记在{lift}名下了。
{lift}的记录已保存。
训练记录里添了{lift}。
{lift}这一项，已经写进去了。
刚才填的{lift}留好了。
这次的{lift}已记录在内。
给{lift}记上一笔了。
记下来了，是{lift}这项。
{lift}这笔写进日志了。
你填的{lift}已经存好。
本子上已经写下{lift}了。
{lift}这行有内容了。
训练日志收下了这次的{lift}。
{lift}已经落在训练本上了。
关于{lift}，这次的情况记好了。
{lift}在今天的本子里占了一行。
日志里这笔写的是{lift}。
{lift}的那一栏，刚刚记上了。
给{lift}留的这一行填好了。
{lift}这次怎么练的，本子上有了。
翻开这次的记录，能看到{lift}了。
{lift}这笔记在今天这一页。
训练本里，{lift}这项记妥了。
{lift}按你填的记下了。
刚才填的内容，已记在{lift}这栏。
{lift}这次的实际情况留在记录里了。
你给{lift}填的内容已保存。
{lift}记好了，和你填的一样。
{lift}这项，你刚填的都在。
按你刚刚写的，记好了{lift}。
{lift}这回练了多少，已经有记录了。
刚填好的那一笔，记到{lift}里了。
{lift}这项照原样记下了。
这就是你刚留下的记录：{lift}。
{lift}这次的详情已经记下。
记录里留着你刚填的{lift}。
以后想看{lift}，这次有据可查了。
{lift}已记，回头可以再看。
想回顾这次训练，{lift}这笔已经在了。
{lift}存好了，方便以后对照。
下回想起{lift}，有这次的记录可翻。
{lift}这次练得怎样，本子里能查到。
给以后留个参考，{lift}记好了。
{lift}已记，细节可以回头查。
再看今天的记录，就能找到{lift}。
{lift}给下次回顾留了一笔。
哪天想翻翻，{lift}这项已经存下了。
{lift}已记，回顾时看今天这页就行。
这次的{lift}留作参考了。
{lift}不用再填一遍，刚刚记好了。
这笔不用惦记了，{lift}已经存好。
{lift}已有记录，不必再凭记忆回想。
刚才的{lift}记下了，不用另抄一份。
{lift}这项记好了，不怕回头忘了。
今天的{lift}不用补记了。
{lift}已记，细节不用都记在脑子里。
{lift}已存，省了一件要记的事。
{lift}的记录就在这次训练里，不用重写。
怕漏了{lift}？这项已经记上了。
{lift}这栏填过了，不用再来一遍。
不用费心记数字，{lift}已经写下了。
{lift}刚保存好，省得过后再想。
{lift}这次留了底。
刚添进日志的动作是{lift}。
刚在训练本上添了一行，{lift}。
{lift}的训练记录刚刚更新了。
你刚才那笔{lift}已记入日志。
关于这次{lift}，记录已经留好了。
`);
  add('exSteady', 'progress', `
今天的记录里有{lift}了。
{lift}已记在这次训练里。
这次训练添了一笔：{lift}。
{lift}这项，今天已经记过了。
刚写下的{lift}算在本次记录里。
{lift}已列入今天的训练记录。
这回练的{lift}有记录可看了。
{lift}的记录和这次训练放在一起了。
本次已记的动作里有了{lift}。
今天这一页，添上了{lift}。
{lift}这栏已经填好了。
这次训练里，{lift}不再是空白了。
今天练的{lift}，刚刚记上。
待记的少了一项，{lift}记好了。
{lift}已经有了今天这一笔。
这次练到的{lift}，已经有底可查。
`);
  add('exSteady', 'company', `
{lift}我帮你记下了。
收到，{lift}已经记好。
你写的{lift}，我给你留着了。
{lift}这笔交给我，已经存好了。
我把{lift}添进训练记录了。
{lift}的情况我记住了。
这次的{lift}，咱们记下了。
{lift}已记，跟你说一声。
我这儿已经有{lift}的记录了。
给你记好了，刚才这项是{lift}。
我在训练本上写下了{lift}。
{lift}刚记好，放心。
这笔我替你收好了：{lift}。
{lift}记好了，可以歇一会儿。
想缓一缓就歇会儿，{lift}已经记下。
{lift}存好了，不用赶。
刚记下{lift}，先松口气吧。
{lift}在本子里了，想休息就休息。
不急着往下走，{lift}已记好。
{lift}这笔写好了，歇多久你定。
先给自己留点时间，{lift}记下了。
{lift}留好了，按你的节奏来就行。
想停一会儿也行，{lift}已保存。
{lift}记完了，接下来听你的。
{lift}已记，先喝口水也好。
{lift}这笔我替你留在今天的记录里了。
{lift}，这笔咱们就记到这儿。
{lift}我照你说的写好了。
{lift}已记，需要时咱们再翻出来看。
`);
  add('exSteady', 'log', `
{lift}进小本本了。
{lift}有字为证，记上了。
给{lift}留的空位填上啦。
记账啦，这一笔叫{lift}。
{lift}，白纸黑字留下了。
{lift}已入账，回头随你翻。
{lift}在训练本里有座儿了。
{lift}记下了，笔尖先歇会儿。
{lift}在今天的本子上签了个到。
小本本点名，{lift}在册。
{lift}有记录了，省得回头猜。
{lift}写进去了，墨迹还新鲜。
小本本又厚了一点，{lift}已记。
刚给{lift}在日志里安了个家。
`, 'buddy');
  add('exSteady', 'company', `
放心，{lift}这笔我没漏。
你管练，我管记。{lift}写好了。
搭子报个信，{lift}已记。
{lift}交给本子，脑子歇会儿。
你要问我记没记，{lift}在这儿呢。
好记性也能放个假，{lift}已记。
这笔没跑，{lift}记得明明白白。
这回不用默背{lift}了，我记好了。
笔帽盖上了，{lift}已经写好。
我的活儿干完了，{lift}记好啦。
{lift}我收着了，你腾出手歇会儿。
这笔记得够快吧？{lift}已存。
记事员来交差，{lift}已记。
本子归我管，{lift}妥妥记下了。
`, 'buddy');
  add('exSteady', 'log', `
训练本盖了个小章：{lift}已记。
{lift}住进了今天这一页。
收到一封写给未来的信：{lift}已记。
{lift}的记录，夹进时光胶囊了。
沙沙两声，纸上多了{lift}。
{lift}的记录安全着陆。
今天的日历角上写下了{lift}。
叮，{lift}的记录已投进时光信箱。
`, 'egg');
  add('exSteady', 'company', `
铅笔点点头，{lift}写好了。
记事员小熊抱走了{lift}这笔记录。
本子合上又打开，{lift}好好地在呢。
`, 'egg');
  add('exSteady', 'log', `
{lift}，这笔刚存下。
写进这次训练的是{lift}。
{lift}的记录就在你刚填的那一栏。
刚才给{lift}填了什么，日志里都有。
这一行留的是{lift}的实练记录。
{lift}这项，记的是你填的数。
你填到{lift}里的内容都存下了。
这回给{lift}记的数，回头还能看。
{lift}练了多少，刚刚写进去了。
这次练的{lift}，照实记在这儿了。
{lift}这笔收在今天的日志里。
回看这次训练时，找{lift}这行就好。
想对照时，今天的{lift}有记录了。
下回再翻到{lift}，有这一笔可看。
{lift}的细节，留在今天这页供你回看。
给回头翻记录的你留了一笔：{lift}。
再想看这回的{lift}，翻今天这页就有。
{lift}已存，这一笔可以留着对照。
以后要查今天练了什么，{lift}在里头。
这次的数字写在{lift}那一行了。
`);
  add('exSteady', 'progress', `
今天记下的动作里，有{lift}这一项。
{lift}这笔算在今天这次训练里。
练到哪儿记到哪儿，{lift}已存。
刚才记的这一项是{lift}。
{lift}这项从待记变成已记了。
到目前为止，{lift}已经记过了。
{lift}刚添到已记的项目里。
今天这份记录写上了{lift}。
{lift}已记，这一行填上了。
这次有了{lift}这一条记录。
今天练了什么？已记下{lift}。
{lift}在本次训练里已经填过了。
刚才练的{lift}也算在这次记录里了。
本次已记：{lift}。
{lift}这一栏有今天的数了。
翻到今天，能看到刚记的{lift}。
这次的清单里，{lift}已经记上。
{lift}有了这一回的实练记录。
今天这次训练，{lift}这笔没落下。
本次记录刚添的这一行是{lift}。
`);
  add('exSteady', 'company', `
我这边记好的是{lift}。
{lift}，刚才那笔我收到了。
跟你确认一下，{lift}已经存好。
你给的数，我都记在{lift}那栏了。
我把{lift}这笔留给你回头看。
{lift}这一行，咱们照实填好了。
收到你填的{lift}了，已经存下。
{lift}有我帮你记，这笔已经存好了。
{lift}我给你写在今天这页了。
这笔咱们记的是{lift}，回头再看也行。
{lift}记上了，要不要歇会儿？
想歇一歇的话，{lift}这边已经记完了。
这会儿可以缓缓，{lift}我记着了。
{lift}收到了，留点时间给自己吧。
刚把{lift}记下，咱们不赶时间。
{lift}给你存好了，慢慢来。
先告诉你一声，{lift}这行填上了。
{lift}记妥了，想看时咱们再看。
我这儿留着{lift}这笔，数字不用背。
你按自己的节奏练，{lift}我记好了。
`);
  add('exSteady', 'log', `
{lift}已记，省得过后再补这一笔。
刚刚存了{lift}，不用另外记数字。
{lift}这行有记录，不用靠回想了。
这笔已经写下，不必再抄{lift}了。
{lift}的数都在，回头不用猜。
{lift}记录好了，这一栏不用再填。
要是惦记刚才那笔，{lift}已存。
{lift}记进本子了，细节留给回顾。
不用等练完再补，{lift}这笔有了。
{lift}已记，想核对时就看这一行。
`);
  add('exSteady', 'company', `
搭子还在，{lift}也在本子上了。
{lift}记好啦，搭子放下笔了。
这回我当你的记性，{lift}已存。
{lift}这笔我接住了，已经写好。
我来报账，{lift}这一笔在这儿。
`, 'buddy');
  add('exSteady', 'log', `
{lift}在小本子里报到啦。
刚落笔，写的是{lift}。
本子上刚多了几个字：{lift}已记。
记性放一边，本子里有{lift}。
把{lift}交给纸笔，这回记好啦。
`, 'buddy');
  add('exUpgrade', 'next', `
{lift}记好了，下次计划加到 {nextWeight}。
这笔已记，下回练{lift}用 {nextWeight}。
这次记下了，下次的重量是 {nextWeight}。
{lift}已保存，下一次安排的是 {nextWeight}。
刚记好这项，下次会加到 {nextWeight}。
{lift}这次有记录了，下回看 {nextWeight}。
记录已留好，下次练这项加到 {nextWeight}。
这回的{lift}记下了，下回计划用 {nextWeight}。
已记，下次再练就排到 {nextWeight} 了。
{lift}记录在内，下次加重到 {nextWeight}。
这项存好了，再练时的计划是 {nextWeight}。
{lift}刚刚记好，下一回是 {nextWeight}。
本次已记，下次这项加重，用 {nextWeight}。
下次加到 {nextWeight}，这次的{lift}已记好。
下回练这项用 {nextWeight}，今天这笔存好了。
下次是 {nextWeight}。刚才填的已经记下。
下次{lift}排到 {nextWeight} 了，本次已记。
下回计划加重到 {nextWeight}，这次记录已留好。
再练时看 {nextWeight}，这回的情况记好了。
下次练{lift}试试 {nextWeight}。这笔已记。
下次的重量定在 {nextWeight}，今天的已存。
下回轮到 {nextWeight} 了，这次已记入日志。
下次安排的是 {nextWeight}，{lift}这笔记好了。
下次目标升到 {nextWeight}。本次记录已保存。
再练{lift}时计划用 {nextWeight}，这回记下了。
下次照计划加到 {nextWeight}，这笔已存好。
已记。等再练{lift}，计划是 {nextWeight}。
{lift}这次的已存，下回看这个重量：{nextWeight}。
刚才这项记好了，下次再碰到它就用 {nextWeight}。
`);
  add('exUpgrade', 'plan', `
记录写好了，下次计划里是 {nextWeight}。
{lift}已记，下次按计划往上加到 {nextWeight}。
今天这笔留好了，下回安排加重至 {nextWeight}。
{lift}记进去了，下次计划重量调到 {nextWeight}。
刚存好，按计划下回用 {nextWeight}。
这次的{lift}记好了，下次计划加重，用 {nextWeight}。
这项记下了，计划把下次重量提到 {nextWeight}。
{lift}已记，下回训练单上会写 {nextWeight}。
本次记录已保存，下次的安排是加到 {nextWeight}。
{lift}这一笔已记，下次排的是 {nextWeight}。
这回存好了，下回计划里的重量升到 {nextWeight}。
{lift}刚写进记录，下次计划已排到 {nextWeight}。
记录有了，下次按 {nextWeight} 安排。
{lift}记好了。下次用多重？{nextWeight}。
这笔已存。再练怎么排？计划加到 {nextWeight}。
{lift}有记录了，下回的计划也有了：{nextWeight}。
已经记下。下次练这项，重量往上调到 {nextWeight}。
{lift}这项记完了，下回排了 {nextWeight}。
记好了。下回加到多少？{nextWeight}。
{lift}这笔已存，下次加重，计划是 {nextWeight}。
记录留好了。说到下次，计划用 {nextWeight}。
{lift}记下了。再练这项，计划重量是 {nextWeight}。
这次已记，下一次有个变化：加到 {nextWeight}。
刚记完{lift}，下回计划里的重量是 {nextWeight}。
这回有记录，下回有安排：{nextWeight}。
本次记好。下次练到这项，计划加至 {nextWeight}。
本次已存，下一回的{lift}计划加到 {nextWeight}。
`);
  add('exUpgrade', 'target', `
{lift}已记，下次目标是 {nextWeight}。
这次记好了，下一次把目标放在 {nextWeight}。
记下{lift}了，下回的目标重量是 {nextWeight}。
这笔存好了，下次瞄准 {nextWeight}。
{lift}写好了，下次的目标往上调到 {nextWeight}。
本次有记录了，{nextWeight} 是下次的目标。
记录已收好，下次练{lift}以 {nextWeight} 为目标。
这回已记，下回试试 {nextWeight}。
{lift}存好了，再练这项的目标是 {nextWeight}。
今天的记下了，下次计划尝试 {nextWeight}。
{lift}记在本上了，下次目标加到 {nextWeight}。
记录里有这次了，下回可以试试 {nextWeight}。
这项已记，下次的重量目标定在 {nextWeight}。
记好这次了，下回的参考重量是 {nextWeight}。
这回写好了，下次试多重？{nextWeight}。
训练本上有这笔了，下回的目标提到 {nextWeight}。
{lift}记下了，新的目标留给下次：{nextWeight}。
`);
  add('exUpgrade', 'company', `
我记下了，下次{lift}计划用 {nextWeight}。
收到，已记好。下次加到 {nextWeight}。
{lift}我帮你存好了，下次看 {nextWeight}。
跟你报一声，记录已存，下回是 {nextWeight}。
这笔我收好了，下次计划加到 {nextWeight}。
{lift}记好了，咱们下回试 {nextWeight}。
给你记上了，下次这项安排 {nextWeight}。
我把这回的存下了，下回计划用 {nextWeight}。
{lift}已记，先告诉你下回的重量：{nextWeight}。
这次记好了，咱们对对下回的计划：{nextWeight}。
你填的我记好了，下回加重到 {nextWeight}。
{lift}这笔咱们记下了，下次是 {nextWeight}。
已经帮你留好记录，下次练这项用 {nextWeight}。
{lift}已存，{nextWeight} 留到下回再试。
这笔记好了，{nextWeight} 是下一次的事。
先歇会儿吧，记录已存，下次排的是 {nextWeight}。
{lift}记下了，等下次再加到 {nextWeight}。
今天这项已记，等下回再练时加到 {nextWeight}。
{lift}记录收好了，下次试 {nextWeight} 就行。
这回已存，咱们先看看下回的目标：{nextWeight}。
{lift}记好了，下次加到 {nextWeight}，不急。
今天的存好了，{nextWeight} 是给下次排的。
给你留了这次的记录，下回可以试 {nextWeight}。
{lift}已记，顺带报个下次的重量：{nextWeight}。
这项记好了，先看一眼下次的安排：{nextWeight}。
收到你的记录了，下回{lift}加到 {nextWeight}。
`);
  add('exUpgrade', 'log', `
{lift}已写进训练本，下回加到 {nextWeight}。
今天的记录里添了一笔，下次重量是 {nextWeight}。
{lift}这栏填好了，下次重量调到 {nextWeight}。
刚才填的已保存，下回练这项看 {nextWeight}。
本子上记了{lift}，下次安排加到 {nextWeight}。
刚写好这次的记录，下次计划用 {nextWeight}。
{lift}已记入日志，下次排到 {nextWeight}。
按你填的记好了，下次目标调到 {nextWeight}。
这次的{lift}留底了，下回计划是 {nextWeight}。
训练记录更新了，下回这项要加到 {nextWeight}。
{lift}记在今天这页了，下次用 {nextWeight}。
这回怎么练的都记下了，下次目标 {nextWeight}。
这笔已入训练日志，下次再练是 {nextWeight}。
{lift}存进本次记录了，再练时加到 {nextWeight}。
{lift}这行记完了，下次计划用到 {nextWeight}。
`);
  add('exUpgrade', 'progress', `
{lift}刚刚存好，下次往上加，目标 {nextWeight}。
这次记下，下次加重。新目标是 {nextWeight}。
记录已更新，下次加重，目标定为 {nextWeight}。
`);
  add('exUpgrade', 'next', `
记好了，{nextWeight} 在下回等你。
{lift}已记，下回请 {nextWeight} 上场。
{lift}已存，{nextWeight} 下回见。
{lift}记好了，给下次的 {nextWeight} 留个位。
记好了，{nextWeight} 别抢跑，下次才轮到你。
记好了，合上本子前报个数，下次用 {nextWeight}。
这笔没漏，下回还要加点，计划是 {nextWeight}。
`, 'buddy');
  add('exUpgrade', 'company', `
这笔归我记，{nextWeight} 归下次。存好啦。
本子我收好了，先报个下次的数：{nextWeight}。
记事搭子来交差，记好了，下回 {nextWeight}。
我这儿记好了，提前剧透一下，下回 {nextWeight}。
{lift}我记住了，下次的 {nextWeight} 也报给你。
{lift}记完，我来给下次报个幕：{nextWeight}。
记好了，咱俩对个数，下回是 {nextWeight}。
替你记好啦，下回的重量也打听到了：{nextWeight}。
`, 'buddy');
  add('exUpgrade', 'plan', `
{lift}记上了，下回菜单换成 {nextWeight}。
这回进了本子，下回排上了 {nextWeight}。
记下了，顺手瞄了眼下次的计划：{nextWeight}。
这次存好了，下回训练单上见，{nextWeight}。
记好咯，下一回轮到 {nextWeight} 值班。
{lift}进本了，{nextWeight} 进了下次的计划。
`, 'buddy');
  add('exUpgrade', 'target', `
记好啦，猜猜下回多重？{nextWeight}。
这笔稳稳在本上，下次的靶心是 {nextWeight}。
这笔入账，下回目标往上一挪，{nextWeight}。
{lift}已记，先跟下次的 {nextWeight} 打个招呼。
`, 'buddy');
  add('exUpgrade', 'log', `
{lift}落笔，下次加重到 {nextWeight}。
小本本写着呢，{lift}已记，下次加到 {nextWeight}。
这回白纸黑字记下了，下回加到 {nextWeight}。
`, 'buddy');
  add('exUpgrade', 'next', `
这集已记，下一集预告：{nextWeight}。
本次已记，下次的入场券上印着 {nextWeight}。
记录已存，{nextWeight} 在下次的候场区热身。
叮，记录已收，下次的车票开往 {nextWeight}。
`, 'egg');
  add('exUpgrade', 'log', `
{lift}已记，书签夹在下次的 {nextWeight} 上。
`, 'egg');
  add('exUpgrade', 'plan', `
记录落袋，下次的重量藏在信封里：{nextWeight}。
{lift}已存，下次的站牌写着 {nextWeight}。
{lift}已记，下回的节目单揭晓：{nextWeight}。
`, 'egg');
  add('exUpgrade', 'company', `
纸飞机送来回信：已记，下回加到 {nextWeight}。
本子小声说，记好了，下回是 {nextWeight}。
`, 'egg');
  add('exUpgrade', 'target', `
已记。望远镜里，下次的目标是 {nextWeight}。
`, 'egg');
  add('exUpgrade', 'next', `
再轮到{lift}，计划是 {nextWeight}。这次已记。
这项记上了。下回多重？{nextWeight}。
今天这笔已存，下次练到这里用 {nextWeight}。
{lift}下次是 {nextWeight}，刚才的已记。
等到下回再练，重量是 {nextWeight}。这次存好了。
这笔有记录了，{nextWeight} 留给下一回。
{lift}已记。下次再见到这项，看 {nextWeight}。
下回该用多少？{nextWeight}。今天的已记好。
这回记进去了，下一回练这项是 {nextWeight}。
{lift}这笔留好了。再练时会排到 {nextWeight}。
下次再练，换成 {nextWeight}。刚才这笔已存。
今天的数记下了，下回看这个数：{nextWeight}。
`);
  add('exUpgrade', 'plan', `
{lift}已记。看下回的课表：{nextWeight}。
下次计划有变，调到 {nextWeight}。本次已记。
这笔记好了。课表上，下次是 {nextWeight}。
再排到{lift}时计划用 {nextWeight}，这次已存。
上调到 {nextWeight} 是下次的安排，今天已记。
今天的{lift}写下了，下回课表上是 {nextWeight}。
下次怎么排？{nextWeight}。这次已记入训练本。
记录已存。按课表，下回加到 {nextWeight}。
{lift}这次记好了，下次计划里换成 {nextWeight}。
这项刚记下，顺便看看下次计划：{nextWeight}。
训练单上这项下次排 {nextWeight}。这笔记好了。
刚给{lift}留了记录，下次安排用 {nextWeight}。
`);
  add('exUpgrade', 'target', `
下次的目标是 {nextWeight}，这回照实记好了。
{lift}这项已记，下一回看新目标：{nextWeight}。
今天这笔已存。下次想试多重？计划是 {nextWeight}。
本次已记，给下回的参考是 {nextWeight}。
{lift}下回以 {nextWeight} 为目标。今天记下了。
下一次练这项，目标改为 {nextWeight}。本次已存。
这回的数记好了。下回目标多少？{nextWeight}。
记过{lift}了，再练时可参考 {nextWeight}。
这笔记下了，下次有个新目标：{nextWeight}。
下回的目标重量调到 {nextWeight}，这次已留底。
{lift}已存。下次练多重，先看看目标：{nextWeight}。
这项有记录了，下次计划试的重量是 {nextWeight}。
`);
  add('exUpgrade', 'company', `
我来报下回的安排：{nextWeight}。这回记好了。
{lift}给你记上了。下次咱们看 {nextWeight}。
你这笔我存下了，再练这项计划用 {nextWeight}。
下回再试 {nextWeight} 吧，这次我帮你记好了。
{lift}记好了，咱们下次再加到 {nextWeight}。
这回我照实记下。下回的参考给你：{nextWeight}。
先歇歇，{lift}已记。下次计划是 {nextWeight}。
下次计划用 {nextWeight}，今天这笔我替你留着。
刚帮你记了{lift}，也报个下次的数：{nextWeight}。
这项我记完了。想看看下次吗？{nextWeight}。
等下回咱们再看 {nextWeight}，这回已经存下。
我这边已记好。下次轮到这项，计划加到 {nextWeight}。
`);
  add('exUpgrade', 'log', `
今天用了多重，已照实记下。下次计划用 {nextWeight}。
{lift}已留在日志里，下回练时看 {nextWeight}。
刚才那行填上了。下次这项排 {nextWeight}。
你写的数已记下，下次计划里的数是 {nextWeight}。
{lift}这次有底可查了，下一回用 {nextWeight}。
下次计划是 {nextWeight}，本子里已记好这次。
这一笔记的是{lift}。再练时计划加到 {nextWeight}。
今天这页写好了。下回练到这项是 {nextWeight}。
{lift}刚存进记录，下次的参考是 {nextWeight}。
下回安排 {nextWeight}。今天填了多少都记下了。
这项的记录可回看了，下次计划调到 {nextWeight}。
训练本里留了这一笔。下回用多重？{nextWeight}。
`);
  add('exUpgrade', 'progress', `
{lift}这回已记，下回计划往上加到 {nextWeight}。
下次这项加重到 {nextWeight}，今天的数已存。
记录有了。下回计划加重，用 {nextWeight}。
{lift}已写下。下回加重，目标是 {nextWeight}。
加重留给下次，计划用 {nextWeight}。本次已记。
这笔已存。再练时加到多少？{nextWeight}。
下次{lift}的重量会上调到 {nextWeight}。这次记好了。
今天照实记好了，计划下回加到 {nextWeight}。
这项已记，下回计划把重量加到 {nextWeight}。
{lift}的记录有了，下次上调至 {nextWeight}。
已记。下次要调的是重量，计划加到 {nextWeight}。
下回加重的目标是 {nextWeight}，这回写进记录了。
`);
  add('exUpgrade', 'company', `
记好啦，我多报一个数：下回 {nextWeight}。
{lift}这笔我接了，下回轮到 {nextWeight}。
下回 {nextWeight}，搭子先报个信。这次已记。
这笔我记好啦，下次的数你先瞧：{nextWeight}。
`, 'buddy');
  add('exUpgrade', 'next', `
{lift}进账，下次请 {nextWeight} 接班。
这回写好了，下回的主角是 {nextWeight}。
{nextWeight} 排在下次，今天这笔已入账。
小本子记好啦，预告一下：下回加到 {nextWeight}。
`, 'buddy');
  add('exCardio', 'log', `
{lift}这项有氧记好了。
刚记下的有氧是{lift}。
{lift}的有氧记录已保存。
有氧这栏填好了，记的是{lift}。
你刚填的{lift}已经留在记录里了。
{lift}写进训练日志了。
按你填的，记好了这段{lift}。
刚才这段{lift}留好记录了。
{lift}有记录了，以后可以回头看。
有氧记下了，{lift}这项不用重填。
{lift}这回的记录留作参考了。
这笔有氧记在{lift}名下了。
{lift}的详情已经记在本子里。
这次的{lift}有记录可查了。
`);
  add('exCardio', 'progress', `
今天的有氧记录里有{lift}了。
{lift}已经记在这次训练里。
这次的有氧添了一笔：{lift}。
今天这一页，{lift}已经写进去了。
训练本上多了一段有氧，{lift}。
{lift}这行填好了，有氧已记。
`);
  add('exCardio', 'company', `
{lift}这段我帮你记下了。
收到，{lift}这段存好了。
{lift}这笔不用惦记了，已经记上。
我把{lift}记在有氧这栏了。
{lift}这段存好了，想歇会儿就歇会儿。
{lift}已经收好，接下来听你的。
跟你说一声，{lift}这项已记。
`);
  add('exCardio', 'log', `
{lift}在有氧这页签了到。
有氧这笔入账啦，{lift}。
{lift}这段有氧，白纸黑字记下了。
{lift}在训练本里占了个座。
`, 'buddy');
  add('exCardio', 'company', `
你管练，我管写。{lift}记好了。
{lift}交给小本本了，放心。
记事搭子没掉队，{lift}存好了。
`, 'buddy');
  add('exCardio', 'log', `
有氧电台收到来信，{lift}已记。
{lift}这段有氧，装进今天的信封了。
`, 'egg');

  return { pools: pools, fingerprint: fingerprint };
});
