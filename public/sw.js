// Notifications from samlegjengen.no in a browser on Android. Nothing else: it keeps no pages and answers no requests.
// The messages come from supabase/functions/push-dispatch/webpush.ts as {id, title, body, url}.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let n = {};
  try {
    n = e.data.json();
  } catch {
    // Not one of ours: the browser wants something shown all the same.
  }
  e.waitUntil(
    self.registration.showNotification(n.title || 'Samle gjengen', {
      body: n.body || '',
      icon: '/icon-192.png',
      lang: 'nb',
      // The same one twice shows once.
      tag: n.id,
      data: { url: typeof n.url === 'string' && /^\/(?!\/)/.test(n.url) ? n.url : '/notifications' },
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url ?? '/', self.location.origin).href;
  e.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: 'window' });
      if (!open) return self.clients.openWindow(url);
      await open.focus();
      // The app moves by itself (useWebPushRouting), without loading again.
      open.postMessage({ open: new URL(url).pathname + new URL(url).search });
    })(),
  );
});
