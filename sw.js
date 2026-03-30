/**
 * sw.js — ChronicleSync Service Worker
 *
 * Handles:
 *   - Push notifications from the narrative pipeline
 *   - Notification click → focus or open the app
 *   - App shell caching (install) + cache-first fetch strategy
 *   - LONG_FORM message relay back to the client
 */

const CACHE_NAME = 'chronicle-v1';

const APP_SHELL = [
  '/',
  '/index.html',
  '/main.js',
];

// Icon defaults (fallback if payload doesn't specify)
const DEFAULT_ICON = '/assets/icons/daylight-192.png';
const DEFAULT_BADGE = '/assets/icons/badge-daylight.png';

// ─── Install ────────────────────────────────────────────────────────────────

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

// ─── Activate ───────────────────────────────────────────────────────────────

self.addEventListener('activate', (event) => {
  // Clean up old caches from previous versions
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

// ─── Fetch (cache-first, network fallback) ──────────────────────────────────

self.addEventListener('fetch', (event) => {
  // Only handle GET requests; let POST/etc pass through
  if (event.request.method !== 'GET') return;

  // Skip API calls — never cache external services
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;

      return fetch(event.request).then((response) => {
        // Don't cache non-ok or opaque responses
        if (!response || response.status !== 200 || response.type !== 'basic') {
          return response;
        }

        // Cache a clone for next time
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));

        return response;
      });
    })
  );
});

// ─── Push ───────────────────────────────────────────────────────────────────

self.addEventListener('push', (event) => {
  let data = {};

  if (event.data) {
    try {
      data = event.data.json();
    } catch (_) {
      // Plain text fallback
      data = { body: event.data.text() };
    }
  }

  const title = data.title || 'Ney';
  const options = {
    body: data.body || '',
    icon: data.icon || DEFAULT_ICON,
    badge: data.badge || DEFAULT_BADGE,
    tag: data.tag || `ney-${Date.now()}`,
    renotify: true,
    silent: data.type === 'DISCONNECTED',
    vibrate: data.type === 'DISCONNECTED' ? [] : [100, 50, 100],
    data: {
      trigger: data.trigger || null,
      type: data.type || 'DAYLIGHT',
      timestamp: data.timestamp || new Date().toISOString(),
      url: data.url || '/',
    },
  };

  event.waitUntil(
    self.registration.showNotification(title, options)
  );
});

// ─── Notification Click ─────────────────────────────────────────────────────

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const targetUrl = event.notification.data?.url || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then((clients) => {
        // Focus existing window if one is open
        for (const client of clients) {
          if (new URL(client.url).pathname === targetUrl && 'focus' in client) {
            return client.focus();
          }
        }

        // No matching window — try any open ChronicleSync window
        for (const client of clients) {
          if ('focus' in client) {
            client.navigate(targetUrl);
            return client.focus();
          }
        }

        // No windows at all — open a new one
        return self.clients.openWindow(targetUrl);
      })
  );
});

// ─── Message (LONG_FORM relay) ──────────────────────────────────────────────

self.addEventListener('message', (event) => {
  const data = event.data;

  if (!data || data.type !== 'LONG_FORM') return;

  // Relay the long-form dispatch to all open client windows
  // so the app can open the full-screen reading view
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then((clients) => {
        const payload = {
          type: 'LONG_FORM_DISPATCH',
          title: data.title || 'Ney',
          body: data.body || '',
          trigger: data.trigger || null,
          timestamp: data.timestamp || new Date().toISOString(),
        };

        for (const client of clients) {
          client.postMessage(payload);
        }
      })
  );
});
