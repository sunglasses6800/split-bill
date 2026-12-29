// Installing, offline use and updates. Nothing here is needed for the app itself to work.
(() => {
  const $ = (id) => document.getElementById(id);
  const isWebsite = location.protocol.startsWith('http') && window.isSecureContext;
  if (!isWebsite) return; // opened directly as a file

  const isInstalled = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  $('install-help').hidden = isInstalled;

  if (!('serviceWorker' in navigator)) return;

  let registration;
  let requested = false; // this tab asked for the update

  function showUpdate(message, action) {
    $('update-text').textContent = message;
    $('update-now').textContent = action;
    $('update-bar').hidden = false;
  }

  // A new version has been downloaded and waits until the user agrees.
  function offer(worker) {
    showUpdate('有新版本。請先儲存正在填寫的內容，再按更新。', '更新');
    worker.addEventListener('statechange', () => {
      if (worker.state !== 'activated') return;
      if (requested) location.reload();
      else showUpdate('已在另一個分頁更新。請先儲存正在填寫的內容，再重新載入。', '重新載入');
    });
  }

  $('update-now').onclick = () => {
    if (!registration.waiting) return location.reload();
    requested = true;
    registration.waiting.postMessage('skip-waiting');
  };

  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((result) => {
    registration = result;
    if (registration.waiting && registration.active) offer(registration.waiting);
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      worker.addEventListener('statechange', () => {
        // Without an active version this is the first install, not an update.
        if (worker.state === 'installed' && registration.active) offer(worker);
      });
    });
    // An installed app can stay open for days, so also check when it comes back to the front.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') registration.update().catch(() => {});
    });
  }).catch(() => {
    // Offline use is unavailable; the app still works while online.
  });
})();
