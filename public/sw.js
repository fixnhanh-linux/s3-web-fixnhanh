/* Giữ sẵn khung giao diện để app mở nhanh và mở được khi mất mạng.
   Không bao giờ lưu /api hay file của người dùng. */
const CACHE = 'khung-33';
const SHELL = ['/', '/style.css', '/theme.js', '/app.js', '/ui.js', '/icons.js', '/files.js', '/extras.js', '/drops.js', '/chup.js', '/admin.js', '/install.js', '/news.js', '/photos.js', '/update.js', '/machine.js', '/guard.js'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((l) => Promise.all(l.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api')) return;
  const key = e.request.mode === 'navigate' ? '/' : u.pathname;
  if (!SHELL.includes(key)) return;
  // Mạng trước để luôn có bản mới; mất mạng thì dùng bản đã lưu.
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(key, copy))); } return r; }, async () => (await caches.match(key)) || Response.error()));
});
