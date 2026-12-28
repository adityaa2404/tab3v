if (navigator.serviceWorker) {
  navigator.serviceWorker.register('/tablet/sw.js').then(null, function () {});
}
