// ==UserScript==
// @name         抖音私信图文提取
// @namespace    douyin-dm-image-downloader
// @version      2.0.0
// @description  在抖音网页版私信页弹出面板，选开始/截止日期自动滑动收集图文作品ID（含视频无法查看卡片，三档日期标签解析），导出清单JSON；面板可拖动，带快捷日期
// @match        https://www.douyin.com/*
// @grant        none
// ==/UserScript==

(() => {
  const btn = document.createElement('button');
  btn.textContent = '图文提取';
  btn.style.cssText = 'position:fixed;right:24px;bottom:96px;z-index:999998;padding:10px 16px;border:0;border-radius:24px;background:#fe2c55;color:#fff;font-size:14px;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.25)';
  btn.onclick = () => {
    /**
     * douyin-dm-image-downloader — 私信图文提取面板（书签版/油猴版共用源码）
     * 在抖音网页版私信对话页运行：弹出面板，选开始/截止日期，点开始
     * 自动滑动收集，完成后下载 douyin_ids.json。日期按往前收的习惯填：
     * 开始日期=最新一天（如今天），截止日期=往前收到哪天为止；两个日期
     * 任意顺序都接受，内部自动组成区间，两端当天的全部都会收，滑到
     * 早于最旧日的标签后进入确认（继续慢滑 3 轮无新增才停），导出时
     * 只保留区间内的记录。滚动步长 0.4 屏、800ms 一轮，防虚拟列表漏卡。
     * 日期按日历日算：26号凌晨一点归26号，昨天凌晨三点归25号。
     * 面板可拖动（标题栏拖拽，位置自动记忆），带快捷日期：今天/昨天/近3天/近7天/不限。
     */
    (() => {
      if (document.getElementById('ddm-panel')) return;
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

      // ---------- 面板 UI ----------
      // 现代深色卡片风（配抖音深色界面），标题栏可拖拽移动（鼠标/触摸），
      // 位置记 localStorage 下次打开恢复；存储失败静默忽略。
      const panel = document.createElement('div');
      panel.id = 'ddm-panel';
      const style = document.createElement('style');
      style.textContent =
        '#ddm-panel{position:fixed;top:80px;right:24px;z-index:999999;width:324px;max-width:calc(100vw - 16px);' +
        'background:rgba(22,24,35,.97);color:#f2f2f5;border:1px solid rgba(255,255,255,.09);border-radius:18px;' +
        'box-shadow:0 18px 50px rgba(0,0,0,.55),0 2px 10px rgba(0,0,0,.4);overflow:hidden;' +
        'font:14px/1.55 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;user-select:none}' +
        '#ddm-panel *{box-sizing:border-box}' +
        '#ddm-head{display:flex;align-items:center;gap:10px;padding:13px 14px 11px;cursor:move;touch-action:none;' +
        'background:linear-gradient(135deg,rgba(254,44,85,.20),rgba(254,44,85,0) 55%);border-bottom:1px solid rgba(255,255,255,.07)}' +
        '#ddm-grip{color:rgba(255,255,255,.35);font-size:13px;letter-spacing:2px;line-height:1}' +
        '#ddm-title{flex:1;min-width:0}' +
        '#ddm-title b{display:block;font-size:15.5px;font-weight:700;letter-spacing:.02em}' +
        '#ddm-title span{display:block;font-size:11.5px;color:rgba(255,255,255,.55);margin-top:1px}' +
        '#ddm-close{flex:none;width:28px;height:28px;border:0;border-radius:9px;background:rgba(255,255,255,.08);' +
        'color:rgba(255,255,255,.8);font-size:13px;cursor:pointer;transition:background .15s,color .15s}' +
        '#ddm-close:hover{background:#fe2c55;color:#fff}' +
        '#ddm-body{padding:13px 14px 14px}' +
        '#ddm-tip{color:rgba(255,255,255,.58);font-size:12px;margin-bottom:12px}' +
        '#ddm-tip b{color:rgba(255,255,255,.88);font-weight:600}' +
        '#ddm-dates{display:grid;grid-template-columns:1fr auto 1fr;gap:8px;align-items:stretch;margin-bottom:10px}' +
        '.ddm-datecard{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.09);border-radius:13px;padding:9px 10px 10px;transition:border-color .15s,opacity .15s}' +
        '.ddm-datecard:focus-within{border-color:rgba(254,44,85,.75)}' +
        '.ddm-datecard label{display:block;font-size:11px;color:rgba(255,255,255,.55);margin-bottom:5px}' +
        '.ddm-datecard label b{color:#ff5c7a;font-size:12.5px;font-weight:700;margin-right:4px}' +
        '.ddm-datecard input{width:100%;border:0;outline:0;background:transparent;color:#fff;color-scheme:dark;' +
        'font:600 13.5px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;padding:0;cursor:pointer}' +
        '#ddm-arrow{align-self:center;color:rgba(255,255,255,.35);font-size:14px}' +
        '#ddm-dates.ddm-disabled .ddm-datecard{opacity:.38;pointer-events:none}' +
        '#ddm-quick{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}' +
        '.ddm-chip{border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:rgba(255,255,255,.82);' +
        'border-radius:999px;padding:4.5px 12px;font-size:12.5px;cursor:pointer;transition:all .15s}' +
        '.ddm-chip:hover{border-color:rgba(254,44,85,.7);color:#fff}' +
        '.ddm-chip.ddm-on{background:#fe2c55;border-color:#fe2c55;color:#fff;font-weight:600}' +
        '#ddm-stats{display:grid;grid-template-columns:auto 1fr 1fr;gap:10px;align-items:end;' +
        'background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.07);border-radius:13px;padding:10px 12px;margin-bottom:12px}' +
        '#ddm-count{font-size:30px;font-weight:800;line-height:1;color:#fff;font-variant-numeric:tabular-nums}' +
        '.ddm-stat label{display:block;font-size:10.5px;color:rgba(255,255,255,.45);margin-top:3px}' +
        '.ddm-stat .ddm-val{font-size:14.5px;font-weight:700;color:rgba(255,255,255,.92);font-variant-numeric:tabular-nums;line-height:1.25}' +
        '#ddm-confirm{display:none;height:5px;border-radius:99px;background:rgba(255,255,255,.10);overflow:hidden;margin:-4px 0 12px}' +
        '#ddm-confirm i{display:block;height:100%;width:0;border-radius:99px;background:linear-gradient(90deg,#fe2c55,#ff7a59);transition:width .35s}' +
        '#ddm-actions{display:flex;gap:8px}' +
        '#ddm-start,#ddm-stop{flex:1;padding:10px;border:0;border-radius:11px;font-size:14px;font-weight:700;cursor:pointer;transition:all .15s}' +
        '#ddm-start{background:#fe2c55;color:#fff;box-shadow:0 6px 18px rgba(254,44,85,.35)}' +
        '#ddm-start:hover:not(:disabled){background:#ff4066}' +
        '#ddm-stop{background:rgba(255,255,255,.09);color:rgba(255,255,255,.9)}' +
        '#ddm-stop:hover:not(:disabled){background:rgba(255,255,255,.16)}' +
        '#ddm-start:disabled,#ddm-stop:disabled{opacity:.38;cursor:not-allowed;box-shadow:none}' +
        '#ddm-status{margin-top:11px;color:rgba(255,255,255,.78);font-size:12.5px;min-height:19px}' +
        '#ddm-debug{margin-top:3px;color:rgba(255,255,255,.38);font-size:11px;word-break:break-all}';
      panel.appendChild(style);
      const today = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const isoOf = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
      const daysAgo = (n) => { const d = new Date(today); d.setDate(d.getDate() - n); return isoOf(d); };
      const todayIso = isoOf(today);
      const body = document.createElement('div');
      body.innerHTML =
        '<div id="ddm-head" title="拖动我可以移动面板"><span id="ddm-grip">⠿</span>' +
        '<div id="ddm-title"><b>抖音图文提取</b><span>私信图文批量收集 · 面板可拖动</span></div>' +
        '<button id="ddm-close" title="关闭面板">✕</button></div>' +
        '<div id="ddm-body">' +
        '<div id="ddm-tip">先打开私信对话并<b>滑到最底部</b>，再点开始。从开始日期往前收，收到截止日期为止，两端当天的全部都会收；日期按日历日算，凌晨的消息算当天。</div>' +
        '<div id="ddm-dates">' +
        '<div class="ddm-datecard"><label><b>开始</b>最新一天</label><input id="ddm-date" type="date" value="' + todayIso + '"></div>' +
        '<div id="ddm-arrow">←</div>' +
        '<div class="ddm-datecard"><label><b>截止</b>收到这天含当天</label><input id="ddm-end-date" type="date" value="' + todayIso + '"></div>' +
        '</div>' +
        '<div id="ddm-quick">' +
        '<button class="ddm-chip" data-range="0,0">今天</button>' +
        '<button class="ddm-chip" data-range="1,1">昨天</button>' +
        '<button class="ddm-chip" data-range="0,2">近3天</button>' +
        '<button class="ddm-chip" data-range="0,6">近7天</button>' +
        '<button class="ddm-chip" data-range="all">不限日期</button>' +
        '<input id="ddm-all" type="checkbox" style="display:none">' +
        '</div>' +
        '<div id="ddm-stats">' +
        '<div class="ddm-stat"><div id="ddm-count">0</div><label>已收集（条）</label></div>' +
        '<div class="ddm-stat"><div class="ddm-val" id="ddm-current">—</div><label>当前滑到</label></div>' +
        '<div class="ddm-stat"><div class="ddm-val" id="ddm-target">—</div><label>目标收到</label></div>' +
        '</div>' +
        '<div id="ddm-confirm"><i></i></div>' +
        '<div id="ddm-actions">' +
        '<button id="ddm-start">开始提取</button>' +
        '<button id="ddm-stop" disabled>停止并保存</button></div>' +
        '<div id="ddm-status">待开始</div>' +
        '<div id="ddm-debug"></div>' +
        '</div>';
      panel.appendChild(body);
      document.body.appendChild(panel);
      const $ = (id) => document.getElementById(id);
      const setStatus = (t) => { $('ddm-status').textContent = t; };
      const setDebug = (t) => { const el = $('ddm-debug'); if (el) el.textContent = t; };
      // 状态区大数字：已收集条数 / 当前滑到 / 目标 / 确认进度（null=隐藏确认条）
      const setStats = (count, current, target, confirm) => {
        if (count != null) $('ddm-count').textContent = count;
        if (current != null) $('ddm-current').textContent = current;
        if (target != null) $('ddm-target').textContent = target;
        const bar = $('ddm-confirm');
        if (confirm == null) bar.style.display = 'none';
        else { bar.style.display = 'block'; bar.firstChild.style.width = Math.round(confirm / 3 * 100) + '%'; }
      };
      $('ddm-close').onclick = () => { stopTimer(); panel.remove(); };

      // 快捷日期：今天/昨天/近3天/近7天/不限；手动改日期则取消快捷选中
      const chips = [...panel.querySelectorAll('.ddm-chip')];
      const syncQuick = () => {
        const all = $('ddm-all').checked;
        $('ddm-dates').classList.toggle('ddm-disabled', all);
        chips.forEach((c) => {
          const r = c.getAttribute('data-range');
          let on = false;
          if (r === 'all') on = all;
          else if (!all) {
            const [a, b] = r.split(',').map(Number);
            on = $('ddm-date').value === daysAgo(a) && $('ddm-end-date').value === daysAgo(b);
          }
          c.classList.toggle('ddm-on', on);
        });
      };
      chips.forEach((c) => {
        c.onclick = () => {
          const r = c.getAttribute('data-range');
          if (r === 'all') {
            $('ddm-all').checked = !$('ddm-all').checked;
          } else {
            const [a, b] = r.split(',').map(Number);
            $('ddm-all').checked = false;
            $('ddm-date').value = daysAgo(a);
            $('ddm-end-date').value = daysAgo(b);
          }
          syncQuick();
        };
      });
      ['ddm-date', 'ddm-end-date'].forEach((id) =>
        $(id).addEventListener('change', () => { $('ddm-all').checked = false; syncQuick(); }));
      syncQuick();

      // 标题栏拖拽移动（鼠标+触摸，Pointer Events 统一处理）：
      // 不超出视口；点关闭按钮不触发拖拽；位置记 localStorage。
      const POS_KEY = 'ddm-panel-pos-v2';
      const clampPos = (left, top) => {
        const w = panel.offsetWidth, h = panel.offsetHeight;
        return {
          left: Math.min(Math.max(left, 8 - w + 80), Math.max(8, window.innerWidth - 80)),
          top: Math.min(Math.max(top, 0), Math.max(0, window.innerHeight - 48)),
        };
      };
      const place = (left, top) => {
        const p = clampPos(left, top);
        panel.style.left = p.left + 'px';
        panel.style.top = p.top + 'px';
        panel.style.right = 'auto';
        return p;
      };
      try {
        const saved = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
        if (saved && isFinite(saved.left) && isFinite(saved.top)) place(saved.left, saved.top);
      } catch (e) { /* 存储不可用就用默认位置 */ }
      let drag = null;
      $('ddm-head').addEventListener('pointerdown', (e) => {
        if (e.target.closest('#ddm-close')) return;
        const r = panel.getBoundingClientRect();
        drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
        try { $('ddm-head').setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        e.preventDefault();
      });
      $('ddm-head').addEventListener('pointermove', (e) => {
        if (!drag) return;
        place(e.clientX - drag.dx, e.clientY - drag.dy);
      });
      const endDrag = () => {
        if (!drag) return;
        drag = null;
        try {
          const r = panel.getBoundingClientRect();
          localStorage.setItem(POS_KEY, JSON.stringify({ left: Math.round(r.left), top: Math.round(r.top) }));
        } catch (e) { /* ignore */ }
      };
      $('ddm-head').addEventListener('pointerup', endDrag);
      $('ddm-head').addEventListener('pointercancel', endDrag);
      window.addEventListener('resize', () => {
        const r = panel.getBoundingClientRect();
        if (panel.style.left) place(r.left, r.top);
      });

      // ---------- 收集逻辑 ----------
      const found = new Map();
      let timer = null;
      const stopTimer = () => { if (timer) { clearInterval(timer); timer = null; } };

      const findScroller = () => {
        let s = document.querySelector('.messageMessageList');
        if (s) return s;
        let n = document.querySelector('[data-message-server-id]');
        while (n && n !== document.body) {
          const st = getComputedStyle(n);
          if ((st.overflowY === 'auto' || st.overflowY === 'scroll') &&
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

      const collect = (scroller) => {
        const labels = dateLabels(scroller);
        document.querySelectorAll('[data-message-server-id]').forEach((el) => {
          const sid = el.getAttribute('data-message-server-id');
          const top = el.getBoundingClientRect().top;
          let label = null;
          for (const l of labels) { if (l.top <= top) label = l; else break; }
          const rawDate = label ? label.value : null;
          // 时间取日期标签自带时间、或其后最近的独立时间标签；取不到则未知
          let hour = label ? label.hour : null, timeText = label ? label.timeText : null;
          for (const t of lastTimeLabels) {
            if (t.top > top) break;
            if (label && t.top >= label.top) { hour = t.hour; timeText = t.text; }
          }
          const date = effectiveDateValue(rawDate);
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
        // 最旧日期：日期标签的日历日期
        const effs = labels.map((l) => effectiveDateValue(l.value));
        for (const t of lastTimeLabels) {
          let lab = null;
          for (const l of labels) { if (l.top <= t.top) lab = l; else break; }
          if (lab) effs.push(effectiveDateValue(lab.value));
        }
        return effs.length ? Math.min(...effs) : null;
      };

      let minValue = null; // 区间最旧日
      let maxValue = null; // 区间最新日
      const finish = (scroller) => {
        stopTimer();
        collect(scroller);
        let arr = [...found.values()];
        if (minValue !== null) {
          // 日历日期过滤；无时间条目按日期标签保留
          arr = arr.filter((r) => r.dateValue == null ||
            (r.dateUnknownTime
              ? (r.rawDateValue >= minValue && r.rawDateValue <= maxValue)
              : (r.dateValue >= minValue && r.dateValue <= maxValue)));
        }
        const out = arr.map((r) => ({
          itemId: r.itemId, author: r.author, title: r.title,
          awemeType: r.awemeType, date: fmtDate(r.dateValue) === '—' ? null : fmtDate(r.dateValue),
          rawDate: fmtDate(r.rawDateValue) === '—' ? null : fmtDate(r.rawDateValue),
          time: r.timeText || null,
          server_id: r.server_id,
        }));
        const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'douyin_ids.json';
        a.click();
        $('ddm-start').disabled = false;
        $('ddm-stop').disabled = true;
        setStats(out.length, null, null, null);
        setStatus('完成！共 ' + out.length + ' 条，清单 douyin_ids.json 已下载。用下载器打开它即可批量下载。');
      };

      $('ddm-start').onclick = () => {
        const scroller = findScroller();
        if (!scroller) { setStatus('没找到私信列表：请先打开一个私信对话再点开始。'); return; }
        if ($('ddm-all').checked) {
          minValue = null;
          maxValue = null;
        } else {
          const v = $('ddm-date').value; // 开始日期 yyyy-mm-dd（最新）
          const ev = $('ddm-end-date').value; // 截止日期（收到这天为止）
          if (!v || !ev) { setStatus('请选好开始和截止日期，或勾选不限日期。'); return; }
          const toValue = (d) => { const p = d.split('-'); return ordinalOf(parseInt(p[0]), parseInt(p[1]), parseInt(p[2])); };
          // 任意顺序都接受：内部自动取最旧/最新组成区间
          minValue = Math.min(toValue(v), toValue(ev));
          maxValue = Math.max(toValue(v), toValue(ev));
        }
        found.clear();
        scroller.scrollTop = 0; // 反向滚动：0=最底部最新，负数往上滑
        $('ddm-start').disabled = true;
        $('ddm-stop').disabled = false;
        $('ddm-stop').onclick = () => finish(scroller);
        let rounds = 0, idle = 0, lastSize = 0;
        let confirmRounds = 0, lastConfirmInRange = -1; // 截止确认制计数
        let lastScrollHeight = scroller.scrollHeight, waitedForLoad = false;
        setStats(0, '识别中', minValue ? fmtDate(minValue) : '最顶', null);
        setStatus('提取中…慢滑防漏，请不要切换对话、不要手动滑动。');
        timer = setInterval(() => {
          const oldest = collect(scroller); // 每轮先收集，再滑动
          rounds++;
          // 区间内条数与是否已越过截止日
          let inRange = 0, olderSeen = oldest !== null && minValue !== null && oldest < minValue;
          if (minValue !== null) {
            found.forEach((r) => {
              if (r.dateValue == null) return;
              if (r.dateValue < minValue) olderSeen = true;
              else if (r.dateValue <= maxValue) inRange++;
            });
          }
          // 确认制停止：出现早于截止日的标签后不立即停，继续慢滑，
          // 连续 3 轮区间内无新增才导出，防虚拟列表中间卡片未加载被跳过
          let confirming = false;
          if (minValue !== null && olderSeen) {
            confirming = true;
            if (inRange === lastConfirmInRange) confirmRounds++;
            else confirmRounds = 0;
            lastConfirmInRange = inRange;
            if (confirmRounds >= 3) { finish(scroller); return; }
          } else {
            confirmRounds = 0;
            lastConfirmInRange = -1;
          }
          setStats(found.size, oldest === null ? '识别中' : fmtDate(oldest),
            minValue ? fmtDate(minValue) : '最顶', confirming ? confirmRounds : null);
          setStatus(confirming
            ? '已到截止日之前，确认中 ' + confirmRounds + '/3（已收集 ' + found.size + ' 条，区间内 ' + inRange + ' 条）'
            : '收集中：已收集 ' + found.size + ' 条，当前滑到 ' +
              (oldest === null ? '日期识别中' : fmtDate(oldest)) +
              (minValue ? '，目标收到 ' + fmtDate(minValue) + ' 为止' : ''));
          setDebug(lastLabelRaws.length ? '识别到的日期标签：' + lastLabelRaws.join(' / ') : '尚未识别到日期标签');
          const atTop = scroller.scrollTop <= -(scroller.scrollHeight - scroller.clientHeight) + 5;
          if (found.size === lastSize && atTop) idle++; else idle = 0;
          lastSize = found.size;
          if (idle >= 8 || rounds > 3000) { finish(scroller); return; }
          // 列表高度变化说明新内容刚加载进来：原地停留一轮等它渲染完再滑
          if (scroller.scrollHeight !== lastScrollHeight && !waitedForLoad) {
            lastScrollHeight = scroller.scrollHeight;
            waitedForLoad = true;
            return;
          }
          waitedForLoad = false;
          lastScrollHeight = scroller.scrollHeight;
          scroller.scrollTop -= scroller.clientHeight * 0.4; // 慢滑防漏：步长 0.4 屏
        }, 800);
      };
    })()
  };
  document.body.appendChild(btn);
})();
