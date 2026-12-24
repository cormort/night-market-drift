// 部署時 pages.yml 會把 __VERSION__ 換成遊戲檔案的雜湊;這個檔案的內容一變,瀏覽器就知道有新版
// 同一個 github.io 網域的其他網站共用快取空間,所以只碰 nmd- 開頭的
const CORE = 'nmd-__VERSION__', MUSIC = 'nmd-music', THREE = './vendor/three/';
const FILES = ['./', './game.js', './sim.js', './sfx.js', './rig.js', './levels.js', './manifest.webmanifest', './assets/models.glb', './assets/icon-192.png',
  `${THREE}build/three.module.js`, `${THREE}build/three.core.js`, `${THREE}examples/jsm/loaders/GLTFLoader.js`, `${THREE}examples/jsm/utils/BufferGeometryUtils.js`, `${THREE}examples/jsm/utils/SkeletonUtils.js`];

addEventListener('install', e => e.waitUntil(caches.open(CORE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'no-cache' }))))));
addEventListener('message', e => { if (e.data === 'update') skipWaiting(); });          // 玩家按「更新」才換版
addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('nmd-') && k !== CORE && k !== MUSIC) await caches.delete(k);
  await clients.claim();
})()));
addEventListener('fetch', e => {
  const { request: q } = e, u = new URL(q.url);
  if (q.method !== 'GET' || !u.href.startsWith(registration.scope)) return;
  e.respondWith(u.pathname.endsWith('.mp3') ? music(e) : core(q));
});
async function core(q) {
  const c = await caches.open(CORE);
  return await c.match(q.mode === 'navigate' ? './' : q, { ignoreSearch: true }) ?? fetch(q);
}
async function music(e) {                              // 聽過的先放快取,同時在背景換成最新
  const c = await caches.open(MUSIC), hit = await c.match(e.request);
  const net = fetch(e.request).then(async r => { if (r.status === 200) await c.put(e.request, r.clone()); return r; });
  if (!hit) return net;
  e.waitUntil(net.catch(() => {})); return hit;
}
