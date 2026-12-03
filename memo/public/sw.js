const cache = "memo-shell-v2";
const files = [
  "/",
  "/app.js",
  "/model.js",
  "/style.css",
  "/manifest.webmanifest",
  "/icon.svg",
  "/icon-192.png",
  "/icon-512.png",
];
self.addEventListener("install", (e) =>
  e.waitUntil(
    caches
      .open(cache)
      .then((c) => c.addAll(files))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("memo-shell-") && k !== cache)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (
    e.request.method !== "GET" ||
    url.origin !== location.origin ||
    !files.includes(url.pathname)
  )
    return;
  e.respondWith(
    caches.open(cache).then(async (c) => {
      try {
        const res = await fetch(e.request, {
          signal: AbortSignal.timeout(4000),
        });
        if (res.status >= 500) return (await c.match(url.pathname)) || res;
        if (res.ok && !res.redirected) await c.put(url.pathname, res.clone());
        return res;
      } catch {
        return (await c.match(url.pathname)) || Response.error();
      }
    }),
  );
});
self.addEventListener("pushsubscriptionchange", (e) => {
  e.waitUntil(
    (async () => {
      const sub =
        e.newSubscription ||
        (e.oldSubscription &&
          (await self.registration.pushManager.subscribe(
            e.oldSubscription.options,
          )));
      if (!sub) return;
      // A page re-registers the subscription on the next online, authenticated visit.
      await fetch("/api/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subscription: sub.toJSON(),
          previous: e.oldSubscription?.endpoint,
        }),
      });
    })(),
  );
});
self.addEventListener("push", (e) => {
  const data = e.data?.json() || {};
  e.waitUntil(
    self.registration.showNotification("업무 메모", {
      body: "확인할 메모가 있습니다.",
      icon: "/icon-192.png",
      tag: "memo-" + data.note,
      data: { note: data.note },
    }),
  );
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.openWindow(
      "/?note=" + encodeURIComponent(e.notification.data?.note || ""),
    ),
  );
});
