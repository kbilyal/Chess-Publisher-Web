export function registerChessPublisherPwa() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    let registrationRef: ServiceWorkerRegistration | null = null;
    let lastCheckAt = Date.now();

    // A worker update changes the transport immediately. The next navigation
    // loads the new shell without interrupting result entry in an open tab.
    const checkForUpdate = () => {
      const now = Date.now();
      if (!registrationRef || now - lastCheckAt < 30_000) return;
      lastCheckAt = now;
      void registrationRef.update().catch(() => {});
    };

    window.addEventListener('online', checkForUpdate);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') checkForUpdate();
    });
    window.addEventListener('pageshow', event => {
      if (event.persisted) checkForUpdate();
    });

    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then(registration => {
        registrationRef = registration;
        return registration.update();
      })
      .catch(error => {
        console.warn('Chess-Publisher PWA service worker could not be registered.', error);
      });
  }, { once: true });
}

registerChessPublisherPwa();
