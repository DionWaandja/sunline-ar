/*
 * Sunline AR — service worker.
 *
 * Strategy:
 *  - Install: cache the app shell ("/"), the verification page ("/debug"),
 *    their icons and manifest, plus every hashed /_next/static asset that those
 *    pages reference. That makes the first offline launch work even though
 *    nobody reloaded while online.
 *  - Navigations: network first, fall back to the cached page for that URL,
 *    then to the cached shell.
 *  - Static assets: cache first, then network (and remember new files).
 *  - Map tiles (3D globe): separate cache that is kept across app versions,
 *    so map areas that were viewed once stay available offline in a canyon.
 */

const VERSION = "sunline-ar-v8";
/** Map tiles that were viewed once. Kept when the app version changes. */
const TILE_CACHE = "sunline-tiles-v1";
const MAX_TILES = 400;
const TILE_HOSTS = ["services.arcgisonline.com"];
const SHELL = "/";
const PAGES = ["/", "/debug"];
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

async function precachePage(cache, url) {
  const page = await fetchAndCache(cache, url);
  if (!page || !page.ok) return;

  let html = "";
  try {
    html = await page.clone().text();
  } catch (error) {
    return;
  }

  // Collect hashed build assets (scripts, styles, preloads) referenced by the page.
  const assets = new Set();
  const pattern = /(?:src|href)="(\/_next\/static\/[^"]+)"/g;
  let match = pattern.exec(html);
  while (match) {
    assets.add(match[1].replace(/&amp;/g, "&"));
    match = pattern.exec(html);
  }

  await Promise.all(Array.from(assets).map((asset) => fetchAndCache(cache, asset)));
}

async function precache() {
  const cache = await caches.open(VERSION);
  await Promise.all(CORE_ASSETS.map((url) => fetchAndCache(cache, url)));
  for (const page of PAGES) {
    await precachePage(cache, page);
  }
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
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION && key !== TILE_CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

function isStaticAsset(pathname) {
  return (
    pathname.startsWith("/_next/static/") ||
    pathname.startsWith("/icons/") ||
    pathname.startsWith("/textures/") ||
    pathname.startsWith("/maplibre/") ||
    pathname === "/manifest.webmanifest"
  );
}

function isMapTile(url) {
  return TILE_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith("." + host));
}

async function trimTileCache(cache) {
  try {
    const keys = await cache.keys();
    if (keys.length <= MAX_TILES) return;
    // Drop the oldest entries first.
    const remove = keys.slice(0, keys.length - MAX_TILES);
    await Promise.all(remove.map((request) => cache.delete(request)));
  } catch (error) {
    /* trimming is best effort */
  }
}

async function handleTile(request) {
  const cache = await caches.open(TILE_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response && (response.ok || response.type === "opaque")) {
      cache.put(request, response.clone()).then(() => trimTileCache(cache)).catch(() => undefined);
    }
    return response;
  } catch (error) {
    // Offline and this tile was never viewed: let the map report the failure
    // (the globe then falls back to the drawn graticule globe).
    return new Response("", { status: 503, statusText: "Offline" });
  }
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

  // Map tiles from the tile server: a cache of its own, kept across app versions.
  if (isMapTile(url)) {
    event.respondWith(handleTile(request));
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Navigations: network first, cached page for that URL when offline.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (response && response.ok) {
            const copy = response.clone();
            try {
              const cache = await caches.open(VERSION);
              await cache.put(request, copy);
            } catch (error) {
              /* cache write is best effort */
            }
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(VERSION);
          const cached = (await cache.match(request)) || (await cache.match(SHELL));
          return cached || new Response("Sunline AR is offline and this page is not cached yet.", {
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
