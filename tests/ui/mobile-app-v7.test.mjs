import fs from 'node:fs';

const cssPath = 'production-web/web/mobile-app-v7.css';
const jsPath = 'production-web/web/mobile-app-v7.js';
const bridgePath = 'production-web/web/ui-v6-production.js';

for (const path of [cssPath, jsPath, bridgePath]) {
  if (!fs.existsSync(path)) throw new Error(`Missing ${path}`);
}

const css = fs.readFileSync(cssPath, 'utf8');
const js = fs.readFileSync(jsPath, 'utf8');
const bridge = fs.readFileSync(bridgePath, 'utf8');

const requireText = (source, needle, message) => {
  if (!source.includes(needle)) throw new Error(message || `Missing marker: ${needle}`);
};

requireText(css, 'Mobile App v7', 'Mobile app CSS identity is missing.');
requireText(css, '@media (max-width: 768px)', 'Mobile shell must be phone-only.');
requireText(css, 'grid-template-columns: repeat(5, minmax(0, 1fr))', 'Five-slot bottom navigation is missing.');
requireText(css, '.cp-mobile-more-sheet', 'More bottom sheet styling is missing.');
requireText(css, 'env(safe-area-inset-bottom)', 'Safe-area handling is missing.');
requireText(css, 'left: -10000px !important', 'Legacy tab strip must be moved off-canvas on phones.');
requireText(css, 'touch-action: manipulation', 'Mobile touch targets are not hardened.');

requireText(js, "root.dataset.cpMobileApp = '7'", 'Mobile app runtime marker is missing.');
requireText(js, "{ key: 'main', label: 'Setup'", 'Setup primary navigation is missing.');
requireText(js, "{ key: 'registration', label: 'Players'", 'Players primary navigation is missing.');
requireText(js, "{ key: 'pairings', label: 'Pairings'", 'Pairings primary navigation is missing.');
requireText(js, "{ key: 'standings', label: 'Standings'", 'Standings primary navigation is missing.');
requireText(js, "label: 'Online & Cloud'", 'Online & Cloud More item is missing.');
requireText(js, "label: 'Chess-Results'", 'Chess-Results More item is missing.');
requireText(js, 'window.showTab(legacyId, tab)', 'Mobile navigation must delegate to the existing showTab function.');
requireText(js, 'tab.click()', 'Existing tab button fallback is missing.');
requireText(js, 'friendlyDisabledMessage', 'Disabled tournament stages need user feedback.');
requireText(js, 'Add players first. Pairings will unlock automatically.', 'Pairings disabled feedback is missing.');
requireText(js, 'normalizeEscapedDialogText', 'Escaped newline cleanup for mobile dialogs is missing.');
requireText(js, 'NodeFilter.SHOW_TEXT', 'Mobile dialog cleanup must sanitize rendered text nodes only.');
requireText(js, "style.setProperty('white-space', 'pre-line')", 'Cleaned mobile dialog line breaks are not rendered as paragraphs.');
requireText(js, 'watchDialogText();', 'Mobile dialog cleanup observer is not started.');

if (/tabDgt|DGT Boards|label:\s*['"]DGT/i.test(js)) {
  throw new Error('DGT must not appear in the Web mobile navigation.');
}

const forbiddenLogic = [
  /window\.showTab\s*=(?!=)/,
  /executePairing|generatePairings|pairingchecker|Gacrux|bbpPairings/i,
  /exportTRF|exportTrf/i,
  /window\.(?:saveAll|cloudSync|chessResults)\w*\s*=/i
];
for (const pattern of forbiddenLogic) {
  if (pattern.test(js)) throw new Error(`Mobile presentation crosses protected logic boundary: ${pattern}`);
}

requireText(bridge, 'Mobile App v7 is intentionally a separate presentation module', 'Production bridge does not load Mobile App v7.');
requireText(bridge, 'link.href = `/web/mobile-app-v7.css${query}`', 'Cache-busted Mobile App v7 CSS loading is missing.');
requireText(bridge, 'script.src = `/web/mobile-app-v7.js${query}`', 'Cache-busted Mobile App v7 JS loading is missing.');

console.log('PASS Mobile App v7 presentation contract: five-slot app navigation, More sheet, disabled-state feedback, dialog text cleanup, DGT excluded, protected logic untouched.');


// Mobile ergonomics: keep these guards in the presentation layer.
requireText(css, '@media screen and (max-width: 768px)', 'New touch rules must not affect print or desktop.');
requireText(css, 'min-width: 44px !important', 'Header commands need a usable touch target.');
requireText(css, 'env(safe-area-inset-left)', 'Landscape notch clearance is missing.');
requireText(css, '.cp-mobile-nav-item:focus-visible', 'Keyboard focus must remain visible.');
requireText(css, '.cp-mobile-more-item[hidden]', 'Unavailable menu items must remain hidden.');
requireText(js, 'backdrop.tabIndex = -1', 'Invisible backdrop must not enter the tab order.');
requireText(js, 'sheet.inert = true', 'Closed More sheet must not receive focus.');
requireText(js, 'sheet.inert = false', 'Open More sheet must support keyboard navigation.');
requireText(js, 'button.hidden = !tab', 'Absent legacy sections must not be offered.');


// Mobile registration, existing result selection and visual viewport.
requireText(css, '#registration .registration-lists', 'Mobile registration needs a dedicated stacked layout.');
requireText(css, '.cp-mobile-fide-add', 'FIDE rows need a phone-sized explicit add action.');
requireText(css, '#pairings .result-main-grid button', 'Game result actions need large targets.');
requireText(css, 'z-index: 2147483010 !important', 'Application modals must cover phone navigation.');
requireText(css, 'var(--cpm-visible-height, 100dvh)', 'Keyboard-adjusted viewport height is missing.');
requireText(js, 'row.dispatchEvent(new MouseEvent', 'Mobile add must invoke the existing rating dialog handler.');
requireText(js, 'new MutationObserver(enhanceFideRows)', 'Dynamically refreshed FIDE results need add actions.');
requireText(js, 'Back to boards', 'Arbiters need a return shortcut from the result panel.');
requireText(js, 'window.visualViewport', 'Keyboard handling must be based on the visible viewport.');
requireText(js, 'Math.abs(viewport.scale - 1)', 'Pinch zoom must not be mistaken for a keyboard.');
