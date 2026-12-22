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
const dmy = s => s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4);
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() :
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = crypto.getRandomValues(new Uint8Array(1))[0] % 16; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
const num = v => { const s = String(v ?? '').replace(/[^\d.,]/g, '').replace(',', '.'); return s === '' ? null : +s; };
const money = v => { const s = String(v ?? '').replace(/[^\d]/g, ''); return s === '' ? null : +s; };
const GRP = [['le','Gạo lẻ'],['tam','Tấm'],['nep','Nếp'],['bao','Nguyên bao']];
const PAY = {cash: 'Tiền mặt', bank: 'Chuyển khoản', debt: 'Ghi nợ'};
const PAYS = {cash: 'TM', bank: 'CK', debt: 'Nợ'};
const uL = p => p.unit === 'bao' ? 'bao' : 'kg';
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
  keys() { try { return Object.keys(localStorage); } catch (e) { return []; } }
};
const SINCE_DAYS = 90;

const S = {
  sb: null, user: null, shops: [], shop: null, role: null,
  prods: [], P: {}, sales: new Map(), purch: new Map(), clos: {}, members: [],
  cus: new Map(), dpay: new Map(), counts: new Map(),
  tab: store.get('tg-tab', 'sell'), sellMode: store.get('tg-mode', 'quick'), per: 'day', rep: null,
  all: [], pin: [], taps: {}, cls: {}, clsRev: {}, rev30: {}, bal: {},
  sel: null, mode: null, sh: null, cart: [], ck: null,
  q: store.get('tg-queue', []), flushing: false, ch: null, lastLoad: 0,
  offline: false, offlineAuth: false, needMigrate: false
};
const isOwner = () => S.role === 'owner';

/* ---------------- screens ---------------- */
function screen(id) {
  for (const s of ['boot','scr-auth','scr-onb','scr-app']) $('#' + s).hidden = s !== id;
  if (id !== 'scr-app') { hideSheet(); $('#cart').hidden = true; }
}
function setStatus(t) { $('#status').textContent = t; }
let tT = 0, tAct = null;
function toast(msg, act) {
  $('#toast-t').textContent = msg; tAct = act || null; $('#toast-b').hidden = !act; $('#toast').hidden = false;
  clearTimeout(tT); tT = setTimeout(() => { $('#toast').hidden = true; }, act ? 6000 : 3500);
}
$('#toast-b').onclick = () => { tAct && tAct(); $('#toast').hidden = true; };
function modal(html) { $('#modal-box').innerHTML = html; $('#modal').hidden = false; $('#cart').hidden = true; }
function closeModal() { $('#modal').hidden = true; $('#modal-box').innerHTML = ''; S.ck = null; renderCart(); }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });

const isNet = e => !!e && (!e.code || /fetch|network|Load failed/i.test(e.message || ''));
const isSchemaErr = e => !!e && (['42703','42P01','PGRST204','PGRST205','PGRST200'].includes(e.code) || /does not exist|Could not find/i.test(e.message || ''));
function viErr(e) {
  const m = String(e && (e.message || e.error_description || e) || '');
  if (/Invalid login credentials/i.test(m)) return 'Sai email hoặc mật khẩu.';
  if (/already registered|already been registered/i.test(m)) return 'Email này đã có tài khoản, hãy đăng nhập.';
  if (/Email not confirmed/i.test(m)) return 'Email chưa xác nhận. Mở hộp thư và bấm link xác nhận trước.';
  if (/Password should be at least/i.test(m)) return 'Mật khẩu cần ít nhất 6 ký tự.';
  if (/rate limit|too many/i.test(m)) return 'Thao tác quá nhanh, chờ vài phút rồi thử lại.';
  if (/Failed to fetch|NetworkError|network|Load failed/i.test(m)) return 'Không có mạng hoặc máy chủ không phản hồi.';
  if (/row-level security|permission denied/i.test(m)) return 'Tài khoản này không có quyền làm việc đó.';
  return m || 'Có lỗi, thử lại.';
}

/* ---------------- boot ---------------- */
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
const cfg = window.TG_CONFIG || {};
if (!window.supabase || !cfg.url || /YOUR-/.test(cfg.url + cfg.anonKey)) {
  $('#boot').innerHTML = `<div class="wrap"><div class="empty" style="margin-top:12vh"><h2>${!window.supabase ? 'Không tải được thư viện' : 'Chưa cấu hình máy chủ'}</h2>
  <p class="note">${!window.supabase ? 'Kiểm tra mạng rồi mở lại. Sau lần mở đầu tiên có mạng, web sẽ mở được cả khi mất mạng.' : 'Mở file <b>config.js</b> và điền URL + anon key của dự án Supabase (xem README).'}</p></div></div>`;
  return;
}
S.sb = window.supabase.createClient(cfg.url, cfg.anonKey, {auth: {persistSession: true, autoRefreshToken: true, detectSessionInUrl: true}});
const hasToken = () => store.keys().some(k => /^sb-.*-auth-token$/.test(k));

S.sb.auth.onAuthStateChange((ev, session) => {
  if (ev === 'PASSWORD_RECOVERY') setTimeout(newPasswordForm, 0);
  const u = session && session.user;
  if (!u) {
    if (ev === 'SIGNED_OUT') { signedOut(); return; }
    // Mở web khi mất mạng: phiên đăng nhập chưa làm mới được nhưng vẫn còn -> dùng dữ liệu lưu trên máy
    const cached = store.get('tg-user', null);
    if (cached && hasToken()) { if (!S.user) { S.user = cached; S.offlineAuth = true; setTimeout(afterLogin, 0); } return; }
    if (!S.user || ev === 'INITIAL_SESSION') signedOut();
    return;
  }
  store.set('tg-user', {id: u.id, email: u.email});
  if (S.user && S.user.id === u.id) {
    S.user = u;
    if (S.offlineAuth) { S.offlineAuth = false; if (S.shop) loadAll().then(subscribeOnce).catch(() => {}); flush(); }
    return;
  }
  S.user = u; S.offlineAuth = false;
  setTimeout(afterLogin, 0);
});
addEventListener('online', () => {
  if (S.offlineAuth) S.sb.auth.refreshSession().catch(() => {});
  else if (S.shop && S.offline) loadAll().then(subscribeOnce).catch(() => {});
  flush();
});
setInterval(() => { if (S.offlineAuth && navigator.onLine) S.sb.auth.refreshSession().catch(() => {}); }, 30000);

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
  if (S.q.length) { toast(`Còn ${S.q.length} thao tác chưa gửi lên máy chủ. Chờ có mạng rồi hãy đăng xuất.`); return; }
  await S.sb.auth.signOut();
});
function signedOut() {
  teardown(); S.user = null; S.shops = []; S.shop = null; S.offlineAuth = false;
  store.del('tg-user');
  for (const k of store.keys()) if (/^tg-(snap|shops|cart)-/.test(k)) store.del(k);
  screen('scr-auth'); setAuthMode('in');
}

/* ---------------- shops ---------------- */
async function afterLogin() {
  screen('boot');
  let shops = null;
  if (!S.offlineAuth) {
    const {data, error} = await S.sb.from('members').select('role, shops(id,name,cols,rows,scale,door)').eq('user_id', S.user.id);
    if (!error) {
      shops = (data || []).filter(r => r.shops).map(r => ({...r.shops, role: r.role})).sort((a, b) => String(a.name).localeCompare(b.name));
      store.set('tg-shops-' + S.user.id, shops);
    } else if (!isNet(error)) { screen('scr-onb'); onbMsg(viErr(error)); return; }
  }
  if (!shops) shops = store.get('tg-shops-' + S.user.id, null);
  if (!shops) {
    $('#boot').innerHTML = `<div class="wrap"><div class="empty" style="margin-top:12vh"><h2>Chưa có mạng</h2><p class="note">Máy này chưa lưu dữ liệu tiệm. Mở lại khi có mạng.</p></div></div>`;
    return;
  }
  S.shops = shops;
  if (!shops.length) { showOnb(); return; }
  const last = store.get('tg-shop', null);
  openShop((shops.find(s => s.id === last) || shops[0]).id);
}
function showOnb() { screen('scr-onb'); $('#onb-who').textContent = 'Đang đăng nhập: ' + (S.user.email || ''); onbMsg(''); }
function onbMsg(t, ok) { const m = $('#onb-msg'); m.textContent = t; m.className = 'msg ' + (ok ? 'ok' : 'err'); }
$('#f-new').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('#n-name').value.trim(), seed = $('#n-seed').checked, btn = e.submitter || e.target.querySelector('button');
  if (!name) return; btn.disabled = true; onbMsg('Đang tạo tiệm…', true);
  const {data: sid, error} = await S.sb.rpc('create_shop', {p_name: name});
  if (error) { btn.disabled = false; onbMsg(viErr(error)); return; }
  if (seed && Array.isArray(window.TG_SEED)) {
    const {error: e2} = await S.sb.from('products').insert(window.TG_SEED.map(p => ({...p, shop_id: sid})));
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
  S.cart = store.get('tg-cart-' + id, []);
  document.body.classList.toggle('staff', !isOwner());
  $('#shop-name').textContent = sh.name;
  const pick = $('#shop-pick');
  pick.hidden = S.shops.length < 2;
  pick.innerHTML = S.shops.map(s => `<option value="${esc(s.id)}"${s.id === id ? ' selected' : ''}>${esc(s.name)}</option>`).join('');
  screen('scr-app'); show(S.tab); setStatus('Đang tải dữ liệu…');
  try { await loadAll(); subscribeOnce(); flush(); }
  catch (err) { setStatus('Không tải được dữ liệu: ' + viErr(err)); }
}
function teardown() {
  if (S.ch) { S.sb.removeChannel(S.ch); S.ch = null; }
  S.prods = []; S.P = {}; S.sales = new Map(); S.purch = new Map(); S.clos = {}; S.members = [];
  S.cus = new Map(); S.dpay = new Map(); S.counts = new Map(); S.all = []; S.pin = []; S.bal = {};
  S.sel = null; S.mode = null; S.loaded = false; S.offline = false; S.needMigrate = false; S.rep = null;
}

