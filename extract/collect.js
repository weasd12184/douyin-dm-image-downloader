/**
 * douyin-dm-image-downloader — 私信图文卡片 ID 收集脚本（版本 2.0.0，与面板版同步；控制台版无 UI）
 *
 * 用法：在抖音网页版打开目标私信对话，滑到最底部（最新消息），
 *       F12 打开控制台，粘贴本脚本回车。脚本会自动往上滑加载历史，
 *       收集每条图文卡片的作品 ID，完成后自动下载 douyin_ids.json。
 *       中途想停：在控制台输入 __stopCollect() 回车，已收集数据不丢。
 *
 * 日期逻辑（包含式完整，按往前收的习惯填）：
 *   START_DATE 是开始日期（最新一天，如今天），END_DATE 是截止日期
 *   （往前收到哪天为止，含当天）。例如开始 '12/26'、截止 '12/24'
 *   就是收 24、25、26 三天。两个日期任意顺序都接受，内部自动取
 *   最旧/最新组成区间。脚本给每条记录标注所属日期，持续滑动，
 *   出现【早于】最旧日的标签（如 12/23）后进入确认：继续慢滑
 *   （0.4 屏/800ms），连续 3 轮区间内无新增才停止，防虚拟列表漏卡。导出时只保留区间内的记录。
 *   END_DATE 为 null 表示只设开始日期、往前收集到最顶。
 *   日期按日历日算：12/26 凌晨一点归 12/26，昨天凌晨三点归昨天。
 *   三档标签（最近X号/相对时间、中期星期几、远期月/日）都解析，
 *   星期重名、跨月、跨年靠滑动顺序单调性消歧；配置日期也可写
 *   'yyyy/M/D'。
 */
