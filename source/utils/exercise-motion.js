// 220 × 180 正交投影。每个动作返回关节和随动器械，不依赖 DOM 或随机状态。
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./exercise-guide'));
  else root.GZExerciseMotion = factory(root.GZExerciseGuide);
})(typeof window !== 'undefined' ? window : this, function (Guide) {
  'use strict';

  const ink = '#141414', near = '#1F2428', far = '#9CA3AF', steel = '#CBD0D8', pad = '#EBEBEF';
  const rust = '#E06A3C', floor = 169;
  const motions = Object.create(null);
  const round = n => Math.round(n * 10) / 10;
  const add = ([x, y], dx, dy) => [x + dx, y + dy];
  const mirror = ([x, y]) => [220 - x, y];
  const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
  const polar = (a, length, degrees) => {
    const r = degrees * Math.PI / 180;
    return add(a, length * Math.cos(r), length * Math.sin(r));
  };
  // 已知两端（例如固定脚掌和移动的髋），用等长两杆求关节，防止中途缩腿。
  function joint(a, b, length, side) {
    const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1;
    const k = side * Math.sqrt(Math.max(0, length * length - d * d / 4)) / d;
    return add(mix(a, b, .5), -dy * k, dx * k);
  }
  const xy = p => p.map(round).join(',');
  function line(a, b, w = 2, c = ink) {
    return `<path d="M${xy(a)}L${xy(b)}" stroke="${c}" stroke-width="${w}"/>`;
  }
  function disc([x,y], r, fill, stroke = 'none') {
    return `<circle cx="${round(x)}" cy="${round(y)}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="1.6"/>`;
  }
  const cushion = (a,b,w = 8) => line(a,b,w + 3) + line(a,b,w,pad);
  const post = (x,y) => line([x,y],[x,floor]) + line([x-10,floor],[x+10,floor],3);
  const bench = (a,b) => post(a[0]+4,a[1]) + post(b[0]-4,b[1]) + cushion(a,b);
  const seat = ([x,y], back = 0) => post(x,y+12) + cushion([x-13,y+12],[x+24,y+12]) +
    (back ? cushion([x-12,y+5],[x-12-back,y-43]) : '');
  const plate = (p,r = 12) => disc(p,r,steel,ink) + disc(p,r*.65,pad,ink) + disc(p,2.4,ink);
  function bar(p, span = 26, ez = false) {
    let out = ez ? '' : line(add(p,-span-6,0),add(p,span+6,0),3);
    if (ez) {
      for (const d of [-1,1]) {
        const bend = add(p,10*d,-4);
        out += line(p,bend,3) + line(bend,add(p,span*d,0),3);
      }
    }
    for (const d of [-1,1]) out += cushion(add(p,span*d,-8),add(p,span*d,8),5);
    return out;
  }
  function db(p, angle = 0) {
    const a = polar(p,7,angle), b = polar(p,-7,angle);
    const end = q => cushion(polar(q,-4,angle+90),polar(q,4,angle+90),4);
    return line(a,b,3) + end(a) + end(b);
  }
  function tower(x,y,handle) {
    let out = post(x,18) + line([x-6,20],[x-6,158],2,steel);
    for (let i=0; i<5; i++) out += cushion([x-8,157-6*i],[x+7,157-6*i],3);
    return out + line([x,y],handle,1.6) + disc([x,y],5,pad,ink) + disc([x,y],1.5,ink);
  }
  function rack(x, smith) {
    return post(x,32) + line([x,65],[x+9,65]) + line([x+9,65],[x+9,60]) +
      (smith ? post(x+58,32) + line([x,32],[x+58,32]) + line([x+29,32],[x+29,166],3,far) : '');
  }
  const hanging = () => post(50,33) + post(170,33) + line([50,33],[170,33],4);
  const weightBelt = h => line(h,add(h,0,27)) + plate(add(h,0,27),9);

  // 侧面默认远肢略后移；正面以 x=110 镜像。单侧训练可以单独指定远肢。
  function body(s,h,k,a,e,w,opts) {
    return Object.assign({s,h,k,a,e,w,back:'',prop:'',foot:add(a,11,4)},opts);
  }
  function front(s,h,k,a,e,w,opts) {
    return body(s,h,k,a,e,w,Object.assign({front:true},opts));
  }
  function figure(p, target, t) {
    const {s,h,k,a,e,w,front:f} = p;
    const head = p.head || mix(s,h,-.45);
    const shoulder = f ? add(s,12,0) : s, hip = f ? add(h,6,0) : h;
    const offset = q => f ? mirror(q) : add(q,-9,-2);
    const color = `rgb(${[140,207,169].map((v,i) => Math.round(v+([91,184,135][i]-v)*t)).join(',')})`;
    function muscle(zone,from,to,width) {
      if (!target.includes(zone)) return '';
      const a = mix(from,to,.17), b = mix(from,to,.7);
      return `<g opacity="${(.52+.48*t).toFixed(2)}">${line(a,b,width,color)}${line(a,b,1.6,'#2D8A5B')}</g>`;
    }
    const leg = (u,v,z,foot,c) => line(u,v,13,c) + line(v,z,9,c) + line(z,foot,7,c);
    const arm = (u,v,z,c) => line(u,v,9,c) + line(v,z,7,c) + disc(z,4.4,c);
    const fa = p.fa || offset(a);
    let out = leg(offset(hip),p.fk || offset(k),fa,p.ffoot || (p.fa ? add(fa,10,4) : offset(p.foot)),far) +
      arm(offset(shoulder),p.fe || offset(e),p.fw || offset(w),far);
    out += line(s,head,10,near) + disc(head,10.5,near) +
      line(h,s,f ? 23 : 19,near) + line(mix(h,s,.5),s,f ? 32 : 23,near);
    // 正面胸背与侧面腹、背分区；沿躯干法线偏移以兼容仰卧与俯身。
    const lateral = (q,d) => add(q,(h[1]-s[1])*d/44,(s[0]-h[0])*d/44);
    out += muscle('胸',lateral(s,6),lateral(mix(s,h,.5),6),10) +
      muscle('背',lateral(s,-6),lateral(h,-6),9) + muscle('腹',lateral(mix(s,h,.35),6),lateral(h,6),8) +
      muscle('斜方',mix(s,head,.38),shoulder,8);
    if (f) out += muscle('胸',add(s,-7,0),add(s,-7,21),10) + muscle('背',add(s,6,0),add(h,6,0),9);
    out += leg(hip,k,a,p.foot,near) + muscle('股',hip,k,8) + muscle('腿后',k,hip,7) +
      muscle('小腿',k,a,6) + muscle('臀',h,mix(hip,k,.32),12);
    out += arm(shoulder,e,w,near) + muscle('臂',shoulder,e,6) + muscle('肩',shoulder,mix(shoulder,e,.42),9);
    if (f) out += muscle('肩',mirror(shoulder),mirror(mix(shoulder,e,.42)),9) +
      muscle('股',mirror(hip),mirror(k),8) + muscle('斜方',mix(s,head,.38),mirror(shoulder),8);
    return out + p.prop;
  }
  function arrow(a,b,curve) {
    const c = curve || mix(a,b,.5);
    const angle = Math.atan2(b[1]-c[1],b[0]-c[0])*180/Math.PI;
    return `<path d="M${xy(a)}Q${xy(c)} ${xy(b)}" stroke="${rust}" stroke-width="1.8" stroke-dasharray="4 4"/>` +
      line(b,polar(b,6,angle+145),2,rust) + line(b,polar(b,6,angle-145),2,rust);
  }
  // t=0 拉长位，t=1 收缩位。轨迹独立于时间，静帧也能看清发力方向。
  function register(names, target, path, pose, options = {}) {
    names.split(' ').forEach((name,i) => {
      const g = Guide.get(name);
      if (g.fallback) throw new Error('缺少图解：'+name);
      motions[g.motionId] = Object.assign({
        target, path:arrow(...path), pose:(t,alternate) => pose(t,i,alternate), tempo:g.tempo
      },options);
    });
  }

  register('杠铃深蹲 前蹲 箱式深蹲 泽奇深蹲 史密斯深蹲 高脚杯深蹲','股臀',[[157,101],[157,53]],(t,i) => {
    const box = i===2, smith = i===4, goblet = i===5, low = i===3;
    const a = [smith ? 127 : 110,162];
    const h = mix([[79,131],[87,132],[74,127],[84,132],[88,130],[88,133]][i],[106,94],t);
    const s = mix([[111,99],[100,90],[106,95],[100,90],[108,91],[103,91]][i],[108,50],t);
    const k = joint(h,a,34,-1);
    const e = i===1 ? add(s,26,-2) : low ? add(s,16,17) : goblet ? add(s,12,22) : add(s,-15,17);
    const w = i===1 ? add(s,7,-4) : low ? add(s,29,-1) : goblet ? add(s,20,3) : add(s,-3,-4);
    const anchor = low ? e : w;
    return body(s,h,k,a,e,w,{
      head:add(s,7, -20),back:(goblet ? '' : rack(smith ? 76 : 62,smith)) + (box ? bench([47,140],[87,140]) : ''),
      prop:goblet ? db(w,90) : bar(anchor,22)
    });
  });
  register('保加利亚分腿蹲 哑铃分腿蹲 哑铃弓步蹲 杠铃弓步','股臀',[[172,122],[172,78]],(t,i) => {
    const step = i>=2, rear = i===0, loaded = i===3;
    const h = mix([105,130],[step ? 83 : 116,100],t), s = add(h,9,-43);
    const a = [step ? 143-55*t : 143,162], fa = [rear ? 53 : 70,rear ? 124 : 156];
    const w = loaded ? add(s,-4,-3) : add(s,0,46);
    return body(s,h,joint(h,a,34,-1),a,loaded ? add(s,-16,17) : add(s,0,23),w,{
      fa,fk:joint(h,fa,34,-1),ffoot:add(fa,rear ? -12 : 10,rear ? 3 : 9),
      back:rear ? bench([29,134],[66,134]) : db(add(w,-10,-2)),prop:loaded ? bar(w) : db(w)
    });
  });
  register('传统硬拉 罗马尼亚硬拉 直腿硬拉 赤字硬拉 架上拉 六角杠硬拉 哑铃罗马尼亚硬拉 杠铃早安式',
    '臀腿后',[[167,146],[167,94]],(t,i) => {
      const deficit = i===3 ? 8 : 0, trap = i===5, dbell = i===6, good = i===7;
      const a = [106,162-deficit];
      const h = mix([[79,124],[79,104],[87,98],[77,123],[85,104],[88,128],[81,104],[78,104]][i],[106,94-deficit],t);
      const angle = [-21,-19,-6,-19,-37,-28,-25,-16][i];
      const s = polar(h,45,angle+(-87-angle)*t);
      const w = good ? add(s,-6,-3) : [trap ? 110 : 120,s[1]+46];
      const e = good ? add(s,-17,14) : mix(s,w,.5);
      let back = deficit ? cushion([76,164],[133,164],6) : '';
      if (i===4) back = post(64,56) + line([64,131],[144,131],4);
      if (good) back = rack(55,false);
      let prop = good ? bar(w) : dbell ? db(w) : plate(w,14) + line(add(w,-4,0),add(w,4,0),3);
      if (trap) prop = line(add(w,-29,7),add(w,29,7),4) + line(w,add(w,0,7)) + plate(add(w,30,7),10) + plate(add(w,-30,7),10);
      return body(s,h,joint(h,a,34,-1),a,e,w,{back,prop});
    });
  register('相扑硬拉','股臀',[[193,148],[193,97]],t => {
    const h = [110,136-36*t], s = add(h,0,-34-10*t), w = add(s,16,46);
    return front(s,h,[158-22*t,126],[151,162],add(s,14,23),w,{
      prop:bar([110,w[1]],57),foot:[164,165]
    });
  });
  register('臀推 臀桥','臀',[[106,140],[106,105]],(t,i) => {
    const s = i ? [62,156] : [62,122], h = polar(s,46,i ? -22*t : 39*(1-t));
    const a = [145,162], w = i ? [106,164] : h;
    return body(s,h,joint(h,a,35,-1),a,mix(s,w,.52),w,{
      head:add(s,-19,-3),back:i ? '' : bench([27,135],[66,135]),prop:i ? '' : plate(h)
    });
  },{lift:32});
  register('山羊挺身','臀背',[[176,128],[163,62],[190,87]],t => {
    const h = [109,104], s = polar(h,45,42-87*t);
    return body(s,h,[86,128],[63,152],add(s,6,20),add(s,-11,6),{
      back:line([45,168],h,5,steel)+post(105,111)+cushion([88,129],[108,108])+disc([63,145],7,pad,ink)
    });
  });
  register('绳索后踢','臀',[[92,148],[37,115],[52,147]],t => {
    const h = [110,95], a = polar(h,65,98+42*t);
    return body([139,60],h,mix(h,a,.48),a,[160,73],[181,67],{
      fk:[119,129],fa:[110,162],back:tower(181,151,a),prop:disc(a,5,steel,ink)
    });
  });

  register('腿举 腿举提踵','股',[[149,88],[185,52]],(t,i) => {
    const h = [88,140], a = i ? [137,91] : mix([115,113],[137,91],t);
    const foot = polar(a,13,i ? -105+66*t : -86);
    const p = add(foot,4,-3);
    return body([55,107],h,joint(h,a,35,-1),a,[55,130],[76,145],{
      foot,back:line([68,165],[193,40],4,steel)+post(79,144)+cushion([43,110],[88,155])+
        cushion(add(p,-23,-23),add(p,23,23))+plate(add(p,22,17),9)
    });
  });
  motions.leg_press_calf_raise.target = '小腿';
  register('哈克深蹲','股',[[61,89],[30,58]],t => {
    const h = mix([112,134],[85,107],t), s = add(h,-31,-31), a = [129,158];
    return body(s,h,joint(h,a,34,-1),a,add(s,2,22),add(s,12,2),{
      back:line([21,57],[127,163],4,steel)+cushion(add(s,-11,5),add(h,-11,5))+
        cushion(add(s,-8,0),add(s,6,-14))+cushion([125,168],[167,126]),foot:[140,152]
    });
  });
  register('坐姿腿弯举 坐姿腿屈伸 单腿腿屈伸','股',[[164,148],[180,112],[180,137]],(t,i) => {
    const h = [85,121], k = [122,121], a = polar(k,36,4+96*(i ? 1-t : t));
    return body([82,77],h,k,a,[77,102],[87,123],{
      fa:i===2 ? [108,158] : null,foot:polar(a,12,96*(i ? 1-t : t)-65),
      back:seat(h,5)+line(k,a,4,steel)+disc(k,6,pad,ink),
      prop:disc(add(a,i ? 6 : -6,-3),7,pad,ink)
    });
  });
  motions.seated_leg_curl.target = '腿后';
  motions.seated_leg_curl.path = arrow([180,112],[164,148],[180,137]);
  register('俯卧腿弯举','腿后',[[47,124],[75,72],[37,81]],t => {
    const k = [88,118], a = polar(k,36,170+114*t);
    return body([165,119],[123,111],k,a,[180,135],[157,145],{
      head:[185,117],back:bench([91,130],[177,130])+line(k,a,4,steel),prop:disc(add(a,0,-6),7,pad,ink)
    });
  });
  register('腿外展 腿内收','臀',[[130,99],[159,99]],(t,i) => {
    const x = 122+35*(i ? 1-t : t), k = [x,127], a = [x,160];
    const block = add(k,i ? -7 : 7,0);
    return front([110,65],[110,109],k,a,[130,88],[139,109],{
      back:seat([110,109])+cushion([110,100],[110,56],26)+line([110,125],block,5,steel)+line([110,125],mirror(block),5,steel),
      prop:cushion(block,add(block,0,12))+cushion(mirror(block),add(mirror(block),0,12))
    });
  });
  motions.hip_adduction.target = '股';
  motions.hip_adduction.path = arrow([159,99],[130,99]);
  register('提踵 坐姿提踵','小腿',[[151,159],[151,143]],(t,i) => {
    const a = [117,158-12*t], k = add(a,0,-33), h = i ? [81,124] : add(k,0,-33), s = add(h,0,-43);
    const p = i ? k : s;
    return body(s,h,k,a,add(s,18,16),add(p,i ? -3 : 14,-4),{
      foot:[129,156],back:post(61,23)+line([61,p[1]-9],add(p,0,-9),4,steel)+
        cushion(add(p,-12,-10),add(p,8,-10)) + cushion([125,164],[143,164],6)+(i ? seat(h) : '')
    });
  });

  // 卧姿共享凳面与落脚点。窄握的肘更贴身；暂停版在底部加长停留。
  register('平板卧推 暂停卧推 窄距卧推 上斜卧推 史密斯卧推 哑铃卧推 上斜哑铃卧推 仰卧臂屈伸 仰卧哑铃臂屈伸',
    '胸',[[136,96],[136,49]],(t,i) => {
      const incline = i===3 || i===6, smith = i===4, narrow = i===2;
      const dumbbell = [5,6,8].includes(i), extension = i>=7;
      const h = [118,118], s = incline ? [79,95] : [73,118];
      let w = add(s,smith ? 10 : (narrow ? 19 : 10)*(1-t),-16-32*t);
      let e = joint(s,w,24,1);
      if (extension) {
        e = add(s,-5,-24);
        w = polar(e,24,177+83*t);
      }
      const fw = add(w,-14+6*t,-4);
      let back = bench(incline ? [47,89] : [44,130],[118,130]) + cushion([115,130],[145,130]);
      if (dumbbell) back += db(fw);
      else if (!extension) back += rack(smith ? 54 : 38,smith);
      return body(s,h,[152,128],[157,162],e,w,{
        fw,fe:add(e,-21,-5),back,prop:dumbbell ? db(w,extension ? 75 : 0) : bar(w,narrow || extension ? 17 : 29,extension)
      });
    },{lift:13});
  motions.paused_bench_press.pause = .31;
  motions.close_grip_bench.target = '臂胸';
  for (const id of ['skull_crusher','lying_db_extension']) {
    motions[id].target = '臂';
    motions[id].path = arrow([30,100],[58,54],[24,65]);
  }
  register('坐姿器械推胸 胸部支撑划船 坐姿划船','胸',[[112,53],[153,53]],(t,i) => {
    const cable = i===2, s = [92,76], h = [91,120];
    const w = [104+36*(i ? 1-t : t),81+(i ? 18 : 0)];
    let back = seat(h,i ? 0 : 4);
    if (cable) back += tower(185,117,w) + cushion([151,163],[168,139]);
    else back += post(171,34) + line([171,34],w,4,steel) + (i ? cushion([105,78],[105,100]) : '');
    return body(s,h,cable ? [126,127] : [125,121],cable ? [154,151] : [132,162],
      joint(s,w,25,1),w,{back,prop:line(add(w,0,-8),add(w,0,8),4)});
  });
  for (const id of ['chest_supported_row','seated_cable_row']) {
    motions[id].target = '背';
    motions[id].path = arrow([154,65],[116,65]);
  }
  register('双杠臂屈伸 负重双杠臂屈伸','胸臂',[[161,97],[161,53]],(t,i) => {
    const w = [110,87], s = [126-7*t,90-49*t], h = add(s,-14,42);
    return body(s,h,add(h,3,26),add(h,-27,27),joint(s,w,24,1),w,{
      foot:add(h,-33,34),back:post(65,82)+line([65,82],[136,82],4)+(i ? weightBelt(h) : ''),
      prop:post(148,89)+line([93,89],[149,89],4)
    });
  });
  register('俯卧撑 反向划船','胸臂',[[187,144],[187,99]],(t,i) => {
    const a = [44,160], s = polar(a,111,-6-18*t), h = mix(s,a,.4);
    const w = i ? [142,94] : [148,164];
    return body(s,h,mix(h,a,.5),a,joint(s,w,26,i ? -1 : 1),w,{
      back:i ? post(187,94)+line([107,94],[187,94],4) : '',
      foot:[53,166],head:add(s,19,-3)
    });
  },{lift:37});
  motions.inverted_row.target = '背臂';
  register('绳索夹胸 蝴蝶机夹胸 蝴蝶机反向飞鸟 平板哑铃飞鸟 反向飞鸟','胸',[[170,50],[126,50],[151,34]],(t,i) => {
    const reverse = i===2 || i===4, machine = i===1 || i===2, flat = i===3, bent = i===4;
    const f = reverse ? t : 1-t, s = [110,bent ? 85 : machine ? 73 : 59], h = [110,bent ? 108 : s[1]+42];
    const e = add(s,18+18*f,12-9*f), w = add(s,6+55*f,21-23*f);
    let back = '', prop = '';
    if (machine) {
      back = seat(h)+post(46,28)+line([46,28],[174,28],3)+cushion([110,65],[110,103],24);
      for (const p of [w,mirror(w)]) {
        back += line([110,28],add(p,0,-22),3,steel)+line(add(p,0,-22),p,3);
        prop += line(add(p,0,-7),add(p,0,7),4);
      }
    } else if (!i) back = tower(26,57,mirror(w))+tower(194,57,w);
    else {
      prop = db(w,80)+db(mirror(w),100);
      if (flat) back = cushion([110,29],[110,137],28)+line([78,137],[142,137],5,steel);
    }
    return front(s,h,[135,machine ? 127 : 130],[133,162],e,w,{
      head:bent ? [110,74] : add(s,0,-21),back,prop
    });
  });
  for (const id of ['machine_reverse_fly','bent_over_reverse_fly']) {
    motions[id].target = '肩背';
    motions[id].path = arrow([131,51],[177,51],[152,35]);
  }
  register('站姿实力推 杠铃推举 坐姿器械推肩 坐姿哑铃推肩 站姿哑铃推肩 阿诺德推举',
    '肩',[[172,72],[172,28]],(t,i) => {
      const seated = i!==0 && i!==4, arnold = i===5;
      const s = [110,seated ? 74 : 64], h = add(s,0,seated ? 44 : 39);
      const w = add(s,arnold ? 11+12*t : 35-13*t,(arnold ? 7 : -6)*(1-t)-46*t);
      const e = add(s,(arnold ? 16 : 39)*(1-t)+18*t,16-39*t);
      let back = seated ? seat(h)+cushion([110,69],[110,119],27) : '', prop;
      if (i<=1) {
        back += rack(46,false);
        prop = bar([110,w[1]],51);
      } else if (i===2) {
        back += post(48,38)+post(172,38)+line([48,38],mirror(w),4,steel)+line([172,38],w,4,steel);
        prop = line(add(w,-7,0),add(w,7,0),4)+line(mirror(add(w,-7,0)),mirror(add(w,7,0)),4);
      } else prop = db(w,arnold ? 90*(1-t) : 0)+db(mirror(w),arnold ? -90*(1-t) : 0);
      return front(s,h,[131,seated ? 128 : 132],[133,162],e,w,{back,prop});
    });
  register('杠铃划船 俯身划船 潘德雷划船 T杠划船 单臂哑铃划船 哑铃俯身划船','背',[[166,138],[145,102]],(t,i) => {
    const supported = i===4, floorPull = i===2;
    const h = [90,supported ? 102 : floorPull ? 111 : 105], s = polar(h,46,[-45,-29,-3,-41,-4,-45][i]);
    const w = mix(add(s,0,47),add(h,[21,11,30,25,14,15][i],4),t);
    const e = joint(s,w,24,1), a = [99,162];
    let back = '', prop = bar(w,i===1 ? 19 : 27);
    if (floorPull) prop = plate(w,14);
    if (i===3) prop = line([38,166],w,4)+plate(add(w,5,0),10);
    if (supported) back = bench([49,139],[164,139]);
    if (i>=4) prop = db(w,-22);
    if (i===5) back += db(add(w,-12,-3),-22);
    return body(s,h,joint(h,a,33,-1),a,e,w,Object.assign({back,prop},supported ?
      {fk:[85,132],fa:[54,132],ffoot:[44,131],fe:[144,112],fw:[151,131]} : {}));
  });
  register('引体向上 负重引体向上 反握引体向上 助力引体向上 高位下拉 对握高位下拉 反握高位下拉',
    '背',[[180,80],[180,34]],(t,i) => {
      const seated = i>=4, assisted = i===3, width = [36,36,18,31,40,12,22][i];
      const s = [110,seated ? 78 : 74-38*t], h = add(s,0,40);
      const w = [110+width,seated ? 34+45*t : 33];
      const e = add(s,12+(width-12)/2+Math.min(width,20)*t,-21+42*t);
      const k = add(h,seated ? 23 : 11,seated ? 9 : 27), a = add(k,seated ? 0 : 10,seated ? 35 : 18);
      let back = hanging(), prop = '';
      if (seated) {
        const grip = [110,w[1]];
        back = seat(h)+tower(45,17,[110,17])+disc([110,17],5,pad,ink)+line([110,17],grip)+cushion([83,119],[137,119]);
        prop = line(add(grip,-width-6,0),add(grip,width+6,0),4);
        if (i===5) prop += line(w,add(w,0,-10),4)+line(mirror(w),mirror(add(w,0,-10)),4);
      }
      if (assisted) back += post(154,70)+cushion(add(k,-27,7),add(k,28,7));
      if (i===1) prop = weightBelt(h);
      return front(s,h,k,a,e,w,{head:add(s,0,-17),back,prop});
    });
  for (const id of ['lat_pulldown','neutral_lat_pulldown','underhand_lat_pulldown']) {
    motions[id].path = arrow([177,31],[177,80]);
  }
  register('直臂下压 面拉 绳索下压 绳索三头屈伸 绳索弯举','臂',[[151,79],[151,114]],(t,i) => {
    const rope = i===3, face = i===1, curl = i===4;
    const s = [i===0 ? 119 : 105,56], h = [97,98];
    let e = add(s,2,24), w = polar(e,25,curl ? 76-142*t : -14+93*t);
    if (!i) {
      w = polar(s,49,-36+126*t);
      e = mix(s,w,.5);
    }
    if (face) {
      w = mix([153,52],[117,36],t);
      e = mix([129,54],[93,57],t);
    }
    const fork = rope || face, fw = add(w,fork ? -5-16*t : -11,-2);
    const grip = fork ? add(mix(w,fw,.5),face ? 15 : 7,face ? 0 : -14) : w;
    const prop = fork ? line(grip,w,3)+line(grip,fw,3)+disc(w,4,ink)+disc(fw,4,ink) :
      line(add(w,-14,0),add(w,7,0),4);
    return body(s,h,[107,130],[98,162],e,w,{fw,back:tower(185,curl ? 156 : face ? 45 : 15,grip),prop});
  });
  motions.straight_arm_pulldown.target = '背';
  motions.straight_arm_pulldown.path = arrow([164,39],[135,118],[179,89]);
  motions.face_pull.target = '肩背';
  motions.face_pull.path = arrow([159,26],[125,21]);
  motions.cable_curl.path = arrow([145,105],[138,56],[163,86]);
  register('杠铃弯举 EZ杆弯举 哑铃弯举 锤式弯举 牧师凳弯举 上斜哑铃弯举','臂',
    [[156,107],[149,43],[181,70]],(t,i) => {
      const preacher = i===4, incline = i===5, seated = preacher || incline;
      const h = seated ? [101,118] : [103,95], s = incline ? [74,82] : preacher ? [106,73] : [104,50];
      const e = preacher ? add(s,18,17) : add(s,1,24);
      const w = polar(e,25,preacher ? 45-127*t : 79-145*t);
      let back = seated ? seat(h,incline ? 26 : 0) : '';
      if (preacher) back += post(128,104)+cushion([102,80],[132,110]);
      const angle = i===3 ? 90 : 75*(1-t);
      const useBar = i<2 || preacher;
      if (!useBar) back += db(add(w,-11,-2),angle);
      return body(s,h,seated ? [135,125] : [107,129],seated ? [139,162] : [104,162],e,w,{
        back,prop:useBar ? bar(w,24,i!==0) : db(w,angle)
      });
    });
  register('过头绳索臂屈伸 哑铃颈后臂屈伸','臂',[[68,57],[111,12],[63,10]],(t,i) => {
    const s = i ? [109,65] : [123,61], h = i ? [109,106] : [99,98];
    const e = add(s,i ? 2 : 18,i ? -23 : -16), w = polar(e,24,(i ? 143 : 163)+126*t);
    return body(s,h,[131,131],[125,162],e,w,{
      fa:i ? [87,162] : [66,162],fk:i ? [92,131] : [80,128],
      back:i ? '' : tower(39,124,w),prop:i ? db(w,88) : line(w,add(w,-12,-4),4)
    });
  });
  register('哑铃侧平举 绳索侧平举 哑铃前平举','肩',[[155,109],[178,55],[181,94]],(t,i) => {
    const s = [110,53], h = [110,96], side = i!==2, cable = i===1;
    const start = side ? [122,53] : s;
    const e = polar(start,24,74-78*t), w = polar(e,24,83-77*t);
    const arm = cable ? {fe:[72,74],fw:[49,68],back:tower(49,144,w),prop:disc(w,4,pad,ink)} :
      {prop:db(w,65*t)+db(side ? mirror(w) : add(w,-10,-2),-65*t)};
    return side ? front(s,h,[123,129],[127,162],e,w,arm) : body(s,h,[114,129],[109,162],e,w,arm);
  });
  register('哑铃耸肩 杠铃耸肩','斜方',[[158,97],[158,76]],(t,i) => {
    const s = [110,57-9*t], w = add(s,25,44);
    return front(s,[110,99],[123,130],[129,162],add(s,22,22),w,{
      head:[110,32],prop:i ? bar([110,w[1]],41) : db(w,90)+db(mirror(w),90)
    });
  });

  register('卷腹 仰卧举腿 死虫式','腹',[[48,134],[71,99],[47,112]],(t,i,alternate) => {
    const h = [108,156], s = polar(h,46,180+(i ? 0 : 36*t));
    let k = [134,127], a = [158,162], e = add(s,14,-19), w = add(s,-9,-10);
    const opts = {head:add(s,-18,-6-(!i ? 9*t : 0)),back:line([21,168],[191,168],4,steel)};
    if (i===1) {
      k = polar(h,34,-6-82*t);
      a = polar(h,68,-6-82*t);
      e = add(s,21,6);
      w = add(s,46,7);
    }
    if (i===2) {
      const arm = alternate ? 0 : t, leg = alternate ? t : 0;
      e = polar(s,24,-90-80*arm);
      w = polar(s,48,-90-80*arm);
      opts.fe = polar(s,24,-90-80*leg);
      opts.fw = polar(s,48,-90-80*leg);
      k = polar(h,34,-90+79*leg);
      a = polar(k,34,-3*leg);
      opts.fk = polar(h,34,-90+79*arm);
      opts.fa = polar(opts.fk,34,-3*arm);
    }
    return body(s,h,k,a,e,w,opts);
  },{lift:25});
  motions.lying_leg_raise.path = arrow([188,145],[125,77],[184,83]);
  motions.dead_bug.path = arrow([151,107],[181,137]);
  register('绳索跪姿卷腹','腹',[[145,60],[163,105],[167,69]],t => {
    const h = [96,127], s = polar(h,43,-69+69*t), w = polar(s,16,-49+90*t);
    return body(s,h,[113,161],[76,162],add(s,17,16),w,{
      head:add(w,-4,-5),back:tower(187,18,w),prop:line(w,add(w,-12,4),4)
    });
  });
  register('悬垂举腿','腹',[[148,151],[182,101],[179,147]],t => {
    const h = [96,115-4*t], a = polar(h,51,90-103*t);
    return body([96,75],h,mix(h,a,.5),a,[106,54],[110,33],{
      back:hanging(),foot:polar(a,11,-98*t)
    });
  });
  register('健腹轮','腹',[[120,125],[177,125]],t => {
    const k = [65,161], h = polar(k,34,-88+60*t), s = polar(h,45,-26+21*t);
    const w = [s[0]+Math.sqrt(Math.max(0,48*48-(156-s[1])**2)),156];
    return body(s,h,k,[31,161],mix(s,w,.5),w,{
      foot:[21,165],head:add(s,17,-8),prop:plate(w,12)
    });
  },{lift:25});
  register('绳索伐木','腹',[[71,26],[168,88]],t => {
    const w = mix([71,34],[152,103],t), s = [102+16*t,57];
    return body(s,[110,99],[132,130],[146,162],mix(s,w,.5),w,{
      fa:[74,162],fk:[87,130],fe:mix(add(s,-15,0),w,.5),fw:add(w,-5,-4),
      back:tower(33,19,w),prop:line(add(w,-7,3),add(w,6,-6),4)
    });
  });

  // 有氧连续交替，踏板相差半周；不使用力量动作的两次停顿。
  function stride(t,opposite) {
    const theta = Math.PI * (t+(opposite ? 1 : 0));
    return [Math.cos(theta),Math.sin(theta)];
  }
  register('跑步机匀速 跑步机坡走 楼梯机','股臀',[[59,83],[86,60]],(t,i,alternate) => {
    const [step,swing] = stride(t,alternate), stairs = i===2, slope = i===1;
    const h = [106,(stairs ? 77 : 90)-4*Math.abs(swing)], s = add(h,10,-42);
    function leg(d) {
      const x = d*step, lift = Math.max(0,d*swing);
      return stairs ? [108+17*x,125-13*x-19*lift] : [107+28*x,151-(slope ? 7*x : 0)-(i ? 12 : 29)*lift];
    }
    const a = leg(1), fa = leg(-1), e = polar(s,23,94+44*step), fe = polar(s,23,94-44*step);
    let back = post(181,66)+line([157,57],[186,69],6,steel)+line([146,77],[181,77],3);
    if (stairs) {
      back += line([64,166],[163,91],6,steel);
      for (const p of [a,fa]) back += cushion(add(p,-10,10),add(p,19,10),5);
    } else back += cushion([32,slope ? 167 : 161],[186,slope ? 142 : 161]);
    return body(s,h,joint(h,a,33,-1),a,e,polar(e,22,3+36*step),{
      fa,fk:joint(h,fa,33,-1),fe,fw:polar(fe,22,3-36*step),back
    });
  },{continuous:true});
  register('单车 椭圆机','股',[[142,112],[143,151],[164,131]],(t,i,alternate) => {
    const [x,y] = stride(t,alternate), h = i ? [99,91] : [87,84], s = i ? [107,47] : [113,48];
    const a = [108+(i ? 30 : 17)*x,129+17*y], fa = mirror(a);
    fa[1] = 129-17*y;
    const w = i ? [148-12*x,56] : [154,65], fw = i ? [148+12*x,56] : [149,64];
    let back = line([38,166],[183,166],5,steel)+line([160,165],[155,63],4)+disc([158,140],24,pad,ink);
    if (!i) back += line(h,[108,135],5)+cushion([71,94],[99,94],5)+line([105,135],[157,94],5,steel)+disc([108,135],14,steel,ink);
    for (const [foot,hand] of [[a,w],[fa,fw]]) {
      const pedal = add(foot,5,7);
      back += line(i ? hand : [108,135],pedal,3,far)+line(add(pedal,-14,0),add(pedal,14,0),4);
      if (i) back += line(hand,add(hand,0,-14),5);
    }
    return body(s,h,joint(h,a,34,-1),a,joint(s,w,24,1),w,{
      fa,fk:joint(h,fa,34,-1),fe:joint(s,fw,24,1),fw,back
    });
  },{continuous:true});
  register('划船机','股背',[[139,71],[65,71]],t => {
    const h = [102-40*Math.min(1,t*1.6),119], a = [129,136];
    const s = polar(h,46,-64-42*t), w = [Math.min(170,s[0]+48)-34*Math.max(0,2*t-1),94];
    return body(s,h,joint(h,a,35,-1),a,joint(s,w,25,1),w,{
      back:post(40,140)+line([25,140],[163,140],6,steel)+cushion(add(h,-15,13),add(h,15,13))+
        disc([174,135],31,pad,ink)+disc([174,135],21,steel,ink)+line([174,104],w)+cushion([123,151],[143,122],5)
    });
  });

  function resolve(key,opts) {
    return motions[key] || motions[Guide.get(key,opts && opts.meta).motionId];
  }
  function draw(m,t,opts,alternate) {
    const still = opts && opts.reducedMotion;
    const p = m.pose(still ? 1 : t,still ? false : alternate);
    let inner = line([16,floor],[204,floor],1.6,'#E8E8EE')+p.back;
    if (still) {
      const ghost = m.pose(0,false);
      inner += `<g opacity=".2">${ghost.back}${figure(ghost,m.target,0)}</g>`;
    }
    // 有氧的相邻两步交换近远肢，发力颜色也须在边界连续。
    const intensity = m.continuous ? (1-Math.cos(Math.PI*(t+(alternate ? 1 : 0))))/2 : t;
    inner += figure(p,m.target,still ? 1 : intensity);
    if (!opts || !opts.thumbnail) inner += m.path;
    return `<g transform="translate(0 ${-(m.lift || 0)})" fill="none" stroke-linecap="round" stroke-linejoin="round">${inner}</g>`;
  }
  // phase 是姿态插值（0..1），而非经过的秒数；缩略图无需时钟或播放器。
  function renderSvg(key,phase,opts) {
    const t = Math.max(0,Math.min(1,Number(phase) || 0));
    return '<svg xmlns="http://www.w3.org/2000/svg" width="220" height="180" viewBox="0 0 220 180">' +
      draw(resolve(key,opts),t,opts,false) + '</svg>';
  }
  function frameInner(key,seconds,opts) {
    const m = resolve(key,opts);
    const cycle = Math.max(0,Number(seconds) || 0)/m.tempo;
    const alternate = Math.floor(cycle)%2 === 1;
    const u = m === motions.dead_bug ? (cycle+.5)%1 : cycle%1;
    if (m.continuous) return draw(m,u,opts,alternate);
    const ease = x => (1-Math.cos(Math.PI*x))/2;
    const end = .5+(m.pause || .15);
    const t = u<.15 ? 1 : u<.5 ? 1-ease((u-.15)/.35) : u<end ? 0 : ease((u-end)/(1-end));
    return draw(m,t,opts,alternate);
  }
  return {renderSvg,frameInner,ids:() => Object.keys(motions)};
});
