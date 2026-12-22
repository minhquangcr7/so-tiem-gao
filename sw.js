/* Service worker: lưu sẵn giao diện để web mở được khi mất mạng.
   Dữ liệu (Supabase) không đi qua đây; app tự lưu bản sao dữ liệu trên máy. */
const CACHE = 'tg-v4';
const SHELL = ['./', 'index.html', 'style.css?v=4', 'app.js?v=4', 'config.js?v=4', 'seed-products.js?v=4', 'manifest.json', 'icon-192.png', 'icon-512.png',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/dist/umd/supabase.js'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, {cache: 'reload'})).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (/supabase\.co$/.test(url.hostname)) return;              // dữ liệu: luôn đi mạng
  const sameOrigin = url.origin === self.location.origin;
  if (sameOrigin) {                                             // giao diện: ưu tiên mạng (để nhận bản mới), mất mạng thì dùng bản lưu
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      try {
        const res = await Promise.race([fetch(req), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 5000))]);
        if (res && res.ok) c.put(req, res.clone());
        return res;
      } catch (err) {
        return (await c.match(req)) || (await c.match(req, {ignoreSearch: true})) ||
               (req.mode === 'navigate' ? (await c.match('index.html', {ignoreSearch: true})) || (await c.match('./')) : Response.error());
      }
    })());
    return;
  }
  if (/cdn\.jsdelivr\.net|fonts\.(googleapis|gstatic)\.com/.test(url.hostname)) { // thư viện, font: lưu lâu
    e.respondWith(caches.open(CACHE).then(async c => {
      const hit = await c.match(req); if (hit) return hit;
      const res = await fetch(req); if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone()); return res;
    }));
  }
});
