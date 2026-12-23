// Craftly prompt-update notifications: local alerts from the page and Web Push from the
// prompt-push edge function. No caching and no fetch handling: the site is always loaded live.
const DEFAULT_TITLE = 'New prompt available';
const DEFAULT_BODY = 'A new training prompt is available. Download it before your next batch.';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = typeof data.title === 'string' && data.title ? data.title : DEFAULT_TITLE;
  const options = {
    body: typeof data.body === 'string' && data.body ? data.body : DEFAULT_BODY,
    tag: typeof data.tag === 'string' && data.tag ? data.tag : 'craftly-prompt',
    // Same tag as an older alert: show and sound again instead of replacing it silently.
    renotify: true,
    vibrate: data.ring ? [600, 300, 600, 300, 600, 300, 600] : [200, 100, 200],
    // A call stays on the screen until it is answered or over.
    requireInteraction: data.ring === true,
    timestamp: Date.now(),
    icon: '/craftly-logo.png',
    // Android draws only the shape of this picture: it needs a transparent background, or it shows as a square.
    badge: '/craftly-badge.png',
    data: { url: typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/' },
  };
  // The caller reads "Ringing" once a phone rings.
  if (typeof data.rang === 'string' && /^https:\/\/[a-z]+\.supabase\.co\/functions\/v1\/prompt-push\?/.test(data.rang)) {
    event.waitUntil(fetch(data.rang, { method: 'POST', mode: 'no-cors', keepalive: true }).catch(() => undefined));
  }
  // Open tabs refresh the red count on the bell right away.
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      clients.forEach((client) => client.postMessage({ type: 'craftly-push', url: options.data.url }));
      // A chat message or a call needs no alert while its reader has the workspace in front of them: the chat shows it.
      if (options.data.url.startsWith('/#chat/') && clients.some((client) => client.focused)) return undefined;
      return self.registration.showNotification(title, options);
    })
  );
});

// The push service rotated this device's subscription: subscribe again with the same key.
// The page re-saves it for the signed-in user on the next visit; the old endpoint is
// removed by the server when it answers 404/410.
self.addEventListener('pushsubscriptionchange', (event) => {
  const key = event.oldSubscription && event.oldSubscription.options
    ? event.oldSubscription.options.applicationServerKey
    : null;
  if (!key) return;
  event.waitUntil(
    self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }).catch(() => undefined)
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.postMessage({ type: 'craftly-open', url: target });
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
