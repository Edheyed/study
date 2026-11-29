/* CFA L1 自學：離線用 service worker
 * - 介面檔（HTML／JS／CSS／icon）：先試網絡，失敗就用快取。有網時永遠攞最新版。
 * - 筆記資料（data/）：先用快取即時顯示，背景再更新（stale-while-revalidate）。
 */
const SHELL = "cfa-shell-v4";
// GitHub Pages 會叫瀏覽器緩存檔案 10 分鐘；用 no-cache 每次向伺服器確認最新版（冇改動時只係一個好細嘅 304 回應）
const FRESH = { cache: "no-cache" };
const DATA = "cfa-data";
const SHELL_FILES = [
  "./", "index.html", "app.js", "style.css", "manifest.webmanifest",
  "icon.svg", "icon-180.png", "icon-512.png", "data/modules.json",
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(SHELL)
    .then(c => c.addAll(SHELL_FILES.map(u => new Request(u, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) {
      if (k.startsWith("cfa-shell-") && k !== SHELL) await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.includes("/anki/")) return; // 卡組直接由網絡下載，唔放入快取

  if (url.pathname.includes("/data/")) {
    e.respondWith(staleWhileRevalidate(req, e));
  } else {
    e.respondWith(networkFirst(req));
  }
});

async function staleWhileRevalidate(req, event) {
  const cache = await caches.open(DATA);
  const cached = await cache.match(req, { ignoreSearch: true });
  const update = fetch(req, FRESH).then(res => {
    if (res.ok) cache.put(req, res.clone());
    return res;
  }).catch(() => null);
  if (cached) {
    event.waitUntil(update);
    return cached;
  }
  return (await update) || new Response(JSON.stringify({ offline: true }), {
    status: 503, headers: { "Content-Type": "application/json" },
  });
}

async function networkFirst(req) {
  const cache = await caches.open(SHELL);
  try {
    const res = await fetch(req, FRESH);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    if (req.mode === "navigate") return (await cache.match("index.html")) || Response.error();
    return Response.error();
  }
}
