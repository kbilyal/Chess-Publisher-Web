import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, createDecipheriv } from 'node:crypto';
import { setImmediate } from 'node:timers/promises';

const source = readFileSync(new URL('../deploy/public-site/desktop-web/mac-sign-in.mjs', import.meta.url), 'utf8');
const token = 'cp_org_' + 'X'.repeat(32);
async function run({ mismatch, reject, malformed, missing } = {}) {
  const calls = [], key = randomBytes(32);
  const elements = { button: { hidden: true }, '#google': {}, '[role=status]': {} };
  let callback, returned, cleared;
  const window = {};
  window.top = window;
  runInNewContext(source, {
    window, AbortSignal, TextEncoder, crypto, Uint8Array,
    location: { hash: missing ? '' : '#' + key.toString('hex'), pathname: '/app/mac-sign-in', replace(url) { returned = url; } },
    history: { replaceState(_a, _b, url) { cleared = url; } },
    document: {
      querySelector: name => elements[name], createElement: () => ({}),
      head: { append(script) { script.onload(); } }
    },
    google: { accounts: { id: { initialize(options) { callback = options.callback; }, renderButton() {} } } },
    fetch: async (url, opts) => {
      assert.equal(cleared, '/app/mac-sign-in');
      assert.equal(opts.redirect, 'error');
      assert.equal(opts.credentials, 'include');
      assert.ok(url.startsWith('https://api.chess-publisher.org/api/auth/'));
      const path = url.split('/').pop();
      calls.push(path);
      if (path === 'desktop-tokens') assert.equal(opts.headers['X-Expected-Organizer'], 'org1');
      return { ok: !(reject && path === 'desktop-tokens'), json: async () => ({
        ok: true, googleClientId: 'test', organizer: { id: 'org1' },
        user: { organizerId: mismatch ? 'org2' : 'org1' }, token: malformed ? 'bad' : token
      }) };
    }
  });
  for (let i = 0; i < 50 && !callback && !missing; i++) await setImmediate();
  if (missing) { assert.deepEqual(calls, []); return; }
  await callback({ credential: 'fixture' });
  assert.deepEqual(calls, ['config', 'google']);
  if (mismatch) { assert.ok(elements.button.hidden); return; }
  assert.equal(elements.button.hidden, false);
  await Promise.all([elements.button.onclick(), elements.button.onclick()]);
  assert.deepEqual(calls, ['config', 'google', 'desktop-tokens']);
  if (reject || malformed) { assert.equal(returned, undefined); return; }
  assert.match(returned, /^org\.chesspublisher\.macos:\/\/organizer#[a-f0-9]{134}$/);
  const box = Buffer.from(returned.split('#')[1], 'hex');
  const decipher = createDecipheriv('aes-256-gcm', key, box.subarray(0, 12));
  decipher.setAuthTag(box.subarray(-16));
  assert.equal(Buffer.concat([decipher.update(box.subarray(12, -16)), decipher.final()]).toString(), token);
}
test('requires a Mac session', () => run({ missing: true }));
test('requires matching Google organizer', () => run({ mismatch: true }));
test('requires confirmation and returns one encrypted token', () => run());
test('rejects failed issuance', () => run({ reject: true }));
test('rejects invalid tokens', () => run({ malformed: true }));