/* ---------------- load + offline snapshot + realtime ---------------- */
async function fetchAll(build) {
  const out = [];
  for (let a = 0; ; a += 1000) {
    const {data, error} = await build().range(a, a + 999);
    if (error) return {data: null, error};
    out.push(...data); if (data.length < 1000) break;
  }
  return {data: out, error: null};
}
const SALE_COLS = 'id,product_id,t,day,q,pr,pay,order_id,customer_id';
const toSale = r => ({id: r.id, p: r.product_id, t: Date.parse(r.t), d: r.day, q: r.q == null ? null : +r.q, pr: +r.pr || 0,
  pay: r.pay || 'cash', o: r.order_id || null, c: r.customer_id || null});
const toPur = r => ({id: r.id, p: r.product_id, t: Date.parse(r.t), d: r.day, q: +r.q || 0, cost: r.cost == null ? null : +r.cost});
const toProd = r => ({...r, price: +r.price || 0, cost: r.cost == null ? null : +r.cost, stock: +r.stock || 0,
  countedAt: r.counted_at ? Date.parse(r.counted_at) : 0, lastDiff: r.last_diff == null ? null : +r.last_diff});
const toCus = r => ({...r, opening: +r.opening || 0});
const toDpay = r => ({id: r.id, c: r.customer_id, t: Date.parse(r.t), d: r.day, amount: +r.amount || 0, pay: r.pay || 'cash', note: r.note || ''});
const toCount = r => ({id: r.id, p: r.product_id, t: Date.parse(r.t), d: r.day, counted: +r.counted, expected: r.expected == null ? null : +r.expected, diff: r.diff == null ? null : +r.diff});

async function loadAll() {
  const sid = S.shop.id, since = daysAgo(SINCE_DAYS);
  if (S.offlineAuth) { if (!hydrate(sid)) setStatus('Chưa kết nối được tài khoản và máy này chưa lưu dữ liệu tiệm.'); return; }
  const res = await Promise.all([
    S.sb.from('shops').select('*').eq('id', sid).single(),
    fetchAll(() => S.sb.from('products').select('*').eq('shop_id', sid).order('ord').order('id')),
    fetchAll(() => S.sb.from('sales').select(SALE_COLS).eq('shop_id', sid).gte('day', since).order('t').order('id')),
    fetchAll(() => S.sb.from('sales').select(SALE_COLS).eq('shop_id', sid).eq('pay', 'debt').order('t').order('id')),
    fetchAll(() => S.sb.from('purchases').select('id,product_id,t,day,q,cost').eq('shop_id', sid).gte('day', since).order('t').order('id')),
    S.sb.from('closings').select('*').eq('shop_id', sid).gte('day', since),
    S.sb.from('members').select('user_id,role,email,created_at').eq('shop_id', sid),
    fetchAll(() => S.sb.from('customers').select('*').eq('shop_id', sid).order('name').order('id')),
    fetchAll(() => S.sb.from('debt_payments').select('*').eq('shop_id', sid).order('t').order('id')),
    fetchAll(() => S.sb.from('stock_counts').select('*').eq('shop_id', sid).gte('day', since).order('t').order('id'))
  ]);
  if (sid !== (S.shop && S.shop.id)) return;
  const errs = res.map(r => r.error).filter(Boolean);
  if (errs.some(isSchemaErr)) {
    S.needMigrate = true; S.loaded = true;
    if (!res[1].error) S.prods = res[1].data.map(toProd);
    setStatus('Cần cập nhật database'); schedule(); return;
  }
  if (errs.some(isNet)) { if (hydrate(sid)) return; throw errs.find(isNet); }
  if (errs.length) throw errs[0];
  const [shop, prods, sales, dsales, purch, clos, mem, cus, dpay, cnt] = res;
  S.needMigrate = false; S.offline = false;
  Object.assign(S.shop, shop.data); $('#shop-name').textContent = S.shop.name;
  S.prods = prods.data.map(toProd);
  S.sales = new Map([...dsales.data, ...sales.data].map(r => [r.id, toSale(r)]));
  S.purch = new Map(purch.data.map(r => [r.id, toPur(r)]));
  S.clos = {}; for (const c of (clos.data || [])) S.clos[c.day] = {...c, cash: +c.cash, bank: c.bank == null ? null : +c.bank};
  S.members = mem.data || [];
  S.cus = new Map(cus.data.map(r => [r.id, toCus(r)]));
  S.dpay = new Map(dpay.data.map(r => [r.id, toDpay(r)]));
  S.counts = new Map(cnt.data.map(r => [r.id, toCount(r)]));
  replayQueue();
  S.loaded = true; S.lastLoad = Date.now();
  setStatus(S.q.length ? `${S.q.length} thao tác chờ gửi` : 'Đã đồng bộ');
  schedule(); saveSnap();
}
function replayQueue() { for (const o of S.q) if (o.shop === S.shop.id) applyLocal(o); }
function saveSnap() {
  if (!S.shop || !S.loaded || S.needMigrate) return;
  store.set('tg-snap-' + S.shop.id, {at: Date.now(), shop: S.shop, prods: S.prods, sales: [...S.sales.values()], purch: [...S.purch.values()],
    clos: S.clos, mem: S.members, cus: [...S.cus.values()], dpay: [...S.dpay.values()], counts: [...S.counts.values()]});
}
let snapT = 0;
function saveSnapSoon() { clearTimeout(snapT); snapT = setTimeout(saveSnap, 1500); }
function hydrate(sid) {
  const s = store.get('tg-snap-' + sid, null); if (!s) return false;
  Object.assign(S.shop, s.shop); S.prods = s.prods || [];
  S.sales = new Map((s.sales || []).map(x => [x.id, x])); S.purch = new Map((s.purch || []).map(x => [x.id, x]));
  S.clos = s.clos || {}; S.members = s.mem || [];
  S.cus = new Map((s.cus || []).map(x => [x.id, x])); S.dpay = new Map((s.dpay || []).map(x => [x.id, x]));
  S.counts = new Map((s.counts || []).map(x => [x.id, x]));
  replayQueue();
  S.loaded = true; S.offline = true;
  setStatus(`Đang offline · dữ liệu lúc ${hm(s.at)} ${dm(ymd(new Date(s.at)))} · lượt bán mới tự gửi khi có mạng`);
  schedule(); return true;
}

function subscribeOnce() {
  if (S.ch || !S.shop || S.offlineAuth || S.needMigrate) return;
  const sid = S.shop.id, f = 'shop_id=eq.' + sid;
  const ch = S.sb.channel('shop-' + sid);
  const tbl = (table, fn) => {
    ch.on('postgres_changes', {event: 'INSERT', schema: 'public', table, filter: f}, p => fn('ins', p.new));
    ch.on('postgres_changes', {event: 'UPDATE', schema: 'public', table, filter: f}, p => fn('upd', p.new));
    ch.on('postgres_changes', {event: 'DELETE', schema: 'public', table}, p => fn('del', p.old));
  };
  tbl('sales', (k, r) => { if (k === 'del') S.sales.delete(r.id); else S.sales.set(r.id, toSale(r)); schedule(); });
  tbl('purchases', (k, r) => { if (k === 'del') S.purch.delete(r.id); else S.purch.set(r.id, toPur(r)); schedule(); });
  tbl('customers', (k, r) => { if (k === 'del') S.cus.delete(r.id); else S.cus.set(r.id, toCus(r)); schedule(); });
  tbl('debt_payments', (k, r) => { if (k === 'del') S.dpay.delete(r.id); else S.dpay.set(r.id, toDpay(r)); schedule(); });
  tbl('products', (k, r) => {
    if (k === 'del') S.prods = S.prods.filter(p => p.id !== r.id);
    else { const np = toProd(r), i = S.prods.findIndex(p => p.id === r.id); if (i < 0) S.prods.push(np); else S.prods[i] = np; }
    schedule();
  });
  ch.on('postgres_changes', {event: '*', schema: 'public', table: 'closings', filter: f}, p => { if (p.new && p.new.day) { S.clos[p.new.day] = {...p.new, cash: +p.new.cash, bank: p.new.bank == null ? null : +p.new.bank}; schedule(); } });
  ch.on('postgres_changes', {event: 'UPDATE', schema: 'public', table: 'shops', filter: 'id=eq.' + sid}, p => { Object.assign(S.shop, p.new); $('#shop-name').textContent = S.shop.name; schedule(); });
  let first = true;
  ch.subscribe(st => {
    if (st === 'SUBSCRIBED') { if (!first && S.shop) loadAll().catch(() => {}); first = false; if (!S.q.length && !S.offline) setStatus('Đã đồng bộ điện thoại và laptop'); }
    else if ((st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') && !S.offline) setStatus('Mất kết nối thời gian thực, đang thử lại…');
  });
  S.ch = ch;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S.shop && S.loaded && !S.offlineAuth && Date.now() - S.lastLoad > 60000) { loadAll().then(subscribeOnce).catch(() => {}); flush(); }
});
setInterval(() => { if (S.q.length) flush(); }, 15000);

