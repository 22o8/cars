const CACHE = 'tarabil-v13-desktop-recovery';
self.addEventListener('install', event => {
  self.skipWaiting();
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  // Navigation and Nuxt chunks must always come from the current deployment.
  if (request.mode === 'navigate' || request.destination === 'document' || url.pathname.startsWith('/_nuxt/')) {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }
  event.respondWith(fetch(request).catch(() => caches.match(request)));
});

// v2: إشعارات الهاتف
self.addEventListener('push', event => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch (e) { data = { title: 'طريبيل', body: event.data ? event.data.text() : '' } }
  event.waitUntil(self.registration.showNotification(data.title || 'طريبيل', {
    body: data.body || '', tag: data.tag || undefined, renotify: !!data.tag, dir: 'rtl', lang: 'ar',
    icon: '/icon-192.png', badge: '/icon-192.png', data: { url: data.url || '/' }
  }))
})
self.addEventListener('notificationclick', event => {
  event.notification.close()
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href
  event.waitUntil((async () => {
    const all = await clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const c of all) { if ('focus' in c) { await c.focus(); if ('navigate' in c) await c.navigate(url); return } }
    await clients.openWindow(url)
  })())
})
