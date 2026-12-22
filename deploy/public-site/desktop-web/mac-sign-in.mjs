// The Mac generates a fresh 256-bit key per browser session. Clear the
// fragment before loading GIS. No credential is sent in an HTTP URL.
const secret = location.hash.slice(1);
history.replaceState(null, '', location.pathname);
const status = document.querySelector('[role=status]');
const googleBox = document.querySelector('#google');
const connect = document.querySelector('button');
const expires = Date.now() + 300000;

async function request(path, body, organizer) {
  const headers = { Accept: 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';
  if (organizer) headers['X-Expected-Organizer'] = organizer;
  const response = await fetch('https://api.chess-publisher.org/api/auth/' + path, {
    method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body),
    credentials: 'include', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000)
  });
  const result = await response.json();
  if (!response.ok || result?.ok !== true) throw new Error('Request failed');
  return result;
}

function stop() {
  googleBox.hidden = connect.hidden = true;
  status.textContent = 'Could not connect. Close this window and start sign-in again on your Mac.';
}

async function start() {
  if (window.top !== window || !/^[0-9a-f]{64}$/.test(secret)) {
    status.textContent = 'Open Online & Cloud in Chess-Publisher for Mac and choose Sign in with Google.';
    return;
  }
  const bytes = Uint8Array.from(secret.match(/../g), pair => parseInt(pair, 16));
  const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt']);
  const { googleClientId } = await request('config');
  if (!googleClientId) throw new Error('Google unavailable');
  await new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });
  let started = false;
  google.accounts.id.initialize({
    client_id: googleClientId, auto_select: false,
    callback: async ({ credential }) => {
      if (started) return;
      started = true;
      googleBox.hidden = true;
      try {
        if (!credential || Date.now() >= expires) return stop();
        status.textContent = 'Checking your account…';
        const { organizer, user } = await request('google', { credential });
        if (!organizer?.id || organizer.id !== user?.organizerId) return stop();
        status.textContent = 'Connect as ' + (user.email || organizer.displayName || organizer.id) + '?';
        connect.hidden = false;
        connect.onclick = async () => {
          if (connect.disabled) return;
          connect.disabled = true;
          try {
            if (Date.now() >= expires) return stop();
            const { token } = await request('desktop-tokens', { label: 'Chess-Publisher for Mac' }, organizer.id);
            if (!/^cp_org_[A-Za-z0-9_-]{32}$/.test(token)) return stop();
            const iv = crypto.getRandomValues(new Uint8Array(12));
            const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(token));
            const box = [...iv, ...new Uint8Array(encrypted)].map(b => b.toString(16).padStart(2, '0')).join('');
            status.textContent = 'Returning to Chess-Publisher…';
            location.replace('org.chesspublisher.macos://organizer#' + box);
          } catch { stop(); }
        };
      } catch { stop(); }
    }
  });
  status.textContent = 'Choose your Google account to continue.';
  google.accounts.id.renderButton(googleBox, { theme: 'outline', size: 'large', text: 'signin_with' });
}
start().catch(stop);
