// 業務シフトの計算（shift-core-0.7.0）。画面（app.js）・窓口（GAS に Core.gs として同じ物を貼る）・node の試験で同じ物を使う。
//   試作 dev/proto/shift_core.js の待ち行列の式（Erlang C＋Allen-Cunneen）を写し、契約・持ち場の塗り分け・合計・見張り・契約どおりの提案を足した。
//   時刻は 15 分ごとの番号（slot）: 0＝0:00・40＝10:00。帯は [s, e)・休憩は [b, b+bl)・持ち場の塗り分けは segs＝[{ s, e, t, no? }]（s〜e をすき間なく覆う・no＝レジの何番）。
//   役目（責任者・点検・教える人など）は帯の marks＝[{ s, e, k }]（帯の中の時間）。
//   人の契約: contract＝{ day: 1日の実働の時間, week: 週の時間, days: 週の日数 }（無ければ区分ごとの既定）。帯の長さ＝契約の実働＋決まりの休憩。
//   0.2.0: 部門（org.depts）→ 持ち場（tasks・dept を持つ・データの名前は前の版の「作業」のまま）→ 人（staff・dept＝所属の部門）。前の版のデータ（dept が無い）はレジの部門として読む。
(function (root) {
  'use strict';
  var VERSION = 'shift-core-0.7.0';
  var DAYS = ['月', '火', '水', '木', '金', '土', '日'];
  var CLS = ['社員', '嘱託', 'パート', 'アルバイト'];
  var KINDS = ['reg', 'att', 'other'];
  // 持ち場の色（白い字が読める濃さ・赤と青は「差」に使うので避ける）
  var COLORS = ['#1F7A7A', '#6B4FA0', '#A8620F', '#3F7A2A', '#9A3E5C', '#2F5E8C', '#7A5A2E', '#4F5B66'];
  // 部門の色（左の帯と字＝accent → 行の地の淡い色）。前の9つは正の表 _共通/部門の色/dept_colors.json の写し（test_static が同じかを照らす・手で直さない）。
  //   後ろの3つ（レジ・事務所・ネットスーパー）は正の表にまだ無い部門の色（正の表へ足すまでの推奨。足したら test_static がそれも照らす）
  var DEPT_COLORS = {
    '#2f855a': '#ecf6ee', '#a8552e': '#fbefe8', '#0e7c86': '#e6f3f4', '#b7650b': '#fdf2df', '#6a4fb6': '#f0edfa', '#77701d': '#f3f2e0', '#b03a74': '#fbecf3', '#566377': '#eef1f5', '#8a6a3a': '#f7f0e4',
    '#3f3f46': '#f2f2f3', '#7b5e57': '#f4efed', '#8b3f8f': '#f6edf6'
  };
  var MARK_LEAD = 'lead', MARK_LATE = 'late';
  // 遅番（0.4.2・PO 2026-12-23）: 終わり＝閉店の何分後か（15 分の数・店の設定 lateAfter。既定 30 分後）・翌朝まで空けたい時間（11 時間）
  var LATE_AFTER = 2, LATE_REST = 44;
  // 部門の既定（並び＝PO 2026-12-17: 事務所・農産・精肉・水産・惣菜・日配・グロッサリー・ベーカリー・レジ。ネットスーパーは店の設定で「使う」にする部門）。
  //   店で足す・名前を替える・使わないにできる。v: 2＝この並びと名前（前の形の店は normOrg が1回だけ寄せる）
  var ORG_V = 2, OFFICE = 'office';
  var DEFAULT_ORG = {
    v: ORG_V,
    depts: [
      { id: 'office', name: '事務所', short: '', color: '#7b5e57', off: false, lead: false, from: 28, to: null, brk: [48, 56] },
      { id: 'nousan', name: '農産', short: '', color: '#2f855a', off: false, lead: false, from: 28, to: null, brk: [48, 56] },
      { id: 'chikusan', name: '精肉', short: '', color: '#a8552e', off: false, lead: false, from: 28, to: null, brk: [48, 56] },
      { id: 'suisan', name: '水産', short: '', color: '#0e7c86', off: false, lead: false, from: 28, to: null, brk: [48, 56] },
      { id: 'sozai', name: '惣菜', short: '', color: '#b7650b', off: false, lead: false, from: 28, to: null, brk: [48, 56] },
      { id: 'nikka', name: '日配', short: '', color: '#6a4fb6', off: false, lead: false, from: 28, to: null, brk: [48, 56] },
      { id: 'gro', name: 'グロッサリー', short: 'グロ', color: '#77701d', off: false, lead: false, from: 28, to: null, brk: [48, 56] },
      { id: 'bakery', name: 'ベーカリー', short: '', color: '#8a6a3a', off: false, lead: false, from: 28, to: null, brk: [48, 56] },
      { id: 'reg', name: 'レジ', short: '', color: '#3f3f46', off: false, lead: false, from: null, to: null, brk: null },
      { id: 'net', name: 'ネットスーパー', short: 'ネット', color: '#8b3f8f', off: true, lead: false, from: 28, to: null, brk: [48, 56] }
    ],
    marks: [{ id: 'lead', name: '責任者', off: false }, { id: 'check', name: '点検', off: false }, { id: 'teach', name: '教える人', off: false }, { id: 'late', name: '遅番', off: false }]
  };
  // 持ち場の既定（部門ごと）。レジの部門の reg・sc は前の版の作業の番号のまま（前の版のデータと同じ物を指す）
  var DEFAULT_POSTS = {
    reg: [['reg', 'レジ', 'reg'], ['sc', 'サービスカウンター', 'other'], ['att', '見守り', 'att', true]],
    office: [['of_jimu', '事務'], ['of_kin', '現金の管理']],
    nousan: [['no_kako', '加工'], ['no_pack', 'パック'], ['no_dash', '品出し']],
    chikusan: [['ch_cut', 'カット'], ['ch_pack', 'パック'], ['ch_dash', '品出し']],
    suisan: [['su_sashi', '刺身'], ['su_kiri', '切り身'], ['su_pack', 'パック'], ['su_dash', '品出し']],
    sozai: [['sz_fry', 'フライヤー'], ['sz_ten', '天ぷら'], ['sz_stm', 'スチーム'], ['sz_yaki', '焼き物'], ['sz_ben', '弁当'], ['sz_sushi', '寿司'], ['sz_pack', 'パック'], ['sz_dash', '品出し']],
    nikka: [['ni_dash', '品出し'], ['ni_order', '発注']],
    gro: [['gr_dash', '品出し'], ['gr_order', '発注']],
    bakery: [['ba_bake', '焼成'], ['ba_dash', '品出し']],
    net: [['ne_pick', 'ピッキング'], ['ne_pack', '袋詰め']]
  };
  /** 部門の既定の持ち場（色は部門の中で順に）。無い部門は [] */
  function defaultPosts(deptId) {
    return (DEFAULT_POSTS[deptId] || []).map(function (x, i) { return { id: x[0], name: x[1], color: COLORS[i % COLORS.length], kind: x[2] || 'other', off: !!x[3], dept: deptId }; });
  }
  function defaultTasks() { var out = []; DEFAULT_ORG.depts.forEach(function (d) { out = out.concat(defaultPosts(d.id)); }); return out; }
  var DEFAULT_PARAMS = {
    slotMin: 15,
    target: { share: 0.8, sec: 120 },
    svc: { base: 45, perItem: 2.5, slow: 1.25, cs2: 0.5 },
    payPerReg: 2, minReg: 1, fsAtt: 1, fsMin: 4,
    brk: [{ over: 6, min: 45 }, { over: 8, min: 60 }],
    dayMax: 8, minLen: 3, margin: 4,
    // 提案でレジに置く余分: 必要が from 人以上の時間は add 人多く置く（余った人はサービスカウンター・品出し・前出しへ応援に回す）
    regExtra: { add: 1, from: 2 },
    contract: { '社員': { day: 8, week: 40, days: 5 }, '嘱託': { day: 8, week: 40, days: 5 }, 'パート': { day: 6, week: 24, days: 4 }, 'アルバイト': { day: 4, week: 12, days: 3 } }
  };
  /** 前の形の店（区分に嘱託が無かった）の契約の既定・時給: 嘱託が無ければ社員の値 */
  function clsVal(obj, c) { return obj && obj[c] !== undefined && obj[c] !== null ? obj[c] : c === '嘱託' && obj ? obj['社員'] : undefined; }
  var ID_RE = /^[A-Za-z0-9_-]{1,24}$/;

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function hm(slot) { var m = Math.round(slot * 15); return Math.floor(m / 60) + ':' + pad(m % 60); }
  /** "10:00"・"10"・"9.5"・"１０：３０" → 15 分の番号（読めなければ null） */
  function parseHm(v) {
    var s = String(v === null || v === undefined ? '' : v).normalize('NFKC').replace(/\s+/g, '').replace(/[時]/, ':').replace(/分$/, '');
    var m = /^(\d{1,2})(?::(\d{1,2}))?$/.exec(s);
    if (m) { var h = +m[1], mi = m[2] === undefined ? 0 : +m[2]; if (h > 24 || mi > 59 || mi % 15) return null; var r = h * 4 + mi / 15; return r <= 96 ? r : null; }
    m = /^(\d{1,2})\.(\d+)$/.exec(s);
    if (m) { var x = parseFloat(s); var q = Math.round(x * 4); return Math.abs(q / 4 - x) < 1e-9 && q <= 96 ? q : null; }
    return null;
  }
  /** "10:00-15:00"・"10〜15" → [s, e]・"休み"・"" → null・読めなければ false */
  function parseRange(v) {
    var s = String(v === null || v === undefined ? '' : v).normalize('NFKC').trim();
    if (s === '' || /^(休み?|なし|-|ー|―)$/.test(s)) return null;
    var p = s.split(/\s*[-~〜ー―–]\s*/);
    if (p.length !== 2) return false;
    var a = parseHm(p[0]), b = parseHm(p[1]);
    return a === null || b === null || b <= a ? false : [a, b];
  }
  function has(o, k) { return o !== null && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k); }
  function isInt(v) { return typeof v === 'number' && isFinite(v) && Math.round(v) === v; }
  function num(v, def) { return typeof v === 'number' && isFinite(v) ? v : def; }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  /** 3けた区切り（toLocaleString を何千回も呼ばない） */
  function fmt(n, dig) {
    if (n === null || n === undefined || !isFinite(n)) return '';
    var neg = n < 0; var v = Math.abs(n);
    var s = dig ? v.toFixed(dig) : String(Math.round(v));
    var p = s.split('.'); p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '−' : '') + p.join('.');
  }
  /** 15分の数 → "6.0"（時間） */
  function hours(q) { return (q / 4).toFixed(1); }
  /** 差の時間（＋1.5・−1.0・0） */
  function signedH(q) { return q > 0 ? '＋' + hours(q) : q < 0 ? '−' + hours(-q) : '0'; }

  // ================================================================ 決まり
  function normParams(p) {
    var P = clone(DEFAULT_PARAMS);
    if (!p || typeof p !== 'object') return P;
    ['payPerReg', 'minReg', 'fsAtt', 'fsMin', 'dayMax', 'minLen', 'margin'].forEach(function (k) { if (typeof p[k] === 'number' && isFinite(p[k])) P[k] = p[k]; });
    if (p.target) { P.target.share = num(p.target.share, P.target.share); P.target.sec = num(p.target.sec, P.target.sec); }
    if (p.svc) ['base', 'perItem', 'slow', 'cs2'].forEach(function (k) { P.svc[k] = num(p.svc[k], P.svc[k]); });
    if (Array.isArray(p.brk) && p.brk.length) P.brk = p.brk.filter(function (r) { return r && isFinite(r.over) && isFinite(r.min); }).map(function (r) { return { over: +r.over, min: +r.min }; });
    if (p.contract) CLS.forEach(function (c) { var x = clsVal(p.contract, c); if (x) P.contract[c] = { day: num(x.day, P.contract[c].day), week: num(x.week, P.contract[c].week), days: num(x.days, P.contract[c].days) }; });
    if (p.regExtra && typeof p.regExtra === 'object') P.regExtra = { add: num(p.regExtra.add, P.regExtra.add), from: num(p.regExtra.from, P.regExtra.from) };
    return P;
  }
  /** 人の契約（無い所は区分の既定）。daySlots・weekSlots は 15 分の数 */
  function contractOf(p, P) {
    var base = (P.contract && P.contract[p && p.cls]) || P.contract['パート'] || { day: 6, week: 24, days: 4 };
    var c = (p && p.contract) || {};
    var day = num(c.day, base.day), week = num(c.week, base.week), days = num(c.days, base.days);
    return { day: day, week: week, days: days, daySlots: Math.round(day * 4), weekSlots: Math.round(week * 4), own: !!(p && p.contract) };
  }

  // ================================================================ 待ち行列（試作の写し）
  function erlangB(c, a) { var b = 1; for (var k = 1; k <= c; k++) b = a * b / (k + a * b); return b; }
  function erlangC(c, a) { if (!(a > 0)) return 0; if (c <= a) return 1; var b = erlangB(c, a); return c * b / (c - a * (1 - b)); }
  function svcSec(items, P) { return (P.svc.base + P.svc.perItem * items) * P.svc.slow; }
  function kOf(P) { return (1 + P.svc.cs2) / 2; }
  function within(c, lam, s, t, K) { var a = lam * s; if (!(a > 0)) return 1; if (c <= a) return 0; return 1 - erlangC(c, a) * Math.exp(-(c - a) * t / (s * K)); }
  /** 15分の客 cust・平均の点数 items → 要る登録の台（待ちの目安を満たす最少の台数） */
  function lanes(cust, items, P) {
    var t = P.target;
    if (!(cust > 0)) return { c: 0, sec: 0, sl: 1, a: 0 };
    var lam = cust / 900, s = svcSec(items, P), K = kOf(P), a = lam * s;
    for (var c = Math.max(1, Math.floor(a) + 1); c < 60; c++) { var sl = within(c, lam, s, t.sec, K); if (sl >= t.share) return { c: c, sec: s, sl: sl, a: a }; }
    return { c: 60, sec: s, sl: 0, a: a };
  }

  // ================================================================ 部門・持ち場（前の版のデータを読む形もここ）
  /** 部門と役目（無い・形が違う＝既定）。前の版の店は、ここで既定の部門になる（持ち場はレジの部門の物だけ） */
  function normOrg(org) {
    var ck = org ? checkMaster('org', org) : null;
    if (!(ck && ck.ok)) return clone(DEFAULT_ORG);
    return ck.data.v === ORG_V ? ck.data : migrateOrg(ck.data);
  }
  /**
   * 前の形（v なし）の店の部門を、PO 2026-12-17 の並び・名前に寄せる（1回だけ・店が次に保存すると v: 2）。
   * 既定の部門は既定の並び・「畜産」の名前は「精肉」・ベーカリーは使う・ネットスーパーは使わない（人か持ち場があれば画面は出す）。
   * 店が足した部門は、既定の部門の後ろに前の並びのまま。名前を店で替えた部門は替えない
   */
  function migrateOrg(org) {
    var o = clone(org), byId = {}, out = [];
    o.depts.forEach(function (d) { byId[d.id] = d; });
    DEFAULT_ORG.depts.forEach(function (dd) {
      var d = byId[dd.id];
      if (!d) { if (o.depts.some(function (x) { return x.name === dd.name; })) return; d = clone(dd); }   // 無い既定の部門は足す（事務所＝遅番の表）・同じ名前の店の部門があれば足さない
      if (dd.id === 'chikusan' && d.name === '畜産') d.name = dd.name;
      if (dd.id === 'bakery' || dd.id === 'net') d.off = dd.off;
      out.push(d);
    });
    o.depts.forEach(function (d) { if (!DEFAULT_ORG.depts.some(function (dd) { return dd.id === d.id; })) out.splice(out.length - (out.length && out[out.length - 1].id === 'net' ? 1 : 0), 0, d); });
    // 部門の時間と休憩の時間（前の形には無い）: レジは店の営業時間のまま・ほかの部門は 7:00 から・休憩は 12:00〜14:00（PO 12/17）
    out.forEach(function (d) { if (d.id !== 'reg' && d.from === null && d.to === null && d.brk === null) { d.from = 28; d.brk = [48, 56]; } });
    o.depts = out; o.v = ORG_V;
    return o;
  }
  /** 部門の時間 [始め, 終わり]（15分の数）。決めていない所は店の営業時間 */
  function deptSpan(dp, store) {
    var s = dp && dp.from !== null && dp.from !== undefined ? dp.from : store.open, e = dp && dp.to !== null && dp.to !== undefined ? dp.to : store.close;
    return e > s ? [s, e] : [store.open, store.close];
  }
  /** 1日の計算の幅（店の営業時間と、使う部門の時間をすべて含む）。必要・入る・提案の配列はこの幅（t0 から n 個） */
  function dayRange(ctx) {
    var st = ctx.store, s = st.open, e = st.close;
    ((ctx.org && ctx.org.depts) || []).forEach(function (d) { if (d.off) return; var r = deptSpan(d, st); s = Math.min(s, r[0]); e = Math.max(e, r[1]); });
    return { t0: s, n: e - s };
  }
  /**
   * 帯の部門（1本の帯は1つの部門の表に置く・ほかの部門の表には薄く出る）:
   *   本部応援＝その部門 → 帯の始めの持ち場の部門（その人が出る部門のとき）→ 持ち場が空欄の帯は d（その人が出る部門のとき）→ その人の部門
   */
  function barDept(b, p, td) {
    if (b && b.g) return b.g.d;
    var home = (p && p.dept) || 'reg';
    if (!p || !b || !b.segs || !b.segs.length) return home;
    var ds = deptsOf(p, td), g = b.segs[0].t, t = g ? td[g] : b.d;
    return t && ds.indexOf(t) >= 0 ? t : home;
  }
  /** 人が出る部門: 自分の部門 → ほかにも出る部門（also）→ できる持ち場の部門（レジも入る・水産も入る など）。重ねない */
  function deptsOf(p, td) {
    var out = [(p && p.dept) || 'reg'];
    ((p && p.also) || []).forEach(function (k) { if (out.indexOf(k) < 0) out.push(k); });
    if (td) ((p && p.jobs) || []).forEach(function (j) { var k = td[j]; if (k && out.indexOf(k) < 0) out.push(k); });
    return out;
  }
  /** 15 分ごとの部門（持ち場があればその部門・空欄なら帯の部門）。休憩・帯の外は null */
  function slotDept(b, t, dk, td) { if (!onAt(b, t)) return null; var k = taskAt(b, t); return k ? td[k] || null : (k === '' ? dk : null); }
  var BLANK = '@';   // 部門の合計の印（必要な人数の決まり・入る人数の表の名前: '@' + 部門）
  var GUEST_RE = /^g_[A-Za-z0-9]{1,20}$/;
  function isGuest(b) { return !!(b && b.g); }
  /**
   * 遅番（閉店の 15 分に入っている人のうち、事務所の帯の人と、遅番の役目の帯の人＝閉店まで責任を持つ人）。事務所の部門が無い・使わない店は null。
   * 返す: [帯]（人の帯と本部応援の帯）
   */
  function lateBars(bars, ctx) {
    var org = ctx.org, od = org && org.depts.filter(function (d) { return d.id === OFFICE; })[0];
    if (!od || od.off) return null;
    var map = staffMap(ctx.staff), td = taskDept(ctx.tasks), t = ctx.store.close - 1, lm = lateMark(org);
    return (bars || []).filter(function (b) { return onAt(b, t) && (barDept(b, map[b.st], td) === OFFICE || (lm && marksAt(b, t).indexOf(MARK_LATE) >= 0)); });
  }
  /** 店が遅番の役目を使うか・その人が遅番を担えるか・帯に遅番の役目があるか */
  function lateMark(org) { return !!org && (org.marks || []).some(function (m) { return m.id === MARK_LATE && !m.off; }); }
  function canLate(p, org) { return !!p && !p.off && (p.marks || []).indexOf(MARK_LATE) >= 0 && lateMark(org); }
  function isLate(b, ctx) { return !!b && (b.marks || []).some(function (m) { return m.k === MARK_LATE; }) && lateMark(ctx.org); }
  /**
   * 遅番に入れる時間 [始め, 終わり]（入れない曜日は null）。遅番の印の人で、閉店まで届く曜日が1つも無いとき（ふだんの勤務の時間だけが入っている）は、
   * 入れる曜日なら閉店まで残れると読む。届く曜日があれば、入れてある時間のとおり（届かない曜日は遅番にしない）
   */
  function lateAvail(p, d, ctx) {
    var a = availOf(p, d), c = ctx.store.close; if (!a || a[1] >= c || !canLate(p, ctx.org)) return a;
    for (var k = 0; k < 7; k++) { var x = availOf(p, k); if (x && x[1] >= c) return a; }
    return [a[0], c];
  }
  /** 遅番の終わり（15 分の数）: 閉店＋店の設定。帯を置ける幅の中 */
  function lateEnd(ctx) { var a = ctx.store.lateAfter; return Math.min(planWin(ctx)[1], ctx.store.close + (isInt(a) && a >= 0 ? a : LATE_AFTER)); }
  /** 前の版の持ち場・人（dept が無い）を、レジの部門として読む（写しを返す） */
  function upgradeTasks(tasks) { return (tasks || []).map(function (t) { var x = clone(t); if (!x.dept) x.dept = 'reg'; return x; }); }
  function upgradeStaff(staff) { return (staff || []).map(function (p) { var x = clone(p); if (!x.dept) x.dept = 'reg'; if (!Array.isArray(x.marks)) x.marks = []; if (!Array.isArray(x.also)) x.also = []; return x; }); }
  function deptMap(org) { var m = {}; ((org && org.depts) || []).forEach(function (d) { m[d.id] = d; }); return m; }
  /** 持ち場 → 部門の番号 */
  function taskDept(tasks) { var m = {}; (tasks || []).forEach(function (t) { m[t.id] = t.dept || 'reg'; }); return m; }
  /** レジの台の番号（持ち場の nos・無ければ 1〜登録の台の数）。レジでない持ち場は null */
  function stationsOf(task, store) {
    if (!task || task.kind !== 'reg') return null;
    if (Array.isArray(task.nos) && task.nos.length) return task.nos.map(function (x) { return x.n; });
    var k = Math.max(1, Math.min(40, (store && store.reg) || 1)), a = [];
    for (var i = 1; i <= k; i++) a.push(String(i));
    return a;
  }
  /** 持ち場の名前（レジは何番まで）: レジ＋2 → レジ2番 */
  function postLabel(task, no) { return (task ? task.name : '?') + (no ? no + '番' : ''); }

  // ================================================================ 持ち場・必要な人数
  function taskMap(tasks) { var m = {}; (tasks || []).forEach(function (t) { m[t.id] = t; }); return m; }
  function regTask(tasks) { for (var i = 0; i < (tasks || []).length; i++) if (tasks[i].kind === 'reg') return tasks[i]; return null; }
  function attTask(tasks) { for (var i = 0; i < (tasks || []).length; i++) if (tasks[i].kind === 'att') return tasks[i]; return null; }
  function ruleOn(r, d) { return Array.isArray(r.days) && !!r.days[d]; }
  /**
   * 持ち場の置き方: 'stay'＝常駐（必要な人数を置く）・'share'＝兼務（人を置かず、レジの余りで受ける）。
   * レジ・見守りは常駐。サービスカウンター（番号 sc）は書いていなければ兼務（セミセルフ中心の店の普通の形）・ほかは常駐。
   */
  function modeOf(t) { if (!t || t.kind !== 'other') return 'stay'; return t.mode === 'share' || t.mode === 'stay' ? t.mode : (t.id === 'sc' ? 'share' : 'stay'); }
  /**
   * 店×1日の必要な人数（作業ごと・slot ごと）。範囲は営業時間 [open, close)。
   * ctx: { store, tasks, rules, pos, P }。レジ＝POS の客の数から（あれば）＋手の上乗せ。見守り＝フルセルフの客から（あれば）＋手。ほか＝手（作業×曜日×時間帯×人数）。
   * 兼務の持ち場は by に入れず want（受けたい人数）に入れる＝必要な人数に数えない。
   */
  function needDay(ctx, d) {
    var st = ctx.store, P = ctx.P, R = dayRange(ctx), t0 = R.t0, n = R.n, by = {}, info = [], want = {}, tm = {};
    (ctx.tasks || []).forEach(function (t) { var a = []; for (var i = 0; i < n; i++) a.push(0); by[t.id] = a; tm[t.id] = t; if (modeOf(t) === 'share') want[t.id] = a.slice(); });
    ((ctx.org && ctx.org.depts) || []).forEach(function (dp) { var a = []; for (var i = 0; i < n; i++) a.push(0); by[BLANK + dp.id] = a; });   // 部門の合計の必要（持ち場を決めない部門）
    var reg = regTask(ctx.tasks), att = attTask(ctx.tasks), pos = ctx.pos;
    var hasPos = !!(pos && Array.isArray(pos.cust) && Array.isArray(pos.cust[d]));
    for (var i = 0; i < n; i++) {
      var t = t0 + i, row = { slot: t, cust: null, items: null, sec: 0, sl: 1 };
      if (hasPos && t >= st.open && t < st.close) {   // 会計からの必要は営業時間の中だけ（部門の時間の開店前・閉店後は持ち場の決まりだけ）
        var k = t - pos.open, c = (k >= 0 && k < pos.cust[d].length) ? pos.cust[d][k] : 0;
        var it = pos.items && pos.items[d] && k >= 0 ? (pos.items[d][k] || 0) : 0;
        var L = lanes(c, it, P);
        row.cust = c; row.items = it; row.sec = L.sec; row.sl = L.c ? L.sl : 1;
        if (reg) by[reg.id][i] = Math.max(P.minReg, L.c);
        if (att && st.fsUnits > 0 && pos.fs && pos.fs[d]) { var f = k >= 0 ? (pos.fs[d][k] || 0) : 0; by[att.id][i] = f >= P.fsMin ? P.fsAtt : 0; row.fs = f; }
      }
      info.push(row);
    }
    var tdN = taskDept(ctx.tasks);
    (ctx.rules || []).forEach(function (r) {
      if (!ruleOn(r, d) || !has(by, r.task)) return;
      if (patOn(ctx, r.task.charAt(0) === BLANK ? r.task.slice(1) : tdN[r.task])) return;   // 型の部門は型から（必要な人数の表の行は数えない）
      var into = has(want, r.task) ? want[r.task] : by[r.task];
      for (var t = Math.max(r.s, t0); t < Math.min(r.e, t0 + n); t++) into[t - t0] += r.n;
    });
    ((ctx.org && ctx.org.depts) || []).forEach(function (dp) { if (dp.off) return; var pa = patNeed(ctx, dp.id, d); if (pa) by[BLANK + dp.id] = pa; });
    return { t0: t0, n: n, by: by, want: want, info: info, pos: hasPos };
  }
  /**
   * 提案でレジに置く人数（slot ごと）＝必要＋余分。余分＝必要が regExtra.from 人以上の時間は regExtra.add 人・
   * 兼務の持ち場（使う物）を受けたい時間はその人数（大きい方。余った人がサービスカウンターなどを受ける）。
   */
  function regTarget(nd, ctx) {
    var reg = regTask(ctx.tasks); if (!reg) return null;
    var X = ctx.P.regExtra || DEFAULT_PARAMS.regExtra, by = nd.by[reg.id] || [], out = [], tm = taskMap(ctx.tasks);
    for (var i = 0; i < nd.n; i++) {
      var ex = (by[i] || 0) > 0 && by[i] >= X.from ? X.add : 0, sw = 0;
      Object.keys(nd.want || {}).forEach(function (tid) { if (tm[tid] && !tm[tid].off) sw += nd.want[tid][i] || 0; });
      out.push((by[i] || 0) + Math.max(ex, sw));
    }
    return out;
  }
  /**
   * 兼務の持ち場を受けられるか（slot ごと）: null＝受けたい時間の外・true＝受けられる・false＝受けられない。
   * 受けられる＝その持ち場に入っている人＋レジの余り（入る−必要・0 より上）が、受けたい人数に届く。
   */
  function shareOk(nd, cov, ctx, tid) {
    var reg = regTask(ctx.tasks), w = (nd.want || {})[tid], out = [];
    if (!w) return null;
    var rn = reg ? nd.by[reg.id] : [], rc = reg ? (cov[reg.id] || []) : [], own = cov[tid] || [];
    for (var i = 0; i < nd.n; i++) { if (!w[i]) { out.push(null); continue; } var spare = Math.max(0, (rc[i] || 0) - (rn[i] || 0)); out.push((own[i] || 0) + spare >= w[i]); }
    return out;
  }
  function needWeek(ctx) { var w = []; for (var d = 0; d < 7; d++) w.push(needDay(ctx, d)); return w; }
  /**
   * その週の客の数（0.3.0・週の束の予測）。pos＝直近 8 週の曜日の平均（15 分ごと）・fc＝束の予測（日 → { u, e, ev, p }）・ev＝店で決めた催事の日（日 → 1 / 0）。
   * 日ごとに: 催事の日（店で決めた日か、暦で催事の日）は e（催事の見込み）・ほかは u。
   *   w・e・E（昨年の日の数 × 伸び）: 1日の中の形は pos の同じ曜日のまま、1日の客を t（フルセルフは tf）に合わせる。
   *   h・a（祝日・年末年始ほか）: 昨年のその日の 15 分ごと（c・f）。8 と予測の外の日: pos のまま。
   * 返す: { pos: needDay が読む形（予測の日だけ替わる）, days: [{ date, k, s, t, ev, cal, own, can, p }] }。
   *   ev＝この週の数で催事にしたか・cal＝暦で催事か・own＝店で決めたか・can＝催事の見込みがあるか（無い日は催事にできない）
   */
  function weekPos(pos, fc, week, evs) {
    var days = [], out = null;
    if (pos && Array.isArray(pos.cust) && pos.cust.length === 7) out = { open: pos.open, cust: pos.cust.slice(), items: pos.items, fs: pos.fs ? pos.fs.slice() : null };
    var sum = function (a) { var s = 0; (a || []).forEach(function (v) { s += +v || 0; }); return s; };
    var fit = function (a, t) { var s = sum(a); if (!(s > 0) || !(t >= 0)) return a; var m = t / s; return a.map(function (v) { return v * m; }); };
    for (var d = 0; d < 7; d++) {
      var date = addDays(week, d), r = fc && fc.days && has(fc.days, date) ? fc.days[date] : null;
      var own = !!(evs && has(evs, date) && (evs[date] === 1 || evs[date] === 0));
      var cal = !!(r && r.ev), can = !!(r && r.e), on = can && (own ? evs[date] === 1 : cal);
      var x = r ? (on ? r.e : r.u) : null;
      if (x && out) {
        var w = out.cust[d] ? out.cust[d].length : 0;
        if ((x.k === 'h' || x.k === 'a') && Array.isArray(x.c) && x.c.length === w) { out.cust[d] = x.c; if (out.fs && Array.isArray(x.f) && x.f.length === w) out.fs[d] = x.f; }
        else if (x.k !== '8' && typeof x.t === 'number') { out.cust[d] = fit(out.cust[d], x.t); if (out.fs && typeof x.tf === 'number') out.fs[d] = fit(out.fs[d], x.tf); }
      }
      days.push({ date: date, k: x ? x.k : '', s: x ? x.s : '', t: out ? sum(out.cust[d]) : 0, ev: on, cal: cal, own: own, can: can, p: (r && r.p) || [] });
    }
    return { pos: out, days: days };
  }
  /**
   * 型の部門の人時に掛ける日ごとの増減（0.3.0）: 予測で替えた日の客 ÷ 直近 8 週の同じ曜日の客。
   * 予測の外の日・8 週のままの日・数の無い日は 1（pos＝8 週の平均・wp＝weekPos の返り）
   */
  function weekDayF(pos, wp) {
    var f = [1, 1, 1, 1, 1, 1, 1];
    if (!pos || !Array.isArray(pos.cust) || pos.cust.length !== 7 || !wp || !Array.isArray(wp.days)) return f;
    for (var d = 0; d < 7; d++) {
      var x = wp.days[d], b = 0;
      (pos.cust[d] || []).forEach(function (v) { b += +v || 0; });
      if (x && x.k && x.k !== '8' && b > 0 && x.t > 0) f[d] = Math.round(x.t / b * 100) / 100;
    }
    return f;
  }

  // ================================================================ 出勤の置き方と仕事の型（0.2.5・0.2.6）
  // PO 2026-12-17: 部門の種類で出勤の置き方を分ける（大枠・店で部門ごとに変えられる）。
  //   wave＝客の波に合わせて自由に組む（レジ）・together＝部門の始まりの時刻に全員がそろって始まり、帰りは契約の長さ（生鮮・日配・グロ）・
  //   fixed＝契約（入れる時間）の始まりと終わりのまま・提案で動かさない（事務・店長など）。
  //   together の部門は「仕事の型」から必要な人数を出す: 型＝「開店前〜11時・11〜15時・15時〜」に作る割合（%）。米飯のように形が違う物は2つまで（w＝人時のうち）。
  //   必要な人数＝1日の人時（月の表から置いた帯の人時 → 無ければ部門の人の契約の週 ÷ 7 × 曜日の客の差）× 割合 ÷ その時間の長さ。閉店の 2 時間前からは作らない。
  //   朝は全員が作る持ち場から始め、作る量が下がった後は、要る人より多い分が「手伝い」に移る（作り続けるのは帰りの遅い人＝朝から居るフルの人）。
  var PAT_EDGE = [44, 60], PAT_STOP = 8, PAT_BANDS = ['開店前〜11時', '11〜15時', '15時〜'], PAT_ANY = [60, 25, 15];
  var MODES = ['wave', 'together', 'fixed'], MODE_NAME = { wave: '客の波', together: 'そろって始まる', fixed: '決まった時間' };
  var DEFAULT_MODE = { office: 'fixed', net: 'fixed', bakery: 'together' };   // 🔶 たたき台（PO 2026-12-17「事務方は決まった時間」。ベーカリーは作る部門・ネットは決まった時間と見立て）
  var DEFAULT_PAT = {
    nousan: [['', [70, 20, 10], 100]],
    chikusan: [['', [65, 10, 25], 100]],
    suisan: [['', [45, 20, 35], 100]],
    sozai: [['米飯', [80, 20, 0], 40], ['おかず', [50, 25, 25], 60]],
    nikka: [['品出し', [80, 10, 10], 100]],
    gro: [['品出し', [80, 10, 10], 100]]
  };
  // 部門の始まりのたたき台（月の表に出勤の時刻が無いとき・🔶 PO 2026-12-17「惣菜 7:00・ほかの生鮮 8:00 など」）
  var DEFAULT_START = { sozai: 28, bakery: 28, nousan: 32, chikusan: 32, suisan: 32, nikka: 32, gro: 32 };
  /** 部門のたたき台（置き方: 型のある部門＝そろって始まる・事務所＝決まった時間・ほか＝客の波。始まり st: null＝月の表かたたき台） */
  function defaultPat(id) {
    var d = DEFAULT_PAT[id];
    return { id: id, dept: id, mode: id === 'reg' ? 'wave' : d ? 'together' : (DEFAULT_MODE[id] || 'wave'), parts: (d || [['', PAT_ANY, 100]]).map(function (x) { return { n: x[0], p: x[1].slice(), w: x[2] }; }), st: null };
  }
  /** 前の形の行（0.2.5: on・aft・close）を今の形に（on: false＝客の波）。aft・close は読まない */
  function patRow(r) {
    var x = clone(r);
    if (MODES.indexOf(x.mode) < 0) x.mode = x.on === false ? (DEFAULT_MODE[x.dept] || 'wave') : x.on === true ? 'together' : defaultPat(x.dept).mode;
    delete x.on; delete x.aft; delete x.close;
    if (!isInt(x.st)) x.st = null;
    return x;
  }
  /** 店の置き方と型（部門 → 行）。行の無い部門はたたき台（own: false）。on＝型で出す（そろって始まる） */
  function patOf(rows, org) {
    var out = {}, byId = {};
    (rows || []).forEach(function (r) { if (r && r.dept) byId[r.dept] = r; });
    ((org && org.depts) || []).forEach(function (d) {
      var x = has(byId, d.id) ? patRow(byId[d.id]) : defaultPat(d.id);
      x.own = has(byId, d.id);
      x.on = x.mode === 'together';
      out[d.id] = x;
    });
    return out;
  }
  function patOn(ctx, k) { return !!(k && ctx.pat && has(ctx.pat, k) && ctx.pat[k].mode === 'together'); }
  function patFixed(ctx, k) { return !!(k && ctx.pat && has(ctx.pat, k) && ctx.pat[k].mode === 'fixed'); }
  /** 部門の始まり（15 分の数）と出どころ（own＝店で決めた・month＝月の表でいちばん多い出勤の時刻・draft＝たたき台）。部門の時間の中に収める */
  function patStartOf(ctx, k) {
    var pt = ctx.pat && ctx.pat[k], sp = deptSpan(deptMap(ctx.org)[k], ctx.store), s, src;
    if (pt && isInt(pt.st)) { s = pt.st; src = 'own'; }
    else if (ctx.st0 && isInt(ctx.st0[k])) { s = ctx.st0[k]; src = 'month'; }
    else if (has(DEFAULT_START, k)) { s = DEFAULT_START[k]; src = 'draft'; }
    else { s = sp[0]; src = 'draft'; }
    return { s: Math.max(sp[0], Math.min(sp[1] - 4, s)), src: src };
  }
  function patStart(ctx, k) { return patStartOf(ctx, k).s; }
  /** 月の表から置いた帯の、部門ごとのいちばん多い始まり（同じ数なら早い方）: { 部門: 15 分の数 } */
  function patStarts(days, ctx) {
    var cnt = {}, td = taskDept(ctx.tasks), sm = staffMap(ctx.staff), out = {};
    (days || []).forEach(function (bars) {
      (bars || []).forEach(function (b) {
        if (!isTableBar(b)) return;
        var k = barDept(b, sm[b.st], td); if (!k) return;
        var c = cnt[k] || (cnt[k] = {}); c[b.s] = (c[b.s] || 0) + 1;
      });
    });
    Object.keys(cnt).forEach(function (k) { var best = null; Object.keys(cnt[k]).forEach(function (s) { s = +s; if (best === null || cnt[k][s] > cnt[k][best] || (cnt[k][s] === cnt[k][best] && s < best)) best = s; }); out[k] = best; });
    return out;
  }
  /** 部門の型を1つにまとめた割合（3つの時間・%） */
  function patShares(pt) { var s = [0, 0, 0]; (pt.parts || []).forEach(function (x) { for (var j = 0; j < 3; j++) s[j] += x.p[j] * x.w / 100; }); return s; }
  /** 曜日の客の差（その曜日の客 ÷ 7 曜日の平均）。8 週の平均（pos0）があればそれから（予測の増減は dayF で掛ける）。客の数が無ければ 1 */
  function dayIdx(ctx, d) {
    var pos = ctx.pos0 || ctx.pos; if (!pos || !Array.isArray(pos.cust) || pos.cust.length !== 7) return 1;
    var t = pos.cust.map(function (r) { return (r || []).reduce(function (a, v) { return a + (v || 0); }, 0); }), m = t.reduce(function (a, v) { return a + v; }, 0) / 7;
    return m > 0 ? t[d] / m : 1;
  }
  /** 月の表から置いた帯の人時（{ 部門: [7] }・15 分の数）。手で持ち場を塗っても月の表の帯として数える */
  function patBase(days, ctx) {
    var out = {}, mix = {}, td = taskDept(ctx.tasks), sm = staffMap(ctx.staff);
    (days || []).forEach(function (bars, d) {
      (bars || []).forEach(function (b) {
        if (!b || b.g) return;
        var k = barDept(b, sm[b.st], td); if (!k) return;
        if (!isTableBar(b)) { mix[k + '|' + d] = true; return; }
        (out[k] || (out[k] = [0, 0, 0, 0, 0, 0, 0]))[d] += workOf(b);
      });
    });
    // 月の表の帯と、提案・手の帯がまざる日は元にしない（一部の人の人時だけになる）＝契約から出す（0.6.0）
    Object.keys(out).forEach(function (k) { for (var d = 0; d < 7; d++) if (mix[k + '|' + d]) out[k][d] = 0; });
    return out;
  }
  /** 部門 k の d 曜日の人時（15 分の数）: 月の表の帯（ctx.base）→ 部門の人の契約の週 ÷ 7 × 曜日の客の差。× ctx.dayF（売上の見込みの増減・無ければ 1） */
  function patHours(ctx, k, d) {
    var b = ctx.base && ctx.base[k] ? ctx.base[k][d] : 0, q = 0;
    if (b > 0) q = b;
    else { (ctx.staff || []).forEach(function (p) { if (!p.off && (p.dept || 'reg') === k) q += contractOf(p, ctx.P).weekSlots; }); q = q / 7 * dayIdx(ctx, d); }
    var f = ctx.dayF && typeof ctx.dayF[d] === 'number' && isFinite(ctx.dayF[d]) && ctx.dayF[d] > 0 ? ctx.dayF[d] : 1;
    return q * f;
  }
  /** 型の時間の区切り（15 分の数）: [部門の始まり, 11時, 15時, 作るのをやめる, 部門の終わり]。部門の時間の外は詰める */
  function patEdges(ctx, k) {
    var sp = deptSpan(deptMap(ctx.org)[k], ctx.store), ds = patStart(ctx, k), de = sp[1], stop = Math.min(de, Math.max(ds + 4, de - PAT_STOP));
    function cut(x) { return Math.max(ds, Math.min(stop, x)); }
    return [ds, cut(PAT_EDGE[0]), cut(PAT_EDGE[1]), stop, de];
  }
  /** 型の部門の1日の必要な人数（dayRange の幅の配列）。型を使わない部門は null */
  function patNeed(ctx, k, d) {
    if (!patOn(ctx, k)) return null;
    var R = dayRange(ctx), a = [], i, j, t;
    for (i = 0; i < R.n; i++) a.push(0);
    var q = patHours(ctx, k, d); if (!(q > 0)) return a;
    var pt = ctx.pat[k], ed = patEdges(ctx, k), sh = patShares(pt), len = [ed[1] - ed[0], ed[2] - ed[1], ed[3] - ed[2]];
    // 時間の無い帯（部門が 11 時から・閉店が早い など）の割合は、となりの帯へ（あと → 前の順）
    for (j = 0; j < 3; j++) {
      if (len[j] > 0 || !(sh[j] > 0)) continue;
      var to = -1; [j + 1, j - 1, j + 2, j - 2].some(function (x) { if (x >= 0 && x < 3 && len[x] > 0) { to = x; return true; } return false; });
      if (to >= 0) { sh[to] += sh[j]; sh[j] = 0; }
    }
    for (j = 0; j < 3; j++) {
      if (len[j] <= 0 || !(sh[j] > 0)) continue;
      var v = Math.max(1, Math.round(q * sh[j] / 100 / len[j]));
      for (t = ed[j]; t < ed[j + 1]; t++) if (t >= R.t0 && t < R.t0 + R.n) a[t - R.t0] = v;
    }
    return a;
  }
  /**
   * そろって始まる部門: 作る量が下がった後、抜けても必要が足りる人を「手伝い」（塗り分けの h）に。1人に切り替えは1回（作る → 手伝い・戻らない）。
   * 朝（はじめの時間）は全員が作る。帰りの早い人から先に手伝いへ（朝から居るフルの人が午後の作り足し）。休憩の後に呼ぶ（休憩の間は作る人に数えない）。
   * free の帯だけ塗り直す（手で直した帯は、作っている分を先に数える）
   */
  function patHelp(bars, ctx, d, free) {
    var td = taskDept(ctx.tasks), sm = staffMap(ctx.staff), R = dayRange(ctx), t0 = R.t0, n = R.n;
    Object.keys(ctx.pat || {}).forEach(function (k) {
      if (!patOn(ctx, k) || dutyOn(ctx, k)) return;   // ポジションの部門は、始めから終わりまで1つ（0.5.0）
      var nd = patNeed(ctx, k, d), ed = patEdges(ctx, k); if (!nd) return;
      var mine = bars.filter(function (b) { return !b.g && barDept(b, sm[b.st], td) === k; });
      var fr = mine.filter(free).sort(function (x, y) { return x.e - y.e || y.s - x.s || (x.st < y.st ? 1 : -1); });
      if (!fr.length) return;
      var pc = []; for (var i = 0; i < n; i++) pc.push(0);   // 15 分ごとの作っている人の数
      function makes(b, t) { if (!onAt(b, t)) return false; var g = segAt(b, t); return !!g && !g.h; }
      mine.forEach(function (b) { for (var t = Math.max(b.s, t0); t < Math.min(b.e, t0 + n); t++) if (makes(b, t)) pc[t - t0]++; });
      fr.forEach(function (b) {
        var lo = Math.max(ed[1], b.s + 1), h = b.e;
        for (var t = b.e - 1; t >= lo; t--) {
          if (t >= t0 && t < t0 + n && makes(b, t) && pc[t - t0] - 1 < (nd[t - t0] || 0)) break;   // 抜けると足りない
          h = t;
        }
        if (h >= b.e) return;
        for (var q = Math.max(h, t0); q < Math.min(b.e, t0 + n); q++) if (makes(b, q)) pc[q - t0]--;
        var key = b.segs[0] ? segKey({ t: b.segs[0].t, no: b.segs[0].no }) : '', arr = [];
        for (var x = b.s; x < b.e; x++) arr.push((x >= h ? HELP : '') + key);
        b.segs = segsFrom(b.s, arr);
      });
    });
  }

  // ================================================================ ポジション（0.5.0・PO 2026-12-30「今回のルールを今のシフトシステムの惣菜にも反映します」）
  // 1日に各ポジション1人・始めから終わりまで1つ。ポジション＝その部門の作業を1つか、いくつかまとめた物（焼き物とスチームを1つに・揚物と天ぷらを1つに など、店ごと）。
  //   担当: 人の並び（ring）の上で、ポジションの字が半月ごとに右へ1つずつずれる。前半（1〜15日）＝前の月の後半と同じ・後半＝前半を右へ1つ。
  //   置き方: 担当の人が自分の所へ → 担当の無い人（フリー）が空いた所へ（同じ所が続かない・回数がかたよらない）→ 余った人は F（全部の手伝い）→ 余ったポジションは「空き」（応援が入る所）。
  //   持ち方: マスター 'duty'＝部門ごとの行 { id, dept, on, pos: [{ id, name, c（1字）, ts: [作業] }], ring: [人], homes: { 'YYYY-MM': { a: { 人: ポジション }, b: { … } } } }。
  //   行が無い・on でない部門は、前の版と同じ（1字も変わらない）。
  var DUTY_MAX = 8, DUTY_F = 'F', DUTY_KEEP = 12;
  // 始めるときのたたき台（惣菜＝スチームと焼き物はまとめる）。ほかの部門は、作業を1つずつ
  var DUTY_DRAFT = { sozai: [['弁当', '弁', ['sz_ben'], true], ['寿司', '寿', ['sz_sushi']], ['天ぷら', '天', ['sz_ten'], true], ['スチーム・焼き物', 'ス', ['sz_stm', 'sz_yaki']], ['揚物', 'あ', ['sz_fry']]] };
  /** ほかのポジションと重ならない1字（名前の字から・無ければ数字） */
  function dutyMark(name, used) {
    var l = String(name || '').replace(/\s/g, '').split('').concat(['1', '2', '3', '4', '5', '6', '7', '8', '9']);
    for (var i = 0; i < l.length; i++) if (l[i] !== DUTY_F && used.indexOf(l[i]) < 0) return l[i];
    return '?';
  }
  /** 部門 k で始めるときの行（店の作業から。店に無い作業・休ませた作業は入れない）。作れなければ null */
  function dutyDraft(k, tasks) {
    var act = (tasks || []).filter(function (t) { return !t.off && t.kind === 'other' && (t.dept || 'reg') === k; }), ids = {}, pos = [], used = [];
    act.forEach(function (t) { ids[t.id] = t; });
    (DUTY_DRAFT[k] || []).forEach(function (x) { var ts = x[2].filter(function (i) { return has(ids, i); }); if (ts.length) { pos.push(x[3] ? { id: 'd_' + ts[0], name: x[0], c: x[1], ts: ts, aid: true } : { id: 'd_' + ts[0], name: x[0], c: x[1], ts: ts }); used.push(x[1]); } });
    if (!pos.length) act.slice(0, DUTY_MAX).forEach(function (t) { var c = dutyMark(t.name, used); used.push(c); pos.push({ id: ('d_' + t.id).slice(0, 24), name: t.name.slice(0, 12), c: c, ts: [t.id] }); });
    return pos.length ? { id: k, dept: k, on: true, pos: pos, ring: [], homes: {} } : null;
  }
  /** 始めた部門の行だけ（部門 → 行）。店に無い作業・休ませた作業は落とし、作業の無くなったポジションは出さない */
  function dutyOf(rows, ctx) {
    var out = {}, tm = {}, dm = deptMap(ctx.org);
    (ctx.tasks || []).forEach(function (t) { if (!t.off) tm[t.id] = t; });
    (rows || []).forEach(function (r) {
      if (!r || !r.on || r.dept === 'reg' || !has(dm, r.dept) || dm[r.dept].off) return;
      var pos = r.pos.map(function (x) { return { id: x.id, name: x.name, c: x.c, aid: x.aid === true, ts: x.ts.filter(function (t) { return has(tm, t) && (tm[t].dept || 'reg') === r.dept; }) }; }).filter(function (x) { return x.ts.length; });
      if (pos.length) out[r.dept] = { dept: r.dept, pos: pos, ring: r.ring || [], homes: r.homes || {} };
    });
    return out;
  }
  function dutyOn(ctx, k) { return !!(k && ctx.duty && has(ctx.duty, k)); }
  /** その人がそのポジションをできるか（まとめた作業の全部ができる） */
  function dutyCan(p, x) { return !!p && !!x && x.ts.every(function (t) { return (p.jobs || []).indexOf(t) >= 0; }); }
  /** 担当の表の人の並び（店の並び → まだ入っていない人を後ろに）。やめた人・ほかの部門の人は出さない */
  function dutyRing(ctx, k) {
    var in0 = {}, out = [], r = (ctx.duty && ctx.duty[k]) || { ring: [] };
    (ctx.staff || []).forEach(function (p) { if (!p.off && (p.dept || 'reg') === k) in0[p.id] = true; });
    r.ring.forEach(function (id) { if (in0[id]) { out.push(id); delete in0[id]; } });
    (ctx.staff || []).forEach(function (p) { if (in0[p.id]) out.push(p.id); });
    return out;
  }
  /** 担当を、人の並びの右へ1つ（右の端の人の次は左の端）。k が負なら左へ */
  function dutyShift(home, ring, k) {
    var out = {}, n = ring.length, m = k === undefined ? 1 : k;
    if (!n) return out;
    ring.forEach(function (id, i) { if (has(home, id)) out[ring[(((i + m) % n) + n) % n]] = home[id]; });
    return out;
  }
  /**
   * その月の担当 { a: 前半 { 人: ポジション }, b: 後半, own: その月に店が決めたか }。決めてある月より前・1回も決めていない部門は null。
   * 決めていない月は、いちばん近い前の月から送る（前半＝前の月の後半・後半＝右へ1つ）
   */
  function dutyHome(ctx, k, month) {
    var r = ctx.duty && ctx.duty[k]; if (!r) return null;
    var base = Object.keys(r.homes).filter(function (m) { return m <= month; }).sort().pop(); if (!base) return null;
    var ring = dutyRing(ctx, k), inR = {}, ps = {};
    ring.forEach(function (id) { inR[id] = true; }); r.pos.forEach(function (x) { ps[x.id] = true; });
    var cl = function (h) { var o = {}; Object.keys(h || {}).forEach(function (id) { if (inR[id] && ps[h[id]]) o[id] = h[id]; }); return o; };
    var a = cl(r.homes[base].a), b = cl(r.homes[base].b), m = base;
    for (var g = 0; m < month && g < 240; g++) { m = addMonths(m, 1); a = b; b = dutyShift(a, ring); }
    return { a: a, b: b, own: base === month };
  }
  function dutyHalf(date) { return +String(date).slice(8, 10) <= 15 ? 'a' : 'b'; }
  /** 帯のポジション: { id, c, name }・作業の無い帯は F（月の表から置いたまま＝null）・ポジションに入っていない作業は id ''。いちばん長い作業で決める */
  function dutyAt(b, ctx, k) {
    var r = ctx.duty && ctx.duty[k]; if (!r || !b || !b.segs || !b.segs.length) return null;
    var len = {}, best = null;
    b.segs.forEach(function (g) { len[g.t] = (len[g.t] || 0) + g.e - g.s; });
    Object.keys(len).forEach(function (t) { if (best === null || len[t] > len[best]) best = t; });
    if (best === '') return isPlanBar(b) ? null : { id: DUTY_F, c: DUTY_F, name: '全部の手伝い' };
    for (var i = 0; i < r.pos.length; i++) if (r.pos[i].ts.indexOf(best) >= 0) return { id: r.pos[i].id, c: r.pos[i].c, name: r.pos[i].name };
    var t0 = (ctx.tasks || []).filter(function (t) { return t.id === best; })[0];
    return { id: '', c: t0 ? t0.name.charAt(0) : '?', name: t0 ? t0.name : '?' };
  }
  /** その日の空いたポジション（人が1人もいない日は []）。本部応援が入っていれば埋まったと数える */
  function dutyOpen(bars, ctx, k) {
    var r = ctx.duty && ctx.duty[k]; if (!r) return [];
    var td = taskDept(ctx.tasks), sm = staffMap(ctx.staff), got = {}, n = 0, plain = 0;
    (bars || []).forEach(function (b) { if (barDept(b, sm[b.st], td) !== k) return; n++; var x = dutyAt(b, ctx, k); if (!x) plain++; else got[x.id] = true; });
    return n > plain ? r.pos.filter(function (x) { return !got[x.id]; }) : [];
  }
  /** 帯に、始めから終わりまで1つのポジションを付ける（x が無ければ F＝作業は空欄） */
  function dutySet(b, x, k) {
    b.segs = [{ s: b.s, e: b.e, t: x ? x.ts[0] : '' }];
    if (x) delete b.d; else b.d = k;
    b.id = monDone(b.id);   // 月の表の帯は「ポジションが付いた」番号に（F と、まだ付けていない帯を見分ける・0.6.0）
    return b;
  }
  /**
   * 部門 k の帯にポジションを付ける。days: 日付の順の [{ date, bars }]（前後の日も渡すと、続かない・回数がそろう）・isFree(帯, i)＝付け直してよい帯か。
   * 日ごとに「埋まる数 → 担当の人が自分の所にいる数」がいちばん多い組だけを残し、その中でフリーの人を回す。何回呼んでも同じ。
   * bars の中の帯を書き替える。返す { set: 付けた帯の数, open: [空いた日], away: [担当の人が自分の所にいない日] }
   */
  function dutyFill(days, ctx, k, isFree) {
    var r = ctx.duty && ctx.duty[k], out = { set: 0, open: [], away: [] }; if (!r) return out;
    var P0 = r.pos, np = P0.length, F0 = np, sm = staffMap(ctx.staff), td = taskDept(ctx.tasks), homes = {}, full = 1 << np;
    var idx = {}; P0.forEach(function (x, j) { idx[x.id] = j; });
    // 埋める値打ち: 応援に任せるポジション（aid）が1つでもあれば、そうでない所を先に埋める＝人の足りない日は、応援に任せる所が空く（PO 2026-12-30）
    var someAid = P0.some(function (x) { return x.aid; }), gain = P0.map(function (x) { return 1e6 + (someAid && !x.aid ? 2e4 : 0); });
    // 日ごと: 付ける人（帯の束）・もう決まっている人のポジション
    var D = days.map(function (x, i) {
      var m = x.date.slice(0, 7), hf = dutyHalf(x.date), hm0 = has(homes, m) ? homes[m] : (homes[m] = dutyHome(ctx, k, m)), hs = hm0 ? hm0[hf] : {};
      var o = { date: x.date, key: m + hf, ps: [], at: {}, bars: {}, busy: 0 };
      (x.bars || []).forEach(function (b) {
        if (barDept(b, sm[b.st], td) !== k) return;
        if (!b.g && isFree(b, i)) { if (!o.bars[b.st]) { o.bars[b.st] = []; o.ps.push(b.st); } o.bars[b.st].push(b); return; }
        var z = dutyAt(b, ctx, k); if (!z) return;
        var j = z.id === DUTY_F ? F0 : has(idx, z.id) ? idx[z.id] : -1;
        if (j >= 0 && j < np) o.busy |= 1 << j;
        if (!b.g && j >= 0) o.at[b.st] = j;
      });
      o.ps = o.ps.filter(function (id) { return !has(o.at, id); }).sort();
      o.can = o.ps.map(function (id) { var c = 0; P0.forEach(function (z, j) { if (dutyCan(sm[id], z)) c |= 1 << j; }); return c; });
      o.home = o.ps.map(function (id, q) { var j = has(hs, id) && has(idx, hs[id]) ? idx[hs[id]] : -1; return j >= 0 && (o.can[q] >> j & 1) ? j : -1; });
      return o;
    });
    if (!D.some(function (o) { return o.ps.length; })) return out;
    var seq = {}, cnt = {};   // 人 → 出る日の並び・人×半月 → ポジションごとの回数
    D.forEach(function (o, i) { Object.keys(o.at).concat(o.ps).forEach(function (id) { (seq[id] || (seq[id] = [])).push(i); }); });
    var where = {}; Object.keys(seq).forEach(function (id) { where[id] = {}; seq[id].forEach(function (i, q) { where[id][i] = q; }); });
    function cOf(id, key) { var c = cnt[id + '|' + key]; if (!c) { c = cnt[id + '|' + key] = []; for (var j = 0; j <= np; j++) c.push(0); } return c; }
    D.forEach(function (o) { Object.keys(o.at).forEach(function (id) { cOf(id, o.key)[o.at[id]]++; }); });
    function near(id, i, step) { var q = where[id][i] + step, l = seq[id]; if (q < 0 || q >= l.length) return -1; var v = D[l[q]].at[id]; return v === undefined ? -1 : v; }
    /** 1日を決める: 人ごと・埋めたポジションの組ごとに、いちばん安い置き方（DP）。埋まる数 ≫ 応援に任せない所 ≫ 担当 ≫ 続き・かたより */
    function solve(o, i) {
      var n = o.ps.length, cur = [], from = [], a, j, q, mask;
      for (mask = 0; mask < full; mask++) cur.push(Infinity); cur[0] = 0;
      for (q = 0; q < n; q++) {
        var id = o.ps[q], c = cOf(id, o.key), pv = near(id, i, -1), nx = near(id, i, 1), hj = o.home[q], cost = [], nxt = [], fr = [];
        for (j = 0; j <= np; j++) {
          a = j === hj ? 0 : 1.6 * c[j] + (pv === j ? 1.2 : 0) + (nx === j ? 1.2 : 0);
          if (hj >= 0 && j !== hj) a += 1e3;
          if (j < np) a = (o.can[q] >> j & 1) && !(o.busy >> j & 1) ? a - gain[j] : Infinity;
          cost.push(a);
        }
        for (mask = 0; mask < full; mask++) { nxt.push(Infinity); fr.push(-1); }
        for (mask = 0; mask < full; mask++) {
          if (cur[mask] === Infinity) continue;
          for (j = 0; j <= np; j++) {
            if (cost[j] === Infinity || (j < np && (mask >> j & 1))) continue;
            var m2 = j < np ? mask | 1 << j : mask, v = cur[mask] + cost[j];
            if (v < nxt[m2] - 1e-9) { nxt[m2] = v; fr[m2] = j; }
          }
        }
        cur = nxt; from.push(fr);
      }
      var best = 0; for (mask = 1; mask < full; mask++) if (cur[mask] < cur[best] - 1e-9) best = mask;
      var res = []; for (q = n - 1, mask = best; q >= 0; q--) { j = from[q][mask]; res[q] = j; if (j < np) mask &= ~(1 << j); }
      return res;
    }
    for (var pass = 0; pass < 8; pass++) {
      var moved = false;
      D.forEach(function (o, i) {
        if (!o.ps.length) return;
        var old = o.ps.map(function (id) { return has(o.at, id) ? o.at[id] : -1; });
        o.ps.forEach(function (id, q) { if (old[q] >= 0) cOf(id, o.key)[old[q]]--; });
        var now = solve(o, i);
        o.ps.forEach(function (id, q) { o.at[id] = now[q]; cOf(id, o.key)[now[q]]++; if (now[q] !== old[q]) moved = true; });
      });
      if (!moved) break;
    }
    D.forEach(function (o) {
      if (!o.ps.length) return;
      var got = o.busy;
      o.ps.forEach(function (id, q) {
        var j = o.at[id]; if (j < np) got |= 1 << j;
        if (o.home[q] >= 0 && j !== o.home[q] && !(o.busy >> o.home[q] & 1)) out.away.push(o.date);
        o.bars[id].forEach(function (b) { dutySet(b, j < np ? P0[j] : null, k); out.set++; });
      });
      if (got !== full - 1) out.open.push(o.date);
    });
    return out;
  }

  // ================================================================ 祝日（月の表の色だけに出す・人数の計算には入れない）
  /** その年の祝日 { 'YYYY-MM-DD': 名前 }（2020 年からの決まり・振替休日・国民の休日を含む） */
  var HOLI = {};
  function holidays(y) {
    if (has(HOLI, y)) return HOLI[y];
    var o = {}, put = function (m, d, n) { o[y + '-' + pad(m) + '-' + pad(d)] = n; };
    var mon = function (m, k) { var w = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); return 1 + (8 - w) % 7 + (k - 1) * 7; };
    var eq = function (a) { return Math.floor(a + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4)); };
    put(1, 1, '元日'); put(1, mon(1, 2), '成人の日'); put(2, 11, '建国記念の日'); put(2, 23, '天皇誕生日'); put(3, eq(20.8431), '春分の日'); put(4, 29, '昭和の日');
    put(5, 3, '憲法記念日'); put(5, 4, 'みどりの日'); put(5, 5, 'こどもの日'); put(7, mon(7, 3), '海の日'); put(8, 11, '山の日'); put(9, mon(9, 3), '敬老の日');
    put(9, eq(23.2488), '秋分の日'); put(10, mon(10, 2), 'スポーツの日'); put(11, 3, '文化の日'); put(11, 23, '勤労感謝の日');
    var base = Object.keys(o).sort();
    base.forEach(function (d) { var a = addDays(d, 1), b = addDays(d, 2); if (!has(o, a) && base.indexOf(b) >= 0) o[a] = '国民の休日'; });
    base.forEach(function (d) { if (new Date(d + 'T00:00:00Z').getUTCDay() !== 0) return; var x = addDays(d, 1); while (has(o, x)) x = addDays(x, 1); o[x] = '振替休日'; });
    return (HOLI[y] = o);
  }
  function holiday(date) { return holidays(+String(date).slice(0, 4))[date] || ''; }

  // ================================================================ 帯
  /** 拘束 L（15分の数）に要る休憩（15分の数）。6時間を超えたら45分・8時間を超えたら60分（P.brk） */
  function brkSlots(L, P) { var b = 0; P.brk.forEach(function (r) { if (L * 15 > r.over * 60) b = Math.max(b, Math.ceil(r.min / 15)); }); return b; }
  /** 実働 W（15分の数）に要る拘束の長さ */
  function lenForWork(W, P) { var L = Math.max(1, W); while (L < 96 && L - brkSlots(L, P) < W) L++; return L; }
  function workOf(bar) { return bar.e - bar.s - bar.bl; }
  function onAt(bar, t) { return t >= bar.s && t < bar.e && !(bar.bl && t >= bar.b && t < bar.b + bar.bl); }
  function segAt(bar, t) { var g = bar.segs; for (var i = 0; i < g.length; i++) if (t >= g[i].s && t < g[i].e) return g[i]; return null; }
  function taskAt(bar, t) { var g = segAt(bar, t); return g ? g.t : null; }
  /** その時刻の役目（k の一覧） */
  function marksAt(bar, t) { var out = []; (bar.marks || []).forEach(function (m) { if (t >= m.s && t < m.e && out.indexOf(m.k) < 0) out.push(m.k); }); return out; }
  /** 役目を帯の中に切りそろえる（帯の外・長さ 0 は落とす。同じ役目の重なり・隣り合いは1つに） */
  function clipMarks(bar) {
    var by = {};
    (bar.marks || []).forEach(function (m) { var s = Math.max(m.s, bar.s), e = Math.min(m.e, bar.e); if (e > s) (by[m.k] = by[m.k] || []).push([s, e]); });
    var out = [];
    Object.keys(by).forEach(function (k) {
      var l = by[k].sort(function (a, b) { return a[0] - b[0]; }), cur = null;
      l.forEach(function (r) { if (cur && r[0] <= cur[1]) cur[1] = Math.max(cur[1], r[1]); else { cur = [r[0], r[1]]; out.push({ s: cur[0], e: cur[1], k: k, _r: cur }); } });
    });
    out.forEach(function (m) { m.s = m._r[0]; m.e = m._r[1]; delete m._r; });
    out.sort(function (a, b) { return a.s - b.s || (a.k < b.k ? -1 : 1); });
    if (out.length) bar.marks = out; else delete bar.marks;
    return bar;
  }
  /** 休憩を決まりに合わせる（長さが変わったとき）。いまの休憩が帯の中なら動かさない */
  function fixBreak(bar, P) {
    var bl = brkSlots(bar.e - bar.s, P);
    if (!bl) { bar.b = -1; bar.bl = 0; return bar; }
    bar.bl = bl;
    if (!(bar.b >= bar.s + 1 && bar.b + bl <= bar.e - 1)) bar.b = bar.s + Math.floor((bar.e - bar.s - bl) / 2);
    return bar;
  }
  // 塗り分けの1コマの印＝持ち場（と台の番号）。番号は \u0001 の後ろ。手伝い（h: 作る持ち場から移った所・色は元の持ち場）は頭に \u0002
  var HELP = '\u0002';
  function segKey(g) { var k = g.no ? g.t + '\u0001' + g.no : g.t; return g.h ? HELP + k : k; }
  function slotTasks(bar) { var a = []; for (var t = bar.s; t < bar.e; t++) { var g = segAt(bar, t); a.push(g ? segKey(g) : null); } return a; }
  /** slot ごとの持ち場の並び → segs（同じ持ち場・同じ番号はまとめる・空きは隣で埋める） */
  function segsFrom(s, arr) {
    var a = arr.slice(), i, segs = [];
    // 持ち場の空欄（''）も1つの塗り分け。無い所（null）だけを隣で埋める
    var none = function (v) { return v === null || v === undefined; };
    var first = ''; for (i = 0; i < a.length; i++) if (!none(a[i])) { first = a[i]; break; }
    for (i = 0; i < a.length; i++) { if (none(a[i])) a[i] = i ? a[i - 1] : first; }
    for (i = 0; i < a.length; i++) {
      if (segs.length && segs[segs.length - 1].k === a[i]) segs[segs.length - 1].e = s + i + 1;
      else segs.push({ s: s + i, e: s + i + 1, k: a[i] });
    }
    return segs.map(function (g) {
      var hp = g.k.charAt(0) === HELP, k = hp ? g.k.slice(1) : g.k, p = k.indexOf('\u0001'), o = { s: g.s, e: g.e, t: p < 0 ? k : k.slice(0, p) };
      if (p >= 0) o.no = k.slice(p + 1);
      if (hp) o.h = 1;
      return o;
    });
  }
  /** 新しい帯（契約の実働 W から長さを決め、休憩をまん中に） */
  function makeBar(o, P) {
    var L = o.L || lenForWork(o.W, P);
    var bar = { id: o.id, st: o.st, s: o.s, e: o.s + L, b: -1, bl: 0, segs: [{ s: o.s, e: o.s + L, t: o.task }], fix: o.fix !== false };
    return fixBreak(bar, P);
  }
  /** 帯を ds（15分の数）だけ動かす（長さ・休憩の位置・塗り分け・役目はそのまま） */
  function moveBar(bar, ds) {
    var b = clone(bar); b.s += ds; b.e += ds; if (b.bl) b.b += ds;
    b.segs.forEach(function (g) { g.s += ds; g.e += ds; });
    (b.marks || []).forEach(function (m) { m.s += ds; m.e += ds; });
    return b;
  }
  /** 帯の始めと終わりを替える（時間を変える）。のびた所は端の持ち場で塗る・休憩は決まりに合わせる・役目は帯の中に切る */
  function setRange(bar, s, e, P) {
    var old = slotTasks(bar), arr = [];
    for (var t = s; t < e; t++) arr.push(t < bar.s ? old[0] : t >= bar.e ? old[old.length - 1] : old[t - bar.s]);
    var b = clone(bar); b.s = s; b.e = e; b.segs = segsFrom(s, arr);
    clipMarks(b);
    return fixBreak(b, P);
  }
  /** 帯の [a, z) を持ち場 task（レジは台の番号 no も）で塗る */
  function paint(bar, a, z, task, no) {
    var arr = slotTasks(bar), k = no ? task + '\u0001' + no : task;
    for (var t = Math.max(a, bar.s); t < Math.min(z, bar.e); t++) arr[t - bar.s] = k;
    var b = clone(bar); b.segs = segsFrom(bar.s, arr);
    return b;
  }
  /** 帯の [a, z) に役目 k を付ける（on）・外す（!on） */
  function setMark(bar, a, z, k, on) {
    var b = clone(bar), out = [];
    a = Math.max(a, b.s); z = Math.min(z, b.e);
    (b.marks || []).forEach(function (m) {
      if (m.k !== k || m.e <= a || m.s >= z) { out.push(m); return; }
      if (m.s < a) out.push({ s: m.s, e: a, k: k });
      if (m.e > z) out.push({ s: z, e: m.e, k: k });
    });
    if (on && z > a) out.push({ s: a, e: z, k: k });
    b.marks = out;
    return clipMarks(b);
  }
  /** 休憩を ds だけずらす（帯の中だけ） */
  function moveBreak(bar, ds) {
    if (!bar.bl) return clone(bar);
    var b = clone(bar), nb = Math.max(bar.s + 1, Math.min(bar.e - 1 - bar.bl, bar.b + ds));
    b.b = nb; return b;
  }

  // ================================================================ 入る人・差
  /** 作業ごとの、入る人の数（slot ごと・休憩は数えない） */
  /** 1日の入る人数（15 分ごと・休憩の間は数えない）: 持ち場ごと＋部門の合計（'@' + 部門＝その部門の持ち場と、持ち場が空欄の帯の人数） */
  function coverDay(bars, ctx) {
    var R = dayRange(ctx), t0 = R.t0, n = R.n, by = {}, td = taskDept(ctx.tasks), sm = staffMap(ctx.staff);
    function arr(k) { if (!has(by, k)) { var a = []; for (var i = 0; i < n; i++) a.push(0); by[k] = a; } return by[k]; }
    (ctx.tasks || []).forEach(function (t) { arr(t.id); });
    ((ctx.org && ctx.org.depts) || []).forEach(function (d) { arr(BLANK + d.id); });
    (bars || []).forEach(function (b) {
      var dk = barDept(b, sm[b.st], td);
      b.segs.forEach(function (g) {
        if (g.h) return;   // 手伝い（作る持ち場から移った所）は、持ち場にも部門の合計にも数えない
        var a = g.t ? arr(g.t) : null, k = g.t ? td[g.t] : dk, z = k ? arr(BLANK + k) : null;
        for (var t = Math.max(g.s, t0); t < Math.min(g.e, t0 + n); t++) {
          if (b.bl && t >= b.b && t < b.b + b.bl) continue;
          if (a) a[t - t0]++;
          if (z) z[t - t0]++;
        }
      });
    });
    return by;
  }
  /** 部門の合計で必要な人数を決めている部門（'@' + 部門 の必要が 0 でない時間がある）: { '@部門': true } */
  function blankNeed(nd) { var m = {}; Object.keys(nd.by).forEach(function (k) { if (k.charAt(0) === BLANK && nd.by[k].some(function (v) { return v > 0; })) m[k] = true; }); return m; }
  /** 1日の必要との差（作業ごと）。shortQ＝足りない15分の人数の合計・shortN＝足りない所のある15分の数・overQ＝余り。dept＝部門の合計の必要はその部門だけ（部門の表） */
  function diffDay(nd, cov, tasks, dept) {
    var by = {}, shortQ = 0, overQ = 0, shortN = 0, n = nd.n, anyShort = [];
    for (var i = 0; i < n; i++) anyShort.push(false);
    // 持ち場ごと＋部門の合計で決めている部門（持ち場を決めない店・部門は、部門の合計だけで足りないを出す）
    (tasks || []).map(function (t) { return t.id; }).concat(Object.keys(blankNeed(nd)).filter(function (k) { return !dept || k === BLANK + dept; })).forEach(function (id) {
      var t = { id: id };
      var need = nd.by[t.id] || [], c = cov[t.id] || [], a = [];
      for (var i = 0; i < n; i++) { var x = (c[i] || 0) - (need[i] || 0); a.push(x); if (x < 0) { shortQ -= x; anyShort[i] = true; } else if (x > 0 && (need[i] || 0) > 0) overQ += x; }
      by[t.id] = a;
    });
    for (var j = 0; j < n; j++) if (anyShort[j]) shortN++;
    return { by: by, shortQ: shortQ, overQ: overQ, shortN: shortN };
  }

  // ================================================================ 合計（人の日と週・店の日と週）
  function staffMap(staff) { var m = {}; (staff || []).forEach(function (p) { m[p.id] = p; }); return m; }
  /**
   * plan.days（7日の帯）から、人ごとと店の合計。15 分の数で返す。
   * 人: work[d]・contract・diff[d]（その日の契約との差・入っていない日は null）・over（残業＝日の契約を超えた分の和）・under（入った日の契約より短い分の和）・total・weekDiff（週の契約との差）
   * 店: days[d]＝{ work, over, under }・week＝{ work, over, under, lack（週の契約に足りない時間の和）}
   */
  function summarize(days, ctx) {
    var P = ctx.P, persons = {}, out = { persons: persons, days: [], week: { work: 0, over: 0, under: 0, lack: 0, people: 0 } };
    (ctx.staff || []).forEach(function (p) { persons[p.id] = { work: [0, 0, 0, 0, 0, 0, 0], bars: [0, 0, 0, 0, 0, 0, 0], contract: contractOf(p, P), diff: [null, null, null, null, null, null, null], over: 0, under: 0, total: 0, weekDiff: 0, daysIn: 0 }; });
    for (var d = 0; d < 7; d++) out.days.push({ work: 0, over: 0, under: 0 });
    (days || []).forEach(function (bars, d) {
      (bars || []).forEach(function (b) { var x = persons[b.st]; if (!x) return; x.work[d] += workOf(b); x.bars[d]++; });
    });
    Object.keys(persons).forEach(function (id) {
      var x = persons[id], c = x.contract;
      for (var d = 0; d < 7; d++) {
        if (!x.bars[d]) continue;
        x.daysIn++;
        var df = x.work[d] - c.daySlots; x.diff[d] = df;
        if (df > 0) { x.over += df; out.days[d].over += df; } else if (df < 0) { x.under -= df; out.days[d].under -= df; }
        x.total += x.work[d]; out.days[d].work += x.work[d];
      }
      x.weekDiff = x.total - c.weekSlots;
      out.week.work += x.total; out.week.over += x.over; out.week.under += x.under;
      if (x.weekDiff < 0) out.week.lack -= x.weekDiff;
      if (x.daysIn) out.week.people++;
    });
    return out;
  }

  // ================================================================ 見張り（止めない・印と理由）
  function availOf(p, d) { var a = p && p.avail && p.avail[d]; return a && a.length === 2 ? a : null; }
  /** 7日の帯の見張り。[{ d, id（帯）, st（人）, kind, msg }]。kind: avail・job・dayMax・break・weekMax・overlap。wish（wishWeek の形）があれば、その日の希望が曜日の入れる時間より先 */
  function warnings(days, ctx, wish) {
    var P = ctx.P, map = staffMap(ctx.staff), tm = taskMap(ctx.tasks), out = [], wk = {};
    (days || []).forEach(function (bars, d) {
      var byP = {};
      (bars || []).forEach(function (b) {
        var p = map[b.st]; if (!p) return;
        (byP[b.st] = byP[b.st] || []).push(b);
        wk[b.st] = (wk[b.st] || 0) + workOf(b);
        var lt = isLate(b, ctx), a = lt ? lateAvail(p, d, ctx) : availOf(p, d), wv = wish && wish[d] ? wish[d][b.st] : undefined;
        var upTo = function (e) { return lt && e >= ctx.store.close ? Math.max(e, lateEnd(ctx)) : e; };   // 遅番は、閉店まで入れる人なら遅番の終わりまで
        if (wv === 'x') out.push({ d: d, id: b.id, st: b.st, kind: 'avail', msg: '希望で出られない日' });
        else if (Array.isArray(wv)) { if (b.s < wv[0] || b.e > upTo(wv[1])) out.push({ d: d, id: b.id, st: b.st, kind: 'avail', msg: '希望の時間（' + hm(wv[0]) + '〜' + hm(wv[1]) + '）の外' }); }
        else if (wv === 'o' && !a) { /* 希望で出られる日（曜日の入れる時間が無い曜日） */ }
        else if (!a) out.push({ d: d, id: b.id, st: b.st, kind: 'avail', msg: DAYS[d] + '曜は入れない日' });
        else if (b.s < a[0] || b.e > upTo(a[1])) out.push({ d: d, id: b.id, st: b.st, kind: 'avail', msg: '入れる時間（' + hm(a[0]) + '〜' + hm(a[1]) + '）の外' });
        var bad = {};
        b.segs.forEach(function (g) { if (g.t && (p.jobs || []).indexOf(g.t) < 0) bad[g.t] = true; });
        Object.keys(bad).forEach(function (t) { out.push({ d: d, id: b.id, st: b.st, kind: 'job', msg: (tm[t] ? tm[t].name : '（消した持ち場）') + 'はできない持ち場' }); });
        var need = brkSlots(b.e - b.s, P);
        if (b.bl < need) out.push({ d: d, id: b.id, st: b.st, kind: 'break', msg: '休憩が決まりより短い（' + (need * 15) + '分が要る）' });
      });
      Object.keys(byP).forEach(function (st) {
        var l = byP[st].slice().sort(function (x, y) { return x.s - y.s; }), w = 0;
        l.forEach(function (b) { w += workOf(b); });
        for (var j = 1; j < l.length; j++) if (l[j].s < l[j - 1].e) out.push({ d: d, id: l[j].id, st: st, kind: 'overlap', msg: '同じ人の帯が重なっている' });
        if (w > P.dayMax * 4) l.forEach(function (b) { out.push({ d: d, id: b.id, st: st, kind: 'dayMax', msg: '1日の上限（' + P.dayMax + '時間）を超える（' + hours(w) + '時間）' }); });
      });
      // 同じ台の番号に2人（レジ）: あとから入る人の帯に印
      (ctx.tasks || []).forEach(function (task) {
        if (!stationsOf(task, ctx.store)) return;
        var segs = [];
        (bars || []).forEach(function (b) { b.segs.forEach(function (g) { if (g.t === task.id && g.no) segs.push({ b: b, g: g }); }); });
        segs.sort(function (x, y) { return x.g.s - y.g.s; });
        for (var i = 1; i < segs.length; i++) for (var j = 0; j < i; j++) {
          var x = segs[j], y = segs[i];
          if (x.g.no === y.g.no && x.b.st !== y.b.st && x.g.s < y.g.e && y.g.s < x.g.e) { out.push({ d: d, id: y.b.id, st: y.b.st, kind: 'no', msg: postLabel(task, y.g.no) + 'に、ほかの人と重なって入っている' }); break; }
        }
      });
      // 責任者がいない時間（責任者が要る部門・営業時間の中・その部門に人がいる時間）
      leadGaps(bars, ctx).forEach(function (x) { out.push({ d: d, id: null, st: null, kind: 'lead', dept: x.dept, ranges: x.ranges, msg: x.name + 'の責任者がいない時間 ' + x.ranges.map(function (r) { return hm(r[0]) + '〜' + hm(r[1]); }).join('・') }); });
      // 部門の人が全員休憩の時間（2人以上いる時間）: 休憩をずらす合図
      goneGaps(bars, ctx).forEach(function (x) { out.push({ d: d, id: null, st: null, kind: 'gone', dept: x.dept, ranges: x.ranges, msg: x.name + 'が全員休憩の時間 ' + x.ranges.map(function (r) { return hm(r[0]) + '〜' + hm(r[1]); }).join('・') }); });
    });
    Object.keys(wk).forEach(function (st) {
      var p = map[st]; if (!p || !(p.weekMax > 0)) return;
      if (wk[st] > p.weekMax * 4) out.push({ d: -1, id: null, st: st, kind: 'weekMax', msg: '週の上限（' + p.weekMax + '時間）を超える（' + hours(wk[st]) + '時間）' });
    });
    return out;
  }

  /** 責任者がいない時間（部門ごと）: [{ dept, name, ranges: [[s, e]] }] */
  function leadGaps(bars, ctx) {
    var org = ctx.org, out = []; if (!org) return out;
    var st = ctx.store, td = taskDept(ctx.tasks), sm = staffMap(ctx.staff);
    org.depts.forEach(function (dp) {
      if (dp.off || !dp.lead) return;
      var ranges = [], cur = null;
      for (var sp = deptSpan(dp, st), t = sp[0]; t < sp[1]; t++) {
        var any = false, lead = false;
        (bars || []).forEach(function (b) { if (slotDept(b, t, barDept(b, sm[b.st], td), td) !== dp.id) return; any = true; if (marksAt(b, t).indexOf(MARK_LEAD) >= 0) lead = true; });
        if (any && !lead) { if (cur && cur[1] === t) cur[1] = t + 1; else { cur = [t, t + 1]; ranges.push(cur); } }
      }
      if (ranges.length) out.push({ dept: dp.id, name: dp.name, ranges: ranges });
    });
    return out;
  }

  // ================================================================ 写す（前の週・4週前・前の月の同じ週・自分の既定）
  /** 短い決まった番号（写した帯の番号＝元の帯と曜日から決まる＝2回写しても同じ番号） */
  function hashId(str) { var h1 = 0x811c9dc5, h2 = 0x01000193; for (var i = 0; i < str.length; i++) { var c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619) >>> 0; h2 = Math.imul(h2 + c, 2246822519) >>> 0; } return (h1.toString(36) + h2.toString(36)).slice(0, 12); }
  /**
   * 写す: 範囲の人（scope＝{ 人の番号: true }）の帯を、元（src＝7日分の帯）の形に置き換える。ほかの人の帯はそのまま。
   * 何回写しても同じ（置き換え・番号は元から決まる）。元の帯のうち、もういない人・やめた人の帯は置かない（gone に出す）。
   * 返す: { days, placed, gone: [{ d, st, n }], unavail: [{ d, id, st, msg }], over: [{ st, q }], shortQ: [7] }
   *   unavail＝入れない日・時間にかかる帯／over＝週の契約を超える人（q＝超える 15 分の数）／shortQ＝曜日ごとの足りない（範囲の部門の持ち場・15 分×人）
   */
  function copyWeek(cur, src, ctx, scope, tag, dept) {
    var map = staffMap(ctx.staff), td = taskDept(ctx.tasks), days = [], gone = {}, placed = 0, clash = [];
    // dept（部門の表で写す）: その部門の帯だけを置き換える（同じ人のほかの部門の帯はそのまま）
    var mine = function (b) { return !b.g && !!scope[b.st] && (!dept || barDept(b, map[b.st], td) === dept); };
    for (var d = 0; d < 7; d++) {
      var keep = ((cur && cur[d]) || []).filter(function (b) { return !mine(b); }).map(clone);
      ((src && src[d]) || []).forEach(function (b) {
        if (b.g) return;   // 本部応援はその日だけ（写さない・いない人にも数えない）
        if (!scope[b.st] && map[b.st]) return;   // 範囲の外の人の帯は写さない
        if (map[b.st] && !mine(b)) return;       // ほかの部門の帯は写さない
        if (keep.some(function (o) { return o.st === b.st && o.s < b.e && b.s < o.e; })) { clash.push({ d: d, st: b.st }); return; }   // 同じ人のほかの部門の帯と重なる＝写さない
        var p = map[b.st];
        if (!p || p.off) { var k = d + ':' + b.st; gone[k] = gone[k] || { d: d, st: b.st, n: 0 }; gone[k].n++; return; }
        var c = clone(b); c.id = 'k' + hashId(String(tag || '') + '|' + d + '|' + b.id); delete c._keep;
        keep.push(c); placed++;
      });
      days.push(keep);
    }
    var unavail = warnings(days, ctx).filter(function (w) { return w.kind === 'avail' && scope[w.st]; });
    var sm = summarize(days, ctx), over = [];
    Object.keys(scope).forEach(function (st) { var x = sm.persons[st]; if (x && x.weekDiff > 0) over.push({ st: st, q: x.weekDiff }); });
    var dts = (ctx.tasks || []).filter(function (t) { if (t.off) return false; if (dept) return (t.dept || 'reg') === dept; var any = false; (ctx.staff || []).forEach(function (p) { if (scope[p.id] && (p.dept || 'reg') === (t.dept || 'reg')) any = true; }); return any; });
    var shortQ = [];
    for (var d2 = 0; d2 < 7; d2++) shortQ.push(diffDay(needDay(ctx, d2), coverDay(days[d2], ctx), dts, dept).shortQ);
    return { days: days, placed: placed, gone: Object.keys(gone).map(function (k) { return gone[k]; }), unavail: unavail, over: over, shortQ: shortQ, clash: clash };
  }
  /** 前の月の「同じ何週目」の月曜（例: 12月の第3週 → 11月の第3週。前の月にその週が無ければ最後の週） */
  function sameWeekLastMonth(week) {
    var y = Number(week.slice(0, 4)), m = Number(week.slice(5, 7)), dd = Number(week.slice(8, 10));
    var nth = Math.floor((dd - 1) / 7);
    var py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
    var first = mondayOf(py, pm, 1);
    if (Number(first.slice(5, 7)) !== pm) first = addDays(first, 7);   // その月の最初の月曜
    var out = addDays(first, 7 * nth);
    while (Number(out.slice(5, 7)) !== pm) out = addDays(out, -7);
    return out;
  }

  // ================================================================ 遅番の当番（0.4.2・PO 2026-12-23: 回数をそろえる・自分の部門で働いて閉店まで残る）
  /** 提案で残す帯か（置き直す日の・手で直していない・範囲の中の帯だけが外れる）。o: { only, dept, redo }。redo＝遅番の当番も決め直す（全部の部門の提案） */
  function staysOf(ctx, o) {
    var sm = staffMap(ctx.staff), td = taskDept(ctx.tasks);
    return function (b, sel) { return !sel || !!b.fix || !!b.g || !!(o.only && !o.only[b.st]) || !!(o.dept && barDept(b, sm[b.st], td) !== o.dept) || (!o.redo && isLate(b, ctx)); };
  }
  /** その日に遅番に入れるなら [始め, 終わり]・入れないなら null。x: { d, bars, offs, wish }。始まり＝終わりから契約の1日の長さをさかのぼる */
  function lateWin(p, x, ctx) {
    if (x.offs && x.offs[p.id]) return null;                                   // 月の表の公休・有休
    var wv = x.wish ? x.wish[p.id] : undefined, a = lateAvail(p, x.d, ctx);
    if (wv === 'x') return null;                                               // 希望の ×
    if (Array.isArray(wv)) a = wv; else if (wv === 'o' && !a) a = [0, 96];
    if (!a || a[1] < ctx.store.close) return null;                             // 閉店までいられない日
    if ((x.bars || []).some(function (b) { return b.st === p.id && b.fix; })) return null;   // 手で直した帯がある日は動かさない
    var e = lateEnd(ctx), s = Math.max(a[0], planWin(ctx)[0], e - lenForWork(contractOf(p, ctx.P).daySlots, ctx.P));
    return e - s >= Math.max(1, Math.round(ctx.P.minLen * 4)) ? [s, e] : null;
  }
  /**
   * 当番を決める。days: 日付の順の [{ date, week, d, bars, offs, wish, sel, out }]（sel＝決めてよい日・out＝回数に数えない日〈月の外〉。前後の日も渡すと、続かない・契約の日数を正しく見る）
   * opts は提案と同じ（only・dept・redo）。redo でなければ、もうある遅番はそのままにして、いない日だけ決める。
   * 返す { by: { 日: 人 }, kept: { 日: [人] }, count: { 人: 回数 }, none: [入れる人がいない日] }。何回呼んでも同じ
   */
  function pickLate(days, ctx, opts) {
    var stays = staysOf(ctx, opts || {}), ps = (ctx.staff || []).filter(function (p) { return canLate(p, ctx.org); });
    var by = {}, kept = {}, count = {}, none = [], work = {}, idx = {}, at = {}, we = {}, own = [], con = {};
    ps.forEach(function (p, i) { count[p.id] = 0; we[p.id] = 0; idx[p.id] = i; at[p.id] = {}; con[p.id] = contractOf(p, ctx.P); });
    function wkOf(x, id) { var k = x.week + '|' + id; return work[k] || (work[k] = { n: 0, w: 0 }); }
    days.forEach(function (x, i) {
      idx['@' + x.date] = i; own[i] = {};
      var st = (x.bars || []).filter(function (b) { return stays(b, x.sel); }), lb = lateBars(st, ctx) || [];
      if (lb.length) kept[x.date] = lb.map(function (b) { return b.st; });
      lb.forEach(function (b) { if (has(count, b.st)) { if (!x.out) { count[b.st]++; if (x.d >= 5) we[b.st]++; } at[b.st][i] = true; } });
      st.forEach(function (b) { var o = own[i][b.st]; if (o === undefined) { wkOf(x, b.st).n++; o = 0; } own[i][b.st] = o + workOf(b); wkOf(x, b.st).w += workOf(b); });   // もう決まっている出勤＝契約から引く
    });
    /** 契約の中か（その日にもう帯がある人は、同じ日の時間を替えるだけ＝日数は増えない） */
    function room(p, x, w) {
      var i = idx['@' + x.date], o = own[i][p.id], k = wkOf(x, p.id), c = con[p.id], L = w[1] - w[0];
      return (o !== undefined || k.n < Math.round(c.days)) && k.w - (o || 0) + L - brkSlots(L, ctx.P) <= c.weekSlots;
    }
    function fits(p, x) { var w = lateWin(p, x, ctx); return !!w && room(p, x, w); }
    function cands(x) { return ps.filter(function (p) { return fits(p, x); }); }
    function near(p, i) { return at[p.id][i - 1] || at[p.id][i + 1] ? 1 : 0; }   // 前の日か次の日も遅番
    function gap(p, i) { var g = 99; Object.keys(at[p.id]).forEach(function (k) { g = Math.min(g, Math.abs(k - i)); }); return g; }
    function move(p, x, i, sgn) {
      var w = lateWin(p, x, ctx), L = w[1] - w[0], k = wkOf(x, p.id), o = own[i][p.id];
      count[p.id] += sgn; if (x.d >= 5) we[p.id] += sgn;
      if (sgn > 0) { by[x.date] = p.id; at[p.id][i] = true; } else { delete by[x.date]; delete at[p.id][i]; }
      if (o === undefined) k.n += sgn;
      k.w += sgn * (L - brkSlots(L, ctx.P) - (o || 0));
    }
    // 選ぶ順: 続かない人 →（土日は、土日の回数が少ない人 →）回数が少ない人 → 前後の遅番から間があいた人 → 名簿の順
    function evenOf(l, i) {
      return l.slice().sort(function (a, b) { return near(a, i) - near(b, i) || (days[i].d >= 5 ? we[a.id] - we[b.id] : 0) || count[a.id] - count[b.id] || gap(b, i) - gap(a, i) || idx[a.id] - idx[b.id]; })[0];
    }
    var open = days.filter(function (x) { return x.sel && !kept[x.date]; });
    // 入れる人の少ない日から決める（あとで入れる人がいなくならないように）
    open.map(function (x) { return { x: x, n: cands(x).length }; }).sort(function (a, b) { return a.n - b.n || (a.x.date < b.x.date ? -1 : 1); }).forEach(function (y) {
      var i = idx['@' + y.x.date], p = evenOf(cands(y.x), i);
      if (p) move(p, y.x, i, 1);
    });
    // 回数の差が2回以上あれば、多い人の日を少ない人へ移す（続かない日だけ）
    for (var guard = 0; guard < 200; guard++) {
      var s = ps.slice().sort(function (a, b) { return count[b.id] - count[a.id] || idx[a.id] - idx[b.id]; }), moved = false;
      for (var h = 0; h < s.length && !moved; h++) for (var l = s.length - 1; l > h && !moved; l--) {
        if (count[s[h].id] - count[s[l].id] < 2) break;
        for (var k = 0; k < open.length && !moved; k++) {
          var x = open[k], i2 = idx['@' + x.date];
          if (by[x.date] !== s[h].id || (x.d >= 5 && we[s[l].id] >= we[s[h].id]) || near(s[l], i2) || !fits(s[l], x)) continue;
          move(s[h], x, i2, -1); move(s[l], x, i2, 1); moved = true;
        }
      }
      if (!moved) break;
    }
    open.forEach(function (x) { if (!by[x.date]) none.push(x.date); });
    return { by: by, kept: kept, count: count, none: none };
  }
  /**
   * 遅番の翌日を休みに回す日: 遅番の終わりから翌日の始まりの見込みまで 11 時間より短くなる人（その週のほかの日で契約の日数が取れるときだけ）。
   * 返す { 日: { 人: 'x' } }＝提案へ希望の × と同じ形で渡す（手で直した帯・希望のある日・続けて遅番の日は動かさない）
   */
  function lateRest(days, picked, ctx) {
    var sm = staffMap(ctx.staff), dm = deptMap(ctx.org), out = {}, e = lateEnd(ctx);
    function startOf(p, x) {   // 翌日の始まりの見込み（客の波の部門は時刻が決まっていない＝見ない）
      var k = p.dept || 'reg', a = availOf(p, x.d); if (!a) return null;
      if (patOn(ctx, k)) return Math.max(a[0], patStart(ctx, k));
      return patFixed(ctx, k) ? Math.max(a[0], deptSpan(dm[k], ctx.store)[0]) : null;
    }
    function canWork(p, x) { var w = x.wish ? x.wish[p.id] : undefined; return x.sel && w !== 'x' && !(x.offs && x.offs[p.id]) && !!(availOf(p, x.d) || w) && !(out[x.date] && out[x.date][p.id]); }
    days.forEach(function (x, i) {
      var pid = picked.by[x.date] || (picked.kept[x.date] || [])[0], p = sm[pid], nx = days[i + 1];
      if (!p || !nx || !canWork(p, nx) || picked.by[nx.date] === pid || (nx.wish && nx.wish[pid]) || (nx.bars || []).some(function (b) { return b.st === pid && b.fix; })) return;
      var s = startOf(p, nx); if (s === null || 96 - e + s >= LATE_REST) return;
      var left = days.filter(function (y) { return y.week === nx.week && y !== nx && canWork(p, y); }).length;
      if (left >= Math.round(contractOf(p, ctx.P).days)) (out[nx.date] = out[nx.date] || {})[pid] = 'x';
    });
    return out;
  }

  // ================================================================ 提案（契約どおりに置いて、必要な人数をできるだけ埋める）
  /**
   * 手で直した帯（fix）を残し、ほかを作り直す。人ごとに「契約の日数」まで、1日に1本、契約の長さ（実働＋休憩）で、入れる時間の中に置く。
   * 週の契約の時間を超えない・契約の長さを超えない。置き場所は、足りない所を多く埋める所（足りない所が無ければ、余りの少ない所）。
   * 人の順: 入れる日の余裕が少ない人から（全員が契約の日数を取れるように）。埋まらない所は残す（足りない＝赤）。
   * idOf(d, k) で帯の番号を作る（画面と試験で決まった番号にする）。
   * opts.only＝{ 人の番号: true }（部門ごとの提案・部門のチーフ）: その人たちだけを置き直す。ほかの人の帯は手で直した帯と同じに残し、人数にも数える。
   * opts.late＝[7] 人の番号（pickLate で決めた、その日の遅番の人）: 遅番の帯を先に置き、残りの日と人をいつもの置き方で埋める。
   *   無ければ、もうある遅番の帯は動かさない（部門のチーフの提案）。opts.redo＝前の遅番の帯を外して置き直す
   * 置いたあと: 休憩を人ごとにずらす → レジの台の番号（若い番号から・同じ人は同じ台に続けて）→ 責任者（要る部門・できる人から）。どれも置き直した帯だけを触る。
   */
  function propose(ctx, plan, idOf, opts) {
    var P = ctx.P, st = ctx.store, R = dayRange(ctx), t0 = R.t0, t1 = R.t0 + R.n, n = R.n;
    var only = opts && opts.only ? opts.only : null, dmP = deptMap(ctx.org), tdP = taskDept(ctx.tasks), smP = staffMap(ctx.staff);
    var offs = opts && opts.off ? opts.off : null;       // 月の表の公休・有休（[7]{ 人の番号: 字 }）
    var dOnly = opts && opts.dept ? opts.dept : null;   // 部門の表で提案: その部門の帯だけを置き直す（同じ人のほかの部門の帯は残す・その日は置かない）
    var wish = opts && opts.wish ? opts.wish : null;    // 希望（0.4.0・wishWeek の形）: 'x' の日は置かない・[s, e] の日はその時間の中だけ・'o' は曜日の入れる時間
    var dSel = opts && opts.days ? opts.days : null;    // 置き直す日（[7] 真偽・1か月の提案で月の外と今日より前を外す）。外の日の帯は全部そのまま残し、週の契約に数える
    var late = opts && opts.late ? opts.late : null;    // 遅番の当番（0.4.2）
    // 出勤日を先に決めた帯（0.6.0）: 月の表の帯（keepDays なら置いてある帯の全部）は、日を動かさない。時刻が決まっている部門＝帯ごと残す・客の波の部門＝同じ日に、時刻だけ置き直す
    var keepDays = !!(opts && opts.keepDays), quota = opts && opts.quota ? opts.quota : null, must = {}, lateId = {};
    var stays = staysOf(ctx, { only: only, dept: dOnly, redo: !!(late && opts.redo) }), lateW = [];
    var tasks = (ctx.tasks || []).filter(function (t) { return !t.off; });
    var tids = tasks.map(function (t) { return t.id; });
    var staff = (ctx.staff || []).filter(function (p) { return !only || only[p.id]; }), days = [], need = [], cov = [], used = {}, left = {}, blank = [];
    var minW = Math.max(1, Math.round(P.minLen * 4));
    for (var d = 0; d < 7; d++) {
      var sel0 = !dSel || !!dSel[d], bars0 = (plan && plan.days && plan.days[d]) || [], lp0 = late && sel0 ? smP[late[d]] : null;
      lateW[d] = lp0 ? lateWin(lp0, { d: d, bars: bars0, offs: offs && offs[d], wish: wish && wish[d] }, ctx) : null;
      // 残す帯。当番の人のその日の帯は、遅番の帯に替わる
      days[d] = bars0.filter(function (b) {
        if (lateW[d] && b.st === late[d]) { if (isMonBar(b)) lateId[d] = monDone(b.id); return false; }
        if (stays(b, sel0)) return true;
        if (!isMonBar(b) && !keepDays) return false;
        var bk = barDept(b, smP[b.st], tdP); if (patOn(ctx, bk) || patFixed(ctx, bk)) return true;
        (must[b.st] || (must[b.st] = {}))[d] = b; return false;
      }).map(function (b) { var c = clone(b); if (!c.fix) c._keep = true; return c; });
      var nd0 = needDay(ctx, d), rt = regTarget(nd0, ctx), rg = regTask(ctx.tasks);
      need[d] = nd0.by; blank[d] = blankNeed(nd0);
      if (rt && rg) { need[d] = Object.assign({}, nd0.by); need[d][rg.id] = rt; }   // レジは必要＋余分を目ざす（余った人は応援に回す）
      cov[d] = coverDay(days[d], ctx);
    }
    staff.forEach(function (p) {
      var c = contractOf(p, P);
      used[p.id] = {};
      var w = 0, k = 0;
      days.forEach(function (bars, d) { bars.forEach(function (b) { if (b.st === p.id) { used[p.id][d] = true; w += workOf(b); } }); });
      Object.keys(used[p.id]).forEach(function () { k++; });
      var m = must[p.id] ? Object.keys(must[p.id]).filter(function (d) { return !used[p.id][d]; }).length : 0, q = quota && has(quota, p.id) ? quota[p.id] : null;   // quota＝月の日数から分けた、その週に新しく置く日数
      var nd = q !== null ? q + m : keepDays ? m : Math.max(m, Math.round(c.days) - k);
      left[p.id] = { days: Math.max(0, nd), work: Math.max(0, c.weekSlots - w, q !== null || m ? nd * c.daySlots : 0), day: c.daySlots };
    });
    var seq = 0;
    function mustLeft(p) { var m = must[p.id]; return !!m && Object.keys(m).some(function (d) { return !used[p.id][d]; }); }
    function windows(p, d) {
      if (dSel && !dSel[d]) return null;
      var a = availOf(p, d), wv = wish && wish[d] ? wish[d][p.id] : undefined, isM = !!(must[p.id] && must[p.id][d]);
      if (!isM && mustLeft(p)) return null;              // 決めた出勤日から先に置く
      if (isM) { if (wv === 'x') wv = undefined; if (!a) a = [0, 96]; }
      if (wv === 'x') return null;                       // 希望で出られない日（希望の日だけの人の、書いていない日も）
      if (Array.isArray(wv)) a = wv;                     // 希望の時刻＝その日はその時間の中だけ（曜日の入れる時間より先）
      else if (wv === 'o' && !a) a = [0, 96];            // ○で、曜日の入れる時間が無い日＝部門の時間の中
      if (!a || used[p.id][d] || (!isM && offs && offs[d] && offs[d][p.id])) return null;   // 月の表の公休・有休の日は置かない
      // 帯を置く幅＝その人が出る部門の時間（レジは営業時間・ほかの部門は 7:00 からなど）の中
      var s0 = 96, e0 = 0;
      deptsOf(p, tdP).forEach(function (k) { var sp = deptSpan(dmP[k], st); s0 = Math.min(s0, sp[0]); e0 = Math.max(e0, sp[1]); });
      var lo = Math.max(a[0], t0, s0), hi = Math.min(a[1], t1, e0);
      return hi - lo >= 1 ? [lo, hi] : null;
    }
    function lenFor(p, win) {
      var L = left[p.id];
      var W = Math.min(L.day, L.work);
      if (W < Math.min(minW, L.day)) return 0;
      var len = lenForWork(W, P);
      if (len > win[1] - win[0]) { len = win[1] - win[0]; while (len > 0 && len - brkSlots(len, P) > W) len--; }   // 入れる時間が契約より短い日は、入る長さだけ（契約より短い）
      if (len - brkSlots(len, P) < Math.min(minW, L.day)) return 0;
      return len;
    }
    function options(p) { var k = 0; for (var d = 0; d < 7; d++) { var w = windows(p, d); if (w && lenFor(p, w)) k++; } return k; }
    function patPost(p, k, bars) {
      if (dutyOn(ctx, k)) return '';   // ポジションは、置いた後に dutyFill がまとめて付ける（0.5.0）
      var cnt = {}, pickT = '', bn = Infinity;
      (bars || []).forEach(function (b) { var g = b.segs && b.segs[0] ? b.segs[0].t : ''; if (g) cnt[g] = (cnt[g] || 0) + 1; });
      tasks.forEach(function (t) { if ((t.dept || 'reg') !== k || t.kind === 'reg' || (p.jobs || []).indexOf(t.id) < 0) return; var c = cnt[t.id] || 0; if (c < bn) { bn = c; pickT = t.id; } });
      return pickT;
    }
    /** 休憩の始まり: 幅の中の、抜けても困らない所（足りなさがいちばん小さい所） */
    function brkAt(d, k, s, len, bl, bw, mid) {   // mid＝同じくらいなら、帯のまん中に近い所（遅番）
      var nd2 = need[d][k] || [], cv2 = cov[d][k] || [], e0 = s + len, lo = s + Math.floor((len - bl) * 0.35), hi = s + Math.ceil((len - bl) * 0.65), bb = Math.max(lo, s + 1), bv = Infinity;
      if (bw) { lo = bw[0]; hi = bw[1]; bb = lo; }
      for (var q = Math.max(lo, s + 1); q <= Math.min(hi, e0 - bl - 1); q++) {
        var v = 0; for (var r = q; r < q + bl; r++) v += (nd2[r - t0] || 0) - (cv2[r - t0] || 0);
        if (mid) v += Math.abs(2 * q + bl - 2 * s - len) * 1e-3;
        if (v < bv) { bv = v; bb = q; }
      }
      return bb;
    }
    function addCov(d, bar, t, dk) {
      for (var tt = bar.s; tt < bar.e; tt++) if (onAt(bar, tt) && tt >= t0 && tt < t1) { if (t && cov[d][t]) cov[d][t][tt - t0]++; if (dk && cov[d][BLANK + dk]) cov[d][BLANK + dk][tt - t0]++; }
    }
    // 遅番の帯: 自分の部門の持ち場（いちばん足りない所・型の部門は人の少ない所）で、閉店の後まで。休憩は帯のまん中あたり（部門の昼の休憩には合わせない）
    if (late) lateW.forEach(function (w, d) {
      if (!w) return;
      var p = smP[late[d]], dk = p.dept || 'reg', t = '', bs = -Infinity;
      if (patOn(ctx, dk)) t = patPost(p, dk, days[d]);
      else (p.jobs || []).forEach(function (tid) {
        if (tids.indexOf(tid) < 0 || tdP[tid] !== dk) return;
        var sc = 0; for (var i = w[0]; i < Math.min(w[1], t1); i++) { var nv = need[d][tid] ? need[d][tid][i - t0] || 0 : 0, x = nv - ((cov[d][tid] || [])[i - t0] || 0); sc += x > 0 ? 10 * x : x - (nv === 0 ? 0.25 : 0); }
        if (sc > bs + 1e-9) { bs = sc; t = tid; }
      });
      var bar = { id: lateId[d] || (idOf ? idOf(d, seq) : 'p' + d + '_' + seq), st: p.id, s: w[0], e: w[1], b: -1, bl: 0, segs: [{ s: w[0], e: w[1], t: t }], fix: false, marks: [{ s: w[0], e: w[1], k: MARK_LATE }], _late: true };
      if (!t) bar.d = dk;
      seq++;
      var bl = brkSlots(w[1] - w[0], P); if (bl) { bar.b = brkAt(d, t || BLANK + dk, w[0], w[1] - w[0], bl, null, true); bar.bl = bl; }
      days[d].push(bar); addCov(d, bar, t, dk);
      if (used[p.id]) { used[p.id][d] = true; left[p.id].days = Math.max(0, left[p.id].days - 1); left[p.id].work = Math.max(0, left[p.id].work - workOf(bar)); }
    });
    for (var guard = 0; guard < 400; guard++) {
      // いちばん余裕の少ない人（入れる日の数 − 残りの日数）
      var pick = null, slack = Infinity;
      staff.forEach(function (p, idx) {
        var L = left[p.id]; if (!L.days || !L.work) return;
        var o = options(p); if (!o) return;
        var s = o - L.days;
        if (s < slack || (s === slack && pick && L.days > left[pick.id].days)) { slack = s; pick = p; }
      });
      if (!pick) break;
      var best = null;
      for (var dd = 0; dd < 7; dd++) {
        var win0 = windows(pick, dd); if (!win0) continue;
        // 置く物: できる持ち場と、部門の合計で必要を決めている部門（持ち場は空欄の帯）。幅はその持ち場の部門の時間
        // 型の部門（生鮮・日配・グロ）は持ち場ごとに置かず、部門の合計（'@' + 部門）で置く（持ち場は帯の始めから終わりまで1つ）
        var cands = (pick.jobs || []).filter(function (tid) { return tids.indexOf(tid) >= 0 && (!dOnly || tdP[tid] === dOnly) && !patOn(ctx, tdP[tid]); });
        deptsOf(pick, tdP).forEach(function (k) { if (blank[dd][BLANK + k] && (!dOnly || k === dOnly)) cands.push(BLANK + k); });
        cands.forEach(function (tid) {
          var dk0 = tid.charAt(0) === BLANK ? tid.slice(1) : tdP[tid], pk = patOn(ctx, dk0), fx = patFixed(ctx, dk0);
          var sp = deptSpan(dmP[dk0], st), win;
          // そろって始まる部門: 部門の始まりの時刻に全員（入れる時間がそれより遅い人だけ、入れる時間の始まり）。帰りは契約の長さ。入れる時間の外には置かない
          if (pk) win = [Math.max(patStart(ctx, dk0), win0[0]), Math.min(sp[1], win0[1])];
          else win = [Math.max(win0[0], sp[0]), Math.min(win0[1], sp[1])];
          if (win[1] - win[0] < 1) return;
          var len = lenFor(pick, win); if (!len) return;
          var nd = need[dd][tid], cv = cov[dd][tid];
          var pos = [0], neg = [0];
          for (var i = 0; i < n; i++) { var x = (nd[i] || 0) - (cv[i] || 0); pos.push(pos[i] + Math.max(0, x)); neg.push(neg[i] + Math.min(0, x) - ((nd[i] || 0) === 0 ? 0.25 : 0)); }
          var starts = [];
          if (pk || fx) starts.push(win[0]);   // 決まった時間の部門は、入れる時間の始まりから契約の長さ（動かさない）
          else for (var s0 = win[0]; s0 + len <= win[1]; s0++) starts.push(s0);
          starts.forEach(function (s) {
            var a = s - t0, z = s + len - t0;
            var score = 10 * (pos[z] - pos[a]) + (neg[z] - neg[a]);
            if (!best || score > best.score + 1e-9) best = { score: score, d: dd, s: s, len: len, t: tid };
          });
        });
      }
      if (!best) { left[pick.id].days = 0; continue; }
      var isB = best.t.charAt(0) === BLANK, bdk = isB ? best.t.slice(1) : tdP[best.t];
      var post = isB && patOn(ctx, bdk) ? patPost(pick, bdk, days[best.d]) : '';   // 型の部門: その人のできる持ち場のうち、その日まだ人の少ない物を1つ（始めから終わりまで）
      var mb = must[pick.id] ? must[pick.id][best.d] : null;
      var bar = { id: mb ? monDone(mb.id) : idOf ? idOf(best.d, seq) : 'p' + best.d + '_' + seq, st: pick.id, s: best.s, e: best.s + best.len, b: -1, bl: 0, segs: [{ s: best.s, e: best.s + best.len, t: isB ? post : best.t }], fix: false };
      if (isB && !post) bar.d = bdk;   // 持ち場は空欄（出勤の時間だけ）・部門だけを持つ
      seq++;
      var bl = brkSlots(best.len, P);
      // 休憩は帯のまん中あたり。部門の休憩の時間（12:00〜14:00 など）に入るなら、その中で
      if (bl) { bar.b = brkAt(best.d, best.t, best.s, best.len, bl, brkWin({ s: best.s, e: best.s + best.len }, bl, dmP[bdk])); bar.bl = bl; }
      days[best.d].push(bar);
      addCov(best.d, bar, isB ? post : best.t, bdk);
      used[pick.id][best.d] = true;
      left[pick.id].days--; left[pick.id].work -= workOf(bar);
    }
    // 決めた出勤日に置けなかった人（できる作業が無い など）は、前の帯のまま残す
    Object.keys(must).forEach(function (id) { Object.keys(must[id]).forEach(function (d) { if (used[id] && used[id][d]) return; var c = clone(must[id][d]); c._keep = true; days[d].push(c); }); });
    var free = function (b) { return !b.fix && !b._keep; };
    for (var d2 = 0; d2 < 7; d2++) {
      spreadBreaks(days[d2], ctx, need[d2]);   // 休憩を人ごとにずらす（同じ時間に休む人を重ねない）
      patHelp(days[d2], ctx, d2, free);        // そろって始まる部門: 作る量が下がった後、抜けても足りる人は「手伝い」（休憩の後に決める）
      assignNos(days[d2], ctx, free);          // レジの台の番号
      assignLeads(days[d2], ctx, free);        // 責任者
      days[d2].forEach(function (b) { delete b._keep; delete b._late; });
    }
    days.forEach(function (bars) { bars.sort(function (x, y) { return x.s - y.s || (x.st < y.st ? -1 : 1); }); });
    return days;
  }
  /**
   * レジの台の番号を割り当てる（1日の帯）。isFree(帯) が真の帯の番号は付け直す・ほかの帯は番号を変えない（無い・台に無い番号の時だけ空ける）。
   * 付け方: 始まりの早い順に、同じ人の直前の番号 → いまの番号 → 空いている若い番号。台が足りなければ番号なし。休憩の間も台は空けない（戻る台）。
   */
  function assignNos(bars, ctx, isFree) {
    (ctx.tasks || []).forEach(function (task) {
      var sts = stationsOf(task, ctx.store); if (!sts) return;
      var occ = {}, items = [];
      sts.forEach(function (n) { occ[n] = []; });
      function busy(n, s, e) { return occ[n].some(function (r) { return r[0] < e && s < r[1]; }); }
      (bars || []).forEach(function (b) { b.segs.forEach(function (g) { if (g.t === task.id) items.push({ b: b, g: g, free: !!isFree(b) }); }); });
      items.forEach(function (x) { if (!x.free && x.g.no && occ[x.g.no] && !busy(x.g.no, x.g.s, x.g.e)) occ[x.g.no].push([x.g.s, x.g.e]); else if (!x.free) x.keepNone = true; });
      var prev = {};   // 人 → [終わり, 番号]
      items.filter(function (x) { return !x.free && !x.keepNone && x.g.no; }).forEach(function (x) { var p = prev[x.b.st]; if (!p || x.g.e > p[0]) prev[x.b.st] = [x.g.e, x.g.no]; });
      items.filter(function (x) { return x.free; }).sort(function (a, b) { return a.g.s - b.g.s || (a.b.st < b.b.st ? -1 : 1); }).forEach(function (x) {
        var g = x.g, want = [], p = prev[x.b.st];
        if (p && p[0] === g.s) want.push(p[1]);
        if (g.no) want.push(g.no);
        var pick = null;
        want.concat(sts).some(function (n) { if (occ[n] && !busy(n, g.s, g.e)) { pick = n; return true; } return false; });
        if (pick) { g.no = pick; occ[pick].push([g.s, g.e]); prev[x.b.st] = [g.e, pick]; } else delete g.no;
      });
      items.forEach(function (x) { if (x.keepNone && x.g.no && !(occ[x.g.no])) delete x.g.no; });
    });
    (bars || []).forEach(function (b) { if (isFree(b)) mergeSegs(b); });
    return bars;
  }
  /** 隣り合う同じ持ち場・同じ番号の塗り分けを1つに */
  function mergeSegs(b) { b.segs = segsFrom(b.s, slotTasks(b)); return b; }
  /**
   * 責任者（役目 lead）を付ける（1日の帯）。部門の lead が真の部門だけ。isFree(帯) が真の帯の責任者は付け直す・ほかは残す。
   * 営業時間の中で、その部門の持ち場に人がいて責任者がいない時間を、責任者ができる人（staff.marks に lead）の中から、その部門に続けて長くいる人に付ける。
   */
  function assignLeads(bars, ctx, isFree) {
    var org = ctx.org; if (!org) return bars;
    var st = ctx.store, td = taskDept(ctx.tasks), sm = staffMap(ctx.staff);
    (bars || []).forEach(function (b) { if (isFree(b) && b.marks) { b.marks = b.marks.filter(function (m) { return m.k !== MARK_LEAD; }); clipMarks(b); } });
    org.depts.forEach(function (dp) {
      if (dp.off || !dp.lead) return;
      function inD(b, t) { return slotDept(b, t, barDept(b, sm[b.st], td), td) === dp.id; }
      function covered(t) { return (bars || []).some(function (b) { return inD(b, t) && marksAt(b, t).indexOf(MARK_LEAD) >= 0; }); }
      for (var sp = deptSpan(dp, st), t = sp[0]; t < sp[1]; t++) {
        if (!(bars || []).some(function (b) { return inD(b, t); }) || covered(t)) continue;
        var best = null, bu = t;
        (bars || []).forEach(function (b) {
          var p = sm[b.st]; if (!isFree(b) || !p || (p.marks || []).indexOf(MARK_LEAD) < 0 || !inD(b, t)) return;
          var u = t; while (u < sp[1] && inD(b, u)) u++;
          if (u > bu) { bu = u; best = b; }
        });
        if (!best) continue;
        best.marks = (best.marks || []).concat([{ s: t, e: bu, k: MARK_LEAD }]); clipMarks(best);
        t = bu - 1;
      }
    });
    return bars;
  }
  /**
   * 1日の提案の帯の休憩を、人ごとにずらす。手で直した帯（fix）の休憩は動かさない。
   * 選ぶ順: 部門の人が全員休憩になる時間を作らない（2人以上いる時間）→ 部門の休憩の時間（12:00〜14:00 など）の中 → 休憩の所が足りなくならない所
   *   → 同じ部門で同じ時間に休む人が少ない所 → 帯のまん中に近い所。
   * 置ける所は、帯の 25〜75% の間と、部門の休憩の時間（出てから1時間・帰る1時間前は空ける）。nd: needDay(ctx, d).by
   */
  function spreadBreaks(bars, ctx, nd) {
    var R = dayRange(ctx), t0 = R.t0, n = R.n, cov = coverDay(bars, ctx), dm = deptMap(ctx.org), td = taskDept(ctx.tasks), sm = staffMap(ctx.staff);
    var inn = {}, off = {};   // 部門ごと: 帯の中にいる人の数・休憩の人の数（15 分ごと）
    function arr(o, k) { if (!has(o, k)) { var a = []; for (var i = 0; i < n; i++) a.push(0); o[k] = a; } return o[k]; }
    function dOf(b) { return barDept(b, sm[b.st], td); }
    function put(b, q, sgn) {
      var dk = dOf(b);
      for (var t = q; t < q + b.bl; t++) {
        if (t < t0 || t >= t0 + n) continue;
        var k = taskAt(b, t), z = k ? td[k] : dk;
        if (k) arr(cov, k)[t - t0] -= sgn;
        if (z) arr(cov, BLANK + z)[t - t0] -= sgn;
        arr(off, dk)[t - t0] += sgn;
      }
    }
    (bars || []).forEach(function (b) {
      var dk = dOf(b);
      for (var t = Math.max(b.s, t0); t < Math.min(b.e, t0 + n); t++) { arr(inn, dk)[t - t0]++; if (b.bl && t >= b.b && t < b.b + b.bl) arr(off, dk)[t - t0]++; }
    });
    for (var pass = 0; pass < 2; pass++) {
      (bars || []).forEach(function (b) {
        if (b.fix || b._keep || b._late || !b.bl) return;   // 遅番の休憩は、置いたときのまま（昼の休憩の時間に寄せない）
        var room = b.e - b.s - b.bl, lo = Math.max(b.s + 1, b.s + Math.floor(room * 0.25)), hi = Math.min(b.e - 1 - b.bl, b.s + Math.ceil(room * 0.75)), mid = b.s + room / 2;
        var dk = dOf(b), w = brkWin(b, b.bl, dm[dk]);
        if (w) { lo = Math.min(lo, w[0]); hi = Math.max(hi, w[1]); }
        if (hi < lo) return;
        put(b, b.b, -1);   // いまの休憩を外して（この人が入っている形で）比べる
        var best = b.b, bs = null, ia = arr(inn, dk), oa = arr(off, dk);
        for (var q = lo; q <= hi; q++) {
          var gone = 0, out = w && (q < w[0] || q > w[1]) ? 1 : 0, short = 0, same = 0;
          for (var t = q; t < q + b.bl; t++) {
            if (t < t0 || t >= t0 + n) continue;
            var i = t - t0, k = taskAt(b, t);
            if (ia[i] >= 2 && oa[i] + 1 >= ia[i]) gone++;
            same += oa[i];
            if (k) { var need = nd && nd[k] ? (nd[k][i] || 0) : 0; short += Math.max(0, need - (arr(cov, k)[i] - 1)); }
            var zk = BLANK + (k ? td[k] : dk), zn = nd && nd[zk] ? (nd[zk][i] || 0) : 0;   // 部門の合計で決めた必要
            if (zn) short += Math.max(0, zn - (arr(cov, zk)[i] - 1));
          }
          var sc = [gone, out, short, same, Math.abs(q - mid)];
          if (!bs || less(sc, bs)) { bs = sc; best = q; }
        }
        b.b = best; put(b, b.b, 1);
      });
    }
    return bars;
  }
  function less(a, b) { for (var i = 0; i < a.length; i++) { if (a[i] < b[i]) return true; if (a[i] > b[i]) return false; } return false; }
  /**
   * 部門の休憩の時間に、この帯の休憩（bl）が入る始まりの幅 [lo, hi]。出てから1時間・帰る1時間前は空ける。入らなければ null。
   * 例: 12:00〜14:00・休憩 60 分・帯 8:00〜17:00 → 12:00〜13:00 に始まる
   */
  function brkWin(b, bl, dp) {
    if (!dp || !dp.brk || !bl) return null;
    var lo = Math.max(dp.brk[0], b.s + 4), hi = Math.min(dp.brk[1] - bl, b.e - 4 - bl);
    return hi >= lo ? [lo, hi] : null;
  }
  /**
   * 部門の人が全員休憩の時間（その部門の帯の中に2人以上いて、全員が休憩）: [{ dept, name, ranges: [[s, e]] }]。
   * 1人しかいない時間は、休めば必ず空くので数えない
   */
  function goneGaps(bars, ctx) {
    var org = ctx.org, out = []; if (!org) return out;
    var td = taskDept(ctx.tasks), sm = staffMap(ctx.staff), by = {};
    (bars || []).forEach(function (b) { var k = barDept(b, sm[b.st], td); (by[k] = by[k] || []).push(b); });
    org.depts.forEach(function (dp) {
      var l = by[dp.id]; if (!l || l.length < 2) return;
      var ranges = [], cur = null, s = 96, e = 0;
      l.forEach(function (b) { s = Math.min(s, b.s); e = Math.max(e, b.e); });
      for (var t = s; t < e; t++) {
        var inn = 0, on = 0;
        l.forEach(function (b) { if (t >= b.s && t < b.e) { inn++; if (onAt(b, t)) on++; } });
        if (inn >= 2 && !on) { if (cur && cur[1] === t) cur[1] = t + 1; else { cur = [t, t + 1]; ranges.push(cur); } }
      }
      if (ranges.length) out.push({ dept: dp.id, name: dp.name, ranges: ranges });
    });
    return out;
  }

  // ================================================================ 窓口で確かめる（形だけ。決まりの見張りは warnings）
  /** 1日の帯を確かめて、知っている欄だけの写しにする。ctx: { store, staff, tasks, P, org? }。台の番号は持ち場の台にある番号だけ・役目は店の役目だけ */
  function checkBars(bars, ctx) {
    var st = ctx.store, P = ctx.P, map = staffMap(ctx.staff), tm = taskMap(ctx.tasks), mg = num(P.margin, 4);
    var mk = {}; ((ctx.org && ctx.org.marks) || DEFAULT_ORG.marks).forEach(function (m) { mk[m.id] = true; });
    var dm = deptMap(ctx.org || DEFAULT_ORG), R = dayRange(ctx);
    var lo = Math.max(0, Math.min(st.open - mg, R.t0)), hi = Math.min(96, Math.max(st.close + mg, R.t0 + R.n));   // 営業時間の前後1時間と、部門の時間
    if (!Array.isArray(bars)) return { ok: false, msg: '帯の形が違います' };
    if (bars.length > 150) return { ok: false, msg: '帯が多すぎます（1日 150 まで）' };
    var out = [], seen = {};
    for (var i = 0; i < bars.length; i++) {
      var b = bars[i];
      if (!b || typeof b !== 'object' || Array.isArray(b)) return { ok: false, msg: '帯の形が違います' };
      if (typeof b.id !== 'string' || !ID_RE.test(b.id) || has(seen, b.id)) return { ok: false, msg: '帯の番号が違います' };
      seen[b.id] = true;
      var gst = null;   // 本部応援（名簿に無い・その日だけ）: st＝g_…・g＝{ n: 名前, d: 部門, c: 本部の区分（任意・0.4.1）}
      if (b.g !== undefined && b.g !== null) {
        var gn = b.g && typeof b.g === 'object' ? cleanText(b.g.n, 20) : null;
        if (typeof b.st !== 'string' || !GUEST_RE.test(b.st) || has(map, b.st) || !gn || typeof b.g.d !== 'string' || !has(dm, b.g.d)) return { ok: false, msg: '本部応援の形が違います（名前は 1〜20 字・店の部門）' };
        if (b.g.c !== undefined && b.g.c !== null && b.g.c !== '' && (typeof b.g.c !== 'string' || !HQCLS_RE.test(b.g.c))) return { ok: false, msg: '本部応援の区分が違います' };
        gst = { n: gn, d: b.g.d };
        if (b.g.c) gst.c = b.g.c;
      } else if (typeof b.st !== 'string' || !has(map, b.st)) return { ok: false, msg: 'この店の人ではありません' };
      if (![b.s, b.e, b.b, b.bl].every(isInt)) return { ok: false, msg: '時刻の形が違います' };
      if (b.s < lo || b.e > hi || b.e - b.s < 1) return { ok: false, msg: '時刻が営業時間（前後1時間まで）と部門の時間の外です' };
      if (b.bl < 0 || b.bl > 8) return { ok: false, msg: '休憩の形が違います' };
      if (b.bl && !(b.b >= b.s + 1 && b.b + b.bl <= b.e - 1)) return { ok: false, msg: '休憩が帯の中にありません' };
      if (!b.bl && b.b !== -1) return { ok: false, msg: '休憩の形が違います' };
      if (!Array.isArray(b.segs) || !b.segs.length || b.segs.length > 48) return { ok: false, msg: '作業の塗り分けの形が違います' };
      var at = b.s, segs = [];
      for (var j = 0; j < b.segs.length; j++) {
        var g = b.segs[j];
        if (!g || typeof g !== 'object' || !isInt(g.s) || !isInt(g.e) || g.s !== at || g.e <= g.s || typeof g.t !== 'string' || (g.t !== '' && !has(tm, g.t))) return { ok: false, msg: '持ち場の塗り分けの形が違います' };
        var sg = { s: g.s, e: g.e, t: g.t };
        if (g.no !== undefined && g.no !== null && g.no !== '' && g.t !== '') {
          var sts = stationsOf(tm[g.t], st);
          if (!sts || typeof g.no !== 'string' || sts.indexOf(g.no) < 0) return { ok: false, msg: '台の番号が違います（' + tm[g.t].name + '）' };
          sg.no = g.no;
        }
        if (g.h === 1 || g.h === true) sg.h = 1;   // 手伝い（作る持ち場から移った所・数えない）
        segs.push(sg); at = g.e;
      }
      if (at !== b.e) return { ok: false, msg: '持ち場の塗り分けの形が違います' };
      if (b.fix !== undefined && typeof b.fix !== 'boolean') return { ok: false, msg: '帯の形が違います' };
      var nb = { id: b.id, st: b.st, s: b.s, e: b.e, b: b.b, bl: b.bl, segs: segs, fix: !!b.fix };
      if (gst) nb.g = gst;
      if (b.d !== undefined && b.d !== null) { if (typeof b.d !== 'string' || !has(dm, b.d)) return { ok: false, msg: '帯の部門が違います' }; nb.d = b.d; }   // 持ち場が空欄の帯の部門
      if (b.marks !== undefined && b.marks !== null) {
        if (!Array.isArray(b.marks) || b.marks.length > 20) return { ok: false, msg: '役目の形が違います' };
        var ms = [];
        for (var q2 = 0; q2 < b.marks.length; q2++) {
          var m = b.marks[q2];
          if (!m || typeof m !== 'object' || !isInt(m.s) || !isInt(m.e) || m.s < b.s || m.e > b.e || m.e <= m.s || typeof m.k !== 'string' || !has(mk, m.k)) return { ok: false, msg: '役目の形が違います' };
          ms.push({ s: m.s, e: m.e, k: m.k });
        }
        if (ms.length) { nb.marks = ms; clipMarks(nb); }
      }
      out.push(nb);
    }
    var byP = {};
    out.forEach(function (b) { (byP[b.st] = byP[b.st] || []).push(b); });
    for (var k in byP) {
      if (!has(byP, k)) continue;
      var l = byP[k].slice().sort(function (x, y) { return x.s - y.s; });
      for (var q = 1; q < l.length; q++) if (l[q].s < l[q - 1].e) return { ok: false, msg: '同じ人の帯が重なっています' };
    }
    return { ok: true, bars: out };
  }

  // ================================================================ マスターを確かめる（窓口と画面で同じ）
  function cleanText(v, max) {
    var s = String(v === null || v === undefined ? '' : v).normalize('NFKC').replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim();
    return s.length > max ? null : s;
  }
  function okHours(v, lo, hi) { return typeof v === 'number' && isFinite(v) && v >= lo && v <= hi && Math.abs(v * 4 - Math.round(v * 4)) < 1e-9; }
  /** 部門の番号の一覧 → { 番号: true }（無ければ null＝確かめない） */
  function idSet(list) { if (!list) return null; var m = {}; list.forEach(function (v) { m[v] = true; }); return m; }
  // ================================================================ 店の形（0.4.3・PO 2026-12-21: POS の見込みを店長・チーフが確かめる）
  // 見込み＝週の束（HQ が毎週日曜に作る・直近8週の会計から）の店の形: { open, close, reg（登録の台）, fsUnits（フルセルフの台）, sc（サービスカウンター [始め, 終わり] か null） }
  // 確かめた印＝店の決まり（マスター「店」）の ok: { at, by（役割）, pos（そのときの見込み） }。書くのは窓口の confirmShape だけ
  var SHAPE_TOL = 1;      // 営業時間: 15 分までの差は同じと見る（最後の会計は閉店の少し後になることがある）
  var SHAPE_TOL_SC = 4;   // サービスカウンターの時間: 1 時間までの差は同じと見る（会計の無い時間も開けている）
  /** 束の店の形 → 比べる形（形か範囲が違えば null）。sc: 束の { s, e }・画面と控えの [始め, 終わり]・無ければ null */
  function shapeOf(st, sc) {
    if (!st || typeof st !== 'object' || !isInt(st.open) || !isInt(st.close) || st.open < 0 || st.close > 96 || st.close - st.open < 8) return null;
    if (!isInt(st.reg) || st.reg < 0 || st.reg > 40 || !isInt(st.fsUnits) || st.fsUnits < 0 || st.fsUnits > 40) return null;
    var c = null;
    if (sc !== null && sc !== undefined) {
      c = Array.isArray(sc) ? [sc[0], sc[1]] : [sc.s, sc.e];
      if (!isInt(c[0]) || !isInt(c[1]) || c[0] < 0 || c[1] > 96 || c[1] <= c[0]) return null;
    }
    return { open: st.open, close: st.close, reg: st.reg, fsUnits: st.fsUnits, sc: c };
  }
  /** 2つの店の形の違い（hours・reg・fsUnits・sc の一覧） */
  function shapeDiff(a, b) {
    var out = [];
    if (Math.abs(a.open - b.open) > SHAPE_TOL || Math.abs(a.close - b.close) > SHAPE_TOL) out.push('hours');
    if (a.reg !== b.reg) out.push('reg');
    if (a.fsUnits !== b.fsUnits) out.push('fsUnits');
    if (!a.sc !== !b.sc || (a.sc && b.sc && (Math.abs(a.sc[0] - b.sc[0]) > SHAPE_TOL_SC || Math.abs(a.sc[1] - b.sc[1]) > SHAPE_TOL_SC))) out.push('sc');
    return out;
  }
  /** 必要な人数の表でサービスカウンターを開けている時間 [いちばん早い始め, いちばん遅い終わり]（行が無ければ null） */
  function scOfRules(rules) {
    var s = null, e = null;
    (rules || []).forEach(function (r) {
      if (r.task !== 'sc' || !(r.n > 0) || !(r.days || []).some(Boolean)) return;
      s = s === null ? r.s : Math.min(s, r.s); e = e === null ? r.e : Math.max(e, r.e);
    });
    return s === null ? null : [s, e];
  }
  /**
   * 店の形の状態。st＝マスター「店」・rules＝必要な人数・sh＝POS の見込み（shapeOf の戻り）。
   * 返す: { state: 'none'（見込みなし）| 'wait'（まだ）| 'ok'（確かめた）| 'changed'（確かめた後に見込みが変わった）, diff（いまの設定と違う所）, moved（確かめたときの見込みから変わった所）, ok }
   */
  function shapeState(st, rules, sh) {
    var ok = (st && st.ok) || null;
    if (!sh) return { state: ok ? 'ok' : 'none', diff: [], moved: [], ok: ok };
    var diff = shapeDiff({ open: st.open, close: st.close, reg: st.reg, fsUnits: st.fsUnits, sc: scOfRules(rules) }, sh);
    // 変わった先が、いまの設定ともう同じなら知らせない（店が先に直している）。登録の台が設定より 1 台少ないだけのときも知らせない（めったに開けない台は、週で見えたり見えなかったりする）
    var moved = ok ? shapeDiff(ok.pos, sh).filter(function (k) { return diff.indexOf(k) >= 0 && !(k === 'reg' && sh.reg === st.reg - 1); }) : [];
    return { state: !ok ? 'wait' : moved.length ? 'changed' : 'ok', diff: diff, moved: moved, ok: ok };
  }
  /** 確かめた印の形を確かめる（違えば null） */
  function shapeOkOf(x) {
    if (!x || typeof x !== 'object' || typeof x.at !== 'string' || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(x.at) || typeof x.by !== 'string' || !/^[a-z]{1,10}$/.test(x.by) || !x.pos) return null;
    var p = shapeOf(x.pos, x.pos.sc);
    return p ? { at: x.at, by: x.by, pos: p } : null;
  }

  /**
   * kind: org・store・tasks・staff・rules・params・wages。返す: { ok, msg, data（知っている欄だけの写し）}
   * ref: { tasks, depts（部門の番号の一覧）, marks（役目の番号の一覧）, prevIds（前の持ち場・人の番号）, prevDepts, prevMarks }
   */
  function checkMaster(kind, data, ref) {
    ref = ref || {};
    function bad(m) { return { ok: false, msg: m }; }
    var i, x, y;
    if (kind === 'org') {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return bad('部門と役目の形が違います');
      if (!Array.isArray(data.depts) || !data.depts.length || data.depts.length > 30) return bad('部門は 1〜30');
      var dOut = [], dIds = {}, dNames = {};
      for (i = 0; i < data.depts.length; i++) {
        x = data.depts[i];
        if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !ID_RE.test(x.id) || has(dIds, x.id)) return bad('部門の番号が違います');
        var dn = cleanText(x.name, 12); if (!dn) return bad('部門の名前は 1〜12 字');
        if (has(dNames, dn)) return bad('同じ名前の部門が2つあります（' + dn + '）');
        var sh = x.short === undefined || x.short === null ? '' : cleanText(x.short, 6); if (sh === null) return bad('部門の略は 6 字まで');
        if (typeof x.color !== 'string' || !has(DEPT_COLORS, x.color)) return bad('部門の色が違います（' + dn + '）');
        dIds[x.id] = true; dNames[dn] = true;
        // 部門の時間（表の幅・提案で帯を置く幅。null＝店の営業時間）と休憩を置く時間（null＝帯のまん中あたり）
        var fr = x.from === undefined ? null : x.from, to = x.to === undefined ? null : x.to, bw = x.brk === undefined ? null : x.brk;
        if ((fr !== null && (!isInt(fr) || fr < 0 || fr > 95)) || (to !== null && (!isInt(to) || to < 1 || to > 96)) || (fr !== null && to !== null && to - fr < 4)) return bad('部門の時間が違います（' + dn + '・1 時間より長く）');
        if (bw !== null && (!Array.isArray(bw) || bw.length !== 2 || !isInt(bw[0]) || !isInt(bw[1]) || bw[0] < 0 || bw[1] > 96 || bw[1] - bw[0] < 2)) return bad('休憩の時間が違います（' + dn + '・30 分より長く）');
        dOut.push({ id: x.id, name: dn, short: sh, color: x.color, off: !!x.off, lead: !!x.lead, from: fr, to: to, brk: bw ? [bw[0], bw[1]] : null });
      }
      if (ref.prevDepts) for (i = 0; i < ref.prevDepts.length; i++) if (!has(dIds, ref.prevDepts[i])) return bad('一度入れた部門は消せません（「使う」を外してください）');
      var mk = Array.isArray(data.marks) ? data.marks : [];
      if (mk.length > 10) return bad('役目は 10 まで');
      var mOut = [], mIds = {};
      for (i = 0; i < mk.length; i++) {
        x = mk[i];
        if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !ID_RE.test(x.id) || has(mIds, x.id)) return bad('役目の番号が違います');
        var mn = cleanText(x.name, 10); if (!mn) return bad('役目の名前は 1〜10 字');
        mIds[x.id] = true; mOut.push({ id: x.id, name: mn, off: !!x.off });
      }
      if (!has(mIds, MARK_LATE) && mOut.length < 10) { mIds[MARK_LATE] = true; mOut.push(clone(DEFAULT_ORG.marks.filter(function (m) { return m.id === MARK_LATE; })[0])); }   // 0.4.1 までの店・画面（遅番の役目が無い）
      if (ref.prevMarks) for (i = 0; i < ref.prevMarks.length; i++) if (!has(mIds, ref.prevMarks[i])) return bad('一度入れた役目は消せません（「使う」を外してください）');
      if (data.v !== undefined && data.v !== null && data.v !== ORG_V) return bad('部門と役目の形の版が違います');
      var oOut = { depts: dOut, marks: mOut }; if (data.v === ORG_V) oOut.v = ORG_V;
      return { ok: true, data: oOut };
    }
    if (kind === 'store') {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return bad('店の形が違います');
      if (!isInt(data.open) || !isInt(data.close) || data.open < 0 || data.close > 96 || data.close - data.open < 8) return bad('営業時間が違います（2時間以上・0:00〜24:00）');
      if (!isInt(data.reg) || data.reg < 0 || data.reg > 40) return bad('登録の台の数が違います（0〜40）');
      if (!isInt(data.fsUnits) || data.fsUnits < 0 || data.fsUnits > 40) return bad('フルセルフの台の数が違います（0〜40）');
      var posts = Array.isArray(data.posts) ? data.posts : [];
      if (posts.length > 10) return bad('持ち場は 10 まで');
      var po = []; for (i = 0; i < posts.length; i++) { x = cleanText(posts[i], 30); if (x === null) return bad('持ち場の名前は 30 字まで'); if (x) po.push(x); }
      var so = { open: data.open, close: data.close, reg: data.reg, fsUnits: data.fsUnits, posts: po };
      if (data.lateAfter !== undefined && data.lateAfter !== null) { if (!isInt(data.lateAfter) || data.lateAfter < 0 || data.lateAfter > 4) return bad('遅番の終わりが違います（閉店ちょうど〜60 分後・15 分きざみ）'); so.lateAfter = data.lateAfter; }
      var sok = shapeOkOf(data.ok); if (sok) so.ok = sok;   // 店の形を確かめた印（0.4.3・書くのは窓口の confirmShape だけ）
      return { ok: true, data: so };
    }
    if (kind === 'tasks') {
      if (!Array.isArray(data) || !data.length || data.length > 150) return bad('持ち場は 1〜150');
      var out = [], ids = {}, regN = 0, attN = 0, dset = idSet(ref.depts);
      for (i = 0; i < data.length; i++) {
        x = data[i];
        if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !ID_RE.test(x.id) || has(ids, x.id)) return bad('持ち場の番号が違います');
        ids[x.id] = true;
        var nm = cleanText(x.name, 20); if (!nm) return bad('持ち場の名前は 1〜20 字');
        if (COLORS.indexOf(x.color) < 0) return bad('持ち場の色が違います');
        if (KINDS.indexOf(x.kind) < 0) return bad('持ち場の種類が違います');
        var dp = x.dept === undefined || x.dept === null || x.dept === '' ? 'reg' : x.dept;   // 前の版の作業（部門なし）はレジの部門
        if (typeof dp !== 'string' || !ID_RE.test(dp) || (dset && !has(dset, dp))) return bad('持ち場の部門が違います（' + nm + '）');
        if (x.kind === 'reg') regN++; if (x.kind === 'att') attN++;
        var o = { id: x.id, name: nm, color: x.color, kind: x.kind, off: !!x.off, dept: dp };
        if (x.mode !== undefined && x.mode !== null) { if (x.mode !== 'stay' && x.mode !== 'share') return bad('持ち場の置き方が違います（常駐か兼務）'); if (x.mode === 'share' && (x.kind !== 'other' || dp !== 'reg')) return bad('兼務にできるのは、レジの部門の（レジ・見守りのほかの）持ち場だけ'); o.mode = x.mode; }
        if (x.nos !== undefined && x.nos !== null) {
          if (x.kind !== 'reg') return bad('台の番号はレジの持ち場だけ');
          if (!Array.isArray(x.nos) || !x.nos.length || x.nos.length > 40) return bad('台の番号は 1〜40 個');
          var nos = [], seenN = {};
          for (var j0 = 0; j0 < x.nos.length; j0++) {
            y = x.nos[j0];
            if (!y || typeof y !== 'object' || typeof y.n !== 'string' || !/^[0-9A-Za-z]{1,4}$/.test(y.n) || has(seenN, y.n)) return bad('台の番号が違います（英数字 1〜4 字・同じ番号を2つにしない）');
            var pv = y.pos === undefined || y.pos === null ? '' : String(y.pos);
            if (!/^[0-9]{0,6}$/.test(pv)) return bad('POS の台の番号は数字 6 けたまで');
            seenN[y.n] = true; nos.push({ n: y.n, pos: pv });
          }
          o.nos = nos;
        }
        out.push(o);
      }
      if (regN !== 1 || attN > 1) return bad('レジの持ち場は1つ・見守りは1つまで');
      if (ref.prevIds) for (var u = 0; u < ref.prevIds.length; u++) if (!has(ids, ref.prevIds[u])) return bad('一度入れた持ち場は消せません（「使う」を外してください）');
      return { ok: true, data: out };
    }
    if (kind === 'staff') {
      if (!Array.isArray(data) || data.length > 200) return bad('人は 200 人まで');
      var tm = taskMap(ref.tasks), outS = [], seen = {}, sdset = idSet(ref.depts), smset = idSet(ref.marks);
      for (i = 0; i < data.length; i++) {
        x = data[i];
        if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !ID_RE.test(x.id) || has(seen, x.id)) return bad('人の番号が違います');
        seen[x.id] = true;
        var name = cleanText(x.name, 30); if (!name) return bad('名前は 1〜30 字');
        if (CLS.indexOf(x.cls) < 0) return bad('区分が違います');
        if (!Array.isArray(x.jobs) || x.jobs.length > 150) return bad('できる持ち場の形が違います');
        var jobs = []; for (var j = 0; j < x.jobs.length; j++) { if (typeof x.jobs[j] !== 'string' || !has(tm, x.jobs[j])) return bad('できる持ち場に、店に無い持ち場があります'); if (jobs.indexOf(x.jobs[j]) < 0) jobs.push(x.jobs[j]); }
        var sd = x.dept === undefined || x.dept === null || x.dept === '' ? 'reg' : x.dept;
        if (typeof sd !== 'string' || !ID_RE.test(sd) || (sdset && !has(sdset, sd))) return bad('人の部門が違います（' + name + '）');
        var als = [];   // ほかにも出る部門（部門長が事務所にも出る など）。同じ人の帯は1本の並び＝2つの表で同じ時間に重ならない
        if (x.also !== undefined && x.also !== null) {
          if (!Array.isArray(x.also) || x.also.length > 10) return bad('ほかにも出る部門の形が違います');
          for (var j2 = 0; j2 < x.also.length; j2++) { var av2 = x.also[j2]; if (typeof av2 !== 'string' || !ID_RE.test(av2) || (sdset && !has(sdset, av2))) return bad('ほかにも出る部門に、店に無い部門があります（' + name + '）'); if (av2 !== sd && als.indexOf(av2) < 0) als.push(av2); }
        }
        var mks = [];
        if (x.marks !== undefined && x.marks !== null) {
          if (!Array.isArray(x.marks) || x.marks.length > 10) return bad('できる役目の形が違います');
          for (var j1 = 0; j1 < x.marks.length; j1++) { var mv = x.marks[j1]; if (typeof mv !== 'string' || !ID_RE.test(mv) || (smset && !has(smset, mv))) return bad('できる役目に、店に無い役目があります'); if (mks.indexOf(mv) < 0) mks.push(mv); }
        }
        if (!Array.isArray(x.avail) || x.avail.length !== 7) return bad('入れる曜日と時間の形が違います');
        var av = [];
        for (var d = 0; d < 7; d++) { y = x.avail[d]; if (y === null) { av.push(null); continue; } if (!Array.isArray(y) || y.length !== 2 || !isInt(y[0]) || !isInt(y[1]) || y[0] < 0 || y[1] > 96 || y[1] <= y[0]) return bad('入れる時間が違います（' + DAYS[d] + '）'); av.push([y[0], y[1]]); }
        var c = null;
        if (x.contract !== null && x.contract !== undefined) {
          y = x.contract;
          if (typeof y !== 'object' || !okHours(y.day, 0.5, 12) || !okHours(y.week, 0, 60) || !isInt(y.days) || y.days < 0 || y.days > 7) return bad('契約の形が違います（1日 0.5〜12 時間・週 0〜60 時間・0〜7 日・15分きざみ）');
          c = { day: y.day, week: y.week, days: y.days };
        }
        var wm = null;
        if (x.weekMax !== null && x.weekMax !== undefined) { if (!okHours(x.weekMax, 0, 60)) return bad('週の上限が違います（0〜60 時間）'); wm = x.weekMax; }
        outS.push({ id: x.id, name: name, cls: x.cls, jobs: jobs, avail: av, contract: c, weekMax: wm, off: !!x.off, dept: sd, also: als, marks: mks });
      }
      if (ref.prevIds) for (var q = 0; q < ref.prevIds.length; q++) if (!has(seen, ref.prevIds[q])) return bad('一度入れた人は消せません（「やめた」にしてください）');
      return { ok: true, data: outS };
    }
    if (kind === 'rules') {
      if (!Array.isArray(data) || data.length > 600) return bad('必要な人数の行は 600 まで');
      var tm2 = taskMap(ref.tasks), outR = [], rid = {};
      for (i = 0; i < data.length; i++) {
        x = data[i];
        if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !ID_RE.test(x.id) || has(rid, x.id)) return bad('行の番号が違います');
        rid[x.id] = true;
        // 持ち場か、部門の合計（'@' + 部門＝持ち場を決めない部門の必要な人数）
        var isDeptRow = typeof x.task === 'string' && x.task.charAt(0) === BLANK && ID_RE.test(x.task.slice(1)) && (!ref.depts || ref.depts.indexOf(x.task.slice(1)) >= 0);
        if (typeof x.task !== 'string' || !(has(tm2, x.task) || isDeptRow)) return bad('店に無い持ち場です');
        if (!Array.isArray(x.days) || x.days.length !== 7) return bad('曜日の形が違います');
        if (!isInt(x.s) || !isInt(x.e) || x.s < 0 || x.e > 96 || x.e <= x.s) return bad('時間帯が違います');
        if (!isInt(x.n) || x.n < 0 || x.n > 20) return bad('人数は 0〜20');
        outR.push({ id: x.id, task: x.task, days: x.days.map(function (v) { return !!v; }), s: x.s, e: x.e, n: x.n });
      }
      return { ok: true, data: outR };
    }
    if (kind === 'params') {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return bad('決まりの形が違います');
      var p = {};
      if (!data.target || !(data.target.share >= 0.5 && data.target.share <= 0.99) || !isInt(data.target.sec) || data.target.sec < 30 || data.target.sec > 600) return bad('待ちの目安が違います（5〜99%・30〜600 秒）');
      p.target = { share: Math.round(data.target.share * 100) / 100, sec: data.target.sec };
      if (!okHours(data.dayMax, 1, 14)) return bad('1日の上限が違います（1〜14 時間）'); p.dayMax = data.dayMax;
      if (!okHours(data.minLen, 0.5, 8)) return bad('1回の最短が違います（0.5〜8 時間）'); p.minLen = data.minLen;
      if (!Array.isArray(data.brk) || data.brk.length > 3) return bad('休憩の決まりの形が違います');
      p.brk = [];
      for (i = 0; i < data.brk.length; i++) { y = data.brk[i]; if (!y || !okHours(y.over, 1, 12) || !isInt(y.min) || y.min < 15 || y.min > 120 || y.min % 15) return bad('休憩の決まりが違います（1〜12 時間を超えたら 15〜120 分・15分きざみ）'); p.brk.push({ over: y.over, min: y.min }); }
      if (!data.contract || typeof data.contract !== 'object') return bad('契約の既定の形が違います');
      p.contract = {};
      for (i = 0; i < CLS.length; i++) { y = clsVal(data.contract, CLS[i]); if (!y || !okHours(y.day, 0.5, 12) || !okHours(y.week, 0, 60) || !isInt(y.days) || y.days < 0 || y.days > 7) return bad('契約の既定が違います（' + CLS[i] + '）'); p.contract[CLS[i]] = { day: y.day, week: y.week, days: y.days }; }
      if (data.svc !== undefined && data.svc !== null) {   // 店ごとの会計の時間の式（無ければ既定の式）。1人目の秒＋1点の秒×点数、×速さ・ばらつき
        y = data.svc;
        var inR = function (v, lo, hi) { return typeof v === 'number' && isFinite(v) && v >= lo && v <= hi; };
        if (typeof y !== 'object' || Array.isArray(y) || !inR(y.base, 5, 600) || !inR(y.perItem, 0, 60) || !inR(y.slow, 0.3, 3) || !inR(y.cs2, 0, 4)) return bad('会計の時間の式が違います（1人目 5〜600 秒・1点 0〜60 秒・速さ 0.3〜3・ばらつき 0〜4）');
        var r4 = function (v) { return Math.round(v * 10000) / 10000; };
        p.svc = { base: r4(y.base), perItem: r4(y.perItem), slow: r4(y.slow), cs2: r4(y.cs2) };
      }
      if (data.regExtra !== undefined && data.regExtra !== null) {
        y = data.regExtra;
        if (typeof y !== 'object' || Array.isArray(y) || !isInt(y.add) || y.add < 0 || y.add > 3 || !isInt(y.from) || y.from < 1 || y.from > 10) return bad('レジの余分が違います（0〜3 人・必要が 1〜10 人以上の時間）');
        p.regExtra = { add: y.add, from: y.from };
      }
      return { ok: true, data: p };
    }
    if (kind === 'pat') {
      // 仕事の型（部門ごとの行・行の無い部門はたたき台）。id＝部門の番号（部門のチーフは自分の部門の行だけ直せる）
      if (!Array.isArray(data) || data.length > 30) return bad('仕事の型の行は 30 まで');
      var outP = [], pd = {};
      for (i = 0; i < data.length; i++) {
        x = data[i];
        if (!x || typeof x !== 'object' || typeof x.dept !== 'string' || !ID_RE.test(x.dept) || x.dept === 'reg' || has(pd, x.dept) || (ref.depts && ref.depts.indexOf(x.dept) < 0)) return bad('仕事の型の部門が違います');
        pd[x.dept] = true;
        if (!Array.isArray(x.parts) || x.parts.length < 1 || x.parts.length > 2) return bad('型は部門に 1〜2 つ');
        var parts = [], wsum = 0;
        for (var pj = 0; pj < x.parts.length; pj++) {
          y = x.parts[pj];
          if (!y || typeof y !== 'object' || !Array.isArray(y.p) || y.p.length !== 3) return bad('型の形が違います');
          var pn = cleanText(y.n, 8); if (pn === null) return bad('型の名前は 8 字まで');
          if (!y.p.every(function (v) { return isInt(v) && v >= 0 && v <= 100; }) || y.p[0] + y.p[1] + y.p[2] !== 100) return bad('3 つの時間の割合は合わせて 100%');
          if (!isInt(y.w) || y.w < 1 || y.w > 100) return bad('人時のうちの割合は 1〜100%');
          wsum += y.w; parts.push({ n: pn, p: y.p.slice(), w: y.w });
        }
        if (wsum !== 100) return bad('人時のうちの割合は合わせて 100%');
        // 置き方（mode）。前の形（0.2.5 の on・aft・close）は読んで置き方に替える（aft・close は捨てる）
        var md = x.mode === undefined ? (x.on === false ? (DEFAULT_MODE[x.dept] || 'wave') : 'together') : x.mode;
        if (MODES.indexOf(md) < 0) return bad('出勤の置き方が違います');
        var pst = x.st === undefined || x.st === null ? null : x.st;
        if (pst !== null && !(isInt(pst) && pst >= 0 && pst < 96)) return bad('部門の始まりの時刻が違います');
        outP.push({ id: x.dept, dept: x.dept, mode: md, parts: parts, st: pst, on: md === 'together', aft: 'cont', close: 'none' });   // on・aft・close＝0.2.5 へ戻したときに読める形（0.2.6 は読まない）
      }
      return { ok: true, data: outP };
    }
    if (kind === 'duty') {
      // ポジション（部門ごとの行・0.5.0）。id＝部門の番号（部門のチーフは自分の部門の行だけ直せる）
      if (!Array.isArray(data) || data.length > 30) return bad('ポジションの行は 30 まで');
      var outD = [], dd0 = {}, tm3 = taskMap(ref.tasks);
      for (i = 0; i < data.length; i++) {
        x = data[i];
        if (!x || typeof x !== 'object' || typeof x.dept !== 'string' || !ID_RE.test(x.dept) || x.dept === 'reg' || has(dd0, x.dept) || (ref.depts && ref.depts.indexOf(x.dept) < 0)) return bad('ポジションの部門が違います');
        dd0[x.dept] = true;
        if (!Array.isArray(x.pos) || x.pos.length < 1 || x.pos.length > DUTY_MAX) return bad('ポジションは部門に 1〜' + DUTY_MAX);
        var psO = [], pid0 = {}, cs0 = {}, ts0 = {};
        for (var dj = 0; dj < x.pos.length; dj++) {
          y = x.pos[dj];
          if (!y || typeof y !== 'object' || typeof y.id !== 'string' || !ID_RE.test(y.id) || y.id === DUTY_F || has(pid0, y.id)) return bad('ポジションの番号が違います');
          pid0[y.id] = true;
          var dn = cleanText(y.name, 12), dc = cleanText(y.c, 2);
          if (!dn) return bad('ポジションの名前は 1〜12 字');
          if (!dc || Array.from(dc).length !== 1 || dc.toUpperCase() === DUTY_F) return bad(dn + ': 表に出す字は1字（F は「全部の手伝い」の印）');
          if (has(cs0, dc)) return bad('同じ字「' + dc + '」のポジションが2つあります');
          cs0[dc] = true;
          if (!Array.isArray(y.ts) || !y.ts.length || y.ts.length > 20) return bad(dn + ': 作業を1つ以上選びます');
          for (var dk1 = 0; dk1 < y.ts.length; dk1++) {
            var tt0 = y.ts[dk1];
            if (typeof tt0 !== 'string' || !has(tm3, tt0)) return bad(dn + ': 店に無い作業があります');   // ほかの部門へ移した作業は、ここでは断らない（出すときに dutyOf が落とす）
            if (has(ts0, tt0)) return bad('作業「' + tm3[tt0].name + '」が2つのポジションに入っています');
            ts0[tt0] = true;
          }
          if (y.aid !== undefined && typeof y.aid !== 'boolean') return bad(dn + ': 「応援に任せる」の形が違います');
          psO.push(y.aid ? { id: y.id, name: dn, c: dc, ts: y.ts.slice(), aid: true } : { id: y.id, name: dn, c: dc, ts: y.ts.slice() });
        }
        if (x.ring !== undefined && x.ring !== null && (!Array.isArray(x.ring) || x.ring.length > 200)) return bad('担当の表の人の並びの形が違います');
        var rg0 = []; (x.ring || []).forEach(function (v) { if (typeof v === 'string' && ID_RE.test(v) && rg0.indexOf(v) < 0) rg0.push(v); });
        var hs0 = x.homes === undefined || x.homes === null ? {} : x.homes;
        if (typeof hs0 !== 'object' || Array.isArray(hs0)) return bad('担当の表の形が違います');
        var hms = Object.keys(hs0).sort(), hO = {};
        if (hms.some(function (m) { return !isMonth(m); })) return bad('担当の表の月が違います');
        hms = hms.slice(-DUTY_KEEP);   // 残すのは新しい 12 か月分（決めていない月は、いちばん近い前の月から送って出す）
        for (var dm1 = 0; dm1 < hms.length; dm1++) {
          y = hs0[hms[dm1]]; hO[hms[dm1]] = {};
          for (var dh = 0; dh < 2; dh++) {
            var hk = dh ? 'b' : 'a', hv = y && y[hk], hb = {}, seenP = {};
            if (!hv || typeof hv !== 'object' || Array.isArray(hv)) return bad('担当の表の形が違います');
            var hks = Object.keys(hv);
            for (var dq = 0; dq < hks.length; dq++) {
              if (!ID_RE.test(hks[dq]) || typeof hv[hks[dq]] !== 'string') return bad('担当の表の形が違います');
              if (!has(pid0, hv[hks[dq]])) continue;   // まとめて無くなったポジション
              if (has(seenP, hv[hks[dq]])) return bad('同じポジションの担当が2人います');
              seenP[hv[hks[dq]]] = true; hb[hks[dq]] = hv[hks[dq]];
            }
            hO[hms[dm1]][hk] = hb;
          }
        }
        outD.push({ id: x.dept, dept: x.dept, on: !!x.on, pos: psO, ring: rg0, homes: hO });
      }
      return { ok: true, data: outD };
    }
    if (kind === 'wages') {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return bad('時給の形が違います');
      var w = {};
      for (i = 0; i < CLS.length; i++) { y = clsVal(data, CLS[i]); if (!isInt(y) || y < 0 || y > 10000) return bad('時給が違います（' + CLS[i] + '・0〜10,000 円）'); w[CLS[i]] = y; }
      return { ok: true, data: w };
    }
    return bad('知らない種類です');
  }

  // ================================================================ 週
  /** "2026-12-21"（月曜）か */
  function isWeek(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var p = s.split('-'), dt = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    return dt.getUTCFullYear() === +p[0] && dt.getUTCMonth() === +p[1] - 1 && dt.getUTCDate() === +p[2] && dt.getUTCDay() === 1;
  }
  function addDays(week, k) { var p = week.split('-'), dt = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + k)); return dt.getUTCFullYear() + '-' + pad(dt.getUTCMonth() + 1) + '-' + pad(dt.getUTCDate()); }
  /** その日を含む週の月曜（日付は y, m(1〜12), d） */
  function mondayOf(y, m, d) { var dt = new Date(Date.UTC(y, m - 1, d)); var k = (dt.getUTCDay() + 6) % 7; return addDays(dt.getUTCFullYear() + '-' + pad(dt.getUTCMonth() + 1) + '-' + pad(dt.getUTCDate()), -k); }
  function dayLabel(week, d) { var s = addDays(week, d).split('-'); return (+s[1]) + '/' + (+s[2]) + '（' + DAYS[d] + '）'; }

  // ================================================================ 月（人×日の月の表・1人の月）。週の行（シフト）をそのまま読む＝週で塗った結果が月に出る
  /** "2026-12" か */
  function isMonth(s) { if (typeof s !== 'string' || !/^\d{4}-\d{2}$/.test(s)) return false; var y = +s.slice(0, 4), m = +s.slice(5, 7); return y >= 2000 && y <= 2100 && m >= 1 && m <= 12; }
  function addMonths(month, k) { var y = +month.slice(0, 4), m = +month.slice(5, 7) - 1 + k; return (y + Math.floor(m / 12)) + '-' + pad(((m % 12) + 12) % 12 + 1); }
  /** その日（"2026-12-03"）の月 */
  function monthOfDate(date) { return String(date).slice(0, 7); }
  /** その月の日の並び: [{ n: 日, date, week: その日の週の月曜, d: 0〜6（月〜日） }] */
  function monthDates(month) {
    var y = +month.slice(0, 4), m = +month.slice(5, 7), last = new Date(Date.UTC(y, m, 0)).getUTCDate(), out = [];
    for (var i = 1; i <= last; i++) out.push({ n: i, date: month + '-' + pad(i), week: mondayOf(y, m, i), d: (new Date(Date.UTC(y, m - 1, i)).getUTCDay() + 6) % 7 });
    return out;
  }
  /** その月の日が入る週（月曜）の並び（4〜6 週） */
  function monthWeeks(month) { var seen = {}, out = []; monthDates(month).forEach(function (x) { if (!seen[x.week]) { seen[x.week] = 1; out.push(x.week); } }); return out; }
  // ================================================================ 月の表（出勤・公休・有休。0.2.4）
  //   月の表の1行＝店×月×部門×人。中身＝{ 'YYYY-MM-DD': '出' | '◎' | '公休' | '有休' }。◎＝出勤（わけのメモつき・0.7.0）。
  //   空欄も出勤（0.7.0・PO 2027-01-01「出勤は○または空欄」）: 字は入れずに、帯（番号 mb…）だけを置く（BLANK_ON）。提案で動かしてよい。○（出）を押した日の帯は mp…＝動かさない。
  //   出＝その部門の帯が無ければ、持ち場が空欄の帯（出勤の帯）を置く。公休・有休・消す＝月の表から置いた帯（まだ持ち場を塗っていない物）だけを外す。
  //   手で置いた帯・持ち場を塗った帯には触らない（公休なのに帯がある日は kept に出す）。
  var PLAN_V = ['出', '◎', '公休', '有休'], BLANK_ON = '*';
  /** 出勤の字か（○＝出・◎） */
  function isWorkV(v) { return v === '出' || v === '◎'; }
  var PLAN_OFF = { '公休': true, '有休': true };
  function isPlanV(v) { return PLAN_V.indexOf(v) >= 0; }
  /** 月の表で出勤日を決めた帯か: mp＝置いただけ（持ち場も時刻もこれから）・mq＝ポジションか時刻が決まった（0.6.0） */
  function isMonBar(b) { return !!b && typeof b.id === 'string' && /^m[pq]/.test(b.id) && !b.g; }
  function monDone(id) { return /^mp/.test(id) ? 'mq' + id.slice(2) : /^mb/.test(id) ? 'mc' + id.slice(2) : id; }
  /** 月の表から置いた帯の全部（空欄の出勤 mb・mc も・0.7.0） */
  function isTableBar(b) { return !!b && typeof b.id === 'string' && /^m[pqbc]/.test(b.id) && !b.g; }
  /** 1か月の残りの日数 n を、週ごとの空いている日の数 free（週の順）に、かたよらないように分ける（0.6.0） */
  function monthQuota(n, free) {
    var tot = 0, cum = 0, done = 0; free.forEach(function (f) { tot += f; });
    n = Math.max(0, Math.min(tot, n));
    return free.map(function (f) { cum += f; var x = tot ? Math.round(n * cum / tot) - done : 0; done += x; return x; });
  }
  /** 月の表から置く帯の番号（同じ日・人・部門なら同じ番号＝何回置いても1本） */
  function planBarId(date, pid, dept) { return 'mp' + hashId(date + '|' + pid + '|' + dept); }
  /** 月の表から置いて、まだ持ち場を塗っていない帯か */
  function isPlanBar(b) { return !!b && typeof b.id === 'string' && /^m[pb]/.test(b.id) && !b.g && (b.segs || []).every(function (g) { return g.t === ''; }); }
  /**
   * 出勤の帯（持ち場は空欄・部門 dept）。始まり start（15 分の数）が無ければ、その曜日の入れる時間の始まり（無ければ部門の時間の始まり）。
   * そろって始まる部門も、入れる時間がそれより遅い人は、入れる時間の始まりから（0.6.0）。時刻を渡した帯だけ fix（提案で時刻を動かさない）。
   * 長さ＝契約の実働＋休憩。部門の時間（と入れる時間）に収める。休憩は部門の休憩の時間に入れば、その中のまん中
   */
  /** 帯を置ける幅（窓口の帯の確かめと同じ: 営業の前後と、部門の時間を全部含む） */
  var MEMO_MAX = 20;
  function planWin(ctx) { var R = dayRange(ctx), mg = num(ctx.P.margin, 4); return [Math.max(0, Math.min(ctx.store.open - mg, R.t0)), Math.min(96, Math.max(ctx.store.close + mg, R.t0 + R.n))]; }
  function planBar(p, d, date, dept, ctx, start) {
    var P = ctx.P, dp = deptMap(ctx.org)[dept], sp = deptSpan(dp, ctx.store), a = availOf(p, d), c = contractOf(p, P), s, e;
    if (isInt(start)) {
      // 表に時刻（「10」＝10 時）: その時刻から契約の長さ（PO 2026-12-17）。始まりは動かさない・置ける幅（営業の前後と部門の時間）の外だけ切る
      var w = planWin(ctx);
      s = Math.max(w[0], Math.min(start, w[1] - 1));
      e = Math.min(w[1], s + lenForWork(c.daySlots, P));
    } else {
      // 空欄＝いつもの時間: 入れる時間（無ければ部門の時間）の始まりから契約の長さ。そろって始まる部門は部門の始まりから（0.2.6）
      var lo = sp[0], hi = sp[1];
      if (patOn(ctx, dept)) lo = patStart(ctx, dept);
      if (a && a[1] - a[0] >= 1 && Math.max(lo, a[0]) < Math.min(hi, a[1])) { lo = Math.max(lo, a[0]); hi = Math.min(hi, a[1]); }
      var L = Math.min(lenForWork(c.daySlots, P), hi - lo);
      if (L < 1) return null;
      s = lo; e = Math.min(hi, s + L);
    }
    if (e - s < 1) return null;
    var bar = fixBreak({ id: planBarId(date, p.id, dept), st: p.id, s: s, e: e, b: -1, bl: 0, segs: [{ s: s, e: e, t: '' }], fix: isInt(start), d: dept }, P);
    var bw = brkWin(bar, bar.bl, dp);
    if (bw) bar.b = Math.floor((bw[0] + bw[1]) / 2);
    return bar;
  }
  /**
   * 月の表の1日（人 p・部門 dept・字 v）を、その日の帯に当てる（写しを返す）。
   * 公休・有休・消す＝月の表から置いただけの帯と、提案で置いた帯を外す。手で直した帯（fix）は残す（0.6.0 から提案の帯も外す）
   * BLANK_ON（空欄の出勤・0.7.0）＝帯が無ければ mb の帯を置く。出・◎＝mp の帯を置き、mb の帯があれば「動かさない帯」に替える
   * 返す: { bars, added: 0|1, removed: 数, kept: 公休・有休・消すなのに残した帯の数 }
   */
  function planDay(bars, p, dept, v, date, d, ctx, start) {
    var td = taskDept(ctx.tasks), out = [], removed = 0, kept = 0, has = false, added = 0, on = isWorkV(v) || v === BLANK_ON;
    (bars || []).forEach(function (b) {
      var mine = b.st === p.id && !b.g && barDept(b, p, td) === dept;
      if (mine && !on) { if (isPlanBar(b) || !b.fix) { removed++; return; } kept++; }
      var c = clone(b);
      if (mine) { has = true; if (isWorkV(v) && /^m[bc]/.test(c.id)) { c.id = (c.id.charAt(1) === 'b' ? 'mp' : 'mq') + c.id.slice(2); added = 1; } }
      out.push(c);
    });
    if (on && !has) {
      var nb = planBar(p, d, date, dept, ctx, start); if (nb && v === BLANK_ON) nb.id = 'mb' + nb.id.slice(2);
      // ほかの部門の帯と重なるなら置かない（同じ人は同じ時間に2つの部門に出ない）
      if (nb && !out.some(function (o) { return o.st === p.id && o.s < nb.e && nb.s < o.e; })) { out.push(nb); added = 1; }
    }
    if (added) out.sort(function (x, y) { return x.s - y.s || (x.st < y.st ? -1 : 1); });
    return { bars: out, added: added, removed: removed, kept: kept };
  }
  /** 週の公休・有休: 月の表の行 [{ pid, days }] → [7]{ 人の番号: '公休' | '有休' } */
  function planOffs(rows, week) {
    var out = [{}, {}, {}, {}, {}, {}, {}];
    (rows || []).forEach(function (r) { for (var d = 0; d < 7; d++) { var v = r.days && r.days[addDays(week, d)]; if (PLAN_OFF[v]) out[d][r.pid] = v; } });
    return out;
  }
  // ================================================================ 希望（0.4.0・PO 2026-12-21「まずはどの日に出勤できるか希望を元に入れる」）
  //   希望の1行＝店×月×人（部門によらない・人の都合）。中身＝{ 'YYYY-MM-DD': '○' | '×' | [始め, 終わり]（15 分の数）}。無い日＝書いていない。
  //   ○か時刻を1日でも書いた人は、その月は「希望の日だけ」に置く（書いていない日は出ない）。×だけの人は、×の日を避けて曜日の入れる時間で置く。
  //   時刻＝その日はその時間の中だけ（曜日の入れる時間より先）。○＝曜日の入れる時間（無い曜日は部門の時間）。
  var WISH_YES = '○', WISH_NO = '×';
  function isWishV(v) { return v === WISH_YES || v === WISH_NO || (Array.isArray(v) && v.length === 2 && isInt(v[0]) && isInt(v[1]) && v[0] >= 0 && v[1] <= 96 && v[1] > v[0]); }
  function wishPos(v) { return v === WISH_YES || Array.isArray(v); }
  /** 人の月の希望が「希望の日だけ」か（○か時刻が1日でもある） */
  function wishOnly(days) { return Object.keys(days || {}).some(function (dt) { return wishPos(days[dt]); }); }
  /**
   * 週の希望: 希望の行 [{ pid, days }]（週にかかる月の行を全部）→ [7]{ 人の番号: 'x' | 'o' | [s, e] }。
   * 'x'＝置かない（×・希望の日だけの人の書いていない日）・'o'＝○・[s, e]＝その時間の中だけ。書いていない人・日は入れない（曜日の入れる時間のまま）
   */
  function wishWeek(rows, week) {
    var out = [{}, {}, {}, {}, {}, {}, {}], by = {}, only = {};
    (rows || []).forEach(function (r) {
      var m = by[r.pid] || (by[r.pid] = {});
      Object.keys(r.days || {}).forEach(function (dt) { m[dt] = r.days[dt]; if (wishPos(r.days[dt])) only[r.pid + '|' + dt.slice(0, 7)] = true; });
    });
    Object.keys(by).forEach(function (pid) {
      for (var d = 0; d < 7; d++) {
        var dt = addDays(week, d), v = by[pid][dt];
        if (v === WISH_NO) out[d][pid] = 'x';
        else if (Array.isArray(v)) out[d][pid] = [v[0], v[1]];
        else if (v === WISH_YES) out[d][pid] = 'o';
        else if (only[pid + '|' + dt.slice(0, 7)]) out[d][pid] = 'x';
      }
    });
    return out;
  }
  /** 希望の字（ますと読み上げ）: ○・×・9:00〜13:00 */
  function wishText(v) { return v === WISH_YES || v === WISH_NO ? v : Array.isArray(v) ? hm(v[0]) + '〜' + hm(v[1]) : ''; }
  /**
   * 窓口で確かめる: 希望に書く行 [{ pid, set: { 日: '○' | '×' | [s, e] | '' } }]（月 month）。allow＝直せる部門（null＝全部）。
   * 人＝この店の人（やめた人は不可）で、直せる部門に出る人・日＝その月の日。返す { ok, rows | msg }
   */
  function checkWish(rows, month, ctx, allow) {
    var bad = function (m) { return { ok: false, msg: m }; };
    if (!isMonth(month)) return bad('月の形が違います');
    if (!Array.isArray(rows) || !rows.length || rows.length > 150) return bad('希望の行の形が違います（1〜150 行）');
    var map = staffMap(ctx.staff), td = taskDept(ctx.tasks), days = {}, seen = {}, out = [];
    monthDates(month).forEach(function (x) { days[x.date] = true; });
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!r || typeof r !== 'object' || typeof r.pid !== 'string' || has(seen, r.pid)) return bad('希望の行の形が違います');
      seen[r.pid] = true;
      var p = map[r.pid];
      if (!p || p.off) return bad('この店の人ではありません');
      if (allow && !deptsOf(p, td).some(function (k) { return allow.indexOf(k) >= 0; })) return { ok: false, denied: true, msg: p.name + 'さんは、直せる部門の人ではありません' };
      if (!r.set || typeof r.set !== 'object' || Array.isArray(r.set)) return bad('希望の行の形が違います');
      var set = {}, ks = Object.keys(r.set);
      if (!ks.length || ks.length > 31) return bad('希望の行の形が違います');
      for (var j = 0; j < ks.length; j++) {
        var v = r.set[ks[j]];
        if (!has(days, ks[j]) || (v !== '' && !isWishV(v))) return bad('希望の日か字が違います（○・×・時刻）');
        set[ks[j]] = Array.isArray(v) ? [v[0], v[1]] : v;
      }
      out.push({ pid: r.pid, set: set });
    }
    return { ok: true, rows: out };
  }
  /**
   * 窓口で確かめる: 月の表に書く行 [{ pid, set: { 日: 字 | '' }, start: { 日: 15 分の数 }, memo: { 日: わけ | '' }, blank: { 日: 1 空欄の出勤を置く | 0 外す } }]（部門 dept・月 month）。
   * 人＝この店の人でその部門に出る人・日＝その月の日・字＝出／◎／公休／有休／''（消す）・始まり＝部門の時間の中。返す { ok, rows | msg }
   */
  function checkPlan(rows, month, dept, ctx) {
    var bad = function (m) { return { ok: false, msg: m }; };
    if (!isMonth(month)) return bad('月の形が違います');
    var dm = deptMap(ctx.org), dp = dm[dept];
    if (!dp || dp.off) return bad('部門が違います');
    if (!Array.isArray(rows) || !rows.length || rows.length > 120) return bad('月の表の行の形が違います（1〜120 行）');
    var map = staffMap(ctx.staff), td = taskDept(ctx.tasks), days = {}, sp = deptSpan(dp, ctx.store), seen = {}, out = [];
    monthDates(month).forEach(function (x) { days[x.date] = true; });
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!r || typeof r !== 'object' || typeof r.pid !== 'string' || has(seen, r.pid)) return bad('月の表の行の形が違います');
      seen[r.pid] = true;
      var p = map[r.pid];
      if (!p || p.off) return bad('この店の人ではありません');
      if (deptsOf(p, td).indexOf(dept) < 0) return bad(p.name + 'さんは' + dp.name + 'に出ない人です（人と持ち場で、出る部門に入れます）');
      if (!r.set || typeof r.set !== 'object' || Array.isArray(r.set)) return bad('月の表の行の形が違います');
      var set = {}, ks = Object.keys(r.set), hasG = r.goal !== undefined;   // goal＝その月の出勤日数の目標（有休も数える・null＝消す）
      if (hasG && r.goal !== null && !(isInt(r.goal) && r.goal >= 0 && r.goal <= 31)) return bad('月の日数は 0〜31 です');
      var obj = function (o) { return o === undefined || o === null ? [] : typeof o === 'object' && !Array.isArray(o) ? Object.keys(o) : null; }, mk = obj(r.memo), bk = obj(r.blank);
      if (!mk || !bk || mk.length > 31 || bk.length > 31 || (!ks.length && !hasG && !mk.length && !bk.length) || ks.length > 31) return bad('月の表の行の形が違います');
      for (var j = 0; j < ks.length; j++) {
        var v = r.set[ks[j]];
        if (!has(days, ks[j]) || (v !== '' && !isPlanV(v))) return bad('月の表の日か字が違います（○・◎・公休・有休）');
        set[ks[j]] = v;
      }
      var start = {};
      if (r.start !== undefined && r.start !== null) {
        if (typeof r.start !== 'object' || Array.isArray(r.start)) return bad('始まりの形が違います');
        var ss = Object.keys(r.start);
        for (var k = 0; k < ss.length; k++) {
          var t = r.start[ss[k]];
          if (!(isWorkV(set[ss[k]]) || (r.blank && r.blank[ss[k]] === 1)) || !isInt(t) || t < sp[0] || t >= sp[1]) return bad('始まりの時刻が部門の時間の外です');
          start[ss[k]] = t;
        }
      }
      var row = { pid: r.pid, set: set, start: start }; if (hasG) row.goal = r.goal;
      if (mk.length) { row.memo = {}; for (k = 0; k < mk.length; k++) { if (!has(days, mk[k]) || typeof r.memo[mk[k]] !== 'string') return bad('◎のわけの形が違います'); row.memo[mk[k]] = cleanText(r.memo[mk[k]], MEMO_MAX); if (row.memo[mk[k]] === null) return bad('◎のわけは ' + MEMO_MAX + ' 字までです'); } }
      if (bk.length) { row.blank = {}; for (k = 0; k < bk.length; k++) { if (!has(days, bk[k]) || (r.blank[bk[k]] !== 1 && r.blank[bk[k]] !== 0) || (has(set, bk[k]) && set[bk[k]] !== '')) return bad('空欄の日の形が違います'); row.blank[bk[k]] = r.blank[bk[k]]; } }
      out.push(row);
    }
    return { ok: true, rows: out };
  }

  /**
   * 1人の1日の帯 → { s, e, work, brk: [{ s, e }], parts: [{ t, no, s, e, d }]（持ち場ごと・続く物は1つに）} か null（入っていない日）。
   * dOf（帯 → 部門）を渡すと、塗り分けに帯の部門 d が付く（持ち場が空欄の帯・ほかの部門の帯の見分け）。only（部門）を渡すと、その部門の帯だけ
   */
  function personDay(bars, st, dOf, only) {
    var mine = (bars || []).filter(function (b) { return b.st === st && (!only || !dOf || dOf(b) === only); }).sort(function (a, b) { return a.s - b.s; });
    if (!mine.length) return null;
    var out = { s: mine[0].s, e: 0, work: 0, brk: [], parts: [] };
    mine.forEach(function (b) {
      out.e = Math.max(out.e, b.e); out.work += workOf(b);
      if (b.bl) out.brk.push({ s: b.b, e: b.b + b.bl });
      var bd = dOf ? dOf(b) : undefined;
      (b.segs || []).forEach(function (g) { var l = out.parts[out.parts.length - 1]; if (l && l.t === g.t && (l.no || 0) === (g.no || 0) && l.e === g.s && l.d === bd) l.e = g.e; else { var x = { t: g.t, no: g.no || 0, s: g.s, e: g.e }; if (dOf) x.d = bd; out.parts.push(x); } });
    });
    return out;
  }

  // ---------------------------------------------------------------- 本部応援（0.4.1）
  // 本部の区分（管理者が1回入れる・人ごとの時給は持たない）: [{ id, name, yen（平均の時給・未設定＝null）}]。
  // 帯の g.c＝区分の番号（無い・知らない番号＝最初の区分）。費用＝働く時間 × 区分の平均の時給（店の人件費には入れない＝見えるようにするだけ）
  var HQCLS_RE = /^[a-z0-9]{1,12}$/;
  var DEFAULT_HQCLS = [{ id: 'sya', name: '社員', yen: null }, { id: 'syk', name: '嘱託', yen: null }];
  function hqClsOf(list) { return Array.isArray(list) && list.length ? list : DEFAULT_HQCLS; }
  function hqClsAt(list, c) { var l = hqClsOf(list); for (var i = 0; i < l.length; i++) if (l[i].id === c) return l[i]; return l[0]; }
  /** 区分の表を確かめる（管理者が直すとき）: 1〜8 行・番号は英小文字と数字・名前は 1〜10 字・平均の時給は 0〜10000 円か空 */
  function checkHqCls(list) {
    if (!Array.isArray(list) || !list.length || list.length > 8) return { ok: false, msg: '区分は 1〜8 つです' };
    var out = [], seen = {};
    for (var i = 0; i < list.length; i++) {
      var x = list[i];
      if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !HQCLS_RE.test(x.id) || has(seen, x.id)) return { ok: false, msg: '区分の番号が違います' };
      seen[x.id] = true;
      var n = cleanText(x.name, 10); if (!n) return { ok: false, msg: '区分の名前は 1〜10 字です' };
      var y = x.yen === null || x.yen === undefined || x.yen === '' ? null : x.yen;
      if (y !== null && !(isInt(y) && y >= 0 && y <= 10000)) return { ok: false, msg: n + 'の平均の時給は 0〜10000 円です' };
      out.push({ id: x.id, name: n, yen: y });
    }
    return { ok: true, list: out };
  }
  /**
   * 週の帯 → 本部応援の控え（シフトの行の「本部応援」の列・書くたびに作り直す）:
   * { g: [[曜日, 人の番号, 名前, 部門, 区分, 始め, 終わり, 働く 15 分の数, 部門の名前]], o: [曜日ごとの店の人の働く 15 分の数（本部応援を除く）] }。
   * dn＝{ 部門の番号: 名前 }（全店の画面が、店ごとのマスターを読まずに部門の名前を出すため）
   */
  function helpOf(days, dn) {
    var g = [], o = [0, 0, 0, 0, 0, 0, 0];
    (days || []).forEach(function (bs, d) {
      (bs || []).forEach(function (b) {
        if (!b) return;
        var w = workOf(b);
        if (b.g) g.push([d, b.st, b.g.n, b.g.d, b.g.c || '', b.s, b.e, w, (dn && has(dn, b.g.d) ? dn[b.g.d] : '') || b.g.d]); else o[d] += w;
      });
    });
    return { g: g, o: o };
  }
  /**
   * その月の本部応援（週の控え → 月の日だけ）。weeks: [{ week, h: helpOf の形 }]。
   * 返す { rows: [{ date, week, d, st, n, dept, dn（部門の名前）, c, s, e, w }]（日・始めの順）, own: 店の人の働く 15 分の数（その月の日）, help: 本部応援の 15 分の数 }
   */
  function helpMonth(weeks, month) {
    var rows = [], own = 0, help = 0;
    (weeks || []).forEach(function (x) {
      if (!x || !x.h) return;
      (x.h.o || []).forEach(function (q, d) { if (monthOfDate(addDays(x.week, d)) === month) own += Number(q) || 0; });
      (x.h.g || []).forEach(function (r) {
        var date = addDays(x.week, r[0]);
        if (monthOfDate(date) !== month) return;
        rows.push({ date: date, week: x.week, d: r[0], st: r[1], n: r[2], dept: r[3], dn: r[8] || r[3], c: r[4], s: r[5], e: r[6], w: r[7] });
        help += r[7];
      });
    });
    rows.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.s - b.s || (a.st < b.st ? -1 : 1); });
    return { rows: rows, own: own, help: help };
  }
  /** 本部応援の月の指紋（本部が「確かめた」後に、店か本部が直したかを見分ける。中身＝日・人・名前・部門・区分・時刻） */
  function helpFp(rows) { return hashId(JSON.stringify((rows || []).map(function (r) { return [r.date, r.st, r.n, r.dept, r.c, r.s, r.e, r.w]; }))); }
  /** 本部応援の費用（円）: 行ごとに働く時間 × 区分の平均の時給。平均の時給が空の区分は数えず、noRate に数える */
  function helpYen(rows, cls) {
    var yen = 0, noRate = 0;
    (rows || []).forEach(function (r) { var k = hqClsAt(cls, r.c); if (k.yen === null || k.yen === undefined) noRate += r.w; else yen += r.w / 4 * k.yen; });
    return { yen: Math.round(yen), noRate: noRate };
  }


  // ================================================================ 何人なら黒字か（0.7.0・PO 2027-01-01）
  //   元＝部門損益検討表の月の数（店×部門・千円）。1か月＝[売上, 粗利, 売上総利益, 販売費, 人件費, 一般管理費A, 一般管理費B, 減価償却, 労働時間]。
  //   前の月までの数だけで、その月の「使える人件費」を見込む（率は直近6か月の真ん中・売上は前年の同じ月 × 直近3か月の前年比の真ん中）。
  //   主な線＝レジ・事務所（他共通）の赤字も、粗利の割合で負担して黒字。7〜9月の 708 件で、黒字か赤字かの当たり 92%（窓口の外で試した数・README）
  var PL_K = '他共通', PL_DEPTS = ['農産', '畜産', '水産', '惣菜', '日配', 'グロ', 'ベーカリー'], PL_N = 9, PL_MIN = 3;
  var PL_OF = { nousan: '農産', chikusan: '畜産', suisan: '水産', sozai: '惣菜', nikka: '日配', gro: 'グロ', bakery: 'ベーカリー', reg: PL_K, office: PL_K };
  function median(l) { if (!l.length) return null; l = l.slice().sort(function (a, b) { return a - b; }); var n = l.length; return n % 2 ? l[(n - 1) / 2] : (l[n / 2 - 1] + l[n / 2]) / 2; }
  function r1(x) { return x === null || x === undefined || !isFinite(x) ? null : Math.round(x * 10) / 10; }
  function ymDays(month) { return new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate(); }
  function plRow(v) { return Array.isArray(v) && v.length === PL_N && v.every(function (x) { return typeof x === 'number' && isFinite(x); }); }
  /** 1つの部門の、その月の見込み。rows＝{ '2026-09': 1か月 }。数が足りなければ null */
  function plFc(rows, month) {
    var ks = Object.keys(rows || {}).filter(function (k) { return isMonth(k) && k < month && plRow(rows[k]); }).sort();
    var past = ks.filter(function (k) { return rows[k][0] > 0 && rows[k][1] > 0; }).slice(-6); if (past.length < PL_MIN) return null;
    var v = past.map(function (k) { return rows[k]; }), yo = [], ly = rows[addMonths(month, -12)];
    var md = function (fn) { return median(v.map(fn)); };
    ks.slice(-3).forEach(function (k) { var q = rows[addMonths(k, -12)]; if (plRow(q) && q[0] > 0 && rows[k][0] > 0) yo.push(rows[k][0] / q[0]); });
    var o = { last: ks[ks.length - 1], days: ymDays(month), yoy: null };
    if (plRow(ly) && ly[0] > 0 && yo.length) { o.yoy = median(yo); o.sales = ly[0] * o.yoy; }
    else o.sales = median(past.slice(-3).map(function (k) { return rows[k][0] / ymDays(k); })) * o.days;
    o.gp = o.sales * md(function (x) { return x[1] / x[0]; });
    o.oth = o.gp * md(function (x) { return (x[2] - x[1]) / x[1]; });
    o.sell = o.sales * md(function (x) { return x[3] / x[0]; });
    o.ga = o.gp * md(function (x) { return x[5] / x[1]; });
    o.gb = md(function (x) { return x[6]; });
    o.dep = o.gp * md(function (x) { return x[7] / x[1]; });
    o.lab = md(function (x) { return x[4]; });
    var h = v.filter(function (x) { return x[4] > 0 && x[8] > 0; });
    o.rate = h.length >= PL_MIN ? median(h.map(function (x) { return x[4] / x[8]; })) : null;   // 1時間の人件費（千円）
    o.allow = o.gp + o.oth - o.sell - o.ga - o.gb - o.dep;                                         // 使える人件費（部門だけ）
    o.keep = (o.gp + o.oth - o.sell - o.ga - o.dep) / o.sales;                                     // 売上が1円ふえたときに残る割合
    return o;
  }
  /** 他共通（レジ・事務所）の見込み: 売上がほとんど無いので、率でなく円の真ん中 */
  function plCommon(rows, month) {
    var ks = Object.keys(rows || {}).filter(function (k) { return isMonth(k) && k < month && plRow(rows[k]) && rows[k][4] > 0; }).sort().slice(-6); if (ks.length < PL_MIN) return null;
    var v = ks.map(function (k) { return rows[k]; }), md = function (fn) { return median(v.map(fn)); }, h = v.filter(function (x) { return x[8] > 0; });
    var o = { last: ks[ks.length - 1], lab: md(function (x) { return x[4]; }), rate: h.length >= PL_MIN ? median(h.map(function (x) { return x[4] / x[8]; })) : null };
    o.allow = md(function (x) { return x[2] - x[3] - x[5] - x[6] - x[7]; });
    return o;
  }
  /**
   * 1つの店の、その月の線。pl＝{ 部門の名前: { 月: 1か月 } }・rates＝{ 部門の名前: 1時間の人件費（千円・店の時給から） }（無ければ検討表から）。
   * 返す { month, days, last, g: { 部門の名前: { sales, rate, own, cap: [負担込み, 部門だけ]（時間）, up（1時間ふえるごとに要る売上・千円）, share, allow, fc } } }・出せなければ null
   */
  function plStore(pl, month, rates) {
    if (!pl || !isMonth(month)) return null;
    var fc = {}, gp = 0, left = 0, keep = 0, sales = 0, last = '', g = {};
    PL_DEPTS.concat([PL_K]).forEach(function (k) { Object.keys(pl[k] || {}).forEach(function (m) { if (isMonth(m) && m < month && m > last && plRow(pl[k][m]) && pl[k][m][0] > 0) last = m; }); });
    if (!last || last < addMonths(month, -12)) return null;   // 数が古すぎる（閉じた店など）
    PL_DEPTS.forEach(function (k) {
      var x = plFc(pl[k], month); if (!x || x.last !== last) return;   // 途中で無くなった部門（惣菜に合わさったベーカリーなど）は使わない
      fc[k] = x; gp += x.gp; left += x.allow - x.lab; keep += x.keep * x.sales; sales += x.sales;
    });
    if (!Object.keys(fc).length || !(gp > 0)) return null;
    var K = plCommon(pl[PL_K], month), need = K ? Math.max(0, K.lab - K.allow) : 0;
    function one(x, k, allow, share, keep1) {
      var own = !!(rates && rates[k] > 0), rate = own ? rates[k] : x.rate; if (!(rate > 0)) return;
      g[k] = { sales: x.sales, rate: rate, own: own, cap: [(allow - share) / rate, k === PL_K ? null : allow / rate], up: keep1 > 0 ? rate / keep1 : null, share: share, allow: allow, fc: x };
    }
    Object.keys(fc).forEach(function (k) { var x = fc[k]; one(x, k, x.allow, need * x.gp / gp, x.keep); });
    if (K) one({ sales: sales, rate: K.rate, lab: K.lab, last: K.last }, PL_K, left + K.allow, 0, keep / sales);
    return { month: month, days: ymDays(month), last: last, g: g };
  }
  /** シフトの部門 → 検討表の部門の名前（ベーカリーの行が無い店は、惣菜に入っている）。無ければ '' */
  function plKey(g, id) { var k = has(PL_OF, id) ? PL_OF[id] : ''; if (k === 'ベーカリー' && g && !has(g, k)) k = '惣菜'; return k && g && has(g, k) ? k : ''; }
  /** 区分ごとの平均の時給（円）→ その部門の1時間の人件費（千円）。契約の週の時間でならす。1つでも時給の無い区分があれば null */
  function plWage(staff, P, wages, ids) {
    var t = 0, y = 0, ok = true;
    (staff || []).forEach(function (p) { if (p.off || ids.indexOf(p.dept || 'reg') < 0) return; var w = clsVal(wages || {}, p.cls), q = contractOf(p, P).week; if (!(w > 0)) { ok = false; return; } t += q; y += q * w; });
    return ok && t > 0 ? y / t / 1000 : null;
  }
  /** その部門の1人分の時間: いちばん多い契約の1日の時間（日数で重みをつける・同じなら長い方） */
  function plUnit(staff, P, ids) {
    var m = {}, best = 0;
    (staff || []).forEach(function (p) { if (p.off || ids.indexOf(p.dept || 'reg') < 0) return; var c = contractOf(p, P); m[c.day] = (m[c.day] || 0) + c.days; });
    Object.keys(m).forEach(function (k) { k = Number(k); if (k > 0 && (!best || m[k] > m[best] || (m[k] === m[best] && k > best))) best = k; });
    return best || 8;
  }
  /** 線（時間）と予定（時間）→ 画面に出す形。unit＝1人分の時間・days＝月の日数。{ max: 何人分まで黒字, now, over: 足りない時間, seg: [{ n, ok, up: 足りない売上（月・千円） }] } */
  function plView(cap, up, now, unit, days) {
    var one = unit * days, max = Math.max(0, Math.floor(cap / one + 0.02)), nw = now / one, lo = Math.max(1, Math.min(max, Math.floor(nw + 0.02))), hi = Math.max(max + 2, Math.ceil(nw - 0.02)), seg = [];
    if (hi - lo > 4) { if (nw > max) hi = Math.max(max + 2, Math.ceil(nw - 0.02)), lo = Math.max(1, Math.min(lo, max), hi - 4); else lo = Math.max(1, hi - 4); }
    for (var n = lo; n <= hi; n++) { var gap = n * one - cap; seg.push({ n: n, ok: n <= max, gap: gap, up: n > max && up ? Math.max(0, gap) * up : 0 }); }
    return { max: max, now: nw, over: now - cap, up: up && now > cap ? (now - cap) * up : 0, seg: seg };
  }

  root.ShiftCore = {
    VERSION: VERSION, DAYS: DAYS, CLS: CLS, KINDS: KINDS, COLORS: COLORS, DEFAULT_PARAMS: DEFAULT_PARAMS, ID_RE: ID_RE,
    DEPT_COLORS: DEPT_COLORS, DEFAULT_ORG: DEFAULT_ORG, MARK_LEAD: MARK_LEAD, defaultPosts: defaultPosts, defaultTasks: defaultTasks,
    ORG_V: ORG_V, OFFICE: OFFICE, migrateOrg: migrateOrg, barDept: barDept, deptsOf: deptsOf, GUEST_RE: GUEST_RE, isGuest: isGuest, lateBars: lateBars, clsVal: clsVal,
    MARK_LATE: MARK_LATE, LATE_AFTER: LATE_AFTER, lateMark: lateMark, canLate: canLate, isLate: isLate, lateEnd: lateEnd, lateAvail: lateAvail, lateWin: lateWin, pickLate: pickLate, lateRest: lateRest,
    deptSpan: deptSpan, dayRange: dayRange, brkWin: brkWin, goneGaps: goneGaps, BLANK: BLANK, slotDept: slotDept, blankNeed: blankNeed,
    normOrg: normOrg, upgradeTasks: upgradeTasks, upgradeStaff: upgradeStaff, deptMap: deptMap, taskDept: taskDept, stationsOf: stationsOf, postLabel: postLabel,
    segAt: segAt, marksAt: marksAt, clipMarks: clipMarks, setMark: setMark, assignNos: assignNos, assignLeads: assignLeads, leadGaps: leadGaps, mergeSegs: mergeSegs,
    hm: hm, parseHm: parseHm, parseRange: parseRange, fmt: fmt, hours: hours, signedH: signedH, has: has, clone: clone,
    normParams: normParams, contractOf: contractOf,
    erlangB: erlangB, erlangC: erlangC, lanes: lanes, svcSec: svcSec,
    taskMap: taskMap, regTask: regTask, attTask: attTask, needDay: needDay, needWeek: needWeek, weekPos: weekPos, weekDayF: weekDayF, PAT_BANDS: PAT_BANDS, DEFAULT_PAT: DEFAULT_PAT, defaultPat: defaultPat, patOf: patOf, patOn: patOn, patFixed: patFixed, patStart: patStart, patStartOf: patStartOf, patStarts: patStarts, patHelp: patHelp, MODES: MODES, MODE_NAME: MODE_NAME, DEFAULT_START: DEFAULT_START, patShares: patShares, patBase: patBase, patHours: patHours, patEdges: patEdges, patNeed: patNeed, dayIdx: dayIdx, modeOf: modeOf, regTarget: regTarget, shareOk: shareOk,
    brkSlots: brkSlots, lenForWork: lenForWork, workOf: workOf, onAt: onAt, taskAt: taskAt, fixBreak: fixBreak, segsFrom: segsFrom,
    makeBar: makeBar, moveBar: moveBar, setRange: setRange, paint: paint, moveBreak: moveBreak,
    coverDay: coverDay, spreadBreaks: spreadBreaks, diffDay: diffDay, staffMap: staffMap, summarize: summarize, availOf: availOf, warnings: warnings, propose: propose,
    checkBars: checkBars, checkMaster: checkMaster, cleanText: cleanText,
    shapeOf: shapeOf, shapeDiff: shapeDiff, shapeState: shapeState, scOfRules: scOfRules,
    WISH_YES: WISH_YES, WISH_NO: WISH_NO, isWishV: isWishV, wishOnly: wishOnly, wishWeek: wishWeek, wishText: wishText, checkWish: checkWish,
    PLAN_V: PLAN_V, PLAN_OFF: PLAN_OFF, BLANK_ON: BLANK_ON, MEMO_MAX: MEMO_MAX, isWorkV: isWorkV, isTableBar: isTableBar, isMonBar: isMonBar, monthQuota: monthQuota, isPlanV: isPlanV, planBarId: planBarId, isPlanBar: isPlanBar, planBar: planBar, planWin: planWin, planDay: planDay, planOffs: planOffs, checkPlan: checkPlan,
    isWeek: isWeek, addDays: addDays, mondayOf: mondayOf, dayLabel: dayLabel, isMonth: isMonth, addMonths: addMonths, monthOfDate: monthOfDate, monthDates: monthDates, monthWeeks: monthWeeks, personDay: personDay, copyWeek: copyWeek, sameWeekLastMonth: sameWeekLastMonth, hashId: hashId,
    DUTY_F: DUTY_F, DUTY_MAX: DUTY_MAX, dutyMark: dutyMark, dutyDraft: dutyDraft, dutyOf: dutyOf, dutyOn: dutyOn, dutyCan: dutyCan, dutyRing: dutyRing, dutyShift: dutyShift, dutyHome: dutyHome, dutyHalf: dutyHalf, dutyAt: dutyAt, dutyOpen: dutyOpen, dutySet: dutySet, dutyFill: dutyFill, holiday: holiday,
    PL_K: PL_K, PL_DEPTS: PL_DEPTS, PL_OF: PL_OF, PL_N: PL_N, plRow: plRow, plFc: plFc, plCommon: plCommon, plStore: plStore, plKey: plKey, plWage: plWage, plUnit: plUnit, plView: plView, median: median, r1: r1,
    HQCLS_RE: HQCLS_RE, DEFAULT_HQCLS: DEFAULT_HQCLS, hqClsOf: hqClsOf, hqClsAt: hqClsAt, checkHqCls: checkHqCls, helpOf: helpOf, helpMonth: helpMonth, helpFp: helpFp, helpYen: helpYen
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.ShiftCore;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
