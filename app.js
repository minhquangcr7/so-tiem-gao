/* Sổ tiệm gạo — app chạy hoàn toàn trên trình duyệt, dữ liệu ở Supabase. */
(() => {
'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const today = () => ymd(new Date());
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };
const nf = (n, d = 1) => (+n || 0).toLocaleString('vi-VN', {maximumFractionDigits: d});
const vnd = n => nf(Math.round(n), 0) + 'đ';
const kk = n => Math.abs(n) >= 1e6 ? nf(n / 1e6, 2) + 'tr' : Math.abs(n) >= 1000 ? nf(n / 1000, 1) + 'k' : nf(n, 0);
const hm = t => { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const dm = s => s.slice(8, 10) + '/' + s.slice(5, 7);
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() :
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = crypto.getRandomValues(new Uint8Array(1))[0] % 16; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
const num = v => { const s = String(v ?? '').replace(/[^\d.,]/g, '').replace(',', '.'); return s === '' ? null : +s; };
const GRP = [['le','Gạo lẻ'],['tam','Tấm'],['nep','Nếp'],['bao','Nguyên bao']];
const uL = p => p.unit === 'bao' ? 'bao' : 'kg';
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};
const SINCE_DAYS = 90;

const S = {
  sb: null, user: null, shops: [], shop: null, role: null,
  prods: [], P: {}, sales: new Map(), purch: new Map(), clos: {}, members: [],
  tab: store.get('tg-tab', 'sell'), all: [], pin: [], taps: {}, cls: {}, clsRev: {}, rev30: {},
  sel: null, mode: null, sh: null, q: store.get('tg-queue', []), flushing: false, ch: null, lastLoad: 0
};
const isOwner = () => S.role === 'owner';

/* ---------------- screens ---------------- */
function screen(id) {
  for (const s of ['boot','scr-auth','scr-onb','scr-app']) $('#' + s).hidden = s !== id;
  if (id !== 'scr-app') hideSheet();
}
function setStatus(t) { $('#status').textContent = t; }
let tT = 0, tAct = null;
function toast(msg, act) {
  $('#toast-t').textContent = msg; tAct = act || null; $('#toast-b').hidden = !act; $('#toast').hidden = false;
  clearTimeout(tT); tT = setTimeout(() => { $('#toast').hidden = true; }, act ? 6000 : 3200);
}
$('#toast-b').onclick = () => { tAct && tAct(); $('#toast').hidden = true; };
function modal(html) { $('#modal-box').innerHTML = html; $('#modal').hidden = false; const f = $('#modal-box input'); f && setTimeout(() => f.focus(), 50); }
function closeModal() { $('#modal').hidden = true; $('#modal-box').innerHTML = ''; }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });

function viErr(e) {
  const m = String(e && (e.message || e.error_description || e) || '');
  if (/Invalid login credentials/i.test(m)) return 'Sai email hoặc mật khẩu.';
  if (/already registered|already been registered/i.test(m)) return 'Email này đã có tài khoản, hãy đăng nhập.';
  if (/Email not confirmed/i.test(m)) return 'Email chưa xác nhận. Mở hộp thư và bấm link xác nhận trước.';
  if (/Password should be at least/i.test(m)) return 'Mật khẩu cần ít nhất 6 ký tự.';
  if (/rate limit|too many/i.test(m)) return 'Thao tác quá nhanh, chờ vài phút rồi thử lại.';
  if (/Failed to fetch|NetworkError|network/i.test(m)) return 'Không có mạng hoặc máy chủ không phản hồi.';
  if (/row-level security/i.test(m)) return 'Tài khoản này không có quyền làm việc đó.';
  return m || 'Có lỗi, thử lại.';
}

/* ---------------- boot ---------------- */
const cfg = window.TG_CONFIG || {};
if (!window.supabase || !cfg.url || /YOUR-/.test(cfg.url + cfg.anonKey)) {
  $('#boot').innerHTML = `<div class="wrap"><div class="empty" style="margin-top:12vh"><h2>Chưa cấu hình máy chủ</h2>
  <p class="note">${!window.supabase ? 'Không tải được thư viện Supabase, kiểm tra mạng.' : 'Mở file <b>config.js</b> và điền URL + anon key của dự án Supabase (xem README).'}</p></div></div>`;
  return;
}
S.sb = window.supabase.createClient(cfg.url, cfg.anonKey, {auth: {persistSession: true, autoRefreshToken: true, detectSessionInUrl: true}});

S.sb.auth.onAuthStateChange((ev, session) => {
  if (ev === 'PASSWORD_RECOVERY') { setTimeout(newPasswordForm, 0); }
  const uid = session && session.user ? session.user.id : null;
  if (ev === 'SIGNED_OUT' || !uid) { if (S.user || ev === 'INITIAL_SESSION' || ev === 'SIGNED_OUT') signedOut(); return; }
  if (S.user && S.user.id === uid) { S.user = session.user; return; }
  S.user = session.user;
  setTimeout(afterLogin, 0);
});

/* ---------------- auth ---------------- */
let authMode = 'in';
function setAuthMode(m) {
  authMode = m;
  $('#a-tab-in').setAttribute('aria-selected', m === 'in'); $('#a-tab-up').setAttribute('aria-selected', m === 'up');
  $('#a-go').textContent = m === 'in' ? 'Đăng nhập' : 'Tạo tài khoản';
  $('#a-pass').autocomplete = m === 'in' ? 'current-password' : 'new-password';
  $('#a-forgot').hidden = m !== 'in'; authMsg('');
}
function authMsg(t, ok) { const m = $('#a-msg'); m.textContent = t; m.className = 'msg ' + (ok ? 'ok' : 'err'); }
$('#a-tab-in').onclick = () => setAuthMode('in');
$('#a-tab-up').onclick = () => setAuthMode('up');
$('#f-auth').addEventListener('submit', async e => {
  e.preventDefault();
  const email = $('#a-email').value.trim(), password = $('#a-pass').value, btn = $('#a-go');
  btn.disabled = true; authMsg('');
  try {
    if (authMode === 'in') {
      const {error} = await S.sb.auth.signInWithPassword({email, password});
      if (error) throw error;
    } else {
      const {data, error} = await S.sb.auth.signUp({email, password, options: {emailRedirectTo: location.origin + location.pathname}});
      if (error) throw error;
      if (!data.session) authMsg('Đã tạo tài khoản. Mở email để bấm link xác nhận, rồi quay lại đăng nhập.', true);
    }
  } catch (err) { authMsg(viErr(err)); }
  btn.disabled = false;
});
$('#a-forgot').onclick = async () => {
  const email = $('#a-email').value.trim();
  if (!email) { authMsg('Nhập email trước rồi bấm Quên mật khẩu.'); return; }
  const {error} = await S.sb.auth.resetPasswordForEmail(email, {redirectTo: location.origin + location.pathname});
  authMsg(error ? viErr(error) : 'Đã gửi link đặt lại mật khẩu vào email.', !error);
};
function newPasswordForm() {
  modal(`<h2>Đặt mật khẩu mới</h2><form class="form" id="npf"><label>Mật khẩu mới<input id="np" type="password" minlength="6" autocomplete="new-password" required></label>
  <button class="btn pri" type="submit">Lưu mật khẩu</button><p class="msg err" id="np-msg"></p></form>`);
  $('#npf').addEventListener('submit', async e => {
    e.preventDefault();
    const {error} = await S.sb.auth.updateUser({password: $('#np').value});
    if (error) $('#np-msg').textContent = viErr(error); else { closeModal(); toast('Đã đổi mật khẩu'); }
  });
}
document.addEventListener('click', async e => {
  if (!e.target.closest('[data-signout]')) return;
  await S.sb.auth.signOut();
});
function signedOut() {
  teardown(); S.user = null; S.shops = []; S.shop = null;
  screen('scr-auth'); setAuthMode('in');
}

