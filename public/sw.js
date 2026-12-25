// Minimal service worker: offline fallback for page navigations only.
// Nothing private (orders, payments, admin, delivery) is ever cached.
const CACHE = "vc-shell-v3" /* raise the number whenever offline.html changes, or phones keep the old one */;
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
// sent by the shop's server (src/server/push.ts): new orders to admins, order updates to customers
self.addEventListener("push", (e) => {
  const m = e.data ? e.data.json() : { title: "Varad Creations", tag: "shop", href: "/" };
  const forShop = m.href.startsWith("/admin");
  // an admin's stays on screen and shows once per order; a customer's next update replaces the last one and rings again
  e.waitUntil(self.registration.showNotification(m.title, { body: m.body, tag: m.tag, data: { href: m.href }, icon: "/icons/192.png", badge: "/icons/badge.png", vibrate: [200, 100, 200], requireInteraction: forShop, renotify: !forShop }));
});
// tapped: bring forward Admin if it is open (its pop-up links to the order) or the page itself, or else open it
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const href = e.notification.data?.href ?? "/";
  e.waitUntil(
    self.clients.matchAll({ type: "window" }).then((tabs) => {
      const open = tabs.find((t) => new URL(t.url).pathname.startsWith(href.startsWith("/admin") ? "/admin" : href));
      return open ? open.focus() : self.clients.openWindow(href);
    }),
  );
});
