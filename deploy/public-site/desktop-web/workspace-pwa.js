(() => {
  if (!('serviceWorker' in navigator)) return;
  let registration;
  let lastCheck = 0;
  const check = () => {
    if (!registration || Date.now() - lastCheck < 30000) return;
    lastCheck = Date.now();
    void registration.update().catch(() => {});
  };
  navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' })
    .then(result => { registration = result; check(); })
    .catch(error => console.warn('Workspace offline shell could not be installed.', error));
  window.addEventListener('online', check);
  window.addEventListener('pageshow', check);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check();
  });
})();