/* ---------------- shops ---------------- */
async function afterLogin() {
  screen('boot');
  const {data, error} = await S.sb.from('members').select('role, shops(id,name,cols,rows,scale,door)').eq('user_id', S.user.id);
  if (error) { screen('scr-onb'); onbMsg(viErr(error)); return; }
  S.shops = (data || []).filter(r => r.shops).map(r => ({...r.shops, role: r.role}))
    .sort((a, b) => String(a.name).localeCompare(b.name));
  if (!S.shops.length) { showOnb(); return; }
  const last = store.get('tg-shop', null);
  openShop((S.shops.find(s => s.id === last) || S.shops[0]).id);
}
function showOnb() {
  screen('scr-onb'); $('#onb-who').textContent = 'Đang đăng nhập: ' + (S.user.email || ''); onbMsg('');
}
function onbMsg(t, ok) { const m = $('#onb-msg'); m.textContent = t; m.className = 'msg ' + (ok ? 'ok' : 'err'); }
$('#f-new').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('#n-name').value.trim(), seed = $('#n-seed').checked, btn = e.submitter || e.target.querySelector('button');
  if (!name) return; btn.disabled = true; onbMsg('Đang tạo tiệm…', true);
  const {data: sid, error} = await S.sb.rpc('create_shop', {p_name: name});
  if (error) { btn.disabled = false; onbMsg(viErr(error)); return; }
  if (seed && Array.isArray(window.TG_SEED)) {
    const rows = window.TG_SEED.map(p => ({...p, shop_id: sid}));
    const {error: e2} = await S.sb.from('products').insert(rows);
    if (e2) toast('Tạo tiệm xong nhưng chưa nạp được hàng mẫu: ' + viErr(e2));
  }
  btn.disabled = false; store.set('tg-shop', sid); $('#n-name').value = '';
  await afterLogin();
});
$('#f-join').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = e.submitter || e.target.querySelector('button'); btn.disabled = true; onbMsg('');
  const {data: sid, error} = await S.sb.rpc('join_shop', {p_code: $('#j-code').value});
  btn.disabled = false;
  if (error) { onbMsg(viErr(error)); return; }
  store.set('tg-shop', sid); $('#j-code').value = '';
  await afterLogin();
});
$('#shop-pick').addEventListener('change', e => openShop(e.target.value));

async function openShop(id) {
  teardown();
  const sh = S.shops.find(s => s.id === id); if (!sh) return;
  S.shop = sh; S.role = sh.role; store.set('tg-shop', id);
  document.body.classList.toggle('staff', !isOwner());
  $('#shop-name').textContent = sh.name;
  const pick = $('#shop-pick');
  pick.hidden = S.shops.length < 2;
  pick.innerHTML = S.shops.map(s => `<option value="${esc(s.id)}"${s.id === id ? ' selected' : ''}>${esc(s.name)}</option>`).join('');
  screen('scr-app'); show(S.tab); setStatus('Đang tải dữ liệu…');
  try { await loadAll(); subscribe(); flush(); }
  catch (err) { setStatus('Không tải được dữ liệu: ' + viErr(err)); }
}
function teardown() {
  if (S.ch) { S.sb.removeChannel(S.ch); S.ch = null; }
  S.prods = []; S.P = {}; S.sales = new Map(); S.purch = new Map(); S.clos = {}; S.members = []; S.all = []; S.pin = [];
  S.sel = null; S.mode = null; S.loaded = false;
}

/* ---------------- load + realtime ---------------- */
async function fetchAll(build) {
  const out = [];
  for (let a = 0; ; a += 1000) {
    const {data, error} = await build().range(a, a + 999);
    if (error) throw error;
    out.push(...data); if (data.length < 1000) break;
  }
  return out;
}
const toSale = r => ({id: r.id, p: r.product_id, t: Date.parse(r.t), d: r.day, q: r.q == null ? null : +r.q, pr: +r.pr || 0});
const toPur = r => ({id: r.id, p: r.product_id, t: Date.parse(r.t), d: r.day, q: +r.q || 0, cost: r.cost == null ? null : +r.cost});
const toProd = r => ({...r, price: +r.price || 0, cost: r.cost == null ? null : +r.cost, stock: +r.stock || 0,
  countedAt: r.counted_at ? Date.parse(r.counted_at) : 0, lastDiff: r.last_diff == null ? null : +r.last_diff});

async function loadAll() {
  const sid = S.shop.id, since = daysAgo(SINCE_DAYS);
  const [shop, prods, sales, purch, clos, mem] = await Promise.all([
    S.sb.from('shops').select('*').eq('id', sid).single(),
    fetchAll(() => S.sb.from('products').select('*').eq('shop_id', sid).order('ord').order('id')),
    fetchAll(() => S.sb.from('sales').select('id,product_id,t,day,q,pr').eq('shop_id', sid).gte('day', since).order('t').order('id')),
    fetchAll(() => S.sb.from('purchases').select('id,product_id,t,day,q,cost').eq('shop_id', sid).gte('day', since).order('t').order('id')),
    S.sb.from('closings').select('*').eq('shop_id', sid).gte('day', since),
    S.sb.from('members').select('user_id,role,email,created_at').eq('shop_id', sid)
  ]);
  if (shop.error) throw shop.error;
  if (sid !== (S.shop && S.shop.id)) return;
  Object.assign(S.shop, shop.data);
  S.prods = prods.map(toProd);
  S.sales = new Map(sales.map(r => [r.id, toSale(r)]));
  S.purch = new Map(purch.map(r => [r.id, toPur(r)]));
  S.clos = {}; for (const c of (clos.data || [])) S.clos[c.day] = {...c, cash: +c.cash};
  S.members = mem.data || [];
  replayQueue();
  S.loaded = true; S.lastLoad = Date.now();
  setStatus(S.q.length ? `${S.q.length} thao tác chờ gửi` : 'Đã đồng bộ');
  schedule();
}
// Áp lại các thao tác chưa gửi lên dữ liệu vừa tải, để màn hình không "mất" lượt bán khi mạng chập chờn
function replayQueue() { for (const o of S.q) if (o.shop === S.shop.id) applyLocal(o); }

function subscribe() {
  const sid = S.shop.id, f = 'shop_id=eq.' + sid;
  const ch = S.sb.channel('shop-' + sid);
  const tbl = (table, fn) => {
    ch.on('postgres_changes', {event: 'INSERT', schema: 'public', table, filter: f}, p => fn('ins', p.new));
    ch.on('postgres_changes', {event: 'UPDATE', schema: 'public', table, filter: f}, p => fn('upd', p.new));
    ch.on('postgres_changes', {event: 'DELETE', schema: 'public', table}, p => fn('del', p.old));
  };
  tbl('sales', (k, r) => { if (k === 'del') S.sales.delete(r.id); else S.sales.set(r.id, toSale(r)); schedule(); });
  tbl('purchases', (k, r) => { if (k === 'del') S.purch.delete(r.id); else S.purch.set(r.id, toPur(r)); schedule(); });
  tbl('products', (k, r) => {
    if (k === 'del') S.prods = S.prods.filter(p => p.id !== r.id);
    else { const np = toProd(r), i = S.prods.findIndex(p => p.id === r.id); if (i < 0) S.prods.push(np); else S.prods[i] = np; }
    schedule();
  });
  ch.on('postgres_changes', {event: '*', schema: 'public', table: 'closings', filter: f}, p => { if (p.new && p.new.day) { S.clos[p.new.day] = {...p.new, cash: +p.new.cash}; schedule(); } });
  ch.on('postgres_changes', {event: 'UPDATE', schema: 'public', table: 'shops', filter: 'id=eq.' + sid}, p => { Object.assign(S.shop, p.new); $('#shop-name').textContent = S.shop.name; schedule(); });
  let first = true;
  ch.subscribe(st => {
    if (st === 'SUBSCRIBED') { if (!first && S.shop) loadAll().catch(() => {}); first = false; if (!S.q.length) setStatus('Đã đồng bộ điện thoại và laptop'); }
    else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') setStatus('Mất kết nối thời gian thực, đang thử lại…');
  });
  S.ch = ch;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S.shop && S.loaded && Date.now() - S.lastLoad > 60000) { loadAll().catch(() => {}); flush(); }
});
addEventListener('online', () => flush());
setInterval(() => { if (S.q.length) flush(); }, 15000);

