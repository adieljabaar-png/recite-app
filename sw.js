/* ============================================================
   Quran Recitation Coach — Service Worker  v2.8.0


   What changed in 2.8.0 — FOLLOW MODE UPDATE:
     • Cache version bumped so installed apps fetch the updated index.html
       (Follow-mode matching refinement, revised Info tab text).

   What changed in 2.7.6 — JUZ FIRST-ROW FIX:
     • Cache version bumped so installed apps fetch the updated index.html:
       the whole first row of each Juz (2 to 30) is now inverted in landscape
       as well as portrait, and is re-measured after rotation / resize.

   What changed in 2.7.5 — FLUID SCALING UPDATE:
     • Cache version bumped (VERSION now matches this header) so installed
       apps fetch the updated index.html: fluid root font size, layout
       sizes in rem, dvh heights, text-size-adjust 100%. Old versioned
       caches are dropped on activation; the persistent 'qc-audio' cache
       and all user data are untouched.

   What changed in 2.7.4 — SMART CORE MANAGEMENT SYSTEM (SW side):
     • Prayer-alarm engine. The page posts the next ~3 days of enabled
       prayer alarms (PRAYER_SCHEDULE); they are stored in IndexedDB
       ('qc-core') so they survive the worker being stopped.
     • Whenever the worker is woken (page HEARTBEAT, periodic background
       sync, push, message) it 'arms': if an alarm is due, or due within
       ~4.5 min, it stays alive (waitUntil) until that moment and shows the
       notification itself. A missed alarm is still shown for up to 5 min.
     • Uses Notification Triggers (TimestampTrigger) when the browser
       supports them, as an extra OS-level safety net.
     • Skips the SW notification if the app window is visible (the page
       already rings the alarm) so there are no double alerts.
     • CPU: trimCache() is throttled instead of running after every put.

   What changed in 2.4.23:
     • salaah.html (Learn Salaah) is now pre-cached with the app
       shell, so it opens offline from the Dashboard 'Salaah' tab
       (including /salaah.html?theme=dark|light) and so its Back
       button returns to the cached index.html Dashboard.
     • REFRESH_MANIFEST also refreshes the cached salaah.html.
     • Cache version bumped so installed apps fetch the updated
       index.html and salaah.html.

   What changed in 2.5:
     • Cache version bumped so installed apps fetch the updated
       index.html (notification fix, Tajweed error-name fix).
     • Push: added a 'pushsubscriptionchange' handler that silently
       re-subscribes (same VAPID key as index.html) and re-posts the
       subscription to /api/subscribe, so notifications keep working
       when the browser rotates the subscription.
     • The IndoPak font database (cdn.jsdelivr.net / raw.githubusercontent.com)
       is now cached, so it also loads offline.

   What this SW never touches (user data is safe across updates):
     • localStorage (progress, bookmarks, streaks, settings,
       'qc.lastReaderPage', 'qc.downloads', theme, mode, etc.)
     • IndexedDB
     • The persistent 'qc-audio' cache (downloaded surahs and
       translation audio). Activation and CLEAR_CACHES only delete
       old versioned shell/text/font/runtime caches.

   Not intercepted (straight to network): /api/*, /my-analytics/*,
   /_vercel/*, adhan from islamcan.com, bigdatacloud and open-meteo
   location lookups.
   ============================================================ */

'use strict';

const VERSION = '2.7.9';

const SHELL_CACHE   = `qc-shell-${VERSION}`;
const TEXT_CACHE    = `qc-text-${VERSION}`;
const FONTS_CACHE   = `qc-fonts-${VERSION}`;
const RUNTIME_CACHE = `qc-runtime-${VERSION}`;

const VERSIONED_CACHES = [SHELL_CACHE, TEXT_CACHE, FONTS_CACHE, RUNTIME_CACHE];

/* Persistent caches — NEVER deleted on activation, regardless of
   version. Downloaded Quran audio (everyayah.com) and downloaded
   translation audio (everyayah.com, Islamic Network, QuranEnc)
   all live here. */
const AUDIO_CACHE = 'qc-audio';
const PERSISTENT_CACHES = [AUDIO_CACHE];

const OWNED_PREFIXES = ['qc-shell-', 'qc-text-', 'qc-fonts-', 'qc-runtime-'];