/* ---------------- write queue (chịu được mất mạng) ---------------- */
function applyLocal(o) {
  const rows = [].concat(o.row || []), f = o.fields || {};
  const each = (map, fn) => { for (const x of map.values()) if (o.key === 'order_id' ? x.o === o.id : x.id === o.id) fn(x); };
  if (o.table === 'sales') {
    if (o.op === 'insert') for (const r of rows) S.sales.set(r.id, toSale(r));
    else if (o.op === 'update') each(S.sales, x => {
      if ('q' in f) x.q = f.q == null ? null : +f.q;
      if ('pay' in f) x.pay = f.pay;
      if ('customer_id' in f) x.c = f.customer_id;
    });
    else if (o.op === 'delete') { const ids = []; each(S.sales, x => ids.push(x.id)); ids.forEach(i => S.sales.delete(i)); }
  } else if (o.table === 'purchases') {
    if (o.op === 'insert') for (const r of rows) S.purch.set(r.id, toPur(r)); else if (o.op === 'delete') S.purch.delete(o.id);
  } else if (o.table === 'products') {
    if (o.op === 'insert') { for (const r of rows) if (!S.prods.some(p => p.id === r.id)) S.prods.push(toProd(r)); }
    else if (o.op === 'update') { const i = S.prods.findIndex(p => p.id === o.id); if (i >= 0) S.prods[i] = toProd({...rawProd(S.prods[i]), ...f}); }
  } else if (o.table === 'customers') {
    if (o.op === 'insert') for (const r of rows) S.cus.set(r.id, toCus(r));
    else if (o.op === 'update' && S.cus.has(o.id)) S.cus.set(o.id, toCus({...S.cus.get(o.id), ...f}));
  } else if (o.table === 'debt_payments') {
    if (o.op === 'insert') for (const r of rows) S.dpay.set(r.id, toDpay(r)); else if (o.op === 'delete') S.dpay.delete(o.id);
  } else if (o.table === 'stock_counts' && o.op === 'insert') for (const r of rows) S.counts.set(r.id, toCount(r));
  else if (o.table === 'closings' && o.op === 'upsert') for (const r of rows) S.clos[r.day] = {...r, cash: +r.cash, bank: r.bank == null ? null : +r.bank};
  else if (o.table === 'shops' && o.op === 'update') Object.assign(S.shop, f);
}
function rawProd(p) { const {countedAt, lastDiff, ...r} = p; return r; }
function write(o) {
  if (S.needMigrate) { toast('Cần cập nhật database trước (xem khung đỏ phía trên)'); return false; }
  o.shop = S.shop.id; applyLocal(o); S.q.push(o); store.set('tg-queue', S.q); schedule(); flush();
  return true;
}
const transient = e => isNet(e) || isSchemaErr(e) || e.code === 'PGRST301' || e.code === 'PGRST302';
async function flush() {
  if (S.flushing || !S.user || S.offlineAuth || !S.q.length) { renderPending(); return; }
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
        if (isSchemaErr(e)) { S.needMigrate = true; schedule(); }
        if (transient(e)) break;
        S.q.shift(); toast('Không lưu được: ' + viErr(e));
      } else S.q.shift();
      store.set('tg-queue', S.q);
    }
  } finally { S.flushing = false; renderPending(); }
}
function renderPending() {
  if (!S.shop) return;
  if (S.q.length) setStatus(`${S.q.length} thao tác chờ gửi${S.offline || S.offlineAuth ? ' (đang offline)' : ''} · tự gửi lại khi có mạng`);
  else if (/chờ gửi/.test($('#status').textContent)) setStatus(S.offline ? 'Đang offline' : 'Đã đồng bộ');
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
  // công nợ
  const bal = {}, last = {};
  for (const c of S.cus.values()) { bal[c.id] = c.opening || 0; last[c.id] = c.created_at ? Date.parse(c.created_at) : 0; }
  for (const x of all) if (x.pay === 'debt' && x.c && x.c in bal) { bal[x.c] += x.rev; last[x.c] = Math.max(last[x.c], x.t); }
  for (const p of S.dpay.values()) if (p.c in bal) { bal[p.c] -= p.amount; last[p.c] = Math.max(last[p.c], p.t); }
  S.bal = bal; S.lastAct = last;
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
// Tổng hợp tiền theo phương thức trong khoảng ngày [a, b]
function money3(a, b) {
  const r = {cash: 0, bank: 0, debt: 0, tot: 0, n: 0, rec: 0, gp: 0, gpRev: 0, gpN: 0, dcash: 0, dbank: 0, tx: 0};
  const orders = new Set();
  for (const x of S.all) if (x.d >= a && x.d <= b) {
    r[x.pay] += x.rev; r.tot += x.rev; r.n++; if (x.q > 0) r.rec++;
    if (x.gp != null) { r.gp += x.gp; r.gpRev += x.rev; r.gpN++; }
    if (x.o) orders.add(x.o); else r.tx++;
  }
  r.tx += orders.size;
  for (const p of S.dpay.values()) if (p.d >= a && p.d <= b) { if (p.pay === 'bank') r.dbank += p.amount; else r.dcash += p.amount; }
  return r;
}
const live = () => S.prods.filter(p => !p.archived);
const liveCus = () => [...S.cus.values()].filter(c => !c.archived);
const byOrd = (a, b) => (a.ord ?? 999) - (b.ord ?? 999) || String(a.name).localeCompare(b.name);
const migBanner = () => `<div class="mig"><h2>Cần cập nhật database (1 lần)</h2>
  <p>Phiên bản mới có thanh toán tiền mặt / chuyển khoản, đơn nhiều món và sổ nợ. ${isOwner() ? 'Vào Supabase → <b>SQL Editor</b> → New query → dán nội dung file <b>supabase/fix-02-thanh-toan-so-no.sql</b> → <b>Run</b>. Xong tải lại trang.' : 'Nhờ chủ tiệm cập nhật database rồi tải lại trang.'}</p>
  <p class="note">Trong lúc chờ, việc bán hàng tạm khóa để không mất dữ liệu.</p></div>`;

/* ---------------- tabs / render ---------------- */
const TABS = ['sell','debt','close','stock','stats','map','shop'];
function show(tab) {
  if (!TABS.includes(tab)) tab = 'sell';
  S.tab = tab; store.set('tg-tab', tab);
  for (const b of document.querySelectorAll('nav.tabs button')) b.setAttribute('aria-selected', b.dataset.tab === tab);
  for (const v of TABS) $('#v-' + v).hidden = v !== tab;
  if (tab !== 'sell') hideSheet();
  render();
}
document.querySelector('nav.tabs').addEventListener('click', e => { const b = e.target.closest('button[data-tab]'); b && show(b.dataset.tab); });
let raf = 0;
function schedule() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; derive(); render(); saveSnapSoon(); }); }
function render() {
  if (!S.shop) return;
  const r = money3(today(), today());
  $('#today').textContent = r.n ? `Hôm nay: ${r.tx} giao dịch · ước ${vnd(r.tot)}` : 'Hôm nay: chưa có lượt bán';
  const mig = $('#mig'); mig.hidden = !S.needMigrate; mig.innerHTML = S.needMigrate ? migBanner() : '';
  ({sell: rSell, debt: rDebt, close: rClose, stock: rStock, stats: rStats, map: rMap, shop: rShop})[S.tab]();
  renderCart();
}
function emptyProds() {
  return `<div class="empty"><h2>Chưa có mặt hàng nào</h2><p class="note">${isOwner() ? 'Thêm các loại gạo tiệm đang bán, mỗi thùng hoặc mỗi loại bao là một ô.' : 'Chờ chủ tiệm thêm mặt hàng.'}</p>${isOwner() ? `<div class="row" style="justify-content:center">${Array.isArray(window.TG_SEED) ? `<button class="btn grn" data-act="seed">Nạp ${window.TG_SEED.length} loại gạo mẫu</button>` : ''}<button class="btn pri" data-act="new">+ Thêm mặt hàng</button></div>` : ''}</div>`;
}
const payBtn = (pay, attr) => pay === 'debt' ? `<span class="pay p-debt">Nợ</span>` : `<button class="pay p-${pay}" ${attr} title="Chạm để đổi TM/CK">${PAYS[pay]}</button>`;