/* ---------------- write queue (chịu được mất mạng) ---------------- */
function applyLocal(o) {
  const r = o.row || {};
  if (o.table === 'sales') {
    if (o.op === 'insert') S.sales.set(r.id, toSale(r));
    else if (o.op === 'update' && S.sales.has(o.id)) S.sales.set(o.id, {...S.sales.get(o.id), q: o.fields.q == null ? null : +o.fields.q});
    else if (o.op === 'delete') S.sales.delete(o.id);
  } else if (o.table === 'purchases') {
    if (o.op === 'insert') S.purch.set(r.id, toPur(r)); else if (o.op === 'delete') S.purch.delete(o.id);
  } else if (o.table === 'products') {
    if (o.op === 'insert') S.prods.push(toProd(r));
    else if (o.op === 'update') { const i = S.prods.findIndex(p => p.id === o.id); if (i >= 0) S.prods[i] = toProd({...rawProd(S.prods[i]), ...o.fields}); }
  } else if (o.table === 'closings' && o.op === 'upsert') S.clos[r.day] = {...r, cash: +r.cash};
  else if (o.table === 'shops' && o.op === 'update') Object.assign(S.shop, o.fields);
}
function rawProd(p) { const {countedAt, lastDiff, ...r} = p; return r; }
function write(o) {
  o.shop = S.shop.id; applyLocal(o); S.q.push(o); store.set('tg-queue', S.q); schedule(); flush();
}
const transient = e => !e.code || e.code === 'PGRST301' || e.code === 'PGRST302' || /fetch|network/i.test(e.message || '');
async function flush() {
  if (S.flushing || !S.user || !S.q.length) { renderPending(); return; }
  S.flushing = true;
  try {
    while (S.q.length) {
      const o = S.q[0], t = S.sb.from(o.table); let r;
      try {
        if (o.op === 'insert') r = await t.insert(o.row);
        else if (o.op === 'upsert') r = await t.upsert(o.row);
        else if (o.op === 'update') r = await t.update(o.fields).eq(o.key || 'id', o.id);
        else r = await t.delete().eq(o.key || 'id', o.id);
      } catch (err) { r = {error: {message: String(err)}}; }
      const e = r.error;
      if (e && !(o.op === 'insert' && e.code === '23505')) {
        if (transient(e)) break;
        S.q.shift(); toast('Không lưu được: ' + viErr(e));
      } else S.q.shift();
      store.set('tg-queue', S.q);
    }
  } finally { S.flushing = false; renderPending(); }
}
function renderPending() {
  if (!S.shop) return;
  if (S.q.length) setStatus(`${S.q.length} thao tác chờ gửi (mất mạng?) · tự gửi lại`);
  else if (/chờ gửi/.test($('#status').textContent)) setStatus('Đã đồng bộ');
}

/* ---------------- derive ---------------- */
function derive() {
  const P = {}; for (const p of S.prods) P[p.id] = p; S.P = P;
  const all = []; for (const x of S.sales.values()) if (P[x.p]) all.push({...x});
  const sum = {}, cnt = {};
  for (const x of all) if (x.q > 0) { sum[x.p] = (sum[x.p] || 0) + x.q; cnt[x.p] = (cnt[x.p] || 0) + 1; }
  S.avg = id => cnt[id] ? sum[id] / cnt[id] : (P[id] && P[id].unit === 'bao' ? 1 : 2);
  for (const x of all) { x.e = x.q > 0 ? x.q : S.avg(x.p); x.pr = x.pr || P[x.p].price || 0; x.rev = x.e * x.pr; const c = P[x.p].cost; x.gp = c > 0 ? (x.pr - c) * x.e : null; }
  all.sort((a, b) => a.t - b.t); S.all = all;
  S.pin = [...S.purch.values()].sort((a, b) => a.t - b.t);
  const d30 = daysAgo(29), taps = {}, rev = {};
  for (const x of all) if (x.d >= d30) { taps[x.p] = (taps[x.p] || 0) + 1; rev[x.p] = (rev[x.p] || 0) + x.rev; }
  S.taps = taps; S.rev30 = rev; S.cls = abc(taps); S.clsRev = abc(rev);
  const first = all.length ? all[0].d : today();
  const span = Math.max(1, Math.min(14, Math.round((new Date(today()) - new Date(first)) / 864e5) + 1));
  const d14 = daysAgo(13), dem = {};
  for (const x of all) if (x.d >= d14) dem[x.p] = (dem[x.p] || 0) + x.e;
  S.daily = id => (dem[id] || 0) / span; S.span = span;
}
function abc(m) {
  const ids = S.prods.filter(p => !p.archived).map(p => p.id).sort((a, b) => (m[b] || 0) - (m[a] || 0));
  const tot = ids.reduce((s, i) => s + (m[i] || 0), 0), o = {}; if (!tot) return o;
  let c = 0; for (const i of ids) { const prev = c / tot; c += m[i] || 0; o[i] = !(m[i] > 0) ? 'C' : prev < .8 ? 'A' : prev < .95 ? 'B' : 'C'; }
  return o;
}
function stockOf(p) {
  const t0 = p.countedAt || 0; let s = +p.stock || 0;
  for (const x of S.pin) if (x.p === p.id && x.t > t0) s += x.q;
  for (const x of S.all) if (x.p === p.id && x.t > t0) s -= x.e;
  return s;
}
function oldestLot(p, stock) {
  let left = stock; const lots = S.pin.filter(x => x.p === p.id && x.q > 0).reverse();
  for (const x of lots) { left -= x.q; if (left <= 0) return x.t; }
  return lots.length ? lots[lots.length - 1].t : null;
}
const live = () => S.prods.filter(p => !p.archived);
const byOrd = (a, b) => (a.ord ?? 999) - (b.ord ?? 999) || String(a.name).localeCompare(b.name);

/* ---------------- tabs / render ---------------- */
function show(tab) {
  S.tab = tab; store.set('tg-tab', tab);
  for (const b of document.querySelectorAll('nav.tabs button')) b.setAttribute('aria-selected', b.dataset.tab === tab);
  for (const v of ['sell','close','stock','stats','map','shop']) $('#v-' + v).hidden = v !== tab;
  if (tab !== 'sell') hideSheet();
  render();
}
document.querySelector('nav.tabs').addEventListener('click', e => { const b = e.target.closest('button[data-tab]'); b && show(b.dataset.tab); });
let raf = 0;
function schedule() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; derive(); render(); }); }
function render() {
  if (!S.shop) return;
  const td = today(), tx = S.all.filter(x => x.d === td);
  $('#today').textContent = tx.length ? `Hôm nay: ${tx.length} lượt · ước ${vnd(tx.reduce((s, x) => s + x.rev, 0))}` : 'Hôm nay: chưa có lượt bán';
  ({sell: rSell, close: rClose, stock: rStock, stats: rStats, map: rMap, shop: rShop})[S.tab]();
}
function emptyProds() {
  return `<div class="empty"><h2>Chưa có mặt hàng nào</h2><p class="note">${isOwner() ? 'Thêm các loại gạo tiệm đang bán, mỗi thùng hoặc mỗi loại bao là một ô.' : 'Chờ chủ tiệm thêm mặt hàng.'}</p>${isOwner() ? `<div class="row" style="justify-content:center">${Array.isArray(window.TG_SEED) ? `<button class="btn grn" data-act="seed">Nạp ${window.TG_SEED.length} loại gạo mẫu</button>` : ''}<button class="btn pri" data-act="new">+ Thêm mặt hàng</button></div>` : ''}</div>`;
}