/* Pre-cache the shell, manifest, AND the real app icons so they
   are available for the install prompt and offline usage.

   Note: read.html is the new Read Arabic page. salaah.html is the
   Learn Salaah app opened from the Dashboard. index.html is the
   main dashboard; index_3.html is the previous dashboard copy
   kept around for old links. */
const SHELL_URLS = [
  './',
  './index.html',
  './index_3.html',
  './index_39.html',
  './read.html',
  './salaah.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

const HOST_ALQURAN              = 'api.alquran.cloud';
const HOST_QURAN_COM            = 'api.quran.com';
const HOST_EVERYAYAH            = 'everyayah.com';
const HOST_QURANENC             = 'd.quranenc.com';
const HOST_ISLAMIC_NETWORK      = 'cdn.islamic.network';
const HOST_GOOGLE_FONTS_CSS     = 'fonts.googleapis.com';
const HOST_GOOGLE_FONTS_STATIC  = 'fonts.gstatic.com';
const HOST_JSDELIVR             = 'cdn.jsdelivr.net';
const HOST_GITHUB_RAW           = 'raw.githubusercontent.com';

/* Must match VAPID_PUBLIC_KEY in index.html. */
const VAPID_PUBLIC_KEY = 'BHpU2OJZjHoYab_-F8I369UTsJjx9ArleSiggsdQ2dcch4mTQFQLTEvanyto6J5f8xFh-tshGyGsJNiDj9xy1aE';

/* 600 entries covers surah + page translations across all five
   supported languages without thrashing. */
const TEXT_CACHE_MAX = 600;
const RUNTIME_MAX    = 120;
const MANIFEST_TIMEOUT_MS = 2000;

/* The exact Google Fonts stylesheet URL used by <link> in index.html
   and read.html. Keep these identical so the pre-cached font CSS
   hits both pages without a second network round-trip. */
const FONT_CSS_URL = 'https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=Amiri+Quran&family=Scheherazade+New:wght@400;700&family=Noto+Naskh+Arabic:wght@400;700&display=swap';
const FONT_FETCH_TIMEOUT_MS   = 8000;
const FONTS_PREFETCH_TOTAL_MS = 20000;

/* Inline SVG icon used by push notifications. */
const NOTIFICATION_ICON = "data:image/svg+xml," + encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 180 180'>" +
    "<rect width='180' height='180' rx='40' fill='#000000'/>" +
    "<path d='M90 62 Q58 48 28 50 L28 118 Q58 116 90 130 Z' fill='#F5C542'/>" +
    "<path d='M90 62 Q122 48 152 50 L152 118 Q122 116 90 130 Z' fill='#D9A32B'/>" +
  "</svg>"
);

/* ============================================================
   INSTALL — cache shell + pre-cache Google Fonts
   ============================================================ */
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    try{
      const cache = await caches.open(SHELL_CACHE);
      await Promise.all(SHELL_URLS.map(async url => {
        try{
          const req = new Request(url, { cache: 'reload' });
          const res = await fetch(req);
          if(res && (res.ok || res.type === 'opaque')) await cache.put(url, res.clone());
        }catch(_){}
      }));
    }catch(_){}

    try{
      await Promise.race([
        prefetchFonts().catch(() => {}),
        new Promise(r => setTimeout(r, FONTS_PREFETCH_TOTAL_MS))
      ]);
    }catch(_){}

    try{ await self.skipWaiting(); }catch(_){}
  })());
});

/* ============================================================
   ACTIVATE — drop stale versioned caches, claim clients
   ============================================================ */
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    try{
      const keys = await caches.keys();
      const toDelete = keys.filter(name => {
        if(VERSIONED_CACHES.includes(name)) return false;
        if(PERSISTENT_CACHES.includes(name)) return false;
        const owned = OWNED_PREFIXES.some(p => name.startsWith(p));
        if(!owned) return false;
        return true;
      });
      await Promise.all(toDelete.map(name => caches.delete(name)));
    }catch(_){}

    if(self.registration && self.registration.navigationPreload){
      try{ await self.registration.navigationPreload.disable(); }catch(_){}
    }
    try{ await self.clients.claim(); }catch(_){}
  })());
});

