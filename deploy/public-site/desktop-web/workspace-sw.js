// The workspace builder replaces this token with the generated asset identity.
const CACHE = 'chess-publisher-workspace-__CP_WORKSPACE_BUILD__';
const scope = new URL(self.registration.scope);
const shell = new URL('./', scope);
const workspace = new URL('workspace.html', scope);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(async cache => {
    await cache.addAll([shell, workspace].map(url => new Request(url, { cache: 'no-store' })));
    const markup = await Promise.all([shell, workspace].map(async url => (await cache.match(url)).text()));
    const files = new Set(markup.flatMap(html => [...html.matchAll(/(?:src|href)="(\.\/[\w./-]+\?v=[a-f0-9]{10})"/g)]
      .map(match => new URL(match[1], scope).href)));
    await cache.addAll([...files].map(url => new Request(url, { cache: 'no-store' })));
    await self.skipWaiting();
  }));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(async keys => {
    await Promise.all(keys.filter(key => key.startsWith('chess-publisher-workspace-') && key !== CACHE)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  }));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const relative = url.pathname.slice(scope.pathname.length);
  if (request.mode === 'navigate') {
    const offline = ['', 'index.html'].includes(relative) ? shell :
      ['workspace', 'workspace.html'].includes(relative) ? workspace : null;
    if (offline) event.respondWith(fetch(request, { cache: 'no-store' }).catch(() => caches.match(offline)));
    return;
  }
  // The cache contains public static files only. Private API traffic, even a
  // future same-origin relay under this scope, never enters this allowlist.
  const staticFile = /^(?:[\w-]+\/(?:[\w-]+\/)*)?[\w.-]+\.(?:css|js|mjs|wasm|zip|whl|png|webmanifest)$/.test(relative) &&
    !/^(?:api|cloud-api)\//.test(relative);
  if (!staticFile) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const versioned = /^\?v=[a-f0-9]{10}$/.test(url.search);
    if (versioned) {
      const match = await cache.match(request);
      if (match) return match;
    }
    try {
      const response = await fetch(request, { cache: versioned ? 'default' : 'no-store' });
      if (response.ok && response.type === 'basic') await cache.put(request, response.clone());
      return response;
    } catch (error) {
      const match = await cache.match(request);
      if (match) return match;
      throw error;
    }
  })());
});
