// Aggregate only fixed route categories, HTTP status, durations and allowlisted
// provider error codes. Never emit raw trace events, URL, headers or logs.
const routes = [
  ['cloud-current-snapshot', /^\/api\/v1\/cloud\/tournaments\/[^/]+\/snapshot\/?$/],
  ['cloud-history', /^\/api\/v1\/cloud\/tournaments\/[^/]+\/revisions(?:\/[^/]+)?\/?$/],
  ['cloud-metadata', /^\/api\/v1\/cloud\/tournaments\/[^/]+\/?$/],
  ['cloud-list', /^\/api\/v1\/cloud\/(?:workspace|tournaments)\/?$/],
  ['arbiter-tournament', /^\/api\/v1\/arbiter\/tournament\/?$/],
  ['arbiter-results', /^\/api\/v1\/arbiter\/results\/?$/],
  ['health', /^\/api\/v1\/health\/?$/]
];
const codes = ['transaction_cap_exceeded', 'download_cap_exceeded', 'storage_cap_exceeded', 'bad_auth_token', 'expired_auth_token', 'unauthorized', 'service_unavailable', 'too_many_requests', 'b2_failure', 'b2_download_failed', 'b2_upload_failed', 'b2_auth_failed', 'b2_cap_exceeded', 'b2_rate_limited', 'storage_circuit_open', 'b2_unknown_write_outcome', 'arbiter_snapshot_unavailable', 'arbiter_snapshot_missing', 'cloud_snapshot_missing', 'cloud_save_unconfirmed', 'timeout', 'network_error'];
const outcomes = ['ok', 'exception', 'exceededCpu', 'exceededMemory', 'canceled', 'unknown', 'scriptNotFound', 'responseStreamDisconnected'];
export function summarizeTrace(trace) {
  let path;
  try { path = new URL(trace?.event?.request?.url).pathname; } catch { return null; }
  const route = routes.find(([, p]) => p.test(path))?.[0];
  if (!route) return null;
  const method = trace.event.request.method;
  if (!['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'].includes(method)) return null;
  const rawStatus = trace.event?.response?.status;
  const status = Number.isInteger(rawStatus) && rawStatus >= 100 && rawStatus <= 599 ? rawStatus : 0;
  const outcome = outcomes.includes(trace.outcome) ? trace.outcome : 'other';
  const wall = Number(trace.wallTime);
  const messages = JSON.stringify([trace.logs?.map(x => x.message), trace.exceptions?.map(x => x.message)]).toLowerCase();
  const matched = codes.filter(code => new RegExp('(?:^|[^a-z0-9_])' + code + '(?:$|[^a-z0-9_])').test(messages));
  return { route, method, status, outcome, wallMs: Number.isFinite(wall) && wall >= 0 && wall <= 3600000 ? Math.round(wall) : null, codes: matched };
}
export function aggregate(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!row) continue;
    const key = [row.route, row.method, row.status, row.outcome].join(' ');
    const group = groups.get(key) || { count: 0, durations: [], codes: {} };
    group.count++;
    if (row.wallMs !== null) group.durations.push(row.wallMs);
    for (const code of row.codes) group.codes[code] = (group.codes[code] || 0) + 1;
    groups.set(key, group);
  }
  return [...groups].map(([group, value]) => {
    const d = value.durations.sort((a, b) => a - b);
    return { group, count: value.count, wallP50Ms: d.length ? d[Math.floor((d.length - 1) * 0.5)] : null, wallMaxMs: d.length ? d.at(-1) : null, codes: value.codes };
  });
}