/* ---------------- SELL ---------------- */
function rSell() {
  const el = $('#sell-body');
  if (!S.loaded) return;
  if (S.needMigrate) { el.innerHTML = ''; return; }
  if (!live().length) { el.innerHTML = emptyProds(); return; }
  const cartMode = S.sellMode === 'cart', td = today(), badge = {};
  if (cartMode) for (const l of S.cart) badge[l.p] = (badge[l.p] ? badge[l.p] + ' + ' : '') + nf(l.q, 2);
  else for (const x of S.all) if (x.d === td) badge[x.p] = (badge[x.p] || 0) + 1;
  let h = `<div class="sellbar"><div class="seg2" role="group" aria-label="Kiểu bán"><button data-mode="quick" aria-pressed="${!cartMode}">Bán nhanh</button><button data-mode="cart" aria-pressed="${cartMode}">Lập đơn</button></div>
  <span class="mut">${cartMode ? 'Chạm từng món, chọn số lượng, rồi bấm Thanh toán. Dùng khi khách mua nhiều thứ, cần tính tiền thối hoặc ghi nợ.' : 'Mỗi chạm là 1 lượt bán. Chọn số lượng và Tiền mặt / Chuyển khoản ở khung bên dưới.'}</span></div>`;
  for (const [g, gl] of GRP) {
    const ps = live().filter(p => (p.grp || 'le') === g).sort(byOrd); if (!ps.length) continue;
    h += `<div class="grp">${gl}</div><div class="tiles">` + ps.map(p => `<button class="tile${(S.sh && S.sh.p === p.id) || (cartMode && badge[p.id]) ? ' flash' : ''}" data-sell="${esc(p.id)}"><b>${esc(p.name)}</b><span class="pr">${kk(p.price)}<small>/${uL(p)}</small></span>${badge[p.id] ? `<i class="c">${badge[p.id]}</i>` : ''}</button>`).join('') + `</div>`;
  }
  // gom lượt bán hôm nay theo đơn
  const ent = [], byO = new Map();
  for (const x of S.all) if (x.d === td) {
    if (x.o) { let e = byO.get(x.o); if (!e) { e = {o: x.o, items: [], t: x.t, pay: x.pay, c: x.c}; byO.set(x.o, e); ent.push(e); } e.items.push(x); }
    else ent.push({x, t: x.t});
  }
  const rec = ent.slice(-15).reverse();
  h += `<h2>Giao dịch hôm nay</h2>` + (rec.length ? `<div class="list">` + rec.map(e => {
    if (e.x) { const x = e.x, p = S.P[x.p];
      return `<div class="li"><span><span class="t">${hm(x.t)}</span> · <b>${esc(p.name)}</b></span><span class="row">${x.q > 0 ? `<span class="tag ok">${nf(x.q, 2)} ${uL(p)} · ${kk(x.rev)}</span>` : `<span class="tag warn">chưa ghi số lượng</span>`}${payBtn(x.pay, `data-psale="${esc(x.id)}"`)}<button class="btn sm" data-edit="${esc(x.id)}">${x.q > 0 ? 'Sửa' : 'Ghi'}</button></span></div>`; }
    const tot = e.items.reduce((s, x) => s + x.rev, 0), cu = e.c && S.cus.get(e.c);
    return `<div class="li"><span><span class="t">${hm(e.t)}</span> · <b>Đơn ${e.items.length} món</b>${cu ? ` · <span class="tag warn">nợ: ${esc(cu.name)}</span>` : ''}<br><span class="mut">${e.items.map(x => `${nf(x.q, 2)}${uL(S.P[x.p])} ${esc(S.P[x.p].name)}`).join(', ')}</span></span><span class="row"><span class="tag ok">${vnd(tot)}</span>${payBtn(e.pay, `data-porder="${esc(e.o)}"`)}<button class="btn sm" data-delorder="${esc(e.o)}">Xóa</button></span></div>`;
  }).join('') + `</div>` : `<p class="note">Chưa có giao dịch nào hôm nay.</p>`);
  el.innerHTML = h;
}
$('#sell-body').addEventListener('click', e => {
  const m = e.target.closest('[data-mode]');
  if (m) { S.sellMode = m.dataset.mode; store.set('tg-mode', S.sellMode); hideSheet(); rSell(); renderCart(); return; }
  const t = e.target.closest('[data-sell]'); if (t) return S.sellMode === 'cart' ? openCartSheet(t.dataset.sell) : sell(t.dataset.sell);
  const ed = e.target.closest('[data-edit]');
  if (ed) { const x = S.sales.get(ed.dataset.edit); if (x) openSheet(x.id, true); return; }
  const ps = e.target.closest('[data-psale]');
  if (ps) { const x = S.sales.get(ps.dataset.psale); if (x) { const np = x.pay === 'bank' ? 'cash' : 'bank'; write({op: 'update', table: 'sales', id: x.id, fields: {pay: np}}); toast('Đã đổi sang ' + PAY[np]); } return; }
  const po = e.target.closest('[data-porder]');
  if (po) { const o = po.dataset.porder, x = [...S.sales.values()].find(s => s.o === o); if (x) { const np = x.pay === 'bank' ? 'cash' : 'bank'; write({op: 'update', table: 'sales', key: 'order_id', id: o, fields: {pay: np}}); toast('Đã đổi đơn sang ' + PAY[np]); } return; }
  const dl = e.target.closest('[data-delorder]');
  if (dl) {
    if (!dl.dataset.sure) { dl.dataset.sure = 1; dl.textContent = 'Chắc chưa?'; setTimeout(() => { if (dl.isConnected) { delete dl.dataset.sure; dl.textContent = 'Xóa'; } }, 4000); return; }
    const o = dl.dataset.delorder, keep = [...S.sales.values()].filter(s => s.o === o);
    write({op: 'delete', table: 'sales', key: 'order_id', id: o});
    toast('Đã xóa đơn', () => write({op: 'insert', table: 'sales', row: keep.map(saleRow)}));
  }
});
const saleRow = x => ({id: x.id, shop_id: S.shop.id, product_id: x.p, t: new Date(x.t).toISOString(), day: x.d, q: x.q, pr: x.pr, pay: x.pay, order_id: x.o, customer_id: x.c});
function sell(pid) {
  const p = S.P[pid]; if (!p) return;
  const id = uuid(), now = new Date();
  if (!write({op: 'insert', table: 'sales', row: {id, shop_id: S.shop.id, product_id: pid, t: now.toISOString(), day: ymd(now), q: null, pr: p.price, pay: 'cash', order_id: null, customer_id: null}})) return;
  try { navigator.vibrate && navigator.vibrate(12); } catch (e) {}
  openSheet(id);
}
let shT = 0;
function qtyOpts(p) {
  return p.unit === 'bao' ? [[1,'1 bao'],[2,'2 bao'],[3,'3 bao'],[5,'5 bao']]
    : [[1,'1kg'],[2,'2kg'],[3,'3kg'],[5,'5kg'],[10,'10kg'],[-10000,'10k'],[-20000,'20k'],[-50000,'50k'],[-100000,'100k']];
}
function fillSheet(p) {
  $('#sh-name').textContent = p.name;
  $('#sh-btns').innerHTML = qtyOpts(p).map(([v, l]) => `<button data-q="${v}" class="${v < 0 ? 'm' : ''}">${l}</button>`).join('');
  $('#sh-in').value = ''; $('#sh-in').placeholder = p.unit === 'bao' ? 'Số bao khác' : 'Số kg khác';
}
function openSheet(id, edit) {
  const x = S.sales.get(id); if (!x) return; const p = S.P[x.p]; if (!p) return;
  S.sh = {id, p: x.p}; fillSheet(p);
  $('#sh-t').textContent = (edit ? 'Sửa lượt ' : 'Đã ghi 1 lượt · ') + hm(x.t);
  $('#sh-pay').hidden = x.pay === 'debt'; setPayBtns(x.pay);
  $('#sh-undo').textContent = 'Hoàn tác';
  $('#sheet').hidden = false; $('#cart').hidden = true; armSheet(); schedule();
}
function openCartSheet(pid) {
  const p = S.P[pid]; if (!p) return;
  S.sh = {cart: true, p: pid}; fillSheet(p);
  $('#sh-t').textContent = 'Thêm vào đơn · ' + kk(p.price) + '/' + uL(p);
  $('#sh-pay').hidden = true; $('#sh-undo').textContent = 'Hủy';
  $('#sheet').hidden = false; $('#cart').hidden = true; clearTimeout(shT); schedule();
}
function setPayBtns(pay) { for (const b of document.querySelectorAll('#sh-pay button')) b.setAttribute('aria-pressed', b.dataset.p === pay); }
function armSheet() { clearTimeout(shT); shT = setTimeout(hideSheet, 9000); }
function hideSheet() { clearTimeout(shT); $('#sheet').hidden = true; if (S.sh) { S.sh = null; schedule(); } }
function setQty(q) {
  const sh = S.sh; if (!sh) return; const p = S.P[sh.p];
  if (!(q > 0)) { toast('Số lượng chưa đúng'); return; }
  q = Math.round(q * 100) / 100;
  if (sh.cart) { addCart(sh.p, q); toast(`Đã thêm ${nf(q, 2)} ${uL(p)} ${p.name} vào đơn`); hideSheet(); return; }
  write({op: 'update', table: 'sales', id: sh.id, fields: {q}});
  const x = S.sales.get(sh.id);
  toast(`Đã ghi ${nf(q, 2)} ${uL(p)} ${p.name} · ${x ? PAY[x.pay] : ''}`); hideSheet();
}
$('#sh-btns').addEventListener('click', e => {
  const b = e.target.closest('[data-q]'); if (!b || !S.sh) return;
  const v = +b.dataset.q, x = S.sh.id && S.sales.get(S.sh.id), pr = (x && x.pr) || S.P[S.sh.p].price || 1;
  setQty(v < 0 ? (-v) / pr : v);
});
$('#sh-pay').addEventListener('click', e => {
  const b = e.target.closest('[data-p]'); if (!b || !S.sh || S.sh.cart) return;
  write({op: 'update', table: 'sales', id: S.sh.id, fields: {pay: b.dataset.p}}); setPayBtns(b.dataset.p); armSheet();
});
$('#sh-in').addEventListener('focus', () => clearTimeout(shT));
$('#sh-in').addEventListener('keydown', e => { if (e.key === 'Enter') setQty(num($('#sh-in').value)); });
$('#sh-ok').onclick = () => setQty(num($('#sh-in').value));
$('#sh-x').onclick = hideSheet;
$('#sh-undo').onclick = () => {
  const sh = S.sh; if (!sh) return;
  if (sh.cart) { hideSheet(); return; }
  const x = S.sales.get(sh.id); hideSheet(); if (!x) return;
  write({op: 'delete', table: 'sales', id: sh.id});
  toast('Đã xóa lượt bán', () => write({op: 'insert', table: 'sales', row: saleRow({...x, id: uuid()})}));
};