/* ============================================================
   MESSAGES — SKIP_WAITING / CLEAR_CACHES / CLEAR_AUDIO_CACHE /
              REFRESH_MANIFEST
   ============================================================ */
self.addEventListener('message', event => {
  const data = event.data || {};
  if(data.type === 'SKIP_WAITING'){
    event.waitUntil(self.skipWaiting());
    return;
  }
  if(data.type === 'PRAYER_SCHEDULE'){
    event.waitUntil((async () => {
      try{
        const alarms = Array.isArray(data.alarms) ? data.alarms.filter(validAlarm) : [];
        await kvSet('schedule', { alarms: alarms, updated: Date.now() });
        await scheduleTriggers(alarms);
      }catch(_){}
      await armAlarms();
    })());
    return;
  }
  if(data.type === 'HEARTBEAT'){
    event.waitUntil((async()=>{ await armAlarms(); try{ if(self.registration.sync) await self.registration.sync.register('qc-heartbeat'); }catch(_){} })());
    return;
  }
  if(data.type === 'CLEAR_CACHES'){
    // SAFETY: never wipe the persistent audio cache here, and
    // never touch localStorage (where 'qc.lastReaderPage' for
    // Continue lives — the SW has no access to it and must
    // not attempt to clear it). Only versioned caches are
    // dropped; qc-audio is preserved.
    event.waitUntil((async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter(k => !PERSISTENT_CACHES.includes(k)).map(k => caches.delete(k)));
      if(event.source && event.source.postMessage) event.source.postMessage({ type: 'CACHES_CLEARED' });
    })());
    return;
  }
  if(data.type === 'CLEAR_AUDIO_CACHE'){
    event.waitUntil((async () => {
      try{ await caches.delete(AUDIO_CACHE); }catch(_){}
      if(event.source && event.source.postMessage) event.source.postMessage({ type: 'AUDIO_CACHE_CLEARED' });
    })());
    return;
  }
  if(data.type === 'REFRESH_MANIFEST'){
    event.waitUntil((async () => {
      try{
        const cache = await caches.open(SHELL_CACHE);
        await Promise.all([
          cache.delete('./manifest.json', { ignoreSearch: true }),
          cache.delete('./index.html',    { ignoreSearch: true }),
          cache.delete('./index_3.html',  { ignoreSearch: true }),
          cache.delete('./read.html',     { ignoreSearch: true }),
          cache.delete('./salaah.html',   { ignoreSearch: true }),
          cache.delete('./',              { ignoreSearch: true })
        ]);
      }catch(_){}
      if(event.source && event.source.postMessage) event.source.postMessage({ type: 'MANIFEST_REFRESHED' });
    })());
    return;
  }
});

/* ============================================================
   PUSH — show notification with the Recite logo
   ============================================================ */
self.addEventListener('push', event => {
  let data = { title: 'Quran Recitation Coach', body: 'You have a new message.', url: './' };
  try{ if(event.data) data = Object.assign(data, event.data.json()); }catch(_){}
  event.waitUntil(self.registration.showNotification(data.title, {
    body: data.body,
    icon: NOTIFICATION_ICON,
    badge: NOTIFICATION_ICON,
    tag: data.tag || 'qc-notification',
    renotify: true,
    data: { url: data.url }
  }));
});

