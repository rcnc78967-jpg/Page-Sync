/* PagePulse Web Push Service Worker Handler (loaded via Workbox importScripts) */

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    const text = event.data.text();
    payload = { title: 'PagePulse', body: text || 'មានសារថ្មីចូល។' };
  }

  const kind = payload && payload.kind === 'comment' ? 'comment' : payload && payload.kind === 'test' ? 'test' : 'chat';
  const title = typeof payload.title === 'string' && payload.title.trim() ? payload.title.trim().slice(0, 120) : 'PagePulse';
  const body = typeof payload.body === 'string' && payload.body.trim() ? payload.body.trim().slice(0, 240) : 'មានសារថ្មីចូល។';
  const rawUrl = typeof payload.url === 'string' ? payload.url.trim() : '/';
  const safeUrl = rawUrl.startsWith('/') && !rawUrl.startsWith('//') ? rawUrl : '/';
  const tag = typeof payload.tag === 'string' && payload.tag.trim() ? payload.tag.trim().slice(0, 80) : `pagepulse-${kind}`;

  // Distinct vibration patterns so responders can distinguish Chat vs Comment
  const vibrate = kind === 'comment' ? [180] : [120, 60, 120];

  const options = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
    renotify: true,
    requireInteraction: kind === 'chat',
    vibrate,
    data: {
      url: safeUrl,
      kind,
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const rawUrl = typeof data.url === 'string' ? data.url.trim() : '/';
  const targetPath = rawUrl.startsWith('/') && !rawUrl.startsWith('//') ? rawUrl : '/';
  const targetUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          if ('navigate' in client) {
            return client.navigate(targetUrl).then((navClient) => (navClient ? navClient.focus() : client.focus()));
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    }),
  );
});
