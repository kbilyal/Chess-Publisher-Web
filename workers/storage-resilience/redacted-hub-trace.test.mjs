import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeTrace, aggregate } from './redacted-hub-trace.mjs';

test('summarizeTrace and aggregate redact private fields and emit only allowlisted metadata', () => {
  const sample = {
    outcome: 'ok',
    wallTime: 412.6,
    event: {
      request: {
        method: 'PUT',
        url: 'https://api.chess-publisher.org/api/v1/cloud/tournaments/cloud_secret123/snapshot?token=leak'
      },
      response: { status: 503 }
    },
    logs: [{ message: ['b2_cap_exceeded private/organizers/org_1/tournaments/secret.json'] }],
    exceptions: [{ message: 'transaction_cap_exceeded bearer_token_leak' }]
  };
  const row = summarizeTrace(sample);
  assert.deepEqual(row, {
    route: 'cloud-current-snapshot',
    method: 'PUT',
    status: 503,
    outcome: 'ok',
    wallMs: 413,
    codes: ['transaction_cap_exceeded', 'b2_cap_exceeded']
  });
  const agg = aggregate([row]);
  const serialized = JSON.stringify(agg);
  assert.equal(serialized.includes('cloud_secret123'), false);
  assert.equal(serialized.includes('leak'), false);
  assert.equal(serialized.includes('org_1'), false);
});
