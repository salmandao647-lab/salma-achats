// Service Worker pour Salma Achats — Notifications Push Hors Connexion & PWA
const CACHE_NAME = 'salma-achats-v5';
const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/style.css',
  '/app.js',
  '/manifest.json'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS_TO_CACHE).catch(() => {});
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      );
    }).then(() => self.clients.claim())
  );
});

// Interception réseau avec fallback cache
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.pathname.startsWith('/api/')) return;

  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const resClone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, resClone));
        }
        return networkResponse;
      })
      .catch(() => caches.match(event.request))
  );
});

// RÉCEPTION DES NOTIFICATIONS PUSH
self.addEventListener('push', (event) => {
  let data = {
    title: 'Salma Achats',
    body: 'Notification reçue',
    data: { url: '/' }
  };

  if (event.data) {
    try {
      data = event.data.json();
    } catch (err) {
      data.body = event.data.text();
    }
  }

  const title = data.title || 'Salma Achats';
  const options = {
    body: data.body || 'Mise à jour dans votre carnet d\'achats',
    icon: 'data:image/svg+xml,<svg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 100 100\'><circle cx=\'50\' cy=\'50\' r=\'48\' fill=\'%2316a34a\'/><text x=\'50\' y=\'60\' font-size=\'32\' font-family=\'sans-serif\' font-weight=\'900\' fill=\'%23ffffff\' text-anchor=\\'middle\'>XOF</text></svg>',
    badge: 'data:image/svg+xml,<svg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 100 100\'><circle cx=\'50\' cy=\'50\' r=\'48\' fill=\'%2316a34a\'/><text x=\'50\' y=\'60\' font-size=\'32\' font-family=\'sans-serif\' font-weight=\'900\' fill=\'%23ffffff\' text-anchor=\\'middle\'>XOF</text></svg>',
    vibrate: [200, 100, 200, 100, 250],
    data: data.data || { url: '/' },
    requireInteraction: true,
    tag: 'salma-achats-notif-' + Date.now()
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

// CLIC SUR NOTIFICATION : RÉVEILLE L'APPLICATION DIRECTEMENT
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) ? event.notification.data.url : '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          client.postMessage({
            type: 'NOTIFICATION_CLICK',
            payload: event.notification.data
          });
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
