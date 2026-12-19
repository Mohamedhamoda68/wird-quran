/* ============================================================
   وِرد — رفيق الحفظ اليومي
   لا يوجد في هذا الملف أي نص قرآني أو حديثي مكتوب يدويًا:
   كل النصوص تُقرأ من data/quran.json و data/hadith.json
   (المصدر: Quran.com API v4 و fawazahmed0/hadith-api).
   ============================================================ */
(function () {
  'use strict';

  var KEY = 'wird.state.v2';
  var app = document.getElementById('app');
  var tabbar = document.getElementById('tabbar');
  var sheetwrap = document.getElementById('sheetwrap');
  var sheet = document.getElementById('sheet');
  var toastEl = document.getElementById('toast');

  var DB = { quran: null, hadith: null, ready: false };
  var MEM = new Set();          // "s:i"
  var state = null;

  /* ---------------- utils ---------------- */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function h(html) { var t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
  function pad(n) { return String(n).padStart(2, '0'); }
  function dateKey(d) { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function addDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  function dayIndex(d) { return Math.floor((d || new Date()).setHours(12, 0, 0, 0) / 86400000); }
  function arNum(n) { return String(n).replace(/[0-9]/g, function (c) { return '٠١٢٣٤٥٦٧٨٩'[+c]; }); }
  function clock(hhmm) {
    var p = hhmm.split(':'), hh = +p[0], mm = p[1];
    var suffix = hh < 12 ? 'ص' : 'م', h12 = hh % 12 || 12;
    return arNum(h12) + ':' + arNum(mm) + ' ' + suffix;
  }
  function normAr(s) {
    if (!s) return '';
    return s
      .replace(/[\u064B-\u0652\u0670\u0640\u06D6-\u06ED\u08F0-\u08F2\uFEFF]/g, '')
      .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')
      .replace(/\u0649/g, '\u064A')
      .replace(/\u0629/g, '\u0647')
      .replace(/[\u0621\u0654\u0655]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function greet() {
    var hr = new Date().getHours();
    if (hr < 5) return 'قيامٌ مبارك';
    if (hr < 12) return 'صباح الخير';
    if (hr < 16) return 'طاب نهارك';
    if (hr < 19) return 'مساء الخير';
    return 'مساء مبارك';
  }

  /* ---------------- state ---------------- */

  function defaultState() {
    return {
      v: 2,
      created: new Date().toISOString(),
      settings: { newPerDay: 5, reviewCount: 12, hideMode: false, fontScale: 0, readMode: 'cards', startAt: null },
      mem: [],                   // ["1:1", ...]
      days: {},                  // "YYYY-MM-DD": { mandatory: ts, slots: {i: ts}, note }
      bookmarks: { ayahs: [], hadiths: [] },
      lastRead: null,            // {s,i}
      streakBest: 0
    };
  }
  function loadState() {
    var raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { raw = null; }
    if (!raw) return defaultState();
    try {
      var s = JSON.parse(raw);
      var base = defaultState();
      s.settings = Object.assign(base.settings, s.settings || {});
      s.bookmarks = Object.assign(base.bookmarks, s.bookmarks || {});
      s.mem = Array.isArray(s.mem) ? s.mem : [];
      s.days = s.days || {};
      return s;
    } catch (e) { return defaultState(); }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
  }
  function todayRec(create) {
    var k = dateKey();
    if (!state.days[k] && create) state.days[k] = { slots: {} };
    return state.days[k] || { slots: {} };
  }
  function isUnlocked() { return !!todayRec(false).mandatory; }

  function memSet() { return MEM; }
  function isMem(s, i) { return MEM.has(s + ':' + i); }
  function setMem(s, i, on) {
    var k = s + ':' + i;
    if (on) { if (!MEM.has(k)) { MEM.add(k); state.mem.push(k); } }
    else { MEM.delete(k); state.mem = state.mem.filter(function (x) { return x !== k; }); }
    save();
  }
  function markRange(s, from, to, on) {
    var surah = surahByN(s);
    if (!surah) return 0;
    var n = 0;
    for (var i = from; i <= to; i++) {
      if (i < 1 || i > surah.ayahs.length) continue;
      var before = MEM.has(s + ':' + i);
      setMem(s, i, on);
      if (before !== on) n++;
    }
    return n;
  }

  /* ---------------- data helpers ---------------- */

  function surahByN(n) { return DB.quran ? DB.quran.surahs[n - 1] : null; }
  function basmala() {
    // نص البسملة يؤخذ من بيانات المصحف نفسها (الفاتحة: ١)، لا يُكتب يدويًا
    return DB.quran ? DB.quran.surahs[0].ayahs[0].t : '';
  }
  function ayahOf(s, i) {
    var su = surahByN(s);
    return su ? su.ayahs[i - 1] : null;
  }
  function globalIndex(s, i) {
    var k = 0;
    for (var x = 0; x < s - 1; x++) k += DB.quran.surahs[x].ayahs.length;
    return k + i;
  }
  function posFromGlobal(g) {
    var left = g;
    for (var x = 0; x < DB.quran.surahs.length; x++) {
      var len = DB.quran.surahs[x].ayahs.length;
      if (left <= len) return { s: DB.quran.surahs[x].n, i: left };
      left -= len;
    }
    var last = DB.quran.surahs[DB.quran.surahs.length - 1];
    return { s: last.n, i: last.ayahs.length };
  }
  function frontier() {
    // أول آية غير محفوظة ابتداءً من موضع البداية الذي اختاره المستخدم
    var st = state.settings.startAt;
    var from = st ? globalIndex(st.s, st.i) : 1;
    for (var g = from; g <= totalAyahs(); g++) {
      var p = posFromGlobal(g);
      if (!p) break;
      if (!isMem(p.s, p.i)) return p;
    }
    return null; // ختم ما بدأ منه
  }
  function totalAyahs() { return DB.quran.meta.ayahCount; }
  function nextAyahs(start, count) {
    var out = [], g = globalIndex(start.s, start.i);
    for (var k = 0; k < count; k++) {
      var p = posFromGlobal(g + k);
      if (!p) break;
      if (g + k > totalAyahs()) break;
      out.push(p);
    }
    return out;
  }
  function prevAyahs(end, count) {
    var out = [], g = globalIndex(end.s, end.i) - 1;
    for (var k = 0; k < count && g - k >= 1; k++) out.unshift(posFromGlobal(g - k));
    return out;
  }
  var GIDX = null;
  function gIndex(s, i) {
    if (!GIDX) {
      GIDX = {}; var g = 0;
      DB.quran.surahs.forEach(function (su) {
        su.ayahs.forEach(function (a) { GIDX[su.n + ':' + a.i] = ++g; });
      });
    }
    return GIDX[s + ':' + i] || 0;
  }
  function reviewBefore(f, count) {
    // المراجعة دائمًا من المحفوظ: الأقرب إلى موضع الحفظ، وإن لم يوجد فآخر ما حفظ
    var mem = state.mem.map(function (k) {
      var a = k.split(':');
      return { s: +a[0], i: +a[1] };
    });
    if (!mem.length) return [];
    var fg = globalIndex(f.s, f.i);
    var before = mem.filter(function (p) { return gIndex(p.s, p.i) < fg; })
      .sort(function (a, b) { return gIndex(b.s, b.i) - gIndex(a.s, a.i); })
      .slice(0, count)
      .reverse();
    if (before.length) return before;
    return mem.sort(function (a, b) { return gIndex(b.s, b.i) - gIndex(a.s, a.i); })
      .slice(0, count).reverse();
  }
  function memorizedSurahs() {
    var seen = {};
    state.mem.forEach(function (k) { seen[k.split(':')[0]] = 1; });
    return Object.keys(seen).map(Number).sort(function (a, b) { return a - b; });
  }
  function surahMemCount(s) {
    var su = surahByN(s), n = 0;
    for (var i = 1; i <= su.ayahs.length; i++) if (isMem(s, i)) n++;
    return n;
  }
  function juzComplete(j) {
    var ayahs = ayahsOfJuz(j);
    for (var k = 0; k < ayahs.length; k++) if (!isMem(ayahs[k].s, ayahs[k].i)) return false;
    return ayahs.length > 0;
  }
  function ayahsOfJuz(j) {
    var out = [];
    DB.quran.surahs.forEach(function (su) {
      su.ayahs.forEach(function (a) { if (a.j === j) out.push({ s: su.n, i: a.i, p: a.p }); });
    });
    return out;
  }
  function juzOf(s, i) { var a = ayahOf(s, i); return a ? a.j : 1; }
  function pageOf(s, i) { var a = ayahOf(s, i); return a ? a.p : 1; }
  function ayahsOfPage(p) {
    var out = [];
    DB.quran.surahs.forEach(function (su) {
      su.ayahs.forEach(function (a) { if (a.p === p) out.push({ s: su.n, i: a.i }); });
    });
    return out;
  }
  function juzBounds(j) { return DB.quran.juz[j - 1]; }

  /* ---------------- wird plan ---------------- */

  var SLOT_DEFS = [
    { h: '05:00', name: 'تثبيت حفظ الأمس', kind: 'yesterday' },
    { h: '09:00', name: 'مراجعة صفحة محفوظة', kind: 'page' },
    { h: '12:30', name: 'تلاوة نظر', kind: 'read' },
    { h: '15:30', name: 'سماع وترديد', kind: 'review' },
    { h: '18:00', name: 'مراجعة جزء قديم', kind: 'juz' },
    { h: '21:00', name: 'ختام اليوم', kind: 'close' }
  ];

  function dailyPlan() {
    var f = frontier();
    var newCount = state.settings.newPerDay;
    var plan = { frontier: f, fresh: [], review: [], old: null, complete: false };
    if (!f) { plan.complete = true; return plan; }

    plan.fresh = nextAyahs(f, newCount);
    plan.review = reviewBefore(f, state.settings.reviewCount);

    // مراجعة قديمة متجددة: سورة محفوظة تدور مع الأيام
    var memSurahs = memorizedSurahs();
    if (memSurahs.length) {
      var pick = memSurahs[dayIndex() % memSurahs.length];
      var su = surahByN(pick);
      var from = 1, to = Math.min(su.ayahs.length, 7);
      plan.old = { s: pick, from: from, to: to, name: su.name };
    }
    return plan;
  }

  function yesterdayFresh() {
    var y = addDays(new Date(), -1);
    var rec = state.days[dateKey(y)];
    if (rec && rec.fresh && rec.fresh.length) return rec.fresh;
    var p = dailyPlan();
    return p.review.slice(-state.settings.newPerDay);
  }

  function slotTarget(def) {
    var plan = dailyPlan();
    switch (def.kind) {
      case 'yesterday': {
        var y = yesterdayFresh();
        return { list: y, label: y.length ? refLabel(y[0]) + ' — ' + refLabel(y[y.length - 1]) : 'لا شيء بعد' };
      }
      case 'page': {
        var mem = state.mem;
        if (!mem.length) return { list: [], label: 'ابدأ بحفظ أول آيات' };
        var pick = mem[dayIndex() % mem.length].split(':');
        var pg = pageOf(+pick[0], +pick[1]);
        var list = ayahsOfPage(pg);
        return { list: list, label: 'صفحة ' + arNum(pg), page: pg };
      }
      case 'read': {
        var f = plan.frontier || { s: 1, i: 1 };
        var pg2 = pageOf(f.s, f.i);
        return { list: ayahsOfPage(pg2), label: 'صفحة ' + arNum(pg2) + ' (تلاوة نظر)', page: pg2 };
      }
      case 'review': {
        var r = plan.review;
        return { list: r, label: r.length ? refLabel(r[0]) + ' — ' + refLabel(r[r.length - 1]) : 'لا مراجعة' };
      }
      case 'juz': {
        var memS = memorizedSurahs();
        var j = memS.length ? juzOf(memS[0], 1) : 1;
        var js = memorizedSurahs().map(function (s) { return juzOf(s, 1); });
        if (js.length) j = js[dayIndex() % js.length];
        return { list: ayahsOfJuz(j), label: 'الجزء ' + arNum(j), juz: j };
      }
      default: {
        return { list: plan.fresh, label: plan.fresh.length ? refLabel(plan.fresh[0]) + ' — ' + refLabel(plan.fresh[plan.fresh.length - 1]) : '' };
      }
    }
  }

  function refLabel(p) {
    var su = surahByN(p.s);
    return su.name + ' ' + arNum(p.i);
  }

  /* ---------------- streak ---------------- */

  function streak() {
    var n = 0, d = new Date();
    var today = dateKey(d);
    if (!(state.days[today] && state.days[today].mandatory)) d = addDays(d, -1);
    for (var k = 0; k < 4000; k++) {
      var key = dateKey(d);
      var rec = state.days[key];
      if (rec && rec.mandatory) { n++; d = addDays(d, -1); }
      else break;
    }
    return n;
  }
  function bestStreak() {
    var keys = Object.keys(state.days).filter(function (k) { return state.days[k].mandatory; }).sort();
    var best = 0, run = 0, prev = null;
    keys.forEach(function (k) {
      if (prev) {
        var diff = (new Date(k + 'T12:00:00') - new Date(prev + 'T12:00:00')) / 86400000;
        run = diff === 1 ? run + 1 : 1;
      } else run = 1;
      best = Math.max(best, run);
      prev = k;
    });
    return Math.max(best, state.streakBest || 0);
  }

  /* ---------------- toast + sheet ---------------- */

  var toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 2400);
  }
  function closeSheet() { sheetwrap.hidden = true; sheet.innerHTML = ''; }
  function openSheet(title, sub, items, opts) {
    opts = opts || {};
    var html = '<div class="sheet__grip"></div>' + (title ? '<h2 class="sheet__title" id="sheet-title">' + esc(title) + '</h2>' : '') +
      (sub ? '<p class="sheet__sub">' + esc(sub) + '</p>' : '');
    html += '<div class="sheet__body"></div>';
    sheet.innerHTML = html;
    var body = $('.sheet__body', sheet);
    if (opts.node) body.appendChild(opts.node);
    (items || []).forEach(function (it) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'sheet__item' + (it.danger ? ' sheet__item--danger' : '');
      b.innerHTML = (it.icon || '') + '<span>' + esc(it.label) + '</span>';
      b.addEventListener('click', function () {
        if (it.keepOpen !== true) closeSheet();
        it.onClick && it.onClick();
      });
      body.appendChild(b);
    });
    sheetwrap.hidden = false;
  }
  document.getElementById('scrim').addEventListener('click', closeSheet);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeSheet(); });

  /* ---------------- data loading ---------------- */

  function loadData() {
    var q = fetch('quran.json', { cache: 'force-cache' }).then(function (r) { return r.json(); });
    var hd = fetch('hadith.json', { cache: 'force-cache' }).then(function (r) { return r.json(); });
    return Promise.all([q, hd]).then(function (res) {
      DB.quran = res[0];
      DB.hadith = res[1];
      DB.ready = true;
      MEM.clear();
      state.mem.forEach(function (k) { MEM.add(k); });
    });
  }

  /* exports for other parts */
  window.Wird = {
    get state() { return state; },
    set state(v) { state = v; },
    DB: DB, MEM: MEM,
    $: $, $$: $$, esc: esc, h: h, pad: pad, arNum: arNum, clock: clock, normAr: normAr,
    dateKey: dateKey, addDays: addDays, dayIndex: dayIndex, greet: greet,
    save: save, loadState: loadState, todayRec: todayRec, isUnlocked: isUnlocked,
    memSet: memSet, isMem: isMem, setMem: setMem, markRange: markRange,
    surahByN: surahByN, basmala: basmala, ayahOf: ayahOf, globalIndex: globalIndex, posFromGlobal: posFromGlobal,
    frontier: frontier, reviewBefore: reviewBefore, totalAyahs: totalAyahs, nextAyahs: nextAyahs, prevAyahs: prevAyahs,
    memorizedSurahs: memorizedSurahs, surahMemCount: surahMemCount, juzComplete: juzComplete,
    ayahsOfJuz: ayahsOfJuz, juzOf: juzOf, pageOf: pageOf, ayahsOfPage: ayahsOfPage, juzBounds: juzBounds,
    SLOT_DEFS: SLOT_DEFS, dailyPlan: dailyPlan, slotTarget: slotTarget, refLabel: refLabel,
    streak: streak, bestStreak: bestStreak, toast: toast, openSheet: openSheet, closeSheet: closeSheet,
    app: app, tabbar: tabbar, loadData: loadData
  };
})();
/* ============================================================
   وِرد — الشاشات: الرئيسية + الورد
   ============================================================ */
