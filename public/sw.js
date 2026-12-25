// Minimal service worker: offline fallback for page navigations only.
// Nothing private (orders, payments, admin, delivery) is ever cached.
const CACHE = "vc-shell-v1";
const OFFLINE = "/offline.html";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.add(OFFLINE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(() => caches.match(OFFLINE)));
});
// a new-order alert was tapped: bring Admin forward (its pop-up links to the order), or open the order
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: "window" }).then((tabs) => {
      const admin = tabs.find((t) => new URL(t.url).pathname.startsWith("/admin"));
      return admin ? admin.focus() : self.clients.openWindow(e.notification.data?.href ?? "/admin");
    }),
  );
});