/* ---------------- SELL ---------------- */
function rSell() {
  const el = $('#sell-body');
  if (!S.loaded) return;
  if (!live().length) { el.innerHTML = emptyProds(); return; }
  const td = today(), cnt = {}; for (const x of S.all) if (x.d === td) cnt[x.p] = (cnt[x.p] || 0) + 1;
  let h = '';
  for (const [g, gl] of GRP) {
    const ps = live().filter(p => (p.grp || 'le') === g).sort(byOrd); if (!ps.length) continue;
    h += `<div class="grp">${gl}</div><div class="tiles">` + ps.map(p => `<button class="tile${S.sh && S.sh.p === p.id ? ' flash' : ''}" data-sell="${esc(p.id)}"><b>${esc(p.name)}</b><span class="pr">${kk(p.price)}<small>/${uL(p)}</small></span>${cnt[p.id] ? `<i class="c">${cnt[p.id]}</i>` : ''}</button>`).join('') + `</div>`;
  }
  const rec = S.all.filter(x => x.d === td).slice(-12).reverse();
  h += `<h2>Lượt bán gần nhất</h2>` + (rec.length ? `<div class="list">` + rec.map(x => { const p = S.P[x.p]; return `<div class="li"><span><span class="t">${hm(x.t)}</span> · <b>${esc(p.name)}</b></span><span class="row">${x.q > 0 ? `<span class="tag ok">${nf(x.q, 2)} ${uL(p)} · ${kk(x.rev)}</span>` : `<span class="tag warn">chưa ghi số lượng</span>`}<button class="btn sm" data-edit="${esc(x.id)}">${x.q > 0 ? 'Sửa' : 'Ghi'}</button></span></div>`; }).join('') + `</div>`
    : `<p class="note">Chạm vào ô gạo mỗi khi bán. Chọn số kg nếu kịp, bỏ qua nếu đang đông khách.</p>`);
  el.innerHTML = h;
}
$('#sell-body').addEventListener('click', e => {
  const t = e.target.closest('[data-sell]'); if (t) return sell(t.dataset.sell);
  const ed = e.target.closest('[data-edit]');
  if (ed) { const x = S.sales.get(ed.dataset.edit); if (x) openSheet(x.id, true); }
});
function sell(pid) {
  const p = S.P[pid]; if (!p) return;
  const id = uuid(), now = new Date();
  write({op: 'insert', table: 'sales', row: {id, shop_id: S.shop.id, product_id: pid, t: now.toISOString(), day: ymd(now), q: null, pr: p.price}});
  try { navigator.vibrate && navigator.vibrate(12); } catch (e) {}
  openSheet(id);
}
let shT = 0;
function openSheet(id, edit) {
  const x = S.sales.get(id); if (!x) return; const p = S.P[x.p]; if (!p) return;
  S.sh = {id, p: x.p};
  $('#sh-name').textContent = p.name;
  $('#sh-t').textContent = (edit ? 'Sửa lượt ' : 'Đã ghi 1 lượt · ') + hm(x.t);
  const opts = p.unit === 'bao' ? [[1,'1 bao'],[2,'2 bao'],[3,'3 bao'],[5,'5 bao']]
    : [[1,'1kg'],[2,'2kg'],[3,'3kg'],[5,'5kg'],[10,'10kg'],[-10000,'10k'],[-20000,'20k'],[-50000,'50k'],[-100000,'100k']];
  $('#sh-btns').innerHTML = opts.map(([v, l]) => `<button data-q="${v}" class="${v < 0 ? 'm' : ''}">${l}</button>`).join('');
  $('#sh-in').value = ''; $('#sh-in').placeholder = p.unit === 'bao' ? 'Số bao khác' : 'Số kg khác';
  $('#sheet').hidden = false; armSheet(); schedule();
}
function armSheet() { clearTimeout(shT); shT = setTimeout(hideSheet, 9000); }
function hideSheet() { clearTimeout(shT); $('#sheet').hidden = true; if (S.sh) { S.sh = null; schedule(); } }
function setQty(q) {
  const sh = S.sh; if (!sh) return; const p = S.P[sh.p];
  if (!(q > 0)) { toast('Số lượng chưa đúng'); return; }
  q = Math.round(q * 100) / 100;
  write({op: 'update', table: 'sales', id: sh.id, fields: {q}});
  toast(`Đã ghi ${nf(q, 2)} ${uL(p)} ${p.name}`); hideSheet();
}
$('#sh-btns').addEventListener('click', e => {
  const b = e.target.closest('[data-q]'); if (!b || !S.sh) return;
  const v = +b.dataset.q, x = S.sales.get(S.sh.id), pr = (x && x.pr) || S.P[S.sh.p].price || 1;
  setQty(v < 0 ? (-v) / pr : v);
});
$('#sh-in').addEventListener('focus', () => clearTimeout(shT));
$('#sh-in').addEventListener('keydown', e => { if (e.key === 'Enter') setQty(num($('#sh-in').value)); });
$('#sh-ok').onclick = () => setQty(num($('#sh-in').value));
$('#sh-x').onclick = hideSheet;
$('#sh-undo').onclick = () => {
  const sh = S.sh; if (!sh) return; const x = S.sales.get(sh.id); hideSheet(); if (!x) return;
  write({op: 'delete', table: 'sales', id: sh.id});
  toast('Đã xóa lượt bán', () => write({op: 'insert', table: 'sales', row: {id: uuid(), shop_id: S.shop.id, product_id: x.p, t: new Date(x.t).toISOString(), day: x.d, q: x.q, pr: x.pr}}));
};

/* ---------------- CLOSE ---------------- */
$('#cl-date').value = today();
$('#cl-date').addEventListener('change', () => { const c = S.clos[$('#cl-date').value]; $('#cl-cash').value = c ? c.cash : ''; rClose(); });
$('#cl-save').onclick = () => {
  const d = $('#cl-date').value, cash = parseFloat($('#cl-cash').value.replace(/[^\d]/g, ''));
  if (!d || !(cash >= 0)) { toast('Nhập số tiền thực thu'); return; }
  write({op: 'upsert', table: 'closings', row: {shop_id: S.shop.id, day: d, cash, at: new Date().toISOString()}});
  toast('Đã lưu chốt sổ ' + dm(d));
};
function rClose() {
  const d = $('#cl-date').value || today(), tx = S.all.filter(x => x.d === d), el = $('#close-body');
  if (document.activeElement !== $('#cl-cash') && !$('#cl-cash').value && S.clos[d]) $('#cl-cash').value = S.clos[d].cash;
  if (!tx.length) { el.innerHTML = `<p class="note" style="margin-top:16px">Ngày ${dm(d)} chưa có lượt bán nào.</p>`; return; }
  const g = {}; for (const x of tx) { const r = g[x.p] || (g[x.p] = {n: 0, rec: 0, e: 0, rev: 0}); r.n++; if (x.q > 0) r.rec++; r.e += x.e; r.rev += x.rev; }
  const est = tx.reduce((s, x) => s + x.rev, 0), recN = tx.filter(x => x.q > 0).length, cl = S.clos[d];
  let diff = '';
  if (cl) {
    const dd = cl.cash - est, pc = est ? dd / est * 100 : 0, c = Math.abs(pc) <= 5 ? 'ok' : Math.abs(pc) <= 15 ? 'warn' : 'bad';
    diff = `<div class="kpi"><span>Thực thu so với ước tính</span><b>${dd >= 0 ? '+' : ''}${kk(dd)}</b><span class="tag ${c}">${nf(pc, 1)}% · ${c === 'ok' ? 'khớp' : c === 'warn' ? 'lệch vừa' : 'lệch nhiều, có thể quên chạm'}</span></div>`;
  }
  const rows = Object.entries(g).sort((a, b) => b[1].rev - a[1].rev);
  el.innerHTML = `<div class="kpis" style="margin-top:16px">
  <div class="kpi"><span>Doanh thu ước tính</span><b>${vnd(est)}</b></div>
  <div class="kpi"><span>Số lượt bán</span><b>${tx.length}</b><span>${recN} lượt có ghi số lượng (${nf(recN / tx.length * 100, 0)}%)</span></div>
  ${cl ? `<div class="kpi"><span>Thực thu đã nhập</span><b>${vnd(cl.cash)}</b></div>` : ''}${diff}</div>
  <h3>Theo từng loại</h3><div class="tw"><table class="stack"><thead><tr><th>Loại gạo</th><th>Lượt</th><th>Có ghi</th><th>Lượng (ước)</th><th>Tiền (ước)</th></tr></thead><tbody>${rows.map(([id, r]) => { const p = S.P[id]; return `<tr><td>${esc(p.name)}</td><td>${r.n}</td><td>${r.rec}</td><td>${nf(r.e, 1)} ${uL(p)}</td><td>${vnd(r.rev)}</td></tr>`; }).join('')}</tbody></table></div>
  <p class="note">Lượt không ghi số lượng được tính theo lượng trung bình mỗi lần của loại đó. Ghi càng nhiều lượt, con số càng sát.</p>`;
}

