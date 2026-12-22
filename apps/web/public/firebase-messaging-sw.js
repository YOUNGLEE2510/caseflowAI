self.addEventListener("push", event => {
  let data = {};
  try { data = event.data.json().data || {}; } catch { }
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
  const target = new URL(path, self.location.origin);
  const url = target.origin === self.location.origin ? target.href : self.location.origin;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async windows => {
    const open = windows.find(client => client.url === url);
    return open ? open.focus() : self.clients.openWindow(url);
  }));
});
