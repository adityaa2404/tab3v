'use strict';

// Older Chrome checks that the launch page is controlled by a fetch handler.
// Keep cloud requests and local browser records outside the install worker.
self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim());
});
self.addEventListener('fetch', function (event) {
  var request = event.request;
  var url = new URL(request.url);
  if (request.mode !== 'navigate' || request.method !== 'GET' ||
      url.origin !== self.location.origin || url.pathname !== '/tablet/index.html') { return; }
  event.respondWith(fetch(request).catch(function () {
    return new Response('<!doctype html><html lang="en"><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>StudyDeck offline</title><h1>StudyDeck is offline</h1>' +
      '<p>Connect to Wi-Fi to open StudyDeck.</p><a href="/tablet/index.html">Retry</a></html>', {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }));
});
