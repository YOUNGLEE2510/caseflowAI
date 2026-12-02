// Shows CaseFlow push notifications (sent by the API through Firebase Cloud Messaging as data messages).
// Deliberately self-contained: no third-party scripts, no caching, no fetch handling.
self.addEventListener("push", event => {
  let data = {};
  try { data = event.data.json().data || {}; } catch { /* Fall back to the generic text below. */ }
  event.waitUntil(self.registration.showNotification(data.title || "CaseFlow", {
    body: data.body || "Bạn có thông báo mới.",
    icon: "/favicon.svg",
    tag: data.tag,
    data: { url: data.url }
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const path = String((event.notification.data && event.notification.data.url) || "/");
  // Only ever open our own pages.
  const target = new URL(path, self.location.origin);
  const url = target.origin === self.location.origin ? target.href : self.location.origin;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async windows => {
    const open = windows.find(client => client.url === url);
    return open ? open.focus() : self.clients.openWindow(url);
  }));
});
