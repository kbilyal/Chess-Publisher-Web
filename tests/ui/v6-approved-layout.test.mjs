import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const app = read('src/App.tsx');
const header = read('src/components/Header.tsx');
const main = read('src/main.tsx');
const css = read('src/ui-v6-approved.css');

// The organizer ships separately. Check its actual Web navigation while
// enforcing the results-only React entry point used by the Companion.
const organizer = read('deploy/public-site/desktop-web/workspace-ui.js');
const portal = read('src/arbiter/ArbiterPortal.tsx');
const mobile = read('src/arbiter/arbiter.css');
const desktop = read('src/arbiter/arbiter-desktop-dense.css');
assert.match(main, /root\.render\(<StrictMode><ArbiterPortal \/><\/StrictMode>\)/);
assert.doesNotMatch(main, /<App\b|<CompanionWorkspace\b|<OnlineCloudProvider\b/);
assert.ok(app.includes('<CompanionWorkspace cloud={companionCloud} />'));
for (const marker of [
  "tabMain: 'Setup'", "tabRegistration: 'Players'", "tabPairings: 'Pairings'",
  "tabStandings: 'Standings'", "tabChessResults: 'Publish'", "desktopLabel.textContent = 'Hub & Chess-Results'",
  "setAttribute('role', 'tablist')", "setAttribute('aria-selected', String(active))",
  "event.key === 'ArrowRight'", "event.key === 'ArrowLeft'", 'tabs[nextIdx].click()'
]) assert.ok(organizer.includes(marker), 'Missing Web navigation behavior: ' + marker);
for (const marker of [
  'arbiter-round-toolbar', 'arbiter-board-search', 'arbiter-board-card',
  'arbiter-result-buttons', 'chooseResult(result)', 'void submitAll()', 'confirmOverwrite'
]) assert.ok(portal.includes(marker), 'Missing Companion control: ' + marker);
for (const marker of ['.arbiter-round-toolbar', '.arbiter-board-card', '.arbiter-result-buttons']) {
  assert.ok(mobile.includes(marker) && desktop.includes(marker), 'Missing responsive style: ' + marker);
}
assert.match(mobile, /@media \(max-width: 700px\)/);
assert.match(desktop, /@media screen and \(min-width: 900px\)/);
assert.ok(!portal.includes('executePairing'), 'Arbiters must not generate pairings');

// Keep the retained organizer Header and archived styles independently validated.
for (const marker of [
  'cpv6-sidebar',
  'cpv6-topbar',
  'cpv6-mobile-nav',
  'onSelectTab(tab)',
  'onCreateNewTournament',
  'onExportPortableJson',
  'onImportPortableJson',
  'onOpenResetTournament',
  'onUndoReset',
  'onOpenTestRunner'
]) assert.ok(header.includes(marker), `approved UI v6 header contract missing: ${marker}`);

const baseCss = main.indexOf("import './index.css';");
const portalCss = main.indexOf("import './arbiter/arbiter.css';");
const desktopCss = main.indexOf("import './arbiter/arbiter-desktop-dense.css';");
assert.ok(baseCss >= 0 && portalCss > baseCss && desktopCss > portalCss, 'Companion style order');
assert.ok(!main.includes('ui-v6-approved.css'), 'Keep organizer styles out of the results portal');

for (const marker of [
  'grid-template-columns: minmax(0, 1fr) 308px',
  '.cpv6-progress-ring',
  '.cpv6-quick-actions',
  'data-active-tab="setup"',
  '@media (max-width: 1023px)',
  '@media (max-width: 720px)',
  '@media print'
]) assert.ok(css.includes(marker), `approved UI v6 CSS contract missing: ${marker}`);

assert.ok(!app.includes('executePairing'), 'presentation shell must not execute pairing logic directly');
assert.ok(!header.includes('executePairing'), 'header must not execute pairing logic directly');
assert.ok(!css.includes('MutationObserver'), 'approved UI v6 must not use runtime DOM migration');

console.log('Web navigation, responsive Arbiter Portal and retained v6 component checks passed.');
