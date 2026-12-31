// Morabito Crew service worker: app shell offline, tiles fresh when online.
var CACHE = "morabito-crew-v22";
var SHELL = [
  "/", "/index.html", "/styles.css?v=6", "/app.js?v=13", "/config.js",
  "/time/", "/time/time.js?v=2", "/time/time.css?v=1", "/time/banner.js?v=3",
  "/feedback/", "/feedback/feedback.js?v=1",
  "/emergency/", "/emergency/emergency.js?v=1", "/emergency/emergency.css?v=1",
  "/manifest.webmanifest", "/img/wordmark.png?v=3", "/vendor/supabase-2.119.2.js",
  "/icons/icon-192.png?v=3", "/icons/icon-512.png?v=3", "/icons/apple-touch-icon.png?v=3", "/icons/favicon-32.png?v=3"
];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener("fetch", function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  // Network first so tile changes show up right away; fall back to cache offline.
  e.respondWith(
    fetch(e.request).then(function (res) {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
      return res;
    }).catch(function () {
      return caches.match(e.request).then(function (m) { return m || caches.match("/index.html"); });
    })
  );
});
