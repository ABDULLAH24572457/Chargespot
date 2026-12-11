self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('push', event => {
  let data;
  try { data = event.data.json(); } catch { data = { title: 'ChargeSpot', body: 'Open ChargeSpot to view your reservation reminder.' }; }
  event.waitUntil(self.registration.showNotification(data.title || 'ChargeSpot', {
    body: data.body, tag: data.tag, icon: '/icon.svg', badge: '/icon.svg',
    data: { url: data.url || '/' }, requireInteraction: true,
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const tab of tabs) if (new URL(tab.url).origin === url.origin) {
      await tab.navigate(url.href); return tab.focus();
    }
    return self.clients.openWindow(url.href);
  })());
});