/* ---------------- ĐƠN NHIỀU MÓN + TIỀN THỐI ---------------- */
const saveCart = () => store.set('tg-cart-' + S.shop.id, S.cart);
const cartTotal = () => Math.round(S.cart.reduce((s, l) => s + (l.q > 0 ? l.q * l.pr : 0), 0));
function addCart(pid, q) {
  const p = S.P[pid], l = S.cart.find(x => x.p === pid);
  if (l) l.q = Math.round((l.q + q) * 100) / 100; else S.cart.push({p: pid, q, pr: p.price});
  saveCart(); schedule();
}
function renderCart() {
  const el = $('#cart'), show = S.shop && S.tab === 'sell' && S.sellMode === 'cart' && S.cart.length && $('#sheet').hidden && $('#modal').hidden && !S.needMigrate;
  el.hidden = !show; if (!show) return;
  el.innerHTML = `<div class="wrap cartw"><div><span class="mut">${S.cart.length} món</span><div class="ctot">${vnd(cartTotal())}</div></div><div class="row"><button class="btn" id="cart-clear">Xóa đơn</button><button class="btn grn big-btn" id="cart-go">Thanh toán</button></div></div>`;
}
$('#cart').addEventListener('click', e => {
  if (e.target.id === 'cart-go') checkout();
  else if (e.target.id === 'cart-clear') {
    if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = 'Chạm lần nữa'; return; }
    S.cart = []; saveCart(); schedule();
  }
});
function checkout() {
  if (!S.cart.length) return;
  S.ck = {pay: 'cash', cus: null};
  modal(`<h2>Thanh toán đơn</h2><div id="ck-lines" class="ckl-list"></div>
  <div class="cktot"><span>Tổng tiền</span><b id="ck-total"></b></div>
  <div class="seg2 wide" id="ck-pay" role="group" aria-label="Thanh toán"><button data-p="cash" aria-pressed="true">Tiền mặt</button><button data-p="bank" aria-pressed="false">Chuyển khoản</button><button data-p="debt" aria-pressed="false">Ghi nợ</button></div>
  <div id="ck-extra"></div>
  <div class="row" style="margin-top:12px"><button class="btn grn big-btn" id="ck-ok">Hoàn tất đơn</button><button class="btn" data-act="close">Để sau</button></div>`);
  ckLines(); ckExtra(); ckUpd();
}
function ckLines() {
  $('#ck-lines').innerHTML = S.cart.map((l, i) => { const p = S.P[l.p] || {name: '?', unit: 'kg'};
    return `<div class="ckl"><span class="nm">${esc(p.name)}<br><span class="mut">${kk(l.pr)}/${uL(p)}</span></span><label class="qty"><input data-li="${i}" inputmode="decimal" value="${l.q}" aria-label="Số lượng ${esc(p.name)}"><span>${uL(p)}</span></label><b data-amt="${i}">${vnd(l.q * l.pr)}</b><button class="x" data-rm="${i}" aria-label="Bỏ món">×</button></div>`; }).join('');
}
function quickGiven(tot) {
  const out = new Set([tot]);
  for (const step of [10000, 50000, 100000, 200000, 500000]) { const v = Math.ceil(tot / step) * step; if (v >= tot) out.add(v); }
  return [...out].sort((a, b) => a - b).slice(0, 5);
}
function ckExtra() {
  const ck = S.ck, el = $('#ck-extra');
  for (const b of document.querySelectorAll('#ck-pay button')) b.setAttribute('aria-pressed', b.dataset.p === ck.pay);
  if (ck.pay === 'cash') el.innerHTML = `<label class="form" style="margin-top:12px"><span class="mut">Khách đưa (đ)</span><input id="ck-given" inputmode="numeric" placeholder="Để trống nếu khách đưa vừa đủ"></label><div class="qb" id="ck-qg" style="margin-top:8px"></div><div class="change" id="ck-change"></div>`;
  else if (ck.pay === 'bank') el.innerHTML = `<p class="note" style="margin-top:12px">Mở app ngân hàng, kiểm tra đã nhận đủ <b id="ck-bank"></b> rồi bấm Hoàn tất.</p>`;
  else { el.innerHTML = `<div style="margin-top:12px"><label class="form"><span class="mut">Khách ghi nợ</span><input id="ck-cq" autocomplete="off" placeholder="Tìm tên / số điện thoại, hoặc gõ tên khách mới"></label><div id="ck-cl" class="list" style="margin-top:8px"></div></div>`; ckCus(); }
  ckUpd();
}
function ckCus() {
  const ck = S.ck, el = $('#ck-cl'); if (!el) return;
  if (ck.cus) {
    const c = S.cus.get(ck.cus), b = S.bal[ck.cus] || 0;
    el.innerHTML = `<div class="li sel"><span><b>${esc(c ? c.name : '')}</b><br><span class="mut">Đang nợ ${vnd(b)} → sau đơn ${vnd(b + cartTotal())}</span></span><button class="btn sm" data-cpick="">Đổi khách</button></div>`;
    $('#ck-cq').closest('label').hidden = true; return;
  }
  $('#ck-cq').closest('label').hidden = false;
  const q = ($('#ck-cq').value || '').trim().toLowerCase();
  const list = liveCus().filter(c => !q || c.name.toLowerCase().includes(q) || (c.phone || '').includes(q))
    .sort((a, b) => (S.lastAct[b.id] || 0) - (S.lastAct[a.id] || 0)).slice(0, 6);
  const exact = liveCus().some(c => c.name.toLowerCase() === q);
  el.innerHTML = list.map(c => `<button class="li pick" data-cpick="${esc(c.id)}"><span><b>${esc(c.name)}</b>${c.phone ? ` <span class="mut">${esc(c.phone)}</span>` : ''}</span><span class="tag ${S.bal[c.id] > 0 ? 'bad' : ''}">nợ ${kk(S.bal[c.id] || 0)}</span></button>`).join('')
    + (q && !exact ? `<button class="li pick new" data-cnew="1"><span>+ Thêm khách mới: <b>${esc($('#ck-cq').value.trim())}</b></span></button>` : '')
    + (!list.length && !q ? `<p class="note">Chưa có khách nào. Gõ tên khách để thêm mới.</p>` : '');
}
function ckUpd() {
  const tot = cartTotal(), ck = S.ck; if (!ck) return;
  $('#ck-total').textContent = vnd(tot);
  S.cart.forEach((l, i) => { const a = document.querySelector(`[data-amt="${i}"]`); if (a) a.textContent = vnd((l.q > 0 ? l.q : 0) * l.pr); });
  if (ck.pay === 'cash') {
    const qg = $('#ck-qg'); if (qg) qg.innerHTML = quickGiven(tot).map(v => `<button data-given="${v}">${v === tot ? 'Vừa đủ' : kk(v)}</button>`).join('');
    const g = money($('#ck-given') && $('#ck-given').value), ch = $('#ck-change');
    if (ch) ch.innerHTML = g == null ? '' : g >= tot ? `<span>Thối lại</span><b>${vnd(g - tot)}</b>` : `<span class="bad">Khách đưa còn thiếu</span><b class="bad">${vnd(tot - g)}</b>`;
  } else if (ck.pay === 'bank') { const b = $('#ck-bank'); if (b) b.textContent = vnd(tot); }
  else ckCus();
}
$('#modal-box').addEventListener('input', e => {
  if (!S.ck) return;
  const li = e.target.closest('[data-li]');
  if (li) { const v = num(li.value); S.cart[+li.dataset.li].q = v > 0 ? Math.round(v * 100) / 100 : 0; saveCart(); ckUpd(); return; }
  if (e.target.id === 'ck-given') ckUpd();
  if (e.target.id === 'ck-cq') ckCus();
});
$('#modal-box').addEventListener('click', e => {
  if (!S.ck) return;
  const pb = e.target.closest('#ck-pay [data-p]'); if (pb) { S.ck.pay = pb.dataset.p; ckExtra(); return; }
  const rm = e.target.closest('[data-rm]');
  if (rm) { S.cart.splice(+rm.dataset.rm, 1); saveCart(); if (!S.cart.length) { closeModal(); schedule(); return; } ckLines(); ckUpd(); schedule(); return; }
  const gv = e.target.closest('[data-given]'); if (gv) { $('#ck-given').value = nf(+gv.dataset.given, 0); ckUpd(); return; }
  const cp = e.target.closest('[data-cpick]'); if (cp) { S.ck.cus = cp.dataset.cpick || null; if (!S.ck.cus) $('#ck-cq').value = ''; ckCus(); return; }
  if (e.target.closest('[data-cnew]')) {
    const name = $('#ck-cq').value.trim(); if (!name) return;
    const id = uuid();
    if (write({op: 'insert', table: 'customers', row: {id, shop_id: S.shop.id, name, phone: '', note: '', opening: 0, archived: false}})) { S.ck.cus = id; derive(); ckCus(); }
    return;
  }
  if (e.target.id === 'ck-ok') finishOrder();
});
function finishOrder() {
  const ck = S.ck, lines = S.cart.filter(l => l.q > 0), tot = cartTotal();
  if (!lines.length) { toast('Đơn chưa có món nào có số lượng'); return; }
  if (ck.pay === 'debt' && !ck.cus) { toast('Chọn khách ghi nợ trước'); return; }
  let change = null;
  if (ck.pay === 'cash') { const g = money($('#ck-given').value); if (g != null) { if (g < tot) { toast('Khách đưa còn thiếu ' + vnd(tot - g)); return; } change = g - tot; } }
  const now = new Date(), oid = uuid();
  const rows = lines.map(l => ({id: uuid(), shop_id: S.shop.id, product_id: l.p, t: now.toISOString(), day: ymd(now), q: l.q, pr: l.pr, pay: ck.pay, order_id: oid, customer_id: ck.pay === 'debt' ? ck.cus : null}));
  if (!write({op: 'insert', table: 'sales', row: rows})) return;
  const cu = ck.pay === 'debt' && S.cus.get(ck.cus);
  S.cart = []; saveCart(); closeModal();
  toast(`Đã lưu đơn ${vnd(tot)} · ${PAY[ck.pay]}${change ? ' · thối ' + vnd(change) : ''}${cu ? ' · ' + cu.name : ''}`);
}

