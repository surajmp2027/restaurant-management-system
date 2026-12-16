const OFFLINE_DB = 'dinecore-offline-db';
const OFFLINE_STORE = 'pending-requests';

function openOfflineDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(OFFLINE_DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(OFFLINE_STORE)) {
        req.result.createObjectStore(OFFLINE_STORE, { keyPath: 'id', autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function queueRequest(entry) {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORE, 'readwrite');
    tx.objectStore(OFFLINE_STORE).add(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function flushQueue() {
  const db = await openOfflineDb();
  const items = await new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORE, 'readonly');
    const req = tx.objectStore(OFFLINE_STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });

  for (const item of items) {
    try {
      const response = await fetch(item.url, {
        method: item.method,
        headers: item.headers,
        body: item.body,
      });
      if (response.ok || response.status < 500) {
        await new Promise((resolve, reject) => {
          const tx = db.transaction(OFFLINE_STORE, 'readwrite');
          tx.objectStore(OFFLINE_STORE).delete(item.id);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      }
    } catch {
      break;
    }
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (!['POST', 'PATCH', 'DELETE'].includes(request.method) || !request.url.includes('/api/')) {
    return;
  }
  event.respondWith(
    (async () => {
      const cloned = request.clone();
      try {
        return await fetch(request);
      } catch {
        const body = await cloned.text();
        const headers = {};
        cloned.headers.forEach((value, key) => { headers[key] = value; });
        await queueRequest({ url: cloned.url, method: cloned.method, headers, body, queuedAt: Date.now() });
        if (self.registration.sync) {
          try { await self.registration.sync.register('dinecore-sync'); } catch { /* ignore */ }
        }
        return new Response(JSON.stringify({ ok: true, queuedOffline: true }), {
          status: 202,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    })(),
  );
});

self.addEventListener('sync', (event) => {
  if (event.tag === 'dinecore-sync') event.waitUntil(flushQueue());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'FLUSH_OFFLINE_QUEUE') event.waitUntil(flushQueue());
});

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
