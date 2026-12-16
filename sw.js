// Offline support: the page is fetched fresh when online (falls back to cache offline);
// icons and fonts are cached the first time they are used.
// Audio has its own cache, which survives app updates. It fills as sounds are heard, or all at once
// from the download button in settings (app.html uses the same cache name).
const CACHE = "azbuka-v7";
const AUDIO = "azbuka-audio-v1";
// Audio players ask for byte ranges, which the cache can't store: keep the whole file and cut the range from it.
async function audio(req) {
  const cache = await caches.open(AUDIO);
  let res = await cache.match(req.url);
  if (!res) {
    res = await fetch(req.url);
    if (res.status !== 200) return res;
    await cache.put(req.url, res.clone()).catch(() => {});
  }
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") || "");
  if (!m || (!m[1] && !m[2])) return res;
  const buf = await res.arrayBuffer(), size = buf.byteLength;
  const from = m[1] ? +m[1] : Math.max(0, size - +m[2]);
  const to = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
  if (from > to) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  return new Response(buf.slice(from, to + 1), { status: 206, headers: {
    "Content-Type": res.headers.get("Content-Type") || "audio/mpeg", "Accept-Ranges": "bytes",
    "Content-Range": `bytes ${from}-${to}/${size}`, "Content-Length": String(to - from + 1) } });
}
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(["./", "index.html", "apple-touch-icon.png"])).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== AUDIO).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then(res => {
      const copy = res.clone(); caches.open(CACHE).then(c => c.put("index.html", copy)); return res;
    }).catch(() => caches.match("index.html")));
    return;
  }
  const url = new URL(req.url);
  if (url.origin === location.origin && url.pathname.endsWith(".mp3")) { e.respondWith(audio(req)); return; }
  const cacheable = url.origin === location.origin || url.host === "fonts.googleapis.com" || url.host === "fonts.gstatic.com";
  if (!cacheable || req.headers.has("range")) return;
  // Code and config: network first, so updates arrive; icons and fonts: cache first.
  if (url.origin === location.origin && !/\.png$/.test(url.pathname)) {
    e.respondWith(fetch(req).then(res => { const copy = res.clone(); if (res.ok) caches.open(CACHE).then(c => c.put(req, copy)); return res; }).catch(() => caches.match(req)));
    return;
  }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
    if (res.ok || res.type === "opaque") { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  })));
});