/* ---------------- SỔ NỢ ---------------- */
$('#debt-q').addEventListener('input', () => rDebt());
function rDebt() {
  const el = $('#debt-body'); if (!S.loaded) return;
  if (S.needMigrate) { el.innerHTML = ''; return; }
  const q = $('#debt-q').value.trim().toLowerCase();
  const all = liveCus(), owing = all.filter(c => (S.bal[c.id] || 0) > 0.5);
  const total = owing.reduce((s, c) => s + S.bal[c.id], 0);
  const d30 = daysAgo(29); let paid30 = 0; for (const p of S.dpay.values()) if (p.d >= d30) paid30 += p.amount;
  const list = all.filter(c => !q || c.name.toLowerCase().includes(q) || (c.phone || '').includes(q))
    .sort((a, b) => (S.bal[b.id] || 0) - (S.bal[a.id] || 0) || (S.lastAct[b.id] || 0) - (S.lastAct[a.id] || 0));
  el.innerHTML = `<div class="kpis" style="margin:12px 0"><div class="kpi"><span>Khách đang nợ tổng</span><b class="bad">${vnd(total)}</b><span>${owing.length} khách</span></div>
  <div class="kpi"><span>Đã thu nợ 30 ngày</span><b>${vnd(paid30)}</b></div></div>
  ${list.length ? `<div class="list">${list.map(c => { const b = S.bal[c.id] || 0, la = S.lastAct[c.id];
    return `<button class="li pick" data-cus="${esc(c.id)}"><span><b>${esc(c.name)}</b>${c.phone ? ` <span class="mut">${esc(c.phone)}</span>` : ''}<br><span class="mut">${la ? 'Gần nhất ' + dm(ymd(new Date(la))) : ''}</span></span><span class="tag ${b > 0.5 ? 'bad' : 'ok'}">${b > 0.5 ? 'nợ ' + vnd(b) : 'hết nợ'}</span></button>`; }).join('')}</div>`
    : `<div class="empty"><h2>${q ? 'Không tìm thấy khách' : 'Chưa có khách nào'}</h2><p class="note">Bấm "+ Thêm khách" hoặc khi thanh toán đơn chọn Ghi nợ rồi gõ tên khách mới.</p></div>`}`;
}
$('#debt-body').addEventListener('click', e => { const c = e.target.closest('[data-cus]'); if (c) cusModal(c.dataset.cus); });
function cusHistory(id) {
  const ev = [], byO = new Map(), c = S.cus.get(id);
  for (const x of S.all) if (x.pay === 'debt' && x.c === id) {
    const k = x.o || x.id; let e = byO.get(k);
    if (!e) { e = {k: 'buy', t: x.t, d: x.d, amt: 0, items: []}; byO.set(k, e); ev.push(e); }
    e.amt += x.rev; e.items.push(`${nf(x.q, 2)}${uL(S.P[x.p])} ${S.P[x.p].name}`);
  }
  for (const p of S.dpay.values()) if (p.c === id) ev.push({k: 'pay', t: p.t, d: p.d, amt: p.amount, pay: p.pay, note: p.note, id: p.id});
  ev.sort((a, b) => b.t - a.t);
  if (c && c.opening) ev.push({k: 'open', d: c.created_at ? ymd(new Date(c.created_at)) : '', amt: c.opening});
  return ev;
}
function cusModal(id) {
  const c = S.cus.get(id); if (!c) return; const b = S.bal[id] || 0, own = isOwner();
  const tel = String(c.phone || '').replace(/[^\d+]/g, '');
  modal(`<h2>${esc(c.name)}</h2>
  ${c.phone ? `<p class="mut">Điện thoại: <a href="tel:${esc(tel)}">${esc(c.phone)}</a></p>` : ''}${c.note ? `<p class="mut">${esc(c.note)}</p>` : ''}
  <div class="kpi" style="margin:10px 0"><span>Đang nợ</span><b class="${b > 0.5 ? 'bad' : ''}">${vnd(b)}</b></div>
  <div class="row"><button class="btn grn" id="cm-pay"${b > 0.5 ? '' : ' disabled'}>Thu nợ</button><button class="btn" id="cm-edit">Sửa thông tin</button><button class="btn" data-act="close">Đóng</button></div>
  <h3>Lịch sử</h3><div class="list">${cusHistory(id).map(e => e.k === 'buy'
    ? `<div class="li"><span><span class="t">${dm(e.d)}</span> · Mua nợ<br><span class="mut">${esc(e.items.join(', '))}</span></span><b class="bad">+${vnd(e.amt)}</b></div>`
    : e.k === 'pay' ? `<div class="li"><span><span class="t">${dm(e.d)}</span> · Trả nợ (${PAYS[e.pay]})${e.note ? `<br><span class="mut">${esc(e.note)}</span>` : ''}</span><span class="row"><b class="okc">−${vnd(e.amt)}</b>${own ? `<button class="btn sm" data-dpdel="${esc(e.id)}">Xóa</button>` : ''}</span></div>`
    : `<div class="li"><span>Nợ cũ (trước khi dùng sổ)</span><b class="bad">+${vnd(e.amt)}</b></div>`).join('') || '<p class="note">Chưa có giao dịch.</p>'}</div>`);
  $('#cm-pay').onclick = () => payForm(id);
  $('#cm-edit').onclick = () => cusForm(c);
  $('#modal-box').querySelectorAll('[data-dpdel]').forEach(btn => btn.onclick = () => {
    if (!btn.dataset.sure) { btn.dataset.sure = 1; btn.textContent = 'Chắc chưa?'; return; }
    write({op: 'delete', table: 'debt_payments', id: btn.dataset.dpdel}); derive(); cusModal(id); toast('Đã xóa lần trả nợ');
  });
}
function payForm(id) {
  const c = S.cus.get(id), b = Math.round(S.bal[id] || 0);
  modal(`<h2>Thu nợ: ${esc(c.name)}</h2><p class="note">Đang nợ <b>${vnd(b)}</b></p><form class="form" id="dpf">
  <label>Số tiền trả (đ)<input id="dp-amt" inputmode="numeric" required></label>
  <div class="row"><button type="button" class="btn sm" id="dp-all">Trả hết ${kk(b)}</button></div>
  <div class="seg2" id="dp-pay" role="group" aria-label="Hình thức"><button type="button" data-p="cash" aria-pressed="true">Tiền mặt</button><button type="button" data-p="bank" aria-pressed="false">Chuyển khoản</button></div>
  <label>Ghi chú<input id="dp-note" placeholder="không bắt buộc"></label>
  <div class="row"><button class="btn grn" type="submit">Lưu</button><button class="btn" type="button" id="dp-back">Quay lại</button></div></form>`);
  let pay = 'cash';
  $('#dp-all').onclick = () => { $('#dp-amt').value = nf(b, 0); };
  $('#dp-back').onclick = () => cusModal(id);
  $('#dp-pay').onclick = e => { const x = e.target.closest('[data-p]'); if (!x) return; pay = x.dataset.p; for (const y of $('#dp-pay').children) y.setAttribute('aria-pressed', y === x); };
  $('#dpf').addEventListener('submit', e => {
    e.preventDefault(); const amt = money($('#dp-amt').value);
    if (!(amt > 0)) { toast('Nhập số tiền'); return; }
    const now = new Date();
    if (write({op: 'insert', table: 'debt_payments', row: {id: uuid(), shop_id: S.shop.id, customer_id: id, t: now.toISOString(), day: ymd(now), amount: amt, pay, note: $('#dp-note').value.trim()}})) {
      derive(); toast(`Đã thu ${vnd(amt)} (${PAY[pay]}) từ ${c.name}`); cusModal(id);
    }
  });
}
function cusForm(c) {
  const v = c || {name: '', phone: '', note: '', opening: 0};
  modal(`<h2>${c ? 'Sửa khách' : 'Thêm khách'}</h2><form class="form" id="cf2">
  <label>Tên khách<input id="c-name" value="${esc(v.name)}" required maxlength="120" placeholder="VD: Quán cơm Lan"></label>
  <label>Số điện thoại<input id="c-phone" inputmode="tel" value="${esc(v.phone)}"></label>
  <label>Ghi chú<input id="c-note" value="${esc(v.note)}" placeholder="VD: giao hàng thứ 2, 5"></label>
  <label>Nợ cũ trước khi dùng sổ (đ)<input id="c-open" inputmode="numeric" value="${v.opening ? nf(v.opening, 0) : ''}"></label>
  <div class="row"><button class="btn grn" type="submit">Lưu</button><button class="btn" type="button" data-act="close">Hủy</button>${c && isOwner() ? `<button class="btn" type="button" id="c-hide" style="margin-left:auto;color:var(--red)">Ẩn khách</button>` : ''}</div></form>`);
  $('#cf2').addEventListener('submit', e => {
    e.preventDefault();
    const d = {name: $('#c-name').value.trim(), phone: $('#c-phone').value.trim(), note: $('#c-note').value.trim(), opening: money($('#c-open').value) || 0};
    if (!d.name) return;
    if (c) { write({op: 'update', table: 'customers', id: c.id, fields: d}); derive(); cusModal(c.id); }
    else { const id = uuid(); if (write({op: 'insert', table: 'customers', row: {...d, id, shop_id: S.shop.id, archived: false}})) { derive(); cusModal(id); } }
    toast('Đã lưu ' + d.name);
  });
  if (c && isOwner()) $('#c-hide').onclick = e => {
    if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = 'Chạm lần nữa để ẩn'; return; }
    write({op: 'update', table: 'customers', id: c.id, fields: {archived: true}}); closeModal(); toast('Đã ẩn ' + c.name);
  };
}

/* ---------------- CLOSE ---------------- */
$('#cl-date').value = today();
function fillClose() { const c = S.clos[$('#cl-date').value]; $('#cl-cash').value = c ? nf(c.cash, 0) : ''; $('#cl-bank').value = c && c.bank != null ? nf(c.bank, 0) : ''; }
$('#cl-date').addEventListener('change', () => { fillClose(); rClose(); });
$('#cl-save').onclick = () => {
  const d = $('#cl-date').value, cash = money($('#cl-cash').value), bank = money($('#cl-bank').value);
  if (!d || cash == null) { toast('Nhập ít nhất số tiền mặt đếm được'); return; }
  if (write({op: 'upsert', table: 'closings', row: {shop_id: S.shop.id, day: d, cash, bank, at: new Date().toISOString()}})) toast('Đã lưu chốt sổ ' + dm(d));
};
const cmpTag = (act, exp) => { const dd = act - exp, pc = exp ? dd / exp * 100 : (dd ? 100 : 0), c = Math.abs(pc) <= 5 || Math.abs(dd) < 5000 ? 'ok' : Math.abs(pc) <= 15 ? 'warn' : 'bad';
  return `<span class="tag ${c}">${dd >= 0 ? '+' : ''}${kk(dd)} · ${c === 'ok' ? 'khớp' : c === 'warn' ? 'lệch vừa' : 'lệch nhiều'}</span>`; };
