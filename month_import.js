// 月の表（Excel）を読む部品（業務シフト 0.2.4・ブラウザと Node で同じ）。本を開くのは共通の部品「Excel の表示」（vendor/book.js・make_copies.py が写す）。
//   読む: 月のシートを探す → 見出し（日の番号の行・曜日の行）→ 人の行 → ますの字。
//   見出しの月と、曜日の行から年を決める（シートの名前に年があれば、曜日が合うときだけ使う）。名前の無い行（無の行・メモ）・数だけの行（人数の行）は読まない。
//   字の読み方: 空欄＝出・公休・有休（有給も）・数字＝始まりの時刻（10＝10:00。店ごとに「出の印」へ替えられる）・無＝決めない・ほかの字は人に聞く（店ごとに覚える）。
//   名前: 店ごとに覚えた対応 → 名簿の名前と同じ → 名簿の名前に含まれる（その部門に出る人で1人だけ）→ 人に聞く。
(function (root) {
  'use strict';
  var WD = ['日', '月', '火', '水', '木', '金', '土'];   // Date の getUTCDay の順
  var COUNT_RE = /^(計|合計|人数|出勤|出勤者|早番|遅番|中番|日勤|夜勤|日数)/;
  var OFF_WORDS = { '公休': '公休', '有休': '有休', '有給': '有休', '有給休暇': '有休' };
  var MAX_ROWS = 400, MAX_DAYS = 31;

  function norm(s) { return String(s === null || s === undefined ? '' : s).normalize('NFKC').replace(/[\s　]+/g, ''); }
  function fold(s) { var SN = root.SearchNorm; return SN && SN.fold ? SN.fold(String(s)) : norm(s).toLowerCase(); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  /** 本のシートの名前と状態（visible・hidden・veryHidden）。book.js の本（wb.book.files の workbook.xml）から読む */
  function sheetsOf(wb) {
    var f = wb.book && wb.book.files && wb.book.files.get('xl/workbook.xml');
    var xml = f ? (typeof f === 'string' ? f : new TextDecoder('utf-8').decode(f)) : '';
    var out = [], re = /<sheet\b([^>]*?)\/>/g, m;
    while ((m = re.exec(xml))) {
      var a = {}, ra = /([\w:]+)="([^"]*)"/g, x;
      while ((x = ra.exec(m[1]))) a[x[1]] = x[2].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
      out.push({ name: a.name, state: a.state || 'visible' });
    }
    if (!out.length) wb.names().forEach(function (n) { out.push({ name: n, state: 'visible' }); });
    return out;
  }
  /** シートを表のように引く: v(行, 列)＝値（文字・数・null）・f(行, 列)＝式があるか */
  function gridOf(wb, name) {
    var m = wb.model(name), map = new Map(), maxR = 0, maxC = 0;
    m.rows.forEach(function (row) { row.cells.forEach(function (c) { map.set(row.r * 20000 + c.c, c); if (row.r > maxR) maxR = row.r; if (c.c > maxC) maxC = c.c; }); });
    return {
      maxR: maxR, maxC: maxC,
      v: function (r, c) {
        var x = map.get(r * 20000 + c); if (!x) return null;
        var v = wb.valueOf(x);
        if (v === undefined || v === null || typeof v === 'boolean' || typeof v === 'object') return null;
        if (typeof v === 'number') return isFinite(v) ? v : null;
        v = String(v).trim(); return v === '' ? null : v;
      },
      f: function (r, c) { var x = map.get(r * 20000 + c); return !!(x && x.f !== null && x.f !== undefined); }
    };
  }
  /** 見出し: 日の番号の行（1, 2, 3 … と続く）・その左の月（「12月」）・下の曜日の行 */
  function findHead(g) {
    for (var r = 1; r <= Math.min(30, g.maxR); r++) {
      for (var c = 2; c <= Math.min(12, g.maxC); c++) {
        if (g.v(r, c) !== 1 || g.v(r, c + 1) !== 2 || g.v(r, c + 2) !== 3) continue;
        var n = 3; while (n < MAX_DAYS && g.v(r, c + n) === n + 1) n++;
        if (n < 28) continue;
        var mon = null;
        for (var k = c - 1; k >= 1 && mon === null; k--) { var mm = /(\d{1,2})月/.exec(norm(g.v(r, k))); if (mm) mon = Number(mm[1]); }
        var wr = null;
        for (var r2 = r + 1; r2 <= r + 10 && wr === null; r2++) if (WD.indexOf(norm(g.v(r2, c))) >= 0 && WD.indexOf(norm(g.v(r2, c + 1))) >= 0) wr = r2;
        if (wr === null) continue;
        return { dayRow: r, wdRow: wr, c0: c, n: n, mon: mon, wd1: WD.indexOf(norm(g.v(wr, c))) };
      }
    }
    return null;
  }
  /** 年: シートの名前の年（曜日が合えば）→ 曜日が合う年のうち、今日に近い年 */
  function yearOf(mon, wd1, sheetName, today) {
    var ok = function (y) { return new Date(Date.UTC(y, mon - 1, 1)).getUTCDay() === wd1; };
    var ny = /(20\d\d)/.exec(norm(sheetName));
    if (ny && ok(Number(ny[1]))) return Number(ny[1]);
    var ty = Number(String(today).slice(0, 4)), best = null;
    [ty, ty + 1, ty - 1, ty + 2, ty - 2].forEach(function (y) { if (best === null && ok(y)) best = y; });
    return best;
  }
  /**
   * 1枚のシートを読む → { name, state, ok, why, month, label, head, rows: [{ r, name, raw: [日ごとの値], ah }], skipped: [{ r, why }] }
   * 名前の列＝日の列のすぐ左。名前の無い行は読まない（無の行・メモの行）。全部の日が数の行は人数の行として読まない
   */
  function readSheet(wb, sh, today) {
    var out = { name: sh.name, state: sh.state, ok: false, why: '', month: '', label: '', rows: [], skipped: [] };
    var g;
    try { g = gridOf(wb, sh.name); } catch (e) { out.why = 'シートを読めません'; return out; }
    var hd = findHead(g);
    if (!hd) { out.why = '日の番号（1・2・3 …）と曜日の行が見つかりません'; return out; }
    var mon = hd.mon;
    if (!mon) { var nm = /(\d{1,2})月/.exec(norm(sh.name)); mon = nm ? Number(nm[1]) : null; }
    if (!mon || mon < 1 || mon > 12) { out.why = '何月の表か分かりません（見出しに「12月」など）'; return out; }
    var y = yearOf(mon, hd.wd1, sh.name, today);
    if (!y) { out.why = '曜日から年を決められません'; return out; }
    var days = new Date(Date.UTC(y, mon, 0)).getUTCDate();
    if (hd.n < days) { out.why = '日の列が ' + hd.n + ' 日しかありません（' + mon + '月は ' + days + ' 日）'; return out; }
    var nc = hd.c0 - 1;
    out.month = y + '-' + pad(mon); out.label = y + '年' + mon + '月'; out.head = { dayRow: hd.dayRow, wdRow: hd.wdRow, c0: hd.c0, n: days, nameCol: nc };
    for (var r = hd.wdRow + 1; r <= Math.min(g.maxR, hd.wdRow + MAX_ROWS); r++) {
      var name = g.v(r, nc);
      if (name === null) continue;   // 名前の無い行（無の行・メモ・結合の下の行）は読まない
      name = norm(name);
      if (!name) continue;
      var raw = [], nums = 0;
      for (var d = 0; d < days; d++) { var v = g.v(r, hd.c0 + d); raw.push(v); if (typeof v === 'number' || g.f(r, hd.c0 + d)) nums++; }
      if (nums === days || (COUNT_RE.test(name) && nums >= days - 2)) { out.skipped.push({ r: r, why: '人数の行' }); continue; }
      var ah = g.v(r, hd.c0 + hd.n);
      out.rows.push({ r: r, name: name.slice(0, 20), raw: raw, ah: typeof ah === 'number' ? ah : null });
    }
    out.ok = out.rows.length > 0;
    if (!out.ok) out.why = '人の行がありません';
    return out;
  }
  /** 本を読む → [シート]（月の表として読めた物と、読めなかった物・隠したシート） */
  function readBook(wb, today) { return sheetsOf(wb).map(function (sh) { return readSheet(wb, sh, today); }); }
  /** ます1つの字 → { v: 出|◎|公休|有休|'', start?: 15 分の数, ask?: 字 } */
  function readCell(raw, rule) {
    rule = rule || {};
    if (raw === null || raw === undefined || raw === '') return { v: '出' };
    if (typeof raw === 'number') {
      if (rule.num === 'mark') return { v: '出' };
      if (raw > 0 && raw < 24) return { v: '出', start: Math.round(raw * 4) };
      return { v: '', ask: String(raw) };
    }
    var t = norm(raw);
    if (rule.words && own(rule.words, t)) return { v: rule.words[t] };
    if (own(OFF_WORDS, t)) return { v: OFF_WORDS[t] };
    if (t === '無' || t === '-' || t === '－' || t === '―') return { v: '' };
    if (t === '出' || t === '出勤' || t === '○' || t === '〇') return { v: '出' };
    if (t === '◎') return { v: '◎' };   // わけのある出勤（0.7.0）
    var tm = /^(\d{1,2})(?:[:：時](\d{2})?)?分?(?:[-~〜～ー－]\d{1,2}(?:[:：時]\d{0,2})?)?$/.exec(t);
    if (tm && Number(tm[1]) < 24 && (!tm[2] || Number(tm[2]) < 60)) {
      if (rule.num === 'mark') return { v: '出' };
      return { v: '出', start: Number(tm[1]) * 4 + Math.round(Number(tm[2] || 0) / 15) };
    }
    return { v: '', ask: t.slice(0, 10) };
  }
  /**
   * 名前 → 人の番号。覚えた対応 → 名簿の名前と同じ → 名簿の名前に含まれる（1人だけ）。
   * people: その部門に出る人（やめた人を除く）。返す { pid, how: 'rule'|'same'|'part'|'', cand: [人の番号] }（pid が '' で how が 'rule'＝取り込まないと決めた行）
   */
  function matchName(name, people, rule) {
    var names = (rule && rule.names) || {};
    if (own(names, name)) { var k = names[name]; if (k === '' || people.some(function (p) { return p.id === k; })) return { pid: k, how: 'rule', cand: [] }; }
    var f = fold(name);
    if (!f) return { pid: '', how: '', cand: [] };
    var same = people.filter(function (p) { return fold(p.name) === f; });
    if (same.length === 1) return { pid: same[0].id, how: 'same', cand: [] };
    var part = people.filter(function (p) { var q = fold(p.name); return f.length >= 2 && (q.indexOf(f) >= 0 || (q.length >= 2 && f.indexOf(q) >= 0)); });
    if (part.length === 1) return { pid: part[0].id, how: 'part', cand: [] };
    return { pid: '', how: '', cand: (same.length ? same : part).map(function (p) { return p.id; }) };
  }
  /**
   * 読んだシート → 取り込む形。people: その部門に出る人・rule: 店×部門の読み方（{ names, words, num }）
   * 返す { month, rows: [{ r, name, pid, how, cand, cells: [{ date, raw, v, start, ask }], work, ah }], asks: { 字: 数 }, dup: [人の番号] }
   */
  function interpret(sheet, people, rule) {
    var rows = [], asks = {}, used = {}, dup = [];
    sheet.rows.forEach(function (x) {
      var m = matchName(x.name, people, rule), cells = [], work = 0;
      x.raw.forEach(function (raw, i) {
        var c = readCell(raw, rule), date = sheet.month + '-' + pad(i + 1);
        if (c.ask) asks[c.ask] = (asks[c.ask] || 0) + 1;
        if (c.v === '出' || c.v === '◎') work++;
        cells.push({ date: date, raw: raw, v: c.v, start: c.start, ask: c.ask });
      });
      if (m.pid) { if (used[m.pid] && dup.indexOf(m.pid) < 0) dup.push(m.pid); used[m.pid] = true; }
      rows.push({ r: x.r, name: x.name, pid: m.pid, how: m.how, cand: m.cand, cells: cells, work: work, ah: x.ah });
    });
    return { month: sheet.month, rows: rows, asks: asks, dup: dup };
  }
  /** 窓口へ送る行（人を決めた行だけ）。まだ聞いている字・同じ人が2行あれば null */
  function toSave(ip) {
    if (Object.keys(ip.asks).length || ip.dup.length) return null;
    return ip.rows.filter(function (x) { return !!x.pid; }).map(function (x) {
      var set = {}, start = {};
      x.cells.forEach(function (c) { set[c.date] = c.v; if (c.v === '出' && typeof c.start === 'number') start[c.date] = c.start; });
      return { pid: x.pid, set: set, start: start };
    });
  }
  /** ファイルの名前から: 店（【…】の中）・年と月（2612 → 2026-12）・字（部門の名前を探す元） */
  function fileHints(fname) {
    var n = norm(fname), out = { words: n.replace(/【[^】]*】/g, ' ').replace(/\.[a-z]+$/i, '') };
    var st = /【([^】]{1,20})】/.exec(n); if (st) out.store = st[1];
    var ym = /(?:^|\D)(\d{2})(\d{2})(?:\D|$)/.exec(out.words); if (ym && Number(ym[2]) >= 1 && Number(ym[2]) <= 12) out.month = '20' + ym[1] + '-' + ym[2];
    return out;
  }

  var api = { sheetsOf: sheetsOf, gridOf: gridOf, findHead: findHead, yearOf: yearOf, readSheet: readSheet, readBook: readBook, readCell: readCell, matchName: matchName, interpret: interpret, toSave: toSave, fileHints: fileHints, norm: norm, fold: fold };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MonthImport = api;
})(typeof window !== 'undefined' ? window : globalThis);