function urlBase64ToUint8Array(b64){
  const pad = '='.repeat((4 - b64.length % 4) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for(let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

self.addEventListener('pushsubscriptionchange', event => {
  event.waitUntil((async () => {
    try{
      const sub = await self.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
      });
      await fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sub)
      });
    }catch(_){}
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || './';
  event.waitUntil((async () => {
    const list = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    for(const c of list){
      if(c.url.startsWith(self.location.origin) && 'focus' in c){
        const isSpecific =
          target &&
          target !== './' &&
          target !== '/' &&
          target !== self.registration.scope;
        if(isSpecific){
          try{ await c.navigate(target); }catch(_){}
        }
        return c.focus();
      }
    }
    if(clients.openWindow) return clients.openWindow(target);
  })());
});

/* ============================================================
   FETCH — strategy dispatch
   ============================================================ */
self.addEventListener('fetch', event => {
  const req = event.request;

  if(req.method !== 'GET') return;

  let url;
  try{ url = new URL(req.url); }catch(_){ return; }
  if(url.protocol !== 'http:' && url.protocol !== 'https:') return;

  if(url.origin === self.location.origin){
    if(url.pathname.startsWith('/my-analytics/')) return;
    if(url.pathname.startsWith('/_vercel/'))       return;
    if(url.pathname.startsWith('/api/'))           return;
    if(url.pathname === '/sw.js')                  return;
    if(url.pathname === '/robots.txt')             return;
  }

  if(url.hostname === HOST_QURAN_COM && url.search.includes('text_uthmani_tajweed')){
    event.respondWith(networkFresh(req));
    return;
  }

  if(url.hostname === HOST_EVERYAYAH || url.hostname === HOST_QURANENC || url.hostname === HOST_ISLAMIC_NETWORK){
    event.respondWith(audioFromDownloadCache(req));
    return;
  }

  if((url.hostname === HOST_JSDELIVR || url.hostname === HOST_GITHUB_RAW) && url.pathname.indexOf('quran8vs/IndoPak') !== -1){
    event.respondWith(cacheFirst(req, FONTS_CACHE));
    return;
  }

  if(url.hostname === HOST_GOOGLE_FONTS_CSS || url.hostname === HOST_GOOGLE_FONTS_STATIC){
    event.respondWith(cacheFirst(req, FONTS_CACHE));
    return;
  }

  if(url.hostname === HOST_QURAN_COM || url.hostname === HOST_ALQURAN){
    event.respondWith(networkFirst(req, TEXT_CACHE, TEXT_CACHE_MAX));
    return;
  }

  if(url.origin === self.location.origin){
    if(url.pathname.endsWith('/manifest.json')){
      event.respondWith(manifestFresh(req));
      return;
    }
    if(req.mode === 'navigate'){
      event.respondWith(shellNavigation(req));
      return;
    }
    event.respondWith(cacheFirst(req, RUNTIME_CACHE, RUNTIME_MAX));
    return;
  }
});

/* ============================================================
   Audio — persistent download cache with Range + bypass support
   ============================================================ */
async function audioFromDownloadCache(req){
  const bypass = req.cache === 'no-store' || req.cache === 'reload';

  if(!bypass){
    try{
      const cache = await caches.open(AUDIO_CACHE);
      const hit = await cache.match(req, { ignoreSearch: true, ignoreVary: true });
      if(hit){
        const rangeHeader = req.headers.get('range');
        if(rangeHeader) return serveRangeFromCached(hit, rangeHeader);
        return hit;
      }
    }catch(_){}
  }

  try{
    return await fetch(req);
  }catch(_){
    if(bypass){
      try{
        const cache = await caches.open(AUDIO_CACHE);
        const hit = await cache.match(req, { ignoreSearch: true, ignoreVary: true });
        if(hit) return hit;
      }catch(_){}
    }
    return new Response('', { status: 504, statusText: 'Gateway Timeout' });
  }
}

async function serveRangeFromCached(response, rangeHeader){
  // If the cached response is opaque (e.g., from QuranEnc without CORS),
  // we cannot read its size or slice it. Return the whole thing.
  if (response.type === 'opaque') {
    return response;
  }

  let blob;
  try{ blob = await response.blob(); }
  catch(_){ return response; }

  const size = blob.size;
  if(!size) return response;

  const m = /^bytes=(\d*)-(\d*)$/.exec((rangeHeader || '').trim());
  if(!m){
    return new Response(blob, {
      status: 200,
      headers: {
        'Content-Type': response.headers.get('Content-Type') || 'audio/mpeg',
        'Accept-Ranges': 'bytes',
        'Content-Length': String(size)
      }
    });
  }

  let start, end;
  if(m[1] === '' && m[2] !== ''){
    const suffix = parseInt(m[2], 10);
    if(!isFinite(suffix) || suffix <= 0) return response;
    start = Math.max(0, size - suffix);
    end   = size - 1;
  } else if(m[1] !== '' && m[2] === ''){
    start = parseInt(m[1], 10);
    end   = size - 1;
  } else {
    start = parseInt(m[1], 10);
    end   = parseInt(m[2], 10);
  }

  if(!isFinite(start) || start < 0) start = 0;
  if(!isFinite(end)   || end >= size) end = size - 1;

  if(start > end){
    return new Response('', {
      status: 416,
      statusText: 'Range Not Satisfiable',
      headers: { 'Content-Range': 'bytes */' + size }
    });
  }

  const slice = blob.slice(start, end + 1, 'audio/mpeg');
  return new Response(slice, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': response.headers.get('Content-Type') || 'audio/mpeg',
      'Content-Range': 'bytes ' + start + '-' + end + '/' + size,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes'
    }
  });
}

