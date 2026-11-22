self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = { body: event.data?.text() || 'A restaurant update is ready.' }; }
  event.waitUntil(self.registration.showNotification(payload.title || 'Restaurant update', {
    body: payload.body || 'There is a new update for your table.',
    icon: '/favicon.ico',
    badge: '/favicon.ico',
    data: payload.data || {},
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
    const target = clients.find((client) => 'focus' in client);
    return target ? target.focus() : self.clients.openWindow('/');
  }));
});