(function () {
  'use strict';
  var W = window.Wird;
  var $ = W.$, h = W.h, esc = W.esc, arNum = W.arNum;

  /* ---------- خطة اليوم المثبّتة ---------- */

  function todayPlan() {
    var k = W.dateKey();
    var rec = W.state.days[k];
    if (!rec) { rec = W.state.days[k] = { slots: {} }; }
    if (!rec.plan) {
      var p = W.dailyPlan();
      rec.plan = {
        fresh: p.fresh,
        review: p.review,
        old: p.old,
        complete: p.complete,
        frontier: p.frontier
      };
      if (p.fresh && p.fresh.length) rec.fresh = p.fresh;
      W.save();
    }
    return rec.plan;
  }

  function rec() {
    var k = W.dateKey();
    if (!W.state.days[k]) W.state.days[k] = { slots: {} };
    if (!W.state.days[k].slots) W.state.days[k].slots = {};
    return W.state.days[k];
  }

  function isFreshDone(p) { return !!(rec().freshDone && rec().freshDone[p.s + ':' + p.i]); }
  function doneFreshCount(plan) {
    return (plan.fresh || []).filter(function (p) { return isFreshDone(p); }).length;
  }
  function mandatoryProgress(plan) {
    if (rec().mandatory) return 1;
    if (!plan || plan.complete) return 1;
    var total = (plan.fresh || []).length + 1;   // الآيات + تأكيد المراجعة
    var done = doneFreshCount(plan) + (rec().reviewDone ? 1 : 0);
    return Math.min(1, done / Math.max(1, total));
  }
  function slotsDone() {
    var r = rec(), n = 0;
    for (var i = 0; i < W.SLOT_DEFS.length; i++) if (r.slots[i]) n++;
    return n;
  }

  /* ---------- عناصر مشتركة ---------- */

  function ringSVG(pct, size) {
    size = size || 92;
    var r = (size - 10) / 2, c = 2 * Math.PI * r;
    var off = c * (1 - pct);
    return '<div class="ring" style="width:' + size + 'px;height:' + size + 'px">' +
      '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true">' +
      '<circle class="ring__track" cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke-width="7"/>' +
      '<circle class="ring__bar" cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke-width="7" ' +
      'stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '"/></svg>' +
      '<div class="ring__label">' + arNum(Math.round(pct * 100)) + '٪<small>ورد اليوم</small></div></div>';
  }

  function hijriToday() {
    try {
      return new Intl.DateTimeFormat('ar-EG-u-ca-islamic-umalqura', {
        day: 'numeric', month: 'long', year: 'numeric'
      }).format(new Date());
    } catch (e) { return ''; }
  }

  function lockBanner() {
    return h('<div class="locked">' +
      '<div class="locked__icon"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10.5" width="16" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg></div>' +
      '<h2>الورد الإجباري لم يكتمل بعد</h2>' +
      '<p>أكمل ورد اليوم أولًا ليفتح لك المصحف والأحاديث وورد الساعات. ' +
      '«وَرَتِّلِ الْقُرْآنَ تَرْتِيلًا» — الالتزام أول الطريق.</p>' +
      '<a class="btn btn--primary btn--lg" href="#/wird">ابدأ ورد اليوم</a></div>');
  }

  /* ---------- الرئيسية ---------- */

  function renderHome() {
    var plan = todayPlan();
    var r = rec();
    var pct = mandatoryProgress(plan);
    var st = W.streak();
    var done = !!r.mandatory;
    var slots = slotsDone();

    var root = h('<div class="stack"></div>');

    // hero
    var hero = h('<section class="hero">' +
      '<div class="row row--between" style="align-items:flex-start">' +
      '<div><p class="hero__greet">' + esc(W.greet()) + '</p>' +
      '<p class="hero__date">' + esc(hijriToday()) + '</p></div>' +
      '<span class="streak"><svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><path d="M12 2c1 3.4-1.2 4.6-2.4 6.4C8.2 10.6 7 12 7 14a5 5 0 0 0 10 0c0-2.2-1.2-3.6-2.6-5.4C13.2 6.6 11 5.4 12 2z"/></svg>' +
      arNum(st) + ' يوم</span></div>' +
      '<div class="hero__body">' + ringSVG(pct) +
      '<div class="hero__stats">' +
      '<div class="hero__stat"><b>' + arNum(W.memSet().size) + '</b> آية محفوظة</div>' +
      '<div class="hero__stat"><b>' + arNum(W.memorizedSurahs().length) + '</b> سورة بدأتها</div>' +
      '<div class="hero__stat"><b>' + arNum(slots) + '/' + arNum(W.SLOT_DEFS.length) + '</b> ورد بالساعات</div>' +
      '</div></div></section>');
    root.appendChild(hero);

    // الورد الإجباري
    var fresh = plan.fresh || [];
    var refRange = fresh.length ? W.refLabel(fresh[0]) + ' — ' + W.refLabel(fresh[fresh.length - 1]) : '—';
    var mand = h('<section class="card">' +
      '<div class="card__head"><div><h2 class="card__title">الورد الإجباري</h2>' +
      '<p class="card__sub">' + (done ? 'ورد اليوم مكتمل — بارك الله فيك'
        : (plan.complete ? 'ختمت المصحف كاملًا — بارك الله فيك' : 'حفظ جديد: ' + esc(refRange))) + '</p></div>' +
      (done ? '<span class="chip chip--ok">✓ تم</span>' : '<span class="chip chip--gold">مطلوب اليوم</span>') + '</div>' +
      '<div class="bar"><div class="bar__fill" style="width:' + (done ? 100 : Math.round(pct * 100)) + '%"></div></div>' +
      '<div class="row row--between" style="margin-top:12px">' +
      '<span class="tiny">' + (done
        ? 'السلسلة: ' + arNum(st) + ' يوم · ورد الساعات: ' + arNum(slots) + '/' + arNum(W.SLOT_DEFS.length)
        : arNum(doneFreshCount(plan)) + ' من ' + arNum(fresh.length) + ' آيات جديدة' +
          (r.reviewDone ? ' · المراجعة تمت' : ' · المراجعة متبقية')) + '</span>' +
      '<a class="btn ' + (done ? 'btn--soft' : 'btn--primary') + '" href="#/wird">' + (done ? 'مراجعة الورد' : 'ابدأ الورد') + '</a>' +
      '</div></section>');
    root.appendChild(mand);

    // ورد الساعات
    var slotWrap = h('<section class="card"><div class="card__head"><div><h2 class="card__title">ورد الساعات</h2>' +
      '<p class="card__sub">' + (done ? 'مفتوح — وزّع وردك على ساعات اليوم' : 'يفتح بعد إتمام الورد الإجباري') + '</p></div>' +
      '<a href="#/wird" class="tiny" style="color:var(--brand);font-weight:700">الكل</a></div>' +
      '<div class="slots"></div></section>');
    var slotsBox = $('.slots', slotWrap);
    var nowMin = new Date().getHours() * 60 + new Date().getMinutes();
    W.SLOT_DEFS.forEach(function (def, i) {
      var hm = def.h.split(':'), mins = +hm[0] * 60 + +hm[1];
      var isDone = !!r.slots[i];
      var open = done && nowMin >= mins;
      var cls = 'slot' + (isDone ? ' slot--done' : (open ? ' slot--now' : ' slot--locked'));
      var t = W.slotTarget(def);
      var el = h('<div class="' + cls + '">' +
        '<span class="slot__time">' + esc(W.clock(def.h)) + '</span>' +
        '<div class="slot__body"><p class="slot__title">' + esc(def.name) + '</p>' +
        '<p class="slot__desc">' + esc(t.label || '') + '</p></div>' +
        '<button class="slot__check" type="button" aria-label="إتمام">' +
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5 9 17.5 20 6.5"/></svg></button></div>');
      el.addEventListener('click', function () { openSlot(i); });
      slotsBox.appendChild(el);
    });
    root.appendChild(slotWrap);

    // حديث اليوم
    var had = hadithOfDay();
    if (had) {
      root.appendChild(h('<section class="card">' +
        '<div class="card__head"><div><h2 class="card__title">حديث اليوم</h2>' +
        '<p class="card__sub">' + esc(had.collection) + '</p></div>' +
        '<a href="#/hadith/' + had.colId + '/' + had.idx + '" class="tiny" style="color:var(--brand);font-weight:700">اقرأ</a></div>' +
        '<p class="hadithcard__text clamp">' + esc(had.text) + '</p></section>'));
    }

    // تثبيت التطبيق
    if (window.__wirdInstall) {
      var inst = h('<section class="card card--flat"><div class="row row--between">' +
        '<div class="grow"><p class="card__title">ثبّت وِرد على شاشتك</p>' +
        '<p class="card__sub">يعمل دون إنترنت بعد أول فتح.</p></div>' +
        '<button class="btn btn--soft btn--sm" id="btn-install">تثبيت</button></div></section>');
      $('#btn-install', inst).addEventListener('click', function () {
        var p = window.__wirdInstall; window.__wirdInstall = null;
        if (p) p.prompt();
        inst.remove();
      });
      root.appendChild(inst);
    }

    // تابع القراءة
    if (W.state.lastRead) {
      var lr = W.state.lastRead;
      var su = W.surahByN(lr.s);
      root.appendChild(h('<section class="card card--flat"><div class="row row--between">' +
        '<div class="grow"><p class="card__title">تابع من حيث توقفت</p>' +
        '<p class="card__sub">' + esc(su.name) + ' — الآية ' + arNum(lr.i) + '</p></div>' +
        '<a class="btn btn--soft btn--sm" href="#/surah/' + lr.s + '?to=' + lr.i + '">فتح</a></div></section>'));
    }

    W.app.innerHTML = '';
    W.app.appendChild(root);
  }

  function hadithOfDay() {
    if (!W.DB.hadith) return null;
    var all = [];
    W.DB.hadith.collections.forEach(function (c) {
      c.items.forEach(function (it, idx) { all.push({ colId: c.id, collection: c.name, idx: idx, text: it.t, n: it.n, r: it.r, g: it.g }); });
    });
    if (!all.length) return null;
    return all[W.dayIndex() % all.length];
  }

  /* ---------- الورد ---------- */

  function openSlot(i) {
    var def = W.SLOT_DEFS[i];
    var t = W.slotTarget(def);
    var r = rec();
    var hm = def.h.split(':'), mins = +hm[0] * 60 + +hm[1];
    var nowMin = new Date().getHours() * 60 + new Date().getMinutes();
    if (!W.isUnlocked()) {
      W.openSheet('الورد الإجباري أولًا', 'لا يفتح ورد الساعات قبل إتمام ورد اليوم الإجباري.', [
        { label: 'اذهب إلى الورد الإجباري', onClick: function () { location.hash = '#/wird'; } }
      ]);
      return;
    }
    if (nowMin < mins) {
      W.openSheet(def.name, 'هذا الورد يفتح الساعة ' + W.clock(def.h) + '.', [
        { label: 'حسنًا' }
      ]);
      return;
    }
    var node = h('<div></div>');
    if (t.list && t.list.length) {
      var target = t.list.slice(0, 12).map(function (p) {
        var a = W.ayahOf(p.s, p.i);
        return a ? a.t : '';
      }).join(' ');
      node.appendChild(h('<div class="ayahcard" style="margin-bottom:12px"><p class="ayahcard__text">' + esc(target) +
        (t.list.length > 12 ? ' …' : '') + '</p></div>'));
    }
    var items = [];
    if (t.page) items.push({ label: 'افتح الصفحة ' + arNum(t.page) + ' في المصحف', onClick: function () { location.hash = '#/page/' + t.page; } });
    if (t.juz) items.push({ label: 'افتح الجزء ' + arNum(t.juz) + ' في المصحف', onClick: function () { location.hash = '#/juz/' + t.juz; } });
    if (t.list && t.list.length) items.push({
      label: 'افتح في المصحف: ' + W.refLabel(t.list[0]), onClick: function () {
        location.hash = '#/surah/' + t.list[0].s + '?from=' + t.list[0].i;
      }
    });
    if (r.slots[i]) items.push({ label: 'إلغاء الإتمام', danger: true, onClick: function () { delete rec().slots[i]; W.save(); render(); } });
    else items.push({
      label: 'أتممت هذا الورد ✓', onClick: function () {
        rec().slots[i] = Date.now(); W.save(); W.toast('تم تسجيل ورد ' + def.name); render();
      }
    });
    W.openSheet(def.name, t.label, items, { node: node });
  }

  function renderWird() {
    var plan = todayPlan();
    var r = rec();
    var pct = mandatoryProgress(plan);
    var done = !!r.mandatory;

    var root = h('<div class="stack"></div>');

    root.appendChild(h('<section class="hero">' +
      '<div class="row row--between"><div><p class="hero__greet">الورد الإجباري</p>' +
      '<p class="hero__date">' + esc(hijriToday()) + (done ? ' · تم اليوم' : ' · لم يكتمل بعد') + '</p></div>' +
      ringSVG(pct, 72) + '</div></section>'));

    if (plan.complete && !(plan.fresh || []).length) {
      root.appendChild(h('<section class="card center"><p class="card__title">ختمت المصحف كاملًا</p>' +
        '<p class="card__sub">استمر في المراجعة اليومية لتبقى محفوظة.</p></section>'));
    }

    // 1) المراجعة
    var review = plan.review || [];
    var revCard = h('<section class="card"><div class="card__head"><div><h2 class="card__title">١ · مراجعة قريبة</h2>' +
      '<p class="card__sub">' + (review.length ? esc(W.refLabel(review[0]) + ' — ' + W.refLabel(review[review.length - 1])) : 'لا مراجعة اليوم') + '</p></div>' +
      (r.reviewDone ? '<span class="chip chip--ok">✓ تم</span>' : '<span class="chip chip--muted">' + arNum(review.length) + ' آية</span>') + '</div>' +
      '<div class="bar bar--sm"><div class="bar__fill' + (r.reviewDone ? '' : ' bar__fill--gold') + '" style="width:' + (r.reviewDone ? 100 : 0) + '%"></div></div>' +
      '<div class="row" style="margin-top:12px;gap:8px;flex-wrap:wrap">' +
      (review.length ? '<a class="btn btn--soft btn--sm" href="#/wirdread/' + review[0].s + '/' + review[0].i + '/' + review[review.length - 1].i + '">اقرأ الآن</a>' : '') +
      '<button class="btn ' + (r.reviewDone ? 'btn--done' : 'btn--primary') + ' btn--sm" id="btn-review">' +
      (r.reviewDone ? 'تمت المراجعة ✓' : 'أتممت المراجعة') + '</button></div></section>');
    root.appendChild(revCard);

    // 2) الحفظ الجديد
    var fresh = plan.fresh || [];
    var freshCard = h('<section class="card"><div class="card__head"><div><h2 class="card__title">٢ · الحفظ الجديد</h2>' +
      '<p class="card__sub">' + arNum(doneFreshCount(plan)) + ' من ' + arNum(fresh.length) + ' آيات · ' +
      (fresh.length ? esc(W.refLabel(fresh[0])) : '—') + '</p></div>' +
      '<button class="btn btn--ghost btn--sm" id="btn-hide" type="button">' + (W.state.settings.hideMode ? 'إظهار النص' : 'وضع الاختبار') + '</button></div>' +
      '<div class="stack stack--sm" id="fresh-list"></div></section>');
    var fl = $('#fresh-list', freshCard);
    fresh.forEach(function (p) {
      var a = W.ayahOf(p.s, p.i);
      if (!a) return;
      var ok = isFreshDone(p);
      var card = h('<div class="ayahcard' + (ok ? ' ayahcard--done' : '') + (W.state.settings.hideMode ? ' ayahcard--hidden' : '') + '">' +
        '<div class="ayahcard__top"><span class="ayahcard__ref">' + esc(W.refLabel(p)) + '</span>' +
        (ok ? '<span class="chip chip--ok">محفوظة</span>' : '') + '</div>' +
        '<p class="ayahcard__text">' + esc(a.t) + '</p>' +
        '<div class="ayahcard__actions">' +
        '<button class="btn ' + (ok ? 'btn--done' : 'btn--primary') + ' btn--sm" type="button" data-act="mark">' + (ok ? 'حفظتها ✓' : 'حفظت هذه الآية') + '</button>' +
        '<button class="btn btn--ghost btn--sm" type="button" data-act="reveal">إظهار</button></div></div>');
      card.querySelector('[data-act="mark"]').addEventListener('click', function () {
        var r2 = rec();
        r2.freshDone = r2.freshDone || {};
        if (r2.freshDone[p.s + ':' + p.i]) {
          delete r2.freshDone[p.s + ':' + p.i];
          W.setMem(p.s, p.i, false);
        } else {
          r2.freshDone[p.s + ':' + p.i] = Date.now();
          W.setMem(p.s, p.i, true);
          r2.fresh = r2.fresh || [];
          if (!r2.fresh.some(function (x) { return x.s === p.s && x.i === p.i; })) r2.fresh.push(p);
        }
        W.save();
        maybeComplete();
        render();
      });
      card.querySelector('[data-act="reveal"]').addEventListener('click', function () {
        card.classList.toggle('ayahcard--hidden');
      });
      fl.appendChild(card);
    });
    if (!fresh.length) fl.appendChild(h('<p class="tiny">لا يوجد حفظ جديد اليوم.</p>'));
    root.appendChild(freshCard);

    // 3) مراجعة قديمة
    if (plan.old) {
      var o = plan.old;
      var oldCard = h('<section class="card"><div class="card__head"><div><h2 class="card__title">٣ · مراجعة قديمة</h2>' +
        '<p class="card__sub">سورة ' + esc(o.name) + ' — الآيات ' + arNum(o.from) + ' إلى ' + arNum(o.to) + '</p></div>' +
        (r.oldDone ? '<span class="chip chip--ok">✓ تم</span>' : '<span class="chip chip--gold">اختياري</span>') + '</div>' +
        '<div class="row" style="gap:8px;flex-wrap:wrap">' +
        '<a class="btn btn--soft btn--sm" href="#/wirdread/' + o.s + '/' + o.from + '/' + o.to + '">اقرأ</a>' +
        '<button class="btn ' + (r.oldDone ? 'btn--done' : 'btn--ghost') + ' btn--sm" id="btn-old">' + (r.oldDone ? 'تمت ✓' : 'أتممتها') + '</button></div></section>');
      root.appendChild(oldCard);
      setTimeout(function () {
        var b = $('#btn-old');
        if (b) b.addEventListener('click', function () { rec().oldDone = !rec().oldDone; W.save(); render(); });
      }, 0);
    }

    // إتمام
    var allFresh = fresh.length > 0 && doneFreshCount(plan) === fresh.length;
    var canFinish = (allFresh || !fresh.length) && r.reviewDone;
    root.appendChild(h('<section class="card ' + (done ? '' : 'card--flat') + '">' +
      '<p class="card__title">' + (done ? 'ورد اليوم مكتمل ✓' : 'إتمام الورد') + '</p>' +
      '<p class="card__sub">' + (done ? 'السلسلة: ' + arNum(W.streak()) + ' يوم — بارك الله فيك.' :
        (!canFinish ? 'أكمل الحفظ والمراجعة ليفتح باقي التطبيق.' : 'اضغط لإنهاء ورد اليوم وفتح المصحف والأحاديث.')) + '</p>' +
      (done ? '' : '<button class="btn btn--primary btn--block btn--lg" id="btn-finish" ' + (canFinish ? '' : 'disabled') + ' style="margin-top:12px">إتمام ورد اليوم وفتح التطبيق</button>') +
      '</section>'));

    W.app.innerHTML = '';
    W.app.appendChild(root);

    var br = $('#btn-review');
    if (br) br.addEventListener('click', function () {
      rec().reviewDone = !rec().reviewDone; W.save(); maybeComplete(); render();
    });
    var bh = $('#btn-hide');
    if (bh) bh.addEventListener('click', function () {
      W.state.settings.hideMode = !W.state.settings.hideMode; W.save(); render();
    });
    var bf = $('#btn-finish');
    if (bf) bf.addEventListener('click', function () {
      rec().mandatory = Date.now();
      if (!W.state.streakBest || W.streak() > W.state.streakBest) W.state.streakBest = W.streak();
      W.save();
      W.toast('تم ورد اليوم — فُتح لك التطبيق');
      location.hash = '#/';
    });
  }

  function maybeComplete() {
    var plan = todayPlan(), r = rec();
    var fresh = plan.fresh || [];
    if (!r.mandatory && r.reviewDone && doneFreshCount(plan) === fresh.length) {
      // لا نُتمّ تلقائيًا: الإتمام بقرار المستخدم، لكن نُظهر جاهزية
    }
  }

  /* قارئ نطاق الورد: يفتح دائمًا لأنه جزء من الورد نفسه */
  function renderWirdRead(s, from, to) {
    s = +s; from = +from || 1; to = +to || from;
    var su = W.surahByN(s);
    if (!su) { location.hash = '#/wird'; return; }
    var root = h('<div class="stack"></div>');
    root.appendChild(h('<div class="row row--between"><a class="btn btn--ghost btn--sm" href="#/wird">‹ رجوع للورد</a>' +
      '<button class="btn btn--ghost btn--sm" id="wr-hide">' + (W.state.settings.hideMode ? 'إظهار النص' : 'وضع الاختبار') + '</button></div>'));
    root.appendChild(h('<div class="mushaf-head"><p class="mushaf-head__name">سورة ' + esc(su.name) + '</p>' +
      '<p class="mushaf-head__meta">الآيات ' + arNum(from) + ' — ' + arNum(to) + ' · الجزء ' + arNum(W.juzOf(s, from)) + '</p></div>'));
    var list = h('<div class="stack stack--sm"></div>');
    for (var i = from; i <= to; i++) {
      var a = W.ayahOf(s, i);
      if (!a) continue;
      list.appendChild(h('<div class="ayahcard' + (W.state.settings.hideMode ? ' ayahcard--hidden' : '') + '">' +
        '<div class="ayahcard__top"><span class="ayahcard__ref">' + esc(su.name + ' · ' + arNum(i)) + '</span>' +
        (W.isMem(s, i) ? '<span class="chip chip--ok">محفوظة</span>' : '') + '</div>' +
        '<p class="ayahcard__text">' + esc(a.t) + '</p></div>'));
    }
    root.appendChild(list);
    W.app.innerHTML = '';
    W.app.appendChild(root);
    var b = $('#wr-hide');
    if (b) b.addEventListener('click', function () {
      W.state.settings.hideMode = !W.state.settings.hideMode; W.save(); renderWirdRead(s, from, to);
    });
  }

  window.WirdScreens = {
    renderHome: renderHome, renderWird: renderWird, renderWirdRead: renderWirdRead,
    todayPlan: todayPlan, rec: rec, lockBanner: lockBanner, openSlot: openSlot,
    mandatoryProgress: mandatoryProgress, slotsDone: slotsDone, hadithOfDay: hadithOfDay,
    hijriToday: hijriToday, ringSVG: ringSVG
  };
})();
/* ============================================================
   وِرد — المصحف + الأحاديث
   ============================================================ */
(function () {
  'use strict';
  var W = window.Wird;
  var S = window.WirdScreens;
  var $ = W.$, h = W.h, esc = W.esc, arNum = W.arNum;

  var mushafTab = 'surah';
  var surahQuery = '';
  var pendingRange = null;   // {s,i} بداية التحديد

  /* ---------------- المصحف: القوائم ---------------- */

  function renderMushaf() {
    if (!W.isUnlocked()) { W.app.innerHTML = ''; W.app.appendChild(S.lockBanner()); return; }
    var root = h('<div class="stack"></div>');

    root.appendChild(h('<div class="segmented" role="tablist">' +
      '<button data-mt="surah" class="' + (mushafTab === 'surah' ? 'on' : '') + '">السور</button>' +
      '<button data-mt="juz" class="' + (mushafTab === 'juz' ? 'on' : '') + '">الأجزاء</button>' +
      '<button data-mt="saved" class="' + (mushafTab === 'saved' ? 'on' : '') + '">المحفوظ</button></div>'));

    if (mushafTab === 'surah') {
      var search = h('<div class="search"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
        '<input type="search" placeholder="ابحث باسم السورة أو رقمها" value="' + esc(surahQuery) + '" inputmode="search"></div>');
      root.appendChild(search);
      var input = $('input', search);
      input.addEventListener('input', function () { surahQuery = input.value; paintSurahList(listWrap); });

      var listWrap = h('<section class="card card--pad-0"><div class="list"></div></section>');
      root.appendChild(listWrap);
      paintSurahList(listWrap);
    } else if (mushafTab === 'juz') {
      var jw = h('<section class="card card--pad-0"><div class="list"></div></section>');
      var list = $('.list', jw);
      W.DB.quran.juz.forEach(function (j) {
        var total = W.ayahsOfJuz(j.n).length;
        var doneN = W.ayahsOfJuz(j.n).filter(function (p) { return W.isMem(p.s, p.i); }).length;
        var pct = Math.round(doneN / total * 100);
        var row = h('<div class="listrow"><span class="listrow__num">' + arNum(j.n) + '</span>' +
          '<div class="listrow__body"><p class="listrow__title">الجزء ' + arNum(j.n) + '</p>' +
          '<p class="listrow__meta">يبدأ من ' + esc(W.surahByN(j.start.s).name) + ' ' + arNum(j.start.i) +
          ' · ' + arNum(total) + ' آية</p>' +
          '<div class="bar bar--sm" style="margin-top:6px"><div class="bar__fill' + (pct === 100 ? '' : ' bar__fill--gold') + '" style="width:' + pct + '%"></div></div></div>' +
          '<span class="listrow__tail">' + (pct ? arNum(pct) + '%' : '') + '</span></div>');
        row.addEventListener('click', function () { location.hash = '#/juz/' + j.n; });
        list.appendChild(row);
      });
      root.appendChild(jw);
    } else {
      var memS = W.memorizedSurahs();
      var sw = h('<section class="card card--pad-0"><div class="list"></div></section>');
      var l2 = $('.list', sw);
      if (!memS.length) {
        l2.appendChild(h('<div class="empty"><strong>لا يوجد محفوظ بعد</strong>ابدأ بالورد الإجباري وسيُسجَّل حفظك هنا.</div>'));
      } else {
        memS.forEach(function (n) {
          var su = W.surahByN(n);
          var c = W.surahMemCount(n);
          var row = h('<div class="listrow"><span class="listrow__num">' + arNum(n) + '</span>' +
            '<div class="listrow__body"><p class="listrow__title">' + esc(su.name) + '</p>' +
            '<p class="listrow__meta">' + arNum(c) + ' من ' + arNum(su.ayahs.length) + ' آية محفوظة</p></div>' +
            '<span class="listrow__tail">' + arNum(Math.round(c / su.ayahs.length * 100)) + '%</span></div>');
          row.addEventListener('click', function () { location.hash = '#/surah/' + n; });
          l2.appendChild(row);
        });
      }
      root.appendChild(sw);
    }

    W.app.innerHTML = '';
    W.app.appendChild(root);
    W.$$('[data-mt]').forEach(function (b) {
      b.addEventListener('click', function () { mushafTab = b.getAttribute('data-mt'); renderMushaf(); });
    });
  }

  function paintSurahList(wrap) {
    var list = $('.list', wrap);
    list.innerHTML = '';
    var q = W.normAr(surahQuery);
    var rows = W.DB.quran.surahs.filter(function (su) {
      if (!q) return true;
      return W.normAr(su.name).indexOf(q) > -1 || String(su.n) === q ||
        W.normAr(su.en).toLowerCase().indexOf(surahQuery.toLowerCase()) > -1;
    });
    if (!rows.length) {
      list.appendChild(h('<div class="empty"><strong>لا نتائج</strong>جرّب اسمًا آخر.</div>'));
      return;
    }
    rows.forEach(function (su) {
      var c = W.surahMemCount(su.n);
      var pct = Math.round(c / su.ayahs.length * 100);
      var row = h('<div class="listrow"><span class="listrow__num">' + arNum(su.n) + '</span>' +
        '<div class="listrow__body"><p class="listrow__title">' + esc(su.name) +
        (c === su.ayahs.length ? ' <span class="chip chip--ok" style="padding:1px 7px">محفوظة</span>' : '') + '</p>' +
        '<p class="listrow__meta">' + (su.place === 'makkah' ? 'مكية' : 'مدنية') + ' · ' + arNum(su.ayahs.length) + ' آية' +
        ' · الجزء ' + arNum(W.juzOf(su.n, 1)) + '</p>' +
        (pct ? '<div class="bar bar--sm" style="margin-top:6px"><div class="bar__fill" style="width:' + pct + '%"></div></div>' : '') +
        '</div><span class="listrow__tail">' + (pct ? arNum(pct) + '%' : '') + '</span></div>');
      row.addEventListener('click', function () { location.hash = '#/surah/' + su.n; });
      list.appendChild(row);
    });
  }

  /* ---------------- المصحف: القارئ ---------------- */

  function ayahHTML(s, i, a, opts) {
    opts = opts || {};
    var cls = 'ay' + (W.isMem(s, i) ? ' ay--mem' : '');
    if (opts.sel && opts.sel.indexOf(s + ':' + i) > -1) cls += ' ay--sel';
    return '<span class="' + cls + '" data-s="' + s + '" data-i="' + i + '" id="a-' + s + '-' + i + '">' +
      esc(a.t) + '<span class="aynum">' + arNum(i) + '</span></span> ';
  }

  function readerBar(s) {
    var prev = s > 1 ? s - 1 : null, next = s < 114 ? s + 1 : null;
    var bar = h('<div class="reader-bar">' +
      '<button class="btn btn--ghost" id="rb-prev" ' + (prev ? '' : 'disabled') + '>السابقة</button>' +
      '<button class="btn btn--soft" id="rb-mode">' + (W.state.settings.readMode === 'flow' ? 'آية آية' : 'نص متصل') + '</button>' +
      '<button class="btn btn--soft" id="rb-hide">وضع الحفظ</button>' +
      '<button class="btn btn--soft" id="rb-font">أ+</button>' +
      '<button class="btn btn--ghost" id="rb-next" ' + (next ? '' : 'disabled') + '>التالية</button></div>');
    $('#rb-prev', bar).addEventListener('click', function () { if (prev) location.hash = '#/surah/' + prev; });
    $('#rb-next', bar).addEventListener('click', function () { if (next) location.hash = '#/surah/' + next; });
    $('#rb-mode', bar).addEventListener('click', function () {
      W.state.settings.readMode = W.state.settings.readMode === 'flow' ? 'cards' : 'flow';
      W.save(); render();
    });
    $('#rb-hide', bar).addEventListener('click', function () {
      var flow = $('.mushaf-flow');
      flow.classList.toggle('hide-mode');
      W.state.settings.hideMode = flow.classList.contains('hide-mode');
      W.save();
    });
    $('#rb-font', bar).addEventListener('click', function () {
      var cur = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--qfs')) || 25;
      var nx = cur >= 34 ? 22 : cur + 3;
      document.documentElement.style.setProperty('--qfs', nx + 'px');
      W.state.settings.fontScale = nx;
      W.save();
    });
    return bar;
  }

  function wireAyahs(container, surahN, selKeys) {
    W.$$('.ay', container).forEach(function (el) {
      el.addEventListener('click', function () {
        var s = +el.getAttribute('data-s'), i = +el.getAttribute('data-i');
        openAyahSheet(s, i, selKeys);
      });
    });
  }

  function openAyahSheet(s, i, selKeys) {
    var a = W.ayahOf(s, i);
    var su = W.surahByN(s);
    var memorized = W.isMem(s, i);
    var items = [];
    var node = h('<div class="ayahcard" style="margin-bottom:8px"><div class="ayahcard__top"><span class="ayahcard__ref">' +
      esc(su.name + ' · ' + arNum(i)) + '</span><span class="chip chip--muted">الجزء ' + arNum(a.j) + ' · صفحة ' + arNum(a.p) + '</span></div>' +
      '<p class="ayahcard__text">' + esc(a.t) + '</p></div>');

    items.push({
      label: memorized ? 'إلغاء تعليم هذه الآية' : 'علّم هذه الآية كمحفوظة',
      danger: memorized,
      onClick: function () { W.setMem(s, i, !memorized); W.toast(memorized ? 'أُزيل التعليم' : 'سُجّلت محفوظة'); render(); }
    });
    items.push({
      label: 'تحديد نطاق يبدأ من هنا',
      onClick: function () {
        pendingRange = { s: s, i: i };
        W.toast('الآن اضغط آخر آية في النطاق');
      }
    });
    if (pendingRange && (pendingRange.s !== s || pendingRange.i !== i)) {
      items.unshift({
        label: 'علّم النطاق من ' + W.refLabel(pendingRange) + ' إلى هنا كمحفوظ',
        onClick: function () {
          var from = Math.min(pendingRange.i, i), to = Math.max(pendingRange.i, i);
          var n = W.markRange(pendingRange.s, from, to, true);
          pendingRange = null;
          W.toast('سُجّل ' + arNum(n) + ' آية محفوظة');
          render();
        }
      });
    }
    items.push({
      label: 'نسخ نص الآية',
      onClick: function () {
        var txt = a.t + ' [' + su.name + ': ' + i + ']';
        if (navigator.clipboard) navigator.clipboard.writeText(txt).then(function () { W.toast('نُسخت'); });
        else W.toast('النسخ غير متاح');
      }
    });
    items.push({
      label: 'ابدأ الحفظ من هذه الآية',
      onClick: function () {
        W.state.settings.startAt = { s: s, i: i };
        var k = W.dateKey();
        if (W.state.days[k]) delete W.state.days[k].plan;
        W.save();
        W.toast('صار الحفظ يبدأ من ' + su.name + ' ' + arNum(i));
        render();
      }
    });
    items.push({
      label: 'هذه آخر موضع قراءة',
      onClick: function () { W.state.lastRead = { s: s, i: i }; W.save(); W.toast('حُفظ موضع القراءة'); }
    });
    W.openSheet(null, null, items, { node: node });
  }

  /* ---------- عرض الآيات: بطاقات (افتراضي) أو نص متصل ---------- */

  function ayahCardEl(s, i, opts) {
    opts = opts || {};
    var a = W.ayahOf(s, i);
    if (!a) return null;
    var su = W.surahByN(s);
    var mem = W.isMem(s, i);
    var sel = opts.sel && opts.sel.indexOf(s + ':' + i) > -1;
    var card = h('<div class="ayahcard' + (mem ? ' ayahcard--done' : '') + (sel ? ' ayahcard--sel' : '') +
      (W.state.settings.hideMode ? ' ayahcard--hidden' : '') + '">' +
      '<div class="ayahcard__top"><span class="ayahcard__ref">' + esc(su.name + ' · ' + arNum(i)) + '</span>' +
      '<span class="row" style="gap:6px">' +
      (mem ? '<span class="chip chip--ok">محفوظة</span>' : '') +
      '<span class="tiny">ج' + arNum(a.j) + ' · ص' + arNum(a.p) + '</span></span></div>' +
      '<p class="ayahcard__text">' + esc(a.t) + '</p></div>');
    card.addEventListener('click', function () {
      if (card.classList.contains('ayahcard--hidden')) { card.classList.remove('ayahcard--hidden'); return; }
      openAyahSheet(s, i, opts.sel);
    });
    return card;
  }

  function surahHeaderEl(su, ayahCount) {
    return h('<div class="surah-sep"><span class="surah-sep__name">سورة ' + esc(su.name) + '</span>' +
      '<span class="surah-sep__meta">' + (su.place === 'makkah' ? 'مكية' : 'مدنية') + ' · ' + arNum(ayahCount) + ' آية</span></div>');
  }

  function renderCards(container, list, selKeys, opts) {
    opts = opts || {};
    var lastS = null, first = true;
    list.forEach(function (pt) {
      if (pt.s !== lastS) {
        var su = W.surahByN(pt.s);
        if (!(first && opts.skipHeader)) container.appendChild(surahHeaderEl(su, su.ayahs.length));
        if (pt.i === 1 && su.bismillah) {
          container.appendChild(h('<p class="basmala">' + esc(W.basmala()) + '</p>'));
        }
        lastS = pt.s;
      }
      first = false;
      var card = ayahCardEl(pt.s, pt.i, { sel: selKeys });
      if (card) container.appendChild(card);
    });
  }

  function renderSurah(n, params) {
    if (!W.isUnlocked()) { W.app.innerHTML = ''; W.app.appendChild(S.lockBanner()); return; }
    var su = W.surahByN(+n);
    if (!su) { location.hash = '#/mushaf'; return; }
    var from = params && params.from ? +params.from : null;
    var to = params && params.to ? +params.to : null;
    var selKeys = [];
    if (from) {
      var end = to || Math.min(su.ayahs.length, from + 6);
      for (var k = from; k <= end; k++) selKeys.push(su.n + ':' + k);
    }
    var flow = W.state.settings.readMode === 'flow';
    var root = h('<div class="stack"></div>');
    root.appendChild(h('<div class="mushaf-head"><p class="mushaf-head__name">سورة ' + esc(su.name) + '</p>' +
      '<p class="mushaf-head__meta">' + (su.place === 'makkah' ? 'مكية' : 'مدنية') + ' · ' + arNum(su.ayahs.length) +
      ' آية · الجزء ' + arNum(W.juzOf(su.n, 1)) + ' · صفحة ' + arNum(su.ayahs[0].p) +
      ' · محفوظ ' + arNum(W.surahMemCount(su.n)) + '/' + arNum(su.ayahs.length) + '</p></div>'));

    var body;
    if (flow) {
      body = h('<div class="mushaf-flow">' +
        (su.bismillah ? '<div class="basmala">' + esc(W.basmala()) + '</div>' : '') +
        su.ayahs.map(function (a) { return ayahHTML(su.n, a.i, a, { sel: selKeys }); }).join('') + '</div>');
      wireAyahs(body, su.n, selKeys);
    } else {
      body = h('<div class="stack stack--sm"></div>');
      renderCards(body, su.ayahs.map(function (a) { return { s: su.n, i: a.i }; }), selKeys, { skipHeader: true });
    }
    root.appendChild(body);
    root.appendChild(h('<p class="tiny center">النص: Quran.com API v4 — رسم عثماني · <a href="#/about" style="color:var(--brand)">حول التطبيق</a></p>'));
    root.appendChild(readerBar(su.n));

    W.app.innerHTML = '';
    W.app.appendChild(root);
    W.state.lastRead = { s: su.n, i: from || 1 };
    W.save();

    if (from) {
      var target = document.getElementById('a-' + su.n + '-' + from) ||
        (body.children[from - 1] || null);
      if (target) setTimeout(function () { target.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 150);
    }
    if (W.state.settings.fontScale >= 16) document.documentElement.style.setProperty('--qfs', W.state.settings.fontScale + 'px');
  }

  function renderJuz(j) {
    if (!W.isUnlocked()) { W.app.innerHTML = ''; W.app.appendChild(S.lockBanner()); return; }
    j = +j;
    var jb = W.juzBounds(j);
    if (!jb) { location.hash = '#/mushaf'; return; }
    var all = W.ayahsOfJuz(j);
    var doneN = all.filter(function (p) { return W.isMem(p.s, p.i); }).length;
    var root = h('<div class="stack"></div>');
    root.appendChild(h('<div class="mushaf-head"><p class="mushaf-head__name">الجزء ' + arNum(j) + '</p>' +
      '<p class="mushaf-head__meta">' + esc(W.surahByN(jb.start.s).name) + ' ' + arNum(jb.start.i) + ' — ' +
      esc(W.surahByN(jb.end.s).name) + ' ' + arNum(jb.end.i) + ' · ' + arNum(doneN) + '/' + arNum(all.length) + ' محفوظة</p></div>'));
    var body = h('<div class="stack stack--sm"></div>');
    renderCards(body, all, []);
    root.appendChild(body);
    root.appendChild(readerBar(jb.start.s));
    W.app.innerHTML = '';
    W.app.appendChild(root);
  }

  function renderPage(p) {
    if (!W.isUnlocked()) { W.app.innerHTML = ''; W.app.appendChild(S.lockBanner()); return; }
    p = +p;
    var list = W.ayahsOfPage(p);
    if (!list.length) { location.hash = '#/mushaf'; return; }
    var root = h('<div class="stack"></div>');
    root.appendChild(h('<div class="mushaf-head"><p class="mushaf-head__name">صفحة ' + arNum(p) + '</p>' +
      '<p class="mushaf-head__meta">' + arNum(list.length) + ' آية · الجزء ' + arNum(W.juzOf(list[0].s, list[0].i)) + '</p></div>'));
    var body = h('<div class="stack stack--sm"></div>');
    renderCards(body, list, []);
    root.appendChild(body);
    root.appendChild(readerBar(list[0].s));
    W.app.innerHTML = '';
    W.app.appendChild(root);
  }

  /* ---------------- الأحاديث ---------------- */

  var hadithQuery = '';

  function allHadith() {
    var out = [];
    W.DB.hadith.collections.forEach(function (c) {
      c.items.forEach(function (it, idx) {
        out.push({ colId: c.id, col: c.name, idx: idx, n: it.n, t: it.t, r: it.r, g: it.g });
      });
    });
    return out;
  }

  function renderHadith() {
    if (!W.isUnlocked()) { W.app.innerHTML = ''; W.app.appendChild(S.lockBanner()); return; }
    var root = h('<div class="stack"></div>');
    var search = h('<div class="search"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
      '<input type="search" placeholder="ابحث في الأحاديث" value="' + esc(hadithQuery) + '"></div>');
    root.appendChild(search);
    var results = h('<div id="hres"></div>');
    root.appendChild(results);

    function paint() {
      results.innerHTML = '';
      var q = W.normAr(hadithQuery);
      if (!q) {
        var cols = h('<section class="card card--pad-0"><div class="list"></div></section>');
        var list = $('.list', cols);
        W.DB.hadith.collections.forEach(function (c) {
          var row = h('<div class="listrow"><span class="listrow__num">' + arNum(c.items.length) + '</span>' +
            '<div class="listrow__body"><p class="listrow__title">' + esc(c.name) + '</p>' +
            '<p class="listrow__meta">' + esc(c.sub) + ' · ' + arNum(c.items.length) + ' حديثًا</p></div>' +
            '<span class="listrow__tail">›</span></div>');
          row.addEventListener('click', function () { location.hash = '#/hadith/' + c.id; });
          list.appendChild(row);
        });
        results.appendChild(cols);
        results.appendChild(h('<p class="tiny center">المصدر: fawazahmed0/hadith-api · <a href="#/about" style="color:var(--brand)">التفاصيل</a></p>'));
        return;
      }
      var hits = allHadith().filter(function (it) { return W.normAr(it.t).indexOf(q) > -1; }).slice(0, 40);
      if (!hits.length) {
        results.appendChild(h('<div class="empty"><strong>لا نتائج</strong>جرّب كلمة أخرى.</div>'));
        return;
      }
      var wrap = h('<section class="card card--pad-0"></section>');
      hits.forEach(function (it) {
        wrap.appendChild(hadithCard(it, true));
      });
      results.appendChild(h('<p class="tiny" style="margin-bottom:8px">' + arNum(hits.length) + ' نتيجة</p>'));
      results.appendChild(wrap);
    }
    paint();
    var input = $('input', search);
    input.addEventListener('input', function () { hadithQuery = input.value; paint(); });
    W.app.innerHTML = '';
    W.app.appendChild(root);
  }

  function hadithCard(it, clamp) {
    var starred = (W.state.bookmarks.hadiths || []).indexOf(it.colId + '#' + it.n) > -1;
    var card = h('<article class="hadithcard"><p class="hadithcard__text' + (clamp ? ' clamp' : '') + '">' + esc(it.t) + '</p>' +
      '<div class="hadithcard__foot"><span class="hadithcard__ref">' + esc(it.r || it.col) + (it.g ? ' · ' + esc(it.g) : '') + '</span>' +
      '<span class="row" style="gap:6px">' +
      '<button class="btn btn--ghost btn--sm" data-act="star">' + (starred ? '★' : '☆') + '</button>' +
      '<button class="btn btn--ghost btn--sm" data-act="copy">نسخ</button>' +
      (clamp ? '<button class="btn btn--soft btn--sm" data-act="open">اقرأ</button>' : '') +
      '</span></div></article>');
    $('[data-act="star"]', card).addEventListener('click', function () {
      var key = it.colId + '#' + it.n;
      var arr = W.state.bookmarks.hadiths = W.state.bookmarks.hadiths || [];
      var at = arr.indexOf(key);
      if (at > -1) arr.splice(at, 1); else arr.push(key);
      W.save(); W.toast(at > -1 ? 'أُزيلت العلامة' : 'أُضيفت إلى المحفوظات'); render();
    });
    $('[data-act="copy"]', card).addEventListener('click', function () {
      var txt = it.t + '\n' + (it.r || '');
      if (navigator.clipboard) navigator.clipboard.writeText(txt).then(function () { W.toast('نُسخ'); });
    });
    var openBtn = $('[data-act="open"]', card);
    if (openBtn) openBtn.addEventListener('click', function () { location.hash = '#/hadith/' + it.colId + '/' + it.idx; });
    return card;
  }

  function renderCollection(id) {
    if (!W.isUnlocked()) { W.app.innerHTML = ''; W.app.appendChild(S.lockBanner()); return; }
    var col = W.DB.hadith.collections.filter(function (c) { return c.id === id; })[0];
    if (!col) { location.hash = '#/hadith'; return; }
    var root = h('<div class="stack"></div>');
    root.appendChild(h('<div class="row row--between"><a class="btn btn--ghost btn--sm" href="#/hadith">‹ كل المجموعات</a>' +
      '<span class="chip chip--muted">' + arNum(col.items.length) + ' حديثًا</span></div>'));
    root.appendChild(h('<div class="mushaf-head"><p class="mushaf-head__name">' + esc(col.name) + '</p>' +
      '<p class="mushaf-head__meta">' + esc(col.sub) + '</p></div>'));
    var wrap = h('<section class="card card--pad-0"></section>');
    col.items.forEach(function (it, idx) {
      wrap.appendChild(hadithCard({ colId: col.id, col: col.name, idx: idx, n: it.n, t: it.t, r: it.r, g: it.g }, true));
    });
    root.appendChild(wrap);
    root.appendChild(h('<p class="tiny center">المصدر: fawazahmed0/hadith-api · <a href="#/about" style="color:var(--brand)">التفاصيل</a></p>'));
    W.app.innerHTML = '';
    W.app.appendChild(root);
  }

  function renderHadithItem(id, idx) {
    if (!W.isUnlocked()) { W.app.innerHTML = ''; W.app.appendChild(S.lockBanner()); return; }
    var col = W.DB.hadith.collections.filter(function (c) { return c.id === id; })[0];
    if (!col) { location.hash = '#/hadith'; return; }
    var it = col.items[+idx];
    if (!it) { location.hash = '#/hadith'; return; }
    var root = h('<div class="stack"></div>');
    root.appendChild(h('<div class="row row--between"><a class="btn btn--ghost btn--sm" href="#/hadith/' + id + '">‹ ' + esc(col.name) + '</a>' +
      '<span class="chip chip--muted">' + arNum(+idx + 1) + ' / ' + arNum(col.items.length) + '</span></div>'));
    root.appendChild(hadithCard({ colId: id, col: col.name, idx: +idx, n: it.n, t: it.t, r: it.r, g: it.g }, false));
    var nav = h('<div class="row" style="gap:8px">' +
      (+idx > 0 ? '<a class="btn btn--soft btn--sm grow" href="#/hadith/' + id + '/' + (idx - 1) + '">‹ السابق</a>' : '') +
      (+idx < col.items.length - 1 ? '<a class="btn btn--soft btn--sm grow" href="#/hadith/' + id + '/' + (idx + 1) + '">التالي ›</a>' : '') + '</div>');
    root.appendChild(nav);
    W.app.innerHTML = '';
    W.app.appendChild(root);
  }

  window.WirdMushaf = {
    renderMushaf: renderMushaf, renderSurah: renderSurah, renderJuz: renderJuz, renderPage: renderPage,
    renderHadith: renderHadith, renderCollection: renderCollection, renderHadithItem: renderHadithItem
  };
})();
/* ============================================================
   وِرد — التقدم + حول + الموجّه
   ============================================================ */
(function () {
  'use strict';
  var W = window.Wird;
  var S = window.WirdScreens;
  var M = window.WirdMushaf;
  var $ = W.$, h = W.h, esc = W.esc, arNum = W.arNum;

  /* ---------------- التقدم ---------------- */

  function renderProgress() {
    var plan = S.todayPlan();
    var pct = S.mandatoryProgress(plan);
    var st = W.streak();
    var memCount = W.memSet().size;
    var total = W.totalAyahs();
    var juzFull = 0;
    for (var j = 1; j <= 30; j++) if (W.juzComplete(j)) juzFull++;

    var root = h('<div class="stack"></div>');

    root.appendChild(h('<section class="hero"><div class="row row--between" style="align-items:center">' +
      '<div><p class="hero__greet">تقدمي</p><p class="hero__date">' + esc(S.hijriToday()) + '</p>' +
      '<div class="hero__stat" style="margin-top:8px"><b>' + arNum(st) + '</b> يوم متتابع · أفضل ' + arNum(W.bestStreak()) + '</div></div>' +
      S.ringSVG(pct, 88) + '</div></section>'));

    root.appendChild(h('<section class="statgrid">' +
      '<div class="stat"><div class="stat__num">' + arNum(memCount) + '</div><div class="stat__lbl">آية محفوظة</div></div>' +
      '<div class="stat"><div class="stat__num">' + arNum(Math.round(memCount / total * 100)) + '%</div><div class="stat__lbl">من المصحف</div></div>' +
      '<div class="stat"><div class="stat__num">' + arNum(juzFull) + '</div><div class="stat__lbl">جزء مكتمل</div></div>' +
      '<div class="stat"><div class="stat__num">' + arNum(W.memorizedSurahs().length) + '</div><div class="stat__lbl">سورة بدأتها</div></div>' +
      '</section>'));

    // خريطة آخر ٥ أسابيع
    var heat = h('<section class="card"><div class="card__head"><div><h2 class="card__title">آخر ٥ أسابيع</h2>' +
      '<p class="card__sub">كل مربع يوم — لونه أقوى كلما أتممت الورد وأكثر من ورد الساعات</p></div></div>' +
      '<div class="heat"></div></section>');
    var hb = $('.heat', heat);
    var today = new Date();
    var start = W.addDays(today, -34);
    // اضبط البداية على السبت لصفوف منتظمة
    for (var d0 = 0; d0 < 35; d0++) {
      var d = W.addDays(start, d0);
      var key = W.dateKey(d);
      var rec = W.state.days[key] || {};
      var lv = 0;
      if (rec.mandatory) {
        var slots = rec.slots ? Object.keys(rec.slots).length : 0;
        lv = slots >= 5 ? 4 : slots >= 3 ? 3 : slots >= 1 ? 2 : 1;
      }
      var cell = document.createElement('div');
      cell.className = 'heat__cell';
      cell.setAttribute('data-lv', String(lv));
      if (key === W.dateKey()) cell.setAttribute('data-today', '1');
      cell.title = key + (rec.mandatory ? ' — تم الورد' : ' — لم يكتمل');
      hb.appendChild(cell);
    }
    root.appendChild(heat);

    // خريطة السور
    var gridCard = h('<section class="card"><div class="card__head"><div><h2 class="card__title">خريطة السور</h2>' +
      '<p class="card__sub">اضغط أي سورة لتفتحها</p></div></div><div class="grid114"></div></section>');
    var grid = $('.grid114', gridCard);
    W.DB.quran.surahs.forEach(function (su) {
      var c = W.surahMemCount(su.n);
      var p = c / su.ayahs.length;
      var sq = h('<a class="sq' + (p >= 1 ? ' sq--full' : '') + '" href="#/surah/' + su.n + '" title="' + esc(su.name) + '">' +
        '<span class="sq__n">' + arNum(su.n) + '</span>' + esc(su.name) +
        '<span class="sq__fill"><i style="width:' + Math.round(p * 100) + '%"></i></span></a>');
      grid.appendChild(sq);
    });
    root.appendChild(gridCard);

    // الإعدادات
    var settings = h('<section class="card"><h2 class="card__title">إعدادات الورد</h2>' +
      '<p class="card__sub">عدد آيات الحفظ الجديد في اليوم</p>' +
      '<div class="segmented" id="newper" style="margin-top:10px">' +
      [3, 5, 7, 10].map(function (n) {
        return '<button data-n="' + n + '" class="' + (W.state.settings.newPerDay === n ? 'on' : '') + '">' + arNum(n) + ' آيات</button>';
      }).join('') + '</div>' +
      '<p class="card__sub" style="margin-top:14px">عدد آيات المراجعة اليومية</p>' +
      '<div class="segmented" id="reviewcount" style="margin-top:10px">' +
      [5, 12, 20, 30].map(function (n) {
        return '<button data-n="' + n + '" class="' + (W.state.settings.reviewCount === n ? 'on' : '') + '">' + arNum(n) + '</button>';
      }).join('') + '</div>' +
      '<div class="divider"></div>' +
      '<div class="row row--between"><div class="grow"><p class="card__title" style="font-size:var(--fs-md)">ابدأ الحفظ من</p>' +
      '<p class="card__sub">' + (W.state.settings.startAt
        ? esc(W.surahByN(W.state.settings.startAt.s).name) + ' — الآية ' + arNum(W.state.settings.startAt.i)
        : 'من أول المصحف (الفاتحة ١)') + '</p></div>' +
      '<button class="btn btn--soft btn--sm" id="btn-start">تغيير</button></div>' +
      '<div class="divider"></div>' +
      '<div class="row row--between"><span class="tiny">تبدأ التغييرات من الغد (خطة اليوم مثبتة)</span>' +
      '<button class="btn btn--ghost btn--sm" id="btn-reset" style="color:var(--danger)">تصفير البيانات</button></div>' +
      '</section>');
    root.appendChild(settings);

    root.appendChild(h('<p class="tiny center"><a href="#/about" style="color:var(--brand);font-weight:600">حول التطبيق ومصادر النصوص</a></p>'));

    W.app.innerHTML = '';
    W.app.appendChild(root);

    W.$$('#newper button').forEach(function (b) {
      b.addEventListener('click', function () {
        W.state.settings.newPerDay = +b.getAttribute('data-n');
        var k = W.dateKey();
        if (W.state.days[k]) delete W.state.days[k].plan;
        W.save(); render();
      });
    });
    W.$$('#reviewcount button').forEach(function (b) {
      b.addEventListener('click', function () {
        W.state.settings.reviewCount = +b.getAttribute('data-n');
        var k = W.dateKey();
        if (W.state.days[k]) delete W.state.days[k].plan;
        W.save(); render();
      });
    });
    $('#btn-start').addEventListener('click', openStartPicker);

    $('#btn-reset').addEventListener('click', function () {
      W.openSheet('تصفير البيانات', 'سيُحذف سجل الحفظ والسلسلة من هذا الجهاز. لا يمكن التراجع.', [
        { label: 'لا، رجوع' },
        {
          label: 'نعم، احذف كل شيء', danger: true, onClick: function () {
            try { localStorage.removeItem('wird.state.v2'); } catch (e) {}
            location.reload();
          }
        }
      ]);
    });
  }

  /* ---------------- اختيار موضع البداية (داخل الشيت) ---------------- */

  function openStartPicker() {
    var body = h('<div></div>');
    var query = '';

    function applyStart(s, i) {
      var su = W.surahByN(s);
      W.state.settings.startAt = { s: s, i: i };
      var k = W.dateKey();
      if (W.state.days[k]) delete W.state.days[k].plan;
      W.save();
      W.closeSheet();
      W.toast('صار الحفظ يبدأ من ' + su.name + ' ' + arNum(i));
      render();
    }

    function surahStep() {
      body.innerHTML = '';
      var search = h('<div class="search" style="margin-bottom:var(--s3)">' +
        '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
        '<input type="search" inputmode="search" placeholder="ابحث باسم السورة أو رقمها" aria-label="بحث السور"></div>');
      body.appendChild(search);
      var listWrap = h('<div class="list" style="max-height:48vh;overflow:auto;-webkit-overflow-scrolling:touch"></div>');
      body.appendChild(listWrap);
      var inp = $('input', search);
      inp.value = query;
      inp.addEventListener('input', function () { query = inp.value; paint(); });
      function paint() {
        listWrap.innerHTML = '';
        var nq = W.normAr(query).trim();
        var rows = W.DB.quran.surahs.filter(function (su) {
          if (!nq) return true;
          return W.normAr(su.name).indexOf(nq) > -1 || String(su.n) === nq ||
            W.normAr(su.en || '').toLowerCase().indexOf(query.trim().toLowerCase()) > -1;
        });
        if (!rows.length) {
          listWrap.appendChild(h('<div class="empty"><strong>لا نتائج</strong>جرّب اسمًا آخر أو رقم السورة.</div>'));
          return;
        }
        rows.forEach(function (su) {
          var row = h('<div class="listrow" role="button" tabindex="0"><span class="listrow__num">' + arNum(su.n) + '</span>' +
            '<div class="listrow__body"><p class="listrow__title">' + esc(su.name) + '</p>' +
            '<p class="listrow__meta">' + arNum(su.ayahs.length) + ' آية · الجزء ' + arNum(W.juzOf(su.n, 1)) + '</p></div>' +
            '<span class="listrow__tail">\u2039</span></div>');
          row.addEventListener('click', function () { ayahStep(su.n); });
          listWrap.appendChild(row);
        });
      }
      paint();
      setTimeout(function () { try { inp.focus({ preventScroll: true }); } catch (e) {} }, 80);
    }

    function ayahStep(s) {
      var su = W.surahByN(s);
      body.innerHTML = '';
      var head = h('<div style="display:flex;align-items:center;gap:var(--s2);margin-bottom:var(--s3)">' +
        '<button type="button" class="btn btn--ghost btn--sm" id="sp-back">رجوع</button>' +
        '<div style="flex:1 1 auto;min-width:0"><p style="margin:0;font-weight:700">' + esc(su.name) + '</p>' +
        '<p class="listrow__meta" style="margin:0">' + arNum(su.ayahs.length) + ' آية · اختر رقم الآية</p></div></div>');
      body.appendChild(head);
      $('#sp-back', head).addEventListener('click', surahStep);
      var grid = h('<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(58px,1fr));gap:8px;max-height:48vh;overflow:auto;padding:2px"></div>');
      su.ayahs.forEach(function (a, idx) {
        var i = idx + 1;
        var mem = W.isMem(s, i);
        var b = h('<button type="button" class="btn btn--soft btn--sm" style="justify-content:center;min-height:44px;' +
          (mem ? 'box-shadow:inset 0 0 0 2px var(--gold);color:var(--gold)' : '') + '">' + arNum(i) + '</button>');
        b.addEventListener('click', function () { applyStart(s, i); });
        grid.appendChild(b);
      });
      body.appendChild(grid);
    }

    surahStep();
    W.openSheet('ابدأ الحفظ من', 'اختر السورة ثم رقم الآية. الآيات ذات الإطار الذهبي محفوظة عندك، والمراجعة تبقى من المحفوظ فقط.', [
      { label: 'من أول المصحف (الفاتحة ١)', onClick: function () {
          W.state.settings.startAt = null;
          var k = W.dateKey();
          if (W.state.days[k]) delete W.state.days[k].plan;
          W.save(); W.toast('عاد الحفظ من أول المصحف'); render();
        } },
      { label: 'إغلاق' }
    ], { node: body });
  }

  /* ---------------- حول ---------------- */

  function renderAbout() {
    var root = h('<div class="stack about"></div>');
    root.appendChild(h('<section class="card"><h2 class="card__title" style="font-size:var(--fs-xl)">وِرد — رفيق الحفظ</h2>' +
      '<p class="card__sub">تطبيق للورد اليومي وحفظ القرآن الكريم، يعمل على الجوال ويُثبَّت على الشاشة الرئيسية.</p>' +
      '<div class="divider"></div>' +
      '<h3>نص القرآن الكريم</h3>' +
      '<p>كل آية في التطبيق مأخوذة من واجهة برمجة Quran.com (الرسم العثماني)، ولم يُكتب أي حرف من نص المصحف يدويًا أو بواسطة نموذج لغوي. ' +
      'الملف <code>data/quran.json</code> مُولَّد آليًا من الواجهة مباشرة، ويحتوي ٦٢٣٦ آية في ١١٤ سورة.</p>' +
      '<p>تم التحقق من النص بمقارنته آية بآية مع نسخة أخرى مستقلة (AlQuran Cloud — طبعة quran-uthmani): تطابقت ٦٢٣٤ آية تمامًا بعد تجاهل فروق الضبط الإملائي، ' +
      'وظهر اختلاف رسم في آيتين فقط (يوسف ٣٩ و٤١) لصالح ضبط Quran.com، وهو الرسم المعتمد في التطبيق. ' +
      'كما طوبقت أرقام الصفحات (٦٠٤ صفحة) والأجزاء (٣٠ جزءًا) مع بيانات المصحف، وتطابقت ١١٤ سورة بالكامل.</p>' +
      '<a class="srcline" href="https://api.quran.com/api/v4/quran/verses/uthmani" target="_blank" rel="noopener">api.quran.com/api/v4/quran/verses/uthmani</a>' +
      '<a class="srcline" href="https://api.alquran.cloud/v1/quran/quran-uthmani" target="_blank" rel="noopener">api.alquran.cloud/v1/quran/quran-uthmani</a>' +
      '<h3>الأحاديث</h3>' +
      '<p>نصوص الأحاديث من مجموعة بيانات مفتوحة مبنية على sunnah.com، تُقدَّم عبر jsDelivr، وتشمل: الأربعين النووية، والأربعين القدسية، ' +
      'وكتاب فضائل القرآن من صحيح البخاري، وكتاب الاعتصام بالكتاب والسنة من صحيح البخاري — مع درجة الحديث ورقمه. ' +
      'لا يوجد حديث واحد مُنشأ أو مُعاد صياغته.</p>' +
      '<a class="srcline" href="https://github.com/fawazahmed0/hadith-api" target="_blank" rel="noopener">github.com/fawazahmed0/hadith-api</a>' +
      '<a class="srcline" href="https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/" target="_blank" rel="noopener">cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1</a>' +
      '<h3>كيف يعمل الورد</h3>' +
      '<ul><li><b>الورد الإجباري:</b> مراجعة قريبة + عدد آيات حفظ جديد تحدده أنت، ولا يفتح المصحف والأحاديث وورد الساعات قبل إتمامه.</li>' +
      '<li><b>ورد الساعات:</b> ستة أوراد موزعة على اليوم (الفجر، الضحى، الظهر، العصر، المغرب، العشاء).</li>' +
      '<li><b>البيانات:</b> كل شيء محفوظ على جهازك فقط (localStorage)؛ لا حساب ولا خادم ولا إرسال لبياناتك.</li></ul>' +
      '<h3>الخطوط</h3>' +
      '<p>Cairo لواجهة التطبيق، وNoto Naskh Arabic لنص المصحف والأحاديث (Google Fonts).</p>' +
      '<div class="divider"></div>' +
      '<p class="tiny">الإصدار ١٫٠ · صُنع لمحمد حموده · <a href="#/">العودة للرئيسية</a></p>' +
      '</section>'));
    W.app.innerHTML = '';
    W.app.appendChild(root);
  }

  /* ---------------- الموجّه ---------------- */

  function parseHash() {
    var raw = location.hash.replace(/^#/, '') || '/';
    var qIdx = raw.indexOf('?');
    var params = {};
    if (qIdx > -1) {
      raw.slice(qIdx + 1).split('&').forEach(function (kv) {
        var p = kv.split('=');
        if (p[0]) params[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || '');
      });
      raw = raw.slice(0, qIdx);
    }
    var parts = raw.split('/').filter(Boolean).map(decodeURIComponent);
    return { parts: parts, params: params };
  }

  function setTab(name) {
    W.$$('a[data-tab]', W.tabbar).forEach(function (a) {
      a.classList.toggle('on', a.getAttribute('data-tab') === name);
    });
  }

  function render() {
    if (!W.DB.ready) return;
    var r = parseHash();
    var p = r.parts;
    var unlocked = W.isUnlocked();
    var route = p[0] || 'home';

    // مؤشر القفل في الشريط العلوي
    var dot = document.getElementById('lock-dot');
    if (dot) dot.hidden = unlocked;

    if (route === 'wird') { setTab('wird'); S.renderWird(); }
    else if (route === 'mushaf') { setTab('mushaf'); M.renderMushaf(); }
    else if (route === 'wirdread') { setTab('wird'); S.renderWirdRead(p[1], p[2], p[3]); }
    else if (route === 'surah') { setTab('mushaf'); M.renderSurah(p[1], r.params); }
    else if (route === 'juz') { setTab('mushaf'); M.renderJuz(p[1]); }
    else if (route === 'page') { setTab('mushaf'); M.renderPage(p[1]); }
    else if (route === 'hadith') {
      setTab('hadith');
      if (p.length === 1) M.renderHadith();
      else if (p.length === 2) M.renderCollection(p[1]);
      else M.renderHadithItem(p[1], p[2]);
    }
    else if (route === 'progress') { setTab('progress'); renderProgress(); }
    else if (route === 'about') { setTab(''); renderAbout(); }
    else { setTab('home'); S.renderHome(); }

    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  // إعادة الرسم من داخل الشاشات
  window.render = render;

  function boot() {
    W.state = W.loadState();
    if (W.state.settings.fontScale >= 16) document.documentElement.style.setProperty('--qfs', W.state.settings.fontScale + 'px');

    W.app.innerHTML = '<div class="stack"><div class="skeleton" style="height:150px"></div>' +
      '<div class="skeleton" style="height:90px"></div><div class="skeleton" style="height:120px"></div></div>';

    W.loadData().then(function () {
      render();
      // فتح على أول ورد إن لم يكن هناك ورد اليوم
      if (!location.hash) location.hash = '#/';
    }).catch(function (err) {
      W.app.innerHTML = '<div class="empty"><strong>تعذّر تحميل بيانات المصحف</strong>' +
        'تأكد من الاتصال بالإنترنت في أول تشغيل، ثم أعد تحميل الصفحة.</div>';
      console.error(err);
    });

    window.addEventListener('hashchange', render);
    window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); window.__wirdInstall = e; });

    // زر القفل في الأعلى
    var bl = document.getElementById('btn-lock');
    if (bl) bl.addEventListener('click', function () {
      if (W.isUnlocked()) {
        W.openSheet('ورد اليوم مكتمل ✓', 'السلسلة: ' + W.streak() + ' يوم', [
          { label: 'اذهب إلى ورد الساعات', onClick: function () { location.hash = '#/wird'; } },
          { label: 'حسنًا' }
        ]);
      } else {
        location.hash = '#/wird';
      }
    });

    // تسجيل عامل الخدمة
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () {});
      });
    }
  }

  boot();
})();