/* ============================================================
   Fetch strategies
   ============================================================ */

async function cacheFirst(req, cacheName, maxEntries){
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if(hit) return hit;
  try{
    const res = await fetch(req);
    if(res && (res.ok || res.type === 'opaque')){
      const clone = res.clone();
      cache.put(req, clone)
        .then(() => { if(maxEntries) trimCache(cacheName, maxEntries); })
        .catch(() => {});
    }
    return res;
  }catch(_){
    return new Response('', { status: 504, statusText: 'Gateway Timeout' });
  }
}

async function networkFirst(req, cacheName, maxEntries){
  const cache = await caches.open(cacheName);
  try{
    const res = await fetch(req);
    if(res && res.ok){
      const clone = res.clone();
      cache.put(req, clone)
        .then(() => { if(maxEntries) trimCache(cacheName, maxEntries); })
        .catch(() => {});
    }
    return res;
  }catch(_){
    const hit = await cache.match(req);
    if(hit) return hit;
    return new Response(
      JSON.stringify({ code: 503, status: 'OFFLINE', data: null }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

async function networkFresh(req){
  try{
    const freshReq = new Request(req, { cache: 'no-store' });
    const res = await fetch(freshReq);
    if(res && res.ok){
      try{
        const cache = await caches.open(TEXT_CACHE);
        await cache.put(req, res.clone());
        trimCache(TEXT_CACHE, TEXT_CACHE_MAX).catch(() => {});
      }catch(_){}
      return res;
    }
    throw new Error('bad response');
  }catch(_){
    try{
      const cache = await caches.open(TEXT_CACHE);
      const hit = await cache.match(req, { ignoreVary: true });
      if(hit) return hit;
    }catch(_){}
    return new Response('', { status: 504, statusText: 'Gateway Timeout' });
  }
}

async function manifestFresh(req){
  const cache = await caches.open(SHELL_CACHE);
  try{
    const controller = new AbortController();
    const timer = setTimeout(() => { try{ controller.abort(); }catch(_){} }, MANIFEST_TIMEOUT_MS);
    let res;
    try{
      res = await fetch(req, { signal: controller.signal, cache: 'no-store' });
    } finally {
      clearTimeout(timer);
    }
    if(res && res.ok){
      try{
        const data = await res.clone().json();
        // AUTO-ROTATE: never let a portrait-only manifest lock the installed app.
        data.orientation = 'any';
        const fixed = new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/manifest+json; charset=utf-8' } });
        cache.put('./manifest.json', fixed.clone()).catch(() => {});
        return fixed;
      }catch(_){
        const clone = res.clone();
        cache.put('./manifest.json', clone).catch(() => {});
        return res;
      }
    }
    throw new Error('bad response');
  }catch(_){ /* fall through to cache */ }

  try{
    let hit = await cache.match('./manifest.json', { ignoreSearch: true });
    if(!hit) hit = await cache.match(req, { ignoreSearch: true });
    if(hit) return hit;
  }catch(_){}

  return new Response(
    JSON.stringify({
      name: 'Quran Recitation Coach',
      short_name: 'Recite',
      start_url: './',
      scope: './',
      display: 'standalone',
      orientation: 'any',
      background_color: '#0d1119',
      theme_color: '#0d1119',
      icons: []
    }),
    { status: 200, headers: { 'Content-Type': 'application/manifest+json; charset=utf-8' } }
  );
}

async function shellNavigation(req){
  const cache = await caches.open(SHELL_CACHE);
  try{
    const freshReq = new Request(req, { cache: 'reload' });
    const res = await fetch(freshReq);
    if(res && res.ok && res.type === 'basic'){
      const clone = res.clone();
      // Cache the page that was actually requested (index.html,
      // index_3.html, read.html or salaah.html) so each page works offline.
      cache.put(req, clone).catch(() => {});
    }
    return res;
  }catch(_){
    let hit = null;
    try{
      // Try the exact URL first (so /read.html serves read.html
      // offline, not the dashboard), then fall back to index.html.
      hit = await cache.match(req, { ignoreSearch: true })
         || await cache.match('./index.html', { ignoreSearch: true })
         || await cache.match('./', { ignoreSearch: true });
    }catch(_){}
    if(hit) return hit;
    return new Response(
      '<!doctype html><meta charset="utf-8"><title>Offline</title>' +
      '<body style="font-family:sans-serif;padding:2rem;text-align:center;background:#0d1119;color:#e8edf7">' +
      '<h2>You are offline</h2>' +
      '<p>Open the app once while online to enable offline mode.</p>' +
      '<p style="font-size:.75rem;opacity:.6;margin-top:2rem">&copy; 2025 Quran Recitation Coach. All rights reserved.</p>',
      { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }
}

const _lastTrim = {};
async function trimCache(cacheName, maxEntries){
  // CPU guard: listing + trimming a 600-entry cache after every single
  // put is wasteful. Run at most once every 5 s per cache.
  const nowT = Date.now();
  if(_lastTrim[cacheName] && nowT - _lastTrim[cacheName] < 5000) return;
  _lastTrim[cacheName] = nowT;
  try{
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    const over = keys.length - maxEntries;
    if(over <= 0) return;
    for(let i = 0; i < over; i++) await cache.delete(keys[i]);
  }catch(_){}
}

/* ============================================================
   Google Fonts pre-cache (bounded, best-effort)
   ============================================================ */

async function fetchWithTimeout(url, ms){
  const ctrl = new AbortController();
  const timer = setTimeout(() => { try{ ctrl.abort(); }catch(_){} }, ms);
  try{
    return await fetch(url, {
      signal: ctrl.signal,
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store'
    });
  } finally {
    clearTimeout(timer);
  }
}

async function prefetchFonts(){
  let cache;
  try{ cache = await caches.open(FONTS_CACHE); }catch(_){ return; }

  let cssText = '';
  try{
    const cssRes = await fetchWithTimeout(FONT_CSS_URL, FONT_FETCH_TIMEOUT_MS);
    if(cssRes && cssRes.ok){
      cssText = await cssRes.clone().text();
      try{ await cache.put(FONT_CSS_URL, cssRes); }catch(_){}
    }
  }catch(_){}

  if(!cssText) return;

  const urls = [];
  const re = /url\(\s*(['"]?)([^'")\s]+)\1\s*\)/g;
  let m;
  while((m = re.exec(cssText)) !== null){
    const u = m[2];
    if(u && /^https?:\/\//i.test(u)) urls.push(u);
  }

  const unique = Array.from(new Set(urls));
  await Promise.all(unique.map(async u => {
    try{
      const existing = await cache.match(u, { ignoreSearch: true });
      if(existing) return;
      const r = await fetchWithTimeout(u, FONT_FETCH_TIMEOUT_MS);
      if(r && (r.ok || r.type === 'opaque')){
        try{ await cache.put(u, r); }catch(_){}
      }
    }catch(_){}
  }));
}

/* ============================================================
   SMART CORE — prayer-alarm engine (runs inside the worker)

   Browsers may stop a service worker at any time; nothing can
   keep it alive forever. So the strategy is layered:
     1. Page HEARTBEAT (every 25 s visible / 55 s hidden) wakes the
        worker and arms it when an alarm is near.
     2. periodicsync wakes it even if the page is gone (installed
        Chromium PWAs only; browser decides how often).
     3. Notification Triggers, where the browser still supports them.
     4. Web Push from the server (/api/subscribe) is the only fully
        reliable path when the app is closed.
   ============================================================ */
const CORE_DB = 'qc-core';
const CORE_STORE = 'kv';
const ALARM_GRACE_MS = 5 * 60 * 1000;   // still show an alarm up to 5 min late
const ARM_WINDOW_MS  = 4.5 * 60 * 1000; // stay alive this long to hit an alarm on time

function coreDb(){
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(CORE_DB, 1);
    r.onupgradeneeded = () => { try{ r.result.createObjectStore(CORE_STORE); }catch(_){} };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function kvGet(key){
  const db = await coreDb();
  return new Promise((resolve, reject) => {
    const q = db.transaction(CORE_STORE, 'readonly').objectStore(CORE_STORE).get(key);
    q.onsuccess = () => { db.close(); resolve(q.result); };
    q.onerror = () => { db.close(); reject(q.error); };
  });
}
async function kvSet(key, val){
  const db = await coreDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CORE_STORE, 'readwrite');
    tx.objectStore(CORE_STORE).put(val, key);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
  });
}

function validAlarm(a){
  return a && typeof a.key === 'string' && typeof a.label === 'string' && typeof a.ts === 'number' && isFinite(a.ts);
}
function sleep(ms){ return new Promise(r => setTimeout(r, Math.max(0, ms))); }

async function appWindowVisible(){
  try{
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    return list.some(c => c.visibilityState === 'visible');
  }catch(_){ return false; }
}

async function showPrayerNotification(a){
  await self.registration.showNotification('Prayer time — ' + a.label, {
    body: 'It is time for ' + a.label + ' prayer.',
    icon: NOTIFICATION_ICON,
    badge: NOTIFICATION_ICON,
    tag: 'prayer-' + a.key,        // same tag as the page → never doubles up
    renotify: true,
    requireInteraction: true,
    vibrate: [200, 100, 200, 100, 200],
    data: { url: './' }
  });
}

/* Optional OS-level scheduling (Notification Triggers). Not supported
   in current Chrome builds, so this is feature-detected and silent. */
async function scheduleTriggers(alarms){
  try{
    if(typeof TimestampTrigger === 'undefined') return;
    if(!('showTrigger' in Notification.prototype)) return;
    const now = Date.now();
    const nextPerKey = {};
    alarms.slice().sort((x, y) => x.ts - y.ts).forEach(a => {
      if(a.ts > now && !nextPerKey[a.key]) nextPerKey[a.key] = a;
    });
    for(const k of Object.keys(nextPerKey)){
      const a = nextPerKey[k];
      await self.registration.showNotification('Prayer time — ' + a.label, {
        body: 'It is time for ' + a.label + ' prayer.',
        icon: NOTIFICATION_ICON, badge: NOTIFICATION_ICON,
        tag: 'prayer-' + a.key, renotify: true, requireInteraction: true,
        vibrate: [200, 100, 200, 100, 200], data: { url: './' },
        showTrigger: new TimestampTrigger(a.ts)
      });
    }
  }catch(_){}
}

let _armedRun = null;
function armAlarms(){
  if(_armedRun) return _armedRun;     // one arming loop at a time
  _armedRun = (async () => {
    try{
      const sched = await kvGet('schedule');
      if(!sched || !Array.isArray(sched.alarms)) return;
      let fired = (await kvGet('fired')) || {};
      const list = sched.alarms.filter(validAlarm).sort((a, b) => a.ts - b.ts);
      for(const a of list){
        const id = a.key + '|' + a.ts;
        if(fired[id]) continue;
        const late = Date.now() - a.ts;
        if(late > ALARM_GRACE_MS) continue;               // too old, skip
        if(late < 0){
          if(-late > ARM_WINDOW_MS) break;                // list is sorted: nothing nearer
          await sleep(-late);                             // hold the worker open until the moment
        }
        fired[id] = true;
        const keep = Object.keys(fired).sort().slice(-40);
        const pruned = {}; keep.forEach(k => { pruned[k] = true; });
        fired = pruned;
        try{ await kvSet('fired', fired); }catch(_){}
        if(await appWindowVisible()) continue;            // page rings it itself
        try{ await showPrayerNotification(a); }catch(_){}
      }
    }catch(_){}
    finally{ _armedRun = null; }
  })();
  return _armedRun;
}

self.addEventListener('periodicsync', event => {
  if(event.tag === 'qc-prayer-check' || event.tag === 'qc-heartbeat') event.waitUntil(armAlarms());
});
// Conventional Background Sync fallback, where supported.
self.addEventListener('sync', event => {
  if(event.tag === 'qc-prayer-check' || event.tag === 'qc-heartbeat') event.waitUntil(armAlarms());
});
/* A push wake-up is also a free chance to arm any nearby alarm. */
self.addEventListener('push', event => { event.waitUntil(armAlarms()); });
