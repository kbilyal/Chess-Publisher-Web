import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function storage(seed: Record<string, string> = {}) {
  const values = new Map(Object.entries(seed));
  return {
    getItem(key: string) { return values.has(key) ? values.get(key)! : null; },
    setItem(key: string, value: string) { values.set(key, String(value)); },
    removeItem(key: string) { values.delete(key); }
  };
}

type Call = { url: string; init: RequestInit; body: any };
const calls: Call[] = [];
let adminLinkOverride = '';
let expireContinuityOnce = false;
const fixtureSid = 'A'.repeat(32);
const fixtureCreator = 'B'.repeat(32);
const fixtureUploadParameters = '&sid=' + fixtureSid + '&sid1=' + fixtureCreator + '&source=21&lan=0&time=22112026213520';
const fixtureAdminParameters = '&tnr_sec=' + fixtureSid + '&luser_sec=' + fixtureCreator;
const tournament = {
  name: 'Desktop synced tournament',
  cloud: { cloudTournamentId: 'cloud-123', internalId: 'desktop-local-123' },
  chessResults: { key: '1492376', clientId: 'cr-client-123' },
  settings: { tnr: '1492376' }
};

(globalThis as any).window = { location: { hostname: 'web.chess-publisher.org' } };
(globalThis as any).sessionStorage = storage({ 'cpstudio.organizerToken.session': 'test-organizer-token' });
(globalThis as any).localStorage = storage({ fide_tournament_manager_v2: JSON.stringify(tournament) });
(globalThis as any).fetch = async (url: string, init: RequestInit = {}) => {
  const parsedBody = init.body ? JSON.parse(String(init.body)) : {};
  calls.push({ url: String(url), init, body: parsedBody });
  const operation = String(url).split('/').pop();
  if (String(url).endsWith('/api/auth/bridge-token')) {
    return new Response(JSON.stringify({
      ok: true,
      token: 'google-bridge-jwt',
      exp: Math.floor(Date.now() / 1000) + 900
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (operation === 'admin-link' && expireContinuityOnce) {
    expireContinuityOnce = false;
    return Response.json({ ok: false, code: 'OWNERSHIP_PROOF_EXPIRED' }, { status: 403 });
  }
  const payload = operation === 'claim'
    ? { ok: true, key: parsedBody.key, ownershipProof: `auto-continuity-${parsedBody.key}` }
    : operation === 'create'
      ? { ok: true, key: '1555001', ownershipProof: 'created-continuity-1555001', federation: 'XXX', mode: 'test' }
      : operation === 'admin-link'
        ? { ok: true, key: parsedBody.key, url: adminLinkOverride || (parsedBody.section === 'upload'
          ? 'https://chess-results.com/UploadData.aspx?tnr=' + parsedBody.key + fixtureUploadParameters
          : 'https://chess-results.com/Stammdaten.aspx?key1=' + parsedBody.key + fixtureAdminParameters) }
        : operation === 'unlink'
          ? { ok: true, key: parsedBody.key, canUnlink: true }
          : operation === 'publish'
            ? { ok: true, key: parsedBody.key, uploaded: true }
            : { ok: true, sidVerified: true };
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  });
};

const { chessResultsApi, REMOTE_CHESS_RESULTS_API_PREFIX, ChessResultsApiError, setGoogleSessionBridgeActive } = await import('../../chessResults/api');
const { setExpectedGoogleOrganizer } = await import('../../cloud/cloudWorkspaceApi');

await chessResultsApi.test();
assert.equal(calls.length, 1);
assert.equal(calls[0].url, `${REMOTE_CHESS_RESULTS_API_PREFIX}test`, 'Production Companion must call the deployed Chess-Results Worker, not GitHub Pages /api.');
const productionHeaders = new Headers(calls[0].init.headers);
assert.equal(productionHeaders.get('Authorization'), 'Bearer test-organizer-token', 'Production Worker call must use the authenticated Organizer Token.');
assert.equal(productionHeaders.get('Content-Type'), 'application/json');
assert.equal(calls[0].init.method, 'POST');

calls.length = 0;
await chessResultsApi.publish({ key: '1492376', xml: '<chessresults />' });
assert.equal(calls.length, 2, 'Existing Desktop TNR must transparently recover continuity before first Web publish.');
assert.equal(calls[0].url, `${REMOTE_CHESS_RESULTS_API_PREFIX}claim`);
assert.equal(calls[0].body.key, '1492376');
assert.equal(calls[0].body.cloudTournamentId, 'cloud-123', 'Automatic continuity must use the synchronized Desktop/Cloud tournament identity.');
assert.equal(calls[0].body.clientId, 'cr-client-123');
assert.equal(calls[1].url, `${REMOTE_CHESS_RESULTS_API_PREFIX}publish`);
assert.equal(calls[1].body.ownershipProof, 'auto-continuity-1492376', 'Recovered continuity must be supplied internally to the protected Worker contract.');
assert.equal(calls[1].body.cloudTournamentId, 'cloud-123');

calls.length = 0;
await chessResultsApi.adminLink({ key: '1492376', section: 'admin' });
assert.equal(calls.length, 1, 'Recovered TNR continuity should remain transiently cached for the current authenticated session.');
assert.equal(calls[0].url, `${REMOTE_CHESS_RESULTS_API_PREFIX}admin-link`);
assert.equal(calls[0].body.ownershipProof, 'auto-continuity-1492376');

calls.length = 0;
await chessResultsApi.adminLink({ key: '1492376', section: 'upload' });
assert.equal(calls.length, 1, 'Upload Data must reuse the recovered TNR continuity without another ownership round-trip.');
assert.equal(calls[0].url, `${REMOTE_CHESS_RESULTS_API_PREFIX}admin-link`);
assert.equal(calls[0].body.key, '1492376');
assert.equal(calls[0].body.section, 'upload');
assert.equal(calls[0].body.ownershipProof, 'auto-continuity-1492376');

calls.length = 0;
const created = await chessResultsApi.create({ tournament: 'Test tournament', federation: 'BUL', mode: 'test', clientId: 'new-client' });
assert.equal(created.key, '1555001');
await chessResultsApi.publish({ key: '1555001', xml: '<chessresults />' });
assert.equal(calls.filter(call => call.url.endsWith('/claim')).length, 0, 'A newly created TNR must use the transient continuity returned by GETKEY without a separate ownership step.');
assert.equal(calls.at(-1)?.body.ownershipProof, 'created-continuity-1555001');

calls.length = 0;
expireContinuityOnce = true;
await chessResultsApi.adminLink({ key: '1492376', section: 'admin' });
assert.deepEqual(calls.map(call => call.url.split('/').at(-1)), ['admin-link', 'claim', 'admin-link']);

const { openChessResultsPage } = await import('../../chessResults/openPage');
const navigations: string[] = [];
const popups: Array<{ opener: unknown; closed: boolean }> = [];
(globalThis as any).window.open = (url: string, target: string) => {
  assert.equal(url, 'about:blank');
  assert.equal(target, '_blank');
  const popup = {
    opener: {},
    closed: false,
    location: { replace(url: string) { navigations.push(url); } },
    close() { this.closed = true; },
  };
  popups.push(popup);
  return popup;
};
calls.length = 0;
const open = openChessResultsPage('1492376', 'upload');
assert.equal(popups.length, 1, 'Open the tab synchronously while the user click is active.');
assert.equal(popups[0].opener, null);
await open;
assert.equal(navigations[0], 'https://chess-results.com/UploadData.aspx?tnr=1492376' + fixtureUploadParameters);
assert.equal(calls[0].body.timeZone, Intl.DateTimeFormat().resolvedOptions().timeZone);
adminLinkOverride = 'https://example.invalid/UploadData.aspx?tnr=1492376' + fixtureUploadParameters;
await assert.rejects(openChessResultsPage('1492376', 'upload'), /invalid authenticated link/);
assert.equal(popups[1].closed, true);
assert.equal(navigations.length, 1);
adminLinkOverride = 'https://chess-results.com/UploadData.aspx?tnr=1492376';
await assert.rejects(openChessResultsPage('1492376', 'upload'), /invalid authenticated link/);
assert.equal(popups[2].closed, true);
(globalThis as any).window.open = () => null;
calls.length = 0;
await assert.rejects(openChessResultsPage('1492376', 'upload'), /Allow pop-ups/);
assert.equal(calls.length, 0, 'A blocked tab should not request a privileged link.');

const workspaceSource = readFileSync(resolve(process.cwd(), 'src/companion/CompanionWorkspace.tsx'), 'utf8');
assert.match(
  workspaceSource,
  /const openChessResultsUpload = async \(\) => \{[\s\S]*await openChessResultsPage\(tnr, 'upload'\)/,
  'Web Companion Upload Data must request a server-generated authenticated UploadData.aspx URL.'
);
assert.match(
  workspaceSource,
  /data-chess-results-upload-data[\s\S]*onClick=\{openChessResultsUpload\}[\s\S]*Upload data/,
  'Chess-Results status card must expose the Upload Data button when a TNR exists.'
);
assert.match(
  workspaceSource,
  /const modeChanged = isTnr\(key\)[\s\S]*requestedMode !== linkedMode;/,
  'Publish must detect a Real/Test mode change on an already linked Chess-Results TNR.'
);
assert.match(
  workspaceSource,
  /const requiresFreshTnr = Boolean\(current\.chessResults\?\.freshTnrRequired \|\| modeChanged\);/,
  'A mode mismatch must mark the existing Chess-Results identity as requiring a fresh TNR.'
);
assert.match(
  workspaceSource,
  /if \(!isTnr\(key\) \|\| requiresFreshTnr\)/,
  'Publish must request GETKEY for a new TNR instead of reusing a Real TNR for a Test tournament.'
);
assert.match(
  workspaceSource,
  /federation: initial\.federation,[\s\S]*mode: current\.settings\.tournamentType/,
  'Fresh TNR creation must use the current tournament mode and the exporter federation (XXX for Test).'
);

assert.match(
  workspaceSource,
  /const chessResultsPublishLockRef = useRef\(false\);/,
  'Chess-Results Publish must be single-flight so a double click cannot issue multiple GETKEY requests.'
);
assert.match(
  workspaceSource,
  /if \(!isTnr\(oldKey\) \|\| chessResultsPublishLockRef\.current\) return;/,
  'The recovery GETKEY path must share the same single-flight lock.'
);
assert.match(
  workspaceSource,
  /const localBeforeSync = tournamentRef\.current;[\s\S]*settings: \{ \.\.\.localBeforeSync\.settings, tnr: '' \}[\s\S]*key: ''[\s\S]*await cloud\.syncNow\(tournamentRef\.current\);/,
  'A Real/Test rollover must detach the previous TNR before Cloud sync instead of synchronizing mixed mode/key identity.'
);
assert.match(
  workspaceSource,
  /const transitionFederation = transitionMode === 'test'[\s\S]*\? 'XXX'/,
  'The atomic Test rollover must stage federation XXX before requesting the replacement TNR.'
);
assert.match(
  workspaceSource,
  /const replacedKey = transitionedFromTnr \|\| \(requiresFreshTnr/,
  'The previous TNR must be retained only for audit while the replacement TNR becomes the active identity.'
);
assert.match(
  workspaceSource,
  /const linkedModeBeforeSync = explicitLinkedModeBeforeSync[\s\S]*linkedFederationBeforeSync === 'XXX' \? 'test' : isTnr\(linkedKeyBeforeSync\) \? 'real'/,
  'Legacy synchronized TNRs without an explicit mode must still infer Test from XXX and Real from a non-XXX linked key.'
);
const lockReleaseMatches = workspaceSource.match(/chessResultsPublishLockRef\.current = false;/g) || [];
assert.equal(lockReleaseMatches.length, 2, 'Both Chess-Results GETKEY paths must always release the single-flight lock.');

(globalThis as any).window.location.hostname = 'localhost';
calls.length = 0;
await chessResultsApi.test();
assert.equal(calls[0].url, '/api/chess-results/test', 'Local/dev Companion must keep the same-origin product API route.');
assert.equal(new Headers(calls[0].init.headers).get('Authorization'), 'Bearer test-organizer-token');

(globalThis as any).sessionStorage = storage();
(globalThis as any).localStorage = storage();
await assert.rejects(
  () => chessResultsApi.test(),
  (error: unknown) => error instanceof ChessResultsApiError && error.code === 'organizer_token_required' && error.status === 401,
  'Chess-Results publication must fail closed without an authenticated Organizer Token.'
);

assert.match(workspaceSource, /identityBeforeSync = \{[\s\S]*cloudTournamentId[\s\S]*internalId[\s\S]*name[\s\S]*mode:/, 'Publish must capture the intended tournament identity before Cloud synchronization.');
assert.match(workspaceSource, /Tournament identity changed during Cloud synchronization\. No Chess-Results TNR was created\./, 'Publish must fail before GETKEY when Cloud synchronization changes tournament identity.');
assert.match(workspaceSource, /tournament: identityBeforeSync\.name/, 'GETKEY must use the pre-confirmed tournament name, not a post-sync replacement object.');
assert.match(workspaceSource, /mode: identityBeforeSync\.mode/, 'GETKEY must use the pre-confirmed tournament mode.');
const companionCloudActionsSource = readFileSync(resolve(process.cwd(), 'src/companion/companionCloudActions.ts'), 'utf8');
assert.match(companionCloudActionsSource, /async function pullChangesOnly/, 'Companion must expose a true Cloud-to-Web pull-only path.');
assert.match(companionCloudActionsSource, /A Pull command must never upload Web changes\./, 'Pull must never reverse direction into a Push.');
assert.match(companionCloudActionsSource, /Push is strictly Web -> Cloud\./, 'Confirmed Push must never perform an implicit Pull or merge.');
assert.match(companionCloudActionsSource, /Cloud has newer Desktop changes or a synchronization conflict\. Pull Cloud → Web before pushing or publishing\./, 'Push must fail closed when Cloud is newer.');
assert.match(companionCloudActionsSource, /resolveConflict: \(tournament: Tournament\) => smartPullChanges/, 'Three-way merge must be exposed only as an explicit conflict-resolution action.');

// Google bridge session must outrank any stale cpweb/cpstudio legacy organizer token in storage.
(globalThis as any).window.location.hostname = 'web.chess-publisher.org';
(globalThis as any).sessionStorage = storage();
(globalThis as any).localStorage = storage({
  'cpweb.organizerToken.remembered': 'stale-legacy-organizer-token',
  fide_tournament_manager_v2: JSON.stringify(tournament)
});
setExpectedGoogleOrganizer('org_google_active');
setGoogleSessionBridgeActive(true);
calls.length = 0;
await chessResultsApi.publish({ key: '1492376', xml: '<chessresults />' });
const bridgeCall = calls.find(call => call.url.endsWith('/api/auth/bridge-token'));
assert.ok(bridgeCall, 'Google session must mint a bridge token even when stale cpweb.organizerToken.remembered exists.');
const publishWithBridge = calls.find(call => call.url.endsWith('/publish'));
assert.equal(
  new Headers(publishWithBridge?.init.headers).get('Authorization'),
  'Bearer google-bridge-jwt',
  'Active Google session must use its bridge JWT instead of a stale legacy Organizer Token.'
);
setGoogleSessionBridgeActive(false);
setExpectedGoogleOrganizer('');

assert.match(workspaceSource, /isUnregisteredTnr/, 'Companion must detect TNR_NOT_REGISTERED responses explicitly.');
assert.match(workspaceSource, /data-chess-results-unregistered-recovery/, 'Unverified TNR must expose in-app recovery to create a verified Web TNR.');

console.log('PASS Companion Chess-Results transport: Organizer Token auth + Google bridge precedence + automatic Desktop/Cloud TNR continuity + Test/Real TNR identity replacement + no user-facing ownership step + local route + fail-closed token guard.');