/* ---------------- STOCK ---------------- */
$('#st-q').addEventListener('input', () => rStock());
function rStock() {
  const el = $('#stock-body'); if (!S.loaded) return;
  if (!live().length) { el.innerHTML = emptyProds(); return; }
  const q = $('#st-q').value.trim().toLowerCase(), own = isOwner();
  const rows = live().filter(p => !q || String(p.name).toLowerCase().includes(q)).map(p => {
    const st = stockOf(p), dd = S.daily(p.id), lead = +p.lead || 2, rop = dd * (lead + 1), cover = dd > 0 ? st / dd : null;
    const lot = st > 0 ? oldestLot(p, st) : null, age = lot ? Math.floor((Date.now() - lot) / 864e5) : null;
    return {p, st, dd, cover, age, need: dd > 0 && st <= rop};
  }).sort((a, b) => (b.need - a.need) || byOrd(a.p, b.p));
  const need = rows.filter(r => r.need).length;
  el.innerHTML = `<p style="margin:12px 0">${need ? `<span class="tag bad">${need} loại cần nhập</span> ` : ''}<span class="mut">Nhu cầu tính trên ${S.span} ngày gần nhất. Điểm đặt hàng = nhu cầu/ngày × (số ngày chờ hàng + 1 ngày dự phòng).</span></p>
  <div class="tw"><table class="stack"><thead><tr><th>Mặt hàng</th><th>Tồn (ước)</th><th>Bán/ngày</th><th>Đủ bán</th><th>Hàng tồn từ</th><th>Nhóm</th><th></th></tr></thead><tbody>${rows.map(r => { const p = r.p, u = uL(p);
  return `<tr><td>${esc(p.name)}${p.chk ? ' <span class="tag warn">xem lại giá</span>' : ''}${r.need ? ' <span class="tag bad">cần nhập</span>' : ''}<div class="mut">${kk(p.price)}/${u}${own && p.cost > 0 ? ' · vốn ' + kk(p.cost) : ''}</div></td><td>${nf(r.st, 1)} ${u}${p.lastDiff ? `<div class="mut">kiểm kê lệch ${p.lastDiff > 0 ? '+' : ''}${nf(p.lastDiff, 1)}</div>` : ''}</td><td>${r.dd ? nf(r.dd, 1) + ' ' + u : '–'}</td><td>${r.cover != null ? `${nf(Math.max(0, r.cover), 1)} ngày` : '–'}</td><td>${r.age != null ? `<span class="${r.age > 30 ? 'tag warn' : ''}">${r.age} ngày</span>` : '–'}</td><td>${S.cls[p.id] ? `<span class="cls c${S.cls[p.id]}">${S.cls[p.id]}</span>` : '–'}</td><td><div class="row" style="justify-content:flex-end"><button class="btn sm" data-act="in" data-id="${esc(p.id)}">Nhập</button>${own ? `<button class="btn sm" data-act="count" data-id="${esc(p.id)}">Kiểm kê</button><button class="btn sm" data-act="edit" data-id="${esc(p.id)}">Sửa</button>` : ''}</div></td></tr>`; }).join('')}</tbody></table></div>
  <p class="note">"Hàng tồn từ" là ngày nhập của lô cũ nhất còn trong thùng (theo FIFO). Trên 30 ngày nên bán trước hoặc kiểm tra ẩm mốc, mọt.</p>`;
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const p = S.P[b.dataset.id], a = b.dataset.act;
  if (a === 'new' && isOwner()) prodForm(null);
  else if (a === 'edit' && p && isOwner()) prodForm(p);
  else if (a === 'in' && p) inForm(p);
  else if (a === 'count' && p && isOwner()) countForm(p);
  else if (a === 'close') closeModal();
  else if (a === 'seed' && isOwner()) seedProducts(b);
});
async function seedProducts(btn) {
  if (!Array.isArray(window.TG_SEED) || live().length) return;
  btn.disabled = true; btn.textContent = 'Đang nạp…';
  const {error} = await S.sb.from('products').insert(window.TG_SEED.map(p => ({...p, shop_id: S.shop.id})));
  if (error) { btn.disabled = false; btn.textContent = 'Thử nạp lại'; toast('Chưa nạp được: ' + viErr(error)); return; }
  await loadAll(); toast('Đã nạp ' + window.TG_SEED.length + ' loại gạo mẫu');
}
function prodForm(p) {
  const v = p || {name: '', grp: 'le', unit: 'kg', price: '', cost: '', pack: '', lead: 2, note: ''};
  modal(`<h2>${p ? 'Sửa mặt hàng' : 'Thêm mặt hàng'}</h2><form class="form" id="pf">
  <label>Tên gạo<input id="f-name" value="${esc(v.name)}" required maxlength="120"></label>
  <div class="two"><label>Nhóm<select id="f-grp">${GRP.map(([g, l]) => `<option value="${g}"${(v.grp || 'le') === g ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
  <label>Đơn vị bán<select id="f-unit"><option value="kg"${v.unit !== 'bao' ? ' selected' : ''}>kg (bán lẻ)</option><option value="bao"${v.unit === 'bao' ? ' selected' : ''}>bao</option></select></label></div>
  <div class="two"><label>Giá bán / đơn vị (đ)<input id="f-price" inputmode="numeric" value="${esc(v.price)}"></label>
  <label>Giá vốn / đơn vị (đ)<input id="f-cost" inputmode="numeric" value="${esc(v.cost ?? '')}" placeholder="để tính lãi"></label></div>
  <div class="two"><label>Bao nặng (kg)<input id="f-pack" inputmode="decimal" value="${esc(v.pack ?? '')}" placeholder="nếu bán bao"></label>
  <label>Số ngày chờ hàng về<input id="f-lead" inputmode="numeric" value="${esc(v.lead ?? 2)}"></label></div>
  <label>Ghi chú<input id="f-note" value="${esc(v.note ?? '')}"></label>
  <div class="row"><button class="btn grn" type="submit">Lưu</button><button class="btn" type="button" data-act="close">Hủy</button>${p ? `<button class="btn" type="button" id="f-del" style="margin-left:auto;color:var(--red)">Ngừng bán</button>` : ''}</div></form>`);
  $('#pf').addEventListener('submit', e => {
    e.preventDefault();
    const d = {name: $('#f-name').value.trim(), grp: $('#f-grp').value, unit: $('#f-unit').value, price: num($('#f-price').value) || 0,
      cost: num($('#f-cost').value), pack: num($('#f-pack').value), lead: Math.round(num($('#f-lead').value) ?? 2), note: $('#f-note').value.trim(), chk: false};
    if (!d.name) { toast('Cần có tên gạo'); return; }
    if (p) write({op: 'update', table: 'products', id: p.id, fields: d});
    else write({op: 'insert', table: 'products', row: {...d, id: uuid(), shop_id: S.shop.id, stock: 0, pos: null, ord: S.prods.length + 1}});
    closeModal(); toast('Đã lưu ' + d.name);
  });
  if (p) $('#f-del').onclick = e => {
    if (e.target.dataset.sure) { write({op: 'update', table: 'products', id: p.id, fields: {archived: true, pos: null}}); closeModal(); toast('Đã ngừng bán ' + p.name + ' (lịch sử vẫn giữ)'); }
    else { e.target.dataset.sure = 1; e.target.textContent = 'Chạm lần nữa để xác nhận'; }
  };
}
function inForm(p) {
  const u = uL(p), own = isOwner();
  modal(`<h2>Nhập hàng: ${esc(p.name)}</h2><form class="form" id="inf">
  <div class="two"><label>Số lượng (${u})<input id="i-q" inputmode="decimal" required></label>
  ${own ? `<label>Giá nhập / ${u} (đ)<input id="i-c" inputmode="numeric" value="${esc(p.cost ?? '')}"></label>` : ''}</div>
  ${u === 'kg' ? `<p class="note">Nhập theo bao thì đổi ra kg, ví dụ 4 bao 25kg = 100.</p>` : ''}
  <div class="row"><button class="btn grn" type="submit">Ghi nhập hàng</button><button class="btn" type="button" data-act="close">Hủy</button></div></form>`);
  $('#inf').addEventListener('submit', e => {
    e.preventDefault();
    const q = num($('#i-q').value), c = own ? num($('#i-c').value) : null;
    if (!(q > 0)) { toast('Nhập số lượng'); return; }
    const now = new Date();
    write({op: 'insert', table: 'purchases', row: {id: uuid(), shop_id: S.shop.id, product_id: p.id, t: now.toISOString(), day: ymd(now), q, cost: c > 0 ? c : null}});
    if (own && c > 0 && c !== p.cost) write({op: 'update', table: 'products', id: p.id, fields: {cost: c}});
    closeModal(); toast(`Đã nhập ${nf(q, 1)} ${u} ${p.name}`);
  });
}
function countForm(p) {
  const u = uL(p), est = stockOf(p);
  modal(`<h2>Kiểm kê: ${esc(p.name)}</h2><p class="note">Máy đang ước còn <b>${nf(est, 1)} ${u}</b>. Cân thực tế rồi nhập số thật.</p><form class="form" id="cf">
  <label>Tồn thực tế (${u})<input id="c-q" inputmode="decimal" required></label>
  <div class="row"><button class="btn grn" type="submit">Lưu kiểm kê</button><button class="btn" type="button" data-act="close">Hủy</button></div></form>`);
  $('#cf').addEventListener('submit', e => {
    e.preventDefault();
    const q = num($('#c-q').value); if (!(q >= 0)) { toast('Nhập số tồn thực tế'); return; }
    const diff = Math.round((q - est) * 10) / 10;
    write({op: 'update', table: 'products', id: p.id, fields: {stock: q, counted_at: new Date().toISOString(), last_diff: p.countedAt ? diff : 0}});
    closeModal(); toast(p.countedAt ? `Lệch ${diff > 0 ? '+' : ''}${nf(diff, 1)} ${u} so với ước tính` : 'Đã lưu tồn đầu kỳ');
  });
}

/* ---------------- STATS ---------------- */
function rStats() {
  const el = $('#stats-body'); if (!S.loaded) return;
  if (!S.all.length) { el.innerHTML = `<div class="empty"><h2>Chưa có dữ liệu bán</h2><p class="note">Sau khoảng 1–2 tuần chạm ghi lượt bán, trang này sẽ cho biết loại nào bán chạy, giờ nào đông khách và nên nhập loại nào nhiều.</p></div>`; return; }
  const own = isOwner(), d7 = daysAgo(6), w = S.all.filter(x => x.d >= d7), rev7 = w.reduce((s, x) => s + x.rev, 0);
  const gp = w.filter(x => x.gp != null), gp7 = gp.reduce((s, x) => s + x.gp, 0), gpRev = gp.reduce((s, x) => s + x.rev, 0);
  const days = []; for (let i = 13; i >= 0; i--) { const d = daysAgo(i); days.push({d, r: S.all.filter(x => x.d === d).reduce((s, x) => s + x.rev, 0), c: S.clos[d] ? S.clos[d].cash : null}); }
  const mx = Math.max(1, ...days.map(x => Math.max(x.r, x.c || 0)));
  const d30 = daysAgo(29), hrs = Array(24).fill(0); for (const x of S.all) if (x.d >= d30) hrs[new Date(x.t).getHours()]++;
  const H = []; for (let h = 6; h <= 21; h++) H.push(h); const hmx = Math.max(1, ...H.map(h => hrs[h]));
  const peak = H.reduce((a, b) => hrs[b] > hrs[a] ? b : a, 6);
  const totT = Object.values(S.taps).reduce((s, v) => s + v, 0);
  const ps = [...live()].sort((a, b) => (S.taps[b.id] || 0) - (S.taps[a.id] || 0)); let cum = 0;
  const gp30 = {}; for (const x of S.all) if (x.d >= d30 && x.gp != null) gp30[x.p] = (gp30[x.p] || 0) + x.gp;
  const nA = ps.filter(p => S.cls[p.id] === 'A').length;
  el.innerHTML = `<h2>${nA ? `${nA} loại gạo chiếm 80% số lượt bán` : 'Tổng quan bán hàng'}</h2>
  <div class="kpis"><div class="kpi"><span>Doanh thu ước 7 ngày</span><b>${kk(rev7)}</b></div>
  <div class="kpi"><span>Lượt bán 7 ngày</span><b>${w.length}</b><span>${nf(w.filter(x => x.q > 0).length / Math.max(1, w.length) * 100, 0)}% có ghi số lượng</span></div>
  ${own ? `<div class="kpi"><span>Lãi gộp ước 7 ngày</span><b>${gp.length ? kk(gp7) : '–'}</b><span>${gp.length ? `biên ${nf(gp7 / Math.max(1, gpRev) * 100, 1)}% trên hàng có giá vốn` : 'nhập giá vốn ở tab Kho'}</span></div>` : ''}
  <div class="kpi"><span>Giờ đông nhất (30 ngày)</span><b>${peak}h–${peak + 1}h</b></div></div>
  <div class="split"><div><h3>Doanh thu 14 ngày</h3><p class="legend"><span><i class="dot" style="background:var(--red)"></i>ước tính</span><span><i class="dot" style="background:var(--grn)"></i>thực thu đã chốt</span></p><div class="bars">${days.map(x => `<div class="bar"><span>${dm(x.d)}</span><span class="tr"><span class="f" style="width:${x.r / mx * 100}%"></span>${x.c != null ? `<span class="f g" style="width:${x.c / mx * 100}%"></span>` : ''}</span><span class="v">${x.r ? kk(x.r) : '–'}${x.c != null ? ` / ${kk(x.c)}` : ''}</span></div>`).join('')}</div></div>
  <div><h3>Lượt bán theo giờ (30 ngày)</h3><div class="hrs">${H.map(h => `<div title="${h}h: ${hrs[h]} lượt" style="height:${hrs[h] / hmx * 100}%"></div>`).join('')}</div><div class="hrl">${H.map(h => `<span>${h % 3 === 0 ? h : ''}</span>`).join('')}</div><p class="note">Giờ cao điểm nên có sẵn gạo nhóm A trong thùng, tránh phải xé bao lúc đông khách.</p></div></div>
  <h3>Phân tích ABC 30 ngày</h3>
  <p class="note">Xếp theo số lượt lấy hàng: quyết định chỗ đặt thùng. Cột nhóm theo tiền: quyết định nên nhập nhiều loại nào.</p>
  <div class="tw"><table class="stack"><thead><tr><th>Loại gạo</th><th>Lượt</th><th>% lũy kế</th><th>Nhóm (lượt)</th><th>Doanh thu</th><th>Nhóm (tiền)</th>${own ? '<th>Lãi gộp</th>' : ''}</tr></thead><tbody>${ps.map(p => { const t = S.taps[p.id] || 0; cum += t; return `<tr><td>${esc(p.name)}</td><td>${t}</td><td>${totT ? nf(cum / totT * 100, 0) + '%' : '–'}</td><td>${S.cls[p.id] ? `<span class="cls c${S.cls[p.id]}">${S.cls[p.id]}</span>` : '–'}</td><td>${kk(S.rev30[p.id] || 0)}</td><td>${S.clsRev[p.id] ? `<span class="cls c${S.clsRev[p.id]}">${S.clsRev[p.id]}</span>` : '–'}</td>${own ? `<td>${gp30[p.id] != null ? kk(gp30[p.id]) : '–'}</td>` : ''}</tr>`; }).join('')}</tbody></table></div>`;
}

/* ---------------- MAP ---------------- */
const rc = i => [Math.floor(i / S.shop.cols), i % S.shop.cols];
const dist = (a, b) => { const [r1, c1] = rc(a), [r2, c2] = rc(b); return Math.abs(r1 - r2) + Math.abs(c1 - c2); };
function rMap() {
  const el = $('#map-body'), {cols, rows, scale, door} = S.shop, n = cols * rows, own = isOwner();
  if (document.activeElement !== $('#m-cols')) $('#m-cols').value = cols;
  if (document.activeElement !== $('#m-rows')) $('#m-rows').value = rows;
  $('#map-note').textContent = own ? 'Chạm một ô hàng rồi chạm chỗ mới để dời (chạm ô có hàng để đổi chỗ hai thùng). Màu theo số lượt lấy 30 ngày: đỏ nhóm A, vàng nhóm B. Ô viền dày là chồng bao.' : 'Sơ đồ do chủ tiệm sắp xếp. Màu theo số lượt lấy 30 ngày: đỏ nhóm A, vàng nhóm B.';
  if (!S.loaded) return;
  const at = {}; for (const p of live()) if (p.pos != null && p.pos < n && p.pos !== scale && p.pos !== door && !at[p.pos]) at[p.pos] = p;
  const placed = new Set(Object.values(at).map(p => p.id)), tray = live().filter(p => !placed.has(p.id)).sort(byOrd);
  let g = '';
  for (let i = 0; i < n; i++) {
    if (i === scale) { g += `<button class="cell scale" data-cell="${i}">Cân</button>`; continue; }
    if (i === door) { g += `<button class="cell door" data-cell="${i}">Cửa</button>`; continue; }
    const p = at[i];
    g += p ? `<button class="cell p ${S.cls[p.id] || ''}${p.unit === 'bao' ? ' bao' : ''}${S.sel === p.id ? ' sel' : ''}" data-cell="${i}" data-pid="${esc(p.id)}"><b>${esc(p.name)}</b><span>${S.taps[p.id] || 0} lượt</span></button>` : `<button class="cell" data-cell="${i}" aria-label="Ô trống"></button>`;
  }
  const sug = suggest(at), tot = Object.values(S.taps).reduce((s, v) => s + v, 0);
  el.innerHTML = `<div class="mapw"><div class="map" style="grid-template-columns:repeat(${cols},76px)">${g}</div></div>
  <div class="legend"><span><span class="cls cA">A</span> lấy nhiều nhất</span><span><span class="cls cB">B</span> trung bình</span><span><span class="cls cC">C</span> ít</span><span>Khoảng cách tính theo số ô đi bộ tới cân</span></div>
  ${tray.length ? `<h3>Chưa xếp vào sơ đồ (${tray.length})</h3><div class="row">${tray.map(p => `<button class="btn sm${S.sel === p.id ? ' grn' : ''}" data-tray="${esc(p.id)}">${esc(p.name)}</button>`).join('')}</div>` : ''}
  <h2>Gợi ý sắp xếp</h2>
  ${tot < 50 ? `<p class="note">Mới có ${tot} lượt bán trong 30 ngày. Cần khoảng 50 lượt trở lên thì gợi ý mới đáng tin.</p>` : ''}
  ${sug.length ? `<div class="list">${sug.map((s, k) => `<div class="li"><span>${s.txt}</span>${own ? `<button class="btn sm grn" data-swap="${k}">Đổi chỗ</button>` : ''}</div>`).join('')}</div>` : tot ? `<p class="note">Các thùng nhóm A đã nằm gần cân, chưa cần đổi.</p>` : ''}
  <h3>Nguyên tắc</h3><div class="list">
  <div class="li">Thùng nhóm A đặt sát cân: mỗi lượt bán là một lần múc, đi ít bước nhất.</div>
  <div class="li">Bao 25kg xếp tầng thấp, gần cửa: đỡ khiêng xa khi giao cho khách.</div>
  <div class="li">Nhập lô mới thì đổ xuống dưới hoặc để sau, bán lô cũ trước (FIFO), gạo để lâu dễ ẩm mốc, mọt.</div>
  <div class="li">Cám, thức ăn chăn nuôi để khu riêng, cách thùng gạo, tránh ám mùi và côn trùng.</div></div>`;
  S.sug = sug;
}
function suggest(at) {
  const out = [], {scale, door} = S.shop;
  for (const [kind, ref, lbl] of [['kg', scale, 'cân'], ['bao', door, 'cửa']]) {
    const ps = Object.values(at).filter(p => (p.unit === 'bao') === (kind === 'bao'));
    const cells = ps.map(p => p.pos).sort((a, b) => dist(a, ref) - dist(b, ref));
    const rk = [...ps].sort((a, b) => (S.taps[b.id] || 0) - (S.taps[a.id] || 0));
    rk.forEach((p, i) => {
      if (S.cls[p.id] !== 'A') return; const ideal = cells[i], gain = dist(p.pos, ref) - dist(ideal, ref);
      if (gain < 2) return; const q = at[ideal]; if (!q || q.id === p.id || S.cls[q.id] === 'A') return;
      if (out.some(o => o.a.id === q.id || o.b.id === q.id || o.a.id === p.id)) return;
      out.push({a: p, b: q, txt: `Đưa <b>${esc(p.name)}</b> (${S.taps[p.id] || 0} lượt) vào chỗ <b>${esc(q.name)}</b> (${S.taps[q.id] || 0} lượt), gần ${lbl} hơn ${gain} ô`});
    });
  }
  return out.slice(0, 6);
}
function movePos(a, b, cell) {
  if (b) { const pa = a.pos; write({op: 'update', table: 'products', id: a.id, fields: {pos: b.pos}}); write({op: 'update', table: 'products', id: b.id, fields: {pos: pa ?? null}}); }
  else write({op: 'update', table: 'products', id: a.id, fields: {pos: cell}});
}
function saveShop(fields) { write({op: 'update', table: 'shops', id: S.shop.id, fields}); }
$('#map-body').addEventListener('click', e => {
  if (!isOwner()) return;
  const sw = e.target.closest('[data-swap]');
  if (sw) { const s = S.sug[+sw.dataset.swap]; if (s) { movePos(s.a, s.b); toast('Đã đổi chỗ ' + s.a.name + ' và ' + s.b.name); } return; }
  const tr = e.target.closest('[data-tray]');
  if (tr) { S.sel = S.sel === tr.dataset.tray ? null : tr.dataset.tray; S.mode = null; $('#map-hint').textContent = S.sel ? 'Chạm một ô trống để đặt ' + S.P[S.sel].name : ''; rMap(); return; }
  const c = e.target.closest('[data-cell]'); if (!c) return; const i = +c.dataset.cell, {scale, door} = S.shop;
  if (S.mode) {
    if (i === scale || i === door || c.dataset.pid) { toast('Chọn một ô trống'); return; }
    saveShop({[S.mode]: i}); S.mode = null; $('#map-hint').textContent = ''; rMap(); return;
  }
  if (c.dataset.pid && !S.sel) { S.sel = c.dataset.pid; $('#map-hint').textContent = 'Đã chọn ' + S.P[S.sel].name + '. Chạm chỗ mới để dời.'; rMap(); return; }
  if (S.sel) {
    if (i === scale || i === door) { toast('Ô này là cân hoặc cửa'); return; }
    const a = S.P[S.sel], b = c.dataset.pid ? S.P[c.dataset.pid] : null; S.sel = null; $('#map-hint').textContent = '';
    if (a && (!b || b.id !== a.id)) movePos(a, b, i); else rMap();
  }
});
$('#mv-scale').onclick = () => { S.mode = 'scale'; S.sel = null; $('#map-hint').textContent = 'Chạm ô trống để đặt cân'; rMap(); };
$('#mv-door').onclick = () => { S.mode = 'door'; S.sel = null; $('#map-hint').textContent = 'Chạm ô trống để đặt cửa'; rMap(); };
$('#m-size').onclick = () => {
  const c = Math.min(16, Math.max(3, parseInt($('#m-cols').value) || 9)), r = Math.min(16, Math.max(2, parseInt($('#m-rows').value) || 6));
  const remap = i => { const [rr, cc] = rc(i); return Math.min(rr, r - 1) * c + Math.min(cc, c - 1); };
  const moves = [];
  for (const p of live()) if (p.pos != null) { const [rr, cc] = rc(p.pos); const np = rr < r && cc < c ? rr * c + cc : null; if (np !== p.pos) moves.push([p.id, np]); }
  const f = {cols: c, rows: r, scale: remap(S.shop.scale), door: remap(S.shop.door)};
  saveShop(f); for (const [id, np] of moves) write({op: 'update', table: 'products', id, fields: {pos: np}});
};

/* ---------------- SHOP (tiệm, thành viên, mã mời) ---------------- */
function rShop() {
  const el = $('#shop-body'), own = isOwner(), me = S.user && S.user.id;
  if (document.activeElement && el.contains(document.activeElement)) return;
  const mem = [...S.members].sort((a, b) => (a.role === 'owner' ? 0 : 1) - (b.role === 'owner' ? 0 : 1));
  el.innerHTML = `<h2>${esc(S.shop.name)}</h2>
  <p class="mut">Bạn đang đăng nhập: <b>${esc(S.user.email || '')}</b> · vai trò <b>${own ? 'chủ tiệm' : 'nhân viên'}</b></p>
  <div class="split"><div>
    ${own ? `<form class="form card" id="f-rename"><h3 style="margin:0">Tên tiệm</h3><input id="r-name" value="${esc(S.shop.name)}" maxlength="120"><button class="btn" type="submit">Đổi tên</button></form>` : ''}
    <h3>Thành viên (${mem.length})</h3>
    <div class="list">${mem.map(m => `<div class="li"><span><b>${esc(m.email || 'Không rõ email')}</b>${m.user_id === me ? ' (bạn)' : ''}<br><span class="mut">${m.role === 'owner' ? 'Chủ tiệm' : 'Nhân viên'}</span></span>${own && m.user_id !== me ? `<button class="btn sm" data-kick="${esc(m.user_id)}">Xóa khỏi tiệm</button>` : ''}</div>`).join('')}</div>
    ${own ? `<h3>Mời người vào tiệm</h3><p class="note">Tạo mã rồi gửi qua Zalo. Người được mời mở web, đăng ký tài khoản, nhập mã là vào tiệm. Mỗi mã dùng 1 lần, hạn 7 ngày.</p>
    <div class="row"><button class="btn grn" data-invite="staff">Tạo mã cho nhân viên</button><button class="btn" data-invite="owner">Tạo mã cho đồng chủ tiệm</button></div><div id="inv-out"></div>
    <p class="note">Nhân viên: bán hàng, chốt sổ, nhập hàng. Không sửa giá, không xem giá vốn và lãi, không dời sơ đồ.</p>` : ''}
  </div><div>
    <h3>Dữ liệu</h3>
    <div class="row"><button class="btn" id="exp-sales">Tải lịch sử bán (CSV, mở bằng Excel)</button></div>
    <p class="note">Gồm ${S.sales.size} lượt bán trong ${SINCE_DAYS} ngày gần nhất.</p>
    <h3>Tiệm khác</h3>
    <div class="row"><button class="btn" id="go-onb">Tạo tiệm mới / nhập mã mời khác</button></div>
    <h3>Tài khoản</h3>
    <div class="row"><button class="btn" id="chg-pass">Đổi mật khẩu</button><button class="btn" data-signout>Đăng xuất</button>${!own ? `<button class="btn" id="leave" style="color:var(--red)">Rời tiệm</button>` : ''}</div>
  </div></div>`;
  const rn = $('#f-rename');
  if (rn) rn.addEventListener('submit', e => { e.preventDefault(); const n = $('#r-name').value.trim(); if (n) { saveShop({name: n}); $('#shop-name').textContent = n; toast('Đã đổi tên tiệm'); } });
}
$('#shop-body').addEventListener('click', async e => {
  const inv = e.target.closest('[data-invite]');
  if (inv) {
    inv.disabled = true;
    const {data, error} = await S.sb.rpc('create_invite', {p_shop: S.shop.id, p_role: inv.dataset.invite});
    inv.disabled = false;
    if (error) { toast(viErr(error)); return; }
    const role = inv.dataset.invite === 'owner' ? 'đồng chủ tiệm' : 'nhân viên';
    $('#inv-out').innerHTML = `<div class="card" style="margin-top:10px"><span class="mut">Mã mời ${role}</span><div class="code">${esc(data)}</div><p class="note">Gửi kèm link: <b>${esc(location.origin + location.pathname)}</b></p></div>`;
    return;
  }
  const kick = e.target.closest('[data-kick]');
  if (kick) {
    if (!kick.dataset.sure) { kick.dataset.sure = 1; kick.textContent = 'Chạm lần nữa để xóa'; return; }
    const {error} = await S.sb.from('members').delete().eq('shop_id', S.shop.id).eq('user_id', kick.dataset.kick);
    if (error) toast(viErr(error)); else { S.members = S.members.filter(m => m.user_id !== kick.dataset.kick); rShop(); toast('Đã xóa thành viên'); }
    return;
  }
  if (e.target.id === 'go-onb') { teardown(); showOnb(); return; }
  if (e.target.id === 'chg-pass') { newPasswordForm(); return; }
  if (e.target.id === 'leave') {
    if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = 'Chạm lần nữa để rời'; return; }
    const {error} = await S.sb.from('members').delete().eq('shop_id', S.shop.id).eq('user_id', S.user.id);
    if (error) toast(viErr(error)); else { store.set('tg-shop', null); S.user = {...S.user}; afterLogin(); }
    return;
  }
  if (e.target.id === 'exp-sales') exportCsv();
});
function exportCsv() {
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const lines = [['Ngày','Giờ','Loại gạo','Số lượng ghi','Đơn vị','Lượng ước tính','Đơn giá','Tiền ước tính'].map(q).join(',')];
  for (const x of S.all) { const p = S.P[x.p]; lines.push([x.d, hm(x.t), p.name, x.q ?? '', uL(p), x.e.toFixed(2), x.pr, Math.round(x.rev)].map(q).join(',')); }
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], {type: 'text/csv;charset=utf-8'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'ban-hang-' + today() + '.csv';
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/* bảng .stack: gắn nhãn cột cho từng ô để hiển thị dạng thẻ trên điện thoại */
new MutationObserver(() => {
  for (const c of document.querySelectorAll('.stack td:not([data-l])')) { let i = 0, p = c; while ((p = p.previousElementSibling)) i += p.colSpan; c.dataset.l = c.closest('table').rows[0].cells[i]?.textContent || ''; }
}).observe(document.body, {childList: true, subtree: true});
})();
