/* 離線使用。任何檔案有修改時，請把 VERSION 和 config.js 的 version 一起加 1。 */
const VERSION = 13;
const PREFIX = 'ohca-tactical-', CACHE = PREFIX + VERSION;
const FILES = ['./', 'index.html', 'style.css', 'config.js', 'core.js', 'app.js', 'manifest.webmanifest',
  'assets/logo.png', 'assets/title.png', 'assets/app-180.png', 'assets/app-192.png', 'assets/app-512.png', 'assets/favicon-48.png'];
self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
// 頁面詢問目前版本，用來判斷是否有新版
self.addEventListener('message', e => { if (e.data === 'version') e.source?.postMessage({ version: VERSION }); });