function rClose() {
  const d = $('#cl-date').value || today(), el = $('#close-body');
  if (S.needMigrate) { el.innerHTML = ''; return; }
  if (document.activeElement !== $('#cl-cash') && document.activeElement !== $('#cl-bank') && !$('#cl-cash').value && S.clos[d]) fillClose();
  const tx = S.all.filter(x => x.d === d), r = money3(d, d), cl = S.clos[d];
  if (!tx.length && !r.dcash && !r.dbank) { el.innerHTML = `<p class="note" style="margin-top:16px">Ngày ${dm(d)} chưa có giao dịch nào.</p>`; return; }
  const expC = r.cash + r.dcash, expB = r.bank + r.dbank;
  const g = {}; for (const x of tx) { const k = g[x.p] || (g[x.p] = {n: 0, rec: 0, e: 0, rev: 0, cash: 0, bank: 0, debt: 0}); k.n++; if (x.q > 0) k.rec++; k.e += x.e; k.rev += x.rev; k[x.pay] += x.rev; }
  const rows = Object.entries(g).sort((a, b) => b[1].rev - a[1].rev);
  el.innerHTML = `<div class="kpis" style="margin-top:16px">
  <div class="kpi"><span>Doanh thu ước tính</span><b>${vnd(r.tot)}</b><span>${r.tx} giao dịch · ${r.n ? nf(r.rec / r.n * 100, 0) : 0}% lượt có ghi số lượng</span></div>
  <div class="kpi k-cash"><span>Tiền mặt dự kiến</span><b>${vnd(expC)}</b><span>bán ${kk(r.cash)}${r.dcash ? ' + thu nợ ' + kk(r.dcash) : ''}</span>${cl ? `<span>Đếm được ${vnd(cl.cash)} ${cmpTag(cl.cash, cl.bank == null ? expC + expB : expC)}</span>` : ''}</div>
  <div class="kpi k-bank"><span>Chuyển khoản dự kiến</span><b>${vnd(expB)}</b><span>bán ${kk(r.bank)}${r.dbank ? ' + thu nợ ' + kk(r.dbank) : ''}</span>${cl && cl.bank != null ? `<span>Nhận ${vnd(cl.bank)} ${cmpTag(cl.bank, expB)}</span>` : ''}</div>
  <div class="kpi k-debt"><span>Ghi nợ mới (chưa thu)</span><b>${vnd(r.debt)}</b></div></div>
  ${cl && cl.bank == null ? '<p class="note">Ngày này chốt sổ kiểu cũ (một con số), nên so với tổng tiền mặt + chuyển khoản.</p>' : ''}
  <h3>Theo từng loại</h3><div class="tw"><table class="stack"><thead><tr><th>Loại gạo</th><th>Lượt</th><th>Lượng (ước)</th><th>Tiền mặt</th><th>Chuyển khoản</th><th>Ghi nợ</th><th>Tổng</th></tr></thead><tbody>${rows.map(([id, k]) => { const p = S.P[id]; return `<tr><td>${esc(p.name)}</td><td>${k.n}</td><td>${nf(k.e, 1)} ${uL(p)}</td><td>${k.cash ? kk(k.cash) : ''}</td><td>${k.bank ? kk(k.bank) : ''}</td><td>${k.debt ? kk(k.debt) : ''}</td><td>${vnd(k.rev)}</td></tr>`; }).join('')}</tbody></table></div>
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
  else if (a === 'newcus') { if (S.needMigrate) toast('Cần cập nhật database trước'); else cusForm(null); }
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
    const diff = Math.round((q - est) * 10) / 10, now = new Date(), first = !p.countedAt;
    write({op: 'update', table: 'products', id: p.id, fields: {stock: q, counted_at: now.toISOString(), last_diff: first ? 0 : diff}});
    write({op: 'insert', table: 'stock_counts', row: {id: uuid(), shop_id: S.shop.id, product_id: p.id, t: now.toISOString(), day: ymd(now), counted: q, expected: first ? null : Math.round(est * 10) / 10, diff: first ? null : diff}});
    closeModal(); toast(first ? 'Đã lưu tồn đầu kỳ' : `Lệch ${diff > 0 ? '+' : ''}${nf(diff, 1)} ${u} so với ước tính`);
  });
}

/* ---------------- STATS ---------------- */
const PER = {day: 'Hôm nay', week: '7 ngày', month: 'Tháng này'};
function perRange(p) { const t = today(); return p === 'day' ? [t, t] : p === 'week' ? [daysAgo(6), t] : [t.slice(0, 8) + '01', t]; }
function payCards(r, own) {
  const got = r.cash + r.bank + r.dcash + r.dbank;
  return `<div class="kpis">
  <div class="kpi"><span>Doanh thu bán (ước)</span><b>${vnd(r.tot)}</b><span>${r.tx} giao dịch · ${r.n} lượt</span></div>
  <div class="kpi k-cash"><span>Tiền mặt</span><b>${vnd(r.cash)}</b>${r.dcash ? `<span>+ thu nợ ${vnd(r.dcash)}</span>` : ''}</div>
  <div class="kpi k-bank"><span>Chuyển khoản</span><b>${vnd(r.bank)}</b>${r.dbank ? `<span>+ thu nợ ${vnd(r.dbank)}</span>` : ''}</div>
  <div class="kpi k-debt"><span>Ghi nợ (chưa thu)</span><b>${vnd(r.debt)}</b></div>
  <div class="kpi"><span>Thực nhận (TM + CK + thu nợ)</span><b>${vnd(got)}</b></div>
  ${own ? `<div class="kpi"><span>Lãi gộp ước</span><b>${r.gpN ? vnd(r.gp) : '–'}</b><span>${r.gpN ? `biên ${nf(r.gp / Math.max(1, r.gpRev) * 100, 1)}% trên hàng có giá vốn` : 'nhập giá vốn ở tab Kho'}</span></div>` : ''}</div>`;
}
const stackBar = (x, mx) => `<span class="tr2">${['cash','bank','debt'].map(k => x[k] ? `<i class="s-${k}" style="width:${x[k] / mx * 100}%"></i>` : '').join('')}</span>`;
const LEG = `<p class="legend"><span><i class="dot s-cash"></i>Tiền mặt</span><span><i class="dot s-bank"></i>Chuyển khoản</span><span><i class="dot s-debt"></i>Ghi nợ</span></p>`;
function rStats() {
  const el = $('#stats-body'); if (!S.loaded) return;
  if (S.rep) return rReport();
  if (!S.all.length) { el.innerHTML = `<div class="empty"><h2>Chưa có dữ liệu bán</h2><p class="note">Sau khoảng 1–2 tuần ghi lượt bán, trang này sẽ cho biết loại nào bán chạy, giờ nào đông khách và nên nhập loại nào nhiều.</p></div>`; return; }
  const own = isOwner(), [a, b] = perRange(S.per), r = money3(a, b);
  const days = []; for (let i = 13; i >= 0; i--) { const d = daysAgo(i); const m = money3(d, d); days.push({d, ...m, c: S.clos[d]}); }
  const mx = Math.max(1, ...days.map(x => x.tot));
  const d30 = daysAgo(29), hrs = Array(24).fill(0); for (const x of S.all) if (x.d >= d30) hrs[new Date(x.t).getHours()]++;
  const H = []; for (let h = 6; h <= 21; h++) H.push(h); const hmx = Math.max(1, ...H.map(h => hrs[h]));
  const peak = H.reduce((p, q) => hrs[q] > hrs[p] ? q : p, 6);
  const totT = Object.values(S.taps).reduce((s, v) => s + v, 0);
  const ps = [...live()].sort((x, y) => (S.taps[y.id] || 0) - (S.taps[x.id] || 0)); let cum = 0;
  const gp30 = {}; for (const x of S.all) if (x.d >= d30 && x.gp != null) gp30[x.p] = (gp30[x.p] || 0) + x.gp;
  const nA = ps.filter(p => S.cls[p.id] === 'A').length;
  el.innerHTML = `<div class="row" style="justify-content:space-between"><h2 style="margin:4px 0">${nA ? `${nA} loại gạo chiếm 80% số lượt bán` : 'Tổng quan bán hàng'}</h2><button class="btn pri" id="rep-open">Báo cáo tháng</button></div>
  <div class="seg2" id="per" role="group" aria-label="Khoảng thời gian" style="margin:10px 0">${Object.entries(PER).map(([k, l]) => `<button data-per="${k}" aria-pressed="${S.per === k}">${l}</button>`).join('')}</div>
  ${payCards(r, own)}
  <div class="split"><div><h3>Doanh thu 14 ngày theo hình thức</h3>${LEG}<div class="bars">${days.map(x => `<div class="bar"><span>${dm(x.d)}</span>${stackBar(x, mx)}<span class="v">${x.tot ? kk(x.tot) : '–'}${x.c ? ' ✓' : ''}</span></div>`).join('')}</div><p class="note">✓ là ngày đã chốt sổ.</p></div>
  <div><h3>Lượt bán theo giờ (30 ngày)</h3><div class="hrs">${H.map(h => `<div title="${h}h: ${hrs[h]} lượt" style="height:${hrs[h] / hmx * 100}%"></div>`).join('')}</div><div class="hrl">${H.map(h => `<span>${h % 3 === 0 ? h : ''}</span>`).join('')}</div><p class="note">Đông nhất ${peak}h–${peak + 1}h. Giờ cao điểm nên có sẵn gạo nhóm A trong thùng, tránh phải xé bao lúc đông khách.</p></div></div>
  <h3>Phân tích ABC 30 ngày</h3>
  <p class="note">Xếp theo số lượt lấy hàng: quyết định chỗ đặt thùng. Cột nhóm theo tiền: quyết định nên nhập nhiều loại nào.</p>
  <div class="tw"><table class="stack"><thead><tr><th>Loại gạo</th><th>Lượt</th><th>% lũy kế</th><th>Nhóm (lượt)</th><th>Doanh thu</th><th>Nhóm (tiền)</th>${own ? '<th>Lãi gộp</th>' : ''}</tr></thead><tbody>${ps.map(p => { const t = S.taps[p.id] || 0; cum += t; return `<tr><td>${esc(p.name)}</td><td>${t}</td><td>${totT ? nf(cum / totT * 100, 0) + '%' : '–'}</td><td>${S.cls[p.id] ? `<span class="cls c${S.cls[p.id]}">${S.cls[p.id]}</span>` : '–'}</td><td>${kk(S.rev30[p.id] || 0)}</td><td>${S.clsRev[p.id] ? `<span class="cls c${S.clsRev[p.id]}">${S.clsRev[p.id]}</span>` : '–'}</td>${own ? `<td>${gp30[p.id] != null ? kk(gp30[p.id]) : '–'}</td>` : ''}</tr>`; }).join('')}</tbody></table></div>`;
}
$('#stats-body').addEventListener('click', e => {
  const p = e.target.closest('[data-per]'); if (p) { S.per = p.dataset.per; rStats(); return; }
  if (e.target.id === 'rep-open') { S.rep = today().slice(0, 7); rStats(); scrollTo(0, 0); return; }
  if (e.target.id === 'rep-back') { S.rep = null; rStats(); return; }
  if (e.target.id === 'rep-print') { try { window.print(); } catch (err) { toast('Máy này không in được, hãy chụp màn hình'); } }
});
$('#stats-body').addEventListener('change', e => { if (e.target.id === 'rep-m') { S.rep = e.target.value; rStats(); } });

/* ---------------- BÁO CÁO THÁNG ---------------- */
function rReport() {
  const el = $('#stats-body'), own = isOwner(), m = S.rep;
  const months = []; { const d = new Date(daysAgo(SINCE_DAYS - 1)); d.setDate(1); const end = today().slice(0, 7);
    for (;;) { const k = ymd(d).slice(0, 7); months.unshift(k); if (k >= end) break; d.setMonth(d.getMonth() + 1); } }
  const [yy, mm] = m.split('-').map(Number), lastDay = new Date(yy, mm, 0).getDate();
  const a = m + '-01', b = m + '-' + pad(lastDay), r = money3(a, b);
  const days = []; for (let i = 1; i <= lastDay; i++) { const d = m + '-' + pad(i); days.push({d, i, ...money3(d, d)}); }
  const mx = Math.max(1, ...days.map(x => x.tot)), best = days.reduce((p, q) => q.tot > p.tot ? q : p, days[0]);
  const top = {}; for (const x of S.all) if (x.d >= a && x.d <= b) { const t = top[x.p] || (top[x.p] = {n: 0, e: 0, rev: 0, gp: 0, gpOk: false}); t.n++; t.e += x.e; t.rev += x.rev; if (x.gp != null) { t.gp += x.gp; t.gpOk = true; } }
  const topL = Object.entries(top).sort((x, y) => y[1].rev - x[1].rev).slice(0, 10);
  let kg = 0, bao = 0; for (const [id, t] of Object.entries(top)) { if (S.P[id].unit === 'bao') bao += t.e; else kg += t.e; }
  let buy = 0, buyN = 0, buyNo = 0; for (const x of S.pin) if (x.d >= a && x.d <= b) { buyN++; if (x.cost > 0) buy += x.q * x.cost; else buyNo++; }
  const loss = {}; for (const c of S.counts.values()) if (c.d >= a && c.d <= b && c.diff != null && c.diff < 0) { const p = S.P[c.p]; if (!p) continue; const l = loss[c.p] || (loss[c.p] = {q: 0, v: 0}); l.q += -c.diff; l.v += -c.diff * (p.cost > 0 ? p.cost : p.price); }
  const lossL = Object.entries(loss).sort((x, y) => y[1].v - x[1].v), lossV = lossL.reduce((s, [, l]) => s + l.v, 0);
  const owing = liveCus().reduce((s, c) => s + Math.max(0, S.bal[c.id] || 0), 0);
  const recPc = r.n ? r.rec / r.n * 100 : 0;
  el.innerHTML = `<div class="row noprint" style="justify-content:space-between;margin-bottom:10px"><button class="btn" id="rep-back">← Phân tích</button>
  <div class="row"><select id="rep-m" aria-label="Chọn tháng" style="width:auto">${months.map(k => `<option value="${k}"${k === m ? ' selected' : ''}>Tháng ${k.slice(5)}/${k.slice(0, 4)}</option>`).join('')}</select><button class="btn grn" id="rep-print">In / Lưu PDF</button></div></div>
  <article id="report">
  <header class="rep-h"><div><span class="mut">${esc(S.shop.name)}</span><h2 style="margin:2px 0 0">Báo cáo tháng ${mm}/${yy}</h2></div><span class="mut">Lập lúc ${hm(Date.now())} ${dmy(today())}</span></header>
  ${r.n ? '' : '<p class="note">Tháng này chưa có lượt bán nào.</p>'}
  ${payCards(r, own)}
  <div class="kpis" style="margin-top:10px">
  <div class="kpi"><span>Lượng bán (ước)</span><b>${nf(kg, 0)} kg</b><span>${bao ? nf(bao, 0) + ' bao' : ''}</span></div>
  <div class="kpi"><span>Ngày bán cao nhất</span><b>${best && best.tot ? dm(best.d) : '–'}</b><span>${best && best.tot ? vnd(best.tot) : ''}</span></div>
  <div class="kpi"><span>Nhập hàng trong tháng</span><b>${buy ? vnd(buy) : '–'}</b><span>${buyN} lần nhập${buyNo ? `, ${buyNo} lần chưa ghi giá` : ''}</span></div>
  <div class="kpi"><span>Hao hụt kiểm kê</span><b class="${lossV ? 'bad' : ''}">${lossV ? vnd(lossV) : '–'}</b><span>${lossL.length ? lossL.length + ' loại bị thiếu khi cân' : 'chưa kiểm kê thiếu'}</span></div>
  <div class="kpi"><span>Khách còn nợ (hiện tại)</span><b class="${owing ? 'bad' : ''}">${vnd(owing)}</b></div></div>
  <h3>Doanh thu từng ngày</h3>${LEG}
  <div class="cols">${days.map(x => `<div title="${dm(x.d)}: ${vnd(x.tot)}"><span class="cstack" style="height:${x.tot / mx * 100}%">${['debt','bank','cash'].map(k => x[k] ? `<i class="s-${k}" style="height:${x[k] / x.tot * 100}%"></i>` : '').join('')}</span></div>`).join('')}</div>
  <div class="hrl">${days.map(x => `<span>${x.i % 5 === 0 || x.i === 1 ? x.i : ''}</span>`).join('')}</div>
  <h3>Top ${topL.length} loại bán chạy</h3>
  <div class="tw"><table class="stack"><thead><tr><th>Loại gạo</th><th>Lượt</th><th>Lượng (ước)</th><th>Doanh thu</th>${own ? '<th>Lãi gộp</th>' : ''}</tr></thead><tbody>${topL.map(([id, t]) => `<tr><td>${esc(S.P[id].name)}</td><td>${t.n}</td><td>${nf(t.e, 1)} ${uL(S.P[id])}</td><td>${vnd(t.rev)}</td>${own ? `<td>${t.gpOk ? vnd(t.gp) : '–'}</td>` : ''}</tr>`).join('')}</tbody></table></div>
  ${lossL.length ? `<h3>Hao hụt khi kiểm kê</h3><div class="tw"><table class="stack"><thead><tr><th>Loại gạo</th><th>Thiếu</th><th>Giá trị (giá vốn, chưa có thì giá bán)</th></tr></thead><tbody>${lossL.map(([id, l]) => `<tr><td>${esc(S.P[id].name)}</td><td>${nf(l.q, 1)} ${uL(S.P[id])}</td><td>${vnd(l.v)}</td></tr>`).join('')}</tbody></table></div>` : ''}
  <p class="note">Số liệu ước tính: ${nf(recPc, 0)}% lượt bán có ghi số lượng, phần còn lại tính theo lượng trung bình mỗi lần. Lãi gộp chỉ tính các loại đã nhập giá vốn. Hao hụt chỉ tính những lần kiểm kê trong tháng.</p>
  </article>`;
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
    <p class="note">Nhân viên: bán hàng, ghi nợ, thu nợ, chốt sổ, nhập hàng. Không sửa giá, không xem giá vốn và lãi, không dời sơ đồ.</p>` : ''}
  </div><div>
    <h3>Dữ liệu</h3>
    <div class="row"><button class="btn" id="exp-sales">Tải lịch sử bán (CSV, mở bằng Excel)</button></div>
    <p class="note">Gồm ${S.sales.size} lượt bán trong ${SINCE_DAYS} ngày gần nhất (kèm mọi lượt ghi nợ).</p>
    <h3>Dùng khi mất mạng</h3>
    <p class="note">Sau lần mở đầu có mạng, web mở được cả khi mất mạng và vẫn ghi bán bình thường; dữ liệu tự gửi lên khi có mạng lại. Trên điện thoại: menu trình duyệt → <b>Thêm vào màn hình chính</b> để mở như app.</p>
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
    if (error) toast(viErr(error)); else { store.set('tg-shop', null); afterLogin(); }
    return;
  }
  if (e.target.id === 'exp-sales') exportCsv();
});
function exportCsv() {
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const lines = [['Ngày','Giờ','Loại gạo','Số lượng ghi','Đơn vị','Lượng ước tính','Đơn giá','Tiền ước tính','Thanh toán','Khách nợ','Mã đơn'].map(q).join(',')];
  for (const x of S.all) { const p = S.P[x.p], c = x.c && S.cus.get(x.c); lines.push([x.d, hm(x.t), p.name, x.q ?? '', uL(p), x.e.toFixed(2), x.pr, Math.round(x.rev), PAY[x.pay], c ? c.name : '', x.o ? x.o.slice(0, 8) : ''].map(q).join(',')); }
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], {type: 'text/csv;charset=utf-8'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'ban-hang-' + today() + '.csv';
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/* bảng .stack: gắn nhãn cột cho từng ô để hiển thị dạng thẻ trên điện thoại */
new MutationObserver(() => {
  for (const c of document.querySelectorAll('.stack td:not([data-l])')) { let i = 0, p = c; while ((p = p.previousElementSibling)) i += p.colSpan; c.dataset.l = c.closest('table').rows[0].cells[i]?.textContent || ''; }
}).observe(document.body, {childList: true, subtree: true});
})();
