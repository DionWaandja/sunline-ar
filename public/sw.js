/*
 * Sunline AR — service worker.
 *
 * Strategy:
 *  - Install: cache the app shell ("/"), its icons and manifest, plus every
 *    hashed /_next/static asset referenced by the shell. That makes the first
 *    offline launch work even though nobody reloaded while online.
 *  - Navigations: network first, fall back to the cached shell.
 *  - Static assets: cache first, then network (and remember new files).
 */

const VERSION = "sunline-ar-v1";
const SHELL = "/";
const CORE_ASSETS = [
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
];

async function fetchAndCache(cache, url) {
  try {
    const response = await fetch(url, { cache: "reload" });
    if (response && response.ok) await cache.put(url, response.clone());
    return response;
  } catch (error) {
    return null;
  }
}

async function precache() {
  const cache = await caches.open(VERSION);

  await Promise.all(CORE_ASSETS.map((url) => fetchAndCache(cache, url)));

  const shell = await fetchAndCache(cache, SHELL);
  if (!shell || !shell.ok) return;

  let html = "";
  try {
    html = await shell.clone().text();
  } catch (error) {
    return;
  }

  // Collect hashed build assets (scripts, styles, preloads) referenced by the shell.
  const assets = new Set();
  const pattern = /(?:src|href)="(\/_next\/static\/[^"]+)"/g;
  let match = pattern.exec(html);
  while (match) {
    assets.add(match[1].replace(/&amp;/g, "&"));
    match = pattern.exec(html);
  }

  await Promise.all(Array.from(assets).map((url) => fetchAndCache(cache, url)));
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    precache()
      .catch(() => undefined)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

function isStaticAsset(pathname) {
  return (
    pathname.startsWith("/_next/static/") ||
    pathname.startsWith("/icons/") ||
    pathname === "/manifest.webmanifest"
  );
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  let url;
  try {
    url = new URL(request.url);
  } catch (error) {
    return;
  }
  if (url.origin !== self.location.origin) return;

  // App shell navigations: network first, cached shell when offline.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (response && response.ok) {
            const copy = response.clone();
            try {
              const cache = await caches.open(VERSION);
              await cache.put(SHELL, copy);
            } catch (error) {
              /* cache write is best effort */
            }
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(VERSION);
          const cached = (await cache.match(SHELL)) || (await cache.match(request));
          return cached || new Response("Sunline AR is offline and the app shell is not cached yet.", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        })
    );
    return;
  }

  // Static assets and any other same-origin GET: cache first, network fallback.
  event.respondWith(
    (async () => {
      const cache = await caches.open(VERSION);
      const cached = await cache.match(request);
      if (cached) return cached;

      try {
        const response = await fetch(request);
        if (response && response.ok && isStaticAsset(url.pathname)) {
          cache.put(request, response.clone()).catch(() => undefined);
        }
        return response;
      } catch (error) {
        return new Response("", { status: 503, statusText: "Offline" });
      }
    })()
  );
});
