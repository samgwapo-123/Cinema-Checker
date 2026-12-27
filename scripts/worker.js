// scripts/precache.mjs supplies a content version and exact same-origin allowlist.
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version);
      for (let i = 0; i < files.length; i += 6) {
        await cache.addAll(
          files
            .slice(i, i + 6)
            .map(
              (path) =>
                new Request(path, { cache: "reload", credentials: "omit" }),
            ),
        );
      }
    })(),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (
          name !== version &&
          (name.startsWith("cinema-static-") || name === "cinema-offline-v1")
        )
          await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("message", (event) => {
  if (event.data === "update")
    event.waitUntil(
      (async () => {
        const windows = await self.clients.matchAll({
          type: "window",
          includeUncontrolled: true,
        });
        if (windows.length > 1) event.source.postMessage("close-other-tabs");
        else await self.skipWaiting();
      })(),
    );
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  const path =
    request.mode === "navigate" && url.pathname === "/"
      ? "/index.html"
      : url.pathname;
  if (!files.includes(path)) return;
  event.respondWith(
    (async () => {
      const response = await (await caches.open(version)).match(path);
      return response || fetch(request);
    })(),
  );
});
