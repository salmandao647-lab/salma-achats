// Service Worker pour Achats-Salma — Notifications Push Hors Connexion & PWA
const CACHE_NAME = 'salma-achats-v10';
const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/style.css',
  '/app.js',
  '/manifest.json',
  '/icon-192.png',
  '/icon-512.png'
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
    title: 'Achats-Salma',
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

  const origin = self.location.origin;
  const title = data.title || 'Achats-Salma';
  const options = {
    body: data.body || 'Mise à jour dans votre carnet d\'achats',
    icon: origin + '/icon-192.png',
    badge: origin + '/icon-192.png',
    vibrate: [300, 100, 300, 100, 300, 100, 400],
    data: data.data || { url: '/' },
    requireInteraction: true,
    renotify: true,
    silent: false,
    tag: 'achats-salma-' + (data.data && data.data.type ? data.data.type : Date.now())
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