(() => {
  // ===== 配置：开始日期=最新一天，格式 'M/D'；设为 null 表示收集到最顶 =====
  const START_DATE = '11/18';
  const END_DATE = null; // 截止日期=收到这天为止（含当天），格式 'M/D'；null 表示不设截止
  // =========================================================================

  // 时间标签解析（三档都要兼顾，抖音私信按远近换形态）：
  //   最近档：「25号/二十五号」、今天/昨天/前天、X分钟前/X小时前、
  //           「凌晨一点」「昨天晚上八点」「昨天下午五点」等中文相对时间；
  //   中期档：「星期五/周二」，可带时间（星期五晚上八点/周五 20:54）；
  //   远期档：「12月25日/号」「12/25」「12-25」「2026年12月25日」，可带时间。
  // parseLabel 把标签换算成真实日历日期+时刻 {cal, kind, hour, minute, hasTime}，
  // cal 是带年份的序数日（自 1970-01-01 起的天数），跨年比较不会错位。
  // 星期超过一周会重名、月/日跨年会重名、X号跨月会重名：单看标签定不了
  // 具体哪一周/哪一年，靠 resolveLabels 用滑动顺序单调性消歧（见下）。
  // 认不出返回 null。
  const ordinalOf = (y, mo, da) => Math.floor(Date.UTC(y, mo - 1, da) / 864e5);
  const dateOfOrdinal = (v) => { const d = new Date(v * 864e5); return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, da: d.getUTCDate() }; };
  const dateValueOf = (d) => ordinalOf(d.getFullYear(), d.getMonth() + 1, d.getDate());
  const CN_DIGITS = { '零': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
  const parseCnNum = (s) => {
    if (/^\d+$/.test(s)) return parseInt(s, 10);
    if (s === '十') return 10;
    let m = /^([一二两三四五六七八九])?十([一二三四五六七八九])?$/.exec(s);
    if (m) return (m[1] ? CN_DIGITS[m[1]] : 1) * 10 + (m[2] ? CN_DIGITS[m[2]] : 0);
    m = /^零([一二三四五六七八九])$/.exec(s);
    if (m) return CN_DIGITS[m[1]];
    return s in CN_DIGITS ? CN_DIGITS[s] : null;
  };
  const NUM = '(?:\\d{1,2}|[零一二两三四五六七八九十]{1,3})';
  const validYmd = (y, mo, da) => {
    if (mo < 1 || mo > 12 || da < 1 || da > 31) return false;
    const p = dateOfOrdinal(ordinalOf(y, mo, da));
    return p.y === y && p.mo === mo && p.da === da;
  };
  const parseLabel = (s, nowArg) => {
    const t = (s || '').replace(/\s+/g, '').trim();
    if (!t || t.length > 24) return null;
    const now = nowArg || new Date();
    const at = (base, hour, minute, kind) => {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate(), hour, minute || 0);
      return { cal: dateValueOf(d), kind, hour: d.getHours(), minute: d.getMinutes(), hasTime: true };
    };
    const dayOffset = (days) => { const d = new Date(now); d.setDate(d.getDate() - days); return d; };
    // 最近档·相对时间：刚刚 / X分钟前 / X小时前 / X天前
    if (t === '刚刚' || t === '刚才') return at(now, now.getHours(), now.getMinutes(), 'relative');
    let m = new RegExp('^(' + NUM + ')(分钟|小时|天)前$').exec(t);
    if (m) {
      const n = parseCnNum(m[1]);
      if (n === null) return null;
      const d = new Date(now.getTime() - n * (m[2] === '分钟' ? 6e4 : m[2] === '小时' ? 36e5 : 864e5));
      return at(d, d.getHours(), d.getMinutes(), 'relative');
    }
    // 日期前缀（可空），按三档依次试：相对日 / 星期 / 年月日 / 月日 / X号
    let rest = t, base = null, kind = 'timeonly';
    const prefixes = [['大前天', 3], ['前天', 2], ['昨天', 1], ['昨日', 1], ['今天', 0], ['今日', 0]];
    for (const [word, days] of prefixes) {
      if (rest.startsWith(word)) { base = dayOffset(days); kind = 'relative'; rest = rest.slice(word.length); break; }
    }
    if (!base && (m = /^(?:星期|周)([一二三四五六日天])/.exec(rest))) {
      // 中期档：先按最近一个该星期几换算，超过一周的重名由 resolveLabels 减 7 天消歧
      const target = '日一二三四五六'.indexOf(m[1] === '天' ? '日' : m[1]);
      base = dayOffset((now.getDay() - target + 7) % 7);
      kind = 'weekday';
      rest = rest.slice(m[0].length);
    }
    if (!base && (m = new RegExp('^(\\d{4})[-/年](' + NUM + ')[-/月](' + NUM + ')[日号]?').exec(rest))) {
      // 远期档·带年份：无歧义
      const y = +m[1], mo = parseCnNum(m[2]), da = parseCnNum(m[3]);
      if (mo === null || da === null || !validYmd(y, mo, da)) return null;
      base = new Date(y, mo - 1, da); kind = 'absolute'; rest = rest.slice(m[0].length);
    }
    if (!base && ((m = new RegExp('^(' + NUM + ')月(' + NUM + ')[日号]?').exec(rest)) ||
                  (m = /^(\d{1,2})\/(\d{1,2})(?![\d/])/.exec(rest)) ||
                  (m = /^(\d{1,2})-(\d{1,2})(?![\d-])/.exec(rest)))) {
      // 远期档·月/日：先按今年换算，跨年（1月滑到12月）由 resolveLabels 减一年消歧
      const mo = parseCnNum(m[1]), da = parseCnNum(m[2]);
      if (mo === null || da === null || !validYmd(now.getFullYear(), mo, da)) return null;
      base = new Date(now.getFullYear(), mo - 1, da); kind = 'monthday'; rest = rest.slice(m[0].length);
    }
    if (!base && (m = new RegExp('^(' + NUM + ')[号日]').exec(rest))) {
      // 最近档·X号：先按本月换算；号数大于今天则属上月，跨月重名由 resolveLabels 消歧
      const da = parseCnNum(m[1]);
      if (da === null || da < 1 || da > 31) return null;
      let y = now.getFullYear(), mo = now.getMonth() + 1;
      if (da > now.getDate()) { mo--; if (mo === 0) { mo = 12; y--; } }
      while (!validYmd(y, mo, da)) { mo--; if (mo === 0) { mo = 12; y--; } }
      base = new Date(y, mo - 1, da); kind = 'dayofmonth'; rest = rest.slice(m[0].length);
    }
    if (base && !rest) return { cal: dateValueOf(base), kind, hour: null, minute: null, hasTime: false };
    // 时刻部分：HH:MM，或 [凌晨|上午|中午|下午|晚上|夜里]X点[Y分|半]
    let hour = null, minute = 0;
    m = /^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(rest);
    if (m && base) { hour = +m[1]; minute = +m[2]; } // 裸HH:MM不认，避免视频时长误认
    else {
      m = new RegExp('^(凌晨|上午|中午|下午|晚上|夜里|傍晚)?(' + NUM + ')点(?:(' + NUM + ')分?|(半))?$').exec(rest);
      if (!m) return null;
      const period = m[1] || '';
      let h = parseCnNum(m[2]);
      minute = m[4] ? 30 : (m[3] ? parseCnNum(m[3]) : 0);
      if (h === null || minute === null || h > 24 || minute > 59) return null;
      if (period === '凌晨' || period === '上午') { if (h === 12) h = 0; }
      else if (period === '中午') { if (h < 12) h += 12; }
      else if (period === '下午' || period === '晚上' || period === '夜里' || period === '傍晚') {
        if (h < 12) h += 12; // 晚上十二点 h=12，下面按 24 点进位到次日0点
        else if (h === 12 && period !== '下午') h = 24;
      }
      hour = h;
    }
    if (base) return at(base, hour, minute, kind); // hour=24 自动进位次日0点
    // 无日期前缀的时段标签（如「凌晨一点」）：按最近一个该时刻理解
    const candDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute);
    if (candDate.getTime() > now.getTime() + 5 * 6e4) return at(dayOffset(1), hour, minute, 'relative');
    return at(now, hour, minute, 'relative');
  };
  // 独立时间标签（如 01:23）：只取时刻，与上方日期标签组合
  const parseTime = (s) => {
    const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec((s || '').trim());
    return m ? { hour: +m[1], minute: +m[2], text: String(+m[1]).padStart(2, '0') + ':' + m[2] } : null;
  };
  // 配置/输入用日期（M/D 或 yyyy/M/D）：月/日若晚于今天按上一年理解（跨年）
  const parseDate = (s, nowArg) => {
    const p = parseLabel(s, nowArg);
    if (!p) return null;
    const now = nowArg || new Date();
    let v = p.cal;
    if (p.kind === 'monthday' && v > dateValueOf(now)) {
      const c = dateOfOrdinal(v);
      v = ordinalOf(c.y - 1, c.mo, c.da);
    }
    return v;
  };
  // 三档消歧：标签按 top 升序是旧→新，从最新（最下方）往旧走，
  // 日期必须单调不增；换算结果晚于下一张（更新的）标签时，
  // 星期档减 7 天、月/日档减一年、X号档减一个月，直到不晚于为止。
  // 同一 DOM 元素在后续轮次再出现时复用已定日期作锚点，这样滑到
  // 几周前、视口里只剩星期标签时也不会整体错位一周。
  const labelElementCache = new WeakMap();
  const shiftMonthsValid = (v, months) => {
    let { y, mo, da } = dateOfOrdinal(v);
    do {
      mo += months;
      while (mo < 1) { mo += 12; y--; }
      while (mo > 12) { mo -= 12; y++; }
    } while (!validYmd(y, mo, da));
    return ordinalOf(y, mo, da);
  };
  const resolveLabels = (labels, nowArg) => {
    const now = nowArg || new Date();
    let ceiling = dateValueOf(now); // 最新标签也不能晚于今天
    for (let i = labels.length - 1; i >= 0; i--) {
      const l = labels[i];
      const known = l.el ? labelElementCache.get(l.el) : null;
      if (known && known.raw === l.raw) {
        l.value = known.value;
      } else {
        let v = l.value;
        while (v > ceiling) {
          if (l.kind === 'weekday') v -= 7;
          else if (l.kind === 'monthday') { const c = dateOfOrdinal(v); v = ordinalOf(c.y - 1, c.mo, c.da); }
          else if (l.kind === 'dayofmonth') v = shiftMonthsValid(v, -1);
          else break; // 相对日/带年份无歧义，不动
        }
        l.value = v;
        if (l.el) labelElementCache.set(l.el, { raw: l.raw, value: v });
      }
      if (l.value < ceiling) ceiling = l.value;
    }
    return labels;
  };
  const fmtDate = (v) => {
    if (v == null) return '—';
    const c = dateOfOrdinal(v);
    return c.mo + '/' + String(c.da).padStart(2, '0');
  };
  const effectiveDateValue = (raw) => raw; // 日历日归日
  const _a = START_DATE ? parseDate(START_DATE) : null;
  const _b = END_DATE ? parseDate(END_DATE) : null;
  // 任意顺序都接受：min=最旧日（收到这天为止），max=最新日
  const startValue = (_a !== null && _b !== null) ? Math.min(_a, _b) : _a;
  const endValue = (_a !== null && _b !== null) ? Math.max(_a, _b) : null;

  const found = new Map(); // server_id -> record

  const findScroller = () => {
    let scroller = document.querySelector('.messageMessageList');
    if (scroller) return scroller;
    let n = document.querySelector('[data-message-server-id]');
    while (n && n !== document.body) {
      const s = getComputedStyle(n);
      if ((s.overflowY === 'auto' || s.overflowY === 'scroll') &&
          n.scrollHeight > n.clientHeight + 50) return n;
      n = n.parentElement;
    }
    return null;
  };

  let lastLabelRaws = []; // 最近识别到的日期标签原文（面板调试行显示）
  let lastTimeLabels = []; // 独立时间标签（如 01:23），与日期标签组合
  // 用 TreeWalker 扫全部文本节点找日期标签：标签元素可能有子元素、
  // 也可能在带 data-message-server-id 的消息行内部，按元素扫会被误杀，
  // 按文本节点扫不会漏。标题误认靠「长度<=12 且近全等」控制。
  const dateLabels = (scroller) => {
    const labels = [];
    const times = [];
    const scan = (root) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const raw = (node.textContent || '').replace(/\s+/g, ' ').trim();
        if (!raw || raw.length > 24) continue;
        const parent0 = node.parentElement;
        if (!parent0 || parent0.closest('#ddm-panel')) continue;
        // 独立时间标签（如 01:23）：只认消息卡片外的，避免把视频时长当发送时间
        if (/^([01]?\d|2[0-3]):[0-5]\d$/.test(raw) && !parent0.closest('[data-message-server-id]')) {
          const t = parseTime(raw);
          times.push({ hour: t.hour, text: t.text, top: parent0.getBoundingClientRect().top });
          continue;
        }
        // 中文口语时间标签整段解析：「昨天晚上八点」「凌晨一点」「22分钟前」等
        const p = parseLabel(raw);
        if (!p) continue;
        const parent = node.parentElement;
        if (!parent || parent.closest('#ddm-panel')) continue;
        labels.push({ value: p.cal, kind: p.kind, raw, el: parent, top: parent.getBoundingClientRect().top,
          hour: p.hasTime ? p.hour : null,
          timeText: p.hasTime ? String(p.hour).padStart(2, '0') + ':' + String(p.minute).padStart(2, '0') : null });
      }
    };
    scan(scroller);
    if (!labels.length && document.body) scan(document.body); // 标签不在滚动容器子树内时兜底全页扫
    labels.sort((a, b) => a.top - b.top); // 旧→新
    resolveLabels(labels); // 三档消歧：星期减7天/月日减一年/X号减一月
    times.sort((a, b) => a.top - b.top);
    lastTimeLabels = times;
    if (labels.length) {
      const seen = new Map();
      labels.forEach((l) => seen.set(l.raw, l));
      lastLabelRaws = [...seen.entries()].slice(-3).map(([raw, l]) =>
        raw + '→' + fmtDate(l.value) + (l.timeText ? ' ' + l.timeText : '') +
        '');
    }
    return labels;
  };

  // 某条消息所属日期 = 它上方最近的日期标签的日历日期
  const dateFor = (el, labels) => {
    const top = el.getBoundingClientRect().top;
    let label = null;
    for (const l of labels) {
      if (l.top <= top) label = l;
      else break;
    }
    const rawDate = label ? label.value : null;
    let hour = label ? label.hour : null, timeText = label ? label.timeText : null;
    for (const t of lastTimeLabels) {
      if (t.top > top) break;
      if (label && t.top >= label.top) { hour = t.hour; timeText = t.text; }
    }
    return { date: effectiveDateValue(rawDate), rawDate, timeText };
  };

  const collect = (scroller) => {
    const labels = dateLabels(scroller);
    document.querySelectorAll('[data-message-server-id]').forEach((el) => {
      const sid = el.getAttribute('data-message-server-id');
      const { date, rawDate, timeText } = dateFor(el, labels);
      const existing = found.get(sid);
      if (existing) {
        // 每轮以该消息上方最近的日期标签复核日期（「前天」这类标签每条
        // 消息都有），防虚拟列表错位把日期记到邻居头上
        if (rawDate != null) {
          existing.rawDateValue = rawDate;
          existing.dateValue = date;
          if (timeText != null) existing.timeText = timeText;
          existing.dateUnknownTime = existing.timeText == null;
        }
        return;
      }
      // 从 React fiber 里挖 parsedContent（界面「视频无法查看」的卡片也有）
      const seen = new WeakSet();
      let item = null;
      const dig = (o, d) => {
        if (item || !o || typeof o !== 'object' || d > 10 || seen.has(o)) return;
        seen.add(o);
        try {
          for (const k of Object.keys(o)) {
            if (item) return;
            const v = o[k];
            if (k === 'parsedContent' && v && typeof v === 'object' && v.itemId) {
              item = { itemId: String(v.itemId), title: v.content_title || '', awemeType: v.awemeType };
              return;
            }
            if (v && typeof v === 'object') dig(v, d + 1);
          }
        } catch (e) { /* ignore */ }
      };
      let author = '';
      for (const k of Object.keys(el)) {
        if (k.startsWith('__reactFiber') || k.startsWith('__reactProps')) {
          try {
            const a = el[k].return.pendingProps.content.authorName;
            if (a) author = a;
          } catch (e) { /* ignore */ }
          dig(el[k], 0);
        }
      }
      if (item) found.set(sid, { server_id: sid, author, dateValue: date, rawDateValue: rawDate, timeText, dateUnknownTime: timeText == null, ...item });
    });
    const effs = labels.map((l) => effectiveDateValue(l.value));
    for (const t of lastTimeLabels) {
      let lab = null;
      for (const l of labels) { if (l.top <= t.top) lab = l; else break; }
      if (lab) effs.push(effectiveDateValue(lab.value));
    }
    return effs.length ? Math.min(...effs) : null;
  };

  const scroller = findScroller();
  if (!scroller) { console.log('NO_SCROLLER：没找到私信列表，请确认已打开私信对话'); return; }
  console.log('SCROLLER 已定位，开始日期(最新):', START_DATE || '不限', '截止日期(收到这天为止):', END_DATE || '收集到最顶');

  scroller.scrollTop = 0; // 反向滚动列表：0 = 最底部（最新），负数往上滑
  let rounds = 0;
  let idleRounds = 0;
  let lastSize = 0;

  const finish = () => {
    collect(scroller);
    let arr = [...found.values()];
    const beforeFilter = arr.length;
    if (startValue !== null) {
      // 只保留区间内日期；日期未知（今天/昨天标签）的保留
      arr = arr.filter((r) => r.dateValue == null || (r.dateUnknownTime
        ? (r.rawDateValue >= startValue && (endValue === null || r.rawDateValue <= endValue))
        : (r.dateValue >= startValue && (endValue === null || r.dateValue <= endValue))));
    }
    const out = arr.map((r) => ({
      itemId: r.itemId, author: r.author, title: r.title,
      awemeType: r.awemeType, date: fmtDate(r.dateValue),
      rawDate: fmtDate(r.rawDateValue), time: r.timeText || null,
      server_id: r.server_id,
    }));
    console.log('DONE 收集', beforeFilter, '条，过滤后', out.length, '条');
    const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'douyin_ids.json';
    a.click();
    try { copy(JSON.stringify(out)); } catch (e) { /* ignore */ }
    window.__douyinIds = out;
  };

  window.__stopCollect = () => { clearInterval(window.__collectTimer); finish(); };

  let confirmRounds = 0, lastConfirmInRange = -1;
  let lastScrollHeight = scroller.scrollHeight, waitedForLoad = false;
  window.__collectTimer = setInterval(() => {
    const oldest = collect(scroller); // 每轮先收集，再滑动
    rounds++;
    let inRange = 0, olderSeen = startValue !== null && oldest !== null && oldest < startValue;
    if (startValue !== null) {
      found.forEach((r) => {
        if (r.dateValue == null) return;
        if (r.dateValue < startValue) olderSeen = true;
        else if (endValue === null || r.dateValue <= endValue) inRange++;
      });
    }
    // 确认制停止：越过截止日后继续慢滑，连续 3 轮区间内无新增才停
    if (startValue !== null && olderSeen) {
      if (inRange === lastConfirmInRange) confirmRounds++; else confirmRounds = 0;
      lastConfirmInRange = inRange;
      console.log('已到截止日之前，确认中', confirmRounds + '/3', 'collected', found.size, 'inRange', inRange);
      if (confirmRounds >= 3) {
        clearInterval(window.__collectTimer);
        console.log('确认完成，截止日区间已收全，停止');
        finish();
        return;
      }
    } else {
      confirmRounds = 0;
      lastConfirmInRange = -1;
      console.log('round', rounds, 'collected', found.size, 'oldest',
        oldest === null ? '日期识别中' : fmtDate(oldest), 'labels', lastLabelRaws.join(' / '));
    }
    const atTop = scroller.scrollTop <= -(scroller.scrollHeight - scroller.clientHeight) + 5;
    if (found.size === lastSize && atTop) idleRounds++; else idleRounds = 0;
    lastSize = found.size;
    if (idleRounds >= 8 || rounds > 3000) {
      clearInterval(window.__collectTimer);
      finish();
      return;
    }
    if (scroller.scrollHeight !== lastScrollHeight && !waitedForLoad) {
      lastScrollHeight = scroller.scrollHeight;
      waitedForLoad = true;
      return;
    }
    waitedForLoad = false;
    lastScrollHeight = scroller.scrollHeight;
    scroller.scrollTop -= scroller.clientHeight * 0.4; // 慢滑防漏
  }, 800);

  console.log('START 收集中…手动停止: __stopCollect()');
  return 'started';
})()
