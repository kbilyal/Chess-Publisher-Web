import { summarizeTrace, aggregate } from './redacted-hub-trace.mjs';

const account = process.env.CLOUDFLARE_ACCOUNT_ID || '';
const token = process.env.CLOUDFLARE_API_TOKEN || '';
const rows = [];
if (!/^[a-f0-9]{32}$/i.test(account) || !token) {
  console.log('Live trace BLOCKED: Worker credentials unavailable.');
  process.exit(2);
}
const endpoint = 'https://api.cloudflare.com/client/v4/accounts/' + account + '/workers/scripts/chess-publisher-hub-api-beta/tails';
const auth = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
let tailId = '', socket, opened = false, closed = false, parseFailures = 0, events = 0;
let exitCode = 0;
try {
  const response = await fetch(endpoint, { method: 'POST', headers: auth, body: JSON.stringify({ filters: [] }), redirect: 'error', signal: AbortSignal.timeout(10000) });
  console.log('Tail session creation HTTP:', response.status);
  if (!response.ok) throw Error('tail creation refused');
  const body = await response.json();
  if (body.success !== true || !body.result || !/^[a-f0-9]{32}$/i.test(body.result.id)) throw Error('tail identity missing');
  tailId = body.result.id;
  const url = new URL(body.result.url);
  if (url.protocol !== 'wss:' || url.hostname !== 'tail.developers.workers.dev' || url.username || url.password || url.port) throw Error('unexpected trace host');
  await new Promise(resolve => {
    let settled = false;
    let timer = setTimeout(() => finish(), 35000);
    let postEventTimer = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (postEventTimer) clearTimeout(postEventTimer);
      try { socket?.close(); } catch {}
      resolve();
    };
    socket = new WebSocket(url, 'trace-v1');
    socket.binaryType = 'arraybuffer';
    socket.addEventListener('open', () => {
      opened = true;
      void fetch('https://api.chess-publisher.org/api/v1/health', { cache: 'no-store', signal: AbortSignal.timeout(7000) })
        .then(res => console.log('Public health control HTTP:', res.status))
        .catch(() => console.log('Public health control unavailable'));
    });
    socket.addEventListener('message', event => {
      if (events >= 2000) { finish(); return; }
      try {
        const raw = typeof event.data === 'string' ? event.data : Buffer.from(event.data).toString('utf8');
        const parsed = JSON.parse(raw);
        for (const trace of Array.isArray(parsed) ? parsed : [parsed]) {
          if (++events > 2000) { finish(); break; }
          const row = summarizeTrace(trace);
          if (row) rows.push(row);
        }
        if (rows.length > 0 && !postEventTimer) {
          postEventTimer = setTimeout(() => finish(), 2500);
        }
      } catch { parseFailures++; }
    });
    socket.addEventListener('close', () => { closed = true; finish(); });
    socket.addEventListener('error', () => finish());
  });
  console.log('Trace connected:', opened, 'events:', events, 'recognized routes:', rows.length, 'parse failures:', parseFailures, 'closed early:', closed);
  for (const entry of aggregate(rows)) console.log(JSON.stringify(entry));
  if (!opened || !rows.length) exitCode = 2;
  else console.log('LIVE_REDACTED_TRACE=COLLECTED (sample only; does not prove storage availability)');
} catch {
  console.log('Live trace blocked or failed.');
  exitCode = 2;
} finally {
  try { socket?.close(); } catch {}
  if (tailId) {
    try {
      const response = await fetch(endpoint + '/' + tailId, { method: 'DELETE', headers: auth, redirect: 'error', signal: AbortSignal.timeout(10000) });
      console.log('Tail session cleanup HTTP:', response.status);
      if (!response.ok) exitCode = 2;
    } catch { console.log('Tail session cleanup failed; provider expiry applies.'); exitCode = 2; }
  }
  process.exit(exitCode);
}
