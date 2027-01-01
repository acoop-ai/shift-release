// 【ヒトトキ】業務シフト管理 段1 の画面（shift-web-0.2.2）: レジチーフが、店×週・15分きざみのシフトを作って直す。
//   1 シフトを作る: 上に時間の軸と、作業ごとの「必要／入る／差」（足りない＝赤の −・余る＝青の ＋）。左に人（契約・日と週の合計・入れる時間）。
//     人の「置く」をつかんでタイムラインへ離す＝その人の契約の長さの帯（休憩は決まりで入る）。帯はドラッグで動かす（時刻・人の行・上の曜日の札へ＝その日へ）。
//     時間を変える＝帯の左右の端をつまむ（15分の目・30分より短くしない）か、直す欄で時刻を選ぶ。変えたら、帯と人の行に契約との差（短い＝灰の −・残業＝赤の ＋）。
//     作業の札を帯へ離す＝そこから1時間を塗る・札を押してから帯をなぞる＝なぞった所を塗る（1人何役）。見る形＝レジだけ／全部の作業／作業ごとの必要と入る。
//     提案＝全員を契約どおりに置いて必要をできるだけ埋める（手で直した帯は残す）。動かす間も、上の差と合計がその場で変わる（窓口に行かない）。
//   2〜4 マスター（必要な人数・人と作業・店と決まり）は、表に打つと自動で保存。5 記録。
//   残り方: 手が止まって 0.7 秒で自動保存（曜日ごとの版・送り番号）。ほかの人が先に直した日は、上書きせずに選ばせる。
//   信頼境界: 窓口の返事も、利用ガイドの本文も、画面に出す前は確かめる前の値。字は textContent だけで出す（HTML として使わない）。ガイドは決まったタグと属性だけを残す。
//   見られる店・名前・時給は、窓口が役割で決めて返す（画面で隠すのは見た目だけ）。
(function () {
  'use strict';
  var CFG = window.APP_CONFIG || {};
  var C = window.ShiftCore, L = window.ShiftLogin, SN = window.SearchNorm || null, PW = window.PopWin;
  var APP_BUILD = 'shift-web-0.7.0'; // 画面の版（ver.js と同じ字。公開のたびに上げる）
  var MIN_LEN = 2;   // 帯のいちばん短い長さ（15分×2＝30分）。端をつまむ・直す欄の時刻で、これより短くしない
  /** 左の目次のいちばん下に、画面と窓口の版（公開の後に、どの版が動いているかを見る所） */
  function showVer() { var e = document.getElementById('verLine'); if (e) e.textContent = '版 ' + APP_BUILD + (A.apiVer ? '・窓口 ' + A.apiVer : ''); }
  var SESSION_KEY = 'gyomu-shift-session-v1', PREF_KEY = 'gyomu-shift-pref-v1';
  var SAVE_WAIT = 700;
  var $ = function (id) { return document.getElementById(id); };
  var T_OPEN = performance.now();
  var PERF = window.__shiftPerf = { build: APP_BUILD, calls: [], frames: [], drops: [], ops: [], openMs: null };
  function mark(name, ms) { PERF.ops.push({ name: name, ms: Math.round(ms * 10) / 10 }); if (PERF.ops.length > 500) PERF.ops.shift(); }

  // ================================================================ 小さな部品
  function h(tag, a) {
    var e = document.createElement(tag);
    if (a) Object.keys(a).forEach(function (k) {
      var v = a[k];
      if (v === undefined || v === null || v === false) return;
      if (k === 'text') e.textContent = v;
      else if (k === 'class') e.className = v;
      else if (k === 'style') Object.keys(v).forEach(function (s) { e.style[s] = v[s]; });
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) add(e, arguments[i]);
    return e;
  }
  function add(e, kid) { if (kid === null || kid === undefined || kid === false) return; if (Array.isArray(kid)) { kid.forEach(function (k) { add(e, k); }); return; } e.appendChild(typeof kid === 'string' || typeof kid === 'number' ? document.createTextNode(String(kid)) : kid); }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function hex(n) { var a = new Uint8Array(n); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join(''); }
  function rid(p) { return (p || '') + Date.now().toString(36) + hex(8); }
  function barId() { return 'b' + hex(6); }
  var H = function (q) { return C.hours(q); };
  var hm = function (t) { return C.hm(t); };
  // ⓘ＝説明は画面に置かず、押して開く（もう一度押す・外を押す・Esc で閉じる）。ホバーでも同じ字（title）。中身は利用ガイドにも
  function info(text, label) { var b = h('button', { type: 'button', class: 'info', 'aria-label': (label || '説明') + '（押すと開く）', 'aria-expanded': 'false', text: 'ⓘ' }); setInfo(b, text); return b; }
  function setInfo(b, text) { if (!b) return; b.setAttribute('data-info', text); b.title = text; b.hidden = !text; if (b.getAttribute('aria-expanded') === 'true') openInfo(b); }
  function closeInfo() { var p = $('infoPop'); if (!p || p.hidden) return; p.hidden = true; if (A.infoBtn) A.infoBtn.setAttribute('aria-expanded', 'false'); A.infoBtn = null; }
  function openInfo(b) {
    var p = $('infoPop'); if (!p) { p = h('div', { class: 'infopop', id: 'infoPop', role: 'note', hidden: true }); document.body.appendChild(p); }
    if (A.infoBtn && A.infoBtn !== b) A.infoBtn.setAttribute('aria-expanded', 'false');
    clear(p); p.appendChild(h('span', { class: 'ip-t', text: b.getAttribute('data-info') || '' })); p.appendChild(h('button', { type: 'button', class: 'ip-x', 'aria-label': '閉じる', text: '×', onclick: function () { var bb = A.infoBtn; closeInfo(); if (bb) bb.focus(); } }));
    p.hidden = false; A.infoBtn = b; b.setAttribute('aria-expanded', 'true');
    var r = b.getBoundingClientRect(), w = Math.min(420, window.innerWidth - 24);
    p.style.maxWidth = w + 'px';
    var left = Math.max(12, Math.min(r.left + window.scrollX - 8, window.scrollX + window.innerWidth - p.offsetWidth - 12));
    p.style.left = left + 'px'; p.style.top = (r.bottom + window.scrollY + 6) + 'px';
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('button.info');
    if (b) { e.preventDefault(); if (A.infoBtn === b) closeInfo(); else openInfo(b); return; }
    if (!(e.target.closest && e.target.closest('#infoPop'))) closeInfo();
  }, true);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && A.infoBtn) { var b = A.infoBtn; closeInfo(); b.focus(); } });
  window.addEventListener('scroll', function (e) { if (A.infoBtn && !(e.target && e.target.id === 'infoPop')) closeInfo(); }, true);
  var toastT = 0;
  function toast(msg, act) {
    var t = $('toast'); clear(t); t.appendChild(h('span', { text: msg }));
    if (act) t.appendChild(h('button', { type: 'button', text: act.label, onclick: function () { t.hidden = true; act.fn(); } }));
    t.hidden = false; placeToast(); clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, act ? 6000 : 3200);
  }
  /** 知らせを、凡例（色と印の見方）と重ならない所に出す: ふだんは下の真ん中・凡例が下に見えているときは、その上 */
  function placeToast() {
    var t = $('toast'), lg = $('legend'); if (t.hidden) return;
    t.style.bottom = '';
    if (!lg || !lg.offsetParent) return;
    var a = t.getBoundingClientRect(), b = lg.getBoundingClientRect();
    if (a.bottom > b.top && a.top < b.bottom && a.right > b.left && a.left < b.right) t.style.bottom = Math.max(22, window.innerHeight - b.top + 8) + 'px';
  }
  window.addEventListener('scroll', placeToast, { passive: true });
  window.addEventListener('resize', placeToast);
  function loadPref() { try { return JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {}; } catch (_) { return {}; } }
  function savePref() { try { localStorage.setItem(PREF_KEY, JSON.stringify({ store: A.code, view: A.view, screen: A.screen, dept: A.dept || '*', open: A.open, totOpen: A.totOpen })); } catch (_) { /* 覚えられない端末では、開いている間だけ */ } }
  /** 表を描き直しても、押していた所（何番目の入力か）へ戻す（Tab で進んだ先も） */
  function redraw(wrap, fn, after) {
    setTimeout(function () {
      var list = function () { return Array.prototype.slice.call(wrap.querySelectorAll('input,select,button')); };
      var k = list().indexOf(document.activeElement);
      fn();
      if (k >= 0) { var el = list()[k]; if (el) el.focus({ preventScroll: true }); }
      if (after) after();
    }, 0);
  }

  // ================================================================ 状態
  var A = {
    session: '', boot: null, code: '', S: null, ctx: null, need: [], week: '', W: null, weeks: {},
    day: 0, view: 'reg', screen: 'shift', sel: null, place: null, placeS: 0, brush: null,
    undo: [], redo: [], dirty: {}, saving: false, conflict: {}, saveTimer: 0, retryTimer: 0,
    mdirty: {}, mtimer: {}, msaving: {}, hist: [], fromGuide: null, w: 20, t0: 0, t1: 96,
    barEls: {}, laneEls: {}, rowEls: {}, strip: {}, sum: null, warn: [], dq: [],
    dept: '', dmap: {}, groups: {}, mine: null, pchip: null, postRows: [], td: {}, pmap: {}, open: {}, totOpen: false, rows: [],
    month: '', mon: null, monP: '', monSel: null,
    pq: {}, ptimer: 0, psaving: false, rules: null, imp: null,   // 月の表: まだ送っていない直し（月|部門 → { 人: { 日: 字 } }）・取り込みの読み方・取り込みの途中
    monMode: 'shift', wq: {}, wtimer: 0, wsaving: false, mprop: false, yq: {}, ytimer: 0, ysaving: false, dutyP: '', dutyEd: false, pname: {}, step: '', stepKey: '', posDirty: '', pl: {},   // yq＝月の表で替えたその日のポジション・dutyP＝担当の表で開いた人。希望（0.4.0）: 月の表で見る物（シフト｜希望）・まだ送っていない希望（店|月 → { 人: { 日: 字 } }）・1か月の提案の途中
  };
  var pref = loadPref();
  A.view = /^(reg|all|each)$/.test(pref.view) ? pref.view : 'all';
  // 部門: 前に開いた部門（'*'＝全部の部門を選んだ）。持ち場ごとの行を開いた部門・週の数のくわしくも覚える
  A.dept = typeof pref.dept === 'string' && /^([A-Za-z0-9_-]{1,24}|\*)$/.test(pref.dept) ? (pref.dept === '*' ? '' : pref.dept) : null;
  if (pref.open && typeof pref.open === 'object') Object.keys(pref.open).forEach(function (k) { if (/^[A-Za-z0-9_-]{1,24}$/.test(k) && pref.open[k] === true) A.open[k] = true; });
  A.totOpen = pref.totOpen === true;
  function can(k) { return !!(A.S && A.S.can && A.S.can[k]); }
  function nextMonday() { var d = new Date(); var m = C.mondayOf(d.getFullYear(), d.getMonth() + 1, d.getDate()); return C.addDays(m, 7); }

  // ================================================================ 窓口
  async function callGAS(action, data, opt) {
    if (!CFG.gasUrl) throw new Error('窓口のアドレスが設定されていません（公開の準備の前）。');
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var stop = setTimeout(function () { if (ctl) ctl.abort(); }, 30000);
    var t0 = performance.now();
    try {
      var res = await fetch(CFG.gasUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: action, data: data || {}, session: A.session }), signal: ctl ? ctl.signal : undefined, credentials: 'omit', cache: 'no-store', keepalive: !!(opt && opt.keepalive) });
      var j = await res.json();
      PERF.calls.push({ action: action, ms: Math.round(performance.now() - t0) });
      if (j && j.version && j.version !== A.apiVer) { A.apiVer = String(j.version).slice(0, 40); showVer(); }
      if (!j || !j.ok) { var e = new Error((j && j.message) || '処理を完了できませんでした。'); e.code = j && j.code; throw e; }
      return j.data;
    } catch (err) {
      if (err && err.name === 'AbortError') { var e2 = new Error('窓口の返事が30秒ありませんでした。少し待ってから、もう一度お試しください。'); e2.code = 'TIMEOUT'; throw e2; }
      if (err && err.code === 'SESSION') { forgetSession(); showLogin('ログインの期限が切れました。もう一度ログインしてください。'); }
      if (err && err.name === 'TypeError') { var e3 = new Error('窓口につながりませんでした。通信を確かめて、もう一度お試しください。'); e3.code = 'NET'; throw e3; }
      throw err;
    } finally { clearTimeout(stop); }
  }
  function retryable(e) { return !!e && (e.code === 'TIMEOUT' || e.code === 'NET' || e.code === 'BUSY'); }

  // ================================================================ ログイン
  function saveSession(s) { try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch (_) { /* 覚えられない端末では、開いている間だけ */ } }
  function loadSession() { try { var s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); return s && typeof s.token === 'string' && s.exp > Date.now() + 60000 ? s : null; } catch (_) { return null; } }
  function forgetSession() { A.session = ''; try { localStorage.removeItem(SESSION_KEY); } catch (_) { /* 無くてよい */ } }
  /** 長い待ち: 画面ぜんたいの幕で押せなくし、0.3 秒を超えたら真ん中にカード1枚（共通の部品のハチ・読み上げもカードが持つ）。
      待ちの字はカードの中だけ（本文の頭に字の行を出さない）。開く前の待ちでも、左のサイドの目次は出しておく */
  var MB = window.Mitsubachi || null, mbWait = null;
  function loading(on, text) {
    var v = $('mbVeil');
    if (mbWait) { mbWait.end(); mbWait = null; }
    clear(v); v.hidden = !on;
    if (!on) return;
    if (!A.S) { A.screen = prefScreen(); renderSide(); }
    if (MB) mbWait = MB.wait(v, { text: text || '読み込み中…' });
    else v.appendChild(h('p', { class: 'vcard', role: 'status', text: text || '読み込み中…' }));
  }
  function showLogin(msg) {
    clear($('tree')); clear($('parts')); $('side').classList.add('nolist'); $('palette').hidden = true;
    document.querySelectorAll('.scr').forEach(function (s) { s.hidden = true; });
    $('loginBox').hidden = false; $('loginErr').textContent = msg || '';
    var box = $('accounts'); clear(box);
    if (CFG.dev && Array.isArray(CFG.devAccounts)) {
      box.appendChild(h('p', { text: '確かめ用（作り物のアカウント）:' }));
      CFG.devAccounts.forEach(function (a) { box.appendChild(h('button', { type: 'button', class: 'btn', 'data-acc': a.key, text: a.label, onclick: function () { startSession(a.token); } })); });
    } else box.appendChild(h('button', { type: 'button', class: 'btn pri', id: 'googleLogin', text: 'Google でログイン', onclick: googleLogin }));
  }
  async function startSession(accessToken) {
    $('loginErr').textContent = ''; loading(true, 'ログインしています…');
    try {
      var d = await callGAS('startSession', { accessToken: accessToken, withStore: true, store: pref.store, week: nextMonday(), month: bootMonth() });
      A.session = d.session;
      saveSession({ token: d.session, exp: d.expiresAt });
      afterBoot(d);
    } catch (e) { $('loginErr').textContent = e.message; }
    finally { loading(false); }
  }
  var clientId = '';
  async function googleLogin() {
    try {
      if (!clientId) { var b = await callGAS('bootstrap', {}); clientId = b.clientId; }
      if (!clientId) throw new Error('ログインの設定（Client ID）が窓口にありません。');
      var mode = L.chooseMode({ ua: navigator.userAgent, standalone: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true, redirectUri: CFG.oauthRedirectUri, origin: location.origin, hasUnsaved: false });
      if (mode.mode === 'redirect') { var st = L.randomState(crypto); L.rememberState(localStorage, st, Date.now()); location.assign(L.buildRedirectUrl(clientId, CFG.oauthRedirectUri, st)); return; }
      await loadGis();
      var tc = google.accounts.oauth2.initTokenClient({ client_id: clientId, scope: 'openid email profile', prompt: 'select_account', callback: function (r) { if (r && r.access_token) startSession(r.access_token); else $('loginErr').textContent = 'ログインできませんでした。'; }, error_callback: function (er) { $('loginErr').textContent = er && er.type === 'popup_failed_to_open' ? 'ログインの窓が開けませんでした。ブラウザの「ポップアップを止める」を外してから、もう一度押してください。' : 'ログインを止めました。'; } });
      tc.requestAccessToken();
    } catch (e) { $('loginErr').textContent = e.message; }
  }
  function loadGis() { return new Promise(function (ok, ng) { if (window.google && google.accounts && google.accounts.oauth2) return ok(); var s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = function () { ok(); }; s.onerror = function () { ng(new Error('Google のログインの部品を読めませんでした。通信を確かめてください。')); }; document.head.appendChild(s); }); }
  async function resume() {
    if (!CFG.dev && location.hash && /access_token|error/.test(location.hash)) {
      var got = L.consumeRedirect(location.hash, localStorage, Date.now());
      history.replaceState(null, '', location.pathname + location.search);
      if (got && got.accessToken) return startSession(got.accessToken);
      if (got && got.error) return showLogin('ログインできませんでした（' + got.error + '）。もう一度お試しください。');
    }
    var s = loadSession();
    if (!s) return showLogin();
    A.session = s.token; loading(true, '読み込み中…');
    try { afterBoot(await callGAS('getBoot', { withStore: true, store: pref.store, week: nextMonday(), month: bootMonth() })); loading(false); }
    catch (e) {
      if (e.code === 'SESSION') { loading(false); return; }
      if (retryable(e)) { loading(true, e.message + '（4 秒後にもう一度）'); setTimeout(resume, 4000); return; }
      loading(false); showLogin(e.message);
    }
  }
  async function logout() { await settle(); await flushAll(); try { await callGAS('endSession', {}); } catch (_) { /* 札を捨てるだけでよい */ } forgetSession(); location.reload(); }
  $('logout').addEventListener('click', logout);

  if (MB && $('mbPick')) MB.picker($('mbPick'), { label: 'ハチ' });
  function afterBoot(d) {
    A.boot = d.boot;
    $('loginBox').hidden = true; $('logout').hidden = false; $('hs').hidden = false;
    $('who').textContent = d.boot.me.label + '（' + d.boot.me.roleLabel + '）';
    var sel = $('store'); clear(sel);
    d.boot.stores.forEach(function (s) { sel.appendChild(h('option', { value: s.code, text: s.name + (d.boot.stores.length > 1 ? '（' + s.roleLabel + '）' : '') })); });
    sel.disabled = d.boot.stores.length < 2;
    if (!d.boot.stores.length || !d.store) { showLogin('見られる店がまだありません。管理者に知らせてください。'); return; }
    A.screen = prefScreen();
    setStore(d.store);
    showScreen(A.screen, { noPush: true });
    if (PERF.openMs === null) { PERF.openMs = Math.round(performance.now() - T_OPEN); PERF.openAt = Math.round(performance.now()); }   // openAt＝頁の読み込みの始めから表が出るまで
    if (/[?&]guide=1\b/.test(location.search)) openGuide();
  }

  // ================================================================ 店・週を読む
  /** 最初に開くのが月の表なら、その月も最初の1往復で受け取る（0.6.0） */
  function bootMonth() { return prefScreen() === 'month' ? C.monthOfDate(nextMonday()) : undefined; }
  function setStore(st) {
    A.S = st; A.code = st.store.code; $('store').value = A.code;
    $('demoBar').hidden = !st.store.demo; $('demoReset').hidden = !(st.store.demo && A.boot && A.boot.me.admin);
    A.deptInit = true;
    A.base = null; A.baseW = null; A.baseKey = 'null';
    rebuildCtx();
    A.weeks = {}; A.undo = []; A.redo = []; A.sel = null; A.place = null; A.brush = null; A.conflict = {}; A.dirty = {}; A.mine = null; A.pchip = null; $('copyRep').hidden = true;
    A.mon = null; A.monP = ''; A.monSel = null; A.imp = null; A.mundo = null; A.yq = {}; A.dutyP = ''; A.dutyEd = false; renderImp();
    if (st.week) { A.week = st.week.week; A.weeks[A.week] = st.week; A.W = st.week; }
    else { A.week = nextMonday(); A.W = null; loadWeek(A.week); }
    if (st.month) { takeMonth(st.month); if (!A.month) A.month = st.month.month; A.monNew = true; }
    savePref();
    applyRole();
    buildIndex();
    prefetch();
  }
  function rebuildCtx() {
    var m = A.S.masters, st = m.store.data;
    if (!m.org) m.org = { data: C.normOrg(null), ver: 0 };   // 前の版の窓口（部門なし）＝既定の部門
    if (!m.pat) m.pat = { data: [], ver: 0 };   // 前の版の窓口（仕事の型なし）＝たたき台
    if (!m.duty) m.duty = { data: [], ver: 0, none: true };   // 前の版の窓口（ポジションなし）＝画面に出さない
    var org = C.normOrg(m.org.data);
    // 会計の時間の式: 店の決まりに無ければ、週の束の店ごとの式（0.3.0）
    var pp = m.params.data, pb = A.S.pos ? A.S.pos.data : null;
    if (pb && pb.svc && !(pp && pp.svc)) pp = Object.assign({}, pp || {}, { svc: pb.svc });
    A.ctx = { store: { code: A.code, open: st.open, close: st.close, reg: st.reg, fsUnits: st.fsUnits, lateAfter: st.lateAfter }, org: org, tasks: C.upgradeTasks(m.tasks.data), staff: C.upgradeStaff(m.staff.data), rules: m.rules.data, pos: pb, P: C.normParams(pp) };
    A.dmap = C.deptMap(org); A.td = C.taskDept(A.ctx.tasks);
    A.pmap = {}; A.ctx.staff.forEach(function (p) { A.pmap[p.id] = p; });
    // シフトは部門ごとに作る（PO 12/17）: 入口は1つの部門。前に開いた部門 → チーフは自分の部門 → 並びの最初の部門。全部の部門（合計）は選んだ人だけ
    var ds = deptChoices().map(function (d) { return d.id; });
    var first = (A.S.depts || []).filter(function (x) { return ds.indexOf(x) >= 0; })[0] || ds[0] || '';
    if (A.deptInit) {   // 店を開いたとき: 前に開いた部門（チーフは自分の部門のときだけ＝店の PC を何人かで使っても、チーフは自分の部門から）
      A.deptInit = false;
      var pd = A.dept;
      if (pd === null || (pd && ds.indexOf(pd) < 0) || (A.S.depts && !(pd && myDept(pd)))) A.dept = first;
    } else if (A.dept === null || (A.dept && ds.indexOf(A.dept) < 0)) A.dept = first;
    if (ds.length < 2) A.dept = first;   // 部門が1つの店は、その部門
    renderDeptSel();
    A.ctx.pat = C.patOf(m.pat.data, org); A.ctx.base = A.base || null; A.ctx.st0 = A.st0 || null;
    A.ctx.duty = C.dutyOf(m.duty.data, A.ctx); A.pname = {};   // ポジション（0.5.0）: 頭の作業は、ポジションの名前で出す
    Object.keys(A.ctx.duty).forEach(function (k) { A.ctx.duty[k].pos.forEach(function (x) { A.pname[x.ts[0]] = x.name; }); });
    syncNeed(true);
    A.t0 = Math.max(0, st.open - 4); A.t1 = Math.min(96, st.close + 4);
  }
  /**
   * いまの週の客の数と必要な人数（0.3.0）: 週の束の予測があれば、その週の日ごとの見込み（昨年の同じ時期 × 直近の伸び・催事の日）。
   * 週・店・催事の日が替わったときだけ数え直す（描くたびには数えない）
   */
  function syncNeed(force) {
    var ev = (A.S.masters.events && A.S.masters.events.data) || {};
    var key = A.code + '|' + A.week + '|' + (A.evRev || 0);
    if (!force && key === A.needKey) return;   // 月の表の人時が替わったときは syncBase が A.needKey を消す
    A.needKey = key;
    A.wp = C.weekPos(A.S.pos ? A.S.pos.data : null, A.S.fc || null, C.isWeek(A.week) ? A.week : nextMonday(), ev);
    A.ctx.pos = A.wp.pos;
    // 型の部門（生鮮・日配・グロ）: 1日の人時に、予測で替えた日の増減を掛ける（曜日の差は 8 週の平均から）
    A.ctx.pos0 = A.S.pos ? A.S.pos.data : null; A.ctx.dayF = C.weekDayF(A.ctx.pos0, A.wp);
    needAll();
  }
  /** 催事の日を替える（店長・本部・見本の店）: 押したらすぐ数え直して描き、裏で保存（1つずつ・同じ送りは1回）。失敗したら元に戻す */
  function toggleEvent(day) {
    if (!A.S.canEv || !day || !day.can) return;
    var m = A.S.masters.events || (A.S.masters.events = { data: {}, ver: 0 });
    var data = Object.assign({}, m.data || {}), before = Object.assign({}, m.data || {}), next = !day.ev;
    if (next === day.cal) delete data[day.date]; else data[day.date] = next ? 1 : 0;   // 暦と同じになるなら店の決めを消す
    m.data = data; A.evRev = (A.evRev || 0) + 1; syncNeed();
    redrawForEvent();
    var code = A.code, own = Object.prototype.hasOwnProperty.call(data, day.date), send = { store: code, date: day.date, on: own ? data[day.date] === 1 : null, opId: rid('e') };
    setSave('busy', '保存中…');
    A.evQ = (A.evQ || Promise.resolve()).then(function () {
      return callGAS('saveEvents', send).then(function (r) {
        if (A.code !== code) return;
        m.ver = r.ver; setSave('ok', '✓ 自動保存 ' + nowHm());
      }).catch(function (e) {
        if (A.code !== code) return;
        m.data = before; A.evRev++; syncNeed(); redrawForEvent();
        setSave('ng', '⚠ 催事の日を保存できませんでした');
        toast(e.message);
      });
    });
  }
  function redrawForEvent() { if (A.screen === 'need') drawNeedFig(master('rules').data); else if (A.screen === 'shift') renderShift(); }
  /** 見込みの出どころの字（例: 昨年の同じ曜日 12/22（月）× 直近の伸び 1.04・チラシの日） */
  function evText(wd) {
    if (!wd || !wd.s) return '直近8週の平均';
    return wd.s + (wd.p && wd.p.length ? '・' + wd.p.join('・') + 'の日' : '') + (wd.own ? (wd.ev ? '・店で催事の日にした' : '・店で催事をやめた') : '');
  }
  function needAll() { A.need = C.needWeek(A.ctx); A.bn = {}; A.need.forEach(function (nd) { Object.keys(C.blankNeed(nd)).forEach(function (k) { A.bn[k] = true; }); }); }
  /** 型の部門の1日の人時の元（月の表から置いた帯の人時）。週を読んだとき・店を開いたときだけ数え直す（帯を動かしても必要は揺れない） */
  function syncBase() {
    if (!A.ctx || A.baseW === A.W) return;
    A.baseW = A.W; A.base = A.W ? C.patBase(A.W.days, A.ctx) : null; A.st0 = A.W ? C.patStarts(A.W.days, A.ctx) : null;
    var key = JSON.stringify([A.base, A.st0]); if (key === A.baseKey) return;
    A.baseKey = key; A.ctx.base = A.base; A.ctx.st0 = A.st0; A.needKey = null;   // 必要は続く syncNeed で数え直す
  }
  /** 選べる部門（並びは店の部門の順）: 使う部門で人か持ち場か必要な人数がある部門・使わない部門でも人がいる部門 */
  function deptChoices() {
    var rules = A.ctx.rules || [];
    return A.ctx.org.depts.filter(function (d) {
      var ppl = A.ctx.staff.some(function (p) { return !p.off && C.deptsOf(p, A.td).indexOf(d.id) >= 0; });
      if (d.off) return ppl;
      return ppl || A.ctx.tasks.some(function (t) { return !t.off && deptOfT(t) === d.id; }) || rules.some(function (r) { return r.task === C.BLANK + d.id; });
    });
  }
  function postName(t, no) { return (A.pname && A.pname[t.id]) || C.postLabel(t, no); }
  function activeTasks() { return A.ctx.tasks.filter(function (t) { return !t.off; }); }
  // ---- 部門（窓口が毎回確かめる。画面は押せる所を絞るだけ）
  function deptOfP(p) { return (p && p.dept) || 'reg'; }
  function deptOfT(t) { return (t && t.dept) || 'reg'; }
  function deptList() { return A.ctx.org.depts.filter(function (d) { return !d.off; }); }
  function deptOrder() { var o = {}; A.ctx.org.depts.forEach(function (d, i) { o[d.id] = i; }); return o; }
  function deptName(id) { var d = A.dmap[id]; return d ? d.name : id; }
  function myDept(id) { return !A.S.depts || A.S.depts.indexOf(id) >= 0; }
  /** その人の帯をいまの表に置けるか（部門の表＝その部門に出る人で、その部門のチーフか店長。全部の部門＝その人の部門） */
  function canP(p) {
    if (!can('edit') || !p || p.masked) return false;
    if (p.guest) return myDept(p.gd) && (!A.dept || p.gd === A.dept);
    return A.dept ? myDept(A.dept) && C.deptsOf(p, A.td).indexOf(A.dept) >= 0 : myDept(deptOfP(p));
  }
  /** 帯の部門（本部応援・ほかの部門に出る人・持ち場が空欄の帯も） */
  function barDeptOf(b) { return C.barDept(b, A.pmap[b.st], A.td); }
  /** その帯を直せるか（窓口も同じに確かめる）: 帯の部門のチーフか店長・部門の表ではその部門の帯だけ */
  function canBar(b) {
    if (!b || !can('edit')) return false;
    var p = A.pmap[b.st]; if (p && p.masked) return false;
    var bd = barDeptOf(b);
    return myDept(bd) && (!A.dept || bd === A.dept);
  }
  function viewTasks() { var ts = activeTasks(); return A.dept ? ts.filter(function (t) { return deptOfT(t) === A.dept; }) : ts; }
  /** 部門の選び（シフト・持ち場の表・必要な人数・人と作業の上にある全部）。部門ごとが入口・全部の部門（合計）は最後。1つだけなら出さない */
  function renderDeptSel() {
    var ds = deptChoices();
    if (A.dept && !ds.some(function (d) { return d.id === A.dept; })) A.dept = ds.length ? ds[0].id : '';
    document.querySelectorAll('select.deptsel').forEach(function (s) {
      clear(s);
      ds.forEach(function (d) { s.appendChild(h('option', { value: d.id, text: d.name + (A.S.depts && myDept(d.id) ? '（直せる）' : '') })); });
      if (ds.length > 1) s.appendChild(h('option', { value: '', text: '全部の部門（合計）' }));
      s.value = A.dept;
      var dd = A.dept && A.dmap[A.dept]; s.style.boxShadow = dd ? 'inset 5px 0 0 ' + dd.color : '';
    });
    document.querySelectorAll('.dfld').forEach(function (x) { x.hidden = ds.length < 2; });
  }
  document.addEventListener('change', function (e) {
    if (!e.target.classList || !e.target.classList.contains('deptsel') || !A.S) return;
    var t0 = performance.now();
    A.dept = e.target.value; A.sel = null; A.brush = null; A.place = null; A.pchip = null; $('copyRep').hidden = true;
    savePref(); renderDeptSel(); renderChips();
    if (A.screen === 'shift') renderShift(); else showScreen(A.screen, { noPush: true, keepScroll: true });
    mark('部門を替える', performance.now() - t0);
  });
  function taskOf(id) { for (var i = 0; i < A.ctx.tasks.length; i++) if (A.ctx.tasks[i].id === id) return A.ctx.tasks[i]; return null; }
  function staffOf(id) { return (A.pmap && A.pmap[id]) || guestOf(id); }
  /** 本部応援（名簿に無い・その日だけ）の行の人: 帯の g から作る（その日の帯にいる時だけ） */
  function guestOf(id) {
    if (!id || !C.GUEST_RE.test(id) || !A.W) return null;
    var bs = A.W.days[A.day] || [];
    for (var i = 0; i < bs.length; i++) if (bs[i].st === id && bs[i].g) return { id: id, name: bs[i].g.n, cls: '本部応援', guest: true, gd: bs[i].g.d, dept: bs[i].g.d, jobs: [], avail: null, contract: null };
    return null;
  }
  async function loadWeek(week) {
    var code = A.code;
    if (A.weeks[week]) { A.W = A.weeks[week]; renderShift(); return; }
    A.W = null; renderShift();
    try {
      var w = await callGAS('getWeek', { store: code, week: week });
      if (A.code !== code) return;
      A.weeks[week] = w;
      if (A.week === week) { A.W = w; renderShift(); }
    } catch (e) {
      if (A.week !== week) return;
      if (MB && retryable(e)) { var n = $('notice'); clear(n); n.removeAttribute('data-k'); n.hidden = false; MB.error(n, { title: '週を読めませんでした', text: e.message, retryLabel: 'もう一度', onRetry: function () { clear(n); n.hidden = true; loadWeek(week); }, place: 'inline' }); }
      else showNotice(e.message, [{ label: 'もう一度', fn: function () { $('notice').hidden = true; loadWeek(week); } }]);
    }
  }
  function prefetch() {
    var code = A.code;
    [C.addDays(A.week, -7), C.addDays(A.week, 7)].forEach(function (wk) {
      if (A.weeks[wk]) return;
      callGAS('getWeek', { store: code, week: wk }).then(function (w) { if (A.code === code && !A.weeks[wk]) A.weeks[wk] = w; }).catch(function () { /* 先読みは失敗してよい */ });
    });
  }
  $('store').addEventListener('change', async function () {
    var code = this.value, me = this; await flushAll();
    loading(true, '店を開いています…');
    try { pushHist(); setStore(await callGAS('getStore', { store: code, week: A.week, month: A.screen === 'month' ? A.month || monthDefault() : undefined })); showScreen(A.screen, { noPush: true }); }
    catch (e) { toast(e.message); me.value = A.code; }
    finally { loading(false); }
  });
  async function goWeek(k) { await flush(); pushHist(); A.week = C.addDays(A.week, 7 * k); A.undo = []; A.redo = []; A.sel = null; A.conflict = {}; loadWeek(A.week); prefetch(); }
  // 見本の店（架空）を元に戻す（管理者だけ・窓口も確かめる）。直した人・決まり・シフトは消える
  $('demoReset').addEventListener('click', async function () {
    var me = this; if (!A.S || !A.S.store.demo) return;
    function disarm() { me.removeAttribute('data-arm'); me.classList.remove('warn'); me.textContent = '見本を元に戻す'; }
    if (!me.hasAttribute('data-arm')) { me.setAttribute('data-arm', '1'); me.classList.add('warn'); me.textContent = 'もう一度押すと、直した中身を消して最初に戻す'; setTimeout(disarm, 6000); return; }
    disarm();
    await flushAll();
    loading(true, '見本を元に戻しています…');
    try { await callGAS('resetDemo', { opId: rid('r') }); setStore(await callGAS('getStore', { store: A.code, week: A.week })); showScreen(A.screen, { noPush: true }); toast('見本の店を元に戻しました'); }
    catch (e) { toast(e.message); }
    finally { loading(false); }
  });
  $('wPrev').addEventListener('click', function () { goWeek(-1); });
  $('wNext').addEventListener('click', function () { goWeek(1); });

  // ================================================================ 役割で見た目を変える（できるかどうかは窓口が毎回確かめる）
  function applyRole() {
    var ed = can('edit');
    $('acts').hidden = !ed;
    document.body.classList.toggle('ro', !ed);
    renderChips();
  }

  // ================================================================ 画面の行き来（左のサイド・ひとつ前に戻る・TOP）
  // 月の表（出勤の日・1人の月）は、窓口の getMonth を貼ってから出す。それまでは目次・探す欄・直す欄の釦から隠す（試験の手元だけ ?month=1 で出す）
  var MONTH_ON = true;   // 0.2.3 から出す（月の表・出勤の日）
  var SCREENS = [
    { id: 'month', name: '月の表（出勤日）', parts: [['monBand', '月・部門・人'], ['flowM', '入力の流れ'], ['plBox', '採算の見込み'], ['dutyBox', 'ポジションの担当'], ['monWrap', '人×日・1人の月']] },
    { id: 'shift', name: '週の表（時間帯）', parts: [['band', '店・週・曜日・見る形'], ['ghead', '必要・入る・差'], ['gbody', '人と帯'], ['totals', '合計']] },
    { id: 'post', name: '持ち場の表（印刷）', parts: [['postBand', '日・部門・人の札'], ['postWrap', '持ち場と時間']] },
    { id: 'need', name: '必要な人数（作業ごと）', parts: [['needFig', 'レジ（自動・POS から）'], ['h-needAdd', 'POS で出ない作業（足す分）']] },
    { id: 'staff', name: '人と作業', parts: [['sec-tasks', '作業'], ['sec-people', '人（契約・入れる時間）']] },
    { id: 'store', name: '店と決まり', parts: [['card-store', '店の形'], ['card-org', '部門と役目'], ['card-pat', '出勤の置き方と仕事の型'], ['card-params', '待ち・休憩・上限'], ['card-contract', '契約の既定'], ['card-wages', '時給']] },
    { id: 'log', name: '記録', parts: [['logWrap', 'だれが・いつ・何を']] },
    { id: 'help', name: '本部応援（全店）', parts: [['helpWrap', '店ごとの本部応援・確かめ'], ['sec-hqcls', '区分と平均の時給']] }
  ].filter(function (s) { return s.id !== 'month' || MONTH_ON; });
  function prefScreen() { return SCREENS.some(function (s) { return s.id === pref.screen; }) && (pref.screen !== 'help' || seesHelp()) ? pref.screen : 'month'; }
  function screenOf(id) { for (var i = 0; i < SCREENS.length; i++) if (SCREENS[i].id === id) return SCREENS[i]; return SCREENS[0]; }
  function seesLog() { return !!(A.S && (A.S.can.edit || A.S.role === 'hq')); }
  /** 本部応援（全店）を見る人＝本部と管理者（窓口も毎回確かめる） */
  function seesHelp() { return !!(A.boot && A.boot.me && A.boot.me.hq); }
  function screenHidden(id) { return (id === 'log' && !seesLog()) || (id === 'help' && !seesHelp()); }
  function renderSide() {
    var tree = $('tree'); clear(tree); $('side').classList.remove('nolist');
    SCREENS.forEach(function (s, i) {
      if (screenHidden(s.id)) return;
      var on = s.id === A.screen;
      tree.appendChild(h('a', { href: '#' + s.id, class: on ? 'on' : '', 'aria-current': on ? 'page' : null, onclick: function (e) { e.preventDefault(); showScreen(s.id); closeMenu(); } }, h('span', { class: 'no', text: String(i + 1) }), s.name, !on && s.id === 'store' && shapeTodo() ? h('span', { class: 'todo', text: '確かめる' }) : null, on ? h('span', { class: 'here', text: 'いまここ' }) : null));
    });
    var parts = $('parts'); clear(parts);
    screenOf(A.screen).parts.forEach(function (p) {
      if (p[0] === 'card-wages' && !can('money')) return;
      parts.appendChild(h('a', { href: '#' + p[0], hidden: /^(dutyBox|plBox)$/.test(p[0]) && $(p[0]).hidden, text: p[1], onclick: function (e) { e.preventDefault(); goPart(p[0]); closeMenu(); } }));
    });
    $('palette').hidden = !can('edit') || A.screen !== 'shift';
  }
  /** 画面の中の所へ。o.noPush＝画面を替えた直後（戻るは1回で元の画面へ） */
  function goPart(id, o) {
    var el = $(id); if (el && el.hidden && /^(dutyBox|plBox)$/.test(id)) el = $('monBand'); if (!el) return;
    if (!(o && o.noPush)) pushHist();
    el.scrollIntoView({ block: 'start', behavior: 'instant' });
    el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit');
  }
  function flash(el) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); setTimeout(function () { el.classList.remove('flash'); }, 10500); }
  function showScreen(id, o) {
    o = o || {};
    if (screenHidden(id)) id = 'month';
    if (!o.noPush) pushHist();
    if (A.screen !== id) { flushMasters(); flushPlan(); flushHqCls(); }
    A.screen = id; savePref();
    $('loginBox').hidden = true;
    document.querySelectorAll('.scr').forEach(function (s) { s.hidden = s.id !== 'scr-' + id; });
    renderSide();
    if (id === 'shift') renderShift();
    else if (id === 'month') renderMonth();
    else if (id === 'post') renderPost();
    else if (id === 'need') renderNeed();
    else if (id === 'staff') renderStaff();
    else if (id === 'store') renderStoreForm();
    else if (id === 'log') renderLog();
    else if (id === 'help') renderHelp();
    if (!o.keepScroll) window.scrollTo(0, 0);
  }
  /** x.dept＝部門も戻す（採算の札から部門へ入ったとき） */
  function pushHist(x) {
    if (!A.boot) return;
    A.hist.push({ dept: x && x.dept, screen: A.screen, day: A.day, week: A.week, month: A.month, monP: A.monP, y: window.scrollY, gy: $('gridwrap').scrollTop, gx: $('gridwrap').scrollLeft });
    if (A.hist.length > 50) A.hist.shift();
    $('back').disabled = false;
  }
  $('back').addEventListener('click', function () {
    var x = A.hist.pop(); $('back').disabled = !A.hist.length;
    if (!x) return;
    A.day = x.day; A.month = x.month || A.month; A.monP = x.monP || ''; A.monSel = null;
    if (x.dept !== undefined && x.dept !== A.dept) { A.dept = x.dept; savePref(); renderDeptSel(); renderChips(); }
    if (x.week !== A.week) { A.week = x.week; A.sel = null; loadWeek(A.week); }
    showScreen(x.screen, { noPush: true, keepScroll: true });
    window.scrollTo(0, x.y); $('gridwrap').scrollTop = x.gy; $('gridwrap').scrollLeft = x.gx;
  });
  $('toTop').addEventListener('click', function () { pushHist(); window.scrollTo(0, 0); $('gridwrap').scrollTop = 0; $('side').scrollTop = 0; });
  $('menu').addEventListener('click', function () { var o = !$('side').classList.contains('open'); $('side').classList.toggle('open', o); this.setAttribute('aria-expanded', String(o)); });
  function closeMenu() { $('side').classList.remove('open'); $('menu').setAttribute('aria-expanded', 'false'); }

  // ================================================================ 1 シフトを作る: 描く
  function dayBars(d) { return (A.W && A.W.days[d]) || []; }
  /** 表の人の行: 部門の表＝その部門の人 → ほかの部門から入る人（できる持ち場・ほかにも出る部門）→ その日の本部応援。全部の部門＝部門の並び */
  function people() {
    var used = {}, X = A.dept;
    if (A.W) A.W.days.forEach(function (bars) { bars.forEach(function (b) { used[b.st] = true; }); });
    var o = deptOrder(), list = A.ctx.staff.filter(function (p) { return (!p.off || used[p.id]) && (!X || C.deptsOf(p, A.td).indexOf(X) >= 0); });
    if (X) list = list.filter(function (p) { return deptOfP(p) === X; }).concat(list.filter(function (p) { return deptOfP(p) !== X; }));
    else list = list.map(function (p, i) { return [p, i]; }).sort(function (a, b) { return ((o[deptOfP(a[0])] || 0) - (o[deptOfP(b[0])] || 0)) || a[1] - b[1]; }).map(function (x) { return x[0]; });
    var seen = {};
    dayBars(A.day).forEach(function (b) { if (b.g && !seen[b.st] && (!X || b.g.d === X)) { seen[b.st] = true; var g = guestOf(b.st); if (g) list.push(g); } });
    return list;
  }
  /** 部門の時間の幅（表の灰色の外）: 時間を決めた部門＝その時間・決めていない部門（レジ）＝店の営業時間 */
  function spanOf(id) { return C.deptSpan(A.dmap[id], A.ctx.store); }
  /**
   * 表の時刻の幅: レジ（時間を決めない部門）＝営業時間の前後1時間（前のまま）・ほかの部門＝部門の時間（7:00 からなど）・全部の部門＝全部を含む。
   * その週に表の人の帯がはみ出していれば広げる（帯を切らない）
   */
  function viewRange() {
    var st = A.ctx.store, X = A.dept;
    function sp(id) { var dp = A.dmap[id]; return dp && (dp.from !== null || dp.to !== null) ? C.deptSpan(dp, st) : [Math.max(0, st.open - 4), Math.min(96, st.close + 4)]; }
    var r = X ? sp(X) : null;
    if (!r) deptChoices().forEach(function (d) { var q = sp(d.id); r = r ? [Math.min(r[0], q[0]), Math.max(r[1], q[1])] : q; });
    if (!r) r = [Math.max(0, st.open - 4), Math.min(96, st.close + 4)];
    var s = r[0], e = r[1], ps = {};
    people().forEach(function (p) { ps[p.id] = true; });
    if (A.W) A.W.days.forEach(function (bs) { bs.forEach(function (b) { if (ps[b.st] || (b.g && (!X || b.g.d === X))) { s = Math.min(s, b.s); e = Math.max(e, b.e); } }); });
    return [Math.max(0, Math.floor(s / 4) * 4), Math.min(96, Math.ceil(e / 4) * 4)];
  }
  function layoutW() {
    var rg = viewRange(); A.t0 = rg[0]; A.t1 = rg[1];
    var wrap = $('gridwrap'), n = A.t1 - A.t0, narrow = window.innerWidth <= 760, lc = narrow ? 128 : 236;
    var avail = (wrap.clientWidth || (window.innerWidth - 300)) - lc - 4;
    A.w = Math.max(narrow ? 12 : 14, Math.min(44, Math.floor(avail / n)));
    document.documentElement.style.setProperty('--lcW', lc + 'px');
    return lc;
  }
  function sizeWrap(id) {
    var wrap = $(id || 'gridwrap');
    wrap.style.setProperty('--wrapW', wrap.clientWidth + 'px');   // 横に送っても、区切りの字・すぐ下の1日は見える幅に残す（.pgl・.mdp）
    if (window.innerWidth <= 760) { wrap.style.maxHeight = ''; return; }
    var top = wrap.getBoundingClientRect().top + window.scrollY;
    wrap.style.maxHeight = Math.max(260, window.innerHeight - top - 10) + 'px';
  }
  function renderShift() {
    if (A.screen !== 'shift' || !A.S) return;
    var t0p = performance.now();
    syncBase(); syncNeed();
    renderBand(); renderFlow();
    var lc = layoutW(), n = A.t1 - A.t0, w = A.w, g = $('grid');
    var cols = $('cols'); clear(cols);
    cols.appendChild(h('col', { style: { width: lc + 'px' } }));
    A.segs = []; for (var a0 = A.t0; a0 < A.t1;) { var b0 = Math.min(A.t1, (Math.floor(a0 / 4) + 1) * 4); A.segs.push([a0, b0]); a0 = b0; }
    A.segs.forEach(function (sg) { cols.appendChild(h('col', { style: { width: ((sg[1] - sg[0]) * w) + 'px' } })); });
    g.style.width = (lc + n * w) + 'px';
    g.classList.toggle('brush', !!A.brush);
    g.classList.toggle('place', !!A.place);
    g.classList.toggle('vreg', A.view === 'reg');   // レジだけの形: レジ以外の作業の塗りを薄く（帯は作り直さない）
    A.lc = lc;
    var hk = headKey(lc);
    if (hk !== A.headKey || !$('ghead').rows.length) { var th0 = performance.now(); renderHead(); A.headKey = hk; mark('見出しを描く', performance.now() - th0); }   // 見出しは形が変わったときだけ作り直す（置く・動かすたびには作らない）
    g.style.setProperty('--hw', (4 * w) + 'px'); g.style.setProperty('--hoff', (((4 - A.t0 % 4) % 4) * w) + 'px');
    renderBody();
    refreshCalc();
    renderLegend();
    sizeWrap();
    mark('描く', performance.now() - t0p);
  }
  function renderBand() {
    $('wLabel').textContent = C.dayLabel(A.week, 0).replace(/（.）$/, '') + '〜' + C.dayLabel(A.week, 6).replace(/（.）$/, '') + 'の週';
    var days = $('days'); clear(days);
    for (var d = 0; d < 7; d++) {
      (function (d) {
        var wd = A.wp && A.wp.days[d], evOn = !!(wd && wd.ev);   // 催事の日（客の見込みを催事で出す日）は日のタブに「催」
        days.appendChild(h('button', { type: 'button', role: 'tab', class: 'day' + (evOn ? ' evd' : ''), 'data-d': String(d), 'aria-selected': String(d === A.day), title: wd && wd.s ? 'レジの客の見込み: ' + evText(wd) : null, onclick: function () { if (A.day !== d) { pushHist(); A.day = d; A.sel = null; renderShift(); } } },
          h('span', { class: 'dl', text: C.dayLabel(A.week, d) }, evOn ? h('span', { class: 'evb', text: '催', 'aria-label': '催事の日' }) : null), h('span', { class: 'ds', id: 'ds' + d, text: '' }), lateOn() ? h('span', { class: 'lt', id: 'lt' + d, text: '' }) : null));
      })(d);
    }
    var regOk = !A.dept || A.dept === 'reg';
    if (!regOk && A.view === 'reg') A.view = 'all';
    document.querySelectorAll('#views button').forEach(function (b) { b.hidden = b.getAttribute('data-v') === 'reg' && !regOk; b.setAttribute('aria-checked', String(b.getAttribute('data-v') === A.view)); });
    var any = A.W && A.W.days.some(function (b) { return b.length; });
    $('propose').textContent = any ? '提案し直す' : '提案を出す';
    $('propose').title = any ? '手で直した帯は残し、ほかを契約どおりに置き直す' : '全員を契約どおりに置いて、必要な人数をできるだけ埋める';
    $('undo').disabled = !A.undo.length; $('redo').disabled = !A.redo.length;
    renderNotice();
    renderModeHint();
  }
  var SUM = { id: '__sum', name: '合計', color: null };   // 全部の作業の合計の行（入る人数・必要・差）
  function headKey(lc) { return [lc, A.w, A.t0, A.t1, A.view, A.dept, !!A.open[A.dept], JSON.stringify(A.bn), A.ctx.store.open, A.ctx.store.close, JSON.stringify(activeTasks()), JSON.stringify(A.ctx.org.depts)].join('|'); }
  /** 持ち場ごとの行をたたむ部門（レジ以外で持ち場がある部門の表）。たたんでいる間は部門の合計の1行だけ */
  function foldable(X) { return !!X && X !== 'reg' && viewTasks().length > 0; }
  /**
   * 合計の行の数え方 { need: 必要に足す物, cov: 入るに足す物 }。
   * レジ＝前のまま（使う持ち場の合計）・ほかの部門＝入るは部門の合計（持ち場が空欄の帯も）・必要は持ち場の必要＋部門の合計で決めた必要
   */
  function groupOf(X) {
    var ts = activeTasks().filter(function (t) { return !X || deptOfT(t) === X; }).map(function (t) { return t.id; });
    if (X === 'reg') return { need: ts, cov: ts };
    if (X) return { need: (A.bn[C.BLANK + X] ? [C.BLANK + X] : []).concat(ts), cov: [C.BLANK + X] };
    var need = ts.slice(), cov = [];
    deptChoices().forEach(function (d) { if (A.bn[C.BLANK + d.id]) need.push(C.BLANK + d.id); cov.push(C.BLANK + d.id); });
    return { need: need, cov: cov };
  }
  /** 全部の部門のとき: 部門ごとの行（その部門の合計） */
  function deptGroups() {
    var out = [];
    deptChoices().forEach(function (d) { out.push({ id: '__d_' + d.id, name: d.name, color: d.color, dept: d.id, g: groupOf(d.id), grp: true }); });
    return out;
  }
  function viewRows() {
    var all = activeTasks(), ts = viewTasks(), reg = C.regTask(all), rows = [], X = A.dept;
    A.groups = {}; A.groups[SUM.id] = groupOf(X);
    var parts = ts;
    if (!X) { var gs = deptGroups(); if (gs.length > 1) { parts = gs; gs.forEach(function (g) { A.groups[g.id] = g.g; }); } }
    if (A.view === 'reg') { if (reg) rows.push([reg, 'cd']); all.filter(function (t) { return C.modeOf(t) === 'share'; }).forEach(function (t) { rows.push([t, 'sh']); }); return rows; }
    if (foldable(X) && !A.open[X]) parts = [];   // 生鮮などは1持ち場1人が普通＝部門の合計の1行（足りない持ち場は合計の行に印・押すと開く）
    if (A.view === 'all') { rows.push([SUM, 'sum']); parts.forEach(function (t) { rows.push([t, !t.grp && C.modeOf(t) === 'share' ? 'sh' : 'c1']); }); }   // 部門の行・作業の行は1段（入る人数・過不足は地の色）＝数字の段を少なく
    else { rows.push([SUM, 'need'], [SUM, 'cov'], [SUM, 'df']); parts.forEach(function (t) { rows.push([t, 'need'], [t, 'cov'], [t, 'df']); }); }
    return rows;
  }
  /** 見出しの行の部門の時間（灰色の外・必要を数える所） */
  function rowSpan(task) {
    if (task === SUM) { if (A.dept) return spanOf(A.dept); var r = null; deptChoices().forEach(function (d) { var q = spanOf(d.id); r = r ? [Math.min(r[0], q[0]), Math.max(r[1], q[1])] : q; }); return r || [A.ctx.store.open, A.ctx.store.close]; }
    return spanOf(task.grp ? task.dept : deptOfT(task));
  }
  $('ghead').addEventListener('click', function (e) {
    var c = e.target.closest && e.target.closest('.strip span.tk'); if (!c) return;
    var t = Number(c.getAttribute('data-t')), X = A.dept; if (!foldable(X)) return;
    if (!A.open[X]) toggleFold();
    viewTasks().forEach(function (tk) { var row = A.strip[tk.id]; if (!row) return; var cells = row.c1 || row.df; var x = cells && cells[t - A.t0]; if (x && (x.classList.contains('s') || x.classList.contains('s2'))) flash(x); });
  });
  function toggleFold() {
    var X = A.dept; if (!foldable(X)) return;
    var t0 = performance.now();
    if (A.open[X]) delete A.open[X]; else A.open[X] = true;
    savePref(); A.headKey = null; renderShift();
    mark('持ち場ごとを開く', performance.now() - t0);
  }
  var KLABEL = { need: '必要', cov: '入る', df: '差', c1: '入る', sh: 'レジの余り' };
  /** 見出しの左の字: 1行の行は「必要・入る・差」など。2行の行は、ますの段と同じ高さに段の名前を積む */
  function rowKey(task, k) {
    var share = task !== SUM && !task.grp && C.modeOf(task) === 'share', reg = task !== SUM && task.kind === 'reg';
    if (k === 'cd') return h('span', { class: 'kk st2' }, h('span', { text: '入る' }), h('span', { text: reg ? '差・＋は応援' : '差' }));
    if (k === 'sum') return h('span', { class: 'kk st2' }, h('span', { text: '入る' }), h('span', { text: '差' }));
    return h('span', { class: 'kk', text: share && k === 'need' ? '受けたい' : share && k === 'df' ? KLABEL.sh : KLABEL[k] });
  }
  function renderHead() {
    var head = $('ghead'); clear(head);
    var n = A.t1 - A.t0, w = A.w, st = A.ctx.store;
    var axr = h('tr', { class: 'axis' }, h('th', { class: 'lc', scope: 'col', text: '人（日と週の 実働/契約）' }));
    A.segs.forEach(function (sg) { axr.appendChild(h('th', { scope: 'col', class: 'hr' + (sg[0] % 4 ? ' part' : ''), text: sg[0] % 4 ? '' : (sg[0] / 4) + '時' })); });
    head.appendChild(axr);
    A.strip = {};
    viewRows().forEach(function (r) {
      var task = r[0], k = r[1], named = k === 'df' || k === 'need' || k === 'cd' || k === 'sum' || k === 'c1' || k === 'sh';
      var share = task !== SUM && !task.grp && C.modeOf(task) === 'share';
      var fo = task === SUM && foldable(A.dept) ? h('button', { type: 'button', class: 'fold', 'aria-expanded': String(!!A.open[A.dept]), title: '持ち場ごとの行を' + (A.open[A.dept] ? 'たたむ' : '開く'), onclick: toggleFold, text: (A.open[A.dept] ? '▼' : '▶') + ' 持ち場ごと（' + viewTasks().length + '）' }) : null;
      var nm = task === SUM ? [h('b', { class: 'snm', text: A.dept ? deptName(A.dept) + 'の合計' : '合計' }), fo] : task.grp ? [h('span', { class: 'sw dsw', style: { background: task.color } }), h('b', { class: 'tn', text: task.name, title: task.name + '（部門の持ち場の合計）' })] : [h('span', { class: 'sw', style: { background: task.color } }), h('span', { class: 'tn', text: task.name, title: task.name + (share ? '（兼務＝人を置かず、レジの余りで受ける）' : '') }), share ? h('span', { class: 'shtag', text: '兼務' }) : null];
      var th = h('th', { class: 'lc', scope: 'row' }, h('div', { class: 'ndl' }, named ? nm : '', rowKey(task, k)));
      var lines = k === 'cd' || k === 'sum' ? 2 : 1;
      var strip = h('div', { class: 'strip' + (k === 'df' || k === 'c1' || k === 'sh' ? ' ' + k : k === 'cd' ? ' cd' : k === 'sum' ? ' sum' : ''), style: { gridTemplateColumns: 'repeat(' + n + ',' + w + 'px)' } });
      var cells = [], rsp = rowSpan(task);
      for (var t2 = A.t0; t2 < A.t1; t2++) {
        var sp = h('span', { class: (t2 % 4 === 0 ? 'h0' : '') + (t2 < rsp[0] || t2 >= rsp[1] ? ' closed' : ''), 'data-t': String(t2) });
        if (lines > 1) { sp._l = []; for (var q = 0; q < lines; q++) { var ln = document.createElement(q ? 'i' : 'b'); sp.appendChild(ln); sp._l.push(ln); } }
        strip.appendChild(sp); cells.push(sp);
      }
      (A.strip[task.id] = A.strip[task.id] || {})[k] = cells;
      head.appendChild(h('tr', { class: 'nd' + (k === 'df' ? ' dfrow' : k === 'cd' ? ' cdrow' : k === 'sum' ? ' sumrow' : '') }, th, h('th', { class: 'ax', colspan: A.segs.length }, strip)));
    });
    // 縦に積んだ見出しの行を、それぞれの高さで上に残す
    //   高さを先に全部読んでから書く（読む・書くを交互にすると、行ごとに並べ直しが走る）
    var hs = Array.prototype.map.call(head.rows, function (row) { return row.getBoundingClientRect().height || (row.className === 'axis' ? 25 : 21); }), top = 0;
    Array.prototype.forEach.call(head.rows, function (row, i) { Array.prototype.forEach.call(row.cells, function (c) { c.style.top = top + 'px'; }); top += hs[i]; });
  }
  function renderBody() {
    var body = $('gbody'); clear(body);
    A.barEls = {}; A.laneEls = {}; A.rowEls = {};
    var n = A.t1 - A.t0, w = A.w, st = A.ctx.store, d = A.day, bars = dayBars(d);
    if (!A.W) { body.appendChild(h('tr', null, h('th', { class: 'lc' }), h('td', { class: 'lane msg', colspan: A.segs.length }, h('span', { class: 'loading' }, h('span', { class: 'spin' }), '週を読み込み中…')))); return; }
    var ps = people(), prevG = null, X = A.dept;
    if (!ps.length) { body.appendChild(h('tr', null, h('th', { class: 'lc' }), h('td', { class: 'lane msg', colspan: A.segs.length, text: '人がまだいません。「人と作業」で人を入れます。' }))); if (canAddGuest()) body.appendChild(guestRow()); return; }
    ps.forEach(function (p) {
      var home = p.guest ? p.gd : deptOfP(p);
      var lane = h('td', { class: 'lane', 'data-pid': p.id, colspan: A.segs.length });
      var sp = spanOf(X || home);   // 部門の時間（レジは営業時間）の外は灰色
      if (sp[0] > A.t0) lane.appendChild(h('div', { class: 'cz', style: { left: '0', width: ((Math.min(sp[0], A.t1) - A.t0) * w) + 'px' } }));
      if (A.t1 > sp[1]) lane.appendChild(h('div', { class: 'cz', style: { left: ((Math.max(sp[1], A.t0) - A.t0) * w) + 'px', width: ((A.t1 - Math.max(sp[1], A.t0)) * w) + 'px' } }));
      if (!p.masked && !p.guest) {
        var av = C.availOf(p, d);
        if (!av) lane.appendChild(h('div', { class: 'na', style: { left: '0', width: (n * w) + 'px' } }));
        else {
          var a0 = Math.max(av[0], A.t0), a1 = Math.min(av[1], A.t1);
          if (a1 > a0) lane.appendChild(h('div', { class: 'avw', title: p.name + 'さん 入れる時間 ' + hm(av[0]) + '〜' + hm(av[1]), style: { left: ((a0 - A.t0) * w) + 'px', width: ((a1 - a0) * w) + 'px' } }));
          if (av[0] > A.t0) lane.appendChild(h('div', { class: 'na', style: { left: '0', width: ((Math.min(av[0], A.t1) - A.t0) * w) + 'px' } }));
          if (av[1] < A.t1) lane.appendChild(h('div', { class: 'na', style: { left: ((Math.max(av[1], A.t0) - A.t0) * w) + 'px', width: ((A.t1 - Math.max(av[1], A.t0)) * w) + 'px' } }));
        }
      }
      A.laneEls[p.id] = lane;
      // 行のまとまり: 全部の部門＝部門ごと・部門の表＝その部門の人 → ほかの部門から入る人 → 本部応援（この日だけ）
      var grp = p.guest ? 'g' : X ? (home === X ? '' : 'x') : home, first = grp !== prevG && !(X && grp === ''); prevG = grp;
      var dp0 = A.dmap[home], dn = !first ? null : grp === 'g' ? '本部応援（この日だけ）' : grp === 'x' ? 'ほかの部門から入る人' : dp0 ? dp0.name : null;
      var tr = h('tr', { 'data-pid': p.id, 'data-dept': home, class: (p.off ? 'off' : '') + (first ? ' dstart' : '') + (p.guest ? ' guest' : '') + (grp === 'x' ? ' xrow' : '') + (can('edit') && !canP(p) ? ' lock' : ''), style: { '--dc': grp === 'x' || grp === 'g' ? '#94a3b8' : dp0 ? dp0.color : '#888' } }, h('th', { class: 'lc', scope: 'row', 'data-dn': dn }), lane);
      A.rowEls[p.id] = tr;
      body.appendChild(tr);
      bars.forEach(function (b) { if (b.st === p.id) lane.appendChild(barEl(b)); });
      if (A.place === p.id) lane.appendChild(h('div', { class: 'ghost', id: 'ghost' }));
      if (A.sel && bars.some(function (b) { return b.id === A.sel && b.st === p.id; })) body.appendChild(detailRow(p));
    });
    if (canAddGuest()) body.appendChild(guestRow());
  }
  function barEl(b) {
    var el = h('div', { class: 'bar' + (b.fix ? '' : ' auto') + (A.sel === b.id ? ' sel' : ''), 'data-id': b.id, tabindex: '0', role: 'button' });
    drawBar(el, b);
    A.barEls[b.id] = el;
    return el;
  }
  function drawBar(el, b) {
    var w = A.w; clear(el);
    el.style.left = ((b.s - A.t0) * w) + 'px'; el.style.width = Math.max(4, (b.e - b.s) * w - 1) + 'px';
    var names = [], bd = barDeptOf(b), dpb = A.dmap[bd], oth = !!A.dept && bd !== A.dept;
    // 持ち場が空欄の帯＝部門の名前と色（赤や「?」にしない）。ほかの部門の帯＝薄く・頭に部門の名前（押すとその部門の表へ）
    b.segs.forEach(function (g) { var t = g.t ? taskOf(g.t) : null; var nm = g.h ? '手伝い' : g.t ? (t ? postName(t, g.no) : '?') : ''; if (nm && names.indexOf(nm) < 0) names.push(nm); var gw = (g.e - g.s) * w; el.appendChild(h('div', { class: 'sg' + (t && t.kind !== 'reg' ? ' nr' : '') + (g.t ? '' : ' blank') + (g.h ? ' hp' : ''), title: g.h ? '手伝い ' + hm(g.s) + '〜' + hm(g.e) + '（作る量が下がった後・品出し・パック・片付け・ほかの部門・レジへ。数えない）' : null, style: { width: gw + 'px', backgroundColor: t ? t.color : !g.t && dpb ? dpb.color : '#64748b' } }, g.h && gw >= 40 ? h('span', { class: 'hpt', text: '手伝い' }) : null)); });
    if (!names.length || oth || b.segs.some(function (g) { return !g.t; })) names.unshift(dpb ? dpb.name : '');
    var p = staffOf(b.st), ed = canBar(b);
    el.classList.toggle('oth', oth);
    if (oth) el.title = (dpb ? dpb.name : '') + 'の帯（押すと' + (dpb ? dpb.name : '') + 'の表へ）';
    else el.removeAttribute('title');
    if (b.bl) el.appendChild(h('div', { class: 'bk' + (ed ? ' mv' : ''), title: '休憩 ' + hm(b.b) + '〜' + hm(b.b + b.bl) + '（この間は数えない）' + (ed ? '。つかむと休憩だけを動かす' : ''), style: { left: ((b.b - b.s) * w) + 'px', width: (b.bl * w) + 'px' } }, b.bl * w >= 34 ? '休憩' : b.bl * w >= 16 ? '休' : ''));   // 休憩は作業の色を見せない（凡例の休憩と同じ縞）
    var mk = markText(b);
    el.appendChild(h('span', { class: 'lb', text: oth ? names.join('・') + ' ' + hm(b.s) + '–' + hm(b.e) : hm(b.s) + '–' + hm(b.e) + ' ' + names.join('・') }, mk ? h('span', { class: 'mk', text: mk }) : null));
    el.classList.toggle('lk', can('edit') && !ed && !oth);
    if (ed) { el.appendChild(h('div', { class: 'rh l', 'data-side': 'l', title: '始めを動かす' })); el.appendChild(h('div', { class: 'rh r', 'data-side': 'r', title: '終わりを動かす' })); }
    el.setAttribute('aria-label', (p ? p.name : '') + ' ' + hm(b.s) + '〜' + hm(b.e) + '（休憩 ' + (b.bl * 15) + '分・' + names.join('・') + '）' + (b.fix ? '' : '・提案の帯'));
  }
  /** 役目の印（責任者＝責・点検＝点・教える人＝教。帯の一部だけなら時刻つきは直す欄で） */
  function markText(b) {
    if (!b.marks || !b.marks.length) return '';
    var nm = {}; A.ctx.org.marks.forEach(function (m) { nm[m.id] = m.name.charAt(0); });
    var ks = []; b.marks.forEach(function (m) { if (ks.indexOf(m.k) < 0) ks.push(m.k); });
    return ks.map(function (k) { return nm[k] || k.charAt(0); }).join('');
  }
  function renderLegend() {
    var lg = $('legend'); clear(lg);   // 作業の色は左の「作業の札」と同じ＝ここには出さない
    lg.appendChild(h('li', null, h('i', { class: 'lg-bk' }), '休憩'));
    lg.appendChild(h('li', null, h('i', { class: 'lg-auto' }), '提案の帯（手で直すと実線）'));
    lg.appendChild(h('li', null, h('i', { class: 'lg-av' }), '入れる時間（白）'));
    lg.appendChild(h('li', null, h('i', { class: 'lg-na' }), '入れない時間（斜線）'));
    lg.appendChild(h('li', null, h('i', { class: 'lg-oth' }), 'ほかの部門の帯（薄い・押すとその部門へ）'));
    lg.appendChild(h('li', null, h('i', { class: 'lg-cz' }), '部門の時間の外（灰色）'));
    lg.appendChild(h('li', null, h('span', { class: 'lg-tk' }), ' 合計の行の印＝足りない持ち場がある（押すと持ち場ごとが開く）'));
    lg.appendChild(h('li', null, h('span', { class: 'bd ot', text: '＋1.5h' }), ' 残業'));
    lg.appendChild(h('li', null, h('span', { class: 'bd less', text: '−1.0h' }), ' 契約より短い'));
    lg.appendChild(h('li', null, h('span', { class: 'lg-s', text: '−1' }), ' 足りない'));
    lg.appendChild(h('li', null, h('span', { class: 'lg-o', text: '+1' }), ' 余る（レジの余りは、サービスカウンター・品出し・前出しの応援に回せる）'));
    if (A.view === 'all') lg.appendChild(h('li', null, h('span', { class: 'lg-s', text: '2' }), h('span', { class: 'lg-o', text: '2' }), ' 作業の行＝入る人数（地の色＝足りない／余る）'));
    if (activeTasks().some(function (t) { return C.modeOf(t) === 'share'; })) {
      lg.appendChild(h('li', null, h('span', { class: 'lg-o', text: '1' }), ' 兼務の作業＝レジの余りの人数'));
      lg.appendChild(h('li', null, h('span', { class: 'lg-s', text: '✕' }), ' レジに余りがない（レジの人で受ける）'));
    }
  }

  // ---- 計算して数字を入れる（ドラッグ中も、置いた後も、同じ道。窓口に行かない）
  // 部門を選んでいる間は、その部門の持ち場と人だけで数える（日の帯の「足りない」・合計の字・人件費）
  function shortOf(days, k) { return C.diffDay(A.need[k], C.coverDay(days[k], A.ctx), viewTasks(), A.dept || undefined).shortQ; }
  function scopedSum(sm) {
    if (!A.dept) return sm;
    var out = { persons: sm.persons, days: [], week: { work: 0, over: 0, under: 0, lack: 0, people: 0 } };
    for (var d = 0; d < 7; d++) out.days.push({ work: 0, over: 0, under: 0 });
    Object.keys(sm.persons).forEach(function (id) {
      var p = staffOf(id), x = sm.persons[id]; if (!p || deptOfP(p) !== A.dept) return;
      for (var d2 = 0; d2 < 7; d2++) { if (!x.bars[d2]) continue; var df = x.diff[d2]; if (df > 0) out.days[d2].over += df; else if (df < 0) out.days[d2].under -= df; out.days[d2].work += x.work[d2]; }
      out.week.work += x.total; out.week.over += x.over; out.week.under += x.under; if (x.weekDiff < 0) out.week.lack -= x.weekDiff; if (x.daysIn) out.week.people++;
    });
    return out;
  }
  function refreshCalc(tmp) {
    // tmp: { d, bars }（動かしている間の仮の1日）
    if (!A.W) { clear($('totals')); return; }
    var d = A.day, days = A.W.days;
    if (tmp) { days = days.slice(); days[tmp.d] = tmp.bars; }
    else { A.dq = []; for (var k0 = 0; k0 < 7; k0++) A.dq[k0] = shortOf(days, k0); }
    var bars = days[d];
    var cov = C.coverDay(bars, A.ctx), nd = A.need[d], df = C.diffDay(nd, cov, viewTasks(), A.dept || undefined);
    updateStrip(nd, cov);
    var sm = C.summarize(days, A.ctx);
    A.sum = sm;
    A.warn = C.warnings(days, A.ctx, A.W.wish);   // 希望（0.4.0）があれば、その日の希望が曜日の入れる時間より先
    people().forEach(function (p) { if (p.guest) fillGuest(p, bars); else fillPerson(p, sm.persons[p.id], d); });
    bars.forEach(function (b) { var el = A.barEls[b.id]; if (el) badgeBar(el, b, sm, d, bars); });
    var dq = A.dq.slice(); dq[d] = df.shortQ;
    fillTotals(sm, df, dq, days);
    var late = lateOn();
    for (var k = 0; k < 7; k++) {
      var e = $('ds' + k); if (!e) continue;
      var q = dq[k], txt = days[k].length ? (q ? '足りない ' + H(q) : '足りている') : (q ? '空き ' + H(q) : '');
      if (e.textContent !== txt) e.textContent = txt;
      e.className = 'ds' + (q ? ' bad' : '');
      var lt = $('lt' + k); if (!lt || !late) continue;
      // 遅番（閉店まで残る人＝事務所の帯か、遅番の役目の帯）: 名前・いない日は赤
      var lb = C.lateBars(days[k], A.ctx) || [], lt2 = !days[k].length ? '' : lb.length ? '遅番 ' + lateNames(lb) : '遅番なし';   // 帯の無い日は出さない
      if (lt.textContent !== lt2) lt.textContent = lt2;
      lt.className = 'lt' + (lb.length ? '' : ' bad');
      lt.title = lb.length ? '閉店まで残る人: ' + lb.map(function (b) { var p = staffOf(b.st); return p ? p.name : ''; }).join('・') : 'この日は閉店まで残る人がいません';
    }
  }
  /** 遅番を日の札に出すか（事務所の部門を使う店で、事務所の表か全部の部門） */
  function lateOn() { var od = A.ctx && A.dmap[C.OFFICE]; return !!od && !od.off && (!A.dept || A.dept === C.OFFICE); }
  /** 遅番の人の名前（狭います用）。見本の店の「農産・社員A」の形は、部門がまたがるので「農産」・事務所の人は「社員A」 */
  function lateNames(lb) { var ns = []; lb.forEach(function (b) { var p = staffOf(b.st), x = p ? String(p.name).split('・') : [''], n = p && p.dept !== C.OFFICE ? x[0] : x[x.length - 1]; if (n && ns.indexOf(n) < 0) ns.push(n); }); return ns.length > 2 ? ns.length + '人' : ns.join('・'); }
  /**
   * 見出しの数を入れる（ドラッグの1コマごとにも通る＝字と印だけを替える）。
   * 差＝入る−必要（−＝足りない・＋＝余り。レジの余りは応援に回せる）。部門と作業ごとの1段の行は入る人数だけ（足りない・余りは地の色）。
   * 兼務の作業は差の代わりに、受けられる人数（その作業に入る人＋レジの余り）。0 なら ✕＝レジの人で受ける。
   */
  function shareLeft(nd, cov, tid) {
    var w = (nd.want || {})[tid]; if (!w) return null;
    var reg = C.regTask(A.ctx.tasks), rn = reg ? (nd.by[reg.id] || []) : [], rc = reg ? (cov[reg.id] || []) : [], own = cov[tid] || [], out = [];
    for (var i = 0; i < nd.n; i++) out.push(w[i] ? { v: (own[i] || 0) + Math.max(0, (rc[i] || 0) - (rn[i] || 0)), w: w[i] } : null);
    return out;
  }
  function updateStrip(nd, cov) {
    var st = A.ctx.store, gs = A.groups || {}, tots = {};
    // 合計・部門の行: 入る＝部門の合計（持ち場が空欄の帯も）・必要＝持ち場の必要と部門の合計で決めた必要（兼務の作業の受けたい人数は入れない）
    // 部門の表で持ち場ごとをたたんでいる間は、どれかの持ち場が足りない時間に印（tk）
    var fold = foldable(A.dept) && !A.open[A.dept];
    Object.keys(A.strip).forEach(function (gid) {
      var g = gs[gid]; if (!g) return;
      var x = tots[gid] = { need: [], cov: [], tk: [] }, mk = fold && gid === SUM.id;
      for (var j = 0; j < nd.n; j++) {
        var a = 0, b = 0, tk = false, bk = 0;
        g.need.forEach(function (id) { var v = (nd.by[id] || [])[j] || 0; if (id.charAt(0) === C.BLANK) bk += v; else { a += v; if (mk && v > ((cov[id] || [])[j] || 0)) tk = true; } });
        g.cov.forEach(function (id) { b += (cov[id] || [])[j] || 0; });
        x.need.push(Math.max(a, bk)); x.cov.push(b); x.tk.push(tk);
      }
    });
    Object.keys(A.strip).forEach(function (tid) {
      var s = A.strip[tid], isSum = !!tots[tid], task = isSum ? null : taskOf(tid), share = !!task && C.modeOf(task) === 'share';
      var need = isSum ? tots[tid].need : share ? ((nd.want || {})[tid] || []) : (nd.by[tid] || []), c = isSum ? tots[tid].cov : (cov[tid] || []);
      var left = share ? shareLeft(nd, cov, tid) : null, rsp = isSum ? (tid === SUM.id ? rowSpan(SUM) : spanOf(tid.slice(4))) : task ? spanOf(deptOfT(task)) : [st.open, st.close];
      for (var t = A.t0; t < A.t1; t++) {
        var i = t - A.t0, k = t - nd.t0, inDay = k >= 0 && k < nd.n, open = t >= rsp[0] && t < rsp[1];
        var nv = open && inDay ? (need[k] || 0) : 0, cv = inDay ? (c[k] || 0) : 0, x = cv - nv, dt, dc;
        if (share) { var o = left && inDay ? left[k] : null; dt = !open || !o ? '' : o.v ? String(o.v) : '✕'; dc = !open || !o ? '' : o.v >= o.w ? 'ok' : 's'; }
        else { dt = !open || x === 0 ? '' : (x < 0 ? '−' + (-x) : '+' + x); dc = !open || x === 0 ? '' : x <= -2 ? 's2' : x < 0 ? 's' : 'o'; }
        if (s.need) setCell(s.need[i], nv ? String(nv) : '', share ? 'sh' : '');
        if (s.cov) setCell(s.cov[i], cv ? String(cv) : '', '');
        if (s.df) setCell(s.df[i], dt, dc + (isSum && inDay && tots[tid].tk[k] ? ' tk' : ''));
        // 2段のます（入る／差）: 差が2桁（±10 以上）は符号を書かない＝ますの幅に収める（向きは地の色・押さえると字）。字を切って別の数に見せない
        var d2 = !share && dt && (x >= 10 || x <= -10) ? String(Math.abs(x)) : dt, tp = !share && dc ? (x < 0 ? (-x) + '人足りない' : x + '人余る') : '';
        if (s.cd) { setLines(s.cd[i], [cv ? String(cv) : '', d2], dc); if (s.cd[i].title !== tp) s.cd[i].title = tp; }
        var tk = isSum && inDay && tots[tid].tk[k] ? ' tk' : '';   // 足りない持ち場がある（押すと持ち場ごとが開く）
        if (tk) tp = (tp ? tp + '・' : '') + '足りない持ち場があります（押すと開く）';
        if (s.sum) { setLines(s.sum[i], [open && cv ? String(cv) : '', d2], dc + tk); if (s.sum[i].title !== tp) s.sum[i].title = tp; }
        if (s.c1) setCell(s.c1[i], cv ? String(cv) : '', dc, dc ? (x < 0 ? (-x) + '人足りない' : x + '人余る') : '');   // 数字は入るだけ・足りない／余るは地の色（押さえると字）
        if (s.sh) setCell(s.sh[i], dt, dc);
      }
    });
  }
  function setCell(sp, txt, cls, tip) {
    if (sp.textContent !== txt) sp.textContent = txt;
    if (tip !== undefined && sp.title !== tip) sp.title = tip;
    var base = sp._base; if (base === undefined) base = sp._base = sp.className;
    var c = base + (cls ? ' ' + cls : '');
    if (sp.className !== c) sp.className = c;
  }
  /** 段のあるます（上＝入る人数・下＝差など）。段の字と、ますの色の印だけを替える */
  function setLines(sp, txts, cls) {
    for (var q = 0; q < txts.length; q++) if (sp._l[q].textContent !== txts[q]) sp._l[q].textContent = txts[q];
    var base = sp._base; if (base === undefined) base = sp._base = sp.className;
    var c = base + (cls ? ' ' + cls : '');
    if (sp.className !== c) sp.className = c;
  }
  function badge(q, kind) { return q > 0 ? h('span', { class: 'bd ot', text: '＋' + H(q) + 'h', title: kind === 'w' ? '週の契約より多い' : '残業（その日の契約より長い）' }) : q < 0 ? h('span', { class: 'bd less', text: '−' + H(-q) + 'h', title: kind === 'w' ? '週の契約に足りない' : '契約より短い' }) : null; }
  /** その日の札（名前の横・帯に隠れない）: 月の表の公休・有休（提案はこの日に置かない）か、希望（×＝置かない・時刻＝その時間の中だけ・○＝出られる）。無ければ null */
  function dayTag(p, d) {
    var W = A.W, off = W && W.offs && W.offs[d] ? W.offs[d][p.id] : '';
    if (off) return { cls: 'pof', text: off, tip: off + '（月の表）' };
    var v = W && W.wish && W.wish[d] ? W.wish[d][p.id] : undefined;
    return v ? { cls: 'pof wsh' + (v === 'x' ? ' no' : ''), long: Array.isArray(v), text: Array.isArray(v) ? '希望' + wishLabel(v).replace(/:00/g, '') : '希望 ' + wishLabel(v), tip: '希望 ' + wishLabel(v) } : null;
  }
  function fillPerson(p, x, d) {
    var tr = A.rowEls[p.id]; if (!tr || !x) return;
    var c = x.contract, ed = canP(p), tg = dayTag(p, d);
    var ws = A.warn.filter(function (wv) { return wv.st === p.id && (wv.d === d || wv.d === -1); });
    var sig = [x.work[d], x.diff[d], x.total, x.weekDiff, x.over, A.place === p.id, tg ? tg.tip : '', ws.map(function (v) { return v.msg; }).join('|')].join(',');
    var th = tr.cells[0];
    if (th._sig === sig) return;   // 変わらない人は描き直さない（ドラッグの1コマを軽く）
    th._sig = sig; clear(th);
    var home = deptOfP(p), xd = A.dept && home !== A.dept ? deptName(home) + '・' : '';
    var grip = ed ? h('button', { type: 'button', class: 'grip', 'data-pid': p.id, 'aria-pressed': String(A.place === p.id), title: 'つかんでタイムラインへ離す＝契約の長さ（' + H(c.daySlots) + 'h）で置く。押す＝置き先を選ぶ', 'aria-label': p.name + 'を置く（契約 ' + H(c.daySlots) + '時間）', text: '⠿ 置く' }) : null;
    var av0 = p.masked ? null : C.availOf(p, d), tip = p.name + '　' + (p.masked ? '' : av0 ? '入れる ' + hm(av0[0]) + '〜' + hm(av0[1]) : 'この日は入れない') + '　契約 ' + H(c.daySlots) + 'h×' + c.days + '日' + (tg ? '　' + tg.tip + '　' + xd + p.cls : '');
    th.title = tip;
    th.appendChild(h('div', { class: 'pn' + (tg ? ' tg' : '') }, grip, h('span', { class: 'nm', text: p.name }), tg ? h('span', { class: tg.cls, title: p.name + 'さん ' + tg.tip, text: tg.text }) : null, tg && (tg.long || ws.length) ? null : h('span', { class: 'cl', text: xd + p.cls }), ws.length ? h('span', { class: 'bd warn', text: '!', title: ws.map(function (v) { return v.msg; }).join('・') }) : null));
    var dd = x.diff[d];
    th.appendChild(h('div', { class: 'pt' }, '日 ' + H(x.work[d]) + '/' + H(c.daySlots) + ' ', dd !== null ? (dd === 0 ? h('span', { class: 'bd ok', text: '契約どおり' }) : badge(dd, 'd')) : null,
      '　週 ' + H(x.total) + '/' + H(c.weekSlots) + ' ', badge(x.weekDiff, 'w'), x.over ? h('span', { class: 'bd ot', text: '残業 ' + H(x.over), title: 'この週の残業の合計（時間）' }) : null));
  }
  /** 本部応援の行（名簿に無い・この日だけ）: 名前・本部応援・この日の時間 */
  function fillGuest(p, bars) {
    var tr = A.rowEls[p.id]; if (!tr) return;
    var w = 0, c = ''; bars.forEach(function (b) { if (b.st === p.id) { w += C.workOf(b); if (b.g && b.g.c) c = b.g.c; } });
    var cn = hqClsName(c), th = tr.cells[0], sig = 'g' + w + p.name + cn;
    if (th._sig === sig) return;
    th._sig = sig; clear(th);
    th.appendChild(h('div', { class: 'pn' }, h('span', { class: 'nm', text: p.name }), h('span', { class: 'cl', text: '本部応援・' + cn })));
    th.appendChild(h('div', { class: 'pt' }, '日 ' + H(w) + 'h（この日だけ・名簿に入れない）'));
  }
  function badgeBar(el, b, sm, d, bars) {
    var old = el.querySelector('.bdg'); if (old) el.removeChild(old);
    var oldw = el.querySelector('.wn'); if (oldw) el.removeChild(oldw);
    var x = sm.persons[b.st]; if (!x) return;
    var last = null; bars.forEach(function (o) { if (o.st === b.st && (!last || o.e > last.e)) last = o; });
    if (last && last.id === b.id && x.diff[d] !== null && x.diff[d] !== 0) { var bg = badge(x.diff[d], 'd'); bg.classList.add('bdg'); el.appendChild(bg); }
    var ws = A.warn.filter(function (v) { return v.id === b.id; });
    if (ws.length) el.appendChild(h('span', { class: 'wn', text: '!', title: ws.map(function (v) { return v.msg; }).join('・') }));
    el.classList.toggle('hasw', ws.length > 0);   // 見張りの印があるときは、時刻の字を印の右から（重ねない）
  }
  /**
   * 上の合計（1行）: 人時と足りない（日・週）と人件費。人時と人件費は帯の部門で数える（ほかの部門にも出る人は、その部門の帯だけ）。
   * 本部応援は人時に入れ、費用は本部の区分の平均の時給で別に出す（店の人件費に入れない・0.4.1）。残業・契約の差は、その部門が本務の人。くわしくは押すと開く。
   * 知らせ（責任者がいない・全員休憩・遅番なし）は赤い札で、押すとその時間へ。
   */
  function fillTotals(sm, df, dq, days) {
    var box = $('totals'); clear(box);
    var X = A.dept, ss = scopedSum(sm), dd = ss.days[A.day], wk = ss.week, lackN = 0, weekShort = 0;
    Object.keys(sm.persons).forEach(function (id) { var p = A.pmap[id]; if (p && !p.off && (!X || deptOfP(p) === X) && sm.persons[id].weekDiff < 0) lackN++; });
    dq.forEach(function (q) { weekShort += q; });
    var wg = can('money') && A.S.masters.wages ? A.S.masters.wages.data : null, mo = can('money'), gl = [];
    var dW = 0, wW = 0, gD = 0, gW = 0, yen = 0;
    (days || A.W.days).forEach(function (bs, k) {
      bs.forEach(function (b) {
        if (X && barDeptOf(b) !== X) return;
        var w = C.workOf(b), p = A.pmap[b.st]; if (!b.g && !p) return;
        wW += w; if (k === A.day) dW += w;
        if (b.g) { gW += w; if (k === A.day) gD += w; gl.push({ c: b.g.c, w: w }); }
        else if (wg) yen += w / 4 * (Number(C.clsVal(wg, p.cls)) || 0);
      });
    });
    var gy = mo && gl.length ? C.helpYen(gl, hqCls()) : null;   // 本部応援の費用＝時間 × 区分の平均の時給（未設定の区分は時間だけ）
    var gTxt = gy ? (gy.noRate < gW ? C.fmt(gy.yen / 1000, 0) + '千円' : '') + (gy.noRate ? (gy.noRate < gW ? '・' : '') + '時給未設定 ' + H(gy.noRate) + 'h' : '') : '';
    // 1行目: 日の人時（足りないは日の札にある）・週の人時と足りない・人件費・くわしく
    var t1 = h('div', { class: 'trow' },
      h('span', { class: 'tday' }, h('b', { text: (X ? deptName(X) + '・' : '') + C.DAYS[A.day] + '曜' }), ' 人時 ', h('b', { text: H(dW) + 'h' }), df.shortQ ? h('span', { class: 't-short', text: '・足りない ' + H(df.shortQ) }) : null),
      h('span', { class: 'tsep' }), h('span', { class: 'tweek' }, h('b', { text: '週' }), ' 人時 ', h('b', { text: H(wW) + 'h' }), '・足りない ', h('span', { class: weekShort ? 't-short' : '', text: H(weekShort) + '人時' })),
      wg ? h('span', { class: 'tsep' }) : null, wg ? h('span', { class: 'tyen' }, '人件費 ', h('b', { text: C.fmt(yen / 1000, 0) + '千円' })) : null,
      gy ? h('span', { class: 'tsep' }) : null, gy ? h('span', { class: 'tyen tg', title: '本部の区分の平均の時給 × 時間。店の人件費には入れない' }, '本部応援 ', h('b', { text: gTxt })) : null,
      h('button', { type: 'button', class: 'lnk tmore', 'aria-expanded': String(A.totOpen), onclick: function () { A.totOpen = !A.totOpen; savePref(); refreshCalc(); sizeWrap(); }, text: A.totOpen ? 'たたむ ▴' : 'くわしく ▾' }));
    box.appendChild(t1);
    if (A.totOpen) {
      box.appendChild(h('div', { class: 'trow more' }, h('b', { text: C.DAYS[A.day] + '曜' }), '　残業 ', h('span', { class: dd.over ? 't-ot' : '', text: H(dd.over) + 'h' }), '・契約より短い ', h('span', { class: dd.under ? 't-less' : '', text: H(dd.under) + 'h' }), gD ? '・本部応援 ' + H(gD) + 'h' : '',
        h('span', { class: 'tsep' }), h('b', { text: '週' }), '　残業 ', h('span', { class: wk.over ? 't-ot' : '', text: H(wk.over) + 'h' }), '・契約に足りない ', h('span', { class: wk.lack ? 't-less' : '', text: H(wk.lack) + 'h（' + lackN + '人）' }), gW ? '・本部応援 ' + H(gW) + 'h' : '',
        wg || gy ? h('span', { class: 'tsep' }) : null, wg || gy ? '人件費は目安（割増なし）・本部応援は本部の区分の平均の時給で、店の人件費に入れない' : null));
    }
    // 知らせの札（赤）: この日・この部門
    var al = h('span', { class: 'talert' });
    A.warn.filter(function (v) { return (v.kind === 'lead' || v.kind === 'gone') && v.d === A.day && (!X || v.dept === X); }).forEach(function (v) {
      al.appendChild(h('button', { type: 'button', class: 'achip ' + v.kind, text: v.msg, title: '押すとその時間へ', onclick: function () { goTime(v.ranges && v.ranges[0]); } }));
    });
    if (lateOn()) { var lb = C.lateBars(days ? days[A.day] : dayBars(A.day), A.ctx); if (lb && !lb.length && dayBars(A.day).length) al.appendChild(h('button', { type: 'button', class: 'achip late', text: '遅番なし（閉店まで残る人がいない）', title: '押すとその時間へ。人と作業で役目の「遅番」を付けた人は、提案で入ります', onclick: function () { goTime([A.ctx.store.close - 4, A.ctx.store.close]); } })); }
    if (al.children.length) t1.appendChild(al);
  }
  /** 知らせの時間へ: 表を横に送って、合計の行のそのますを光らせる */
  function goTime(r) {
    if (!r) return;
    var wrap = $('gridwrap'), x = (r[0] - A.t0) * A.w;
    wrap.scrollLeft = Math.max(0, x - (wrap.clientWidth - A.lc) / 3);
    var row = (A.strip[SUM.id] || {}), cells = row.sum || row.df || row.c1 || [];
    for (var t = r[0]; t < r[1]; t++) { var c = cells[t - A.t0]; if (c) flash(c); }
  }
  /** ほかの部門の帯を押した: その部門の表へ・その帯を選ぶ */
  function goDeptBar(b) {
    var bd = barDeptOf(b), t0 = performance.now();
    if (!deptChoices().some(function (x) { return x.id === bd; })) return;
    pushHist(); A.dept = bd; A.sel = b.id; A.brush = null; A.place = null;
    savePref(); renderDeptSel(); renderChips(); renderShift();
    var el = A.barEls[b.id]; if (el) { el.scrollIntoView({ block: 'center', inline: 'nearest' }); el.focus({ preventScroll: true }); }
    mark('ほかの部門の帯へ', performance.now() - t0);
    toast(deptName(bd) + 'の表です');
  }

  // ---- 本部応援（その日だけ・名簿に入れない・その部門の人時に数える。置けるのは店長とその部門のチーフ＝窓口も確かめる）
  function canAddGuest() { return !!A.W && !!A.dept && can('edit') && myDept(A.dept); }
  /** 本部の区分（名前・店長と本部と管理者には平均の時給も）。前の版の窓口（区分なし）は既定の2つ */
  function hqCls() { return (A.S && A.S.hqcls && A.S.hqcls.list) || C.DEFAULT_HQCLS; }
  function hqClsName(c) { return C.hqClsAt(hqCls(), c).name; }
  function hqClsSelect(val, onch, label) {
    var cur = C.hqClsAt(hqCls(), val).id, s = h('select', { 'aria-label': label, onchange: function () { onch(this.value); } });
    hqCls().forEach(function (k) { s.appendChild(h('option', { value: k.id, text: k.name, selected: k.id === cur })); });
    return s;
  }
  /** 前に来た人の名前 → その人の区分（次に置くときの既定） */
  function guestMap() {
    var m = {};
    function put(b) { if (b.g && b.g.n && b.g.n !== '本部応援') m[b.g.n] = b.g.c || m[b.g.n] || ''; }
    Object.keys(A.weeks || {}).forEach(function (wk) { var w = A.weeks[wk]; ((w && w.days) || []).forEach(function (bs) { (bs || []).forEach(put); }); });
    if (A.W) A.W.days.forEach(function (bs) { bs.forEach(put); });
    return m;
  }
  function guestRow() {
    var td = h('td', { class: 'lane gadd', colspan: A.segs.length });
    var btn = h('button', { type: 'button', class: 'btn sm', id: 'guestAdd', text: '＋ 本部応援（' + deptName(A.dept) + '・' + C.DAYS[A.day] + '曜だけ）', onclick: function () { openGuest(td); } });
    td.appendChild(btn);
    return h('tr', { class: 'gaddrow' }, h('th', { class: 'lc', scope: 'row' }, h('span', { class: 'note', text: '名簿にない人' })), td);
  }
  function openGuest(td) {
    clear(td);
    var sp = spanOf(A.dept), s0 = Math.max(A.t0, sp[0]), e0 = Math.min(A.t1, s0 + 32);
    var nm = h('input', { type: 'text', id: 'guestName', maxlength: '20', placeholder: '名前（例: 本部 山田）', 'aria-label': '本部応援の人の名前', autocomplete: 'off' });
    var sug = h('span', { class: 'gsug', id: 'guestSug' }), gm = guestMap(), c0 = hqCls()[0].id;
    var ss = timeSelect(s0, A.t0, A.t1 - 1, function (v) { s0 = v; }, '始めの時刻'), es = timeSelect(e0, A.t0 + 1, A.t1, function (v) { e0 = v; }, '終わりの時刻');
    var cs = hqClsSelect(c0, function (v) { c0 = v; }, '本部の区分');
    cs.id = 'guestCls';
    function clsOf(n) { if (gm[n]) { c0 = C.hqClsAt(hqCls(), gm[n]).id; cs.value = c0; } }   // 前に来た人は、前の区分を既定に
    function suggest() {   // 書き方のゆれを吸収して、前に来た人の名前を出す
      clear(sug); var v = nm.value.trim(); if (!v) return;
      var k = keyOf(v), terms = SN ? SN.terms(v) : null;
      clsOf(v);
      Object.keys(gm).filter(function (n) { var kn = keyOf(n); return kn !== k && (kn.indexOf(k) >= 0 || (terms && SN.hit(kn, terms))); }).slice(0, 5).forEach(function (n) {
        sug.appendChild(h('button', { type: 'button', class: 'lnk', text: n, onclick: function () { nm.value = n; clear(sug); clsOf(n); } }));
      });
    }
    nm.addEventListener('input', suggest);
    function add() {
      var n = C.cleanText(nm.value, 20); if (!n) { toast('名前を入れます'); nm.focus(); return; }
      if (e0 <= s0) { toast('終わりを始めより後にします'); return; }
      var t0 = performance.now(), reg = A.dept === 'reg' ? C.regTask(activeTasks()) : null;
      var st = 'g_' + (Date.now().toString(36) + Math.random().toString(36).slice(2)).replace(/[^A-Za-z0-9]/g, '').slice(0, 14);
      var b = C.fixBreak({ id: barId(), st: st, s: s0, e: e0, b: -1, bl: 0, segs: [{ s: s0, e: e0, t: reg ? reg.id : '' }], fix: true, g: { n: n, d: A.dept, c: c0 } }, A.ctx.P);
      var bw = C.brkWin(b, b.bl, A.dmap[A.dept]); if (bw && (b.b < bw[0] || b.b > bw[1])) b = C.moveBreak(b, Math.max(bw[0], Math.min(bw[1], b.b)) - b.b);
      var d = A.day;
      change(function (days) { days[d].push(b); days[d].sort(function (x, y) { return x.s - y.s; }); return [d]; }, '本部応援');
      renderShift(); mark('本部応援を置く', performance.now() - t0);
      undoToast(n + 'さん（本部応援）を ' + hm(s0) + '〜' + hm(e0) + ' に置きました');
    }
    nm.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    td.appendChild(h('div', { class: 'gform' }, h('b', { text: '本部応援' }), nm, '区分', cs, '始め', ss, '終わり', es,
      h('button', { type: 'button', class: 'btn sm pri', id: 'guestOk', text: '置く', onclick: add }),
      h('button', { type: 'button', class: 'btn sm', text: 'やめる', onclick: function () { renderShift(); } }), sug));
    nm.focus();
  }

  // ================================================================ 直す（どの道も、ここを通る）
  function snap() { return A.W.days.map(function (b) { return C.clone(b); }); }
  function change(fn, label) {
    if (!A.W || !can('edit')) return false;
    var before = snap();
    var changed = fn(A.W.days);
    if (!changed || !changed.length) return false;
    A.undo.push({ days: before, changed: changed, label: label }); if (A.undo.length > 100) A.undo.shift();
    A.redo = [];
    changed.forEach(function (d) { A.dirty[d] = true; });
    scheduleSave();
    return true;
  }
  function findBar(id) { if (!A.W) return null; for (var d = 0; d < 7; d++) { var bs = A.W.days[d]; for (var i = 0; i < bs.length; i++) if (bs[i].id === id) return { d: d, i: i, b: bs[i] }; } return null; }
  function overlaps(bars, nb, skipId) { return bars.some(function (o) { return o.id !== skipId && o.st === nb.st && o.s < nb.e && nb.s < o.e; }); }
  function inRange(b) { return b.s >= A.t0 && b.e <= A.t1 && b.e - b.s >= 1; }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  /** 帯を置き換える（日・人を替えるときも）。重なる・枠の外なら置かずに理由を返す。手で直した帯は fix（提案で上書きしない） */
  function putBar(id, nb, toDay, label) {
    var f = findBar(id); if (!f) return '帯が見つかりません';
    if (C.GUEST_RE.test(nb.st) !== !!nb.g || (f.b.g && nb.st !== f.b.st)) return '本部応援の帯は、ほかの人の行へ動かせません';
    if (!canBar(f.b) || !canP(staffOf(nb.st)) || !canBar(nb)) return 'ほかの部門の帯は直せません';
    var d2 = toDay === undefined ? f.d : toDay;
    nb = C.clone(nb); nb.id = id; nb.fix = true;
    if (!inRange(nb)) return '表の時間の外です';
    var ov = clashMsg(A.W.days[d2], nb, id); if (ov) return ov;
    if (d2 === f.d && same(nb, f.b)) return '';
    change(function (days) {
      days[f.d].splice(f.i, 1);
      days[d2].push(nb); days[d2].sort(function (x, y) { return x.s - y.s; });
      return f.d === d2 ? [f.d] : [f.d, d2];
    }, label);
    return '';
  }
  /** 同じ人の帯と重なるか（1人の帯は1組＝同じ時間に2つの部門へは置けない）。重なれば理由を1行で */
  function clashMsg(bars, nb, skipId) {
    var o = null; bars.forEach(function (x) { if (!o && x.id !== skipId && x.st === nb.st && x.s < nb.e && nb.s < x.e) o = x; });
    if (!o) return '';
    var od = barDeptOf(o), nd = C.barDept(nb, A.pmap[nb.st], A.td);
    return od !== nd ? '同じ時間に' + deptName(od) + 'の帯があります（1人は同じ時間に1つの部門だけ）' : '同じ人の帯と重なります';
  }
  /** 置くときの持ち場: 部門の表＝その部門のできる持ち場（無ければ空欄＝部門だけ）・全部の部門＝前のまま */
  function firstTask(p, X) {
    var act = activeTasks(), mine = act.filter(function (t) { return (p.jobs || []).indexOf(t.id) >= 0; });
    if (X) {
      var mx = mine.filter(function (t) { return deptOfT(t) === X; });
      var tx = mx.filter(function (x) { return x.kind === 'reg'; })[0] || mx[0] || (X === 'reg' ? C.regTask(act) : null);
      return tx ? tx.id : '';
    }
    var t = mine.filter(function (x) { return x.kind === 'reg'; })[0] || mine[0] || C.regTask(act) || act[0];
    return t ? t.id : '';
  }
  function contractBar(pid, s, id) {
    var p = staffOf(pid); if (!p) return null;
    var X = A.dept || '', c = C.contractOf(p, A.ctx.P), L2 = C.lenForWork(c.daySlots, A.ctx.P);
    s = Math.max(A.t0, Math.min(s, A.t1 - L2));
    var tk = firstTask(p, X), b = C.makeBar({ id: id, st: pid, s: s, W: c.daySlots, task: tk }, A.ctx.P);
    if (!tk) b.d = X || deptOfP(p);   // 持ち場は空欄（部門だけ）
    var bw = C.brkWin(b, b.bl, A.dmap[C.barDept(b, p, A.td)]);   // 休憩は部門の休憩の時間の中へ（12:00〜14:00 など）
    if (bw && (b.b < bw[0] || b.b > bw[1])) b = C.moveBreak(b, Math.max(bw[0], Math.min(bw[1], b.b)) - b.b);
    return b;
  }
  function placeFor(pid, s, d) {
    var b = contractBar(pid, s, barId()); if (!b) return '人が見つかりません';
    b.fix = true;
    if (!inRange(b)) return '表の時間の外です';
    var ov = clashMsg(A.W.days[d], b, null); if (ov) return ov;
    change(function (days) { days[d].push(b); days[d].sort(function (x, y) { return x.s - y.s; }); return [d]; }, '置く');
    return '';
  }
  function removeBar(id) { var f = findBar(id); if (!f || !canBar(f.b)) return; change(function (days) { days[f.d].splice(f.i, 1); return [f.d]; }, '消す'); if (A.sel === id) A.sel = null; }
  function undoRedo(from, to) {
    var x = from.pop(); if (!x) return;
    to.push({ days: snap(), changed: x.changed, label: x.label });
    A.W.days = x.days; x.changed.forEach(function (d) { A.dirty[d] = true; });
    if (A.sel && !findBar(A.sel)) A.sel = null;
    scheduleSave(); renderShift();
  }
  function undoToast(msg) { toast(msg, { label: '元に戻す', fn: function () { undoRedo(A.undo, A.redo); } }); }
  $('undo').addEventListener('click', function () { undoRedo(A.undo, A.redo); });
  $('redo').addEventListener('click', function () { undoRedo(A.redo, A.undo); });
  document.querySelectorAll('#views button').forEach(function (b) { b.addEventListener('click', function () { var v = b.getAttribute('data-v'); if (v === A.view) return; A.view = v; savePref(); switchView(); }); });
  /** 見る形を替える: 上の見出しと数だけを描き直す（人の行・帯はそのまま＝速い）。表がまだ無いときは全部を描く */
  function switchView() {
    if (A.screen !== 'shift' || !A.S) return;
    if (!A.W || !$('ghead').rows.length || !A.segs || !A.lc) { renderShift(); return; }
    var t0p = performance.now();
    document.querySelectorAll('#views button').forEach(function (x) { x.setAttribute('aria-checked', String(x.getAttribute('data-v') === A.view)); });
    $('grid').classList.toggle('vreg', A.view === 'reg');
    var th0 = performance.now(); renderHead(); mark('見出しを描く', performance.now() - th0);
    A.headKey = headKey(A.lc);
    updateStrip(A.need[A.day], C.coverDay(A.W.days[A.day], A.ctx));
    renderLegend();   // 凡例は見る形で替わる（作業の行の色は「合計と作業ごと」だけ）
    mark('描く', performance.now() - t0p);
  }
  // ---- 遅番の当番（0.4.2）: 店長が、全部の部門か事務所の表で提案を出したときに決める（チーフの提案は、もうある遅番の帯を動かさない）
  /**
   * weeks: 日付の順の [{ week, W（手元に無ければ null）, sel: [7]（決めてよい日）, out: [7]（回数に数えない日） }]。only・dept は提案と同じ。
   * 全部の部門＝当番から決め直す・事務所の表＝遅番のいない日だけ決める。返す { by: { 週: { late: [7], wish: [7] } }, redo, msg }・決めない表は null
   */
  function latePlan(weeks, only, dept) {
    if (!lateOn() || !A.S || A.S.depts) return null;
    var days = [], by = {}, redo = !dept;
    weeks.forEach(function (x) {
      by[x.week] = { late: [], wish: [] };
      for (var d = 0; d < 7; d++) days.push({ date: C.addDays(x.week, d), week: x.week, d: d, bars: x.W ? x.W.days[d] : [], offs: x.W && x.W.offs ? x.W.offs[d] : null, wish: x.W && x.W.wish ? x.W.wish[d] : undefined, sel: !!(x.W && x.sel && x.sel[d]), out: !!(x.out && x.out[d]) });
    });
    var pk = C.pickLate(days, A.ctx, { only: only || undefined, dept: only ? dept || undefined : undefined, redo: redo }), rest = C.lateRest(days, pk, A.ctx), n = 0;
    days.forEach(function (x) {
      var w = by[x.week]; w.late[x.d] = pk.by[x.date] || null; if (pk.by[x.date]) n++;
      w.wish[x.d] = rest[x.date] ? Object.assign({}, x.wish, rest[x.date]) : x.wish;   // 遅番の翌朝が早すぎる人は、翌日を休みに回す
    });
    var who = A.ctx.staff.some(function (p) { return C.canLate(p, A.ctx.org); });
    var msg = who ? (n || pk.none.length ? '遅番を ' + n + ' 日決めました' + (pk.none.length ? '（入れる人がいない ' + pk.none.length + ' 日は赤の「なし」）' : '') + '。' : '')
      : pk.none.length && !Object.keys(pk.kept).length ? '遅番に入る人は、人と作業の役目「遅番」で選びます。' : '';   // まだ1人も選んでいない店＝することを1行
    return { by: by, redo: redo, msg: msg };
  }
  /** 週の提案の材料: 前後4週の、手元にある週（回数をそろえる・続けない）。決めるのはこの週だけ */
  function lateWeeks() {
    var l = [];
    for (var k = -4; k <= 4; k++) { var wk = C.addDays(A.week, 7 * k); l.push({ week: wk, W: k ? A.weeks[wk] || (A.mon && A.mon.code === A.code ? A.mon.weeks[wk] : null) || null : A.W, sel: k ? null : [true, true, true, true, true, true, true] }); }
    return l;
  }
  $('propose').addEventListener('click', function () {
    if (!A.W || !can('edit')) return;
    var t0 = performance.now();
    syncBase(); syncNeed();
    var ctx = { store: A.ctx.store, org: A.ctx.org, tasks: A.ctx.tasks, staff: A.ctx.staff.filter(function (p) { return !p.off; }), rules: A.ctx.rules, pos: A.ctx.pos, pos0: A.ctx.pos0, dayF: A.ctx.dayF, P: A.ctx.P, pat: A.ctx.pat, base: A.ctx.base, st0: A.ctx.st0 };
    var only = (A.dept || A.S.depts) ? editScope(true) : null;
    if ((A.dept || A.S.depts) && !only) { toast('置き直せる人がいません（自分の部門を選びます）'); return; }
    var keep = 0; A.W.days.forEach(function (bs) { bs.forEach(function (b) { if (b.fix && (!only || only[b.st]) && (!A.dept || barDeptOf(b) === A.dept)) keep++; }); });
    // 部門の表: その部門の人を、その部門の持ち場（と部門の合計）だけで置き直す。同じ人のほかの部門の帯はそのまま
    var lp = latePlan(lateWeeks(), only, A.dept), lw = lp ? lp.by[A.week] : null;
    var out = C.propose(ctx, { days: A.W.days }, function () { return barId(); }, { only: only || undefined, dept: only ? A.dept || undefined : undefined, off: A.W.offs || undefined, wish: lw ? lw.wish : A.W.wish || undefined, late: lw ? lw.late : undefined, redo: !!(lp && lp.redo) });   // 月の表の公休・有休の日は置かない・希望の中だけ（0.4.0）
    var du = dutyApply(lateWeeks().map(function (x) { return x.sel ? { week: x.week, days: out, sel: x.sel } : x.W ? { week: x.week, days: x.W.days } : null; }).filter(Boolean), A.dept, only);   // ポジションの部門（0.5.0）: 前後4週とつなげて回す
    var changed = [];
    for (var d = 0; d < 7; d++) if (!same(out[d], A.W.days[d])) changed.push(d);
    if (changed.length) change(function (days) { changed.forEach(function (k) { days[k] = out[k]; }); return changed; }, '提案');
    A.sel = null;
    renderShift();
    mark('提案', performance.now() - t0);
    if (changed.length) undoToast((only ? scopeName() + 'を' : '') + '契約どおりに置きました' + (keep ? '（手で直した帯 ' + keep + ' 本はそのまま）' : '') + '。' + (lp ? lp.msg : '') + dutyMsg(du) + '足りない所は赤で残ります。');
    else toast('置き直す所はありませんでした（手で直した帯はそのまま）。');
  });

  // ================================================================ 写す（直せる人・選んだ部門の人の帯だけを置き換える。2回写しても同じ）
  /** 直せる人（部門の表＝その部門に出る人。home＝その部門が本務の人だけ＝提案で置く人） */
  function editScope(home) { var m = {}, n = 0; A.ctx.staff.forEach(function (p) { if (canP(p) && (!home || !A.dept || deptOfP(p) === A.dept)) { m[p.id] = true; n++; } }); return n ? m : null; }
  function scopeName() { return A.dept ? deptName(A.dept) + 'の人' : A.S.depts ? A.S.depts.map(deptName).join('・') + 'の人' : '全部の部門の人'; }
  function mineDept() { return A.dept && myDept(A.dept) ? A.dept : (A.S.depts && A.S.depts.length === 1 ? A.S.depts[0] : ''); }
  var COPY = [
    { k: 'prev', label: '前の週から', wk: function () { return C.addDays(A.week, -7); } },
    { k: 'w4', label: '4週前から', wk: function () { return C.addDays(A.week, -28); } },
    { k: 'mon', label: '前の月の同じ週から', wk: function () { return C.sameWeekLastMonth(A.week); } },
    { k: 'mine', label: '自分の既定から' },
    { k: 'save', label: 'いまの形を自分の既定にする' }
  ];
  function wkText(wk) { return C.dayLabel(wk, 0).replace(/（.）$/, '') + 'の週'; }
  function openCopyMenu() {
    var m = $('copyMenu'), dm = mineDept(); clear(m);
    COPY.forEach(function (c) {
      var sub = c.wk ? wkText(c.wk()) : !dm ? '部門を選んでから' : c.k === 'save' ? deptName(dm) : A.mine === 'loading' ? '読み込み中…' : A.mine && A.mine[dm] ? deptName(dm) + '・' + String(A.mine[dm].at || '').slice(0, 16) : 'まだありません';
      m.appendChild(h('button', { type: 'button', role: 'menuitem', 'data-k': c.k, disabled: (c.k === 'mine' || c.k === 'save') && !dm, onclick: function () { closeCopyMenu(); doCopy(c); } }, h('b', { text: c.label }), h('small', { text: sub })));
    });
    m.hidden = false; $('copyBtn').setAttribute('aria-expanded', 'true');
    if (A.mine === null && dm) loadMine();
  }
  function closeCopyMenu() { $('copyMenu').hidden = true; $('copyBtn').setAttribute('aria-expanded', 'false'); }
  $('copyBtn').addEventListener('click', function () { if ($('copyMenu').hidden) { openCopyMenu(); var f0 = $('copyMenu').querySelector('button:not([disabled])'); if (f0) f0.focus(); } else closeCopyMenu(); });
  $('copyMenu').addEventListener('keydown', function (e) {
    var bs = Array.prototype.slice.call(this.querySelectorAll('button:not([disabled])')), k = bs.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); closeCopyMenu(); $('copyBtn').focus(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); var n = bs[(k + (e.key === 'ArrowDown' ? 1 : bs.length - 1)) % bs.length]; if (n) n.focus(); }
  });
  document.addEventListener('pointerdown', function (e) { if (!$('copyMenu').hidden && !e.target.closest('#copyMenu') && !e.target.closest('#copyBtn')) closeCopyMenu(); });
  // 凡例: 釦で開く（作業の色は左の作業の札と同じ＝出さない）。外を押す・Esc で閉じる
  function closeLegend() { $('legendPop').hidden = true; $('legendBtn').setAttribute('aria-expanded', 'false'); }
  $('legendBtn').addEventListener('click', function () { var on = $('legendPop').hidden; if (on) renderLegend(); $('legendPop').hidden = !on; this.setAttribute('aria-expanded', String(on)); });
  document.addEventListener('pointerdown', function (e) { if (!$('legendPop').hidden && !e.target.closest('#legendPop') && !e.target.closest('#legendBtn')) closeLegend(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('legendPop').hidden) { closeLegend(); $('legendBtn').focus(); } });
  async function loadMine() {
    var code = A.code; A.mine = 'loading';
    try { var r = await callGAS('getMine', { store: code }); if (A.code === code) A.mine = r.mine || {}; }
    catch (e) { A.mine = null; toast(e.message); }
    if (!$('copyMenu').hidden) openCopyMenu();
  }
  async function saveMine() {
    var dm = mineDept(); if (!dm) { toast('部門を選んでから'); return; }
    var days = A.W.days.map(function (bs) { return bs.filter(function (b) { return !b.g && A.pmap[b.st] && barDeptOf(b) === dm; }).map(function (b) { var c = C.clone(b); delete c._keep; return c; }); });
    var n = days.reduce(function (a, b) { return a + b.length; }, 0);
    if (!n) { toast(deptName(dm) + 'の帯がまだありません'); return; }
    setSave('busy', '自分の既定を保存中…');
    try {
      var r = await callGAS('saveMine', { store: A.code, dept: dm, days: days, opId: rid('m') });
      if (!A.mine || typeof A.mine !== 'object') A.mine = {};
      A.mine[dm] = { days: days, at: r.at, ver: r.ver };
      setSave('ok', '✓ 自分の既定 ' + nowHm());
      toast(deptName(dm) + 'の自分の既定にしました（' + n + ' 本）');
    } catch (e) { setSave('ng', '⚠ ' + e.message); toast(e.message); }
  }
  async function doCopy(c) {
    if (!A.W || !can('edit')) return;
    if (c.k === 'save') return saveMine();
    var scope = editScope(), src, tag, from;
    if (c.k === 'mine') {
      var dm = mineDept(), mm = A.mine && typeof A.mine === 'object' ? A.mine[dm] : null;
      if (!mm) { toast('自分の既定はまだありません。「いまの形を自分の既定にする」で作ります。'); return; }
      scope = {}; A.ctx.staff.forEach(function (p) { if (can('edit') && !p.masked && myDept(dm) && C.deptsOf(p, A.td).indexOf(dm) >= 0) scope[p.id] = true; });
      src = mm.days; tag = 'mine|' + dm; from = '自分の既定（' + deptName(dm) + '）';
    } else {
      var wk = c.wk(); from = wkText(wk); tag = wk;
      var w = A.weeks[wk];
      if (!w) {
        loading(true, '写す元の週を読んでいます…');
        try { w = await callGAS('getWeek', { store: A.code, week: wk }); A.weeks[wk] = w; }
        catch (e) { toast(e.message); return; }
        finally { loading(false); }
      }
      src = w.days;
    }
    if (!scope || !Object.keys(scope).length) { toast('写せる人がいません（自分の部門を選びます）'); return; }
    var t0 = performance.now(), before = snap();
    var cd = c.k === 'mine' ? mineDept() : A.dept || undefined;   // 部門の表＝その部門の帯だけを写す（同じ人のほかの部門の帯はそのまま）
    var r = C.copyWeek(A.W.days, src, A.ctx, scope, tag, cd), changed = [];
    // 写す元に写せる帯が無い（空の週・いない人だけ）ときは、いまの週を消さずに知らせるだけ
    if (!r.placed) { toast(from + 'に、写せる帯がありません' + (r.gone.length ? '（いない人の帯だけ）' : '') + '。いまの週はそのままです。'); return; }
    for (var d = 0; d < 7; d++) if (!same(r.days[d], A.W.days[d])) changed.push(d);
    if (changed.length) change(function (days) { changed.forEach(function (k) { days[k] = r.days[k]; }); return changed; }, '写す');
    var entry = changed.length ? A.undo[A.undo.length - 1] : null;
    A.sel = null; renderShift();
    mark('写す', performance.now() - t0);
    showCopyRep(r, from, changed.length, entry, before);
  }
  /** 写したあとの知らせ: いない人・入れない日と時間・契約を超える人・足りない時間（押すとその日・その帯へ）。元に戻す＝写す前の週 */
  function showCopyRep(r, from, n, entry, before) {
    var box = $('copyRep'); clear(box);
    var nm = function (id) { var p = staffOf(id); return p ? p.name : '（いない人）'; };
    var go = function (d, id, pid) { return function () { pushHist(); A.day = d; A.sel = id || null; renderShift(); var el = id ? A.barEls[id] : pid ? A.rowEls[pid] : null; if (el) { el.scrollIntoView({ block: 'center', inline: 'nearest' }); if (id) el.focus({ preventScroll: true }); } }; };
    var dayOf = function (st) { for (var d = 0; d < 7; d++) if (A.W.days[d].some(function (b) { return b.st === st; })) return d; return A.day; };
    box.appendChild(h('div', { class: 'ch' }, h('b', { text: n ? from + 'から写しました' : from + 'と同じ形です（変えていません）' }), '（' + scopeName() + '・' + r.placed + ' 本）'));
    var lines = [];
    if (r.gone.length) lines.push(['いない人（置かなかった）', r.gone.map(function (g) { return { t: nm(g.st) + '（' + C.DAYS[g.d] + '）' }; })]);
    if (r.clash && r.clash.length) lines.push(['ほかの部門の帯と重なる（写さなかった）', r.clash.map(function (g) { return { t: nm(g.st) + '（' + C.DAYS[g.d] + '）', fn: go(g.d, null, g.st) }; })]);
    if (r.unavail.length) lines.push(['入れない日・時間', r.unavail.map(function (w) { return { t: nm(w.st) + '（' + C.DAYS[w.d] + '）', fn: go(w.d, w.id) }; })]);
    if (r.over.length) lines.push(['週の契約を超える', r.over.map(function (o) { return { t: nm(o.st) + ' ＋' + H(o.q) + 'h', fn: go(dayOf(o.st), null, o.st) }; })]);
    var sq = []; r.shortQ.forEach(function (q, d) { if (q) sq.push({ t: C.DAYS[d] + ' ' + H(q) + '人時', fn: go(d) }); });
    if (sq.length) lines.push(['足りない（見込みより）', sq]);
    if (!lines.length) box.appendChild(h('div', { text: 'いない人・入れない時間・契約を超える人・足りない時間はありません。' }));
    lines.forEach(function (ln) { box.appendChild(h('div', { class: 'cl' }, h('span', { class: 'ck', text: ln[0] }), ln[1].slice(0, 12).map(function (it) { return it.fn ? h('button', { type: 'button', class: 'lnk', text: it.t, onclick: it.fn }) : h('span', { class: 'it', text: it.t }); }), ln[1].length > 12 ? h('span', { class: 'it', text: '…ほか ' + (ln[1].length - 12) }) : null)); });
    box.appendChild(h('div', { class: 'row' }, n ? h('button', { type: 'button', class: 'btn sm', id: 'copyUndo', text: '元に戻す（写す前へ）', onclick: function () {
      if (A.undo[A.undo.length - 1] === entry) undoRedo(A.undo, A.redo);
      else { var ch = []; for (var d = 0; d < 7; d++) if (!same(before[d], A.W.days[d])) ch.push(d); if (ch.length) change(function (days) { ch.forEach(function (k) { days[k] = C.clone(before[k]); }); return ch; }, '写すのを戻す'); renderShift(); }
      box.hidden = true; toast('写す前に戻しました');
    } }) : null, h('button', { type: 'button', class: 'btn sm', text: '閉じる', onclick: function () { box.hidden = true; } })));
    box.hidden = false;
  }

  // ================================================================ 持ち場の表（持ち場×30分・名前。人の札を持っていって離す＝その持ち場にする・A4 横で印刷）
  function postRows() {
    var out = [], st = A.ctx.store, bars = A.W ? dayBars(A.day) : [], loose = {};
    bars.forEach(function (b) { b.segs.forEach(function (g) { if (!g.no) loose[g.t] = true; }); });
    deptList().forEach(function (d) {
      if (A.dept && d.id !== A.dept) return;
      activeTasks().forEach(function (t) {
        if (deptOfT(t) !== d.id || C.modeOf(t) === 'share') return;
        var nos = C.stationsOf(t, st);
        if (nos && nos.length) { nos.forEach(function (no) { out.push({ t: t, no: no, label: C.postLabel(t, no), d: d }); }); if (loose[t.id]) out.push({ t: t, no: null, label: t.name + '（番号なし）', d: d }); }
        else out.push({ t: t, no: null, label: t.name, d: d });
      });
      if (bars.some(function (b) { return barDeptOf(b) === d.id && b.segs.some(function (g) { return g.h; }); })) out.push({ t: null, help: true, no: null, label: '手伝い', d: d });
    });
    return out;
  }
  function renderPost() {
    if (A.screen !== 'post' || !A.S) return;
    var t0 = performance.now();
    var days = $('postDays'); clear(days);
    for (var d0 = 0; d0 < 7; d0++) (function (d) { days.appendChild(h('button', { type: 'button', role: 'tab', class: 'day', 'aria-selected': String(d === A.day), onclick: function () { if (A.day !== d) { pushHist(); A.day = d; A.pchip = null; renderPost(); } } }, h('span', { class: 'dl', text: C.dayLabel(A.week, d) }))); })(d0);
    $('postTitle').textContent = (A.S.store.name || A.code) + '　' + C.dayLabel(A.week, A.day) + (A.dept ? '　' + deptName(A.dept) : '');
    var wrap = $('postWrap'), chips = $('postChips'); clear(wrap); clear(chips);
    if (!A.W) { wrap.appendChild(h('p', { class: 'loading' }, h('span', { class: 'spin' }), '週を読み込み中…')); return; }
    var st = A.ctx.store, sp = rowSpan(SUM), a = sp[0] - (sp[0] % 2), z = sp[1] + (sp[1] % 2), bars = dayBars(A.day), rows = A.postRows = postRows();
    var cell = {};
    bars.forEach(function (b) {
      var p = staffOf(b.st); if (!p) return;
      var bdp = barDeptOf(b);
      b.segs.forEach(function (g) { for (var t = Math.max(g.s, a); t < Math.min(g.e, z); t++) { if (b.bl && t >= b.b && t < b.b + b.bl) continue; var k = (g.h ? '@help:' + bdp : g.t) + '#' + (g.no || '') + '#' + (t - ((t - a) % 2)); var l = cell[k] || (cell[k] = []); if (l.indexOf(p.name) < 0) l.push(p.name); } });
    });
    var hr = h('tr', null, h('th', { class: 'stick', scope: 'col', text: '持ち場' }));
    for (var t = a; t < z; t += 2) hr.appendChild(h('th', { scope: 'col', class: t % 4 ? 'hh' : 'h0', text: hm(t) }));
    var tb = h('tbody'), prev = null, ncol = String(1 + (z - a) / 2);
    rows.forEach(function (r, i) {
      if (!A.dept && r.d.id !== prev) tb.appendChild(h('tr', { class: 'pg' }, h('th', { class: 'stick', colspan: ncol, style: { boxShadow: 'inset 6px 0 0 ' + r.d.color }, text: r.d.name })));
      prev = r.d.id;
      var tr = h('tr', { 'data-r': String(i), class: r.help ? 'helprow' : null }, h('th', { class: 'stick', scope: 'row' }, h('span', { class: 'sw' + (r.help ? ' hp' : ''), style: { background: r.help ? r.d.color : r.t.color } }), r.label));
      for (var t2 = a; t2 < z; t2 += 2) {
        var l = cell[(r.help ? '@help:' + r.d.id : r.t.id) + '#' + (r.no || '') + '#' + t2] || [];
        tr.appendChild(h('td', { 'data-r': String(i), 'data-t': String(t2), class: (t2 < sp[0] || t2 >= sp[1] ? 'closed' : '') + (l.length > 1 ? ' many' : ''), text: l.join('・') }));
      }
      tb.appendChild(tr);
    });
    if (!rows.length) tb.appendChild(h('tr', null, h('td', { colspan: ncol, text: 'この部門には、使う持ち場がまだありません（人と作業で足します）。' })));
    wrap.appendChild(h('table', { class: 'mt ptab', id: 'postTable' }, h('thead', null, hr), tb));
    // 人の札（この日に帯がある・直せる人）
    var seen = {};
    if (can('edit')) bars.forEach(function (b) {
      var p = staffOf(b.st); if (!p || seen[p.id] || !canP(p) || (A.dept && barDeptOf(b) !== A.dept)) return; seen[p.id] = true;
      var dd = A.dmap[deptOfP(p)];
      chips.appendChild(h('button', { type: 'button', class: 'pchip', 'data-pid': p.id, 'aria-pressed': String(A.pchip === p.id), style: { boxShadow: 'inset 5px 0 0 ' + (dd ? dd.color : '#888') }, title: '持っていって離す＝そこから30分。押して選んでから、ますを押しても同じ', text: p.name }));
    });
    $('postLead').hidden = !can('edit');
    if (can('edit') && !chips.children.length) chips.appendChild(h('span', { class: 'note', text: 'この日に帯のある人がいません（週の表で置いてから）。' }));
    sizeWrap('postWrap');   // 表の枠を画面の高さに合わせる＝ページは送らず、表の中で送る（見出しと左の列が残る）
    mark('持ち場の表を描く', performance.now() - t0);
  }
  function applyPost(pid, ri, t) {
    var row = A.postRows[ri], p = staffOf(pid); if (!row || !p) return;
    if (row.help) { toast('手伝いの行には置けません（持ち場の行へ）'); return; }
    if (!canP(p)) { toast('ほかの部門の人は直せません'); return; }
    var b = null; dayBars(A.day).forEach(function (x) { if (x.st === pid && ((t >= x.s && t < x.e) || (t + 1 >= x.s && t + 1 < x.e))) b = b || x; });
    if (!b) { toast(p.name + 'さんは ' + hm(t) + '〜 に帯がありません（週の表で置いてから）'); return; }
    var r = putBar(b.id, C.paint(b, t, t + 2, row.t.id, row.no || undefined), undefined, '持ち場に置く');
    if (r) toast(r + '（元のままです）'); else undoToast(p.name + 'さん ' + hm(Math.max(t, b.s)) + '〜 ' + row.label);
    renderPost();
  }
  var PD = null;
  $('postChips').addEventListener('pointerdown', function (e) {
    var c = e.target.closest('.pchip'); if (!c || e.button !== 0) return;
    PD = { pid: c.getAttribute('data-pid'), x0: e.clientX, y0: e.clientY, on: false, el: c, hit: null, touch: e.pointerType === 'touch' };
    if (!PD.touch) e.preventDefault();
  });
  function postHit(x, y) { var el = document.elementFromPoint(x, y), td = el && el.closest && el.closest('#postTable td[data-t]'); return td || null; }
  document.addEventListener('pointermove', function (e) {
    if (!PD || PD.touch) return;
    if (!PD.on && Math.abs(e.clientX - PD.x0) + Math.abs(e.clientY - PD.y0) < 5) return;
    if (!PD.on) { PD.on = true; PD.gh = h('div', { class: 'pghost', text: PD.el.textContent }); document.body.appendChild(PD.gh); document.body.classList.add('pdrag'); }
    PD.gh.style.left = (e.clientX + 10) + 'px'; PD.gh.style.top = (e.clientY + 6) + 'px';
    var td = postHit(e.clientX, e.clientY);
    if (td !== PD.hit) { if (PD.hit) PD.hit.classList.remove('drop'); PD.hit = td; if (td) td.classList.add('drop'); }
    var wr = $('postWrap').getBoundingClientRect(); if (e.clientX > wr.right - 30) $('postWrap').scrollLeft += 12; else if (e.clientX < wr.left + 140 && e.clientX > wr.left) $('postWrap').scrollLeft -= 12;
  });
  document.addEventListener('pointerup', function (e) {
    if (!PD) return;
    var d = PD; PD = null;
    if (d.gh) d.gh.remove(); document.body.classList.remove('pdrag'); if (d.hit) d.hit.classList.remove('drop');
    if (!d.on) { A.pchip = A.pchip === d.pid ? null : d.pid; document.querySelectorAll('#postChips .pchip').forEach(function (x) { x.setAttribute('aria-pressed', String(x.getAttribute('data-pid') === A.pchip)); }); return; }
    var td = postHit(e.clientX, e.clientY);
    if (td) { var t0 = performance.now(); applyPost(d.pid, Number(td.getAttribute('data-r')), Number(td.getAttribute('data-t'))); mark('持ち場に置く', performance.now() - t0); }
  });
  document.addEventListener('pointercancel', function () { if (PD) { if (PD.gh) PD.gh.remove(); if (PD.hit) PD.hit.classList.remove('drop'); document.body.classList.remove('pdrag'); PD = null; } });
  $('postWrap').addEventListener('click', function (e) {
    var td = e.target.closest('td[data-t]'); if (!td || !A.pchip) return;
    applyPost(A.pchip, Number(td.getAttribute('data-r')), Number(td.getAttribute('data-t')));
  });
  $('postChips').addEventListener('keydown', function (e) { var c = e.target.closest('.pchip'); if (c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); var id = c.getAttribute('data-pid'); A.pchip = A.pchip === id ? null : id; c.setAttribute('aria-pressed', String(A.pchip === id)); } });
  $('postPrint').addEventListener('click', function () { document.body.classList.add('pr'); window.print(); });
  window.addEventListener('afterprint', function () { document.body.classList.remove('pr'); });

  // ================================================================ 2 月の表（人×日の出勤・1人の月）。週で塗った帯をそのまま読む（月の表は書かない）
  //   全員: 行＝人・列＝日。ますを押す → その人のその日の時刻と作業が、押した行のすぐ下に出る。日の見出しを押す → その日の週の表へ。
  //   1人: 名前を押す（か「人」で選ぶ）→ その人の1か月を、月曜からの暦で。週の計と契約の差は右の列。
  function monthDefault() { return C.monthOfDate(C.addDays(A.week || nextMonday(), A.day || 0)); }
  function dateParts(date) { var y = +date.slice(0, 4), m = +date.slice(5, 7), n = +date.slice(8, 10); return { week: C.mondayOf(y, m, n), d: (new Date(Date.UTC(y, m - 1, n)).getUTCDay() + 6) % 7 }; }
  /** その週の7日（いま開いている週は手元の物＝保存の前でも同じ。ほかは窓口から読んだ物） */
  function monWeek(wk) { if (A.W && A.week === wk) return A.W; return (A.mon && A.mon.weeks[wk]) || null; }
  function monPeople() {
    var used = {}, X = A.dept;
    C.monthWeeks(A.month).forEach(function (wk) { var w = monWeek(wk); if (w) w.days.forEach(function (bars) { bars.forEach(function (b) { used[b.st] = true; }); }); });
    var o = deptOrder(), list = A.ctx.staff.filter(function (p) { return (!p.off || used[p.id]) && (!X || C.deptsOf(p, A.td).indexOf(X) >= 0); });
    if (X) return list.filter(function (p) { return deptOfP(p) === X; }).concat(list.filter(function (p) { return deptOfP(p) !== X; }));
    return list.map(function (p, i) { return [p, i]; }).sort(function (a, b) { return ((o[deptOfP(a[0])] || 0) - (o[deptOfP(b[0])] || 0)) || a[1] - b[1]; }).map(function (x) { return x[0]; });
  }
  /** 塗り分け → 名前と色（持ち場が空欄の帯＝部門の名前と色） */
  function partLook(g) {
    var t = g.t ? taskOf(g.t) : null;
    if (t) return { name: postName(t, g.no), short: (A.pname && A.pname[t.id]) || t.name, color: t.color };
    var dp = A.dmap[g.d];
    return { name: deptName(g.d) + '（持ち場なし）', short: deptName(g.d), color: dp ? dp.color : '#94a3b8' };
  }
  /** その日の本部応援の帯（部門の表＝その部門だけ） */
  function monGuests(bars) { return (bars || []).filter(function (b) { return b.g && (!A.dept || b.g.d === A.dept); }).sort(function (a, b) { return a.s - b.s; }); }
  /** その人のその日の、いまの部門でない帯の部門（部門の表で、ほかの部門に入っている日） */
  function monOther(bars, pid) { var ds = []; (bars || []).forEach(function (b) { if (b.st !== pid) return; var d = barDeptOf(b); if (d !== A.dept && ds.indexOf(d) < 0) ds.push(d); }); return ds; }
  /** 15分の番号 → 「9」「9:30」（ますの中は短く） */
  function hc(t) { var m = Math.round(t * 15); return Math.floor(m / 60) + (m % 60 ? ':' + (m % 60 < 10 ? '0' : '') + (m % 60) : ''); }
  function monLabel(m) { return Number(m.slice(0, 4)) + '年' + Number(m.slice(5, 7)) + '月'; }
  function segBar(pd, cls) {
    var st = A.ctx.store, a = Math.min(st.open, pd.s), z = Math.max(st.close, pd.e), L = Math.max(1, z - a);
    var tl = h('span', { class: cls, role: 'img', 'aria-label': pd.parts.map(function (g) { return partLook(g).name + ' ' + hm(g.s) + '〜' + hm(g.e); }).join('、') });
    pd.parts.forEach(function (g) { tl.appendChild(h('span', { class: 'sg', style: { left: ((g.s - a) / L * 100) + '%', width: ((g.e - g.s) / L * 100) + '%', background: partLook(g).color } })); });
    pd.brk.forEach(function (x) { tl.appendChild(h('span', { class: 'bk', style: { left: ((x.s - a) / L * 100) + '%', width: ((x.e - x.s) / L * 100) + '%' } })); });
    return { el: tl, a: a, z: z };
  }
  // ---- 月の表の字（出〈画面では ○〉・◎・公休・有休。空欄の出勤＝字は無しで帯だけ・C.BLANK_ON で送る・0.7.0）。直すのは店長とその部門のチーフ（窓口が確かめる）。押すと手元に当て、手が止まって 0.7 秒で送る（送るのは直した人の行だけ）
  function canPlan(dp) { return !!dp && can('edit') && myDept(dp) && !!A.dmap[dp] && !A.dmap[dp].off; }
  function planSig(pl) { return (pl || []).map(function (r) { return r.dept + '|' + r.pid + '|' + r.ver; }).sort().join(','); }
  /** 人 → 日 → 字。部門の表＝その部門の行（ほかの部門の行は公休・有休だけ）・全部の部門＝全部の行（休みが勝つ） */
  function planMap(mon) {
    var pm = {}, X = A.dept;
    ((mon && mon.plan) || []).forEach(function (r) {
      var mine = !X || r.dept === X, m = pm[r.pid] || (pm[r.pid] = {});
      Object.keys(r.days || {}).forEach(function (dt) { var v = r.days[dt]; if (!mine && !C.PLAN_OFF[v]) return; if (!m[dt] || C.PLAN_OFF[v]) m[dt] = v; });
    });
    return pm;
  }
  /** その人・部門の月の表の行（make＝無ければ作る） */
  function planRow(mon, pid, dept, make) {
    var r = null; (mon.plan || []).forEach(function (x) { if (x.pid === pid && x.dept === dept) r = x; });
    if (!r && make) { r = { pid: pid, dept: dept, days: {}, ver: 0 }; mon.plan.push(r); }
    return r;
  }
  /** まだ送っていない直しを、手元の月の表に当てる（読み直した表にも） */
  function planLocal(mon) {
    if (!mon) return;
    Object.keys(A.pq).forEach(function (k) {
      var q = A.pq[k]; if (q.month !== mon.month || q.code !== mon.code) return;
      Object.keys(q.rows).forEach(function (pid) { var r = planRow(mon, pid, q.dept, true); Object.keys(q.rows[pid]).forEach(function (dt) { var v = q.rows[pid][dt]; if (v && v !== C.BLANK_ON) r.days[dt] = v; else delete r.days[dt]; }); });
      Object.keys(q.memos || {}).forEach(function (pid) { var r = planRow(mon, pid, q.dept, true), m = r.memo = Object.assign({}, r.memo); Object.keys(q.memos[pid]).forEach(function (dt) { if (q.memos[pid][dt] && r.days[dt] === '◎') m[dt] = q.memos[pid][dt]; else delete m[dt]; }); });
      Object.keys(q.goals || {}).forEach(function (pid) { var r = planRow(mon, pid, q.dept, true); if (q.goals[pid] === null) delete r.goal; else r.goal = q.goals[pid]; });
      planBarsLocal(mon, q);
    });
    planOffsLocal(mon);
  }
  /** まだ送っていない字の帯も、手元の週に当てる（窓口と同じ計算＝同じ番号の帯。送った後は窓口の答えに替わる） */
  function planBarsLocal(mon, q) {
    var today = todayStr();
    Object.keys(q.rows).forEach(function (pid) {
      var p = staffOf(pid); if (!p) return;
      Object.keys(q.rows[pid]).forEach(function (dt) {
        if (dt < today) return;
        var x = dateParts(dt), seen = [];
        [A.W && A.week === x.week ? A.W : null, A.weeks[x.week], mon.weeks[x.week]].forEach(function (W) {
          if (!W || seen.indexOf(W) >= 0) return; seen.push(W);
          var r = C.planDay(W.days[x.d], p, q.dept, q.rows[pid][dt], dt, x.d, A.ctx, null); if (r.added || r.removed) W.days[x.d] = r.bars;
        });
      });
    });
  }
  /** 月の表の公休・有休を、その月の週（いま開いている週・先に読んだ週）に当てる（提案がすぐ使う） */
  function planOffsLocal(mon) {
    var inM = {}; C.monthDates(mon.month).forEach(function (x) { inM[x.date] = true; });
    C.monthWeeks(mon.month).forEach(function (wk) {
      var o = C.planOffs(mon.plan, wk);
      [A.W && A.week === wk ? A.W : null, A.weeks[wk], mon.weeks[wk]].forEach(function (W) {
        if (!W) return;
        var cur = W.offs || [{}, {}, {}, {}, {}, {}, {}];
        W.offs = cur.map(function (m, d) { return inM[C.addDays(wk, d)] ? o[d] : m; });
      });
    });
  }
  function setPlan(pid, date, v) { setPlans([[pid, date, v]]); }
  function setPlans(list) {
    var dp = A.dept, k = A.month + '|' + dp, q = A.pq[k] || (A.pq[k] = { code: A.code, month: A.month, dept: dp, rows: {} });   // 送る先（店・月・部門）は押したときに決める
    list.forEach(function (x) { (q.rows[x[0]] || (q.rows[x[0]] = {}))[x[1]] = x[2]; if (x[2] !== '◎' && memoOf(x[0], x[1])) memoPut(q, x[0], x[1], ''); });
    A.posDirty = flowKey();
    planLocal(A.mon);
    clearTimeout(A.ptimer); setSave('busy', '保存を待っています…'); A.ptimer = setTimeout(flushPlan, SAVE_WAIT);
  }
  // ◎のわけ（0.7.0）: 同じ行の memo（日 → 字）。◎をやめると消える
  function memoOf(pid, date) { var v = ''; ((A.mon && A.mon.plan) || []).forEach(function (r) { if (r.pid === pid && (!A.dept || r.dept === A.dept) && r.memo && r.memo[date] && r.days[date] === '◎') v = r.memo[date]; }); return v; }
  function memoPut(q, pid, date, v) { var ms = q.memos || (q.memos = {}); (ms[pid] || (ms[pid] = {}))[date] = v; }
  function setMemo(pid, date, v) {
    var k = A.month + '|' + A.dept, q = A.pq[k] || (A.pq[k] = { code: A.code, month: A.month, dept: A.dept, rows: {} });
    memoPut(q, pid, date, v); planLocal(A.mon);
    clearTimeout(A.ptimer); setSave('busy', '保存を待っています…'); A.ptimer = setTimeout(flushPlan, SAVE_WAIT);
  }
  /** 窓口の答え（その月・部門の月の表の行と、変わった週）を手元に当てる */
  function planApply(q, r) {
    A.mrev = (A.mrev || 0) + 1;   // 月の中身が新しくなった印（読んでいる途中の古い月で上書きしない）
    var here = !!(A.mon && A.mon.code === q.code && A.mon.month === q.month);
    if (here) A.mon.plan = A.mon.plan.filter(function (x) { return x.dept !== q.dept; }).concat(r.plan || []);
    if (A.code === q.code) (r.weeks || []).forEach(function (w) {
      if (A.mon && A.mon.code === q.code && A.mon.weeks[w.week]) {   // 送っている間に月の表で替えた日（まだ送っていない）は残す
        var old = A.mon.weeks[w.week], nw = Object.assign({}, old, w); nw.days = w.days.map(function (bs, d) { return A.yq[w.week + '|' + d] ? old.days[d] : bs; }); A.mon.weeks[w.week] = nw;
      }
      if (A.W && A.week === w.week) {   // いま開いている週: 手で直してまだ送っていない日は残す（送るときに食い違いとして選ばせる）
        for (var d = 0; d < 7; d++) if (A.W.ver[d] !== w.ver[d] && !A.dirty[d]) { A.W.days[d] = w.days[d]; A.W.ver[d] = w.ver[d]; }
      } else if (A.weeks[w.week]) A.weeks[w.week] = Object.assign({}, A.weeks[w.week], w);
    });
    if (here) planLocal(A.mon);
  }
  async function flushPlan(opt) {
    clearTimeout(A.ptimer); A.ptimer = 0;
    if (A.psaving || !Object.keys(A.pq).length) return;
    A.psaving = true; setSave('busy', '保存中…');
    var t0 = performance.now(), kept = 0, ok = true;
    try {
      while (A.saving && !(opt && opt.keepalive)) await new Promise(function (r) { setTimeout(r, 60); });
      await flush();   // 週の表の直しを先に送る（同じ日の版がぶつからないように）
      if (!(opt && opt.keepalive)) { while (A.ysaving) await new Promise(function (r) { setTimeout(r, 60); }); await flushDays(); }   // 月の表で替えた帯も先に
      var ks = Object.keys(A.pq);
      for (var i = 0; i < ks.length; i++) {   // 1つずつ送る（窓口のロックと、手元の送る列の二段）
        var q = A.pq[ks[i]]; if (!q) continue; delete A.pq[ks[i]];
        var gs = q.goals || {}, ms = q.memos || {}, rows = Object.keys(Object.assign({}, q.rows, gs, ms)).map(function (pid) {
          var r0 = { pid: pid, set: {} }, rs = q.rows[pid] || {};
          Object.keys(rs).forEach(function (dt) { var v = rs[dt], bl = v === C.BLANK_ON; r0.set[dt] = bl ? '' : v; if (!r0.set[dt]) (r0.blank || (r0.blank = {}))[dt] = bl ? 1 : 0; });   // 空欄の出勤＝1・消す＝0（字が無くても、置いた帯を外す）
          if (pid in gs) r0.goal = gs[pid]; if (ms[pid]) r0.memo = ms[pid];
          return r0;
        });
        try {
          var r = await callGAS('saveMonth', { store: q.code, month: q.month, dept: q.dept, opId: rid('p'), rows: rows }, opt);
          planApply(q, r); kept += r.kept || 0;
        } catch (e) {
          if (retryable(e)) { planRequeue(q); throw e; }
          ok = false; toast('月の表を保存できませんでした: ' + e.message + '（読み直しました）');
          if (A.mon && A.mon.month === q.month) loadMonth(true);
        }
      }
      if (ok) setSave('ok', '✓ 自動保存 ' + nowHm(), 'plan'); else setSave('ng', '⚠ 保存できない直しがありました');
      if (kept) toast('休みにした日に、手で置いた帯が ' + kept + ' 本あります（週の表で消せます）');
      mark('月の表の保存', performance.now() - t0);
    } catch (e) {
      setSave('ng', '⚠ 保存できませんでした（' + e.message + '）・5 秒後にもう一度送ります');
      A.ptimer = setTimeout(flushPlan, 5000);
    } finally { A.psaving = false; }
    if (Object.keys(A.pq).length && !A.ptimer) A.ptimer = setTimeout(flushPlan, SAVE_WAIT);
    if (A.screen === 'month') drawMonthKeep(); else if (A.screen === 'shift' && A.W) renderShift();
  }
  /** 送れなかった直しを戻す（送っている間に押した、新しい字は残す） */
  function planRequeue(q) {
    var k = q.month + '|' + q.dept, cur = A.pq[k] || (A.pq[k] = { code: q.code, month: q.month, dept: q.dept, rows: {} });
    Object.keys(q.rows).forEach(function (pid) { var m = cur.rows[pid] || (cur.rows[pid] = {}); Object.keys(q.rows[pid]).forEach(function (dt) { if (!(dt in m)) m[dt] = q.rows[pid][dt]; }); });
    Object.keys(q.goals || {}).forEach(function (pid) { var g = cur.goals || (cur.goals = {}); if (!(pid in g)) g[pid] = q.goals[pid]; });
    Object.keys(q.memos || {}).forEach(function (pid) { Object.keys(q.memos[pid]).forEach(function (dt) { if (!cur.memos || !cur.memos[pid] || !(dt in cur.memos[pid])) memoPut(cur, pid, dt, q.memos[pid][dt]); }); });
  }
  // ---- 希望（0.4.0・店×月×人）: ○＝出られる・×＝出られない・時刻＝その時間の中だけ。直すのは店長と、その人が出る部門のチーフ（窓口が確かめる）。
  //   押すと手元に当て（月の表と週の希望）、手が止まって 0.7 秒で送る（送るのは直した人の行だけ・同じ送りは1回）
  function wishLabel(v) { return v === 'x' ? '×' : v === 'o' ? '○' : Array.isArray(v) ? hm(v[0]) + '〜' + hm(v[1]) : C.wishText(v); }
  function canWish(p) { return !!p && can('edit') && !p.off && !p.masked && !p.guest && C.deptsOf(p, A.td).some(myDept); }
  function wishSig(ws) { return (ws || []).map(function (r) { return r.pid + '|' + r.ver; }).sort().join(','); }
  function wishRowOf(mon, pid, make) {
    var r = null; (mon.wish || []).forEach(function (x) { if (x.pid === pid) r = x; });
    if (!r && make) { r = { pid: pid, month: mon.month, days: {}, ver: 0 }; (mon.wish || (mon.wish = [])).push(r); }
    return r;
  }
  /** 人 → 日 → 希望の字（○・×・[s, e]）と、希望の日だけの人 */
  function wishMap(mon) { var m = {}, only = {}; ((mon && mon.wish) || []).forEach(function (r) { m[r.pid] = r.days || {}; if (C.wishOnly(r.days)) only[r.pid] = true; }); return { m: m, only: only }; }
  /** まだ送っていない希望を、手元の月に当て、その月の週（いま開いている週・先に読んだ週）の希望を作り直す（提案と見張りがすぐ使う） */
  function wishLocal(mon) {
    if (!mon) return;
    var q = A.wq[mon.code + '|' + mon.month];
    if (q) Object.keys(q.rows).forEach(function (pid) { var r = wishRowOf(mon, pid, true); Object.keys(q.rows[pid]).forEach(function (dt) { var v = q.rows[pid][dt]; if (v === '') delete r.days[dt]; else r.days[dt] = v; }); });
    var inM = {}; C.monthDates(mon.month).forEach(function (x) { inM[x.date] = true; });
    C.monthWeeks(mon.month).forEach(function (wk) {
      var o = C.wishWeek(mon.wish || [], wk);
      [A.W && A.week === wk && A.code === mon.code ? A.W : null, A.code === mon.code ? A.weeks[wk] : null, mon.weeks[wk]].forEach(function (W) {
        if (!W) return;
        var cur = W.wish || [{}, {}, {}, {}, {}, {}, {}];
        W.wish = cur.map(function (m, d) { return inM[C.addDays(wk, d)] ? o[d] : m; });
      });
    });
  }
  function setWish(pid, date, v) {
    var k = A.code + '|' + A.month, q = A.wq[k] || (A.wq[k] = { code: A.code, month: A.month, rows: {} });   // 送る先（店・月）は押したときに決める
    (q.rows[pid] || (q.rows[pid] = {}))[date] = v;
    wishLocal(A.mon);
    clearTimeout(A.wtimer); setSave('busy', '保存を待っています…'); A.wtimer = setTimeout(flushWish, SAVE_WAIT);
  }
  function wishApply(q, r) {
    A.mrev = (A.mrev || 0) + 1;
    if (!(A.mon && A.mon.code === q.code && A.mon.month === q.month)) return;
    var got = {}; (r.rows || []).forEach(function (x) { got[x.pid] = true; });
    A.mon.wish = (A.mon.wish || []).filter(function (x) { return !got[x.pid]; }).concat(r.rows || []);
    wishLocal(A.mon);   // 送っている間に押した、新しい字も当て直す
  }
  function wishRequeue(q) {
    var k = q.code + '|' + q.month, cur = A.wq[k] || (A.wq[k] = { code: q.code, month: q.month, rows: {} });
    Object.keys(q.rows).forEach(function (pid) { var m = cur.rows[pid] || (cur.rows[pid] = {}); Object.keys(q.rows[pid]).forEach(function (dt) { if (!(dt in m)) m[dt] = q.rows[pid][dt]; }); });
  }
  async function flushWish(opt) {
    clearTimeout(A.wtimer); A.wtimer = 0;
    if (A.wsaving || !Object.keys(A.wq).length) return;
    A.wsaving = true; setSave('busy', '保存中…');
    var t0 = performance.now(), ok = true;
    try {
      var ks = Object.keys(A.wq);
      for (var i = 0; i < ks.length; i++) {   // 1つずつ送る（窓口のロックと、手元の送る列の二段）
        var q = A.wq[ks[i]]; if (!q) continue; delete A.wq[ks[i]];
        var rows = Object.keys(q.rows).map(function (pid) { return { pid: pid, set: q.rows[pid] }; });
        try { wishApply(q, await callGAS('saveWish', { store: q.code, month: q.month, opId: rid('w'), rows: rows }, opt)); }
        catch (e) {
          if (retryable(e)) { wishRequeue(q); throw e; }
          ok = false; toast('希望を保存できませんでした: ' + e.message + '（読み直しました）');
          if (A.mon && A.mon.month === q.month) loadMonth(true);
        }
      }
      if (ok) setSave('ok', '✓ 自動保存 ' + nowHm(), 'wish'); else setSave('ng', '⚠ 保存できない直しがありました');
      mark('希望の保存', performance.now() - t0);
    } catch (e) {
      setSave('ng', '⚠ 保存できませんでした（' + e.message + '）・5 秒後にもう一度送ります');
      A.wtimer = setTimeout(flushWish, 5000);
    } finally { A.wsaving = false; }
    if (Object.keys(A.wq).length && !A.wtimer) A.wtimer = setTimeout(flushWish, SAVE_WAIT);
    if (A.screen === 'month') drawMonthKeep(); else if (A.screen === 'shift' && A.W) renderShift();
  }
  /** 希望の1日（押したますの行のすぐ下）: ○・×・時刻・消す。押すと自動で保存 */
  function wishDetail(p, date) {
    var dp = dateParts(date), lab = C.dayLabel(dp.week, dp.d), wm = wishMap(A.mon), cur = (wm.m[p.id] || {})[date] || '';
    var box = h('div', { class: 'mdp', id: 'monDetail' });
    box.appendChild(h('div', { class: 'info' }, h('b', { text: p.name + 'さん　' + lab }), '　希望 ' + (cur ? C.wishText(cur) : 'なし'),
      wm.only[p.id] && !cur ? '（○か時刻を入れた日だけに置くので、この日は置きません）' : ''));
    if (canWish(p)) {
      var av = C.availOf(p, dp.d) || [A.ctx.store.open, A.ctx.store.close], s0 = Array.isArray(cur) ? cur[0] : av[0], e0 = Array.isArray(cur) ? cur[1] : av[1];
      var opts = function (v, lo, hi) { var l = []; for (var t = lo; t <= hi; t += 2) l.push(h('option', { value: String(t), text: hm(t), selected: t === v })); if (v % 2) l.push(h('option', { value: String(v), text: hm(v), selected: true })); return l; };
      var lo = Math.max(0, A.ctx.store.open - 4 - (A.ctx.store.open % 2)), hi = Math.min(96, A.ctx.store.close + 4);
      var sS = h('select', { 'aria-label': '希望の時間（から）', 'data-wt': 's' }, opts(s0, lo, hi)), sE = h('select', { 'aria-label': '希望の時間（まで）', 'data-wt': 'e' }, opts(e0, lo, hi));
      var put = function (v) { var t0 = performance.now(); setWish(p.id, date, v); drawMonthKeep(); mark('希望を替える', performance.now() - t0); };
      var isOn = function (k) { return k === 't' ? Array.isArray(cur) : cur === k; };
      box.appendChild(h('div', { class: 'pled wed', role: 'group', 'aria-label': '希望' },
        h('span', { class: 'pll', text: '希望' }),
        [['○', '○ 出られる'], ['×', '× 出られない']].map(function (o) {
          return h('button', { type: 'button', class: 'btn sm pv' + (isOn(o[0]) ? ' on' : ''), 'data-wv': o[0], 'aria-pressed': String(isOn(o[0])), text: o[1], onclick: function () { if (cur !== o[0]) put(o[0]); } });
        }),
        h('span', { class: 'wtm' }, sS, '〜', sE,
          h('button', { type: 'button', class: 'btn sm pv' + (isOn('t') ? ' on' : ''), 'data-wv': 't', 'aria-pressed': String(isOn('t')), text: 'この時間だけ', onclick: function () {
            var s = Number(sS.value), e = Number(sE.value);
            if (!(e > s)) { toast('終わりは始めより後にします'); return; }
            if (!(Array.isArray(cur) && cur[0] === s && cur[1] === e)) put([s, e]);
          } })),
        h('button', { type: 'button', class: 'btn sm pv', 'data-wv': '', text: '消す', disabled: !cur, onclick: function () { if (cur) put(''); } }),
        info('押すと自動で保存。○か時刻を1日でも入れた人は、その日だけに置きます（書いていない日は置かない）。×だけの人は、×の日を避けて、人と作業の「入れる時間」で置きます。', '希望の入れ方')));
    }
    box.appendChild(h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn sm pri', text: lab + 'を週の表で開く →', onclick: function () { openDay(date, p.id); } }),
      h('button', { type: 'button', class: 'btn sm', text: '閉じる', onclick: function () { A.monSel = null; drawMonth(); var b = document.querySelector('#monTable button.mc[data-pid="' + p.id + '"][data-date="' + date + '"]'); if (b) b.focus({ preventScroll: true }); } })));
    return box;
  }
  // ---- ポジション（0.5.0・PO 2026-12-30）: 1日に各ポジション1人。担当の人 → 担当の無い人（フリー）→ 余りは F・空き（応援）。計算は ShiftCore.duty*
  //   保管: マスター「ポジション」（部門ごとの行・書き手は店長とその部門のチーフ）。日ごとのポジションは、シフトの帯の作業そのもの（別に持たない）
  var DUTY_DEPTS = ['sozai'];   // 「ポジションを始める」を出す部門
  function dutyK() { return A.ctx && A.dept && C.dutyOn(A.ctx, A.dept) ? A.dept : ''; }
  function canDutyAny() { return !!A.ctx && DUTY_DEPTS.some(function (k) { return canDuty(k); }); }
  function canDuty(k) { return can('edit') && myDept(k) && !!A.S.masters.duty && !A.S.masters.duty.none; }
  /** 置いた週（{ week, days, sel }・日付の順）に、始めた部門のポジションを付ける。sel の無い週は、回数と続きを見るだけ */
  function dutyApply(ws, dept, only) {
    var sum = { set: 0, open: [], away: [] };
    Object.keys(A.ctx.duty || {}).forEach(function (k) {
      if ((dept && k !== dept) || !myDept(k)) return;
      var list = [];
      ws.forEach(function (w) { for (var d = 0; d < 7; d++) list.push({ date: C.addDays(w.week, d), bars: w.days[d], sel: !!(w.sel && w.sel[d]) }); });
      var r = C.dutyFill(list, A.ctx, k, function (b, i) { return list[i].sel && !b.fix && (!only || !!only[b.st]); });
      sum.set += r.set; sum.open = sum.open.concat(r.open); sum.away = sum.away.concat(r.away);
    });
    return sum;
  }
  function dutyMsg(du, only) { return !du || !du.set ? '' : (only ? '' : 'ポジションも付けました。') + (du.open.length ? '空きのある日が ' + du.open.length + ' 日あります（表の「空き」）。' : ''); }
  /** 月の表のます: その人のその日のポジション（部門の帯が2本なら長い方） */
  function dutyCell(bars, k) { var best = null; (bars || []).forEach(function (b) { if (barDeptOf(b) === k && (!best || b.e - b.s > best.e - best.s)) best = b; }); return best ? C.dutyAt(best, A.ctx, k) : null; }
  function dutyRow(k) { return master('duty').data.filter(function (x) { return x.dept === k; })[0] || null; }
  /** 部門 k の行だけを直して自動保存（形が違えば保存せず、下に理由を出す） */
  function saveDuty(k, fn) {
    var rows = C.clone(master('duty').data), r = rows.filter(function (x) { return x.dept === k; })[0]; if (!r) return false;
    fn(r); return editMaster('duty', rows, 'dutyErr');
  }
  function dutyStart(k) {
    var t0 = performance.now(), rows = C.clone(master('duty').data), r = rows.filter(function (x) { return x.dept === k; })[0];
    if (r) r.on = true; else { r = C.dutyDraft(k, A.ctx.tasks); if (!r) { toast('作業がまだありません（人と作業で足します）'); return; } rows.push(r); }
    if (!editMaster('duty', rows, 'dutyErr')) return;
    // できる作業が1つも入っていない人は、全部できると置く（字を付けられるように。名前を押すと直せる）
    var all = []; A.ctx.duty[k].pos.forEach(function (x) { all = all.concat(x.ts); });
    var staff = C.clone(master('staff').data), n = 0;
    staff.forEach(function (p) { if (p.off || deptOfP(p) !== k || (p.jobs || []).some(function (j) { return A.td[j] === k; })) return; p.jobs = (p.jobs || []).concat(all); n++; });
    if (n) editMaster('staff', staff, 'dutyErr');
    drawMonth(); mark('ポジションを始める', performance.now() - t0);
    toast(n ? 'できる作業が入っていなかった ' + n + ' 人は、全部できるにしました（名前を押すと直せます）' : '前半の欄に、担当の字を入れます');
  }
  /** 担当を替える: 前半を替えると、後半は右へ1つ。同じ字の人がいれば、その人から移す */
  function setHome(k, half, pid, v) {
    var t0 = performance.now(), H0 = C.dutyHome(A.ctx, k, A.month) || { a: {}, b: {} }, ring = C.dutyRing(A.ctx, k), x = C.clone(H0[half]);
    Object.keys(x).forEach(function (id) { if (x[id] === v) delete x[id]; });
    if (v) x[pid] = v; else delete x[pid];
    if (saveDuty(k, function (r) { r.ring = ring; r.homes[A.month] = half === 'a' ? { a: x, b: C.dutyShift(x, ring) } : { a: H0.a, b: x }; })) drawMonthKeep();
    mark('担当を替える', performance.now() - t0);
  }
  function shiftHome(k, n) {
    var H0 = C.dutyHome(A.ctx, k, A.month), ring = C.dutyRing(A.ctx, k); if (!H0) return;
    if (saveDuty(k, function (r) { r.ring = ring; r.homes[A.month] = { a: C.dutyShift(H0.a, ring, n), b: C.dutyShift(H0.b, ring, n) }; })) drawMonthKeep();
  }
  /** 担当の表（月の表の上）: 列＝人の並び・行＝前半と後半。まだ始めていない惣菜は「ポジションを始める」だけ */
  function drawDuty(wish) {
    var box = $('dutyBox'), k = A.dept, m = A.S.masters.duty; clear(box);
    box.hidden = !(k && !A.monP && !wish && A.mon && m && !m.none && (C.dutyOn(A.ctx, k) || (DUTY_DEPTS.indexOf(k) >= 0 && canDuty(k))));
    var toc = document.querySelector('#parts a[href="#dutyBox"]'); if (toc) toc.hidden = box.hidden;   // 担当の表が無い部門では、左の目次にも出さない
    if (box.hidden) return;
    if (!C.dutyOn(A.ctx, k)) {
      box.appendChild(h('button', { type: 'button', class: 'btn sm', id: 'dutyStart', text: 'ポジションを始める', onclick: function () { dutyStart(k); } }));
      box.appendChild(h('span', { class: 'dn0', text: '出勤の人に、弁当・寿司・天ぷら・スチーム・揚物を1日1人ずつ付けます' }));
      return;
    }
    var ed = canDuty(k), r = A.ctx.duty[k], ring = C.dutyRing(A.ctx, k), H0 = C.dutyHome(A.ctx, k, A.month), hs = H0 || { a: {}, b: {} }, by = {}, last = C.monthDates(A.month).length, cant = false;
    r.pos.forEach(function (x) { by[x.id] = x; });
    if (A.dutyP && ring.indexOf(A.dutyP) < 0) A.dutyP = '';
    var hr = h('tr', null, h('th', { class: 'stick', scope: 'col' }, '担当 ', info('字のある人が、その半月の担当。空けた人はフリーで、空いた所に入ります。半月ごとに右へ1つずつ動き、次の月も自動で続きます。前半を替えると、後半は右へ1つに直ります。', '担当の表')));
    ring.forEach(function (id) { var p = staffOf(id), on = A.dutyP === id; hr.appendChild(h('th', { scope: 'col', class: on ? 'on' : '' }, h('button', { type: 'button', class: 'dpn', 'data-dp': id, 'aria-expanded': String(on), title: p.name + 'さんの並びと、できるポジション', text: p.name + (on ? ' ▼' : ''), onclick: function () { A.dutyP = on ? '' : id; A.dutyEd = false; drawMonthKeep(); } }))); });
    var tb = h('tbody');
    [['a', '前半', '1〜15日'], ['b', '後半', '16〜' + last + '日']].forEach(function (q) {
      var tr = h('tr', null, h('th', { class: 'stick', scope: 'row' }, q[1] + ' ', h('small', { text: q[2] })));
      ring.forEach(function (id) {
        var p = staffOf(id), v = hs[q[0]][id] || '', no = !!v && !C.dutyCan(p, by[v]); if (no) cant = true;
        tr.appendChild(h('td', { class: (v ? 'has' : '') + (no ? ' cant' : ''), title: no ? p.name + 'さんは' + by[v].name + 'ができない＝フリーで入ります' : '' },
          ed ? h('select', { 'aria-label': p.name + 'さんの' + q[1] + 'の担当', 'data-dh': q[0] + '|' + id, onchange: function () { setHome(k, q[0], id, this.value); } }, [h('option', { value: '', text: '・', selected: !v })].concat(r.pos.map(function (x) { return h('option', { value: x.id, text: x.c, selected: v === x.id }); }))) : h('b', { text: v ? by[v].c : '・' })));
      });
      tb.appendChild(tr);
    });
    box.appendChild(h('div', { class: 'dtw' }, h('table', { class: 'dtt', id: 'dutyTable', 'aria-label': 'ポジションの担当（人×半月）' }, h('thead', null, hr), tb)));
    var none = {}, side = h('div', { class: 'dsd' });
    if (H0) ['a', 'b'].forEach(function (q) { r.pos.forEach(function (x) { if (!ring.some(function (id) { return hs[q][id] === x.id; })) none[x.c] = 1; }); });
    side.appendChild(h('div', { class: 'dlg' }, r.pos.map(function (x) { return h('span', null, h('b', { text: x.c }), x.name); }), h('span', null, h('b', { text: 'F' }), '全部の手伝い')));
    if (!H0) side.appendChild(h('div', { class: 'dwn', text: '前半の欄に、担当の字を入れます（後半と次の月からは、自動で右へ1つずつ）' }));
    else if (Object.keys(none).length) side.appendChild(h('div', { class: 'dwn', text: '担当のいない半月があります: ' + Object.keys(none).join('・') }));
    if (cant) side.appendChild(h('div', { class: 'dwn', text: '点線＝できない人（フリーで入ります）' }));
    if (ed) side.appendChild(h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn sm', id: 'dutyFill', disabled: !!A.mprop, title: '今日からその月の終わりまで、出勤の日と時刻はそのままで、ポジションだけを付け直します（手で直した日はそのまま）', text: 'ポジションを付ける', onclick: function () { proposeMonth('pos'); } }),
      h('button', { type: 'button', class: 'btn sm', id: 'dutyEdit', 'aria-expanded': String(!!A.dutyEd), text: 'ポジションを直す ' + (A.dutyEd ? '▼' : '▶'), onclick: function () { A.dutyEd = !A.dutyEd; A.dutyP = ''; drawMonthKeep(); } }),
      H0 ? h('span', { class: 'dsh', role: 'group', 'aria-label': '担当の字を全部ずらす' }, h('button', { type: 'button', class: 'btn sm', 'data-ds': '-1', title: 'この月の字を、全部左へ1つ', text: '◀', onclick: function () { shiftHome(k, -1); } }), '字をずらす', h('button', { type: 'button', class: 'btn sm', 'data-ds': '1', title: 'この月の字を、全部右へ1つ', text: '▶', onclick: function () { shiftHome(k, 1); } })) : null));
    box.appendChild(side);
    if (ed && A.dutyP) box.appendChild(dutyPerson(k, staffOf(A.dutyP), r, ring));
    if (ed && A.dutyEd) box.appendChild(dutyEditor(k, r, ring));
  }
  /** 名前を押したとき: 並びの場所と、できるポジション（人と作業の「できる作業」と同じ物） */
  function dutyPerson(k, p, r, ring) {
    var i = ring.indexOf(p.id);
    function go(n) { var l = ring.slice(), t = l[i]; l[i] = l[i + n]; l[i + n] = t; if (saveDuty(k, function (x) { x.ring = l; })) drawMonthKeep(); }
    return h('div', { class: 'dex', id: 'dutyPerson' }, h('b', { text: p.name + 'さん' }),
      h('span', { class: 'dsh', role: 'group', 'aria-label': '並びの場所' }, h('button', { type: 'button', class: 'btn sm', 'data-dm': '-1', disabled: i <= 0, title: '並びを左へ', text: '◀', onclick: function () { go(-1); } }), '並び', h('button', { type: 'button', class: 'btn sm', 'data-dm': '1', disabled: i >= ring.length - 1, title: '並びを右へ', text: '▶', onclick: function () { go(1); } })),
      h('span', { class: 'dcan', role: 'group', 'aria-label': 'できるポジション' }, 'できる', r.pos.map(function (x) {
        return h('label', null, h('input', { type: 'checkbox', checked: C.dutyCan(p, x), 'data-dc': x.id, 'aria-label': x.name + 'ができる', onchange: function () {
          var on = this.checked, st = C.clone(master('staff').data);
          st.forEach(function (q) { if (q.id !== p.id) return; q.jobs = (q.jobs || []).filter(function (j) { return x.ts.indexOf(j) < 0; }); if (on) q.jobs = q.jobs.concat(x.ts); });
          if (editMaster('staff', st, 'dutyErr')) drawMonthKeep();
        } }), x.c + ' ' + x.name);
      })),
      h('button', { type: 'button', class: 'btn sm', text: '閉じる', onclick: function () { A.dutyP = ''; drawMonthKeep(); } }));
  }
  /** ポジションのつくり方（店ごと）: 字と名前・入れる作業を、まとめる・分ける・外す・足す */
  function dutyEditor(k, r, ring) {
    var tm = {}, used = {}, row = dutyRow(k), ps = ring.map(staffOf);
    A.ctx.tasks.forEach(function (t) { if (!t.off && deptOfT(t) === k && t.kind === 'other') tm[t.id] = t; });
    r.pos.forEach(function (x) { x.ts.forEach(function (t) { used[t] = true; }); });
    function at(x, id) { for (var i = 0; i < x.pos.length; i++) if (x.pos[i].id === id) return i; return -1; }
    function put(fn) { if (saveDuty(k, fn)) drawMonthKeep(); }
    function marks(x, but) { return x.pos.filter(function (q) { return q.id !== but; }).map(function (q) { return q.c; }); }
    var tb = h('tbody');
    r.pos.forEach(function (x, i) {
      var nx = r.pos[i + 1], n = ps.filter(function (p) { return C.dutyCan(p, x); }).length;
      tb.appendChild(h('tr', { 'data-pos': x.id },
        h('td', null, txt(x.c, function (v, el) { v = v.trim(); if (saveDuty(k, function (y) { y.pos[at(y, x.id)].c = v; })) drawMonthKeep(); else el.classList.add('bad'); }, { cls: 'dc1', label: x.name + 'の字', max: 2 })),
        h('td', null, txt(x.name, function (v, el) { v = v.trim(); if (saveDuty(k, function (y) { y.pos[at(y, x.id)].name = v; })) drawMonthKeep(); else el.classList.add('bad'); }, { cls: 'dn1', label: x.name + 'の名前', max: 12 })),
        h('td', { text: x.ts.map(function (t) { return tm[t] ? tm[t].name : '?'; }).join('・') }),
        h('td', { class: 'num' + (n ? '' : ' bad'), text: n + '人' }),
        h('td', { class: 'dai' }, h('input', { type: 'checkbox', checked: x.aid, 'data-de': 'aid', 'aria-label': x.name + 'は応援に任せる', onchange: function () { var on = this.checked; put(function (y) { var q = y.pos[at(y, x.id)]; if (on) q.aid = true; else delete q.aid; }); } })),
        h('td', { class: 'dbt' },
          nx ? h('button', { type: 'button', class: 'btn sm', 'data-de': 'join', text: nx.name + 'とまとめる', onclick: function () { put(function (y) { var a = y.pos[at(y, x.id)], j = at(y, nx.id), b = y.pos[j]; a.ts = a.ts.concat(b.ts); a.name = (a.name + '・' + b.name).slice(0, 12); y.pos.splice(j, 1); }); } }) : null,
          x.ts.length > 1 && r.pos.length < C.DUTY_MAX ? h('button', { type: 'button', class: 'btn sm', 'data-de': 'cut', text: '分ける', onclick: function () { put(function (y) { var j = at(y, x.id), us = marks(y, x.id), room = C.DUTY_MAX - y.pos.length + 1, l = x.ts.slice(0, room).map(function (t, q) { var c = C.dutyMark(tm[t].name, us); us.push(c); return { id: q ? 'd_' + hex(6) : x.id, name: tm[t].name.slice(0, 12), c: c, ts: q === room - 1 ? x.ts.slice(q) : [t] }; }); Array.prototype.splice.apply(y.pos, [j, 1].concat(l)); }); } }) : null,
          r.pos.length > 1 ? h('button', { type: 'button', class: 'btn sm', 'data-de': 'out', text: '外す', title: x.name + 'を、ポジションから外す（作業は残る）', onclick: function () { put(function (y) { y.pos.splice(at(y, x.id), 1); }); } }) : null)));
    });
    var rest = Object.keys(tm).filter(function (t) { return !used[t]; });
    return h('div', { class: 'dex', id: 'dutyEditor' },
      h('table', { class: 'dtt ded' }, h('thead', null, h('tr', null, ['字', '名前', '入る作業', 'できる人', '応援に任せる', ''].map(function (t) { return h('th', { scope: 'col' }, t, t === '応援に任せる' ? [' ', info('人が足りない日は、☑ のポジションが空くように置きます（応援の人が入る所）。', '応援に任せる')] : null); }))), tb),
      h('div', { class: 'row' }, rest.length && r.pos.length < C.DUTY_MAX ? 'ポジションに足す' : null, r.pos.length < C.DUTY_MAX ? rest.map(function (t) { return h('button', { type: 'button', class: 'btn sm', 'data-de': 'add', text: '＋ ' + tm[t].name, onclick: function () { put(function (y) { y.pos.push({ id: 'd_' + hex(6), name: tm[t].name.slice(0, 12), c: C.dutyMark(tm[t].name, marks(y)), ts: [t] }); }); } }); }) : null,
        h('button', { type: 'button', class: 'btn sm', text: '閉じる', onclick: function () { A.dutyEd = false; drawMonthKeep(); } }),
        h('button', { type: 'button', class: 'btn sm dstop', id: 'dutyStop', text: 'ポジションをやめる', title: 'この部門の月の表と提案を、始める前の形に戻す（担当の表は残る）', onclick: function () { A.dutyEd = false; if (saveDuty(k, function (y) { y.on = false; })) { drawMonth(); toast('ポジションをやめました', { label: '元に戻す', fn: function () { if (saveDuty(k, function (y) { y.on = true; })) drawMonth(); } }); } } })));
  }
  /** その日のポジションを替える釦（押したますのすぐ下）。ほかの人が入っている所を押すと、2人が入れ替わる */
  function dutyDay(p, date) {
    var k = dutyK(), dp = dateParts(date), W = monWeek(dp.week); if (!k || !canDuty(k) || !canP(p) || !W) return null;
    var bars = W.days[dp.d].filter(function (b) { return barDeptOf(b) === k; }), cur = dutyCell(bars.filter(function (b) { return b.st === p.id; }), k), who = {};
    if (!bars.some(function (b) { return b.st === p.id; })) return null;
    bars.forEach(function (b) { if (b.st === p.id) return; var z = C.dutyAt(b, A.ctx, k); if (z && z.id) who[z.id] = b; });
    var l = A.ctx.duty[k].pos.map(function (x) { return { id: x.id, c: x.c, name: x.name, can: C.dutyCan(p, x), o: who[x.id] }; }).concat([{ id: C.DUTY_F, c: 'F', name: '全部の手伝い', can: true }]);
    return h('div', { class: 'pled dpos', role: 'group', 'aria-label': 'この日のポジション' }, h('span', { class: 'pll', text: 'ポジション' }), l.map(function (x) {
      var on = !!cur && cur.id === x.id, g = x.o && x.o.g, o = x.o && !g ? staffOf(x.o.st) : null;
      return h('button', { type: 'button', class: 'btn sm pv' + (on ? ' on' : ''), 'data-py': x.id, 'aria-pressed': String(on), disabled: !x.can || !!g, title: !x.can ? p.name + 'さんはできない' : g ? '応援の人が入っている' : o ? o.name + 'さんと入れ替わる' : '', onclick: function () { if (!on) setDayPos(p, date, x.id); } }, h('b', { text: x.c }), ' ' + x.name + (o ? '（⇄ ' + o.name + '）' : ''));
    }));
  }
  function setDayPos(p, date, id) {
    var t0 = performance.now(), k = dutyK(), dp = dateParts(date), W = monWeek(dp.week); if (!k || !W) return;
    var ps = A.ctx.duty[k].pos, find = function (q) { return ps.filter(function (x) { return x.id === q; })[0] || null; }, prev = C.clone(W.days[dp.d]), bars = C.clone(prev);
    var mine = bars.filter(function (b) { return b.st === p.id && barDeptOf(b) === k; }), was = dutyCell(mine, k), x = find(id), ob = null;
    if (!mine.length) return;
    if (x) bars.forEach(function (b) { if (b.st === p.id || b.g || barDeptOf(b) !== k) return; var z = C.dutyAt(b, A.ctx, k); if (z && z.id === id) ob = b; });
    var o = ob ? staffOf(ob.st) : null, to = was ? find(was.id) : null, back = o && to && C.dutyCan(o, to) ? to : null;
    if (ob) { C.dutySet(ob, back, k); ob.fix = true; }
    mine.forEach(function (b) { C.dutySet(b, x, k); b.fix = true; });
    dayPut(dp.week, dp.d, bars); drawMonthKeep();
    var nb = document.querySelector('.dpos button[data-py="' + id + '"]'); if (nb) nb.focus({ preventScroll: true });
    mark('その日のポジションを替える', performance.now() - t0);
    toast(p.name + 'さん → ' + (x ? x.name : 'F') + (o ? '・' + o.name + 'さん → ' + (back ? back.name : 'F') : ''), { label: '元に戻す', fn: function () { dayPut(dp.week, dp.d, prev); drawMonthKeep(); } });
  }
  /** 月の表から、ある日の帯を替える: いま開いている週は週の表と同じ保存・ほかの週は手が止まって 0.7 秒でまとめて1往復 */
  function dayPut(week, d, bars, label) {
    if (A.W && A.week === week) { change(function (days) { days[d] = C.clone(bars); return [d]; }, label || 'ポジション'); if (A.mon && A.mon.weeks[week] && A.mon.weeks[week] !== A.W) A.mon.weeks[week].days[d] = C.clone(bars); return; }
    [A.weeks[week], A.mon && A.mon.weeks[week]].forEach(function (W) { if (W) W.days[d] = C.clone(bars); });
    A.yq[week + '|' + d] = true;
    clearTimeout(A.ytimer); setSave('busy', '保存を待っています…'); A.ytimer = setTimeout(flushDays, SAVE_WAIT);
  }
  async function flushDays(opt) {
    clearTimeout(A.ytimer); A.ytimer = 0;
    if (A.ysaving || !Object.keys(A.yq || {}).length) return;
    var code = A.code, by = {}, sent = {}, t0 = performance.now(), wOf = function (wk) { return (A.mon && A.mon.code === code && A.mon.weeks[wk]) || A.weeks[wk] || null; };
    Object.keys(A.yq).sort().forEach(function (key) { var wk = key.split('|')[0], d = Number(key.split('|')[1]), W = wOf(wk); if (!by[wk] && Object.keys(by).length >= 6) return; delete A.yq[key]; if (!W) return; (by[wk] = by[wk] || []).push({ d: d, ver: W.ver[d], bars: C.clone(W.days[d]) }); sent[key] = true; });
    var ws = Object.keys(by).map(function (wk) { return { week: wk, days: by[wk] }; }); if (!ws.length) return;
    A.ysaving = true; setSave('busy', '保存中…');
    try {
      var r = await callGAS('saveWeeks', { store: code, opId: rid('y'), weeks: ws }, opt), lost = 0; A.mrev = (A.mrev || 0) + 1;
      if (A.code === code) (r.weeks || []).forEach(function (w) {
        var tg = []; [A.W && A.week === w.week ? A.W : null, A.weeks[w.week], A.mon && A.mon.code === code ? A.mon.weeks[w.week] : null].forEach(function (W) { if (W && tg.indexOf(W) < 0) tg.push(W); });
        (w.saved || []).forEach(function (d) { tg.forEach(function (W) { W.ver[d] = w.ver[d]; }); });   // 送っている間に替えた中身は残す（次に送る）
        (w.conflicts || []).forEach(function (c) {
          var x = by[w.week].filter(function (q) { return q.d === c.d; })[0], eq = !!x && same(x.bars, c.bars); if (!eq) lost++;
          tg.forEach(function (W) { W.ver[c.d] = c.ver; if (!A.yq[w.week + '|' + c.d]) W.days[c.d] = C.clone(c.bars); });
        });
      });
      if (lost) toast('ほかの人が先に直した ' + lost + ' 日は、その人の直しにしました');
      setSave('ok', '✓ 自動保存 ' + nowHm(), 'days'); mark('その日のポジションの保存', performance.now() - t0);
    } catch (e) {
      if (retryable(e) && A.code === code) { Object.keys(sent).forEach(function (key) { A.yq[key] = true; }); setSave('ng', '⚠ 保存できませんでした（' + e.message + '）・5 秒後にもう一度送ります'); A.ytimer = setTimeout(flushDays, 5000); }
      else { setSave('ng', '⚠ 保存できない直しがありました'); toast('保存できませんでした: ' + e.message + '（読み直しました）'); loadMonth(true); }
    } finally { A.ysaving = false; }
    if (Object.keys(A.yq).length && !A.ytimer) A.ytimer = setTimeout(flushDays, SAVE_WAIT);
    if (A.screen === 'month') drawMonthKeep(); else if (A.screen === 'shift' && A.W) renderShift();
  }
  // ================================================================ 入力の流れ（0.6.0・PO 2026-12-30）: 出勤日 → ポジション → 時間帯
  //   部門で段が変わる。固定の部門（そろって始まる・決まった時間）: 出勤日 →（ポジション）→ 時間帯〈自動〉／客の波の部門（レジ）: 出勤日 → 時間帯〈週の表〉。
  //   段の中身は今ある表のまま: 出勤日・ポジション・固定の時間帯＝月の表の見方・レジの時間帯＝週の表。書き手は増やさない（月の字＝saveMonth・帯＝saveWeeks）
  function flowSteps(k) {
    if (!k) return [];
    var l = [{ id: 'days', name: '出勤日' }];
    if (C.dutyOn(A.ctx, k) || (DUTY_DEPTS.indexOf(k) >= 0 && canDuty(k))) l.push({ id: 'pos', name: 'ポジション' });
    l.push({ id: 'time', name: '時間帯', week: !C.patOn(A.ctx, k) && !C.patFixed(A.ctx, k) });
    return l;
  }
  /** その部門の、今月の進みぐあい（月を読んだ後だけ・まだなら null） */
  function flowInfo(k, l) {
    if (!A.mon || A.mon.code !== A.code || (A.screen === 'shift' && C.monthWeeks(A.mon.month).indexOf(A.week) < 0)) return null;
    var on = C.dutyOn(A.ctx, k), ps = A.ctx.staff.filter(function (p) { return !p.off && deptOfP(p) === k; }), pm = planMap(A.mon), today = todayStr(), n = {}, f = { ps: ps.length, left: 0, any: false, bar: false, un: 0, open: 0, raw: 0, st: {} };
    ps.forEach(function (p) { n[p.id] = 0; });
    C.monthDates(A.mon.month).forEach(function (x) {
      var W = monWeek(x.week), bs = W ? W.days[x.d] : [], on1 = {}, un = false, raw = false, fut = x.date >= today;
      bs.forEach(function (b) {
        if (b.g || barDeptOf(b) !== k) return;
        f.any = f.bar = true; on1[b.st] = true; if (!fut) return;
        if (C.isPlanBar(b)) raw = true; if (on && !C.dutyAt(b, A.ctx, k)) un = true;
      });
      if (un) f.un++; if (raw) f.raw++;
      if (on && fut && C.dutyOpen(bs, A.ctx, k).length) f.open++;
      ps.forEach(function (p) { var v = (pm[p.id] || {})[x.date]; if (v) f.any = true; if (on1[p.id] || v === '有休' || C.isWorkV(v)) n[p.id]++; });
    });
    // 目標の日数があれば、その数と同じか。無い人は、まだ決めていない日が残っていないか（1週だけ入れて「済み」にしない）
    var un0 = undDays(ps, pm);
    ps.forEach(function (p) { var g = goalOf(p.id); if (g === null ? !n[p.id] || un0[p.id].length : n[p.id] !== g) f.left++; });
    f.n = n; f.ok = { days: f.any && !f.left, pos: on && f.bar && !f.un, time: f.any && !f.raw };
    l.forEach(function (s) {
      f.st[s.id] = s.id === 'days' ? (!f.any ? 'これから' : f.left ? 'あと ' + f.left + ' 人' : '済み')
        : s.id === 'pos' ? (!on ? '決めるときだけ' : !f.bar ? 'これから' : f.un ? 'あと ' + f.un + ' 日' : f.open ? '空き ' + f.open + ' 日' : '済み')
        : !s.week ? '自動' : f.raw ? 'あと ' + f.raw + ' 日' : 'ここが大事';
      if (!f.todo && !f.ok[s.id] && (s.week || s.id === 'days' || (s.id === 'pos' && on))) f.todo = s.id;   // ポジションを決めない部門は、出勤日で完了（0.7.0）
    });
    return f;
  }
  function flowKey() { return A.code + '|' + A.dept + '|' + A.month; }
  /** 月の表の段を決める: 部門か月を替えたら、まだ済んでいない最初の段から（全部済みならポジション・無い部門は出勤日） */
  function syncStep() {
    var k = A.dept, l = flowSteps(k); if (!k) { A.step = ''; return; }
    if (A.mon && A.stepKey !== flowKey()) { var f = flowInfo(k, l); A.stepKey = flowKey(); A.step = (f && f.todo) || (C.dutyOn(A.ctx, k) ? 'pos' : 'days'); }
    if (!l.some(function (s) { return s.id === A.step && !s.week; })) A.step = 'days';
  }
  async function goStep(id) {
    var s = flowSteps(A.dept).filter(function (x) { return x.id === id; })[0]; if (!s) return;
    var t0 = performance.now(), today = todayStr();
    pushHist(); A.monP = ''; A.monSel = null; A.monMode = 'shift';
    if (s.week) {
      var ws = C.monthWeeks(A.month || monthDefault());
      if (ws.indexOf(A.week) < 0) { await flush(); A.week = ws.filter(function (w) { return C.addDays(w, 6) >= today; })[0] || ws[0]; A.undo = []; A.redo = []; A.sel = null; A.conflict = {}; loadWeek(A.week); prefetch(); }
      showScreen('shift', { noPush: true });
    } else {
      if (!A.month || (A.screen === 'shift' && C.monthWeeks(A.month).indexOf(A.week) < 0)) A.month = monthDefault();
      A.step = id; A.stepKey = flowKey(); showScreen('month', { noPush: true });
    }
    var b = document.querySelector('.scr:not([hidden]) .fst[data-st="' + id + '"]'); if (b) b.focus({ preventScroll: true });
    mark('段を替える', performance.now() - t0);
  }
  /** 「次へ」: ポジションがまだなら付けてから・客の波の部門は、決めた出勤日に時間を合わせて置いてから、次の段へ */
  async function flowNext() {
    var k = A.dept, l = flowSteps(k), i = l.map(function (s) { return s.id; }).indexOf(A.screen === 'shift' ? 'time' : A.step), nx = l[i + 1], f = flowInfo(k, l);
    if (!nx || A.mprop) return;
    if (nx.id === 'pos' && f && C.dutyOn(A.ctx, k) && (f.un || A.posDirty === flowKey()) && canMonProp()) { goStep('pos'); await proposeMonth('pos', true); return; }
    if (nx.week && f && f.raw && canMonProp()) await proposeMonth('time', true);
    goStep(nx.id);
  }
  function renderFlow() {
    if (!A.S || (A.screen !== 'month' && A.screen !== 'shift')) return;
    var box = $(A.screen === 'month' ? 'flowM' : 'flowW'), k = A.dept, l = flowSteps(k), ae = document.activeElement, foc = ae && box.contains(ae) ? (ae.getAttribute('data-st') ? '.fst[data-st="' + ae.getAttribute('data-st') + '"]' : ae.id ? '#' + ae.id : '') : '';
    clear(box); box.hidden = !l.length || (A.screen === 'month' && !!A.monP); if (box.hidden) return;
    var cur = A.screen === 'shift' ? 'time' : A.step, f = flowInfo(k, l), i = l.map(function (s) { return s.id; }).indexOf(cur), nx = l[i + 1], ed = can('edit') && myDept(k);
    box.appendChild(h('nav', { class: 'fsteps', 'aria-label': deptName(k) + 'の入力の流れ' }, l.map(function (s, j) {
      return [j ? h('span', { class: 'far', 'aria-hidden': 'true', text: '→' }) : null, h('button', { type: 'button', class: 'fst' + (f && f.st[s.id] === '済み' ? ' ok' : f && f.ok[s.id] && s.id === 'pos' ? ' gap' : '') + (f && f.todo === s.id ? ' todo' : '') + (s.id === 'time' && !s.week ? ' quiet' : ''), 'data-st': s.id, 'aria-current': s.id === cur ? 'step' : null, onclick: function () { if (s.id !== cur) goStep(s.id); } },
        h('b', { text: String(j + 1) }), h('span', { text: s.name }), f ? h('small', { text: f.st[s.id] }) : !s.week && s.id === 'time' ? h('small', { text: '自動' }) : null)];
    }).reduce(function (a, b) { return a.concat(b); }, []).filter(Boolean)));
    var msg = '', btns = [], hot = false, on = C.dutyOn(A.ctx, k);
    if (cur === 'days') {
      if (!f) msg = '';
      else if (!f.ps) { msg = 'この部門には、まだ人がいません'; btns.push(h('button', { type: 'button', class: 'btn sm pri', id: 'flowStaff', text: '人と作業で足す', onclick: function () { showScreen('staff'); } })); }
      else if (!f.any) msg = '休みの日のますを押します（空欄＝出勤）';
      else if (f.left) msg = '休みの日を押します（空欄＝出勤）。まだの人 ' + f.left + ' 人';
      else { var fin = !(nx && (nx.week || on)); msg = fin ? '✓ これで完了です（時刻は自動）' : '出勤日がそろいました'; hot = !fin; }
    } else if (cur === 'pos') {
      if (f) msg = !on ? '「ポジションを始める」を押します' : !C.dutyHome(A.ctx, k, A.month) ? '前半の欄に、担当の字を入れます' : f.un ? 'まだ付いていない日が ' + f.un + ' 日あります' : f.open ? '黄色の ' + f.open + ' 日は、応援が要ります' : '全部の日に付きました';
      if (f && on && f.un && ed) btns.push(h('button', { type: 'button', class: 'btn sm pri', id: 'flowPos', disabled: !!A.mprop, text: 'ポジションを付ける', onclick: function () { proposeMonth('pos'); } }));
      hot = !!(f && f.ok.pos);
    } else msg = l[i] && l[i].week ? 'お客さまの多い時間に合わせて、帯をずらします（赤＝足りない）' : '時刻は自動で入っています。直す日だけ、ますを押します';
    if (A.mprop && A.mpText) msg = A.mpText;
    if (nx && (!f || f.ps)) btns.push(h('button', { type: 'button', class: 'btn sm fgo' + (hot ? ' pri' : ''), id: 'flowNext', disabled: !!A.mprop, onclick: flowNext }, nx.id === 'pos' && !on ? 'ポジションも決める' : '次へ: ' + nx.name + (nx.id === 'pos' && f && f.un ? 'を付ける' : ''), ' ▶'));
    box.appendChild(h('div', { class: 'fnx' }, h('span', { class: 'fmsg', 'aria-live': 'polite', text: msg }), btns));
    if (foc) { var nb = box.querySelector(foc); if (nb) nb.focus({ preventScroll: true }); }
  }
  // ---- 出勤日の段（0.7.0）: 空欄か ○＝出勤・◎＝わけのある出勤。ますを押すと 公休 → 有休 → ◎ → ○。月の日数の目標（決めた人だけ・有休も数える）
  function goalOf(pid) { var r = A.mon ? planRow(A.mon, pid, A.dept, false) : null; return r && typeof r.goal === 'number' ? r.goal : null; }
  function goalDef(p) { return Math.min(31, Math.round(C.contractOf(p, A.ctx.P).days * C.monthDates(A.month).length / 7)); }
  function setGoal(pid, n) {
    var k = A.month + '|' + A.dept, q = A.pq[k] || (A.pq[k] = { code: A.code, month: A.month, dept: A.dept, rows: {} });
    (q.goals || (q.goals = {}))[pid] = n; planLocal(A.mon);
    clearTimeout(A.ptimer); setSave('busy', '保存を待っています…'); A.ptimer = setTimeout(flushPlan, SAVE_WAIT);
  }
  function dayBarsOf(p, date) { var x = dateParts(date), W = monWeek(x.week); return W ? W.days[x.d].filter(function (b) { return b.st === p.id && !b.g && barDeptOf(b) === A.dept; }) : []; }
  /** 空欄を読み分ける（0.7.0・空欄＝出勤なので、まだ決めていない人と、提案が休みにした日を見分ける）。
   *  人ごとの「まだ」の週 { 人: { 週: true } } ＝ 今日からの丸ごとの週に出勤が1日も無い・月のどこにも出勤が無い人は全部の週 */
  function undWeeks(ps, pm) {
    var today = todayStr(), wk = {}, has = {}, any = {}, out = {}, k = A.dept;
    ps.forEach(function (p) { has[p.id] = {}; });
    C.monthDates(A.mon.month).forEach(function (x) {
      var W = monWeek(x.week); wk[x.week] = (wk[x.week] || 0) + 1;
      (W ? W.days[x.d] : []).forEach(function (b) { if (!b.g && has[b.st] && barDeptOf(b) === k) has[b.st][x.week] = any[b.st] = true; });
      ps.forEach(function (p) { if (C.isWorkV((pm[p.id] || {})[x.date])) has[p.id][x.week] = any[p.id] = true; });
    });
    ps.forEach(function (p) { var m = out[p.id] = {}; if (deptOfP(p) !== k) return; Object.keys(wk).forEach(function (w) { if (!has[p.id][w] && (!any[p.id] || (wk[w] === 7 && w >= today))) m[w] = true; }); });
    return out;
  }
  /** その人がその日に入れるか（入れる曜日・希望の × と、希望の日だけの人） */
  function dayOpen(p, x, wm) { var w = (wm.m[p.id] || {})[x.date]; return w ? w !== '×' : !wm.only[p.id] && !!C.availOf(p, x.d); }
  /** 人ごとの、まだ決めていない日（今日から・入れる日だけ）{ 人: [日] } ＝ 最初の休みを押したときに、空欄の出勤を置く日 */
  function undDays(ps, pm) {
    var today = todayStr(), wm = wishMap(A.mon), un = undWeeks(ps, pm || (pm = planMap(A.mon))), out = {}, ds = C.monthDates(A.mon.month).filter(function (x) { return x.date >= today; });
    ps.forEach(function (p) { out[p.id] = ds.filter(function (x) { return un[p.id][x.week] && !(pm[p.id] || {})[x.date] && dayOpen(p, x, wm); }).map(function (x) { return x.date; }); });
    return out;
  }
  /** いまの字: 公休・有休・◎・出（○）・'*'（空欄の出勤）・'-'（決めていない休み）・''（まだ） */
  function dayState(p, date) {
    var r = planRow(A.mon, p.id, A.dept, false), v = (r && r.days[date]) || ''; if (v) return v;
    if (dayBarsOf(p, date).length) return C.BLANK_ON;
    var x = dateParts(date); return undWeeks([p], planMap(A.mon))[p.id][x.week] && dayOpen(p, { date: date, d: x.d }, wishMap(A.mon)) ? '' : '-';
  }
  function canTap(p) { return !!p && !p.guest && !p.off && !p.masked && canPlan(A.dept) && C.deptsOf(p, A.td).indexOf(A.dept) >= 0; }
  var DAY_NEXT = { '': '公休', '*': '公休', '出': '公休', '公休': '有休', '有休': '◎', '◎': '出', '-': '出' };
  function pvName(v) { return v === '出' ? '○' : v; }
  function dayTap(pid, date, key) {
    var p = staffOf(pid); if (!canTap(p) || !A.mon) return false;
    PW.close();
    var t0 = performance.now(), cur = dayState(p, date), to = DAY_NEXT[cur], x = dateParts(date), W = monWeek(x.week);
    // その人の最初の休み: まだ決めていない日を、空欄の出勤にする（元に戻せる）
    var rest = !cur && date >= todayStr() ? undDays([p])[pid].filter(function (d) { return d !== date; }) : [];
    // 手で直した帯は、窓口は外さない（取り込みから守る）→ ここで押したときだけ外し、元に戻せるようにする
    var hand = C.PLAN_OFF[to] && date >= todayStr() ? dayBarsOf(p, date).filter(function (b) { return b.fix && !C.isPlanBar(b); }) : [];
    if (hand.length) {
      var prev = C.clone(W.days[x.d]), ids = hand.map(function (b) { return b.id; }), memo = memoOf(pid, date);
      dayPut(x.week, x.d, W.days[x.d].filter(function (b) { return ids.indexOf(b.id) < 0; }), '出勤日');
      toast(p.name + 'さんの ' + C.dayLabel(x.week, x.d) + 'を' + to + 'にしました（手で直した時間も外しました）', { label: '元に戻す', fn: function () { dayPut(x.week, x.d, prev, '出勤日'); setPlans([[pid, date, C.isWorkV(cur) ? cur : C.BLANK_ON]]); if (memo) setMemo(pid, date, memo); drawMonthKeep(); } });
    }
    setPlans([[pid, date, to]].concat(blanks(pid, rest, C.BLANK_ON))); drawMonthKeep(); mark('出勤日を替える', performance.now() - t0);
    if (rest.length) toast(p.name + 'さん: 残りの ' + rest.length + ' 日は出勤（空欄）にしました', { label: '元に戻す', fn: function () { setPlans([[pid, date, '']].concat(blanks(pid, rest, ''))); drawMonthKeep(); } });
    if (to === '◎') openMemo(p, date, key);
    return true;
  }
  function blanks(pid, ds, v) { return ds.map(function (d) { return [pid, d, v]; }); }
  /** 「まだ」の釦: その人の決めていない日を、全部 空欄の出勤にする（休みの無い人・休みだけ先に入れてあった人） */
  function fillOne(pid) {
    var p = staffOf(pid); if (!canTap(p)) return;
    var t0 = performance.now(), ds = undDays([p])[pid]; if (!ds.length) return;
    setPlans(blanks(pid, ds, C.BLANK_ON)); drawMonthKeep(); mark('出勤日を替える', performance.now() - t0);
    toast(p.name + 'さん: ' + ds.length + ' 日を出勤（空欄）にしました', { label: '元に戻す', fn: function () { setPlans(blanks(pid, ds, '')); drawMonthKeep(); } });
  }
  /** ◎のわけを書く欄（小窓と、ますの下の欄で同じ物）。候補は、この月に書いたわけ → よくあるわけ */
  function memoBox(p, date) {
    var inp = h('input', { type: 'text', class: 'memo', id: 'memoIn', maxlength: String(C.MEMO_MAX), value: memoOf(p.id, date), placeholder: '応援・研修など', 'aria-label': '◎のわけ（' + C.MEMO_MAX + ' 字まで・なくてもよい）', oninput: function () { setMemo(p.id, date, this.value.trim()); } });
    var l = []; A.mon.plan.forEach(function (r) { Object.keys(r.memo || {}).forEach(function (d) { if (l.indexOf(r.memo[d]) < 0) l.push(r.memo[d]); }); });
    ['応援', '研修', '棚卸', '会議', '時間ちがい'].forEach(function (w) { if (l.indexOf(w) < 0) l.push(w); });
    return h('div', { class: 'memob' }, h('label', null, h('span', { text: '◎のわけ' }), inp),
      h('div', { class: 'memoc' }, l.slice(0, 6).map(function (w) { return h('button', { type: 'button', class: 'btn sm', 'data-memo': w, text: w, onclick: function () { inp.value = w; setMemo(p.id, date, w); if (PW.anchor()) { PW.close(true); drawMonthKeep(); } } }); })));
  }
  function mcOf(pid, date) { return document.querySelector('#monTable button.mc[data-pid="' + pid + '"][data-date="' + date + '"]'); }
  function openMemo(p, date, key) {
    var el = mcOf(p.id, date), x = dateParts(date); if (!el) return;
    var b = PW.open(el, { label: p.name + 'さん ' + C.dayLabel(x.week, x.d) + ' ◎のわけ', find: function () { return A.screen === 'month' ? mcOf(p.id, date) : null; } }); if (!b) return;
    b.appendChild(h('b', { class: 'memot', text: p.name + 'さん　' + C.dayLabel(x.week, x.d) })); b.appendChild(memoBox(p, date)); PW.place();
    if (!key) el.focus({ preventScroll: true });   // マウスのときは、ますに残す（もう一度押すと ○）。キーのときは小窓へ
  }
  /** 出勤日の段の右の2列: 日数（有休も数える）と目標。目標を打つと、その行だけ直す（表は描き直さない） */
  function goalCells(p, n, own, un) {
    var g = own ? goalOf(p.id) : null, a = h('td', { class: 'num dcnt' }), b = h('td', { class: 'num dgoal' });
    function paint() { var d = g === null || un ? 0 : n - g; clear(a); if (un) { a.appendChild(canTap(p) ? h('button', { type: 'button', class: 'nyet', 'data-fill': p.id, title: '休みのほかの日を、全部 出勤（空欄）にします', text: 'まだ' }) : h('span', { class: 'nyet', text: 'まだ' })); return; } a.appendChild(h('b', { text: String(n) })); if (d) a.appendChild(h('small', { text: (d > 0 ? '+' : '−') + Math.abs(d) })); a.classList.toggle('ng', !!d); a.classList.toggle('ok', g !== null && !d); a.title = g === null ? '' : d ? '目標より ' + Math.abs(d) + ' 日' + (d > 0 ? '多い' : '少ない') : '目標どおり'; }
    paint();
    if (own && canTap(p)) b.appendChild(h('input', { type: 'text', inputmode: 'numeric', class: 'goal', maxlength: '2', 'data-goal': p.id, value: g === null ? '' : String(g), placeholder: String(goalDef(p)), 'aria-label': p.name + 'さんの' + monLabel(A.month) + 'の出勤日数の目標（有休も数える）',
      onchange: function () { var v = this.value.normalize('NFKC').trim(), x = v === '' ? null : Number(v); if (x !== null && !(x >= 0 && x <= 31 && Math.round(x) === x)) { this.classList.add('bad'); return; } this.classList.remove('bad'); this.value = v; g = x; setGoal(p.id, x); paint(); renderFlow(); },
      onkeydown: function (e) { if (e.key !== 'Enter' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return; e.preventDefault(); var l = [].slice.call(document.querySelectorAll('#monTable input.goal')), t = l[l.indexOf(this) + (e.key === 'ArrowUp' ? -1 : 1)]; if (t) { t.focus(); t.select(); } else this.blur(); } }));
    else if (g !== null) b.textContent = String(g);
    return [a, b];
  }
  /** 固定の部門の時間帯: その日だけの時間を、ますの下でそのまま直す（帯が1本・作業が1つの日） */
  function dayTime(p, date) {
    var bs = dayBarsOf(p, date), b = bs[0], x = dateParts(date); if (A.step !== 'time' || bs.length !== 1 || b.segs.length !== 1 || !canP(p) || !canBar(b)) return null;
    var el = h('input', { type: 'text', class: 'dtime', id: 'dayTime', value: hm(b.s) + '-' + hm(b.e), maxlength: '13', 'aria-label': 'この日の時間（例 8:00-16:30）', onchange: function () {
      var r = C.parseRange(this.value), w = C.planWin(A.ctx), W = monWeek(x.week), prev = C.clone(W.days[x.d]), id = b.id;
      if (!r || r[0] < w[0] || r[1] > w[1]) { this.classList.add('bad'); toast('時間は 8:00-16:30 の形で（' + hm(w[0]) + '〜' + hm(w[1]) + ' の中）'); return; }
      var days = C.clone(prev), nb = days.filter(function (y) { return y.id === id; })[0]; nb.s = r[0]; nb.e = r[1]; nb.segs[0].s = r[0]; nb.segs[0].e = r[1]; nb.fix = true; delete nb.marks; C.fixBreak(nb, A.ctx.P);
      if (days.some(function (o) { return o.id !== id && o.st === nb.st && o.s < nb.e && nb.s < o.e; })) { this.classList.add('bad'); toast('ほかの帯と重なります'); return; }
      dayPut(x.week, x.d, days, '時間'); drawMonthKeep(); toast(p.name + 'さん ' + C.dayLabel(x.week, x.d) + ' → ' + hm(r[0]) + '〜' + hm(r[1]), { label: '元に戻す', fn: function () { dayPut(x.week, x.d, prev, '時間'); drawMonthKeep(); } });
    } });
    return h('div', { class: 'pled' }, h('span', { class: 'pll', text: 'この日の時間' }), el);
  }
  /** 1か月の提案で、月の日数の目標を決めた人を、週ごとに何日置くか。返す [週の順]{ 人の番号: 新しく置く日数 } */
  function goalQuota(ws, dept, only) {
    var out = ws.map(function () { return {}; });
    if (!dept) return out;
    A.ctx.staff.forEach(function (p) {
      var g = goalOf(p.id); if (g === null || p.off || deptOfP(p) !== dept || (only && !only[p.id])) return;
      var r = planRow(A.mon, p.id, dept, false), have = 0;
      var free = ws.map(function (w) {
        var n = 0; if (!w.W) return 0;
        for (var d = 0; d < 7; d++) {
          var dt = C.addDays(w.week, d); if (dt.slice(0, 7) !== A.month) continue;
          var v = (r && r.days[dt]) || '', mine = w.W.days[d].filter(function (b) { return b.st === p.id && !b.g; }), wv = w.wish && w.wish[d] ? w.wish[d][p.id] : undefined;
          if (v === '有休' || mine.some(function (b) { return !w.sel[d] || b.fix || C.isMonBar(b); })) have++;
          else if (w.sel[d] && v !== '公休' && wv !== 'x' && (wv || C.availOf(p, d))) n++;
        }
        return n;
      });
      C.monthQuota(g - have, free).forEach(function (n, i) { out[i][p.id] = n; });
    });
    return out;
  }
  // ---- 1か月の提案（0.4.0）: その月の週ごとに、希望・月の表の休み・契約で置き直し、1往復で保存。今日より前の日・月の外の日・手で直した帯はそのまま
  function canMonProp() { return !!(A.S && can('edit') && A.mon && A.mon.code === A.code); }
  /** 週の答え（saveWeeks）を手元の週（いま開いている週・先に読んだ週・月の表の週）に当てる。返す { saved: 日の数, conflicts: 日の数 } */
  function weeksApply(code, sent, r) {
    var n = { saved: 0, conflicts: 0, cur: false, vers: {} }, by = {};   // vers＝保存できた日の新しい版（提案を戻すときに使う）
    sent.forEach(function (w) { by[w.week] = w; });
    (r.weeks || []).forEach(function (w) {
      var s = by[w.week]; if (!s || A.code !== code) return;
      var targets = [];
      [A.W && A.week === w.week ? A.W : null, A.weeks[w.week], A.mon && A.mon.code === code ? A.mon.weeks[w.week] : null].forEach(function (W) { if (W && targets.indexOf(W) < 0) targets.push(W); });
      (w.saved || []).forEach(function (d) { var x = s.days.filter(function (y) { return y.d === d; })[0]; if (!x) return; n.saved++; n.vers[w.week + '|' + d] = w.ver[d]; targets.forEach(function (W) { W.days[d] = C.clone(x.bars); W.ver[d] = w.ver[d]; }); });
      (w.conflicts || []).forEach(function (c) { n.conflicts++; targets.forEach(function (W) { W.days[c.d] = c.bars; W.ver[c.d] = c.ver; }); });
      if (A.W && A.week === w.week && ((w.saved || []).length || (w.conflicts || []).length)) n.cur = true;
    });
    if (n.cur) { A.undo = []; A.redo = []; A.baseW = null; }   // いま開いている週の「元に戻す」は、1か月の提案の前の形を指すので捨てる
    return n;
  }
  function monPropBusy(text) {
    var st = $('monPropSt'), b = $('monProp'), fm = document.querySelector('.scr:not([hidden]) .flow .fmsg'), fn = $('flowNext'); clear(st);
    A.mpText = text || ''; if (fm && text) fm.textContent = text; if (fn && text) fn.disabled = true;   // 「次へ」のすぐ横にも、いましていることを出す（0.6.1）
    if (text) { st.appendChild(h('span', { class: 'spin' })); st.appendChild(document.createTextNode(text)); }
    b.disabled = !!text; showMonUndo();
  }
  /** 「提案を元に戻す」（提案の釦の横・0.4.4）: 提案したその店のその月を見ている間は残る。戻したら消える */
  function showMonUndo() { var u = A.mundo; $('monUndo').hidden = !(u && u.code === A.code && u.month === A.month && can('edit')); $('monUndo').disabled = !!A.mprop; }
  /** mode（送り・元に戻すは同じ）: 無し＝出勤日から置く・'pos'（0.5.0）＝出勤の日と時刻はそのまま、ポジションだけ・'time'（0.6.0・客の波の部門）＝出勤の日はそのまま、時刻だけを必要な人数に合わせる */
  async function proposeMonth(mode, quiet) {
    if (!canMonProp() || A.mprop) return;
    var posOnly = mode === 'pos', timeOnly = mode === 'time';
    var only = (A.dept || A.S.depts) ? editScope(true) : null;
    if ((A.dept || A.S.depts) && !only) { toast('置き直せる人がいません（自分の部門を選びます）'); return; }
    var code = A.code, month = A.month, dept = A.dept, t0 = performance.now();
    A.mprop = true; monPropBusy(posOnly ? 'ポジションを付けています…' : timeOnly ? '時間を合わせています…' : '提案を作っています…');
    try {
      if (!(await settle())) { toast('まだ保存できていない直しがあります。右上が「自動保存」に戻ってから、もう一度押してください'); return; }   // 週の表・月の表・希望の直しを先に送り、送っている途中の物も終わるまで待つ（同じ日の版がぶつからないように）
      if (A.code !== code || A.month !== month || !A.mon) return;
      var today = todayStr(), inM = {}; C.monthDates(month).forEach(function (x) { inM[x.date] = true; });
      var ev = (A.S.masters.events && A.S.masters.events.data) || {}, pos0 = A.S.pos ? A.S.pos.data : null;
      var base = { store: A.ctx.store, org: A.ctx.org, tasks: A.ctx.tasks, staff: A.ctx.staff.filter(function (p) { return !p.off; }), rules: A.ctx.rules, P: A.ctx.P, pat: A.ctx.pat };
      var send = [], prev = [], keep = 0, W7 = [0, 1, 2, 3, 4, 5, 6];
      function selOf(wk) { return W7.map(function (d) { var dt = C.addDays(wk, d); return !!inM[dt] && dt >= today; }); }
      var plans = [], lp = posOnly || timeOnly ? null : latePlan(C.monthWeeks(month).map(function (wk) { return { week: wk, W: monWeek(wk), sel: selOf(wk), out: W7.map(function (d) { return !inM[C.addDays(wk, d)]; }) }; }), only, dept);   // 遅番の当番は、1か月をまとめて決める
      var qws = C.monthWeeks(month), quota = posOnly || timeOnly ? null : goalQuota(qws.map(function (wk) { var W = monWeek(wk), lw = lp ? lp.by[wk] : null; return { week: wk, W: W, sel: selOf(wk), wish: lw ? lw.wish : W ? W.wish : null }; }), dept, only);   // 月の日数の目標を決めた人は、その日数になるように
      qws.forEach(function (wk, wi) {
        var W = monWeek(wk); if (!W) return;
        var sel = selOf(wk), lw = lp ? lp.by[wk] : null;
        if (!sel.some(Boolean)) { plans.push({ week: wk, days: W.days }); return; }
        if (posOnly) { plans.push({ week: wk, W: W, sel: sel, days: C.clone(W.days) }); return; }
        var wp = C.weekPos(pos0, A.S.fc || null, wk, ev), ctx = Object.assign({}, base, { pos: wp.pos, pos0: pos0, dayF: C.weekDayF(pos0, wp) });
        ctx.base = C.patBase(W.days, ctx); ctx.st0 = C.patStarts(W.days, ctx);
        var out = C.propose(ctx, { days: W.days }, function () { return barId(); }, { only: only || undefined, dept: only ? dept || undefined : undefined, off: W.offs || undefined, wish: lw ? lw.wish : W.wish || undefined, days: sel, late: lw ? lw.late : undefined, redo: !!(lp && lp.redo), keepDays: timeOnly || undefined, quota: quota ? quota[wi] : undefined });
        plans.push({ week: wk, W: W, sel: sel, days: out });
      });
      var du = dutyApply(plans, dept, only);   // ポジションは、1か月をまとめて付ける（続かない・回数がそろう）
      plans.forEach(function (pl) {
        if (!pl.sel) return;
        var wk = pl.week, W = pl.W, sel = pl.sel, out = pl.days, ds = [];
        for (var d = 0; d < 7; d++) {
          if (!sel[d]) continue;
          W.days[d].forEach(function (b) { if (b.fix && (!only || only[b.st]) && (!dept || barDeptOf(b) === dept)) keep++; });
          if (!same(out[d], W.days[d])) ds.push({ d: d, ver: W.ver[d], bars: out[d] });
        }
        if (!ds.length) return;
        send.push({ week: wk, days: ds }); prev.push({ week: wk, days: ds.map(function (x) { return { d: x.d, bars: C.clone(W.days[x.d]) }; }) });
      });
      mark('1か月の提案を作る', performance.now() - t0);
      if (A.posDirty === code + '|' + dept + '|' + month) A.posDirty = '';
      if (!send.length && quiet) return;   // 「次へ」から: 変わる所が無ければ、何も言わずに進む
      if (!send.length) { toast(posOnly ? (du.set ? 'もう付いています（変わる所はありませんでした）。' : '今日からの出勤がまだありません（先に「希望から1か月を提案」か、月の表で出勤を入れます）。') : '置き直す所はありませんでした（今日より前の日・手で直した帯はそのまま）。'); return; }
      monPropBusy('保存しています…');
      var r = await callGAS('saveWeeks', { store: code, opId: rid('m'), weeks: send }), n = weeksApply(code, send, r);
      if (r.duplicate) { loadMonth(true); return; }
      var msg = posOnly ? n.saved + ' 日のポジションを付け直しました（出勤の時刻はそのまま' + (keep ? '・手で直した帯 ' + keep + ' 本もそのまま' : '') + '）。' + dutyMsg(du, true) + (n.conflicts ? 'ほかの人が先に直した ' + n.conflicts + ' 日は、その人の直しのままです。' : '')
        : timeOnly ? n.saved + ' 日の時間を、必要な人数に合わせました（出勤日はそのまま' + (keep ? '・手で直した帯 ' + keep + ' 本もそのまま' : '') + '）。' + (n.conflicts ? 'ほかの人が先に直した ' + n.conflicts + ' 日は、その人の直しのままです。' : '')
        : (only ? scopeName() + 'を' : '') + n.saved + ' 日、希望と契約どおりに置きました' + (keep ? '（手で直した帯 ' + keep + ' 本・今日より前の日はそのまま）' : '（今日より前の日はそのまま）') + '。' + (lp ? lp.msg : '') + dutyMsg(du) + (n.conflicts ? 'ほかの人が先に直した ' + n.conflicts + ' 日は、その人の直しのままです。' : '足りない所は週の表で赤く出ます。');
      if (n.saved) A.mundo = { code: code, month: month, op: rid('m'), weeks: prev.map(function (w) { return { week: w.week, days: w.days.filter(function (x) { return n.vers[w.week + '|' + x.d] !== undefined; }).map(function (x) { return { d: x.d, ver: n.vers[w.week + '|' + x.d], bars: x.bars }; }) }; }).filter(function (w) { return w.days.length; }) };
      toast(msg, n.saved ? { label: '元に戻す', fn: undoMonth } : null);
    } catch (e) {
      toast((posOnly ? 'ポジション' : timeOnly ? '時間' : '1か月の提案') + 'を保存できませんでした: ' + e.message + (retryable(e) ? '（もう一度押してください）' : ''));
      if (!retryable(e)) loadMonth(true);
    } finally {
      A.mprop = false; monPropBusy('');
      mark(posOnly ? 'ポジションを付ける' : timeOnly ? '時間を合わせる' : '1か月の提案', performance.now() - t0);
      if (A.screen === 'month') drawMonthKeep(); else if (A.screen === 'shift' && A.W) renderShift();
    }
  }
  /** 1か月の提案を戻す: 置き直した日を前の帯に（1往復）。送るのは提案の直後の版＝その後にだれかが直した日は、窓口が受けずにそのまま残す */
  async function undoMonth() {
    var u = A.mundo;
    if (!u || A.code !== u.code || A.mprop) return;
    A.mprop = true; monPropBusy('元に戻しています…');
    try {
      await settle();
      var r = await callGAS('saveWeeks', { store: u.code, opId: u.op, weeks: u.weeks }), n = weeksApply(u.code, u.weeks, r);
      if (A.mundo === u) A.mundo = null;
      if (r.duplicate) loadMonth(true);
      toast(!n.conflicts ? '1か月の提案の前に戻しました' : n.saved ? '戻しました（提案の後に直した ' + n.conflicts + ' 日は、そのままです）' : '戻す日がありません（どの日も、提案の後に直されています）');
    } catch (e) { toast('戻せませんでした: ' + e.message + (retryable(e) ? '（もう一度押してください）' : '')); if (!retryable(e)) loadMonth(true); }
    finally { A.mprop = false; monPropBusy(''); if (A.screen === 'month') drawMonthKeep(); else if (A.screen === 'shift' && A.W) renderShift(); }
  }
  // ================================================================ 採算の見込み（0.7.0・PO 2027-01-01）: 何人なら黒字か・足りない売上はいくらか
  //   線＝窓口の getPl（部門損益検討表から・役割で削ってある）。いまの予定＝この画面の帯の時間＋有休の契約時間。比べるだけ＝ここからは何も保存しない
  function plOn() { return !!(A.S && /^(admin|manager|chief|demo|hq)$/.test(A.S.role)); }
  function plKeyOf() { return A.code + '|' + A.month; }
  /** 月を読んだ後に、裏で1回だけ（店×月で覚える・読めなかったときは1分おいて読み直す） */
  function plLoad() {
    var key = plKeyOf(), c = A.pl[key]; if (!plOn() || !A.mon || (c && !(c.at && Date.now() - c.at > 60000))) return;
    A.pl[key] = { busy: true };
    callGAS('getPl', { store: A.code, month: A.month }).then(function (r) { A.pl[key] = { r: r }; }, function (e) { A.pl[key] = { err: e.message, at: Date.now() }; }).then(function () { if (A.screen === 'month' && plKeyOf() === key) renderPl(); });
  }
  /** いまの予定の時間（月ぜんたいに直した数）: 出勤のある日だけで数え、月の途中まででも比べられるようにする */
  function plNow(r, n) {
    var ids = Object.keys(r.k).filter(function (id) { return r.k[id] === n; }), q = 0, nd = 0, on = {}, has = {};
    C.monthDates(A.month).forEach(function (x) { var W = monWeek(x.week), s = 0; (W ? W.days[x.d] : []).forEach(function (b) { if (!b.g && ids.indexOf(barDeptOf(b)) >= 0) { s += C.workOf(b); has[b.st] = true; } }); if (s) { nd++; q += s; on[x.date] = true; } });
    A.mon.plan.forEach(function (w) { var p = ids.indexOf(w.dept) >= 0 ? staffOf(w.pid) : null; if (!p) return; Object.keys(w.days).forEach(function (dt) { if (w.days[dt] === '有休' && on[dt]) q += C.contractOf(p, A.ctx.P).daySlots; }); });
    var un = A.dept ? undDays(A.ctx.staff.filter(function (p) { return !p.off && deptOfP(p) === A.dept; })) : {};   // yet＝まだ入れていない人（いまの部門＝決めていない日が残る人・一緒に数えるほかの部門＝1日も無い人）
    return { ids: ids, yet: A.ctx.staff.filter(function (p) { return !p.off && ids.indexOf(deptOfP(p)) >= 0 && (un[p.id] ? un[p.id].length : !has[p.id]); }).length, h: nd ? q / 4 * r.days / nd : 0, unit: C.plUnit(A.ctx.staff, A.ctx.P, ids) };
  }
  function plN(v) { return (Math.round(Math.max(0, v) * 10) / 10).toFixed(1); }
  /** 千円 → 「1.2万円」（小さすぎて 0 に見えないように） */
  function plMan(v) { v = v / 10; return v >= 10 ? Math.round(v) + '万円' : Math.max(0.1, Math.round(v * 10) / 10).toFixed(1) + '万円'; }
  function plK(v) { return (v < 0 ? '−' : '') + Math.abs(Math.round(v)).toLocaleString('ja-JP') + '千円'; }
  function plName(r, n) { var ids = Object.keys(r.k).filter(function (id) { return r.k[id] === n; }); return n === C.PL_K ? 'レジ・事務所' : ids.length === 1 ? deptName(ids[0]) : n; }
  function renderPl() {
    var box = $('plBox'), c = A.pl[plKeyOf()], foc = document.activeElement && document.activeElement.id === 'plMore'; clear(box);
    box.hidden = !plOn() || !A.mon || !!A.monP || A.monMode === 'wish' || !c || !!c.busy || (!!A.dept && !!c.r && !c.r.none && !c.r.g[c.r.k[A.dept]]);
    var lk = document.querySelector('#parts a[href="#plBox"]'); if (lk) lk.hidden = box.hidden;
    if (box.hidden) return;
    box.className = 'plb'; box.appendChild(h('b', { class: 'plt', text: '採算の見込み' }));
    if (c.err || c.r.none) { box.appendChild(h('span', { class: 'plq', text: c.err ? '部門損益の数を読めませんでした（' + c.err + '）' : '部門損益の数がまだありません' })); return; }
    var t0 = performance.now(), r = c.r;
    if (!A.dept) {   // 全部の部門: 部門ごとの札。押すとその部門へ
      C.PL_DEPTS.concat([C.PL_K]).forEach(function (n) {
        if (!r.g[n]) return; var m = plNow(r, n), v = C.plView(r.g[n].cap[0], r.g[n].up, m.h, m.unit, r.days), id = m.ids[0], one = m.unit * r.days; if (!id) return;
        var ng = m.h && v.over > 0, st = !m.h || (m.yet && !ng) ? '' : ng ? 'ng' : 'ok';   // 1日も入っていない人がいる間は「黒字」と書かない
        box.appendChild(h('button', { type: 'button', class: 'pld ' + st, 'data-dept': id, title: plName(r, n) + ': 1日 ' + plN(r.g[n].cap[0] / one) + '人分まで黒字・いま ' + plN(m.h / one) + '人分', onclick: function () { pushHist({ dept: A.dept }); A.dept = id; A.monSel = null; savePref(); renderDeptSel(); renderChips(); drawMonth(); } },
          h('b', { text: plName(r, n) }), h('span', { text: m.h ? plN(m.h / one) + ' / ' + plN(r.g[n].cap[0] / one) + '人分' : plN(r.g[n].cap[0] / one) + '人分まで' }), st ? h('small', { text: ng ? '赤字' : '黒字' }) : null));
      });
      mark('採算の行を描く', performance.now() - t0); return;
    }
    var n = r.k[A.dept], g = r.g[n];
    var m = plNow(r, n), v = C.plView(g.cap[0], g.up, m.h, m.unit, r.days), one = m.unit * r.days, ng = m.h > 0 && v.over > 0, max = plN(g.cap[0] / one);
    var yet = m.h ? m.yet : 0;   // まだ入れていない人がいる間は「黒字」と言い切らない
    box.classList.add(!m.h || (yet && !ng) ? 'no' : ng ? 'ng' : 'ok');
    if (m.ids.length > 1) box.firstChild.appendChild(h('small', { text: m.ids.map(deptName).join('・') }));
    box.appendChild(h('span', { class: 'plm', 'aria-live': 'polite' }, h('span', null, m.h && (ng || !yet) ? h('b', { class: 'pls', text: ng ? '赤字' : '✓ 黒字' }) : null,
      g.cap[0] > 0 ? ['1日 ', h('b', { text: max + '人分' }), 'まで黒字'] : '1人分でも赤字', m.h ? ['・いま ', h('b', { text: plN(v.now) + '人分' })] : null),
      (ng && v.up) || yet ? h('span', { class: 'pl2' }, ng && v.up ? ['売上があと1日 ', h('b', { text: plMan(v.up / r.days) }), g.cap[0] > 0 ? ['か、', h('b', { text: plN(v.over / one) + '人分' }), '減らす'] : ''] : null, yet ? (ng && v.up ? '（' : '') + 'まだの人 ' + yet + ' 人' + (ng && v.up ? '）' : '') : null) : null));
    box.appendChild(h('span', { class: 'plx', role: 'list', 'aria-label': '1日の人数と採算' }, v.seg.map(function (s) {
      var nw = m.h > 0 && Math.round(v.now) === s.n;
      return h('span', { role: 'listitem', class: 'plc ' + (s.ok ? 'ok' : 'ng') + (nw ? ' now' : ''), title: '1日 ' + s.n + '人なら' + (s.ok ? '黒字' : '赤字・売上があと1日 ' + plMan(s.up / r.days) + ' 要る') }, h('b', { text: s.n + '人' }), h('small', { text: s.ok ? '黒字' : s.up ? 'あと ' + plMan(s.up / r.days) : '赤字' }), nw ? h('i', { text: 'いま' }) : null);
    })));
    box.appendChild(h('button', { type: 'button', class: 'btn sm', id: 'plMore', 'aria-haspopup': 'dialog', text: '内わけ', onclick: function () { openPl(this, r, n, g, m); } }));
    if (foc) $('plMore').focus({ preventScroll: true });
    mark('採算の行を描く', performance.now() - t0);
  }
  /** 内わけ（押した釦の横の小窓）: 線2つ・売上の見込み・人時売上高。金額は、窓口が渡した人（店長・本部・管理者）だけ */
  function openPl(btn, r, n, g, m) {
    var b = PW.open(btn, { label: plName(r, n) + 'の採算の内わけ', find: function () { return $('plMore'); } }); if (!b) return;
    var one = m.unit * r.days, x = g.m, rows = [], sec = function (t) { rows.push(h('tr', { class: 'ps' }, h('th', { colspan: '3', scope: 'colgroup', text: t }))); }, row = function (t, a, c, cls) { rows.push(h('tr', { class: cls || '' }, h('th', { scope: 'row', text: t }), h('td', { text: a }), h('td', { text: c === undefined ? '' : c }))); };
    var yen = function (v) { return Math.round(v).toLocaleString('ja-JP') + '円'; }, per = function (v, hr) { return hr > 0 ? yen(v * 1000 / hr) : '—'; }, now = m.h > 0;
    sec('1日の人数（1人分＝' + m.unit + '時間）');
    row(n === C.PL_K ? '店が黒字になる線' : 'レジ・事務所も負担して黒字', plN(g.cap[0] / one) + '人分', now ? plN(m.h / one) + '人分' : '—', 'pk');
    if (g.cap[1] !== null) row('部門だけなら黒字', plN(g.cap[1] / one) + '人分', now ? plN(m.h / one) + '人分' : '—');
    if (n !== C.PL_K) { sec('売上'); row('1日の売上の見込み', plMan(g.s / r.days)); row('人時売上高', per(g.s, g.cap[0]), now ? per(g.s, m.h) : '—'); }
    if (x) {
      var labN = m.h * x.rate / 1000, labC = g.cap[0] * x.rate / 1000;
      if (x.gp) { row('人時生産性（粗利）', per(x.gp, g.cap[0]), now ? per(x.gp, m.h) : '—'); if (x.q) row('　ほかの店の上位1/4', yen(x.q)); }
      sec('この月の金額'); row('人件費（1時間 ' + yen(x.rate) + '）', plK(labC), now ? plK(labN) : '—');
      if (now) row(labC >= labN ? '黒字の見込み' : '赤字の見込み', '', plK(labC - labN), labC >= labN ? 'pok' : 'png');
      if (now && labN > labC && g.up) { var need = (m.h - g.cap[0]) * g.up; row('足りない売上', '', plK(need)); if (x.gp && g.s) row('足りない粗利', '', plK(need * x.gp / g.s)); }
      if (x.gp) { row('粗利の見込み', plK(x.gp)); row('人件費のほかの経費', plK(x.sell + x.ga + x.gb + x.dep - x.oth)); row('レジ・事務所の負担', plK(x.share)); }
    }
    b.appendChild(h('table', { class: 'plw' }, h('thead', null, h('tr', null, h('th', { text: plName(r, n) + '　' + monLabel(r.month) }), h('th', { scope: 'col', text: '黒字の線' }), h('th', { scope: 'col', text: 'いま' }))), h('tbody', null, rows)));
    b.appendChild(h('p', { class: 'pln', text: '部門損益検討表（' + monLabel(r.last) + 'まで）からの見込み。人数は 0.4 人ほどずれることがあります。' + (r.k[A.dept] !== C.PL_OF[A.dept] ? deptName(A.dept) + 'は' + n + 'に合わせて数えます。' : '') }));
    PW.place();
  }
  /** 描き直しても、押していた所（ます・字の釦）に戻る */
  function drawMonthKeep() {
    var a = document.activeElement, inW = a && $('monWrap').contains(a), sel = null;
    if (inW && a.classList.contains('goal')) { renderFlow(); return; }   // 目標を打っている間は、打っている字を消さない
    if (inW && a.getAttribute('data-wv') !== null) sel = '.wed button[data-wv="' + a.getAttribute('data-wv') + '"]';
    else if (inW && a.getAttribute('data-pv') !== null) sel = '.pled button[data-pv="' + a.getAttribute('data-pv') + '"]';
    else if (inW && a.getAttribute('data-py') !== null) sel = '.dpos button[data-py="' + a.getAttribute('data-py') + '"]';
    else if (inW && a.classList.contains('mc')) sel = '#monTable button.mc[data-pid="' + a.getAttribute('data-pid') + '"][data-date="' + a.getAttribute('data-date') + '"]';
    else if (a && $('dutyBox').contains(a)) { if (a.id) sel = '#' + a.id; else ['data-dh', 'data-dp', 'data-dc', 'data-ds', 'data-dm'].forEach(function (n) { if (a.getAttribute(n) !== null) sel = '#dutyBox [' + n + '="' + a.getAttribute(n) + '"]'; }); }
    drawMonth();
    var nb = sel && document.querySelector(sel); if (nb) nb.focus({ preventScroll: true });
  }
  async function loadMonth(quiet) {
    var code = A.code, month = A.month;
    if (!quiet) { A.mon = null; drawMonth(); }
    try {
      await flush(); await flushDays();
      var rev = A.mrev || 0, r = await callGAS('getMonth', { store: code, month: month });
      if (A.code !== code || A.month !== month) return;
      if (quiet && A.mon && (rev !== (A.mrev || 0) || A.psaving || A.wsaving || A.ysaving || Object.keys(A.yq || {}).length)) return;   // 読んでいる間に直した: 古い中身で上書きしない（保存の答えで新しくなる）
      var was = A.mon, same = takeMonth(r);
      if (!quiet || !was || !same) drawMonth();
    } catch (e) {
      if (A.month !== month || quiet) return;
      var wrap = $('monWrap'); clear(wrap);
      if (MB && retryable(e)) MB.error(wrap, { title: '月を読めませんでした', text: e.message, retryLabel: 'もう一度', onRetry: function () { loadMonth(); } });
      else wrap.appendChild(h('div', { class: 'notice', role: 'alert' }, h('div', { text: e.message }), h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn sm', text: 'もう一度', onclick: function () { loadMonth(); } }))));
    }
  }
  /** 窓口から来た1か月を、手元に入れる。前と同じ中身なら true */
  function takeMonth(r) {
    var code = A.code, month = r.month, weeks = {}, same = !!(A.mon && A.mon.month === month && A.mon.code === code);
    r.weeks.forEach(function (w) {
      weeks[w.week] = w;
      if (w.week !== A.week) A.weeks[w.week] = w;   // 週の表へ行ったときも、いま読んだ物を使う（いま開いている週は手元の物のまま）
      else if (A.W) { if (w.offs) A.W.offs = w.offs; if (w.wish) A.W.wish = w.wish; }   // 月の表の公休・有休と希望は、いま開いている週にも当てる
      if (same && JSON.stringify(A.mon.weeks[w.week] && A.mon.weeks[w.week].ver) !== JSON.stringify(w.ver)) same = false;
    });
    var plan = r.plan || [], wish = r.wish || [];
    if (same && (planSig(A.mon.plan) !== planSig(plan) || wishSig(A.mon.wish) !== wishSig(wish))) same = false;
    var help = r.help || null;   // 本部応援の本部の確かめ（0.4.1・前の版の窓口は無し）
    if (same && JSON.stringify(A.mon.help && [A.mon.help.state, A.mon.help.at]) !== JSON.stringify(help && [help.state, help.at])) same = false;
    if (r.rules) A.rules = { code: code, v: r.rules };
    A.mon = { code: code, month: month, weeks: weeks, plan: plan, wish: wish, help: help };
    if (A.pq[month + '|' + A.dept]) planLocal(A.mon);   // まだ送っていない直しを、読み直した表にも当てる
    if (A.wq[code + '|' + month]) wishLocal(A.mon);
    return same;
  }
  function renderMonth() {
    if (A.screen !== 'month' || !A.S) return;
    if (!A.month) A.month = monthDefault();
    if (A.mon && A.mon.code === A.code && A.mon.month === A.month) { var fresh = A.monNew; A.monNew = false; drawMonth(); if (!fresh) loadMonth(true); }   // 手元の物をすぐ出し、裏で読み直す（変わっていれば描き直す）。店を開いた往復で受け取った直後の1回だけは、読み直さない
    else loadMonth();
  }
  function drawMonth() {
    if (A.screen !== 'month' || !A.S) return;
    var t0 = performance.now();
    var ps = monPeople(), who = $('monWho');
    if (A.monP && !ps.some(function (p) { return p.id === A.monP; })) A.monP = '';
    $('mLabel').textContent = monLabel(A.month);
    $('monTitle').textContent = (A.S.store.name || A.code) + '　' + monLabel(A.month) + (A.dept ? '　' + deptName(A.dept) : '');
    clear(who); who.appendChild(h('option', { value: '', text: '全員（人×日）' }));
    var grp = null, gid = null;
    ps.forEach(function (p) {
      if (!A.dept && deptOfP(p) !== gid) { gid = deptOfP(p); grp = h('optgroup', { label: deptName(gid) }); who.appendChild(grp); }
      (grp || who).appendChild(h('option', { value: p.id, text: p.name }));
    });
    who.value = A.monP || '';
    syncStep(); plLoad();
    var st = A.monP ? '' : A.step, wm = A.monMode === 'wish' && !A.monP && (!st || st === 'days');
    renderFlow(); renderPl();
    document.querySelectorAll('#monMode button').forEach(function (b) { b.setAttribute('aria-checked', String(b.getAttribute('data-m') === A.monMode)); });
    $('monMode').hidden = !!A.monP || (!!st && st !== 'days');
    setInfo($('monLead'), A.monP ? '日を押すと、その日の週の表を開きます。' : wm ? 'ますを押すと、その日の希望（○ 出られる・× 出られない・この時間だけ）を入れられます（自動で保存）。○か時刻を1日でも入れた人は、その日だけに置きます。「希望から1か月を提案」で、今日からその月の終わりまでを置き直します。' : st === 'days' ? 'ますを押すと 公休 → 有休 → ◎ → ○ と変わります（自動で保存）。空欄と ○＝出勤・◎＝わけのある出勤（応援・研修など）・うすい「公」＝提案が休みにした日・しま＝まだ決めていない日。右の「目標」に月の出勤日数（有休も数える）を入れると、「希望から1か月を提案」もその日数で置きます。名前を押すと、その人の1か月。' : 'ますを押すと、その日の時刻と作業' + (canPlan(A.dept) ? 'と月の表の字（○・◎・公休・有休）' : '') + 'が下に出ます。名前を押すと、その人の1か月。' + (A.mon && A.mon.plan && A.mon.plan.length ? '「公」「有」＝月の表の公休・有休。' : '') + '希望は「希望」で入れます。');
    $('monImpBtn').hidden = !impDepts().length || (!!st && st !== 'days');
    $('monProp').hidden = !can('edit') || (!!st && st !== 'days'); showMonUndo();
    if (!A.mprop) $('monProp').disabled = !canMonProp() || ((A.dept || A.S.depts) && !editScope(true));
    drawDuty(wm || (!!st && st !== 'pos'));
    var wrap = $('monWrap'); clear(wrap);
    if (!A.mon) { wrap.appendChild(h('p', { class: 'loading' }, h('span', { class: 'spin' }), '月を読み込み中…')); return; }
    if (A.monP) drawPersonMonth(wrap, staffOf(A.monP), ps); else if (wm) drawWishTable(wrap, ps); else drawMonthTable(wrap, ps, st);
    sizeWrap('monWrap');
    padStick(wrap); if (PW.anchor()) PW.place();
    mark(A.monP ? '1人の月を描く' : wm ? '希望の表を描く' : '月の表を描く', performance.now() - t0);
  }
  /** 送って見せる日（押した日・キーで移った日）が、左に止まる名前の列の下に隠れないように、送る枠の左に列の幅だけ余白を取る。
   *  幅は次の描く前に読む（描いている途中で読むと、もう1回レイアウトが走る） */
  var padReq = 0;
  function padStick(wrap) {
    if (padReq) return;
    padReq = requestAnimationFrame(function () { padReq = 0; var stk = wrap.querySelector('thead th.stick'); wrap.style.scrollPaddingLeft = stk ? stk.offsetWidth + 'px' : ''; });
  }
  /** 希望の表（人×日）: ○・×・時刻。希望の日だけの人の、書いていない日は斜線（置かない）。下の行に「出られる人」の数 */
  function drawWishTable(wrap, ps) {
    var ds = C.monthDates(A.month), ncol = String(ds.length + 2), sel = A.monSel, mo = Number(A.month.slice(5, 7)), X = A.dept, wm = wishMap(A.mon);
    var hr = h('tr', null, h('th', { class: 'stick', scope: 'col', text: '人' }));
    ds.forEach(function (x) {
      hr.appendChild(h('th', { scope: 'col', class: 'dd' + (x.d === 5 ? ' sat' : x.d === 6 ? ' sun' : '') },
        h('button', { type: 'button', class: 'dh', 'data-date': x.date, title: x.n + '日の週の表を開く', 'aria-label': mo + '月' + x.n + '日（' + C.DAYS[x.d] + '）の週の表を開く' }, h('b', { text: String(x.n) }), h('i', { text: C.DAYS[x.d] }))));
    });
    hr.appendChild(h('th', { scope: 'col', class: 'sm', text: '出られる日' }));
    var tb = h('tbody'), cnt = ds.map(function () { return 0; }), prev = null;
    ps.forEach(function (p) {
      var gk = X ? (deptOfP(p) === X ? X : '+') : deptOfP(p);
      if (gk !== prev && (!X || gk === '+')) { var dd0 = A.dmap[gk]; tb.appendChild(h('tr', { class: 'pg' }, h('th', { class: 'stick', colspan: ncol, style: { boxShadow: 'inset 6px 0 0 ' + (dd0 ? dd0.color : '#94a3b8') } }, h('span', { class: 'pgl', text: gk === '+' ? 'ほかの部門から入る人' : deptName(gk) })))); }
      prev = gk;
      var dd = A.dmap[deptOfP(p)], mine = wm.m[p.id] || {}, only = !!wm.only[p.id], n = 0;
      var tr = h('tr', { 'data-pid': p.id }, h('th', { class: 'stick', scope: 'row', style: { boxShadow: 'inset 4px 0 0 ' + (dd ? dd.color : '#888') } },
        h('button', { type: 'button', class: 'pn1', 'data-pid': p.id, title: p.name + 'さんの1か月を見る', text: p.name }),
        only ? h('span', { class: 'pdn', text: '希望の日だけ' }) : X && deptOfP(p) !== X ? h('span', { class: 'pdn', text: deptName(deptOfP(p)) }) : null));
      ds.forEach(function (x, i) {
        var v = mine[x.date] || '', yes = v === '○' || Array.isArray(v), on = !!(sel && sel.pid === p.id && sel.date === x.date), skip = !v && only;
        if (yes) { n++; cnt[i]++; }
        tr.appendChild(h('td', { class: (yes ? 'wy' : v === '×' ? 'wn' : skip ? 'wsk' : '') + (x.d >= 5 ? ' we' : '') + (on ? ' on' : '') },
          h('button', { type: 'button', class: 'mc', 'data-pid': p.id, 'data-date': x.date, 'aria-pressed': String(on), 'aria-label': p.name + ' ' + x.n + '日 希望 ' + (v ? C.wishText(v) : skip ? 'なし（置かない）' : 'なし') },
            Array.isArray(v) ? [h('b', { text: hc(v[0]) }), h('i', { text: hc(v[1]) })] : v ? h('b', { text: v }) : null)));
      });
      tr.appendChild(h('td', { class: 'num', text: n ? String(n) : '' }));
      tb.appendChild(tr);
      if (sel && sel.pid === p.id) tb.appendChild(h('tr', { class: 'mdet' }, h('td', { colspan: ncol }, wishDetail(p, sel.date))));
    });
    if (!ps.length) tb.appendChild(h('tr', null, h('td', { colspan: ncol, text: 'この部門には、まだ人がいません（人と作業で足します）。' })));
    var fr = h('tr', { class: 'tot' }, h('th', { class: 'stick', scope: 'row', text: '出られる人（○・時刻）' }));
    cnt.forEach(function (c, i) { fr.appendChild(h('td', { class: 'num' + (ds[i].d >= 5 ? ' we' : ''), text: c ? String(c) : '' })); });
    fr.appendChild(h('td'));
    tb.appendChild(fr);
    wrap.appendChild(h('table', { class: 'mt mtab wtab', id: 'monTable', 'aria-label': '人×日の希望（○ 出られる・× 出られない・数は希望の時間）' }, h('thead', null, hr), tb));
  }
  /** step（0.6.0）: 'days'＝○・空欄・◎・公・有と日数／目標・'pos'＝ポジションの1字・'time'／''＝始めと終わりの時刻 */
  function drawMonthTable(wrap, ps, step) {
    var ds = C.monthDates(A.month), ncol = String(ds.length + 3), sel = A.monSel, mo = Number(A.month.slice(5, 7));
    var dv = step === 'days', dk = step === 'pos' ? dutyK() : '', col = dv || !!dk, nPos = dv && dutyK() ? A.ctx.duty[A.dept].pos.length : 0, today = todayStr(), wma = dv ? wishMap(A.mon) : null, wmp = dv ? wma.m : {}, pm = planMap(A.mon), unw = dv ? undWeeks(ps, pm) : {}, und = dv ? undDays(ps, pm) : {};   // 土は青・日祝は橙・公休は灰（出勤日とポジションの段）
    ds.forEach(function (x) { x.hol = col ? C.holiday(x.date) : ''; x.we = (x.d >= 5 ? ' we' : '') + (!col ? '' : x.d === 6 || x.hol ? ' csun' : x.d === 5 ? ' csat' : ''); });
    var hr = h('tr', null, h('th', { class: 'stick', scope: 'col', text: '人' }));
    ds.forEach(function (x) {
      hr.appendChild(h('th', { scope: 'col', class: 'dd' + (x.d === 6 || x.hol ? ' sun' : x.d === 5 ? ' sat' : '') + (col ? x.we : '') },
        h('button', { type: 'button', class: 'dh', 'data-date': x.date, title: (x.hol ? x.hol + '・' : '') + x.n + '日の週の表を開く', 'aria-label': mo + '月' + x.n + '日（' + C.DAYS[x.d] + '）の週の表を開く' }, h('b', { text: String(x.n) }), h('i', { text: C.DAYS[x.d] }))));
    });
    hr.appendChild(h('th', { scope: 'col', class: 'sm', text: '日数' })); hr.appendChild(h('th', { scope: 'col', class: 'sm', text: dv ? '目標' : '時間' }));
    var tb = h('tbody'), cnt = ds.map(function () { return 0; }), prev = null, X = A.dept;
    // 日ごとの帯を人で分けておく（人×日のたびに、その日の帯を全部見ない）
    var byP = ds.map(function (x) { var w = monWeek(x.week), m = {}; if (w) (w.days[x.d] || []).forEach(function (b) { (m[b.st] || (m[b.st] = [])).push(b); }); return w ? m : null; });
    ps.forEach(function (p) {
      var gk = X ? (deptOfP(p) === X ? X : '+') : deptOfP(p);   // 部門の表: その部門の人 → ほかの部門から入る人
      if (gk !== prev && (!X || gk === '+')) { var dd0 = A.dmap[gk]; tb.appendChild(h('tr', { class: 'pg' }, h('th', { class: 'stick', colspan: ncol, style: { boxShadow: 'inset 6px 0 0 ' + (dd0 ? dd0.color : '#94a3b8') } }, h('span', { class: 'pgl', text: gk === '+' ? 'ほかの部門から入る人' : deptName(gk) })))); }
      prev = gk;
      var dd = A.dmap[deptOfP(p)], n = 0, work = 0;
      var tr = h('tr', { 'data-pid': p.id }, h('th', { class: 'stick', scope: 'row', style: { boxShadow: 'inset 4px 0 0 ' + (dd ? dd.color : '#888') } },
        h('button', { type: 'button', class: 'pn1', 'data-pid': p.id, title: p.name + 'さんの1か月を見る', text: p.name }),
        X && deptOfP(p) !== X ? h('span', { class: 'pdn', text: deptName(deptOfP(p)) }) : null));
      ds.forEach(function (x, i) {
        var bars = byP[i] ? byP[i][p.id] || [] : null, pd = bars && bars.length ? C.personDay(bars, p.id, barDeptOf, X || undefined) : null, on = !!(sel && sel.pid === p.id && sel.date === x.date);
        var od = !pd && X && bars && bars.length ? monOther(bars, p.id) : [];   // 部門の表: この日はほかの部門だけに入る＝薄い字で部門の名前
        var pv = (pm[p.id] || {})[x.date] || '', off = !!C.PLAN_OFF[pv], mm = pv === '◎' ? memoOf(p.id, x.date) : '';         // 月の表: 公休・有休＝「公」「有」・帯の無い ○＝薄い「○」・休みなのに帯＝赤い角
        if (dv && !od.length) {   // 出勤日の段: ○・空欄（帯だけ）・◎・公・有・薄い公（提案が休みにした日）・しま（まだ）
          var home = !X || deptOfP(p) === X, is = pv || (pd ? C.BLANK_ON : !home ? '' : unw[p.id][x.week] && dayOpen(p, x, wma) ? 'un' : '-'), wk1 = is === C.BLANK_ON || C.isWorkV(is), wx = wmp[p.id] && wmp[p.id][x.date] === '×';
          if (wk1) { n++; cnt[i]++; } else if (is === '有休') n++;
          tr.appendChild(h('td', { class: (wk1 ? 'w' + (is === '◎' ? ' wsp' : '') : off ? 'pof' + (pd ? ' pcf' : '') : is === '-' ? 'pth' : is) + x.we },
            h('button', { type: 'button', class: 'mc' + (wx ? ' wx' : ''), 'data-pid': p.id, 'data-date': x.date, title: [mm, pd ? hm(pd.s) + '〜' + hm(pd.e) : '', wx ? '希望は ×' : ''].filter(Boolean).join('・'), 'aria-label': p.name + ' ' + x.n + '日 ' + (is === 'un' || !is ? '決めていない' : is === '-' ? '休み（提案）' : is === C.BLANK_ON ? '出勤（空欄）' : is === '出' ? '出勤 ○' : is === '◎' ? '出勤 ◎' + (mm ? ' ' + mm : '') : is) + (wx ? '（希望は ×）' : '') }, h('b', { text: is === '公休' || is === '-' ? '公' : is === '有休' ? '有' : is === '出' ? '○' : is === '◎' ? '◎' : '' }), mm ? h('i', { class: 'mm', text: mm.slice(0, 2) }) : null)));
          return;
        }
        if (pd) { n++; work += pd.work; cnt[i]++; }
        var ps1 = dk && pd ? dutyCell(bars, dk) : null;   // その日のポジション（付いていない日は「・」）
        tr.appendChild(h('td', { class: (pd ? 'w' + (off ? ' pcf' : '') : od.length ? 'oth' : off ? 'pof' : C.isWorkV(pv) ? 'pde' : '') + x.we + (on ? ' on' : '') },
          h('button', { type: 'button', class: 'mc' + (pd && pv === '◎' ? ' sp' : ''), 'data-pid': p.id, 'data-date': x.date, title: mm ? '◎ ' + mm : null, 'aria-pressed': String(on), 'aria-label': p.name + ' ' + x.n + '日 ' + (pv === '◎' ? '◎' + mm + ' ' : '') + (ps1 ? ps1.name + ' ' : '') + (pd ? hm(pd.s) + '〜' + hm(pd.e) : od.length ? od.map(deptName).join('・') + 'に入る' : off ? pv : C.isWorkV(pv) ? '出勤（帯はまだ無い）' : '入っていない') + (pd && off ? '（月の表は' + pv + '）' : '') },
            pd && dk ? [h('b', { class: ps1 ? '' : 'nop', text: ps1 ? ps1.c : '・' }), h('i', { class: (hc(pd.s) + hc(pd.e)).length > 4 ? 'lg' : '', text: hc(pd.s) + '-' + hc(pd.e) })] : pd ? [h('b', { text: hc(pd.s) }), h('i', { text: hc(pd.e) })] : od.length ? h('i', { text: (A.dmap[od[0]] && A.dmap[od[0]].short) || deptName(od[0]) }) : off ? h('i', { text: pv.charAt(0) }) : C.isWorkV(pv) ? h('i', { text: pvName(pv) }) : null)));
      });
      if (dv) goalCells(p, n, deptOfP(p) === X, und[p.id] && und[p.id].length).forEach(function (c) { tr.appendChild(c); });
      else { tr.appendChild(h('td', { class: 'num', text: String(n) })); tr.appendChild(h('td', { class: 'num', text: H(work) })); }
      tb.appendChild(tr);
      if (sel && sel.pid === p.id) tb.appendChild(h('tr', { class: 'mdet' }, h('td', { colspan: ncol }, dayDetail(p, sel.date))));
    });
    if (!ps.length) tb.appendChild(h('tr', null, h('td', { colspan: ncol, text: 'この部門には、まだ人がいません（人と作業で足します）。' })));
    // 空いたポジション（0.5.0）: 応援が入る所。応援の帯が入れば消える
    if (dk) {
      var oi = info('その日の出勤の人だけでは埋まらないポジション。応援の人をそこに置くと消えます。どのポジションを空けるかは「ポジションを直す」の「応援に任せる」で決めます。', '空き'), or = h('tr', { class: 'sumr dopen' }, h('th', { class: 'stick', scope: 'row' }, '空き ', oi));
      ds.forEach(function (x) { var w = monWeek(x.week), l = w ? C.dutyOpen(w.days[x.d], A.ctx, dk) : []; or.appendChild(h('td', { class: 'lt' + (l.length ? ' gap' : '') + x.we, title: l.length ? x.n + '日の空き: ' + l.map(function (q) { return q.name; }).join('・') : '', text: l.map(function (q) { return q.c; }).join('') })); });
      or.appendChild(h('td')); or.appendChild(h('td')); tb.appendChild(or);
    }
    // 本部応援（その日だけ・名簿に無い）: 日ごとの人数。押すと名前と時刻
    var gs = ds.map(function (x) { var w = monWeek(x.week); return w ? monGuests(w.days[x.d]) : []; });
    if (gs.some(function (l) { return l.length; })) {
      var hp = A.S.store.demo ? null : A.mon && A.mon.help, gst = hp && hp.state === 'ok' ? ['ok', '✓ 本部が確かめた'] : hp && hp.state === 'changed' ? ['chg', '! 確かめた後に変わった'] : hp && hp.state === 'wait' ? ['wait', '○ 本部の確かめ まだ'] : null;
      var gr = h('tr', { class: 'sumr grow', 'data-pid': '@g' }, h('th', { class: 'stick', scope: 'row' }, '本部応援', gst ? h('span', { class: 'hst ' + gst[0], title: '本部の確かめ（店の月のぜんぶの部門）', text: gst[1] }) : null));
      var gDays = 0, gWork = 0;
      ds.forEach(function (x, i) {
        var l = gs[i], on = !!(sel && sel.pid === '@g' && sel.date === x.date); cnt[i] += l.length;
        if (l.length) gDays++; l.forEach(function (b) { gWork += C.workOf(b); });
        gr.appendChild(h('td', { class: (l.length ? 'w' : '') + (x.d >= 5 ? ' we' : '') + (on ? ' on' : '') }, l.length ? h('button', { type: 'button', class: 'mc', 'data-pid': '@g', 'data-date': x.date, 'aria-pressed': String(on), 'aria-label': x.n + '日 本部応援 ' + l.length + '人', title: l.map(function (b) { return b.g.n; }).join('・') }, h('b', { text: l.length + '人' })) : null));
      });
      gr.appendChild(h('td', { class: 'num', text: String(gDays) })); gr.appendChild(h('td', { class: 'num', text: H(gWork) }));
      tb.appendChild(gr);
      if (sel && sel.pid === '@g') tb.appendChild(h('tr', { class: 'mdet' }, h('td', { colspan: ncol }, guestDetail(sel.date))));
    }
    // 遅番（事務所の表と全部の部門）: 閉店まで残る人。帯のある日にいなければ赤。1人ずつの回数は、押すと小窓で
    if (lateOn() && !col) {
      var lcn = {}, lwe = {}; A.ctx.staff.forEach(function (p) { if (C.canLate(p, A.ctx.org)) { lcn[p.id] = 0; lwe[p.id] = 0; } });
      var li = info('', '遅番の1人ずつの回数'), lr = h('tr', { class: 'sumr late' }, h('th', { class: 'stick', scope: 'row' }, '遅番 ', li));
      ds.forEach(function (x) {
        var w = monWeek(x.week), bars = w ? w.days[x.d] : [], lb = bars.length ? C.lateBars(bars, A.ctx) || [] : null;
        (lb || []).forEach(function (b) { if (!staffOf(b.st)) return; lcn[b.st] = (lcn[b.st] || 0) + 1; if (x.d >= 5) lwe[b.st] = (lwe[b.st] || 0) + 1; });
        lr.appendChild(h('td', { class: 'lt' + (lb && !lb.length ? ' bad' : '') + (x.d >= 5 ? ' we' : ''), title: lb && lb.length ? '遅番 ' + lb.map(function (b) { var p = staffOf(b.st); return p ? p.name + ' ' + hm(b.s) + '〜' + hm(b.e) : ''; }).join('・') : '', text: lb ? (lb.length ? lateNames(lb) : 'なし') : '' }));
      });
      lr.appendChild(h('td')); lr.appendChild(h('td'));
      var lks = Object.keys(lcn).sort(function (a, b) { return lcn[b] - lcn[a]; });
      setInfo(li, lks.length ? '1人ずつの回数（かっこは土日）: ' + lks.map(function (k) { var p = staffOf(k); return (p ? p.name : '') + ' ' + lcn[k] + '回（' + (lwe[k] || 0) + '）'; }).join('・') : '人と作業で役目の「遅番」を付けた人に、提案で回数をそろえて回します。');
      tb.appendChild(lr);
    }
    var fr = h('tr', { class: 'tot' }, h('th', { class: 'stick', scope: 'row', text: '出勤の人数' }));
    cnt.forEach(function (c, i) { var few = nPos && ds[i].date >= today && c && c < nPos; fr.appendChild(h('td', { class: 'num' + (ds[i].d >= 5 ? ' we' : '') + (few ? ' few' : ''), title: few ? 'ポジションは ' + nPos + ' つ＝' + (nPos - c) + ' 人は応援が要る' : '', text: c ? String(c) : '' })); });
    fr.appendChild(h('td')); fr.appendChild(h('td'));
    tb.appendChild(fr);
    wrap.appendChild(h('table', { class: 'mt mtab' + (col ? ' dutyt' : '') + (dv ? ' dayt' : ''), id: 'monTable', 'aria-label': dk ? '人×日の出勤とポジション（字がポジション・数は始めと終わりの時刻）' : '人×日の出勤（数は始めと終わりの時刻）' }, h('thead', null, hr), tb));
  }
  /** 1人の1日（時刻・作業・休憩）。押したますの行のすぐ下に出す */
  function dayDetail(p, date) {
    var dp = dateParts(date), w = monWeek(dp.week), pd = w ? C.personDay(w.days[dp.d], p.id, barDeptOf) : null, lab = C.dayLabel(dp.week, dp.d);
    var many = pd && pd.parts.some(function (g) { return g.d !== pd.parts[0].d; });
    var box = h('div', { class: 'mdp', id: 'monDetail' });
    box.appendChild(h('div', { class: 'info' }, h('b', { text: p.name + 'さん　' + lab }),
      pd ? '　' + hm(pd.s) + '〜' + hm(pd.e) + '　実働 ' + H(pd.work) + ' 時間' + (pd.brk.length ? '（休憩 ' + pd.brk.map(function (x) { return hm(x.s) + '〜' + hm(x.e); }).join('・') + '）' : '') : '　入っていません'));
    if (pd) {
      var sb = segBar(pd, 'mtl');
      box.appendChild(h('div', { class: 'mtlw' }, h('span', { class: 'ax', text: hm(sb.a) }), sb.el, h('span', { class: 'ax', text: hm(sb.z) })));
      var ul = h('ul', { class: 'mparts' });
      pd.parts.forEach(function (g) { var l = partLook(g); ul.appendChild(h('li', { class: A.dept && g.d !== A.dept ? 'oth' : '' }, h('span', { class: 'sw', style: { background: l.color } }), ((many || (A.dept && g.d !== A.dept)) && g.t ? deptName(g.d) + '・' : '') + l.name + '　' + hm(g.s) + '〜' + hm(g.e))); });
      box.appendChild(ul);
    }
    if (pd) { var tl = dayTime(p, date); if (tl) box.appendChild(tl); }
    if (pd) { var pb = dutyDay(p, date); if (pb) box.appendChild(pb); }   // その日のポジションを替える（0.5.0）
    var mo = memoOf(p.id, date); if (mo && !(canPlan(A.dept) && !p.off)) box.appendChild(h('div', { class: 'info', text: '◎ ' + mo }));
    // 月の表の字（部門の表・店長とその部門のチーフ）: 押すと自動で保存
    if (canPlan(A.dept) && !p.off && C.deptsOf(p, A.td).indexOf(A.dept) >= 0) {
      var cs = dayState(p, date), cur = cs === C.BLANK_ON ? '出' : cs === '-' ? '' : cs;
      box.appendChild(h('div', { class: 'pled', role: 'group', 'aria-label': '月の表（' + deptName(A.dept) + '）' },
        h('span', { class: 'pll', text: '月の表' }),
        [['出', '○ 出勤'], ['◎', '◎'], ['公休', '公休'], ['有休', '有休'], ['', 'なし']].map(function (o) {
          return h('button', { type: 'button', class: 'btn sm pv' + (cur === o[0] ? ' on' : ''), 'data-pv': o[0], 'aria-pressed': String(cur === o[0]), text: o[1],
            onclick: function () { if (cur === o[0]) return; var t0 = performance.now(); setPlan(p.id, date, o[0]); drawMonthKeep(); var nb = document.querySelector('.pled button[data-pv="' + o[0] + '"]'); if (nb) nb.focus({ preventScroll: true }); mark('月の表の字を替える', performance.now() - t0); } });
        }),
        info('押すと自動で保存。○・◎＝帯が無ければ' + deptName(A.dept) + 'の帯を置く（◎はわけを書ける）・休み／なし＝月の表から置いた帯を外す（今日より前の日は帯を変えない）', '月の表の字'),
        cur === '◎' ? memoBox(p, date) : null));
    }
    box.appendChild(h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn sm pri', text: lab + 'を週の表で開く →', onclick: function () { openDay(date, p.id); } }),
      h('button', { type: 'button', class: 'btn sm', text: p.name + 'さんの1か月', onclick: function () { pushHist(); A.monP = p.id; A.monSel = null; drawMonth(); window.scrollTo(0, 0); } }),
      h('button', { type: 'button', class: 'btn sm', text: '閉じる', onclick: function () { A.monSel = null; drawMonth(); var b = document.querySelector('#monTable button.mc[data-pid="' + p.id + '"][data-date="' + date + '"]'); if (b) b.focus({ preventScroll: true }); } })));
    return box;
  }
  /** 本部応援のその日（名前・部門・時刻）。押したますの行のすぐ下に出す */
  function guestDetail(date) {
    var dp = dateParts(date), w = monWeek(dp.week), l = w ? monGuests(w.days[dp.d]) : [], lab = C.dayLabel(dp.week, dp.d);
    var box = h('div', { class: 'mdp', id: 'monDetail' });
    box.appendChild(h('div', { class: 'info' }, h('b', { text: '本部応援　' + lab }), '　' + l.length + '人（その日だけ・名簿に入らない）'));
    var ul = h('ul', { class: 'mparts' });
    l.forEach(function (b) { var dd = A.dmap[b.g.d]; ul.appendChild(h('li', null, h('span', { class: 'sw', style: { background: dd ? dd.color : '#94a3b8' } }), b.g.n + '（' + deptName(b.g.d) + '・' + hqClsName(b.g.c) + '）　' + hm(b.s) +'〜' + hm(b.e))); });
    box.appendChild(ul);
    box.appendChild(h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn sm pri', text: lab + 'を週の表で開く →', onclick: function () { openDay(date, null); } }),
      h('button', { type: 'button', class: 'btn sm', text: '閉じる', onclick: function () { A.monSel = null; drawMonth(); } })));
    return box;
  }
  function drawPersonMonth(wrap, p, ps) {
    var i = ps.indexOf(p), c = C.contractOf(p, A.ctx.P), dd = A.dmap[deptOfP(p)], n = 0, work = 0, inMonth = {};
    C.monthDates(A.month).forEach(function (x) { inMonth[x.date] = true; });
    var tb = h('tbody'), pmp = planMap(A.mon)[p.id] || {}, pwm = wishMap(A.mon).m[p.id] || {};
    C.monthWeeks(A.month).forEach(function (wk) {
      var w = monWeek(wk), tr = h('tr'), wsum = 0;
      for (var d = 0; d < 7; d++) {
        var date = C.addDays(wk, d), inM = !!inMonth[date], pd = w ? C.personDay(w.days[d], p.id, barDeptOf) : null;
        if (pd) { wsum += pd.work; if (inM) { n++; work += pd.work; } }
        var kids = [h('span', { class: 'dn', text: String(Number(date.slice(8, 10))) })];
        if (pd) {
          var names = []; pd.parts.forEach(function (g) { var nm = (g.d !== deptOfP(p) && g.t ? deptName(g.d) + '・' : '') + partLook(g).short; if (names.indexOf(nm) < 0) names.push(nm); });
          kids.push(h('span', { class: 'tm', text: hm(pd.s) + '〜' + hm(pd.e) }), segBar(pd, 'mtl sm').el, h('span', { class: 'tk', text: names.join('・') }), h('span', { class: 'hr', text: H(pd.work) + ' 時間' }));
        }
        if (inM && pmp[date] && (!pd || pmp[date] !== '出')) kids.push(h('span', { class: 'pvx' + (C.PLAN_OFF[pmp[date]] ? ' off' : ''), text: C.PLAN_OFF[pmp[date]] ? pmp[date] + (pd ? '（帯がある）' : '') : pmp[date] === '◎' ? '◎ ' + memoOf(p.id, date) : '出勤（帯はまだ無い）' }));
        if (inM && pwm[date]) kids.push(h('span', { class: 'pvx wsh' + (pwm[date] === '×' ? ' no' : ''), text: '希望 ' + C.wishText(pwm[date]) }));
        tr.appendChild(h('td', { class: (inM ? '' : 'out') + (pd ? ' w' : '') + (d >= 5 ? ' we' : '') },
          h('button', { type: 'button', class: 'cd', 'data-date': date, title: '週の表で開く', 'aria-label': C.dayLabel(wk, d) + ' ' + (pd ? hm(pd.s) + '〜' + hm(pd.e) : '入っていない') + '（週の表で開く）' }, kids)));
      }
      var df = wsum - c.weekSlots;
      tr.appendChild(h('td', { class: 'wk' }, h('b', { text: wsum ? H(wsum) + ' 時間' : '—' }), wsum ? (df ? badge(df, 'w') : h('span', { class: 'bd ok', text: '契約どおり' })) : null));
      tb.appendChild(tr);
    });
    var hr = h('tr'); C.DAYS.forEach(function (x, d) { hr.appendChild(h('th', { scope: 'col', class: d === 5 ? 'sat' : d === 6 ? 'sun' : '', text: x })); });
    hr.appendChild(h('th', { scope: 'col', text: '週の計（契約 ' + H(c.weekSlots) + '）' }));
    wrap.appendChild(h('div', { class: 'mph', style: { boxShadow: 'inset 5px 0 0 ' + (dd ? dd.color : '#888') } },
      h('b', { class: 'nm', text: p.name + 'さん' }), h('span', { class: 'dp1', text: deptName(deptOfP(p)) }),
      h('span', { class: 'sm1', text: '出勤 ' + n + ' 日・' + H(work) + ' 時間' }),
      h('span', { class: 'row' },
        h('button', { type: 'button', class: 'btn sm', text: '◀ 前の人', disabled: i <= 0, onclick: function () { A.monP = ps[i - 1].id; drawMonth(); } }),
        h('button', { type: 'button', class: 'btn sm', text: '次の人 ▶', disabled: i < 0 || i >= ps.length - 1, onclick: function () { A.monP = ps[i + 1].id; drawMonth(); } }),
        h('button', { type: 'button', class: 'btn sm', text: '全員の表へ', onclick: function () { pushHist(); A.monP = ''; drawMonth(); } }))));
    wrap.appendChild(h('table', { class: 'mt mcal', id: 'monCal', 'aria-label': p.name + 'さんの' + monLabel(A.month) }, h('thead', null, hr), tb));
  }
  /** その日の週の表へ（その人の行を見せる） */
  async function openDay(date, pid) {
    await flush();
    pushHist();
    var dp = dateParts(date);
    A.day = dp.d;
    if (dp.week !== A.week) { A.week = dp.week; A.undo = []; A.redo = []; A.sel = null; A.conflict = {}; loadWeek(A.week); prefetch(); }
    showScreen('shift', { noPush: true });
    if (!pid) return;
    var tr = document.querySelector('#gbody tr[data-pid="' + pid + '"]');
    if (tr) { tr.scrollIntoView({ block: 'center', behavior: 'instant' }); flash(tr); }
  }
  function openPersonMonth(pid) {
    pushHist();
    A.month = monthDefault(); A.monP = pid; A.monSel = null;
    showScreen('month', { noPush: true });
  }
  $('mPrev').addEventListener('click', function () { pushHist(); A.month = C.addMonths(A.month, -1); A.monSel = null; renderMonth(); });
  $('mNext').addEventListener('click', function () { pushHist(); A.month = C.addMonths(A.month, 1); A.monSel = null; renderMonth(); });
  $('monWho').addEventListener('change', function () { pushHist(); A.monP = this.value; A.monSel = null; drawMonth(); });
  document.querySelectorAll('#monMode button').forEach(function (b) { b.addEventListener('click', function () { var m = b.getAttribute('data-m'); if (m === A.monMode) return; var t0 = performance.now(); A.monMode = m; A.monSel = null; drawMonth(); b.focus({ preventScroll: true }); mark('シフト｜希望を替える', performance.now() - t0); }); });
  $('monProp').addEventListener('click', function () { proposeMonth(''); });
  $('monUndo').addEventListener('click', undoMonth);
  $('monWrap').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b || !A.mon) return;
    var t0 = performance.now();
    if (b.classList.contains('mc')) {
      var k = { pid: b.getAttribute('data-pid'), date: b.getAttribute('data-date') };
      if (A.step === 'days' && A.monMode !== 'wish' && dayTap(k.pid, k.date, e.detail === 0)) return;
      A.monSel = A.monSel && A.monSel.pid === k.pid && A.monSel.date === k.date ? null : k;
      drawMonth();
      var nb = document.querySelector('#monTable button.mc[data-pid="' + k.pid + '"][data-date="' + k.date + '"]'); if (nb) nb.focus({ preventScroll: true });
      mark('月のますを押す', performance.now() - t0);
    } else if (b.getAttribute('data-fill')) fillOne(b.getAttribute('data-fill'));
    else if (b.classList.contains('pn1')) { pushHist(); A.monP = b.getAttribute('data-pid'); A.monSel = null; drawMonth(); window.scrollTo(0, 0); mark('1人の月に替える', performance.now() - t0); }
    else if (b.classList.contains('dh')) openDay(b.getAttribute('data-date'), null);
    else if (b.classList.contains('cd')) openDay(b.getAttribute('data-date'), A.monP);
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && A.screen === 'month' && A.monSel) { A.monSel = null; drawMonth(); } });

  // ================================================================ 2 月の表の取り込み（Excel・0.2.4）
  //   積み上げ: 何枚でも置ける（同じ名前と大きさのファイルは1回だけ・除いたことを行に書く）。月はシートの見出しで決める（同じ月のシートが2枚なら選ぶ）。
  //   部門は、いまの部門の表 → ファイルの名前の部門の字 → 選ぶ。表の名前と字の読み方は、店×部門ごとに覚える（次からは聞かない）。
  //   元の表と読んだ表を横に並べ、その場で直して「取り込む」。取り込んだ後は「戻す」で前の月の表に戻る。ファイルは窓口へ送らない（読んだ字だけ送る）
  var IMP_PARTS = ['vendor/zip.js', 'vendor/xlsx.js', 'vendor/formula.js', 'vendor/book.js', 'vendor/view.js', 'month_import.js'];
  var impLoading = null;
  function impParts() {
    if (window.MonthImport && window.BumonBook && window.BumonView) return Promise.resolve();
    if (impLoading) return impLoading;
    var v = APP_BUILD.replace(/^shift-web-/, '');
    impLoading = IMP_PARTS.reduce(function (pr, src) {
      return pr.then(function () { return new Promise(function (ok, ng) { var s = document.createElement('script'); s.src = src + '?v=' + v; s.onload = ok; s.onerror = function () { ng(new Error('読む部品を開けませんでした。画面を読み込み直してください')); }; document.head.appendChild(s); }); });
    }, Promise.resolve());
    impLoading.catch(function () { impLoading = null; });
    return impLoading;
  }
  function todayStr() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  /** 取り込める部門（店長とその部門のチーフ・人がいる部門） */
  function impDepts() { return A.S && A.ctx ? deptChoices().filter(function (d) { return canPlan(d.id) && impPeople(d.id).length; }) : []; }
  function impPeople(dp) { return A.ctx.staff.filter(function (p) { return !p.off && C.deptsOf(p, A.td).indexOf(dp) >= 0; }); }
  function impRule(dp) {
    var I = A.imp, base = (A.rules && A.rules.code === A.code && A.rules.v && A.rules.v[dp]) || {};
    return { names: Object.assign({}, base.names || {}, I.names), words: Object.assign({}, base.words || {}, I.words), num: I.num || base.num || 'start' };
  }
  /** 読めた月 → [{ f: ファイル, s: シート, ref }]（新しい月が先） */
  function impMonths() {
    var m = {};
    A.imp.files.forEach(function (f, fi) { if (f.st === 'ok') f.sheets.forEach(function (s, si) { if (s.ok) (m[s.month] || (m[s.month] = [])).push({ f: f, s: s, ref: fi + ':' + si }); }); });
    return m;
  }
  /** 月・部門が決まっていなければ決める: 月＝いま見ている月があればその月・無ければ新しい月。部門＝いまの部門の表 → ファイルの名前の部門の字 */
  function impAuto() {
    var I = A.imp, ms = Object.keys(impMonths()).sort().reverse();
    if (!I.month || ms.indexOf(I.month) < 0) I.month = ms.indexOf(A.month) >= 0 ? A.month : ms[0] || '';
    var ds = impDepts();
    if (I.dept && !ds.some(function (d) { return d.id === I.dept; })) I.dept = '';
    if (!I.dept && A.dept && canPlan(A.dept) && ds.some(function (d) { return d.id === A.dept; })) I.dept = A.dept;
    if (!I.dept) {
      var hit = [];
      I.files.forEach(function (f) { if (f.st !== 'ok' || !f.hint) return; var w = MonthImport.fold(f.hint.words); ds.forEach(function (d) { if ((w.indexOf(MonthImport.fold(d.name)) >= 0 || (d.short && w.indexOf(MonthImport.fold(d.short)) >= 0)) && hit.indexOf(d.id) < 0) hit.push(d.id); }); });
      if (hit.length === 1) I.dept = hit[0];
    }
  }
  function openImp() {
    if (!A.imp) A.imp = { files: [], month: '', dept: '', pick: {}, num: '', names: {}, words: {}, res: null, busy: false, err: '', views: {} };
    A.imp.err = '';
    renderImp();
    impParts().then(function () { if (A.imp) renderImp(); }).catch(function (e) { if (A.imp) { A.imp.err = e.message; renderImp(); } });
    var lb = document.querySelector('#monImp .midrop'); if (lb) lb.focus({ preventScroll: true });
    $('monImp').scrollIntoView({ block: 'nearest' });
  }
  function closeImp() { A.imp = null; renderImp(); var b = $('monImpBtn'); if (b && !b.hidden) b.focus({ preventScroll: true }); }
  function impAdd(list) {
    var I = A.imp; if (!I) return;
    Array.prototype.slice.call(list || []).forEach(function (f) {
      var ent = { key: f.name + '|' + f.size, name: f.name, size: f.size, st: 'busy', why: '', sheets: [] };
      I.files.push(ent);
      if (I.files.some(function (x) { return x !== ent && x.key === ent.key && x.st !== 'dup'; })) { ent.st = 'dup'; ent.why = '同じファイルを2回置いたので、1回だけ読みます'; return; }
      if (!/\.xls[xm]$/i.test(f.name)) { ent.st = 'ng'; ent.why = /\.xls$/i.test(f.name) ? '古い形（.xls）は読めません。Excel で開いて .xlsx で保存し直してください' : 'Excel のファイル（.xlsx）ではありません'; return; }
      if (f.size > 20 * 1024 * 1024) { ent.st = 'ng'; ent.why = '大きすぎます（20MB まで）'; return; }
      var t0 = performance.now();
      impParts().then(function () { return f.arrayBuffer(); }).then(function (buf) { return BumonBook.openWorkbook(new Uint8Array(buf)); }).then(function (wb) {
        ent.wb = wb; ent.sheets = MonthImport.readBook(wb, todayStr()); ent.hint = MonthImport.fileHints(f.name);
        ent.st = ent.sheets.some(function (s) { return s.ok; }) ? 'ok' : 'ng';
        if (ent.st === 'ng') ent.why = '月の表のシートが見つかりません（日の番号 1・2・3 … と曜日の行がある表）';
        mark('月の表のファイルを読む', performance.now() - t0);
      }).catch(function (e) { ent.st = 'ng'; ent.why = '開けませんでした（' + e.message + '）'; }).then(function () { if (A.imp === I) { impAuto(); renderImp(); } });
    });
    I.res = null; I.err = '';
    renderImp();
  }
  /** いま選んでいる月のシート（同じ月が2枚以上なら、選んだ物だけ） */
  function impSheet() {
    var I = A.imp, refs = impMonths()[I.month] || [];
    if (refs.length === 1) return refs[0];
    for (var i = 0; i < refs.length; i++) if (refs[i].ref === I.pick[I.month]) return refs[i];
    return null;
  }
  /** シートの中の字の数（同じ月のシートを見分けるため） */
  function impCount(s) {
    var c = { '出': 0, '◎': 0, '公休': 0, '有休': 0, n: 0 };
    s.rows.forEach(function (r) { r.raw.forEach(function (v) { var x = MonthImport.readCell(v, {}); if (x.v) c[x.v]++; if (typeof v === 'number') c.n++; }); });
    return '人 ' + s.rows.length + '・出勤 ' + (c['出'] + c['◎']) + '・公休 ' + c['公休'] + '・有休 ' + c['有休'] + (c.n ? '・数字 ' + c.n : '');
  }
  /** そろって始まる部門で、店が始まりを決めていなければ: 時刻の無い「出」＝表でいちばん多い出勤の時刻（同じ数なら早い方）から */
  function impUsual(rows, k) {
    var pt = A.ctx.pat && A.ctx.pat[k]; if (!pt || pt.mode !== 'together' || pt.st !== null) return;
    var cnt = {}, best = null;
    rows.forEach(function (r) { Object.keys(r.start).forEach(function (dt) { var v = r.start[dt]; cnt[v] = (cnt[v] || 0) + 1; }); });
    Object.keys(cnt).forEach(function (v) { v = +v; if (best === null || cnt[v] > cnt[best] || (cnt[v] === cnt[best] && v < best)) best = v; });
    if (best === null) return;
    rows.forEach(function (r) { Object.keys(r.set).forEach(function (dt) { if (C.isWorkV(r.set[dt]) && typeof r.start[dt] !== 'number') r.start[dt] = best; }); });
  }
  /** 読んだ表 → 送る形と、止める理由・気づき */
  function impCurrent() {
    var I = A.imp, ref = impSheet(); if (!ref || !I.dept) return null;
    var pw = C.planWin(A.ctx), rule = impRule(I.dept), ip = MonthImport.interpret(ref.s, impPeople(I.dept), rule);
    var block = [], note = [], cnt = { '出': 0, '◎': 0, '公休': 0, '有休': 0 }, out = 0;
    var undecided = ip.rows.filter(function (x) { return !x.pid && x.how !== 'rule'; }).length, asks = Object.keys(ip.asks).length;
    if (undecided) block.push('名前を決めていない行が ' + undecided + ' 行あります（人を選ぶか「取り込まない」）');
    if (asks) block.push('読み方の分からない字が ' + asks + ' 種類あります（上の「字の読み方」で選ぶ）');
    if (ip.dup.length) block.push('同じ人を2つの行に選んでいます（' + ip.dup.map(function (id) { return (staffOf(id) || {}).name || id; }).join('・') + '）');
    var rows = block.length ? null : MonthImport.toSave(ip);
    if (rows) impUsual(rows, I.dept);
    if (rows) rows.forEach(function (r) { Object.keys(r.set).forEach(function (dt) { if (r.set[dt]) cnt[r.set[dt]]++; }); Object.keys(r.start).forEach(function (dt) { if (r.start[dt] < pw[0] || r.start[dt] >= pw[1]) out++; }); });
    if (rows && !rows.length) block.push('取り込む人がいません');
    var skip = ip.rows.filter(function (x) { return !x.pid && x.how === 'rule'; }).length;
    if (skip) note.push('取り込まない行 ' + skip);
    var ahBad = ip.rows.filter(function (x) { return x.pid && x.ah !== null && x.ah !== x.work; }).length;
    if (ahBad) note.push('表の右の日数と、読んだ出勤の日数が違う行 ' + ahBad + '（読んだ表の右の列）');
    if (out) note.push('帯を置ける時間の外の時刻 ' + out + '（置ける時間の端から置きます）');
    var stn = ref.f.hint && ref.f.hint.store, me = (A.S.store.name || '');
    if (stn && MonthImport.fold(me).indexOf(MonthImport.fold(stn)) < 0 && MonthImport.fold(stn).indexOf(MonthImport.fold(me)) < 0) note.push('ファイルの名前の店【' + stn + '】と、いまの店（' + me + '）が違います');
    var names = {}; ip.rows.forEach(function (x) { names[x.name] = x.pid; });
    return { ref: ref, ip: ip, rows: rows, block: block, note: note, cnt: cnt, month: ref.s.month, rule: { names: Object.assign({}, rule.names, names), words: rule.words, num: rule.num } };
  }
  // ファイルは取り込みの枠のどこへ落としてもよい（枠は1つ・描き直しても残る）
  (function () {
    var box = $('monImp'), depth = 0;
    box.addEventListener('dragenter', function (e) { if (!A.imp) return; e.preventDefault(); depth++; box.classList.add('over'); });
    box.addEventListener('dragover', function (e) { if (!A.imp) return; e.preventDefault(); });
    box.addEventListener('dragleave', function () { depth = Math.max(0, depth - 1); if (!depth) box.classList.remove('over'); });
    box.addEventListener('drop', function (e) { if (!A.imp) return; e.preventDefault(); depth = 0; box.classList.remove('over'); impAdd(e.dataTransfer.files); });
  })();
  function renderImp() {
    var box = $('monImp'), I = A.imp;
    if (!I) { box.hidden = true; clear(box); return; }
    var t0 = performance.now(), rt0 = box.querySelector('.mirt'), sx = rt0 ? rt0.scrollLeft : 0, sy = rt0 ? rt0.scrollTop : 0;
    var ae = document.activeElement, focusLab = ae && box.contains(ae) ? ae.getAttribute('aria-label') : '';
    // 元の表（大きい表）は外さずに残す: 外して付け直すと、字を1つ選ぶたびに全部の形を計算し直す（CPU 4倍で 0.2〜0.4 秒）
    var keep = box.querySelector('.mi2');
    box.hidden = false;
    Array.prototype.slice.call(box.childNodes).forEach(function (n) { if (n !== keep) box.removeChild(n); });
    var put = function (x) { return keep && keep.parentNode === box ? box.insertBefore(x, keep) : box.appendChild(x); };
    var drop2 = function () { if (keep && keep.parentNode === box) box.removeChild(keep); keep = null; };
    put(h('div', { class: 'mih' }, h('h3', null, 'Excel の月の表を取り込む ', info('出勤・公休・有休を、月の表に入れます。ファイルは送りません（読んだ字だけ）。' + (A.S && A.S.store.demo ? '見本の店では、表の名前を覚えません（画面を閉じると忘れます）。' : ''), '取り込み')), h('button', { type: 'button', class: 'btn sm', text: '閉じる', onclick: closeImp })));
    var inp = h('input', { type: 'file', id: 'impFile', accept: '.xlsx,.xlsm', multiple: true, class: 'vh', tabindex: '-1' });
    inp.addEventListener('change', function () { impAdd(this.files); this.value = ''; });
    var drop = h('label', { class: 'midrop', for: 'impFile', tabindex: '0', role: 'button' }, h('b', { text: '📄 ファイルを選ぶ' }), h('span', { text: 'ここへ落としてもよい・何枚でも（同じファイルは1回だけ）' }), inp);
    drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.click(); } });
    put(drop);
    if (I.files.length) {
      var ul = h('ul', { class: 'mifl' });
      I.files.forEach(function (f, fi) {
        var ok = f.sheets.filter(function (s) { return s.ok; }), ms = [];
        ok.forEach(function (s) { if (ms.indexOf(s.label) < 0) ms.push(s.label); });
        ul.appendChild(h('li', { class: f.st },
          h('span', { class: 'fn', text: f.name }), h('span', { class: 'fs', text: Math.max(1, Math.round(f.size / 1024)) + ' KB' }),
          h('span', { class: 'fr', text: f.st === 'busy' ? '読んでいます…' : f.st === 'ok' ? '読めた月: ' + ms.slice(0, 4).join('・') + (ms.length > 4 ? ' ほか ' + (ms.length - 4) + ' か月' : '') + (f.sheets.length > ok.length ? '（月の表でないシート ' + (f.sheets.length - ok.length) + '）' : '') : f.why }),
          h('button', { type: 'button', class: 'ib', 'aria-label': f.name + ' を外す', text: '✕', onclick: function () { I.files.splice(fi, 1); I.views = {}; I.res = null; impAuto(); renderImp(); } })));
      });
      put(ul);
    }
    if (I.err) put(h('p', { class: 'mierr', role: 'alert', text: '⚠ ' + I.err }));
    if (I.res) put(impResult());
    var months = impMonths(), mkeys = Object.keys(months).sort().reverse();
    if (!mkeys.length || I.res) { drop2(); mark('取り込みを描く', performance.now() - t0); return; }
    // 月・部門・（同じ月が2枚なら）シートを選ぶ
    var msel = h('select', { 'aria-label': '取り込む月' }, mkeys.map(function (m) { return h('option', { value: m, text: monLabel(m) + (months[m].length > 1 ? '（シート ' + months[m].length + ' 枚）' : '') }); }));
    msel.value = I.month; msel.addEventListener('change', function () { I.month = this.value; renderImp(); });
    var ds = impDepts(), dsel = h('select', { 'aria-label': '取り込む部門', class: I.dept ? '' : 'bad' }, [h('option', { value: '', text: '部門を選ぶ' })].concat(ds.map(function (d) { return h('option', { value: d.id, text: d.name }); })));
    dsel.value = I.dept; dsel.addEventListener('change', function () { I.dept = this.value; renderImp(); });
    put(h('div', { class: 'mipick' }, h('label', { class: 'fld' }, h('span', { text: '月' }), msel), h('label', { class: 'fld' }, h('span', { text: '部門' }), dsel)));
    var refs = months[I.month] || [];
    if (refs.length > 1) {
      var pk = h('fieldset', { class: 'misame' + (impSheet() ? '' : ' bad') }, h('legend', { text: monLabel(I.month) + 'のシートが ' + refs.length + ' 枚あります。どれを取り込みますか' }));
      var many = I.files.filter(function (f) { return f.st === 'ok'; }).length > 1;
      refs.forEach(function (x) {
        var rb = h('input', { type: 'radio', name: 'impSame', value: x.ref });
        rb.checked = I.pick[I.month] === x.ref;
        rb.addEventListener('change', function () { I.pick[I.month] = x.ref; renderImp(); });
        pk.appendChild(h('label', { class: 'misr' }, rb, h('b', { text: '「' + x.s.name.trim() + '」' }), many ? h('span', { class: 'fs', text: x.f.name }) : null, x.s.state !== 'visible' ? h('span', { class: 'fs', text: '隠したシート' }) : null, h('span', { class: 'fs', text: impCount(x.s) })));
      });
      put(pk);
    }
    var cur = impCurrent();
    if (!cur) { drop2(); if (!I.dept) put(h('p', { class: 'mierr', text: '取り込む部門を選んでください。' })); mark('取り込みを描く', performance.now() - t0); return; }
    // 取り込む行（まとめ・止める理由・気づき）
    var go = h('button', { type: 'button', class: 'btn pri', id: 'impGo', disabled: !!cur.block.length || I.busy, text: I.busy ? '取り込んでいます…' : '取り込む', onclick: doImport });
    put(h('div', { class: 'migo' }, go,
      h('div', { class: 'mism' },
        h('b', { text: monLabel(cur.month) + '・' + deptName(I.dept) + ': ' + (cur.rows ? cur.rows.length + ' 人（出勤 ' + (cur.cnt['出'] + cur.cnt['◎']) + '・公休 ' + cur.cnt['公休'] + '・有休 ' + cur.cnt['有休'] + '）' : 'まだ取り込めません') }),
        cur.block.map(function (t) { return h('div', { class: 'mibl', text: '⚠ ' + t }); }),
        cur.note.map(function (t) { return h('div', { class: 'mino', text: t }); }),
        h('div', { class: 'mino', text: '今日より前の日は、帯を変えません（月の表の字だけ入れます）。手で直した帯はそのまま。' }))));
    // 字の読み方・数字の読み方
    var asks = Object.keys(cur.ip.asks), anyNum = cur.ref.s.rows.some(function (r) { return r.raw.some(function (v) { return typeof v === 'number'; }); });
    if (asks.length || anyNum) {
      var fx = h('div', { class: 'mifix', role: 'group', 'aria-label': '字の読み方' }, h('b', { text: '字の読み方' }));
      if (anyNum) {
        var ns = h('select', { 'aria-label': '数字の読み方' }, [h('option', { value: 'start', text: '始まりの時刻（10＝10:00）' }), h('option', { value: 'mark', text: '出勤の印（時刻は入れる時間から）' })]);
        ns.value = impRule(I.dept).num; ns.addEventListener('change', function () { I.num = this.value; renderImp(); });
        fx.appendChild(h('label', { class: 'fld' }, h('span', { text: 'ますの数字（10 など）は' }), ns));
      }
      asks.forEach(function (w) {
        var ws = h('select', { class: 'bad', 'aria-label': '「' + w + '」の読み方' }, [['?', '選ぶ'], ['出', '出勤'], ['◎', '◎（わけのある出勤）'], ['公休', '公休'], ['有休', '有休'], ['-', 'なし（決めない）']].map(function (o) { return h('option', { value: o[0], text: o[1] }); }));
        ws.value = '?'; ws.addEventListener('change', function () { if (this.value === '?') return; I.words[w] = this.value === '-' ? '' : this.value; renderImp(); });
        fx.appendChild(h('label', { class: 'fld' }, h('span', { text: '「' + w + '」（' + cur.ip.asks[w] + ' か所）は' }), ws));
      });
      put(fx);
    }
    // 元の表と読んだ表を横に並べる
    var right = h('section', { class: 'mipane', 'aria-label': '読んだ表' }, h('h4', { text: '読んだ表（' + deptName(I.dept) + 'の人に当てた形）' }), impReadTable(cur));
    if (keep && keep.__v && keep.__v === I.views[cur.ref.ref]) keep.replaceChild(right, keep.lastElementChild);
    else {
      drop2();
      var two = h('div', { class: 'mi2' });
      two.appendChild(h('section', { class: 'mipane', 'aria-label': '元の表' }, h('h4', { text: '元の表（' + cur.ref.s.name.trim() + '）' }), h('div', { class: 'mixl' }, impView(cur.ref))));
      two.appendChild(right);
      two.__v = I.views[cur.ref.ref];
      box.appendChild(two);
    }
    var rt = box.querySelector('.mirt'); if (rt) { if (sx) rt.scrollLeft = sx; if (sy) rt.scrollTop = sy; }
    if (focusLab) { var fe = [].filter.call(box.querySelectorAll('[aria-label]'), function (e) { return e.getAttribute('aria-label') === focusLab; })[0]; if (fe && fe.focus) fe.focus({ preventScroll: true }); }
    mark('取り込みを描く', performance.now() - t0);
  }
  /** 元の表（Excel と同じ見た目・共通の部品）。シートごとに一度だけ作る */
  function impView(ref) {
    var I = A.imp, v = I.views[ref.ref];
    if (!v) {
      var wb = ref.f.wb, m = wb.model(ref.s.name), merges = [], re = /<mergeCell\b[^>]*ref="([^"]+)"/g, g;
      while ((g = re.exec(m.tail))) merges.push(YakuinXlsx.rangeOf(g[1]));
      var pre = 'xi' + Object.keys(I.views).length;
      var model = BumonView.sheetModel({ styles: wb.book.styles, sst: wb.book.sst, files: wb.book.files, sheets: [{ name: ref.s.name, sheet: m, merges: merges }] }, 0, { freezeCols: ref.s.head.nameCol });
      v = I.views[ref.ref] = { dom: BumonView.toDom(model, pre), css: BumonView.cssOf(model, pre) };
    }
    var st = $('impCss') || document.head.appendChild(h('style', { id: 'impCss' }));
    if (st.textContent !== v.css) st.textContent = v.css;
    return v.dom;
  }
  /** 読んだ表: 行＝表の名前と、当てた人（選び直せる）・列＝日（出勤＝始まりの時刻か「○」・公休＝公・有休＝有・分からない字＝？） */
  function impReadTable(cur) {
    var I = A.imp, ds = C.monthDates(cur.month), people = impPeople(I.dept);
    var hr = h('tr', null, h('th', { class: 'stick', scope: 'col', text: '表の名前 → 人' }));
    ds.forEach(function (x) { hr.appendChild(h('th', { scope: 'col', class: 'dd' + (x.d === 5 ? ' sat' : x.d === 6 ? ' sun' : '') }, h('b', { text: String(x.n) }), h('i', { text: C.DAYS[x.d] }))); });
    hr.appendChild(h('th', { scope: 'col', class: 'sm', text: '出勤' })); hr.appendChild(h('th', { scope: 'col', class: 'sm', text: '表の日数' }));
    var tb = h('tbody');
    cur.ip.rows.forEach(function (x) {
      var val = x.pid ? x.pid : x.how === 'rule' ? '-' : '?';
      var cand = x.cand.length ? people.filter(function (p) { return x.cand.indexOf(p.id) >= 0; }) : [];
      var opts = [h('option', { value: '?', text: '人を選ぶ' }), h('option', { value: '-', text: '取り込まない' })];
      if (cand.length) opts.push(h('optgroup', { label: '近い名前' }, cand.map(function (p) { return h('option', { value: p.id, text: p.name }); })));
      opts.push(h('optgroup', { label: deptName(I.dept) + 'に出る人' }, people.map(function (p) { return h('option', { value: p.id, text: p.name }); })));
      var sel = h('select', { class: 'mips' + (val === '?' ? ' bad' : ''), 'aria-label': '表の「' + x.name + '」に当てる人' }, opts);
      sel.value = val;
      sel.addEventListener('change', function () { if (this.value === '?') return; I.names[x.name] = this.value === '-' ? '' : this.value; renderImp(); });
      var tr = h('tr', { class: !x.pid ? 'skip' : '' }, h('th', { class: 'stick', scope: 'row' }, h('span', { class: 'min', text: x.name }), h('span', { class: 'mihow', text: x.how === 'rule' ? '覚えた' : x.how === 'same' ? '同じ名前' : x.how === 'part' ? '名前の一部' : '' }), sel));
      x.cells.forEach(function (c, i) {
        var t = c.ask ? '?' : C.isWorkV(c.v) ? (typeof c.start === 'number' ? hc(c.start) : pvName(c.v)) : c.v ? c.v.charAt(0) : '';
        tr.appendChild(h('td', { class: (c.ask ? 'rq' : C.isWorkV(c.v) ? 'rw' : c.v ? 'ro' : '') + (ds[i].d >= 5 ? ' we' : ''), title: c.ask ? '「' + c.ask + '」（読み方を選ぶ）' : '', text: t }));
      });
      tr.appendChild(h('td', { class: 'num', text: String(x.work) }));
      tr.appendChild(h('td', { class: 'num' + (x.ah !== null && x.ah !== x.work && x.pid ? ' bad' : ''), text: x.ah === null ? '' : String(x.ah) }));
      tb.appendChild(tr);
    });
    return h('div', { class: 'mirt' }, h('table', { class: 'mt mtab mird', 'aria-label': '読んだ表' }, h('thead', null, hr), tb));
  }
  async function doImport() {
    var I = A.imp, cur = I && impCurrent();
    if (!cur || cur.block.length || !cur.rows || I.busy) return;
    var code = A.code, month = cur.month, dept = I.dept, t0 = performance.now();
    I.busy = true; I.err = ''; renderImp();
    try {
      await settle();
      if (!A.mon || A.mon.code !== code || A.mon.month !== month) { A.month = month; A.monSel = null; A.monP = ''; await loadMonth(true); }
      if (!A.mon || A.mon.code !== code || A.mon.month !== month) throw new Error(monLabel(month) + 'の月の表を読めませんでした。もう一度押してください');
      var prev = {}; A.mon.plan.forEach(function (r) { if (r.dept === dept) prev[r.pid] = r.days; });
      var r = await callGAS('saveMonth', { store: code, month: month, dept: dept, opId: rid('i'), rows: cur.rows, rule: cur.rule });
      planApply({ code: code, month: month, dept: dept }, r);
      var keepR = r.rule || (A.S.store.demo ? cur.rule : null);   // 見本の店は窓口に覚えない（この画面の間だけ覚える）
      if (keepR) { if (!A.rules || A.rules.code !== code) A.rules = { code: code, v: {} }; A.rules.v[dept] = keepR; }
      I.names = {}; I.words = {}; I.num = '';   // 店×部門の読み方として覚えた
      var dates = C.monthDates(month);
      I.res = { code: code, month: month, dept: dept, n: cur.rows.length, cnt: cur.cnt, added: r.added, removed: r.removed, kept: r.kept,
        undo: cur.rows.map(function (x) { var set = {}; dates.forEach(function (d) { set[d.date] = (prev[x.pid] || {})[d.date] || ''; }); return { pid: x.pid, set: set }; }) };
      if (A.dept !== dept) { A.dept = dept; savePref(); renderDeptSel(); }
      A.month = month; A.monSel = null; A.monP = '';
      drawMonth();
      mark('月の表を取り込む', performance.now() - t0);
    } catch (e) { I.err = '取り込めませんでした: ' + e.message; }
    finally { I.busy = false; if (A.imp === I) renderImp(); }
  }
  /** 取り込んだ結果と「戻す」 */
  function impResult() {
    var I = A.imp, R = I.res;
    var txt = R.undone ? monLabel(R.month) + '・' + deptName(R.dept) + 'を、取り込む前の月の表に戻しました。'
      : '取り込みました: ' + monLabel(R.month) + '・' + deptName(R.dept) + ' ' + R.n + ' 人（出勤 ' + (R.cnt['出'] + R.cnt['◎']) + '・公休 ' + R.cnt['公休'] + '・有休 ' + R.cnt['有休'] + '）。帯を置いた ' + R.added + '・外した ' + R.removed + (R.kept ? '・休みの日に手で置いた帯 ' + R.kept + '（週の表で消せます）' : '') + '。';
    return h('div', { class: 'mires', role: 'status' }, h('span', { text: txt }),
      R.undone ? null : h('button', { type: 'button', class: 'btn sm', id: 'impUndo', disabled: I.busy, text: I.busy ? '戻しています…' : '取り込みを戻す', onclick: impUndo }),
      h('button', { type: 'button', class: 'btn sm', text: 'ほかの月・部門を取り込む', onclick: function () { I.res = null; renderImp(); } }));
  }
  async function impUndo() {
    var I = A.imp, R = I && I.res; if (!R || R.undone || I.busy) return;
    I.busy = true; renderImp();
    try {
      await settle();
      var r = await callGAS('saveMonth', { store: R.code, month: R.month, dept: R.dept, opId: rid('u'), rows: R.undo });
      planApply({ code: R.code, month: R.month, dept: R.dept }, r);
      R.undone = true;
      drawMonth();
    } catch (e) { I.err = '戻せませんでした: ' + e.message; }
    finally { I.busy = false; if (A.imp === I) renderImp(); }
  }
  $('monImpBtn').addEventListener('click', function () { if (A.imp) closeImp(); else openImp(); });

  // ================================================================ 帯を押した行のすぐ下の「直す欄」（キーボード・タッチの道もここ）
  function timeSelect(val, lo, hi, onch, label) {
    var s = h('select', { 'aria-label': label, onchange: function () { onch(Number(this.value)); } });
    for (var t = lo; t <= hi; t++) s.appendChild(h('option', { value: String(t), text: hm(t), selected: t === val }));
    return s;
  }
  function detailRow(p) {
    var f = findBar(A.sel), b = f.b, d = f.d, ed = canBar(b), bd = barDeptOf(b);
    var x = A.sum && A.sum.persons[p.id], c = p.guest ? { daySlots: C.workOf(b), weekSlots: 0, days: 1 } : C.contractOf(p, A.ctx.P);
    var work = C.workOf(b), dp = h('div', { class: 'dp', id: 'detail' });
    var ws = A.warn.filter(function (v) { return v.id === b.id; });
    var mine = 0; dayBars(d).forEach(function (o) { if (o.st === b.st) mine += C.workOf(o); });
    dp.appendChild(h('div', { class: 'info' }, p.name + '　' + C.dayLabel(A.week, d) + '　' + hm(b.s) + '〜' + hm(b.e) + '（休憩 ' + (b.bl * 15) + '分）　実働 ' + H(work) + 'h' + (mine !== work ? '（この日 ' + H(mine) + 'h）' : '') + '　契約 ' + H(c.daySlots) + 'h　',
      x && x.diff[d] !== null ? (x.diff[d] === 0 ? h('span', { class: 'bd ok', text: '契約どおり' }) : badge(x.diff[d], 'd')) : null));
    if (MONTH_ON) dp.firstChild.appendChild(h('button', { type: 'button', class: 'btn sm lk', text: p.name + 'さんの1か月 →', title: 'この人の1か月（月の表）', onclick: function () { openPersonMonth(p.id); } }));
    if (ws.length) dp.appendChild(h('div', { class: 'why', text: '見張り: ' + ws.map(function (v) { return v.msg; }).join('・') }));
    if (!ed) { if (can('edit')) dp.appendChild(h('div', { class: 'why', text: deptName(bd) + 'の帯です（直すのは' + deptName(bd) + 'のチーフか店長）' })); return h('tr', { class: 'detail' }, h('th', { class: 'lc', text: '帯の中身' }), h('td', { colspan: A.segs.length }, dp)); }
    function after(r, focusId) { if (r) toast(r + '（元のままです）'); renderShift(); var el = A.barEls[focusId || A.sel]; if (el) el.focus({ preventScroll: true }); }
    function mv(ds) { after(putBar(b.id, C.moveBar(b, ds), undefined, '動かす')); }
    var ps = b.g ? [] : people().filter(function (q) { return canP(q) && !q.guest; });
    var who = b.g ? null : h('select', { 'aria-label': '人を替える', onchange: function () { var nb = C.clone(b); nb.st = this.value; after(putBar(b.id, nb, undefined, '人を替える')); } });
    ps.forEach(function (q) { who.appendChild(h('option', { value: q.id, text: q.name, selected: q.id === b.st })); });
    if (b.g) who = hqClsSelect(b.g.c, function (v) { var nb = C.clone(b); nb.g.c = v; after(putBar(b.id, nb, undefined, '区分を替える')); }, '本部の区分を替える');
    dp.appendChild(h('div', { class: 'g' }, h('b', { text: '動かす' }),
      h('button', { type: 'button', class: 'btn sm', text: '◀ 15分', onclick: function () { mv(-1); } }),
      h('button', { type: 'button', class: 'btn sm', text: '15分 ▶', onclick: function () { mv(1); } }),
      h('button', { type: 'button', class: 'btn sm', text: '前の日へ', disabled: d === 0, onclick: function () { var r = putBar(b.id, b, d - 1, '日を替える'); if (!r) A.day = d - 1; after(r); } }),
      h('button', { type: 'button', class: 'btn sm', text: '次の日へ', disabled: d === 6, onclick: function () { var r = putBar(b.id, b, d + 1, '日を替える'); if (!r) A.day = d + 1; after(r); } }),
      b.g ? '区分' : '人', who));
    dp.appendChild(h('div', { class: 'g' }, h('b', { text: '時間を変える' }),
      '始め', timeSelect(b.s, A.t0, b.e - Math.min(MIN_LEN, b.e - b.s), function (v) { after(putBar(b.id, C.setRange(b, v, b.e, A.ctx.P), undefined, '時間を変える')); }, '始めの時刻'),
      '終わり', timeSelect(b.e, b.s + Math.min(MIN_LEN, b.e - b.s), A.t1, function (v) { after(putBar(b.id, C.setRange(b, b.s, v, A.ctx.P), undefined, '時間を変える')); }, '終わりの時刻'),
      work !== c.daySlots ? h('button', { type: 'button', class: 'btn sm', text: '契約の長さに戻す（' + H(c.daySlots) + 'h）', onclick: function () { var nb = contractBar(b.st, b.s, b.id); after(putBar(b.id, C.setRange(b, nb.s, nb.e, A.ctx.P), undefined, '契約の長さに戻す')); } }) : null));
    if (b.bl) dp.appendChild(h('div', { class: 'g' }, h('b', { text: '休憩' }),
      h('button', { type: 'button', class: 'btn sm', text: '◀ 早く', onclick: function () { after(putBar(b.id, C.moveBreak(b, -1), undefined, '休憩を動かす')); } }),
      h('button', { type: 'button', class: 'btn sm', text: '遅く ▶', onclick: function () { after(putBar(b.id, C.moveBreak(b, 1), undefined, '休憩を動かす')); } })));
    var tsel = h('select', { 'aria-label': '塗る作業' }), pd = bd;
    tsel.appendChild(h('option', { value: '', text: '空欄（' + deptName(bd) + 'だけ）' }));   // 持ち場を決めない帯（部門と時間だけ）
    activeTasks().filter(function (t) { return A.dept ? deptOfT(t) === A.dept : deptOfT(t) === pd || deptOfT(t) === 'reg' || (p.jobs || []).indexOf(t.id) >= 0; }).forEach(function (t) {
      var nos = C.stationsOf(t, A.ctx.store);
      if (nos && nos.length) nos.forEach(function (no) { tsel.appendChild(h('option', { value: t.id + '#' + no, text: C.postLabel(t, no) })); });
      else tsel.appendChild(h('option', { value: t.id, text: t.name, selected: A.brush === t.id }));
    });
    function tval() { var v = tsel.value.split('#'); return { t: v[0], no: v[1] ? Number(v[1]) : undefined }; }
    var pa = b.s, pz = Math.min(b.e, b.s + 4);
    dp.appendChild(h('div', { class: 'g' }, h('b', { text: '作業を塗る' }), tsel,
      timeSelect(pa, b.s, b.e - 1, function (v) { pa = v; }, '塗る始め'), '〜', timeSelect(pz, b.s + 1, b.e, function (v) { pz = v; }, '塗る終わり'),
      h('button', { type: 'button', class: 'btn sm', text: '塗る', onclick: function () { if (pz <= pa) { toast('終わりを始めより後にします'); return; } after(putBar(b.id, (function () { var v = tval(), nb = C.paint(b, pa, pz, v.t, v.no); if (!v.t && !nb.g) nb.d = bd; return nb; })(), undefined, '塗る')); } })));
    var mks = A.ctx.org.marks.filter(function (m) { return !m.off; });
    if (mks.length) {
      var mg = h('div', { class: 'g' }, h('b', { text: '役目（この帯の間）' }));
      mks.forEach(function (m) {
        var full = (b.marks || []).some(function (x) { return x.k === m.id && x.s <= b.s && x.e >= b.e; }), part = !full && (b.marks || []).some(function (x) { return x.k === m.id; });
        var can0 = !p.guest && (p.marks || []).indexOf(m.id) >= 0;
        mg.appendChild(h('label', { class: 'ckl', title: can0 ? '' : p.name + 'さんは「' + m.name + '」の役目にまだ入っていません（人と作業で付けます）' }, h('input', { type: 'checkbox', checked: full, 'aria-label': m.name, onchange: function () { after(putBar(b.id, C.setMark(b, b.s, b.e, m.id, this.checked), undefined, m.name)); } }), ' ' + m.name + (part ? '（一部）' : '') + (can0 ? '' : '（未）')));
      });
      dp.appendChild(mg);
    }
    dp.appendChild(h('div', { class: 'g' }, h('button', { type: 'button', class: 'btn sm warn', text: '帯を消す', onclick: function () { removeBar(b.id); renderShift(); undoToast('帯を消しました'); } }),
      h('button', { type: 'button', class: 'btn sm', text: '閉じる', onclick: function () { var id = A.sel; A.sel = null; renderShift(); var el = A.barEls[id]; if (el) el.focus({ preventScroll: true }); } })));
    return h('tr', { class: 'detail' }, h('th', { class: 'lc', text: '直す（キーボード・タッチでも）' }), h('td', { colspan: A.segs.length }, dp));
  }

  // ================================================================ ドラッグ（本物のマウス・ペン。指は押して選ぶ）
  var D = null, rafId = 0, lastEv = null;
  function laneRect() { var k = Object.keys(A.laneEls)[0]; return k ? A.laneEls[k].getBoundingClientRect() : null; }
  function slotAt(x, r) { r = r || laneRect(); return r ? Math.floor((x - r.left) / A.w) + A.t0 : A.t0; }
  function hitAt(x, y) {
    var e = document.elementFromPoint(x, y); if (!e) return {};
    var day = e.closest('.day'); if (day) return { day: Number(day.getAttribute('data-d')) };
    var bar = e.closest('.bar');
    var tr = e.closest('tr[data-pid]'); if (tr && $('gbody').contains(tr)) return { pid: tr.getAttribute('data-pid'), lane: !!e.closest('td.lane'), bar: bar ? bar.getAttribute('data-id') : null };
    return {};
  }
  document.addEventListener('pointerdown', function (e) {
    if (e.button !== 0 || !A.W || A.screen !== 'shift') return;
    var t = e.target;
    var chip = t.closest && t.closest('.chip');
    if (chip && can('edit')) { D = { kind: 'chip', task: chip.getAttribute('data-task'), x0: e.clientX, y0: e.clientY, el: chip, on: false }; e.preventDefault(); return; }
    if (!t.closest || !$('gbody').contains(t)) return;
    var grip = t.closest('.grip');
    if (grip) { D = { kind: 'place', pid: grip.getAttribute('data-pid'), x0: e.clientX, y0: e.clientY, el: grip, on: false }; e.preventDefault(); return; }
    var barE = t.closest('.bar');
    if (barE) {
      var f = findBar(barE.getAttribute('data-id')); if (!f) return;
      var p = staffOf(f.b.st), touch = e.pointerType === 'touch', rh = t.closest('.rh'), bk = t.closest('.bk');
      var kind = !canBar(f.b) ? 'click' : touch ? (rh ? 'resize' : bk ? 'brk' : 'click') : A.brush ? 'paint' : rh ? 'resize' : bk ? 'brk' : 'move';   // 端＝時間を変える・休憩の縞＝休憩だけを動かす（指でも）・ほか＝帯ごと動かす
      var r = laneRect(), s0 = slotAt(e.clientX, r);
      D = { kind: kind, id: f.b.id, d: f.d, b0: C.clone(f.b), side: rh ? rh.getAttribute('data-side') : '', x0: e.clientX, y0: e.clientY, el: barE, on: false, off: s0 - f.b.s, from: s0 };
      if (kind !== 'click') e.preventDefault();
      return;
    }
    var lane = t.closest('td.lane');
    if (lane && A.place && can('edit')) { e.preventDefault(); commitPlace(A.place, slotAt(e.clientX) - Math.floor(placeLen() / 2)); }
  });
  document.addEventListener('pointermove', function (e) {
    if (A.place && !D && A.screen === 'shift' && e.target.closest && e.target.closest('td.lane')) { A.placeS = clampPlace(slotAt(e.clientX) - Math.floor(placeLen() / 2)); drawGhost(); }
    if (!D) return;
    if (!D.on) { if (Math.abs(e.clientX - D.x0) + Math.abs(e.clientY - D.y0) < 5 || D.kind === 'click') return; D.on = true; startDrag(); }
    lastEv = { x: e.clientX, y: e.clientY };
    if (!rafId) rafId = requestAnimationFrame(frame);
  });
  document.addEventListener('pointerup', function (e) {
    if (!D) return;
    var d = D; D = null; if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    var t0 = performance.now();
    if (!d.on) {
      if (d.kind === 'chip') { A.brush = A.brush === d.task ? null : d.task; renderChips(); renderShift(); return; }
      if (d.kind === 'place') { A.place = A.place === d.pid ? null : d.pid; A.placeS = defaultPlaceS(A.place); A.sel = null; renderShift(); focusGhost(); return; }
      if (d.kind === 'paint') { var f0 = findBar(d.id); if (f0) { var a0 = Math.max(f0.b.s, Math.min(d.from, f0.b.e - 1)); commitResult(putBar(d.id, C.paint(f0.b, a0, Math.min(f0.b.e, a0 + 4), A.brush), undefined, '塗る'), t0, '', [f0.b.st]); } return; }
      var fo = findBar(d.id); if (fo && A.dept && barDeptOf(fo.b) !== A.dept) { goDeptBar(fo.b); return; }
      A.sel = A.sel === d.id ? null : d.id; renderShift(); var el = A.barEls[d.id]; if (el) el.focus({ preventScroll: true }); return;
    }
    if (!lastEv || lastEv.x !== e.clientX || lastEv.y !== e.clientY) { D = d; lastEv = { x: e.clientX, y: e.clientY }; frame(); D = null; }
    endDrag(d, { x: e.clientX, y: e.clientY }, t0);
  });
  document.addEventListener('pointercancel', function () { if (D) cancelDrag(); });
  /** 動かす・伸び縮みを始める: 元の所は薄く残す・置く先に同じ長さと色の影（15分の目）・動かすときは帯がつかんだ所のままマウスに付いてくる */
  function startDrag() {
    if (D.kind === 'paint') D.el.classList.add('painting');
    if (D.kind === 'move' || D.kind === 'resize' || D.kind === 'brk') {
      var r = laneRect(), br = D.el.getBoundingClientRect();
      D.lx0 = D.x0 - r.left;                                   // つかんだ所（行の中の位置）。画面や枠を送っても、行からの位置で測る
      D.sh = h('div', { class: 'bar shadow', 'aria-hidden': 'true' }); drawBar(D.sh, D.b0); D.el.parentNode.appendChild(D.sh);
      A.barEls[D.id] = D.sh;                                   // 動かしている間の印（契約との差など）は影に付ける
      D.el.classList.add('orig');
      if (D.kind === 'move') {
        D.fly = D.el.cloneNode(true); D.fly.className = 'bar fly' + (D.el.classList.contains('hasw') ? ' hasw' : ''); D.fly.removeAttribute('tabindex'); D.fly.removeAttribute('role'); D.fly.setAttribute('aria-hidden', 'true');
        D.fly.style.left = '0'; D.fly.style.top = '0'; D.fly.style.width = br.width + 'px';
        D.gx = D.x0 - br.left; D.gy = D.y0 - br.top;
        D.flyLb = D.fly.querySelector('.lb'); D.lbRest = D.flyLb ? D.flyLb.textContent.replace(/^\S+\s?/, '') : '';
        document.body.appendChild(D.fly);
      }
    }
    if (D.kind === 'chip') { var t = taskOf(D.task), dg = $('drag'); dg.textContent = t.name + 'を塗る'; dg.style.background = t.color; dg.hidden = false; }
    if (D.kind === 'place') { A.place = D.pid; A.sel = null; var ln = A.laneEls[D.pid]; if (ln && !$('ghost')) ln.appendChild(h('div', { class: 'ghost', id: 'ghost' })); $('grid').classList.add('place'); }
  }
  function frame() {
    rafId = 0; if (!D || !lastEv) return;
    var t0 = performance.now(), x = lastEv.x, y = lastEv.y;
    autoScroll(y);
    var r = laneRect(), s = slotAt(x, r), ds = D.lx0 === undefined ? 0 : Math.round((x - r.left - D.lx0) / A.w);
    var old = document.querySelector('.day.drop'); if (old) old.classList.remove('drop');
    if (D.kind === 'move') {
      var hit = hitAt(x, y), b = C.moveBar(D.b0, ds);
      if (b.s < A.t0) b = C.moveBar(b, A.t0 - b.s); if (b.e > A.t1) b = C.moveBar(b, A.t1 - b.e);
      var hp = hit.pid ? staffOf(hit.pid) : null;
      if (hp && !hp.masked && !hp.guest && !D.b0.g && canP(hp)) b.st = hit.pid; else if (D.nb) b.st = D.nb.st;   // 本部応援の帯は行を替えない・置けない人の行へは行かない
      D.nb = b; D.toDay = hit.day !== undefined && hit.day !== D.d ? hit.day : undefined;
      if (D.toDay !== undefined) { var ch = document.querySelector('.day[data-d="' + D.toDay + '"]'); if (ch) ch.classList.add('drop'); }
      var lr = laneOf(b.st);                                   // 測るのは書く前にまとめて（1コマに1回の割り付け）
      D.fly.style.transform = 'translate(' + (x - D.gx) + 'px,' + (y - D.gy) + 'px)';
      if (sameFrame('m' + b.s + '|' + b.st + '|' + D.toDay)) { placeTip(b, lr, x, y); return done(t0); }   // 同じコマの中の動き＝計算し直さない
      var ln = A.laneEls[b.st]; if (ln && D.sh.parentNode !== ln) ln.appendChild(D.sh);
      D.sh.style.left = ((b.s - A.t0) * A.w) + 'px';         // 動かすときは帯の形は同じ＝影は動かすだけ
      if (D.flyLb) D.flyLb.textContent = hm(b.s) + '–' + hm(b.e) + ' ' + D.lbRest;   // 付いてくる帯の字も、置く時刻に
      shadowText(b, D.toDay); placeTip(b, lr, x, y);
      preview(D.toDay !== undefined ? removeFrom(D.d, D.id) : replaceIn(D.d, D.id, b));
    } else if (D.kind === 'resize') {
      var b0 = D.b0, mn = Math.min(MIN_LEN, b0.e - b0.s), ns = D.side === 'l' ? Math.min(Math.max(A.t0, b0.s + ds), b0.e - mn) : b0.s, ne = D.side === 'r' ? Math.max(Math.min(A.t1, b0.e + ds), b0.s + mn) : b0.e;
      var lr2 = laneOf(b0.st);
      if (sameFrame('r' + ns + '|' + ne)) { placeTip(D.nb || b0, lr2, x, y); return done(t0); }
      var nb = C.setRange(b0, ns, ne, A.ctx.P); D.nb = nb; drawBar(D.sh, nb); shadowText(nb); placeTip(nb, lr2, x, y); preview(replaceIn(D.d, D.id, nb));
    } else if (D.kind === 'brk') {   // 休憩だけを帯の中で動かす（15分の目・帯の外へは出ない）
      var kb = C.moveBreak(D.b0, ds), lr3 = laneOf(D.b0.st);
      if (sameFrame('k' + kb.b)) { placeTip(D.nb || D.b0, lr3, x, y); return done(t0); }
      D.nb = kb; drawBar(D.sh, kb); shadowText(kb); placeTip(kb, lr3, x, y); preview(replaceIn(D.d, D.id, kb));
    } else if (D.kind === 'paint') {
      var a = Math.max(D.b0.s, Math.min(D.from, s)), z = Math.min(D.b0.e, Math.max(D.from, s) + 1);
      if (sameFrame('p' + a + '|' + z)) return done(t0);
      var pb = C.paint(D.b0, a, z, A.brush); D.nb = pb; drawBar(D.el, pb); D.el.appendChild(h('div', { class: 'paintsel', style: { left: ((a - D.b0.s) * A.w) + 'px', width: ((z - a) * A.w) + 'px' } })); preview(replaceIn(D.d, D.id, pb));
    } else if (D.kind === 'chip') {
      var dg = $('drag'); dg.style.transform = 'translate(' + (x + 12) + 'px,' + (y + 10) + 'px)';
      var hb = hitAt(x, y); var ps0 = document.querySelector('.paintsel'); if (ps0) ps0.parentNode.removeChild(ps0);
      D.target = null;
      if (hb.bar) { var f = findBar(hb.bar); if (f && f.d === A.day) { var a2 = Math.max(f.b.s, Math.min(s, f.b.e - 1)), z2 = Math.min(f.b.e, a2 + 4); D.target = { id: f.b.id, a: a2, z: z2 }; A.barEls[f.b.id].appendChild(h('div', { class: 'paintsel', style: { left: ((a2 - f.b.s) * A.w) + 'px', width: ((z2 - a2) * A.w) + 'px' } })); } }
    } else if (D.kind === 'place') {
      A.placeS = clampPlace(s - Math.floor(placeLen() / 2));
      if (sameFrame('g' + A.placeS)) return done(t0);
      drawGhost();
      var gb = ghostBar(); preview(gb ? replaceIn(A.day, null, gb) : dayBars(A.day));
    }
    done(t0);
  }
  /** 長さの字: 31 コマ → 7時間45分 */
  function lenText(n) { var hh = Math.floor(n / 4), mm = (n % 4) * 15; return (hh ? hh + '時間' : '') + (mm ? mm + '分' : ''); }
  function sameFrame(k) { if (D.fk === k) return true; D.fk = k; return false; }
  /** 行の位置と、表の見出しの下の端（測る物はここだけ・書く前に呼ぶ） */
  function laneOf(pid) { var ln = A.laneEls[pid], q = ln ? ln.getBoundingClientRect() : null; return q ? { left: q.left, top: q.top, hd: headBottom() } : null; }
  /** 上に残る見出しの下の端（見出しの箱は枠と一緒に流れるので、残っている最後の行のますで測る） */
  function headBottom() { var rs = $('ghead').rows; return rs.length ? rs[rs.length - 1].cells[0].getBoundingClientRect().bottom : 0; }
  /** 影の印と時刻の札の字（曜日の札の上では影を消して、行き先の曜日を出す） */
  function shadowText(b, toDay) {
    var sh = D.sh, tip = $('dtip'), txt, bad = false, out = false;
    if (toDay !== undefined) { sh.hidden = true; txt = C.DAYS[toDay] + '曜へ（同じ人・同じ時刻 ' + hm(D.b0.s) + '〜' + hm(D.b0.e) + '）'; }
    else if (D.kind === 'brk') { sh.hidden = false; txt = '休憩 ' + hm(b.b) + '〜' + hm(b.b + b.bl) + (b.b === D.b0.b ? '（元の時刻）' : ''); }
    else {
      sh.hidden = false; bad = overlaps(dayBars(A.day), b, D.id);
      var p = staffOf(b.st), av = p && C.availOf(p, A.day);
      out = !bad && !!p && (!av || b.s < av[0] || b.e > av[1]);   // 入れない時間にかかる＝置けるが、色と字で知らせる
      txt = (b.st !== D.b0.st && p ? p.name + 'さん　' : '') + hm(b.s) + '〜' + hm(b.e) + (D.kind === 'resize' ? '（' + lenText(b.e - b.s) + '）' : '') + (bad ? '　重なるので置けません' : out ? '　入れない時間にかかります' : '');
    }
    sh.classList.toggle('bad', bad); tip.classList.toggle('bad', bad); sh.classList.toggle('out', out); tip.classList.toggle('out', out);
    if (tip.textContent !== txt) tip.textContent = txt;
    tip.hidden = false;
  }
  /** 時刻の札を影の上に（見出しにかかるなら下に）。位置は計算で出す（札の大きさを測らない）。右半分では影の右の端にそろえる */
  function placeTip(b, lr, x, y) {
    var tip = $('dtip'), tf;
    if (!lr || D.toDay !== undefined) tf = 'translate(' + Math.round(x + 14) + 'px,' + Math.round(y - 30) + 'px)';
    else {
      var l = lr.left + (b.s - A.t0) * A.w, rgt = lr.left + (b.e - A.t0) * A.w, top = lr.top + 6, bot = lr.top + 40;
      var ty = top - 26 < lr.hd ? bot + 4 : top - 26, right = l > window.innerWidth / 2;
      tf = 'translate(' + Math.round(right ? Math.min(rgt, window.innerWidth - 8) : Math.max(4, l)) + 'px,' + Math.round(ty) + 'px)' + (right ? ' translateX(-100%)' : '');
    }
    if (D.tipTf !== tf) { tip.style.transform = tf; D.tipTf = tf; }
  }
  /** 動かしている間の物（影・付いてくる帯・時刻の札・塗る所）を片づける */
  function clearDrag(d) {
    $('drag').hidden = true; $('dtip').hidden = true;
    if (d.fly && d.fly.parentNode) d.fly.parentNode.removeChild(d.fly);
    if (d.sh && d.sh.parentNode) d.sh.parentNode.removeChild(d.sh);
    if (d.el) d.el.classList.remove('orig', 'painting');
    if (d.sh && A.barEls[d.id] === d.sh) A.barEls[d.id] = d.el;
    var dr = document.querySelector('.day.drop'); if (dr) dr.classList.remove('drop');
    var ps = document.querySelector('.paintsel'); if (ps) ps.parentNode.removeChild(ps);
  }
  /** Esc・つかみが切れた: 動かす前に戻す（何も変えない） */
  function cancelDrag() {
    var d = D; D = null; if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (!d) return;
    clearDrag(d);
    if (d.kind === 'place') A.place = null;
    if (d.on) renderShift();
  }
  function done(t0) { var ms = performance.now() - t0; PERF.frames.push(Math.round(ms * 100) / 100); if (PERF.frames.length > 3000) PERF.frames.shift(); }
  function replaceIn(d, id, nb) { var out = dayBars(d).filter(function (o) { return o.id !== id; }); if (nb) out.push(nb); return out; }
  function removeFrom(d, id) { return dayBars(d).filter(function (o) { return o.id !== id; }); }
  function preview(bars) { refreshCalc({ d: A.day, bars: bars }); }
  function autoScroll(y) { var wr = $('gridwrap'), r = wr.getBoundingClientRect(), top = Math.max(r.top + 80, headBottom() + 16); if (y < top && y > r.top - 400 && wr.scrollTop > 0) wr.scrollTop -= 8; else if (y > r.bottom - 24 && y < r.bottom + 200) wr.scrollTop += 8; }
  function endDrag(d, pt, t0) {
    clearDrag(d);
    if (d.kind === 'move' && d.nb) {
      // 曜日の札へ＝同じ人・同じ時刻のまま、その日へ（途中で通った行の人には替えない）
      if (d.toDay !== undefined) { var nb = C.clone(d.b0); var r = putBar(d.id, nb, d.toDay, '日を替える'); commitResult(r, t0, r ? '' : C.DAYS[d.toDay] + '曜へ動かしました', [d.b0.st, d.nb.st]); return; }
      commitResult(putBar(d.id, d.nb, undefined, '動かす'), t0, '', [d.b0.st, d.nb.st]); return;
    }
    if ((d.kind === 'resize' || d.kind === 'paint') && d.nb) { commitResult(putBar(d.id, d.nb, undefined, d.kind === 'resize' ? '時間を変える' : '塗る'), t0, '', [d.b0.st]); return; }
    if (d.kind === 'brk' && d.nb) { if (d.nb.b === d.b0.b) { renderShift(); return; } commitResult(putBar(d.id, d.nb, undefined, '休憩を動かす'), t0, '', [d.b0.st]); return; }
    if (d.kind === 'chip') { if (d.target) { var f = findBar(d.target.id); commitResult(putBar(d.target.id, C.paint(f.b, d.target.a, d.target.z, d.task), undefined, '塗る'), t0, '', [f.b.st]); } else renderShift(); return; }
    if (d.kind === 'place') { var hit = hitAt(pt.x, pt.y); if (hit.pid) commitPlace(d.pid, A.placeS, t0); else { A.place = null; renderShift(); } return; }
    renderShift();
  }
  /** 置いた・動かした後は、かかわる人の行だけ描き直す（全部を作り直さない）。直す欄が開いているときは全部 */
  function patchLanes(pids) {
    var bars = dayBars(A.day), seen = {};
    pids.forEach(function (pid) {
      var lane = A.laneEls[pid]; if (!lane || seen[pid]) return; seen[pid] = true;
      Array.prototype.slice.call(lane.querySelectorAll('.bar,.ghost')).forEach(function (n) { n.parentNode.removeChild(n); });
      bars.forEach(function (b) { if (b.st === pid) lane.appendChild(barEl(b)); });
    });
    $('grid').classList.toggle('place', !!A.place); $('grid').classList.toggle('brush', !!A.brush);
    renderBand(); refreshCalc();
  }
  function commitResult(r, t0, okMsg, pids) {
    var ok = pids && !A.sel && !A.place && pids.every(function (p) { return A.laneEls[p]; }) && !$('detail');
    if (ok) patchLanes(pids); else renderShift();
    var ms = performance.now() - t0; PERF.drops.push(Math.round(ms * 10) / 10);
    if (r) toast(r + '（元のままです）'); else if (okMsg) undoToast(okMsg);
  }
  // 置く（つかんで離す・押して選んでから置き先を押す・キーボード）
  function placeLen() { var p = staffOf(A.place || (D && D.pid)); return p ? C.lenForWork(C.contractOf(p, A.ctx.P).daySlots, A.ctx.P) : 0; }
  function clampPlace(s) { return Math.max(A.t0, Math.min(s, A.t1 - placeLen())); }
  function defaultPlaceS(pid) { var p = pid && staffOf(pid); var av = p && C.availOf(p, A.day); return av ? Math.max(av[0], A.ctx.store.open) : A.ctx.store.open; }
  function ghostBar() { return A.place ? contractBar(A.place, A.placeS, 'ghost') : null; }
  function drawGhost() {
    var g = $('ghost'), b = ghostBar(); if (!g || !b) return;
    g.style.left = ((b.s - A.t0) * A.w) + 'px'; g.style.width = ((b.e - b.s) * A.w - 1) + 'px';
    var bad = overlaps(dayBars(A.day), b, null);
    g.classList.toggle('bad', bad);
    g.textContent = hm(b.s) + '–' + hm(b.e) + '（実働 ' + H(C.workOf(b)) + 'h）' + (bad ? ' 重なる' : '');
  }
  function focusGhost() { if (!A.place) return; A.placeS = clampPlace(A.placeS); drawGhost(); var g = $('ghost'); if (g) g.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  function commitPlace(pid, s, t0) {
    if (!canP(staffOf(pid))) return;
    t0 = t0 || performance.now();
    A.placeS = s;
    var r = placeFor(pid, clampPlace(s), A.day);
    A.place = null;
    commitResult(r, t0, '', [pid]);
  }
  function renderModeHint() {
    var m = $('modeHint');
    if (A.place) { var p = staffOf(A.place); m.hidden = false; m.textContent = (p ? p.name : '') + 'を契約の長さで置きます: 行の時刻を押す（キーボードは ← → で動かして Enter・Esc でやめる）'; }
    else if (A.brush) { var t = taskOf(A.brush); m.hidden = false; m.textContent = (t ? t.name : '') + 'で塗ります: 帯をなぞる（押すだけ＝そこから1時間）・もう一度札を押すとやめる'; }
    else m.hidden = true;
  }
  function renderChips() {
    var box = $('chips'); clear(box);
    if (!A.ctx) return;
    viewTasks().forEach(function (t) { box.appendChild(h('button', { type: 'button', class: 'chip', 'data-task': t.id, style: { background: t.color }, 'aria-pressed': String(A.brush === t.id), title: '帯へ持っていって離す＝そこから1時間を塗る。押す＝なぞって塗る' }, t.name, h('span', { class: 'k', text: t.kind === 'reg' ? 'レジ' : t.kind === 'att' ? '見守り' : '' }))); });
    renderModeHint();
  }
  $('chips').addEventListener('keydown', function (e) { var c = e.target.closest('.chip'); if (c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); var id = c.getAttribute('data-task'); A.brush = A.brush === id ? null : id; renderChips(); renderShift(); var c2 = document.querySelector('.chip[data-task="' + id + '"]'); if (c2) c2.focus(); } });

  // ---- キーボード（帯: Enter＝直す欄・← →＝15分（Shift で1時間）・Alt+↑↓＝人・PageUp/Down＝日・Delete＝消す／置く: Enter＝選ぶ → ← → → Enter）
  document.addEventListener('keydown', function (e) {
    if (A.screen !== 'shift' || !A.W || $('gd').open) return;
    var tag = (e.target.tagName || '').toLowerCase();
    if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'y') && tag !== 'input' && tag !== 'select') { e.preventDefault(); if (e.key === 'z') undoRedo(A.undo, A.redo); else undoRedo(A.redo, A.undo); return; }
    if (e.key === 'Escape' && D) { e.preventDefault(); cancelDrag(); return; }
    if (e.key === 'Escape') { if (A.place || A.brush || A.sel) { A.place = null; A.brush = null; A.sel = null; renderChips(); renderShift(); } return; }
    var onGrip = e.target.classList && e.target.classList.contains('grip');
    if (A.place && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || (e.key === 'Enter' && (!onGrip || e.target.getAttribute('data-pid') === A.place)))) {
      e.preventDefault();
      if (e.key === 'Enter') { var pid0 = A.place; commitPlace(pid0, A.placeS); var nb0 = lastBarOf(pid0); if (nb0) refocus(nb0.id); return; }
      A.placeS = clampPlace(A.placeS + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 4 : 1)); drawGhost(); preview(replaceIn(A.day, null, ghostBar())); return;
    }
    if (onGrip && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); var pid = e.target.getAttribute('data-pid'); A.place = A.place === pid ? null : pid; A.placeS = defaultPlaceS(pid); A.sel = null; renderShift(); focusGhost(); var g2 = document.querySelector('.grip[data-pid="' + pid + '"]'); if (g2) g2.focus({ preventScroll: true }); return; }
    var be = e.target.closest && e.target.closest('.bar'); if (!be) return;
    var id = be.getAttribute('data-id'), f = findBar(id); if (!f) return;
    var r = null;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (A.dept && barDeptOf(f.b) !== A.dept) { goDeptBar(f.b); return; } A.sel = A.sel === id ? null : id; renderShift(); refocus(id); return; }
    if (!canBar(f.b)) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); r = putBar(id, C.moveBar(f.b, (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 4 : 1)), undefined, '動かす'); }
    else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault(); var ps = people().filter(function (q) { return canP(q) && !q.guest; }), k = ps.map(function (q) { return q.id; }).indexOf(f.b.st) + (e.key === 'ArrowUp' ? -1 : 1);
      if (k < 0 || k >= ps.length) return; var nb = C.clone(f.b); nb.st = ps[k].id; r = putBar(id, nb, undefined, '人を替える');
    }
    else if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); var d2 = f.d + (e.key === 'PageUp' ? -1 : 1); if (d2 < 0 || d2 > 6) return; r = putBar(id, f.b, d2, '日を替える'); if (!r) A.day = d2; }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeBar(id); renderShift(); undoToast('帯を消しました'); return; }
    else return;
    if (r) toast(r + '（元のままです）');
    renderShift(); refocus(id);
  });
  function lastBarOf(pid) { var l = null; dayBars(A.day).forEach(function (b) { if (b.st === pid && b.fix) l = b; }); return l; }
  function refocus(id) { var el = A.barEls[id]; if (el) el.focus({ preventScroll: false }); }

  // ================================================================ 自動保存（手が止まって 0.7 秒・曜日ごとの版・送り番号）
  /** まだ終わっていない保存（self＝いま終わった物の名前）。あれば右上の字を返す */
  function saveLeft(self) {
    var n = function (o) { return Object.keys(o || {}).length; };
    if ((A.saving && self !== 'day') || (A.psaving && self !== 'plan') || (A.wsaving && self !== 'wish') || (A.ysaving && self !== 'days') || (A.hcSaving && self !== 'cls') || (self === 'help' ? A.hfN > 1 : A.hfBusy)
      || Object.keys(A.msaving).some(function (k) { return A.msaving[k] && self !== 'm-' + k; })) return '保存中…';
    return Object.keys(A.dirty).some(function (d) { return !A.conflict[d]; }) || n(A.pq) || n(A.wq) || n(A.yq) || n(A.mdirty) || A.hcDirty ? '保存を待っています…' : '';
  }
  /** 右上の保存の表示。「✓ 自動保存」は、ほかの保存も全部終わっているときだけ出す（0.6.2。月の表の保存の途中に、先に「済み」と出ていた） */
  function setSave(kind, text, self) { var s = $('save'), left = kind === 'ok' ? saveLeft(self) : ''; if (left) { kind = 'busy'; text = left; } clear(s); s.className = 'savest ' + (kind || ''); s.title = text || ''; if (kind === 'busy') s.appendChild(h('span', { class: 'spin' })); s.appendChild(document.createTextNode(text || '')); }
  function scheduleSave() { clearTimeout(A.saveTimer); setSave('busy', '保存を待っています…'); A.saveTimer = setTimeout(flush, SAVE_WAIT); }
  async function flush(opt) {
    clearTimeout(A.saveTimer); A.saveTimer = 0;
    if (A.saving || !A.W) return;
    if (D && D.on && !(opt && opt.keepalive)) { A.saveTimer = setTimeout(flush, 300); return; }   // ドラッグ中は窓口に行かない（離してから送る）
    var ds = Object.keys(A.dirty).map(Number).filter(function (d) { return !A.conflict[d]; });
    if (!ds.length) { if (!Object.keys(A.dirty).length && !Object.keys(A.mdirty).length && !A.saving) { var s0 = $('save'); if (/待って|保存中/.test(s0.textContent)) setSave('ok', '✓ 自動保存 ' + nowHm(), 'day'); } return; }
    var W = A.W, code = A.code, week = A.week;   // 送る時の店と週を、ここで決める（送っている間に週を替えても正しい行へ）
    var body = { store: code, week: week, opId: rid('s'), days: ds.map(function (d) { return { d: d, ver: W.ver[d], bars: W.days[d] }; }) };
    ds.forEach(function (d) { delete A.dirty[d]; });
    A.saving = true; setSave('busy', '保存中…');
    var t0 = performance.now(), again = false;
    try {
      var r = await callGAS('saveDays', body, opt);
      r.saved.forEach(function (d) { W.ver[d] = r.ver[d]; });
      (r.conflicts || []).forEach(function (c) { if (A.W === W) A.conflict[c.d] = c; else { W.days[c.d] = c.bars; W.ver[c.d] = c.ver; } });
      if ((r.conflicts || []).length) renderNotice();
      setSave('ok', '✓ 自動保存 ' + nowHm(), 'day');
      mark('保存', performance.now() - t0);
    } catch (e) {
      ds.forEach(function (d) { if (A.W === W) A.dirty[d] = true; });
      setSave('ng', '⚠ 保存できませんでした（' + e.message + '）');
      if (retryable(e)) { clearTimeout(A.retryTimer); A.retryTimer = setTimeout(function () { flush(); }, 5000); }
      else if (e.code === 'INPUT') { toast('保存できない形でした: ' + e.message + '（元に戻すで戻せます）'); ds.forEach(function (d) { delete A.dirty[d]; }); }
    } finally {
      A.saving = false;
      again = Object.keys(A.dirty).some(function (d) { return !A.conflict[d]; });
    }
    if (again) scheduleSave();
  }
  function nowHm() { var d = new Date(); return d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2); }
  /**
   * 送っている途中の保存が終わり、残りの直しも送り終わるまで待つ（0.6.1）。保存の前の版を下敷きにする操作（提案・時刻合わせ・戻す・取り込み）とログアウトの前に使う。
   * flush* は、送っている途中だとすぐ戻る＝待ったことにならない（本番の保存は数秒かかる）。送れなければ false
   */
  async function settle() {
    var busy = function () { return A.saving || A.psaving || A.wsaving || A.ysaving; };
    var left = function () { return Object.keys(A.dirty).some(function (d) { return !A.conflict[d]; }) || [A.pq, A.wq, A.yq || {}].some(function (q) { return Object.keys(q).length > 0; }); };
    for (var i = 0; i < 3; i++) {   // 待っている間に押した直しも送る
      while (busy()) await new Promise(function (r) { setTimeout(r, 60); });
      if (!left()) return true;
      await flush(); await flushPlan(); await flushWish(); await flushDays();
    }
    while (busy()) await new Promise(function (r) { setTimeout(r, 60); });
    return !left();
  }
  async function flushAll() { await flush(); await flushMasters(); await flushPlan(); await flushWish(); await flushDays(); await flushHqCls(); }
  window.addEventListener('pagehide', function () { if (Object.keys(A.dirty).length) flush({ keepalive: true }); if (Object.keys(A.pq).length) flushPlan({ keepalive: true }); if (Object.keys(A.wq).length) flushWish({ keepalive: true }); if (Object.keys(A.yq || {}).length) flushDays({ keepalive: true }); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') { flush({ keepalive: true }); flushMasters(); flushPlan({ keepalive: true }); flushWish({ keepalive: true }); } });
  window.addEventListener('beforeunload', function (e) { if (Object.keys(A.dirty).length || A.saving || Object.keys(A.mdirty).length || Object.keys(A.pq).length || A.psaving || Object.keys(A.wq).length || A.wsaving || Object.keys(A.yq || {}).length || A.ysaving || A.mprop) { e.preventDefault(); e.returnValue = ''; } });
  // ほかの人が先に直した日（上書きしないで選ばせる）
  function showNotice(msg, acts) { var n = $('notice'); clear(n); n.removeAttribute('data-k'); n.appendChild(h('div', { text: msg })); if (acts) n.appendChild(h('div', { class: 'row' }, acts.map(function (a) { return h('button', { type: 'button', class: 'btn sm' + (a.pri ? ' pri' : ''), text: a.label, onclick: a.fn }); }))); n.hidden = false; }
  function renderNotice() {
    var ds = Object.keys(A.conflict).map(Number);
    if (!ds.length) { if ($('notice').getAttribute('data-k') === 'conflict') $('notice').hidden = true; return; }
    var d = ds[0], c = A.conflict[d];
    showNotice(C.DAYS[d] + '曜は、ほかの人が先に直しました（いまはどちらも消していません）。どちらにしますか。', [
      { label: 'ほかの人の直しにする', pri: true, fn: function () { A.W.days[d] = c.bars; A.W.ver[d] = c.ver; delete A.conflict[d]; delete A.dirty[d]; A.undo = []; A.redo = []; renderShift(); toast(C.DAYS[d] + '曜を、ほかの人の直しにしました'); } },
      { label: '自分の直しで上書きする', fn: function () { A.W.ver[d] = c.ver; delete A.conflict[d]; A.dirty[d] = true; scheduleSave(); renderShift(); } }
    ]);
    $('notice').setAttribute('data-k', 'conflict');
  }

  // ================================================================ 2〜4 マスター（打つと自動で保存・版つき）
  var MNAME = { org: '部門と役目', store: '店', tasks: '作業', staff: '人', rules: '必要な人数', params: '決まり', wages: '時給', pat: '仕事の型', duty: 'ポジション' };
  function master(kind) { return A.S.masters[kind]; }
  function editMaster(kind, data, errEl) {
    var m = A.S.masters[kind], ref = { tasks: master('tasks').data, depts: A.ctx.org.depts.map(function (d) { return d.id; }), marks: A.ctx.org.marks.map(function (x) { return x.id; }) };
    if (kind === 'tasks' || kind === 'staff') ref.prevIds = (m.saved || m.data || []).map(function (x) { return x.id; });
    var ck = C.checkMaster(kind, data, ref);
    if (!ck.ok) { $(errEl).textContent = '⚠ ' + ck.msg + '（直すと保存します）'; return false; }
    $(errEl).textContent = '';
    if (!m.saved) m.saved = C.clone(m.data);
    m.data = ck.data;
    A.mdirty[kind] = errEl;
    rebuildCtx(); buildIndex();
    clearTimeout(A.mtimer[kind]); setSave('busy', '保存を待っています…');
    A.mtimer[kind] = setTimeout(function () { A.mtimer[kind] = 0; saveMaster(kind); }, SAVE_WAIT);
    return true;
  }
  async function saveMaster(kind) {
    clearTimeout(A.mtimer[kind]); A.mtimer[kind] = 0;
    if (A.msaving[kind] || !A.mdirty[kind]) return;
    var m = A.S.masters[kind], errEl = A.mdirty[kind], code = A.code;
    delete A.mdirty[kind]; A.msaving[kind] = true; setSave('busy', '保存中…');
    var t0 = performance.now();
    try {
      var r = await callGAS('saveMaster', { store: code, kind: kind, ver: m.ver, data: m.data, opId: rid('m') });
      if (A.code !== code) return;
      if (r.conflict) {
        var box = $(errEl); clear(box);
        box.appendChild(document.createTextNode('ほかの人が先に「' + MNAME[kind] + '」を直しました。'));
        box.appendChild(h('button', { type: 'button', class: 'btn sm', text: 'ほかの人の直しにする', onclick: function () { m.data = r.data; m.ver = r.ver; delete m.saved; clear(box); rebuildCtx(); showScreen(A.screen, { noPush: true, keepScroll: true }); } }));
        box.appendChild(h('button', { type: 'button', class: 'btn sm', text: '自分の直しで上書きする', onclick: function () { m.ver = r.ver; clear(box); A.mdirty[kind] = errEl; saveMaster(kind); } }));
        setSave('ng', '⚠ 食い違い（表の下の知らせ）');
        return;
      }
      m.ver = r.ver; delete m.saved; if (kind === 'wages' || kind === 'staff' || kind === 'org') A.pl = {};   // 1時間の人件費が変わる
      setSave('ok', '✓ 自動保存 ' + nowHm(), 'm-' + kind);
      mark('マスターの保存', performance.now() - t0);
    } catch (e) {
      A.mdirty[kind] = errEl; $(errEl).textContent = '⚠ 保存できませんでした: ' + e.message;
      setSave('ng', '⚠ 保存できませんでした');
      if (retryable(e)) A.mtimer[kind] = setTimeout(function () { A.mtimer[kind] = 0; saveMaster(kind); }, 5000);
    } finally { A.msaving[kind] = false; }
    if (A.mdirty[kind] && !A.mtimer[kind]) A.mtimer[kind] = setTimeout(function () { A.mtimer[kind] = 0; saveMaster(kind); }, SAVE_WAIT);
  }
  async function flushMasters() { var ks = Object.keys(A.mdirty); for (var i = 0; i < ks.length; i++) await saveMaster(ks[i]); }
  function ro() { return !can('edit'); }
  /** ほかの部門の行は押せなくする（窓口も断る）。部門を選んでいれば、その部門の行だけ見せる */
  function lockRows(tb, all) {
    tb.querySelectorAll('tr[data-dept]').forEach(function (tr) {
      var dp = tr.getAttribute('data-dept'); if (!dp) return;
      if (!all && A.dept && dp !== A.dept) { tr.hidden = true; return; }
      if (!myDept(dp)) { tr.classList.add('lockrow'); tr.title = deptName(dp) + '（直すのは店長か、その部門のチーフ）'; tr.querySelectorAll('input,select,button').forEach(function (x) { x.disabled = true; }); }
    });
  }
  function newDept() { return A.dept && myDept(A.dept) ? A.dept : A.S.depts && A.S.depts.length ? A.S.depts[0] : 'reg'; }
  function deptSel(x, dis, on) {
    var s = h('select', { 'aria-label': '部門', disabled: dis, onchange: function () { x.dept = this.value; if (on) on(); } });
    deptList().forEach(function (d) { if (myDept(d.id) || d.id === (x.dept || 'reg')) s.appendChild(h('option', { value: d.id, text: d.name, selected: d.id === (x.dept || 'reg') })); });
    return s;
  }
  function nosIn(t, dis, on) {
    if (t.kind !== 'reg' || t.isNew) return h('span', { class: 'note', text: '' });
    return txt((t.nos || []).join(','), function (v, el) {
      var a = v.normalize('NFKC').split(/[,、\s]+/).filter(function (x) { return x; }).map(Number);
      if (a.some(function (n) { return !(n >= 1 && n <= 99 && Math.round(n) === n); }) || a.length > 20) { el.classList.add('bad'); $('taskErr').textContent = '⚠ 台の番号は 1〜99 を「1,2,3」の形で（空ける＝1〜台の数）'; return; }
      el.classList.remove('bad'); a = a.filter(function (n, i) { return a.indexOf(n) === i; });
      if (a.length) t.nos = a; else delete t.nos; on();
    }, { cls: 'nos', label: 'レジの台の番号', ph: '1〜' + A.ctx.store.reg, max: 60, disabled: dis });
  }
  /** ほかにも出る部門（事務所・レジ・ほかの生鮮など。いくつでも）。できる作業で決まる部門は、ここで選ばなくても出られる */
  function alsoCk(p, dis, on) {
    var box = h('div', { class: 'cks also' });
    deptList().forEach(function (d) {
      if (d.id === deptOfP(p)) return;
      var byJob = (p.jobs || []).some(function (j) { return A.td[j] === d.id; });
      box.appendChild(h('label', { title: byJob ? d.name + 'の作業ができる＝出られる' : '' }, d.name, h('input', { type: 'checkbox', checked: byJob || (p.also || []).indexOf(d.id) >= 0, disabled: dis || byJob, 'aria-label': d.name + 'にも出る', onchange: function () { var l = (p.also || []).filter(function (x) { return x !== d.id; }); if (this.checked) l.push(d.id); p.also = l; on(); } })));
    });
    return box;
  }
  function marksCk(p, dis, on) {
    var box = h('div', { class: 'cks' });
    A.ctx.org.marks.forEach(function (m) { if (m.off) return; box.appendChild(h('label', null, m.name, h('input', { type: 'checkbox', checked: (p.marks || []).indexOf(m.id) >= 0, disabled: dis, 'aria-label': m.name + 'ができる', onchange: function () { var l = (p.marks || []).filter(function (x) { return x !== m.id; }); if (this.checked) l.push(m.id); p.marks = l; on(); } }))); });
    return box;
  }

  function txt(v, on, o) { o = o || {}; return h('input', { type: 'text', value: v === null || v === undefined ? '' : String(v), class: o.cls || '', maxlength: String(o.max || 30), 'aria-label': o.label, disabled: ro() || o.disabled, placeholder: o.ph || '', onchange: function () { on(this.value, this); } }); }
  function numIn(v, on, o) { o = o || {}; return h('input', { type: 'text', inputmode: 'decimal', class: 'num', value: v === null || v === undefined ? '' : String(v), maxlength: '8', 'aria-label': o.label, disabled: ro() || o.disabled, placeholder: o.ph || '', onchange: function () { var s = this.value.normalize('NFKC').trim(); var n = s === '' ? null : Number(s); if (n !== null && !isFinite(n)) { this.classList.add('bad'); return; } this.classList.remove('bad'); on(n, this); } }); }
  function rangeTxt(a) { return a ? hm(a[0]) + '-' + hm(a[1]) : ''; }
  function headRow(names) { return h('thead', null, h('tr', null, names.map(function (x, k) { return h('th', { class: k ? null : 'stick', scope: 'col', text: x }); }))); }
  // ---- 2 必要な人数
  /** POS の数の日付: 束（毎週日曜に更新・PO 2026-12-16）から入れた数は「毎週日曜に更新（〇/〇まで）」＝束の最後の日。束でない数は入れた日 */
  function posWhen(pos) {
    var md = function (s) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? Number(m[2]) + '月' + Number(m[3]) + '日' : ''; };
    if (!pos) return '';
    var m2 = pos.data && /^\d{4}-(\d{2})-(\d{2})/.exec(String(pos.data.to || ''));
    if (m2) return '毎週日曜に更新（' + Number(m2[1]) + '/' + Number(m2[2]) + 'まで）';
    if (md(pos.at)) return md(pos.at) + 'に入れた分';
    return A.ctx.store && A.S.store.demo ? '見本の数' : '';
  }
  /** レジの必要な人数の図（読むだけ）: 曜日×15分・自動（POS）＋下の表で足した分（枠の印）。直すのは下の表 */
  function drawNeedFig(rules) {
    var box = $('needFig'); clear(box);
    syncNeed();
    var ts = A.ctx.tasks, reg = C.regTask(ts.filter(function (t) { return !t.off; })), pos = A.S.pos, st = A.ctx.store;
    var when = posWhen(pos);
    // 週（シフトを作るの週と同じ）: 予測は週ごとに違うので、図は選んだ週の日付で出す
    var wkNav = h('div', { class: 'week nfwk', role: 'group', 'aria-label': '週' },
      h('button', { type: 'button', class: 'ib', 'aria-label': '前の週', text: '◀', onclick: function () { goWeek(-1).then(function () { drawNeedFig(master('rules').data); }); } }),
      h('span', { class: 'wl', text: C.dayLabel(A.week, 0).replace(/（.）$/, '') + '〜' + C.dayLabel(A.week, 6).replace(/（.）$/, '') + 'の週' }),
      h('button', { type: 'button', class: 'ib', 'aria-label': '次の週', text: '▶', onclick: function () { goWeek(1).then(function () { drawNeedFig(master('rules').data); }); } }));
    box.appendChild(h('div', { class: 'nfh' }, h('h3', { class: 'sh3', text: 'レジの必要な人数' }), wkNav, h('span', { class: 'auto', text: A.S.fc ? '自動（POS の見込み）' : '自動（POS）' }), when ? h('span', { class: 'posup', id: 'posUp', text: when }) : null, info('数＝その15分にレジに立つ人数（開ける台）・濃いほど多い。枠の印＝下の表で足した分。この図は読むだけ（直すのは下の表）。', 'レジの必要な人数の図')));
    if (!reg) { box.appendChild(h('p', { class: 'empty', text: '「人と作業」で種類が「レジ」の作業を使うと、ここにレジの人数が出ます。' })); return; }
    if (!pos) box.appendChild(h('p', { class: 'empty', text: 'POS の客の数がまだ入っていません。いまは下の表で足した分だけが出ます。' }));
    var base = { store: st, tasks: ts, rules: [], pos: A.ctx.pos, P: A.ctx.P };
    var auto = C.needWeek(base), tot = C.needWeek({ store: st, tasks: ts, rules: rules, pos: A.ctx.pos, P: A.ctx.P });
    var n = st.close - st.open, mx = 1;
    tot.forEach(function (dd) { dd.by[reg.id].forEach(function (v) { if (v > mx) mx = v; }); });
    var cols = h('colgroup', null, h('col', { style: { width: '104px' } })); for (var i = 0; i < n; i++) cols.appendChild(h('col'));
    var hr = h('tr', null, h('th', { class: 'stick', scope: 'col', text: '日' }));
    for (var t = st.open; t < st.close; t++) hr.appendChild(h('th', { scope: 'col', class: t % 4 ? 'part' : 'hr', text: t % 4 ? '' : (t / 4) + '時' }));
    var tb = h('tbody'), added = 0;
    for (var d = 0; d < 7; d++) {   // 1コマは字と色の段（v0〜v8）だけ。説明の字は指を置いたときに作る（322コマでも軽く）
      var tr = h('tr', null, h('th', { class: 'stick', scope: 'row' }, C.dayLabel(A.week, d), A.wp.days[d].ev ? h('span', { class: 'evb', text: '催', 'aria-label': '催事の日' }) : null));
      var a = auto[d].by[reg.id], b = tot[d].by[reg.id];
      for (var k = 0; k < n; k++) {
        var v = b[k], td = document.createElement('td');
        td.className = 'v' + (v ? Math.max(1, Math.round(8 * v / mx)) : 0) + (v > a[k] ? ' add' : '');
        if (v > a[k]) added++;
        if (v) td.textContent = v;
        tr.appendChild(td);
      }
      tb.appendChild(tr);
    }
    var tbl = h('table', { class: 'nft', 'aria-label': 'レジの必要な人数（日×15分・読むだけ）', style: { width: 'min(100%, ' + (104 + n * 30) + 'px)', minWidth: (104 + n * 14) + 'px' } }, cols, h('thead', null, hr), tb);
    tbl.addEventListener('mouseover', function (e) {
      var td = e.target; if (td.tagName !== 'TD' || td.title) return;
      var d = td.parentNode.sectionRowIndex, k = td.cellIndex - 1, v = tot[d].by[reg.id][k], ad = v - auto[d].by[reg.id][k];
      td.title = C.dayLabel(A.week, d) + ' ' + hm(st.open + k) + ' レジ ' + v + '人' + (ad > 0 ? '（自動 ' + (v - ad) + '＋足した ' + ad + '）' : '（自動）');
    });
    box.appendChild(h('div', { class: 'nfw' }, tbl));
    box.appendChild(h('p', { class: 'nfl' }, h('span', { class: 'addk' }), '足した分 ' + (added ? added + 'コマ' : 'なし')));
    if (pos) box.appendChild(fcTable());
  }
  /**
   * この週のレジの客の見込み（日ごと・0.3.0）: 1日の客（直近8週の同じ曜日との差）・出どころ・催事の日。
   * 催事の日は店長・本部が押して替える（暦の催事をやめる・暦に無い催事を足す）。チーフ・閲覧は見るだけ
   */
  function fcTable() {
    var base = A.S.pos.data, tb = h('tbody'), canEv = !!A.S.canEv;
    var sum = function (a) { var s0 = 0; (a || []).forEach(function (v) { s0 += v; }); return s0; };
    A.wp.days.forEach(function (wd, d) {
      var b0 = sum(base.cust[d]), df = b0 > 0 && wd.s ? Math.round(100 * (wd.t / b0 - 1)) : null;
      var cell;
      if (!wd.can) cell = h('span', { class: 'evn', text: wd.k === 'h' || wd.k === 'a' ? '（祝日・年末年始などは日付どうし）' : '' });
      else if (canEv) cell = h('button', { type: 'button', class: 'btn sm evt' + (wd.ev ? ' on' : ''), 'aria-pressed': String(wd.ev), 'data-date': wd.date, text: wd.ev ? '✓ 催事の日' : '＋ 催事の日', title: wd.ev ? '押すと、ふつうの日の見込みに戻す' : '押すと、昨年の近い時期で客の多い日（催事の日）の見込みにする', onclick: function () { toggleEvent(wd); } });
      else cell = h('span', { class: 'evn', text: wd.ev ? '催事の日' : '' });
      tb.appendChild(h('tr', { class: wd.ev ? 'evr' : null },
        h('th', { scope: 'row', class: 'stick' }, C.dayLabel(A.week, d)),
        h('td', { class: 'num' }, C.fmt(wd.t) + '人', df !== null && df !== 0 ? h('span', { class: 'fdf ' + (df > 0 ? 'up' : 'dn'), text: (df > 0 ? '＋' : '−') + Math.abs(df) + '%' }) : null),
        h('td', { class: 'src', text: evText(wd) }),
        h('td', null, cell)));
    });
    var note = A.S.fc ? (A.S.fc.demo ? '見本の店の見込みは作り物です。' : '') + '％＝直近8週の同じ曜日の平均との差。' + (canEv ? '催事の日は押して替えられます（すぐ保存）。' : '催事の日は店長か本部が決めます。') : '週の束の予測がまだ無いので、直近8週の同じ曜日の平均で出しています。';
    return h('div', { class: 'fcw' }, h('h3', { class: 'sh3' }, 'この週のレジの客の見込み ', info(note, 'この週の客の見込み')), h('div', { class: 'tw' }, h('table', { class: 'mt fct', 'aria-label': 'この週のレジの客の見込み（日ごと）' }, headRow(['日', '1日の客（レジ）', '見込みの出どころ', '催事の日']), tb)));
  }
  function renderNeed() {
    var t0n = performance.now(), pos = A.S.pos;
    setInfo($('needLead'), !pos ? 'POS の客の数がまだ入っていません。入ると、レジの人数は自動で出ます。' : A.S.fc ? 'レジの人数は、POS の客の見込み（昨年の同じ時期 × 直近の伸び・催事の日）から自動で出します（待ちの目安を満たす台数）。' : 'レジの人数は、POS の客の数から自動で出します（待ちの目安を満たす台数）。');
    var wrap = $('needWrap'); clear(wrap);
    var rows = C.clone(master('rules').data), ts = A.ctx.tasks;
    function save() { editMaster('rules', rows, 'needErr'); drawNeedFig(rows); }
    var regT = C.regTask(ts);
    var tb = h('tbody');
    rows.concat(ro() ? [] : [{ id: '', task: '', days: [true, true, true, true, true, true, true], s: A.ctx.store.open, e: A.ctx.store.close, n: 1, isNew: true }]).forEach(function (r, i) {
      var tsel = h('select', { 'aria-label': '作業', disabled: ro(), onchange: function () { if (r.isNew) { r.id = 'r' + hex(6); delete r.isNew; r.task = this.value; rows.push(r); save(); redraw(wrap, renderNeed); return; } r.task = this.value; save(); } });
      if (r.isNew) tsel.appendChild(h('option', { value: '', text: '（作業を選んで行を足す）' }));
      // 部門の合計（持ち場を決めない店・部門）: 「〈部門〉の合計」＝その部門は合計で足りないを出し、提案は空欄の帯
      deptList().forEach(function (dp) { if (dp.id === 'reg') return; var k = C.BLANK + dp.id; if (k !== r.task && (!myDept(dp.id) || (A.dept && dp.id !== A.dept))) return; tsel.appendChild(h('option', { value: k, text: dp.name + 'の合計（持ち場を決めない）', selected: k === r.task })); });
      ts.forEach(function (t) { if (t.id !== r.task && (!myDept(deptOfT(t)) || (A.dept && deptOfT(t) !== A.dept))) return; tsel.appendChild(h('option', { value: t.id, text: t.name + (regT && t.id === regT.id ? '（自動の分に足す）' : '') + (C.modeOf(t) === 'share' ? '（兼務）' : '') + (t.off ? '（休み）' : ''), selected: t.id === r.task })); });
      var isReg = !r.isNew && regT && r.task === regT.id, isShare = !r.isNew && C.modeOf(taskOf(r.task)) === 'share', isBlank = r.task.charAt(0) === C.BLANK;
      var isPat = !r.isNew && C.patOn(A.ctx, isBlank ? r.task.slice(1) : deptOfT(taskOf(r.task)));   // 型で出す部門の行は数えない（仕事の型から）
      var cks = h('div', { class: 'cks' });
      C.DAYS.forEach(function (dn, d) { cks.appendChild(h('label', null, dn, h('input', { type: 'checkbox', checked: !!r.days[d], disabled: ro() || r.isNew, 'aria-label': dn + '曜', onchange: function () { r.days[d] = this.checked; save(); } }))); });
      var tm = function (k) { return txt(hm(r[k]), function (v, el) { var x = C.parseHm(v); if (x === null) { el.classList.add('bad'); $('needErr').textContent = '⚠ 時刻は 10:00 の形（15分きざみ）'; return; } el.classList.remove('bad'); r[k] = x; save(); }, { cls: 'tm', label: k === 's' ? '始め' : '終わり', disabled: r.isNew, max: 8 }); };
      tb.appendChild(h('tr', { 'data-dept': r.isNew ? '' : isBlank ? r.task.slice(1) : deptOfT(taskOf(r.task)), class: r.isNew ? 'new' : (isPat ? 'patrow' : isReg ? 'regadd' : null) }, h('td', { class: 'stick' }, tsel, isPat ? h('div', { class: 'rn' }, h('span', { class: 'patnote', title: 'そろって始まる部門は、仕事の型から必要な人数を出します（この行は数えない）', text: '数えない（型から）' })) : isReg ? h('div', { class: 'rn' }, h('span', { class: 'regnote', title: '上の自動の分に足します（見守り・有人レジなど）', text: 'レジに足す' })) : isShare ? h('div', { class: 'rn' }, h('span', { class: 'regnote', text: '兼務: 人は置かず、この時間はレジの余りで受ける' })) : isBlank ? h('div', { class: 'rn' }, h('span', { class: 'regnote', title: '部門の合計の人数（持ち場は空欄の帯で置く）', text: '部門の合計' })) : null), h('td', null, cks), h('td', null, tm('s')), h('td', null, tm('e')),
        h('td', null, numIn(r.n, function (v, el) { if (!(v >= 0 && v <= 20 && Math.round(v) === v)) { el.classList.add('bad'); $('needErr').textContent = '⚠ 人数は 0〜20'; return; } r.n = v; save(); }, { label: '人数', disabled: r.isNew })),
        h('td', null, r.isNew || ro() ? '' : h('button', { type: 'button', class: 'btn sm warn', text: '行を消す', onclick: function () { rows.splice(i, 1); save(); redraw(wrap, renderNeed); } }))));
    });
    lockRows(tb);
    var pats = A.ctx.org.depts.filter(function (dp) { return !dp.off && C.patOn(A.ctx, dp.id) && (!A.dept || dp.id === A.dept); }).map(function (dp) { return dp.name; });
    if (pats.length) wrap.appendChild(h('p', { class: 'patlink' }, h('button', { type: 'button', class: 'btn sm', title: pats.join('・') + 'は、仕事の型（午前に集中）から出します', text: '仕事の型（' + pats.length + ' 部門）を開く', onclick: function () { showScreen('store'); goPart('card-pat', { noPush: true }); } })));
    wrap.appendChild(h('table', { class: 'mt' }, headRow(['作業', '曜日', '始め', '終わり', '人数', '']), tb));
    drawNeedFig(rows);
    mark('必要な人数を開く', performance.now() - t0n);
  }
  // ---- 3 人と作業
  var KIND_LB = { reg: 'レジ', att: '見守り', other: 'ほか' };
  function renderStaff() {
    var tw = $('taskWrap'); clear(tw);
    var tasks = C.clone(master('tasks').data);
    function saveT() { editMaster('tasks', tasks, 'taskErr'); renderChips(); }
    var tb = h('tbody');
    var dOrd = deptOrder();
    tasks.slice().sort(function (a, b) { return (dOrd[deptOfT(a)] || 0) - (dOrd[deptOfT(b)] || 0); }).concat(ro() ? [] : [{ id: '', name: '', color: C.COLORS[tasks.length % C.COLORS.length], kind: 'other', off: false, isNew: true, dept: newDept() }]).forEach(function (t) {
      var sw = h('div', { class: 'swatches', role: 'group', 'aria-label': '色' });
      C.COLORS.forEach(function (c) { sw.appendChild(h('button', { type: 'button', style: { background: c }, 'aria-label': '色 ' + c, 'aria-pressed': String(t.color === c), disabled: ro() || t.isNew, onclick: function () { t.color = c; saveT(); redraw(tw, renderStaff); } })); });
      var ks = h('select', { 'aria-label': '種類', disabled: ro() || t.isNew, onchange: function () { t.kind = this.value; saveT(); } });
      Object.keys(KIND_LB).forEach(function (k) { ks.appendChild(h('option', { value: k, text: KIND_LB[k], selected: t.kind === k })); });
      var md = C.modeOf(t), ms = t.kind !== 'other' || t.isNew || deptOfT(t) !== 'reg' ? h('span', { class: 'note', text: t.isNew ? '' : '常駐' }) : h('select', { 'aria-label': '置き方', disabled: ro() || !!A.S.depts, title: A.S.depts ? '置き方は店長が直します' : '', onchange: function () { t.mode = this.value; saveT(); redraw(tw, renderStaff); } },
        h('option', { value: 'stay', text: '常駐（必要な人数を置く）', selected: md === 'stay' }), h('option', { value: 'share', text: '兼務（レジの余りで受ける）', selected: md === 'share' }));
      tb.appendChild(h('tr', { 'data-dept': t.isNew ? '' : deptOfT(t), class: t.isNew ? 'new' : (t.off ? 'offrow' : null) },
        h('td', { class: 'stick' }, txt(t.name, function (v) { v = v.trim(); if (!v) return; t.name = v; if (t.isNew) { t.id = 't' + hex(5); delete t.isNew; tasks.push(t); saveT(); redraw(tw, renderStaff); return; } saveT(); }, { cls: 'nmi', label: '作業の名前', ph: t.isNew ? '新しい作業の名前' : '', max: 20 })),
        h('td', null, deptSel(t, ro(), function () { if (!t.isNew) { saveT(); redraw(tw, renderStaff); } })), h('td', null, sw), h('td', null, ks), h('td', null, ms), h('td', null, nosIn(t, ro(), saveT)),
        h('td', null, t.isNew ? '' : h('label', null, h('input', { type: 'checkbox', checked: !t.off, disabled: ro(), onchange: function () { t.off = !this.checked; saveT(); redraw(tw, renderStaff); } }), ' 使う'))));
    });
    lockRows(tb);
    tw.appendChild(h('table', { class: 'mt' }, headRow(['作業', '部門', '色', '種類', '置き方', 'レジの台の番号', '使う']), tb));

    var sw2 = $('staffWrap'); clear(sw2); pickClose();
    var staff = C.clone(master('staff').data), act = activeTasks(), masked = staff.some(function (p) { return p.masked; });
    function saveS() { editMaster('staff', staff, 'staffErr'); }
    var tb2 = h('tbody');
    var reg = C.regTask(act), common = commonRanges(staff), cls0 = commonCls(staff);
    var draft = null, newTr = null;
    /** 新しい人の行の中身（写した人がいればその人の写し・いなければ店でいちばん多い区分） */
    function blankOf() {
      draft = A.staffDraft && A.staffDraft.code === A.code ? A.staffDraft : null;
      var b = draft ? C.clone(draft.p) : { cls: cls0, jobs: reg && newDept() === 'reg' ? [reg.id] : [], avail: [null, null, null, null, null, null, null], contract: null, weekMax: null };
      b.id = ''; b.name = ''; b.isNew = true; delete b.off; if (!draft) { b.dept = newDept(); b.marks = []; } return b;
    }
    /** 新しい人の行だけを作り直す（写す・やめる。表の全部は描き直さない） */
    function swapNew() {
      var tr = rowOf(blankOf()); tb2.replaceChild(tr, newTr); newTr = tr;
      var f = tr.querySelector('.nmi'); if (f) { f.focus({ preventScroll: true }); f.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    }
    function rowOf(p) {
      var dis = ro() || masked || p.isNew;
      var cls = h('select', { 'aria-label': '区分', disabled: dis, onchange: function () { p.cls = this.value; p.contract = null; saveS(); redraw(sw2, renderStaff); } });
      C.CLS.forEach(function (c) { cls.appendChild(h('option', { value: c, text: c, selected: p.cls === c })); });
      var def = C.contractOf({ cls: p.cls }, A.ctx.P), nums = {};
      function cnow() { return p.contract ? { day: p.contract.day, week: p.contract.week, days: p.contract.days } : { day: def.day, week: def.week, days: def.days }; }
      function cset(k, v) {
        var c = cnow();
        c[k] = v === null ? def[k] : v;
        p.contract = (c.day === def.day && c.week === def.week && c.days === def.days) ? null : c;
        saveS(); showNums();
      }
      function showNums() { var c = cnow(); ['day', 'week', 'days'].forEach(function (k) { var el = nums[k]; if (!el) return; el.value = String(c[k]); el.defaultValue = el.value; el.classList.toggle('dflt', !p.contract); el.classList.remove('bad'); el.title = p.contract ? '' : '区分の決まり（' + p.cls + '）'; }); if (nums.wm) { nums.wm.value = p.weekMax === null || p.weekMax === undefined ? '' : String(p.weekMax); nums.wm.defaultValue = nums.wm.value; } }
      var NUMS = {
        day: { label: '1日の契約（時間）', step: 0.5, lo: 0.5, hi: 12, list: [3, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8] },
        week: { label: '週の契約（時間）', step: 1, lo: 0, hi: 60, list: [8, 12, 16, 20, 24, 28, 30, 32, 36, 40] },
        days: { label: '週の日数', step: 1, lo: 0, hi: 7, list: [1, 2, 3, 4, 5, 6] }
      };
      function numCell(k) {
        var o = NUMS[k], el = numIn(null, function (v) { if (v !== null && !(v >= o.lo && v <= o.hi && (k === 'days' ? Math.round(v) === v : Math.round(v * 4) === v * 4))) { el.classList.add('bad'); $('staffErr').textContent = '⚠ ' + o.label + 'は ' + o.lo + '〜' + o.hi + (k === 'days' ? '' : '（15分きざみ）'); return; } cset(k, v); }, { label: o.label, disabled: dis });
        nums[k] = el; pickable(el, function () { return numItems(cnow()[k], def[k], o.list, '区分の決まり（' + p.cls + '）'); }, function (it) { cset(k, it.v); }, function (s) { var v = Math.min(o.hi, Math.max(o.lo, Math.round((cnow()[k] + s * o.step) * 4) / 4)); cset(k, v); });
        return el;
      }
      var wm = numIn(p.weekMax, function (v) { if (v !== null && !(v >= 0 && v <= 60 && Math.round(v * 4) === v * 4)) { wm.classList.add('bad'); $('staffErr').textContent = '⚠ 週の上限は 0〜60 時間（15分きざみ）・無ければ空ける'; return; } p.weekMax = v; saveS(); showNums(); }, { label: '週の上限（時間）', ph: 'なし', disabled: dis });
      nums.wm = wm;
      pickable(wm, function () { return numItems(p.weekMax, null, [20, 24, 28, 30, 32, 36, 40], 'なし'); }, function (it) { p.weekMax = it.v; saveS(); showNums(); }, function (s) { var b = p.weekMax === null || p.weekMax === undefined ? cnow().week : p.weekMax; p.weekMax = Math.min(60, Math.max(0, b + s)); saveS(); showNums(); });
      var jobs = h('div', { class: 'cks' }), jobEls = [];
      var all = h('input', { type: 'checkbox', checked: act.length > 0 && act.every(function (t) { return (p.jobs || []).indexOf(t.id) >= 0; }), disabled: dis, 'aria-label': '全部の作業ができる', onchange: function () { var on = this.checked; p.jobs = on ? act.map(function (t) { return t.id; }).concat((p.jobs || []).filter(function (x) { return !act.some(function (t) { return t.id === x; }); })) : (p.jobs || []).filter(function (x) { return !act.some(function (t) { return t.id === x; }); }); jobEls.forEach(function (c) { c.checked = on; }); saveS(); } });
      jobs.appendChild(h('label', { class: 'all', title: '全部の作業' }, '全部', all));
      act.forEach(function (t) { if (deptOfT(t) !== deptOfP(p) && deptOfT(t) !== 'reg' && (p.jobs || []).indexOf(t.id) < 0) return; var c = h('input', { type: 'checkbox', checked: (p.jobs || []).indexOf(t.id) >= 0, disabled: dis, 'aria-label': t.name + 'ができる', onchange: function () { var j = (p.jobs || []).filter(function (x) { return x !== t.id; }); if (this.checked) j.push(t.id); p.jobs = j; all.checked = act.every(function (u) { return j.indexOf(u.id) >= 0; }); saveS(); } }); jobEls.push(c); jobs.appendChild(h('label', { title: t.name }, t.name.slice(0, 4), c)); });
      var nm = txt(p.name, function (v) { v = v.trim(); if (!v) return; p.name = v; if (p.isNew) { p.id = 'p' + hex(6); delete p.isNew; staff.push(p); A.staffDraft = null; saveS(); nameNote('', '', staff); redraw(sw2, renderStaff); return; } saveS(); }, { cls: 'nmi', label: '名前', ph: p.isNew ? (draft ? '写した人の名前を打つ' : '新しい人の名前（Excel から貼れる）') : '', disabled: ro() || masked });
      nm.addEventListener('input', function () { nameNote(this.value, p.id, staff); });
      if (p.isNew) nm.addEventListener('paste', function (e) { var tx = (e.clipboardData || window.clipboardData).getData('text'); if (!/[\t\n]/.test(tx.replace(/\s+$/, ''))) return; e.preventDefault(); pasteStaff(tx, staff, cls0, reg, saveS, sw2); });
      var cells = [h('th', { class: 'stick', scope: 'row' }, nm), h('td', null, cls), h('td', null, numCell('day')), h('td', null, numCell('week')), h('td', null, numCell('days')), h('td', null, wm), h('td', null, deptSel(p, ro() || masked, function () { if (!p.isNew) { p.also = (p.also || []).filter(function (x) { return x !== deptOfP(p); }); saveS(); redraw(sw2, renderStaff); } })), h('td', null, alsoCk(p, dis, saveS)), h('td', null, jobs), h('td', null, marksCk(p, dis, saveS))];
      var dayEls = [];
      for (var d = 0; d < 7; d++) (function (d) {
        if (masked) { cells.push(h('td', null, '—')); return; }
        var el = txt(rangeTxt(p.avail[d]), function (v, el) { var r = C.parseRange(v); if (r === false) { el.classList.add('bad'); $('staffErr').textContent = '⚠ 入れる時間は「10:00-15:00」の形・押すと一覧から選べる'; return; } el.classList.remove('bad'); $('staffErr').textContent = ''; p.avail[d] = r; el.value = rangeTxt(r); el.defaultValue = el.value; saveS(); }, { cls: 'tm', label: C.DAYS[d] + '曜の入れる時間', disabled: dis, max: 13, ph: '入れない' });
        dayEls.push(el);
        pickable(el, function () { return availSpec(p, d, common); }, function (it, sc) {
          var t0 = performance.now(), ds = sc === 0 ? [d] : (sc === 1 ? [0, 1, 2, 3, 4] : [0, 1, 2, 3, 4, 5, 6]);
          if (sc === 1 && ds.indexOf(d) < 0) ds.push(d);
          ds.forEach(function (x) { p.avail[x] = it.v ? [it.v[0], it.v[1]] : null; dayEls[x].value = rangeTxt(p.avail[x]); dayEls[x].defaultValue = dayEls[x].value; dayEls[x].classList.remove('bad'); });
          $('staffErr').textContent = ''; saveS();
          mark('曜日を選ぶ', performance.now() - t0);
        });
        cells.push(h('td', null, el));
      })(d);
      cells.push(h('td', { class: 'rowact' }, p.isNew ? (draft ? h('button', { type: 'button', class: 'btn sm', text: '写すのをやめる', onclick: function () { A.staffDraft = null; swapNew(); } }) : '') : [
        ro() || masked ? null : h('button', { type: 'button', class: 'btn sm', text: '写す', title: 'この人の区分・契約・できる作業・入れる時間を写して、新しい人を足す（名前だけ打つ）', 'aria-label': p.name + 'を写して新しい人を足す', onclick: function () { var t0 = performance.now(); A.staffDraft = { code: A.code, p: { cls: p.cls, jobs: C.clone(p.jobs || []), avail: C.clone(p.avail), contract: p.contract ? C.clone(p.contract) : null, weekMax: p.weekMax } }; swapNew(); mark('写す', performance.now() - t0); } }),
        h('label', null, h('input', { type: 'checkbox', checked: !!p.off, disabled: ro() || masked, onchange: function () { p.off = this.checked; saveS(); redraw(sw2, renderStaff); } }), ' やめた')]));
      var tr = h('tr', { class: p.isNew ? 'new' + (draft ? ' draft' : '') : (p.off ? 'offrow' : null), 'data-pid': p.id || null, 'data-dept': p.isNew ? '' : deptOfP(p) }, cells);
      showNums();
      return tr;
    }
    var sOrd = deptOrder();
    staff.map(function (p, i) { return [p, i]; }).sort(function (a, b) { return ((sOrd[deptOfP(a[0])] || 0) - (sOrd[deptOfP(b[0])] || 0)) || a[1] - b[1]; }).forEach(function (x) { if (!A.dept || deptOfP(x[0]) === A.dept) tb2.appendChild(rowOf(x[0])); });
    if (!(masked || ro())) { newTr = rowOf(blankOf()); tb2.appendChild(newTr); }
    lockRows(tb2);
    sw2.appendChild(h('table', { class: 'mt' }, headRow(['名前', '区分', '1日(h)', '週(h)', '日数', '週の上限', '部門', 'ほかにも出る部門', 'できる作業', '役目'].concat(C.DAYS, [''])), tb2));
  }
  /** よく使う時間帯（必要な人数の行と、人の入れる時間から。多い順に5つ・終日は別に出す） */
  function commonRanges(staff) {
    var st = A.ctx.store, cnt = {}, order = [];
    function add(s, e) { if (!(e > s)) return; var k = s + '-' + e; if (k === st.open + '-' + st.close) return; if (!cnt[k]) { cnt[k] = 0; order.push(k); } cnt[k]++; }
    (A.ctx.rules || []).forEach(function (r) { add(r.s, r.e); });
    staff.forEach(function (p) { (p.avail || []).forEach(function (a) { if (a) add(a[0], a[1]); }); });
    return order.sort(function (a, b) { return cnt[b] - cnt[a] || order.indexOf(a) - order.indexOf(b); }).slice(0, 5).map(function (k) { return k.split('-').map(Number); });
  }
  /** 店でいちばん多い区分（新しい人の行の始め。同じ数ならパート） */
  function commonCls(staff) {
    var cnt = {}; staff.forEach(function (p) { if (!p.off) cnt[p.cls] = (cnt[p.cls] || 0) + 1; });
    return C.CLS.slice().sort(function (a, b) { return (cnt[b] || 0) - (cnt[a] || 0) || (a === 'パート' ? -1 : b === 'パート' ? 1 : 0); })[0];
  }
  function sameR(a, b) { return a === b || (!!a && !!b && a[0] === b[0] && a[1] === b[1]); }
  /** 曜日の欄の一覧: 入れない・終日・よく使う時間・月と同じ・時刻を選ぶ。上で「この日だけ／平日に同じ／全部の日に同じ」を選ぶ */
  function availSpec(p, d, common) {
    var st = A.ctx.store, cur = p.avail[d], items = [], k0 = -1;
    function push(it) { if (it.kind !== 'copy' && it.kind !== 'custom' && k0 < 0 && sameR(it.v, cur)) { it.now = true; k0 = items.length; } items.push(it); }
    push({ label: '入れない', v: null });
    push({ label: '終日（店の営業時間）', sub: rangeTxt([st.open, st.close]), v: [st.open, st.close] });
    common.forEach(function (r, k) { push({ label: rangeTxt(r), v: r, group: k ? null : 'よく使う時間' }); });
    if (cur && k0 < 0) push({ label: rangeTxt(cur), sub: '今の時間', v: cur, group: common.length ? null : 'よく使う時間' });
    if (d > 0) push({ label: '月と同じ', sub: p.avail[0] ? rangeTxt(p.avail[0]) : '入れない', v: p.avail[0], kind: 'copy', group: '写す' });
    var lo = Math.max(0, st.open - 4), hi = Math.min(96, st.close + 4), list = [];
    for (var q = lo - lo % 2; q <= hi; q += 2) list.push(q);
    push({ label: '時刻を選ぶ…', sub: '30分ごと', kind: 'custom', group: d > 0 ? null : '写す・選ぶ', custom: { s: cur ? cur[0] : st.open, e: cur ? cur[1] : st.close, list: list } });
    return { title: C.DAYS[d] + '曜の入れる時間', scopes: ['この日だけ', '平日に同じ（月〜金）', '全部の日に同じ'], items: items, cur: k0 };
  }
  /** 数の欄の一覧（今の数に印・区分の決まりは先頭） */
  function numItems(cur, def, list, defLabel) {
    var items = [], k0 = -1;
    items.push({ label: def === null ? defLabel : String(def), sub: def === null ? '' : defLabel, v: def === null ? null : def });
    list.forEach(function (v) { if (v !== def) items.push({ label: String(v), v: v }); });
    if (cur !== null && cur !== undefined && !items.some(function (it) { return it.v === cur; })) items.push({ label: String(cur), sub: '今の数', v: cur });
    items.forEach(function (it, k) { if (k0 < 0 && (it.v === cur || (it.v === null && (cur === null || cur === undefined)))) { it.now = true; k0 = k; } });
    return { items: items, cur: k0 };
  }
  /** 同じ名前・似た名前の人を知らせる（書き方のゆれは探す欄と同じ部品で吸収。止めはしない） */
  function nameNote(v, selfId, staff) {
    var el = $('staffNote'); v = String(v || '').trim();
    if (!v) { el.textContent = ''; el.hidden = true; return; }
    var k = keyOf(v), terms = SN && v.length >= 2 ? SN.terms(v) : null, same = [], like = [];
    staff.forEach(function (q) { if (q.id === selfId || !q.name || q.masked) return; var kq = keyOf(q.name); if (kq === k) same.push(q.name); else if (terms && SN.hit(kq, terms)) like.push(q.name); });
    el.textContent = same.length ? 'ⓘ 同じ名前の人がいます: ' + same.slice(0, 3).join('・') + '（別の人なら、そのままでよい）' : (like.length ? 'ⓘ 似た名前の人: ' + like.slice(0, 3).join('・') : '');
    el.hidden = !el.textContent;
  }
  /** Excel から貼った行で人を足す（名前・区分・1日・週・日数・月〜日の入れる時間）。同じ名前（書き方のゆれも）は足さない＝2回貼っても2人にならない */
  function pasteStaff(text, staff, cls0, reg, saveS, wrap) {
    var t0 = performance.now(), keys = {}, added = [], skip = [], fixed = 0;
    staff.forEach(function (q) { keys[keyOf(q.name)] = true; });
    var lines = String(text).replace(/\r\n?/g, '\n').split('\n').filter(function (x) { return x.trim(); });
    if (lines.length > 200) lines = lines.slice(0, 200);
    lines.forEach(function (ln, i) {
      var c = ln.split('\t').map(function (x) { return x.normalize('NFKC').trim(); });
      if (i === 0 && /^(名前|氏名|なまえ)$/.test(c[0])) return;   // 見出しの行
      var name = c[0].replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 30).trim(); if (!name) return;
      var k = keyOf(name); if (keys[k]) { skip.push(name); return; } keys[k] = true;
      var cls = /^(社員|正社員)$/.test(c[1] || '') ? '社員' : /^(パート|P)$/i.test(c[1] || '') ? 'パート' : /^(アルバイト|バイト|A)$/i.test(c[1] || '') ? 'アルバイト' : cls0;
      if (c[1] && cls === cls0 && C.CLS.indexOf(c[1]) < 0) fixed++;
      var base = C.contractOf({ cls: cls }, A.ctx.P);
      function n(s, lo, hi, q) { s = String(s || '').replace(/(時間|h|H|日)$/, ''); if (s === '') return null; var x = Number(s); if (!isFinite(x)) { fixed++; return null; } x = Math.round(x * q) / q; if (x < lo || x > hi) { fixed++; return null; } return x; }
      var day = n(c[2], 0.5, 12, 4), week = n(c[3], 0, 60, 4), days = n(c[4], 0, 7, 1);
      var ct = { day: day === null ? base.day : day, week: week === null ? base.week : week, days: days === null ? base.days : days };
      var av = [];
      for (var d = 0; d < 7; d++) { var r = c.length > 5 + d ? C.parseRange(c[5 + d]) : null; if (r === false) { fixed++; r = null; } av.push(r); }
      var p = { id: 'p' + hex(6), name: name, cls: cls, dept: newDept(), jobs: reg && newDept() === 'reg' ? [reg.id] : [], avail: av, contract: (ct.day === base.day && ct.week === base.week && ct.days === base.days) ? null : ct, weekMax: null };
      staff.push(p); added.push(name);
    });
    if (added.length) { A.staffDraft = null; saveS(); redraw(wrap, renderStaff); }
    mark('Excel から貼る', performance.now() - t0);
    toast((added.length ? added.length + ' 人を足しました' : '足す人はいませんでした') + (skip.length ? '・同じ名前の ' + skip.length + ' 人は足していません（' + skip.slice(0, 3).join('・') + (skip.length > 3 ? ' ほか' : '') + '）' : '') + (fixed ? '・読めない所 ' + fixed + ' か所は区分の決まりにしました' : ''));
  }
  // ---- 選ぶ一覧（曜日の入れる時間・数の欄で使う吹き出し1つ）
  //   押す・↓・Enter で開く（数の欄は Alt+↓）／↑↓で動く／Enter で決める／Esc で閉じる／←→で「入れる日」を変える。打つこともできる（打ち始めると閉じる）
  var PK = { box: null, list: null, scope: null, foot: null, input: null, spec: null, on: -1, sc: 0, choose: null };
  function pickInit() {
    if (PK.box) return;
    PK.scope = h('div', { class: 'seg pk-scope', role: 'radiogroup', 'aria-label': '入れる日' });
    PK.list = h('div', { class: 'pk-list', role: 'listbox', id: 'pkList', 'aria-label': '選ぶ一覧' });
    PK.foot = h('div', { class: 'pk-foot' });
    PK.box = h('div', { class: 'pick', id: 'pick' }, PK.scope, PK.list, PK.foot);
    PK.box.hidden = true;
    PK.box.addEventListener('mousedown', function (e) { if (!e.target.closest('select')) e.preventDefault(); });   // 押しても入力の欄から外れない（時刻の一覧は除く）
    document.body.appendChild(PK.box);
    document.addEventListener('mousedown', function (e) { if (PK.input && !PK.box.contains(e.target) && e.target !== PK.input) pickClose(); }, true);
    window.addEventListener('scroll', function (e) { if (PK.input && !PK.box.contains(e.target)) pickPlace(); }, true);
    window.addEventListener('resize', function () { if (PK.input) pickPlace(); });
  }
  function pickPlace() {
    var r = PK.input.getBoundingClientRect(), bw = PK.box.offsetWidth, bh = PK.box.offsetHeight;
    var y = r.bottom + 4; if (y + bh > window.innerHeight - 8 && r.top - bh - 4 > 8) y = r.top - bh - 4;
    PK.box.style.left = Math.max(8, Math.min(r.left, window.innerWidth - bw - 8)) + 'px'; PK.box.style.top = Math.max(8, y) + 'px';
  }
  /** 入力の欄に一覧を付ける。spec()＝{ scopes, items, cur }・choose(項目, 入れる日の番号)・step(±1)＝↑↓で上げ下げ（数の欄） */
  function pickable(input, spec, choose, step) {
    if (input.disabled) return input;
    input.setAttribute('role', 'combobox'); input.setAttribute('aria-expanded', 'false'); input.setAttribute('aria-controls', 'pkList'); input.setAttribute('aria-autocomplete', 'none'); input.setAttribute('autocomplete', 'off');
    input.classList.add('pk-in');
    function open() { var t0 = performance.now(); pickOpen(input, spec(), choose); mark('一覧を開く', performance.now() - t0); }
    input.addEventListener('click', function () { if (PK.input === input) pickClose(); else open(); });
    input.addEventListener('input', function () { if (PK.input === input) pickClose(); });
    input.addEventListener('keydown', function (e) {
      if (PK.input !== input) {
        if ((e.key === 'ArrowDown' && (e.altKey || !step)) || e.key === 'F4' || (e.key === 'Enter' && !step && input.value === input.defaultValue)) { e.preventDefault(); open(); return; }
        if (step && !e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); step(e.key === 'ArrowUp' ? 1 : -1); }
        return;
      }
      var n = PK.spec.items.length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); PK.on = (PK.on + (e.key === 'ArrowDown' ? 1 : -1) + n) % n; pickDraw(); }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); PK.on = e.key === 'Home' ? 0 : n - 1; pickDraw(); }
      else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && PK.spec.scopes) { e.preventDefault(); var m = PK.spec.scopes.length; PK.sc = (PK.sc + (e.key === 'ArrowRight' ? 1 : -1) + m) % m; pickDraw(); }
      else if (e.key === 'Enter') { e.preventDefault(); pickChoose(PK.on); }
      else if (e.key === 'Escape') { e.preventDefault(); pickClose(); }
      else if (e.key === 'Tab') pickClose();
    });
    return input;
  }
  function pickOpen(input, spec, choose) {
    pickInit();
    if (PK.input) pickClose();
    PK.input = input; PK.spec = spec; PK.choose = choose; PK.sc = 0; PK.on = spec.cur >= 0 ? spec.cur : 0;
    input.setAttribute('aria-expanded', 'true');
    PK.box.hidden = false; pickDraw(); pickPlace();
  }
  function pickDraw() {
    var sp = PK.spec;
    clear(PK.scope); PK.scope.hidden = !sp.scopes;
    (sp.scopes || []).forEach(function (s, k) { PK.scope.appendChild(h('button', { type: 'button', role: 'radio', tabindex: '-1', 'aria-checked': String(k === PK.sc), text: s, onclick: function () { PK.sc = k; pickDraw(); } })); });
    clear(PK.list);
    sp.items.forEach(function (it, k) {
      if (it.group) PK.list.appendChild(h('div', { class: 'pk-g', role: 'presentation', text: it.group }));
      PK.list.appendChild(h('div', { role: 'option', id: 'pk' + k, class: 'pk-o' + (k === PK.on ? ' on' : '') + (it.now ? ' now' : ''), 'aria-selected': String(k === PK.on), onclick: function () { pickChoose(k); } }, h('span', { class: 'v', text: (it.now ? '✓ ' : '') + it.label }), it.sub ? h('span', { class: 'k', text: it.sub }) : null));
    });
    PK.input.setAttribute('aria-activedescendant', 'pk' + PK.on);
    clear(PK.foot); PK.foot.hidden = true;
    var on = PK.list.querySelector('.on'); if (on) { var lt = on.offsetTop, lb = lt + on.offsetHeight; if (lt < PK.list.scrollTop) PK.list.scrollTop = lt; else if (lb > PK.list.scrollTop + PK.list.clientHeight) PK.list.scrollTop = lb - PK.list.clientHeight; }
  }
  function pickClose() { if (!PK.input) return; PK.input.setAttribute('aria-expanded', 'false'); PK.input.removeAttribute('aria-activedescendant'); PK.input = null; PK.spec = null; PK.choose = null; PK.box.hidden = true; }
  function pickChoose(k) {
    var it = PK.spec.items[k]; if (!it) return;
    if (it.kind === 'custom') { pickCustom(it); return; }
    var input = PK.input, fn = PK.choose, sc = PK.sc; pickClose(); fn(it, sc); input.focus();
  }
  function pickCustom(it) {
    var c = it.custom, fn = PK.choose, input = PK.input; clear(PK.foot); PK.foot.hidden = false;
    function sel(lb, v) { var s = h('select', { 'aria-label': lb }); var has = false; c.list.forEach(function (q) { if (q === v) has = true; }); (has ? c.list : c.list.concat([v]).sort(function (a, b) { return a - b; })).forEach(function (q) { s.appendChild(h('option', { value: String(q), text: hm(q), selected: q === v })); }); return s; }
    var a = sel('始め', c.s), b = sel('終わり', c.e), msg = h('span', { class: 'err', role: 'alert' });
    var ok = h('button', { type: 'button', class: 'btn sm pri', text: '決める', onclick: function () { var s = +a.value, e = +b.value; if (e <= s) { msg.textContent = '終わりは始めより後に'; return; } var sc = PK.sc; pickClose(); fn({ v: [s, e] }, sc); input.focus(); } });
    PK.foot.appendChild(h('div', { class: 'r' }, a, ' 〜 ', b, ok)); PK.foot.appendChild(msg);
    [a, b, ok].forEach(function (x) { x.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.preventDefault(); pickClose(); input.focus(); } else if (e.key === 'Enter' && x !== ok) { e.preventDefault(); ok.click(); } }); });
    pickPlace(); a.focus();
  }
  // ---- 店の形（0.4.3・PO 2026-12-21）: 営業時間・登録の台・フルセルフ・サービスカウンターを、POS の見込み（週の束）と並べて店長・レジのチーフが確かめる。
  //   見込みと違う所は、その場で直せる（戻せる）。確かめた印（だれが・いつ・そのときの見込み）は窓口の confirmShape だけが書く
  var SHAPE_BY = { admin: '管理者', manager: '店長', chief: 'レジのチーフ', demo: '見本の店長' };
  function shapeNow() { return C.shapeState(master('store').data, master('rules').data, A.S.shape || null); }
  function canShape() { return can('edit') && myDept('reg'); }
  /** 左の目次の「確かめる」の印: 確かめられる人にだけ、まだのとき・見込みが変わったとき */
  function shapeTodo() { if (!A.S || !A.S.shape || !canShape()) return false; var s = shapeNow().state; return s === 'wait' || s === 'changed'; }
  function shapeCard(st, saveSt, tmIn, lateRow) {
    var sh = A.S.shape || null, tb = h('tbody'), R = {}, undo = {}, hrDis = ro() || !!A.S.depts, regDis = !canShape();
    var inOpen = tmIn('open', hrDis), inClose = tmIn('close', hrDis);
    var inReg = numIn(st.reg, function (v) { st.reg = v; saveSt(); paint(); }, { label: '登録の台', disabled: regDis });
    var inFs = numIn(st.fsUnits, function (v) { st.fsUnits = v; saveSt(); paint(); }, { label: 'フルセルフの台', disabled: regDis });
    var scTxt = h('span'), attBtn = h('button', { type: 'button', class: 'btn sm', id: 'shapeAtt', text: '見守りの持ち場を使う', hidden: true, onclick: function () { attOn(true); } });
    var head = h('span', { class: 'shst', role: 'status' }), okBtn = h('button', { type: 'button', class: 'btn pri', id: 'shapeOk', text: 'この形で確かめた', hidden: true, onclick: confirmNow });
    inOpen.addEventListener('change', function () { paint(); }); inClose.addEventListener('change', function () { paint(); });
    function rg(a) { return hm(a[0]) + '〜' + hm(a[1]); }
    function setNum(el, v) { el.value = String(v); el.classList.remove('bad'); }
    function row(k, name, cur, pos) {
      var mk = h('span', { class: 'shmk' }), btn = h('button', { type: 'button', class: 'btn sm', hidden: true, onclick: function () { act(k); } });
      var tr = h('tr', { 'data-k': k }, h('th', { class: 'stick', scope: 'row', text: name }), h('td', { class: 'nw' }, cur), sh ? h('td', { class: 'nw', text: pos }) : null, sh ? h('td', { class: 'nw' }, mk, btn) : null);
      tb.appendChild(tr); R[k] = { tr: tr, mk: mk, btn: btn };
    }
    row('hours', '営業時間', [inOpen, '〜', inClose], sh && rg([sh.open, sh.close]));
    row('reg', '登録の台', [inReg, ' 台'], sh && sh.reg + ' 台');
    row('fsUnits', 'フルセルフの台', [inFs, ' 台 ', attBtn], sh && (sh.fsUnits ? sh.fsUnits + ' 台' : 'なし'));
    row('sc', 'サービスカウンター', [scTxt], sh && (sh.sc ? rg(sh.sc) : 'なし'));
    function attTask() { return C.upgradeTasks(master('tasks').data).filter(function (t) { return t.kind === 'att'; })[0] || null; }
    function useTask(id, on) { var ts = C.clone(master('tasks').data), t = ts.filter(function (x) { return x.id === id; })[0]; if (!t) return false; t.off = !on; return editMaster('tasks', ts, 'storeErr'); }
    function attOn(on) { var t = attTask(); if (t && useTask(t.id, on)) { paint(); if (on) toast('見守りの持ち場を使います', { label: '戻す', fn: function () { attOn(false); } }); } }
    /** サービスカウンターの行を1つの釦で直せるか: 行が 0 か 1 つ・持ち場がある。それより多いときは必要な人数の画面で直す */
    function scOne() {
      var rs = master('rules').data.filter(function (r) { return r.task === 'sc' && r.n > 0 && r.days.some(Boolean); });
      return !!(sh && sh.sc) && rs.length <= 1 && master('tasks').data.some(function (t) { return t.id === 'sc'; });
    }
    function act(k) {
      if (undo[k]) { var f = undo[k]; delete undo[k]; f(); paint(); return; }
      if (k === 'hours') { var o = [st.open, st.close]; undo[k] = function () { setHours(o); }; setHours([sh.open, sh.close]); }
      else if (k === 'reg') { var a = st.reg; undo[k] = function () { st.reg = a; setNum(inReg, a); saveSt(); }; st.reg = sh.reg; setNum(inReg, sh.reg); saveSt(); }
      else if (k === 'fsUnits') { var b = st.fsUnits; undo[k] = function () { st.fsUnits = b; setNum(inFs, b); saveSt(); }; st.fsUnits = sh.fsUnits; setNum(inFs, sh.fsUnits); saveSt(); }
      else if (!scOne()) { showScreen('need'); goPart('h-needAdd', { noPush: true }); return; }
      else {
        var old = C.clone(master('rules').data), next = C.clone(old), t = master('tasks').data.filter(function (x) { return x.id === 'sc'; })[0], wasOff = !!t.off;
        var r = next.filter(function (x) { return x.task === 'sc' && x.n > 0 && x.days.some(Boolean); })[0], id = r ? r.id : 'r' + hex(6);
        if (r) { r.s = sh.sc[0]; r.e = sh.sc[1]; } else next.push({ id: id, task: 'sc', days: [true, true, true, true, true, true, true], s: sh.sc[0], e: sh.sc[1], n: 1 });
        var was = old.filter(function (x) { return x.id === id; })[0];
        // 戻すのはこの行だけ（間にほかの行を直していても消さない）
        undo[k] = function () { editMaster('rules', C.clone(master('rules').data).map(function (x) { return x.id === id ? was : x; }).filter(Boolean), 'storeErr'); if (wasOff) useTask('sc', false); };
        if (wasOff) useTask('sc', true);
        editMaster('rules', next, 'storeErr');
      }
      paint(); R[k].btn.focus({ preventScroll: true });
    }
    function setHours(v) { st.open = v[0]; st.close = v[1]; inOpen.value = hm(v[0]); inClose.value = hm(v[1]); inOpen.classList.remove('bad'); inClose.classList.remove('bad'); saveSt(); }
    /** 状態の札・違う行の印と釦だけを書き替える（打っている欄は描き直さない） */
    function paint() {
      var s = C.shapeState(st, master('rules').data, sh), sc = C.scOfRules(master('rules').data), t = attTask();
      scTxt.textContent = sc ? rg(sc) : 'なし';
      attBtn.hidden = regDis || !(st.fsUnits > 0 && t && t.off);
      if (sh) Object.keys(R).forEach(function (k) {
        var x = R[k], d = s.diff.indexOf(k) >= 0, ask = d && (s.state === 'wait' || s.moved.indexOf(k) >= 0), mine = !(k === 'hours' ? hrDis : regDis);
        x.tr.classList.toggle('shdiff', ask);
        x.btn.hidden = !mine || !(undo[k] || ask);
        x.btn.textContent = undo[k] ? '前の値に戻す' : k === 'hours' ? rg([sh.open, sh.close]) + ' にする' : k === 'reg' ? sh.reg + ' 台にする' : k === 'fsUnits' ? sh.fsUnits + ' 台にする' : !scOne() ? '必要な人数で直す' : sc ? rg(sh.sc) + ' にする' : '必要な人数に入れる';
        var eq = d ? false : k === 'hours' ? st.open === sh.open && st.close === sh.close : k !== 'sc' || !sc || (sc[0] === sh.sc[0] && sc[1] === sh.sc[1]);   // 違わないとき、サービスカウンターは両方あるか両方なし
        x.mk.textContent = !d ? (eq ? '✓ 同じ' : '✓ ほぼ同じ') : !ask ? '店で決めた' : mine ? '' : k === 'hours' && canShape() ? '違う（店長が直す）' : '違う';
      });
      clear(head); head.className = 'shst ' + s.state;
      var by = s.ok ? Number(s.ok.at.slice(5, 7)) + '/' + Number(s.ok.at.slice(8, 10)) + '（' + (SHAPE_BY[s.ok.by] || '店') + '）' : '';
      head.textContent = s.state === 'wait' ? '! まだ確かめていない' : s.state === 'changed' ? '! 確かめた後に、POS の見込みが変わった' : s.state === 'ok' ? '✓ 確かめた ' + by : '';
      head.hidden = s.state === 'none';
      okBtn.hidden = regDis || !(s.state === 'wait' || s.state === 'changed');
    }
    /** 直したばかりの値を先に保存する（保存の途中なら、終わるのを 10 秒まで待つ）。保存できなければ false */
    async function settle() {
      var ks = ['store', 'rules', 'tasks'];
      for (var i = 0; i < 100; i++) {
        if (!ks.some(function (k) { return A.msaving[k] || A.mdirty[k]; })) return true;
        if (!ks.some(function (k) { return A.msaving[k]; })) { await flushMasters(); if (ks.some(function (k) { return A.mdirty[k]; }) && $('storeErr').textContent) return false; }
        await new Promise(function (r) { setTimeout(r, 100); });
      }
      return false;
    }
    async function confirmNow() {
      var t0 = performance.now(), code = A.code, done = false;
      if (document.querySelector('#card-store input.bad') || $('storeErr').textContent) { toast('先に「⚠」の所を直してください'); return; }
      okBtn.disabled = true; clear(okBtn); okBtn.appendChild(h('span', { class: 'spin' })); okBtn.appendChild(document.createTextNode('確かめています…'));
      try {
        if (!(await settle())) throw new Error('直した所がまだ保存できていません。少し待ってから、もう一度押してください');
        if (A.code !== code) return;
        var m = master('store'), r = await callGAS('confirmShape', { store: code, ver: m.ver, seen: sh, opId: rid('k') });
        if (A.code !== code) return;
        done = true;
        if (r.changed) { A.S.shape = r.shape; toast('POS の見込みが新しくなりました。もう一度見てください'); }
        else {
          // 返事が途中で切れて押し直したときは、版が進んでいても、もう確かめてある
          var other = r.conflict && !(r.data.ok && C.shapeDiff(r.data.ok.pos, sh).length === 0);
          m.data = r.data; m.ver = r.ver; delete m.saved; rebuildCtx();
          toast(other ? 'ほかの人が先に店の決まりを直しました。いまの中身を見てください' : '店の形を確かめました');
        }
        mark('店の形を確かめる', performance.now() - t0);
      } catch (e) { toast(e.message); }
      if (done && A.screen === 'store') { showScreen('store', { noPush: true, keepScroll: true }); var c = $('card-store'); if (c) c.focus({ preventScroll: true }); return; }
      if (done) { renderSide(); return; }
      okBtn.disabled = false; clear(okBtn); okBtn.textContent = 'この形で確かめた';
    }
    var to = A.S.pos && A.S.pos.data && /^\d{4}-(\d{2})-(\d{2})/.exec(String(A.S.pos.data.to || ''));
    var hd = h('thead', null, h('tr', null, h('th', { class: 'stick', scope: 'col', text: '項目' }), h('th', { scope: 'col', text: 'いまの設定' }),
      sh ? h('th', { scope: 'col' }, 'POS の見込み', to ? h('span', { class: 'shto', text: Number(to[1]) + '/' + Number(to[2]) + ' まで' }) : null) : null, sh ? h('th', { scope: 'col', text: '見比べ' }) : null));
    paint();
    return h('div', { class: 'card', id: 'card-store', tabindex: '-1' },
      h('h3', null, '店の形 ', sh ? info('POS の見込み＝直近 8 週の会計から出した形（毎週日曜に新しくなる）。会計の無い台や時間は入らない。店と違うときは、いまの設定を店に合わせてから「この形で確かめた」を押す。', '店の形') : null, ' ', head),
      h('div', { class: 'tw ow' }, h('table', { class: 'mt shape' }, hd, tb)), h('div', { class: 'r shok' }, okBtn), lateRow);
  }
  // ---- 4 店と決まり
  function renderStoreForm() {
    var box = $('storeForm'); clear(box);
    var st = C.clone(master('store').data), pr = C.clone(master('params').data);
    function saveSt() { editMaster('store', st, 'storeErr'); }
    function saveP() { editMaster('params', pr, 'storeErr'); }
    var tmIn = function (k, dis) { return txt(hm(st[k]), function (v, el) { var x = C.parseHm(v); if (x === null) { el.classList.add('bad'); $('storeErr').textContent = '⚠ 時刻は 10:00 の形（15分きざみ）'; return; } el.classList.remove('bad'); st[k] = x; saveSt(); }, { cls: 'tm', label: k === 'open' ? '開店' : '閉店', max: 8, disabled: dis }); };
    var form = h('div', { class: 'form' });
    var org = C.clone(A.ctx.org), odis = ro() || !!A.S.depts;
    function saveO() { editMaster('org', org, 'storeErr'); renderDeptSel(); }
    var otb = h('tbody');
    // 部門の時間（表の幅・提案で帯を置く幅。空ける＝店の営業時間）と休憩の時間（提案の休憩をこの中に）。レジは決めない
    function spanIn(d, k, lab) {
      return txt(d[k] === null || d[k] === undefined ? '' : hm(d[k]), function (v, el) { v = v.trim(); var x = v ? C.parseHm(v) : null; if (v && x === null) { el.classList.add('bad'); $('storeErr').textContent = '⚠ 時刻は 7:00 の形（15分きざみ）・空ける＝店の営業時間'; return; } el.classList.remove('bad'); $('storeErr').textContent = ''; d[k] = x; saveO(); }, { cls: 'tm', label: d.name + 'の' + lab, max: 8, disabled: odis, ph: k === 'from' ? hm(A.ctx.store.open) : hm(A.ctx.store.close) });
    }
    function brkIn(d, i) {
      return txt(d.brk ? hm(d.brk[i]) : '', function (v, el) { v = v.trim(); var x = v ? C.parseHm(v) : null; if (v && x === null) { el.classList.add('bad'); $('storeErr').textContent = '⚠ 時刻は 12:00 の形（15分きざみ）'; return; } el.classList.remove('bad'); $('storeErr').textContent = ''; var b = d.brk ? d.brk.slice() : [48, 56]; if (x === null) d.brk = null; else { b[i] = x; d.brk = b[1] - b[0] >= 2 ? b : null; } saveO(); }, { cls: 'tm', label: d.name + 'の休憩の' + (i ? '終わり' : '始め'), max: 8, disabled: odis });
    }
    org.depts.forEach(function (d) {
      var isReg = d.id === 'reg';
      otb.appendChild(h('tr', { class: d.off ? 'offrow' : null },
        h('th', { class: 'stick', scope: 'row' }, h('span', { class: 'sw', style: { background: d.color } }), txt(d.name, function (v) { v = v.trim(); if (!v) return; d.name = v; saveO(); }, { cls: 'nmi', label: '部門の名前', max: 12, disabled: odis })),
        h('td', null, h('label', null, h('input', { type: 'checkbox', checked: !d.off, disabled: odis, 'aria-label': d.name + 'を使う', onchange: function () { d.off = !this.checked; saveO(); } }), ' 使う')),
        h('td', null, h('label', null, h('input', { type: 'checkbox', checked: !!d.lead, disabled: odis, 'aria-label': d.name + 'に責任者が要る', onchange: function () { d.lead = this.checked; saveO(); } }), ' 責任者が要る')),
        h('td', { class: 'nw' }, isReg ? h('span', { class: 'note', text: '営業時間' }) : [spanIn(d, 'from', '始め'), '〜', spanIn(d, 'to', '終わり')]),
        h('td', { class: 'nw' }, isReg ? h('span', { class: 'note', text: '休憩の決まり' }) : [brkIn(d, 0), '〜', brkIn(d, 1)])));
    });
    var mrow = h('div', { class: 'r' }, h('span', { text: '役目' }));
    org.marks.forEach(function (m) { mrow.appendChild(h('label', null, h('input', { type: 'checkbox', checked: !m.off, disabled: odis, 'aria-label': m.name + 'を使う', onchange: function () { m.off = !this.checked; saveO(); } }), ' ' + m.name)); });
    form.appendChild(h('div', { class: 'card', id: 'card-org' }, h('h3', null, '部門と役目', odis && can('edit') ? ' ' : null, odis && can('edit') ? info('部門と役目は店長が直します。', '部門と役目') : null),
      h('div', { class: 'tw ow' }, h('table', { class: 'mt' }, headRow(['部門', '使う', '責任者', '部門の時間', '休憩の時間（提案）']), otb)), mrow));
    form.appendChild(patCard());
    form.insertBefore(shapeCard(st, saveSt, tmIn,
      h('div', { class: 'r', id: 'lateAfter' }, h('span', { text: '遅番の終わり' }), h('select', { 'aria-label': '遅番の終わり', disabled: odis, onchange: function () { st.lateAfter = Number(this.value); saveSt(); } },
        ['閉店と同じ', '閉店の 15 分後', '閉店の 30 分後', '閉店の 45 分後', '閉店の 60 分後'].map(function (t, v) { return h('option', { value: String(v), text: t, selected: v === (st.lateAfter === undefined ? C.LATE_AFTER : st.lateAfter) }); })),
        info('遅番は、人と作業で役目の「遅番」を付けた人に、回数をそろえて回します（全部の部門か事務所の表で「提案」を押すと入る）。その日は自分の部門で働き、閉店まで残ります。', '遅番'))), form.firstChild);   // いちばん上＝はじめに確かめる物
    form.appendChild(h('div', { class: 'card', id: 'card-params' }, h('h3', { text: '待ち・休憩・上限' }),
      h('div', { class: 'r' }, h('span', { text: '待ちの目安' }), numIn(Math.round(pr.target.share * 100), function (v) { pr.target.share = v / 100; saveP(); }, { label: '待たずに済む客の割合（%）' }), '% の客が', numIn(pr.target.sec, function (v) { pr.target.sec = v; saveP(); }, { label: '待つ秒' }), '秒以内'),
      h('div', { class: 'r' }, h('span', { text: '1日の上限' }), numIn(pr.dayMax, function (v) { pr.dayMax = v; saveP(); }, { label: '1日の上限（時間）' }), '時間'),
      h('div', { class: 'r' }, h('span', { text: '1回の最短' }), numIn(pr.minLen, function (v) { pr.minLen = v; saveP(); }, { label: '1回の最短（時間）' }), '時間'),
      (function () {
        var X = pr.regExtra || C.DEFAULT_PARAMS.regExtra;
        function setX(k, v, el) { if (!(Math.round(v) === v && (k === 'add' ? v >= 0 && v <= 3 : v >= 1 && v <= 10))) { el.classList.add('bad'); $('storeErr').textContent = k === 'add' ? '⚠ 余分は 0〜3 人' : '⚠ 必要は 1〜10 人'; return; } pr.regExtra = { add: X.add, from: X.from }; pr.regExtra[k] = v; X = pr.regExtra; saveP(); }
        return h('div', { class: 'r', id: 'regExtra' }, h('span', { text: 'レジの余分（提案）' }), '必要が', numIn(X.from, function (v, el) { setX('from', v, el); }, { label: 'レジの必要が何人以上の時間に' }), '人以上の時間は', numIn(X.add, function (v, el) { setX('add', v, el); }, { label: '多く置く人数' }), '人多く置く', info('余った人は応援（サービスカウンター・品出し・前出し）へ。推奨＝2人以上で1人。', 'レジの余分'));
      })(),
      pr.brk.map(function (b, i) { return h('div', { class: 'r' }, h('span', { text: '休憩の決まり ' + (i + 1) }), '拘束が', numIn(b.over, function (v) { b.over = v; saveP(); }, { label: '拘束の時間' }), '時間を超えたら', numIn(b.min, function (v) { b.min = v; saveP(); }, { label: '休憩の分' }), '分'); })));
    form.appendChild(h('div', { class: 'card', id: 'card-contract' }, h('h3', null, '区分ごとの契約の既定 ', info('人ごとに空けた所は、ここを使う。置くときと提案は、この長さで置く。', '契約の既定')),
      C.CLS.map(function (c) { var x = pr.contract[c] || (pr.contract[c] = C.clone(C.clsVal(pr.contract, c) || { day: 8, week: 40, days: 5 })); return h('div', { class: 'r' }, h('span', { text: c }), '1日', numIn(x.day, function (v) { x.day = v; saveP(); }, { label: c + ' 1日（時間）' }), '時間・週', numIn(x.week, function (v) { x.week = v; saveP(); }, { label: c + ' 週（時間）' }), '時間・', numIn(x.days, function (v) { x.days = v; saveP(); }, { label: c + ' 日数' }), '日'); })));
    if (can('money')) {
      var wg = master('wages').data ? C.clone(master('wages').data) : { '社員': 0, '嘱託': 0, 'パート': 0, 'アルバイト': 0 };
      form.appendChild(h('div', { class: 'card', id: 'card-wages' }, h('h3', null, '時給（区分の平均） ', info(can('wages') ? '人件費の目安に使う。レジチーフには見せない。' : '見るだけ（直すのは店長と管理者）。', '時給')),
        C.CLS.map(function (c) { return h('div', { class: 'r' }, h('span', { text: c }), numIn(wg[c], function (v) { wg[c] = v; editMaster('wages', wg, 'storeErr'); }, { label: c + 'の時給', disabled: !can('wages'), ph: c === '嘱託' ? '社員と同じ' : '' }), '円'); })));
    }
    box.appendChild(form);
  }
  // ---- 出勤の置き方と仕事の型（0.2.6）: 部門ごとに 客の波（レジ）・そろって始まる（生鮮・日配・グロ）・決まった時間（事務所など）。
  //   そろって始まる部門は、部門の始まりの時刻に全員・帰りは契約の長さ。必要な人数は型（3つの時間に作る割合）から。作る量が下がった後の多い分は「手伝い」
  var MODE_HELP = '客の波＝客の数に合わせて自由に組む（レジ）。そろって始まる＝部門の始まりの時刻に全員が始まり、帰りは契約の長さ。作る量が下がった後の多い分は「手伝い」（色は元の持ち場）。決まった時間＝入れる時間のまま、提案で動かさない（事務所・店長など）。';
  var PAT_HELP = '型＝3つの時間に作る割合（%）。必要な人数はここから出します（閉店の 2 時間前からは作らない）。はじめの数字はたたき台です。';
  var START_SRC = { own: '店で決めた', month: '月の表でいちばん多い時刻', draft: 'たたき台' };
  function patCard() {
    var rows = C.clone((master('pat') && master('pat').data) || []), org = A.ctx.org, cur = C.patOf(rows, org);
    var tb = h('tbody'), err = 'storeErr';
    function own(k) { for (var i = 0; i < rows.length; i++) if (rows[i].dept === k) return rows[i]; var x = C.clone(cur[k]); delete x.own; delete x.on; x.id = k; rows.push(x); return x; }
    function sumOf(q) { return q.p[0] + q.p[1] + q.p[2]; }
    function save() {
      var bad = '';
      rows.forEach(function (x) { if (x.mode !== 'together') return; x.parts.forEach(function (q) { if (!bad && sumOf(q) !== 100) bad = deptName(x.dept) + (q.n ? ' ' + q.n : '') + ': 3 つの時間の計を 100% に（いま ' + sumOf(q) + '%）'; }); });
      if (bad) { $(err).textContent = '⚠ ' + bad; setSave('ng', '⚠ 保存していない（割合の計が 100% でない）'); return; }
      if (editMaster('pat', rows, err)) rows.forEach(function (x) { ownCell(x.dept); });
    }
    function revertBtn(k) { return h('button', { type: 'button', class: 'btn sm', text: 'たたき台に戻す', onclick: function () { rows = rows.filter(function (r) { return r.dept !== k; }); editMaster('pat', rows, err); redrawPat(); } }); }
    /** 店で直した部門: 行の終わりを「たたき台に戻す」に替える（表は描き直さない） */
    function ownCell(k) { var tr = tb.querySelector('tr[data-dept="' + k + '"]'), td = tr && tr.lastChild; if (!td || ro() || td.querySelector('button') || tr.classList.contains('lockrow')) return; clear(td); td.appendChild(revertBtn(k)); }
    function redrawPat() { var old = $('card-pat'); if (old) old.parentNode.replaceChild(patCard(), old); }
    function bar(q) {
      var b = h('span', { class: 'patbar', role: 'img', 'aria-label': C.PAT_BANDS.map(function (n, j) { return n + ' ' + q.p[j] + '%'; }).join('・') });
      q.p.forEach(function (v, j) { b.appendChild(h('i', { class: 'b' + j, style: { width: Math.max(0, Math.min(100, v)) + '%' } })); });
      return b;
    }
    function modeSel(d, x) {
      if (d.id === 'reg') return h('span', { class: 'mode wave', title: MODE_HELP, text: C.MODE_NAME.wave });
      return h('select', { class: 'mode ' + x.mode, 'aria-label': d.name + 'の出勤の置き方', title: MODE_HELP, disabled: ro(), onchange: function () { own(d.id).mode = this.value; save(); redrawPat(); } },
        C.MODES.map(function (m) { return h('option', { value: m, text: C.MODE_NAME[m], selected: x.mode === m }); }));
    }
    function startIn(d, x) {
      var so = C.patStartOf(A.ctx, d.id);
      return txt(x.st === null || x.st === undefined ? '' : hm(x.st), function (v, el) {
        v = v.trim(); var t = v ? C.parseHm(v) : null;
        if (v && t === null) { el.classList.add('bad'); $(err).textContent = '⚠ 時刻は 7:00 の形（15分きざみ）・空ける＝' + START_SRC.month + 'かたたき台'; return; }
        el.classList.remove('bad'); $(err).textContent = ''; own(d.id).st = t; save();
      }, { cls: 'tm', label: d.name + 'の始まり（いま ' + hm(so.s) + '・' + START_SRC[so.src] + '）', max: 5, ph: hm(so.s) });
    }
    org.depts.forEach(function (d) {
      if (d.off || !cur[d.id]) return;
      var x = cur[d.id], k = d.id, tog = x.mode === 'together', dis = ro() || !tog;
      (tog ? x.parts : [x.parts[0]]).forEach(function (q, pi) {
        var first = pi === 0, sumEl = h('span', { class: 'patsum' });
        function showSum() { var s = sumOf(q); sumEl.textContent = !tog || s === 100 ? '' : '計 ' + s + '% → 100%'; tr.classList.toggle('patbad', tog && s !== 100); }
        var cells = [h('th', { class: 'stick', scope: 'row' }, first ? [h('span', { class: 'sw', style: { background: d.color } }), d.name] : h('span', { class: 'note', text: d.name }))];
        cells.push(h('td', null, first ? modeSel(d, x) : ''));
        if (first && tog) { var si = startIn(d, x), so = C.patStartOf(A.ctx, k); si.title = '空ける＝' + START_SRC.month + '（無ければたたき台）。いま ' + hm(so.s) + '（' + START_SRC[so.src] + '）'; cells.push(h('td', { class: 'nw' }, si)); }
        else cells.push(h('td'));
        if (!tog) { cells.push(h('td', { colspan: '6', class: 'patoff' })); }
        else {
          cells.push(h('td', null, txt(q.n, function (v) { own(k).parts[pi].n = v.trim(); q.n = v.trim(); save(); }, { cls: 'pn', label: d.name + 'の型の名前', max: 8, disabled: dis, ph: 'なし' })));
          [0, 1, 2].forEach(function (j) {
            cells.push(h('td', { class: 'nw psh' }, numIn(q.p[j], function (v, el) {
              if (!(v !== null && v >= 0 && v <= 100 && Math.round(v) === v)) { el.classList.add('bad'); $(err).textContent = '⚠ 割合は 0〜100 の整数（%）'; return; }
              q.p[j] = v; own(k).parts[pi].p[j] = v; showSum(); var bb = tr.querySelector('.patbar'); if (bb) bb.parentNode.replaceChild(bar(q), bb); save();
            }, { label: d.name + (q.n ? ' ' + q.n : '') + ' ' + C.PAT_BANDS[j] + '（%）', disabled: dis }), '%'));
          });
          cells.push(h('td', { class: 'nw' }, bar(q), sumEl));
          cells.push(h('td', { class: 'nw' }, x.parts.length < 2 ? (first && !dis ? h('button', { type: 'button', class: 'btn sm', text: '2つに分ける', title: '米飯とおかずのように、部門の中で形が違うとき', onclick: function () { var o = own(k); o.parts = [o.parts[0], { n: '', p: o.parts[0].p.slice(), w: 50 }]; o.parts[0].w = 50; save(); redrawPat(); } }) : '')
            : [numIn(q.w, function (v, el) {
              if (!(v !== null && v >= 1 && v <= 99 && Math.round(v) === v)) { el.classList.add('bad'); $(err).textContent = '⚠ 人時のうちの割合は 1〜99 の整数（%）'; return; }
              var o = own(k); o.parts[pi].w = v; o.parts[1 - pi].w = 100 - v; save(); redrawPat();
            }, { label: d.name + (q.n ? ' ' + q.n : '') + 'の人時のうち（%）', disabled: dis }), '%', !first && !dis ? h('button', { type: 'button', class: 'btn sm', text: 'まとめる', title: '1つの型に戻す（上の行の割合）', onclick: function () { var o = own(k); o.parts = [o.parts[0]]; o.parts[0].w = 100; save(); redrawPat(); } }) : null]));
        }
        cells.push(first && k !== 'reg' ? h('td', null, x.own && !ro() ? revertBtn(k) : h('span', { class: 'note', text: x.own ? '店で直した' : 'たたき台' })) : h('td'));
        var tr = h('tr', { 'data-dept': k, class: tog ? null : 'offrow' }, cells);
        showSum();
        tb.appendChild(tr);
      });
    });
    lockRows(tb, true);
    return h('div', { class: 'card', id: 'card-pat' }, h('h3', null, '出勤の置き方と仕事の型 ', info(MODE_HELP + ' ' + PAT_HELP, '出勤の置き方と仕事の型')),
      h('div', { class: 'tw ow' }, h('table', { class: 'mt pat' }, headRow(['部門', '置き方', '始まり', '型', C.PAT_BANDS[0], C.PAT_BANDS[1], C.PAT_BANDS[2], '形（朝→夕）', '人時のうち', '']), tb)));
  }
  // ---- 5 記録
  async function renderLog() {
    var wrap = $('logWrap'); clear(wrap);
    wrap.appendChild(h('p', { class: 'loading' }, h('span', { class: 'spin' }), '読み込み中…'));
    try {
      var r = await callGAS('getLog', { store: A.code });
      clear(wrap);
      var tb = h('tbody');
      r.rows.forEach(function (x) { tb.appendChild(h('tr', null, h('td', { class: 'stick', text: x.at }), h('td', { text: x.who }), h('td', { text: x.op }), h('td', { text: x.target }), h('td', { text: x.summary }))); });
      if (!r.rows.length) tb.appendChild(h('tr', null, h('td', { class: 'stick', text: 'まだありません' }), h('td'), h('td'), h('td'), h('td')));
      wrap.appendChild(h('table', { class: 'mt' }, headRow(['時刻', 'だれ', '何', '対象', '中身']), tb));
    } catch (e) { clear(wrap); wrap.appendChild(h('p', { class: 'err', text: e.message })); }
  }

  // ================================================================ 8 本部応援（全店・本部と管理者・0.4.1）
  // 店が置いた本部応援を、店の表の並びで1店1行。開くとき1往復（getHelp）。行を押すと、その行のすぐ下に日・人・時刻と「この中身で確かめた」。
  // 費用＝時間 × 本部の区分の平均の時給（店の人件費には入れない）。区分の表は管理者だけが直す（書くと自動で保存・saveHqCls）
  function renderHelp() {
    if (A.screen !== 'help' || !seesHelp()) return;
    if (!A.hMonth) A.hMonth = monthDefault();
    if (A.help && A.help.month === A.hMonth) { drawHelp(); loadHelp(true); } else loadHelp();
  }
  function helpSig(r) { return JSON.stringify([r.stores.map(function (s) { return [s.code, s.fp, s.state, s.at]; }), r.hqcls]); }
  async function loadHelp(quiet) {
    var month = A.hMonth;
    if (!quiet) { A.help = null; drawHelp(); }
    try {
      var t0 = performance.now(), r = await callGAS('getHelp', { month: month });
      if (A.hMonth !== month) return;
      var same = !!(A.help && A.help.month === month && helpSig(A.help) === helpSig(r));
      A.help = r;
      if (!quiet || !same) drawHelp();
      mark('本部応援（全店）を読む', performance.now() - t0);
    } catch (e) {
      if (A.hMonth !== month || quiet) return;
      var wrap = $('helpWrap'); clear(wrap);
      if (MB && retryable(e)) MB.error(wrap, { title: '本部応援を読めませんでした', text: e.message, retryLabel: 'もう一度', onRetry: function () { loadHelp(); } });
      else wrap.appendChild(h('div', { class: 'notice', role: 'alert' }, h('div', { text: e.message }), h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn sm', text: 'もう一度', onclick: function () { loadHelp(); } }))));
    }
  }
  function drawHelp() { drawHelpTable(); drawHqCls(); }
  /** 延べ人数＝日ごとの人の数（同じ日に2本の帯でも1人） */
  function helpPeople(rows) { var m = {}; rows.forEach(function (r) { m[r.date + '|' + r.st] = true; }); return Object.keys(m).length; }
  function pctOf(a, b) { return b ? (Math.round(a / b * 1000) / 10).toFixed(1) + '%' : ''; }
  function helpState(s) {
    if (s.state === 'ok') return h('span', { class: 'hst ok', text: '✓ 確かめた ' + (s.at ? Number(s.at.slice(5, 7)) + '/' + Number(s.at.slice(8, 10)) : '') });
    if (s.state === 'changed') return h('span', { class: 'hst chg', text: '! 確かめた後に変わった' });
    if (s.state === 'wait') return h('span', { class: 'hst wait', text: '○ まだ' });
    return h('span', { class: 'hst none', text: 'なし' });
  }
  function drawHelpTable() {
    if (A.screen !== 'help') return;
    var t0 = performance.now(), wrap = $('helpWrap'), sum = $('helpSum');
    $('hLabel').textContent = monLabel(A.hMonth);
    clear(wrap); clear(sum);
    if (!A.help) { wrap.appendChild(h('p', { class: 'loading' }, h('span', { class: 'spin' }), '読み込み中…')); return; }
    var cls = A.help.hqcls.list, tot = { n: 0, w: 0, own: 0, yen: 0, nr: 0, ok: 0, need: 0 }, max = 0;
    var rows = A.help.stores.map(function (s) {
      var y = C.helpYen(s.rows, cls), n = helpPeople(s.rows);
      tot.n += n; tot.w += s.help; tot.own += s.own; tot.yen += y.yen; tot.nr += y.noRate; if (s.help > max) max = s.help;
      if (s.state !== 'none') { tot.need++; if (s.state === 'ok') tot.ok++; }
      return { s: s, y: y, n: n };
    });
    // 初めて開いた月は、まだ確かめていない最初の店を開いておく（見本を兼ねる）
    if (A.hAuto !== A.hMonth) { A.hAuto = A.hMonth; var f = rows.filter(function (x) { return x.s.state === 'wait' || x.s.state === 'changed'; })[0]; A.hSel = f ? f.s.code : null; }
    sum.appendChild(tot.w ? h('span', null, h('b', { text: '全店' }), '　延べ ', h('b', { text: tot.n + '人' }), '・', h('b', { text: H(tot.w) + ' 時間' }), '（全体の人時の ' + pctOf(tot.w, tot.w + tot.own) + '）・費用 ', h('b', { text: C.fmt(tot.yen / 1000, 0) + ' 千円' }), tot.nr ? '（時給が未設定の区分 ' + H(tot.nr) + ' 時間は入れていない）' : '', '・本部の確かめ ', h('b', { class: tot.ok < tot.need ? 'hneed' : '', text: tot.ok + ' / ' + tot.need + ' 店' })) : h('span', { text: 'この月の本部応援は、まだありません。' }));
    var tb = h('tbody');
    rows.forEach(function (x) {
      var s = x.s, on = A.hSel === s.code, none = s.state === 'none';
      tb.appendChild(h('tr', { class: 'hrow' + (on ? ' on' : '') + (none ? ' none' : ''), 'data-code': s.code },
        h('th', { class: 'stick', scope: 'row' }, none ? h('span', { class: 'hsn', text: s.name }) : h('button', { type: 'button', class: 'hsb', 'data-code': s.code, 'aria-expanded': String(on), title: '押すと、日・人・時刻が下に開きます' }, h('span', { class: 'tri', 'aria-hidden': 'true', text: on ? '▼' : '▶' }), s.name)),
        h('td', { class: 'num', text: none ? '' : String(x.n) }),
        h('td', { class: 'hbar' }, none ? null : [h('span', { class: 'hbt' }, h('span', { class: 'hb', style: { width: Math.max(2, Math.round(s.help / (max || 1) * 100)) + '%' } })), h('span', { class: 'hbn', text: H(s.help) })]),
        h('td', { class: 'num', text: none ? '' : pctOf(s.help, s.help + s.own) }),
        h('td', { class: 'num', text: none ? '' : C.fmt(x.y.yen / 1000, 0) + (x.y.noRate ? '（未設定 ' + H(x.y.noRate) + 'h）' : '') }),
        h('td', null, helpState(s))));
      if (on) tb.appendChild(h('tr', { class: 'hdet' }, h('td', { colspan: '6' }, helpDetail(s))));
    });
    if (!rows.length) tb.appendChild(h('tr', null, h('td', { class: 'stick', colspan: '6', text: '見られる店がありません。' })));
    wrap.appendChild(h('table', { class: 'mt htab', id: 'helpTable', 'aria-label': '店ごとの本部応援（' + monLabel(A.hMonth) + '）' }, headRow(['店（押すと開く）', '延べ人数（人）', '時間（h）', '全体の人時のうち', '費用（千円）', '本部の確かめ']), tb));
    mark('本部応援（全店）を描く', performance.now() - t0);
  }
  /** その店の月の本部応援（日・名前・部門・区分・時刻・時間・費用）と「この中身で確かめた」。押した行のすぐ下に出す */
  function helpDetail(s) {
    var cls = A.help.hqcls.list, box = h('div', { class: 'mdp hdp', id: 'helpDetail' }), tb = h('tbody');
    box.appendChild(h('div', { class: 'info' }, h('b', { text: s.name + '　' + monLabel(A.hMonth) + 'の本部応援' }), '　' + s.rows.length + '件・' + H(s.help) + ' 時間'));
    s.rows.forEach(function (r) { tb.appendChild(helpFixRow(s, r, cls)); });
    box.appendChild(h('table', { class: 'hdt' }, h('thead', null, h('tr', null, ['日', '名前', '部門', '区分', '時刻', '時間（h）', '費用（円）', '消す'].map(function (x) { return h('th', { scope: 'col', text: x }); }))), tb));
    box.appendChild(h('p', { class: 'hnote', text: '違っていれば、その行で名前・区分・時刻を直すか消す（すぐ保存・店の週の表にも出る）。店の人の帯は替わりません。' }));
    var act = h('div', { class: 'row' });
    if (s.state === 'ok') act.appendChild(h('span', { class: 'hst ok', text: '✓ この中身で確かめました（' + s.at.slice(5).replace('-', '/') + '）' }));
    else act.appendChild(h('button', { type: 'button', class: 'btn sm pri', id: 'helpOk', text: s.state === 'changed' ? 'この中身で確かめ直す' : 'この中身で確かめた', onclick: function (e) { confirmHelpNow(s, e.currentTarget); } }));
    act.appendChild(h('button', { type: 'button', class: 'btn sm', text: '閉じる', onclick: function () { A.hSel = null; drawHelpTable(); var b = document.querySelector('#helpTable .hsb[data-code="' + s.code + '"]'); if (b) b.focus({ preventScroll: true }); } }));
    box.appendChild(act);
    return box;
  }
  // ---- 本部が本部応援を直す（PO 2026-12-21「違えば本部も直せる」）: 行の中で名前・区分・時刻を替える・消す。替えたらすぐ送る（順に1本ずつ・保存の釦は作らない）
  function slotOpts(lo, hi) { var o = []; for (var t = lo; t <= hi; t++) o.push(h('option', { value: String(t), text: hm(t) })); return o; }
  function helpFixRow(s, r, cls) {
    var ref = { r: r }, k = C.hqClsAt(cls, r.c), y = k.yen === null || k.yen === undefined ? null : r.w / 4 * k.yen, day = C.dayLabel(r.week, r.d), key = r.week + '|' + r.d + '|' + r.st;
    var lo = Math.min(r.s, 20), hi = Math.max(r.e, 92);
    var nm = h('input', { type: 'text', class: 'nmi', maxlength: '20', value: r.n, 'aria-label': day + ' の名前', 'data-hf': key + '|n' });
    var sel = h('select', { 'aria-label': day + ' ' + r.n + ' の区分', 'data-hf': key + '|c' }, cls.map(function (c) { return h('option', { value: c.id, text: c.name }); }));
    sel.value = k.id;
    var t1 = h('select', { class: 'tms', 'aria-label': day + ' ' + r.n + ' の始め', 'data-hf': key + '|s' }, slotOpts(lo, hi - 1)), t2 = h('select', { class: 'tms', 'aria-label': day + ' ' + r.n + ' の終わり', 'data-hf': key + '|e' }, slotOpts(lo + 1, hi));
    t1.value = String(r.s); t2.value = String(r.e);
    var del = h('button', { type: 'button', class: 'btn sm', text: '消す', 'aria-label': day + ' ' + r.n + ' を消す', 'data-hf': key + '|x' });
    function set() {
      var v = { n: nm.value, c: sel.value, s: Number(t1.value), e: Number(t2.value) };
      nm.classList.toggle('bad', !C.cleanText(v.n, 20)); t1.classList.toggle('bad', v.e <= v.s); t2.classList.toggle('bad', v.e <= v.s);
      if (!C.cleanText(v.n, 20)) { toast('名前を入れてください（20 字まで）'); return; }
      if (v.e <= v.s) { toast('終わりは始めより後にしてください'); return; }
      nm.defaultValue = nm.value;   // 送った字＝この欄の元（返事で描き直してよい）
      fixHelpNow(s.code, s.name, ref, 'set', v);
    }
    nm.addEventListener('change', set); sel.addEventListener('change', set); t1.addEventListener('change', set); t2.addEventListener('change', set);
    del.addEventListener('click', function () { fixHelpNow(s.code, s.name, ref, 'del', null); });
    return h('tr', null, h('td', { text: day }), h('td', null, nm), h('td', { text: r.dn }), h('td', null, sel), h('td', { class: 'htm' }, t1, h('span', { text: '〜' }), t2), h('td', { class: 'num', text: H(r.w) }), h('td', { class: 'num', text: y === null ? '未設定' : C.fmt(y, 0) }), h('td', null, del));
  }
  /** 直しを送る（順に1本ずつ・送る時の指紋で）。ref.r＝その帯の今の行（返事で替える＝続けて直しても同じ帯に当たる） */
  function fixHelpNow(code, name, ref, op, v) {
    var month = A.hMonth;
    A.hfN = (A.hfN || 0) + 1; A.hfBusy = true; setSave('busy', '保存中…');
    A.hfQ = (A.hfQ || Promise.resolve()).then(async function () {
      var t0 = performance.now(), cur = A.help && A.help.stores.filter(function (x) { return x.code === code; })[0], r = ref.r;
      try {
        if (!cur || A.hMonth !== month) return;   // 月を替えた（送らない）
        var data = { store: code, month: month, fp: cur.fp, opId: rid('f'), week: r.week, d: r.d, op: op };
        if (op === 'put') data.bar = v; else data.at = { st: r.st, s: r.s, e: r.e };
        if (op === 'set') data.val = v;
        var res = await callGAS('fixHelp', data);
        if (!A.help || A.hMonth !== month) return;
        A.help.stores = A.help.stores.map(function (x) { return x.code === code ? res.store : x; });
        if (op === 'set') ref.r = res.store.rows.filter(function (x) { return x.week === r.week && x.d === r.d && x.st === r.st && x.s === v.s && x.e === v.e; })[0] || r;
        if (op === 'put') ref.r = res.store.rows.filter(function (x) { return x.week === r.week && x.d === r.d && x.st === v.st && x.s === v.s; })[0] || r;
        if (A.code === code && !res.changed && !res.same) { delete A.weeks[r.week]; if (A.week === r.week && !Object.keys(A.dirty).length) loadWeek(r.week); }   // 開いている週の表も今の中身に
        setSave('ok', '✓ 自動保存 ' + nowHm(), 'help');
        var day = C.dayLabel(r.week, r.d);
        if (res.changed) toast('見ている間に、' + name + 'が本部応援を直しました。今の中身にしました。もう一度直してください');
        else if (op === 'del' && res.removed) toast(day + ' の ' + r.n + ' を消しました', { label: '元に戻す', fn: function () { fixHelpNow(code, name, { r: { week: r.week, d: r.d } }, 'put', res.removed); } });
        else if (op === 'put') toast(day + ' の本部応援を戻しました');
        mark('本部応援を直す', performance.now() - t0);
      } catch (e) { setSave('err', '⚠ 保存できませんでした'); toast(e.message); }
      finally { A.hfN--; if (!A.hfN) { A.hfBusy = false; drawHelpKeep(); } }
    });
  }
  /** 直したあと描き直す（いた欄に戻す）。名前を打っている途中なら、打ち終わるまで待つ */
  function drawHelpKeep() {
    var a = document.activeElement, k = a && a.getAttribute ? a.getAttribute('data-hf') : null;
    if (a && a.tagName === 'INPUT' && a.closest('#helpDetail') && a.value !== a.defaultValue) { A.hfLater = true; return; }
    A.hfLater = false; drawHelpTable();
    if (k) { var n = document.querySelector('#helpDetail [data-hf="' + k + '"]'); if (n) n.focus({ preventScroll: true }); }
  }
  async function confirmHelpNow(s, btn) {
    var month = A.hMonth, t0 = performance.now(), label = btn.textContent;
    btn.disabled = true; clear(btn); btn.appendChild(h('span', { class: 'spin' })); btn.appendChild(document.createTextNode('送っています…'));
    try {
      await (A.hfQ || Promise.resolve());   // 直しを送っている間なら、送り終わった中身で確かめる
      var s1 = A.help && A.help.stores.filter(function (x) { return x.code === s.code; })[0];
      if (!s1 || A.hMonth !== month) return;
      s = s1;
      var r = await callGAS('confirmHelp', { store: s.code, month: month, fp: s.fp, opId: rid('h') });
      if (A.hMonth !== month || !A.help) return;
      if (r.changed) {
        A.help.stores = A.help.stores.map(function (x) { return x.code === s.code ? r.store : x; });
        toast('見ている間に、' + s.name + 'が本部応援を直しました。中身を見直してから、もう一度押してください');
      } else { s.state = r.state; s.at = r.at; if (r.fp) s.fp = r.fp; toast(s.name + 'の' + monLabel(month) + 'の本部応援を確かめました'); }
      drawHelpTable();
      var b = document.querySelector('#helpTable .hsb[data-code="' + s.code + '"]'); if (b) b.focus({ preventScroll: true });
      mark('本部応援を確かめる', performance.now() - t0);
    } catch (e) { btn.disabled = false; btn.textContent = label; toast(e.message); }
  }
  $('helpWrap').addEventListener('click', function (e) {
    var tr = e.target.closest('tr.hrow'); if (!tr || tr.classList.contains('none')) return;
    var code = tr.getAttribute('data-code'), t0 = performance.now();
    A.hSel = A.hSel === code ? null : code; drawHelpTable();
    var b = document.querySelector('#helpTable .hsb[data-code="' + code + '"]'); if (b) b.focus({ preventScroll: true });
    var d = $('helpDetail'); if (d) { var rb = d.getBoundingClientRect(); if (rb.bottom > window.innerHeight) d.scrollIntoView({ block: 'nearest' }); }
    mark('本部応援の店を開く', performance.now() - t0);
  });
  $('hPrev').addEventListener('click', function () { pushHist(); A.hMonth = C.addMonths(A.hMonth, -1); A.hSel = null; renderHelp(); });
  $('hNext').addEventListener('click', function () { pushHist(); A.hMonth = C.addMonths(A.hMonth, 1); A.hSel = null; renderHelp(); });

  // ---- 本部の区分と平均の時給（管理者だけが直す・書くと 0.7 秒で自動保存・空きの行に書くと区分が増える・8つまで）
  function hqList() { return A.hcLocal || (A.help ? A.help.hqcls.list : []); }
  function drawHqCls() {
    var wrap = $('hqclsWrap'); if (!wrap) return;
    if (A.hcTyping && wrap.contains(document.activeElement)) return;   // 打っている間は描き直さない（字が途切れる）
    clear(wrap);
    if (!A.help) return;
    var adm = !!(A.boot && A.boot.me.admin), list = hqList(), tb = h('tbody');
    list.forEach(function (c, i) { tb.appendChild(hcRow(c, i, adm)); });
    if (adm && list.length < 8) tb.appendChild(hcRow(null, list.length, adm));
    wrap.appendChild(h('table', { class: 'mt hct', 'aria-label': '本部の区分と平均の時給' }, headRow(['区分', '平均の時給（円・1時間）']), tb));
  }
  function hcRow(c, i, adm) {
    if (!adm) return h('tr', null, h('th', { class: 'stick', scope: 'row', text: c.name }), h('td', { class: 'num', text: c.yen === null || c.yen === undefined ? '未設定' : C.fmt(c.yen, 0) }));
    var nm = h('input', { type: 'text', class: 'nmi', maxlength: '10', value: c ? c.name : '', placeholder: c ? '' : '新しい区分', 'aria-label': c ? '区分の名前' : '新しい区分の名前' });
    var yn = h('input', { type: 'number', class: 'num', min: '0', max: '10000', step: '1', inputmode: 'numeric', value: c && c.yen !== null && c.yen !== undefined ? String(c.yen) : '', placeholder: '未設定', 'aria-label': (c ? c.name : '新しい区分') + 'の平均の時給（円）' });
    function edit() { hcEdit(i, nm.value, yn.value, nm, yn); }
    nm.addEventListener('input', edit); yn.addEventListener('input', edit);
    nm.addEventListener('blur', function () { flushHqCls(); }); yn.addEventListener('blur', function () { flushHqCls(); });
    return h('tr', { class: c ? '' : 'new' }, h('th', { class: 'stick', scope: 'row' }, nm), h('td', null, yn));
  }
  function hcEdit(i, name, yen, nm, yn) {
    var list = hqList().map(function (c) { return Object.assign({}, c); }), t = String(yen).trim();
    var y = t === '' ? null : Number(t);
    if (i >= list.length) { if (!C.cleanText(name, 10)) return; list.push({ id: 'k' + Date.now().toString(36).slice(-7), name: name, yen: y }); }
    else { list[i].name = name; list[i].yen = y; }
    var ck = C.checkHqCls(list);
    nm.classList.toggle('bad', !C.cleanText(name, 10)); yn.classList.toggle('bad', y !== null && !(Number.isInteger(y) && y >= 0 && y <= 10000));
    $('hqclsErr').textContent = ck.ok ? '' : ck.msg;
    A.hcLocal = list; A.hcTyping = true;
    if (!ck.ok) { clearTimeout(A.hcTimer); return; }
    A.hcDirty = true; clearTimeout(A.hcTimer); setSave('busy', '保存を待っています…'); A.hcTimer = setTimeout(flushHqCls, SAVE_WAIT);
    var tr = nm.closest('tr');
    if (tr.classList.contains('new')) {   // 空きの行が区分になった＝次の空きの行を足す（打っている欄はそのまま）
      tr.classList.remove('new'); nm.setAttribute('aria-label', '区分の名前');
      if (list.length < 8) tr.parentNode.appendChild(hcRow(null, list.length, true));
    }
  }
  async function flushHqCls() {
    clearTimeout(A.hcTimer);
    if (!A.hcDirty || A.hcSaving || !A.help) return;
    var ck = C.checkHqCls(A.hcLocal); if (!ck.ok) return;
    A.hcDirty = false; A.hcSaving = true; setSave('busy', '保存中…');
    var t0 = performance.now();
    try {
      var r = await callGAS('saveHqCls', { list: ck.list, ver: A.help.hqcls.ver, opId: rid('k') });
      A.help.hqcls = r.hqcls; if (A.S && A.S.hqcls) A.S.hqcls = r.hqcls;   // 週の表の区分と費用にも
      if (r.conflict) { A.hcLocal = null; A.hcTyping = false; drawHqCls(); toast('ほかの画面で区分が先に直されていました。今の中身にしました'); }
      else if (!A.hcDirty) A.hcLocal = null;
      setSave('ok', '✓ 自動保存 ' + nowHm(), 'cls');
      drawHelpTable();   // 費用を新しい平均の時給で
      mark('区分と平均の時給を保存', performance.now() - t0);
    } catch (e) { A.hcDirty = true; setSave('err', '⚠ 保存できませんでした（入力を続けると自動でもう一度）'); $('hqclsErr').textContent = e.message; }
    finally { A.hcSaving = false; if (A.hcDirty) A.hcTimer = setTimeout(flushHqCls, SAVE_WAIT); }
  }

  // ================================================================ 探す（人・作業・画面。書き方のゆれは共通の部品で吸収）
  var IDX = [];
  function keyOf(t) { return SN ? SN.key(t) : String(t).toLowerCase(); }
  function buildIndex() {
    IDX = [];
    SCREENS.forEach(function (s) { if (screenHidden(s.id)) return; IDX.push({ kind: '画面', label: s.name, go: { screen: s.id } }); s.parts.forEach(function (p) { if ((p[0] === 'card-wages' && !can('money')) || (p[0] === 'dutyBox' && !C.dutyOn(A.ctx || {}, 'sozai') && !canDutyAny())) return; IDX.push({ kind: '段', label: p[1] + '（' + s.name + '）', go: { screen: s.id, part: p[0] } }); }); });
    if (A.ctx) {
      A.ctx.staff.forEach(function (p) { IDX.push({ kind: '人', label: p.name + '（' + p.cls + '）', go: { person: p.id } }); });
      A.ctx.tasks.forEach(function (t) { IDX.push({ kind: '作業', label: t.name, go: { screen: 'staff', part: 'sec-tasks' } }); });
    }
    IDX.forEach(function (it) { it.key = keyOf(it.label); });
  }
  var sq = { list: [], on: -1, t: 0 };
  var qEl = $('q'), sres = $('sres');
  function searchNow() {
    var q = qEl.value.trim(); if (!q) { closeRes(); return; }
    var res = [];
    if (SN) { var terms = SN.terms(q); IDX.forEach(function (it) { if (res.length < 14 && SN.hit(it.key, terms)) res.push(it); }); }
    else { var k = q.toLowerCase(); IDX.forEach(function (it) { if (res.length < 14 && it.key.indexOf(k) >= 0) res.push(it); }); }
    sq.list = res; sq.on = res.length ? 0 : -1; clear(sres);
    if (!res.length) sres.appendChild(h('div', { class: 'none', text: '当たる物がありません' }));
    res.forEach(function (it, i) { sres.appendChild(h('button', { type: 'button', role: 'option', class: i === sq.on ? 'on' : '', onmousedown: function (e) { e.preventDefault(); }, onclick: function () { choose(it); } }, h('span', { class: 'k', text: it.kind }), it.label)); });
    sres.hidden = false; qEl.setAttribute('aria-expanded', 'true');
  }
  function closeRes() { sres.hidden = true; clear(sres); qEl.setAttribute('aria-expanded', 'false'); sq.list = []; sq.on = -1; }
  function choose(it) {
    closeRes(); qEl.value = '';
    var g = it.go;
    if (g.person) {
      if (A.screen !== 'shift') showScreen('shift'); else pushHist();
      var tr = A.rowEls[g.person];
      if (tr) { tr.scrollIntoView({ block: 'center', behavior: 'instant' }); var th = tr.cells[0]; th.classList.remove('hit'); void th.offsetWidth; th.classList.add('hit'); var gp = tr.querySelector('.grip'); if (gp) gp.focus({ preventScroll: true }); }
      else toast('この人は、いまの店の表にいません（やめた人は帯があるときだけ出ます）');
      return;
    }
    var moved = g.screen !== A.screen; if (moved) showScreen(g.screen);
    if (g.part) goPart(g.part, { noPush: moved });
  }
  qEl.addEventListener('input', function () { clearTimeout(sq.t); sq.t = setTimeout(searchNow, 120); });
  qEl.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!sq.list.length) return; sq.on = (sq.on + (e.key === 'ArrowDown' ? 1 : -1) + sq.list.length) % sq.list.length; Array.prototype.forEach.call(sres.querySelectorAll('button'), function (b, i) { b.className = i === sq.on ? 'on' : ''; }); }
    else if (e.key === 'Enter') { e.preventDefault(); if (sq.on >= 0) choose(sq.list[sq.on]); }
    else if (e.key === 'Escape') closeRes();
  });
  qEl.addEventListener('blur', function () { setTimeout(closeRes, 150); });

  // ================================================================ 利用ガイド（本文は窓口から・決まったタグと属性だけ残す・見たい所へ飛ぶ）
  var GOES = { 'shift-band': ['shift', 'band'], 'shift-head': ['shift', 'ghead'], 'shift-body': ['shift', 'gbody'], 'shift-totals': ['shift', 'totals'], 'shift-propose': ['shift', 'propose'], 'shift-views': ['shift', 'views'], 'shift-acts': ['shift', 'acts'], 'shift-copy': ['shift', 'copyBtn'], 'post': ['post', 'postWrap'], 'org': ['store', 'card-org'], 'pat': ['store', 'card-pat'], 'palette': ['shift', 'palette'], 'need': ['need', 'needWrap'], 'tasks': ['staff', 'sec-tasks'], 'people': ['staff', 'sec-people'], 'store': ['store', 'card-store'], 'params': ['store', 'card-params'], 'contract': ['store', 'card-contract'], 'log': ['log', 'logWrap'], 'month': ['month', 'monWrap'], 'flow': ['month', 'flowM', 'monBand'], 'month-import': ['month', 'monImpBtn', 'monBand'], 'month-wish': ['month', 'monMode', 'monBand'], 'month-duty': ['month', 'dutyBox', 'monBand'], 'month-pl': ['month', 'plBox', 'monBand'], 'help': ['help', 'helpWrap', 'helpBand'] };
  var ALLOW = { SECTION: ['id', 'data-role'], H3: ['id'], H4: [], P: ['class'], UL: [], OL: [], LI: [], B: [], STRONG: [], EM: [], SPAN: ['class'], DIV: ['class'], FIGURE: ['class'], FIGCAPTION: [], TABLE: [], THEAD: [], TBODY: [], TR: [], TH: [], TD: [], KBD: [], SMALL: [], BR: [], BUTTON: ['type', 'class', 'data-go'], IMG: ['src', 'alt', 'width', 'height'] };
  // 属性ごとの決まり（無い属性は英数字と - _ 空白の 60 字まで）。画像は本文の guide/〈名前〉.webp だけ（外のアドレス・data: は出さない）。
  // 写真は公開の写しに置かない（0.3.0）: 名前を data-gimg に残し、ログインの後に窓口から受け取って入れる（それまでは同じ大きさの薄い地）
  var ATTR_OK = { 'data-go': function (v) { return Object.prototype.hasOwnProperty.call(GOES, v); }, type: function (v) { return v === 'button'; }, src: function (v) { return /^guide\/[a-z0-9_-]{1,40}\.webp$/.test(v); }, alt: function (v) { return v.length <= 120 && !/[\u0000-\u001f<>]/.test(v); }, width: function (v) { return /^\d{1,4}$/.test(v); }, height: function (v) { return /^\d{1,4}$/.test(v); } };
  function sanitizeGuide(html) {
    var doc = new DOMParser().parseFromString('<div>' + String(html || '') + '</div>', 'text/html');
    function clean(node, out) {
      Array.prototype.forEach.call(node.childNodes, function (n) {
        if (n.nodeType === 3) { out.appendChild(document.createTextNode(n.nodeValue)); return; }
        if (n.nodeType !== 1) return;
        var allow = ALLOW[n.tagName]; if (!allow) { if (n.tagName !== 'SCRIPT' && n.tagName !== 'STYLE') clean(n, out); return; }
        var e = document.createElement(n.tagName.toLowerCase());
        allow.forEach(function (a) { if (!n.hasAttribute(a)) return; var v = n.getAttribute(a); if (ATTR_OK[a] ? !ATTR_OK[a](v) : !/^[A-Za-z0-9 _-]{1,60}$/.test(v)) return; e.setAttribute(a, v); });
        if (e.tagName === 'IMG') { if (!e.getAttribute('src')) return; gimgPrep(e); }
        clean(n, e); out.appendChild(e);
      });
    }
    var frag = document.createDocumentFragment(); clean(doc.body.firstChild, frag); return frag;
  }
  // ---- 利用ガイドの写真（0.3.0）: 節が見えそうになったら窓口に頼む（1回に4枚まで・同じ写真は1回）。受け取った写真はログインの間だけ覚える（ページの中だけ）
  var GIMG = {}, GMISS = {}, gimgAsk = {}, gimgQ = [], gimgObs = null, gimgT = 0;
  function gimgPrep(e) {
    var name = e.getAttribute('src').slice(6), w = Number(e.getAttribute('width')) || 4, hh = Number(e.getAttribute('height')) || 3;
    e.setAttribute('data-gimg', name); e.setAttribute('decoding', 'async');
    if (GIMG[name]) { e.setAttribute('src', GIMG[name]); return; }
    e.setAttribute('src', 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + hh + '"><rect width="100%" height="100%" fill="#f1f5f9"/></svg>'));
    e.classList.add(GMISS[name] ? 'gmiss' : 'gwait');
  }
  function gimgWatch() {
    var imgs = $('gbody2').querySelectorAll('img.gwait');
    if (!imgs.length) return;
    if (!gimgObs) gimgObs = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(function (es) { es.forEach(function (en) { if (en.isIntersecting) { gimgObs.unobserve(en.target); gimgNeed(en.target.getAttribute('data-gimg')); } }); }, { root: $('gbody2'), rootMargin: '900px 0px' }) : null;
    Array.prototype.forEach.call(imgs, function (im) { if (gimgObs) gimgObs.observe(im); else gimgNeed(im.getAttribute('data-gimg')); });
  }
  function gimgNeed(name) {
    if (!name || GIMG[name] || GMISS[name] || gimgAsk[name]) return;
    gimgAsk[name] = true; gimgQ.push(name);
    clearTimeout(gimgT); gimgT = setTimeout(gimgSend, 30);
  }
  function gimgSend() {
    // 4 枚に満たない頼みは、本文で続く写真を足して 4 枚にする（読み進める先を先に受け取る・頼む回数を減らす）
    var order = [];
    Array.prototype.forEach.call($('gbody2').querySelectorAll('img[data-gimg]'), function (im) { var n = im.getAttribute('data-gimg'); if (order.indexOf(n) < 0) order.push(n); });
    while (gimgQ.length) {
      var batch = gimgQ.splice(0, 4), last = Math.max.apply(null, batch.map(function (n) { return order.indexOf(n); }));
      for (var i = last + 1; i < order.length && batch.length < 4; i++) { var n = order[i]; if (!GIMG[n] && !GMISS[n] && !gimgAsk[n]) { gimgAsk[n] = true; batch.push(n); } }
      gimgFetch(batch);
    }
  }
  async function gimgFetch(names) {
    var r = null;
    try { r = await callGAS('getGuideImgs', { names: names }); } catch (_) { r = null; }
    names.forEach(function (n) {
      delete gimgAsk[n];
      var b64 = r && r.imgs && r.imgs[n];
      if (typeof b64 === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(b64) && gimgIsWebp(b64)) GIMG[n] = 'data:image/webp;base64,' + b64;
      else if (r) GMISS[n] = true;   // 置き場に無い・形が違う（このページの間は頼み直さない）。通信の失敗は、次に開いたときに頼み直す
      Array.prototype.forEach.call($('gbody2').querySelectorAll('img[data-gimg]'), function (im) {
        if (im.getAttribute('data-gimg') !== n) return;
        if (GIMG[n]) { im.setAttribute('src', GIMG[n]); im.classList.remove('gwait'); }
        else if (GMISS[n]) { im.classList.remove('gwait'); im.classList.add('gmiss'); }
      });
    });
  }
  function gimgIsWebp(b64) { var h = atob(b64.slice(0, 16)); return h.slice(0, 4) === 'RIFF' && h.slice(8, 12) === 'WEBP'; }
  var guideLoaded = false, guideAt = '';
  async function openGuide(at) {
    var gd = $('gd'); if (!gd.open) gd.showModal();
    $('toGuide').hidden = true;
    if (!guideLoaded) {
      var b0 = $('gbody2'); clear(b0); var gw = MB ? MB.wait(b0, { text: '利用ガイドを読み込んでいます…' }) : null; if (!MB) b0.appendChild(h('p', { class: 'loading' }, h('span', { class: 'spin' }), '読み込み中…'));
      try {
        var r = await callGAS('getGuide', {});
        if (gw) gw.end(); clear(b0); b0.appendChild(sanitizeGuide(r.html));
        if (!seesHelp()) Array.prototype.forEach.call(b0.querySelectorAll('button[data-go="help"]'), function (b) { b.parentNode.removeChild(b); });   // 開けない人に行き先の札を出さない（窓口も役割を確かめる）
        b0.appendChild(h('p', { class: 'ai2', text: '生成物の作成にAIを利用しています。' }));
        guideLoaded = true; buildToc(); gimgWatch();
      } catch (e) { if (gw) gw.end(); clear(b0); if (MB && retryable(e)) MB.error(b0, { title: '利用ガイドを読めませんでした', text: e.message, retryLabel: 'もう一度', onRetry: function () { openGuide(at); } }); else b0.appendChild(h('p', { class: 'err', text: e.message })); return; }
    }
    if (at) { var el = document.getElementById(at); if (el) { $('gbody2').scrollTop = el.offsetTop - 8; spy(at); } }
    if (guideLoaded) gimgWatch();
  }
  function buildToc() {
    var toc = $('gtoc'); clear(toc);
    var secs = $('gbody2').querySelectorAll('section[id]');
    Array.prototype.forEach.call(secs, function (s, i) { var h3 = s.querySelector('h3'); toc.appendChild(h('a', { href: '#' + s.id, 'data-g': s.id, text: (i + 1) + '　' + (h3 ? h3.textContent : s.id), onclick: function (e) { e.preventDefault(); $('gbody2').scrollTop = s.offsetTop - 8; spy(s.id); } })); });
    spy(secs.length ? secs[0].id : '');
  }
  function spy(force) {
    var body = $('gbody2'), cur = force || '';
    if (!force) { var secs = body.querySelectorAll('section[id]'); Array.prototype.forEach.call(secs, function (s) { if (s.offsetTop - body.scrollTop <= 40) cur = s.id; }); if (body.scrollTop + body.clientHeight >= body.scrollHeight - 4 && secs.length) cur = secs[secs.length - 1].id; if (!cur && secs.length) cur = secs[0].id; }
    guideAt = cur;
    Array.prototype.forEach.call($('gtoc').querySelectorAll('a'), function (a) { var on = a.getAttribute('data-g') === cur; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
  }
  $('gbody2').addEventListener('scroll', function () { spy(); });
  $('gbody2').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-go]'); if (!b) return;
    var g = GOES[b.getAttribute('data-go')]; if (!g) return;
    var sec = b.closest('section'); if (sec) guideAt = sec.id;
    $('gd').close();
    A.fromGuide = guideAt;
    var stp = { 'month-import': 'days', 'month-wish': 'days', 'month-duty': 'pos' }[b.getAttribute('data-go')], redo = !!stp && !!A.dept && A.step !== stp;   // 入れる所のある段を開く
    if (redo) { if (!A.month) A.month = monthDefault(); A.step = stp; A.stepKey = flowKey(); }
    if (A.screen !== g[0]) showScreen(g[0]); else { pushHist(); if (redo) drawMonthKeep(); }
    var el = $(g[1]); if (el && el.hidden && g[2]) el = $(g[2]);   // 押せない人・読み込み前は、入る帯へ
    if (el) { el.scrollIntoView({ block: 'center', behavior: 'instant' }); flash(el); }
    $('toGuide').hidden = false;
  });
  $('guideBtn').addEventListener('click', function () { openGuide(); });
  $('gd').addEventListener('close', function () { if (gimgObs) { gimgObs.disconnect(); gimgObs = null; } });
  $('gdClose').addEventListener('click', function () { $('gd').close(); });
  $('toGuide').addEventListener('click', function () { openGuide(A.fromGuide); });

  // ================================================================ 新しい版の知らせ（ver.js を毎回ちがうアドレスで読んで比べる・使っている途中は知らせだけ）
  function verCheck() {
    var s = document.createElement('script');
    s.src = 'ver.js?t=' + Date.now();
    s.onload = s.onerror = function () { s.remove(); };
    window.__shiftVer = function (v) { v = String(v || ''); if (v && v !== APP_BUILD) toast('新しい版があります（' + v + '）', { label: '読み直す', fn: function () { flushAll().then(function () { location.reload(); }); } }); };
    document.head.appendChild(s);
  }
  if (!CFG.dev) document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') verCheck(); });

  // ================================================================ 始め
  window.addEventListener('resize', function () { if (A.screen === 'shift' && A.S) { clearTimeout(A.rz); A.rz = setTimeout(renderShift, 120); } else if (A.screen === 'post' && A.S) sizeWrap('postWrap'); else if (A.screen === 'month' && A.S) sizeWrap('monWrap'); });
  if (!C || !L) { showLogin('画面の部品を読めませんでした。読み込み直してください。'); return; }
  if (CFG.dev) window.__shiftDev = { A: A, render: renderShift, flush: flushAll, sanitizeGuide: sanitizeGuide, setPlans: setPlans, setMemo: setMemo, monKeep: drawMonthKeep };
  showVer();
  resume();
})();
