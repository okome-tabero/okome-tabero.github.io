/* オフラインでも開けるようにする Service Worker（保存済みを先に出し、裏で更新） */
const CACHE = 'fatigue-v23';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest',
  'assets/bg.jpg', 'assets/book.png', 'assets/cal-page.webp', 'assets/task-tag.png', 'assets/nav-record.png', 'assets/nav-calendar.png',
  'assets/label-sleep.png',
  'assets/btn-time-off.png', 'assets/btn-time-on.png', 'assets/btn-yes-off.png', 'assets/btn-yes-on.png',
  'assets/btn-no-off.png', 'assets/btn-no-on.png', 'assets/memo.png', 'assets/bubble.png', 'assets/push.png',
  'assets/flower-face.png', 'assets/circle-a.png', 'assets/flower-plain.png', 'assets/circle-b.png',
  'assets/star-big.png', 'assets/star-small.png', 'assets/star-blur.png',
  'assets/cat-still.png', 'assets/cat-blink.mp4', 'assets/cat-talk.mp4', 'assets/cat-glasses.mp4',
  ...Array.from({ length: 55 }, (_, i) => `assets/meter/m${String(i).padStart(2, '0')}.webp`),
  'assets/icon-192.png', 'assets/icon-512.png',
  'assets/fonts/playfair-sub.woff2', 'assets/fonts/marcellus-sub.woff2'];

self.addEventListener('install', e => {
  // 1つ無くても（character.png 未設置など）失敗しないよう個別に追加
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(FILES.map(f => c.add(f).catch(() => {})))));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (e.request.headers.has('range')) { e.respondWith(rangeResponse(e.request)); return; }
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(e.request);
    const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});

// Range リクエスト（動画の途中から読む）への対応。保存済みのファイルから該当部分を切り出す
async function rangeResponse(req) {
  const c = await caches.open(CACHE);
  let res = await c.match(req.url);
  if (!res) { try { res = await fetch(req.url); if (res.ok) c.put(req.url, res.clone()); } catch (_) { return Response.error(); } }
  const buf = await res.arrayBuffer();
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range')) || [];
  const start = m[1] ? parseInt(m[1], 10) : 0;
  const end = m[2] ? Math.min(parseInt(m[2], 10), buf.byteLength - 1) : buf.byteLength - 1;
  return new Response(buf.slice(start, end + 1), { status: 206, headers: {
    'Content-Type': res.headers.get('Content-Type') || 'video/mp4',
    'Content-Range': `bytes ${start}-${end}/${buf.byteLength}`,
    'Content-Length': String(end - start + 1) } });
}
