import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  __resetSafePrintLocksForTests,
  buildStandalonePrintableHtml,
  isSafariWebKit,
  safeCopyText,
  triggerSafePrint,
} from '../src/utils/safePrint';

const read = (path: string) => readFileSync(path, 'utf8');

test('isSafariWebKit detects desktop Safari, iOS WebKit, and iPadOS desktop-class UA accurately', () => {
  assert.equal(
    isSafariWebKit('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15'),
    true
  );
  assert.equal(
    isSafariWebKit('Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'),
    true
  );
  assert.equal(
    isSafariWebKit('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'),
    false
  );
  assert.equal(
    isSafariWebKit('Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1'),
    false
  );

  // iPadOS desktop-class UA (reports MacIntel + touch points > 1)
  const origNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)',
        platform: 'MacIntel',
        maxTouchPoints: 5,
      },
    });
    assert.equal(isSafariWebKit(), true, 'iPadOS desktop-class UA must be detected as Safari/WebKit');
  } finally {
    if (origNav) Object.defineProperty(globalThis, 'navigator', origNav);
  }
});

test('triggerSafePrint does not unlock prematurely and cleans up via afterprint', async () => {
  const origWindow = (globalThis as any).window;
  const origDocument = (globalThis as any).document;
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;

  try {
    __resetSafePrintLocksForTests();
    const scheduledDelays: number[] = [];
    let printCalls = 0;
    let afterPrintCalls = 0;
    let blurred = false;
    const listeners = new Map<string, Array<() => void>>();

    const mockWindow: any = {
      print: () => { printCalls++; },
      addEventListener: (ev: string, fn: () => void) => {
        const list = listeners.get(ev) || [];
        list.push(fn);
        listeners.set(ev, list);
      },
      removeEventListener: (ev: string, fn: () => void) => {
        listeners.set(ev, (listeners.get(ev) || []).filter(f => f !== fn));
      },
      dispatchEvent: () => true,
      __cpExportTelemetry: [],
    };
    const mockDocument: any = {
      activeElement: { blur: () => { blurred = true; } },
      body: { offsetHeight: 120 },
    };
    (globalThis as any).window = mockWindow;
    (globalThis as any).document = mockDocument;
    (globalThis as any).setTimeout = (fn: () => void, ms?: number) => {
      scheduledDelays.push(Number(ms || 0));
      return origSetTimeout(fn, 999999) as any;
    };
    (globalThis as any).clearTimeout = (id: any) => origClearTimeout(id);

    const ok = triggerSafePrint({
      label: 'safari-standings',
      afterPrint: () => { afterPrintCalls++; },
    });
    assert.equal(ok, true);
    assert.equal(printCalls, 1);
    assert.equal(blurred, true, 'Active element should be blurred before print');
    assert.ok(
      scheduledDelays.some(ms => ms >= 30_000),
      `Expected default print unlock ceiling >= 30000ms, got ${JSON.stringify(scheduledDelays)}`
    );
    assert.equal(afterPrintCalls, 0, 'Must not tear down immediately');

    // Re-entrant call while still waiting for afterprint must be blocked
    assert.equal(triggerSafePrint({ label: 'safari-standings' }), false);

    // afterprint releases lock cleanly
    for (const fn of [...(listeners.get('afterprint') || [])]) fn();
    assert.equal(afterPrintCalls, 1);
  } finally {
    __resetSafePrintLocksForTests();
    (globalThis as any).window = origWindow;
    (globalThis as any).document = origDocument;
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
  }
});

test('safeCopyText falls back to execCommand when navigator.clipboard rejects or is unavailable', async () => {
  const origNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const origDoc = (globalThis as any).document;
  try {
    let execCalled = false;
    let selectedRange: [number, number] | null = null;
    let removed = false;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        clipboard: {
          writeText: async () => { throw new Error('NotAllowedError'); },
        },
      },
    });
    (globalThis as any).document = {
      body: { appendChild: () => {} },
      execCommand: (cmd: string) => {
        execCalled = cmd === 'copy';
        return true;
      },
      createElement: () => ({
        value: '',
        style: {},
        setAttribute: () => {},
        focus: () => {},
        select: () => {},
        setSelectionRange: (a: number, b: number) => { selectedRange = [a, b]; },
        remove: () => { removed = true; },
      }),
    };

    const copied = await safeCopyText('https://web.chess-publisher.org/?arbiter=abc');
    assert.equal(copied, true);
    assert.equal(execCalled, true);
    assert.deepEqual(selectedRange, [0, 'https://web.chess-publisher.org/?arbiter=abc'.length]);
    assert.equal(removed, true);
  } finally {
    if (origNav) Object.defineProperty(globalThis, 'navigator', origNav);
    (globalThis as any).document = origDoc;
  }
});

test('buildStandalonePrintableHtml produces self-contained printable HTML with escaped title and print toolbar', () => {
  const html = buildStandalonePrintableHtml('Open <A> & "B"', '<table><tr><td>OK</td></tr></table>');
  assert.match(html, /<!doctype html>/i);
  assert.match(html, /<title>Open &lt;A&gt; &amp; &quot;B&quot;<\/title>/);
  assert.match(html, /@media print/);
  assert.match(html, /\.cp-standalone-toolbar\s*\{\s*display:\s*none\s*!important;/);
  assert.match(html, /onclick="window\.print\(\)"/);
  assert.match(html, /<table><tr><td>OK<\/td><\/tr><\/table>/);
  assert.match(html, /-webkit-print-color-adjust:\s*exact/);
});

test('OrganizerPairingsReadOnly calls all React hooks before any early return', () => {
  const source = read('src/arbiter/OrganizerPairingsReadOnly.tsx');
  const fnStart = source.indexOf('export const OrganizerPairingsReadOnly');
  assert.ok(fnStart >= 0, 'Component declaration must exist');
  const body = source.slice(fnStart);
  const earlyReturn = body.indexOf('return null;');
  assert.ok(earlyReturn >= 0, 'Expected early return null guard');
  const afterReturn = body.slice(earlyReturn);
  assert.doesNotMatch(
    afterReturn,
    /\buse(?:State|Effect|Ref|Memo|Callback|Reducer|Context)\s*\(/,
    'No React hook may be called after an early return null'
  );
});

test('PrintDocumentModal and src/index.css hide .no-print and unclip modal wrappers during print', () => {
  const css = read('src/index.css');
  const modal = read('src/components/PrintDocumentModal.tsx');
  assert.match(css, /\.no-print\s*\{\s*display:\s*none\s*!important;\s*\}/);
  assert.match(css, /body\.cp-react-modal-printing\s+\.cp-print-modal-overlay/);
  assert.match(css, /body\.cp-react-modal-printing\s+\.cp-print-modal-box/);
  assert.match(css, /body\.cp-react-modal-printing\s+\.cp-print-modal-scroll/);
  assert.match(modal, /cp-react-modal-printing/);
  assert.match(modal, /Save HTML/);
  assert.match(modal, /buildStandalonePrintableHtml/);
});

test('desktop-web pdf-export.js/css and workspace.css harden Safari inline printing without auto-closing popups', () => {
  const pdfJs = read('deploy/public-site/desktop-web/pdf-export.js');
  const pdfCss = read('deploy/public-site/desktop-web/pdf-export.css');
  const wsCss = read('deploy/public-site/desktop-web/workspace.css');

  assert.doesNotMatch(pdfJs, /printViaSafariWindow/, 'Self-destructing Safari popup print path must be removed');
  assert.doesNotMatch(pdfJs, /Object\.hasOwn\(/, 'Use Object.prototype.hasOwnProperty.call for older Safari');
  assert.match(pdfJs, /safari-inline-print/);
  assert.match(pdfJs, /data-export-html/);
  assert.match(pdfJs, /buildStandalonePrintableHtml/);
  assert.match(pdfJs, /openStandalonePrintView/);
  assert.match(pdfJs, /window\.addEventListener\('beforeprint', handleNativeBeforePrint\)/);
  assert.match(pdfJs, /const PRINT_UNLOCK_FALLBACK_MS = 120000;/);
  assert.match(pdfCss, /body\.cp-printing-active > #screenPrintReport/);
  assert.match(pdfCss, /\[data-export-html\]/);
  assert.match(pdfCss, /\.cp-pdf-error\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);
  assert.match(pdfCss, /\.cp-pdf-dialog-actions\s*\{/);
  assert.doesNotMatch(pdfCss, /\.cp-pdf-dialog-foot\s+div\b/, 'Use .cp-pdf-dialog-actions instead of broad .cp-pdf-dialog-foot div selector');
  assert.match(pdfCss, /\.cp-pdf-paper th[\s\S]*position:\s*static\s*!important;/);
  assert.match(pdfJs, /class="cp-pdf-dialog-actions"/);
  assert.match(wsCss, /@media print\s*\{[\s\S]*#appWindow\s*\{[\s\S]*display:\s*none\s*!important;/);
  assert.match(wsCss, /@supports \(-webkit-touch-callout: none\)[\s\S]*font-size:\s*16px\s*!important;/);
});

test('public/desktop-web runtime guards AbortSignal.timeout, recovers IDB handles, pre-opens popups, and fixes SW redirects', () => {
  for (const file of [
    'deploy/public-site/desktop-web/host.js',
    'deploy/public-site/desktop-web/login.mjs',
    'deploy/public-site/site-auth.js',
    'deploy/public-site/pairing-preview/app.mjs',
  ]) {
    const src = read(file);
    const rawCalls = [...src.matchAll(/(?<!function\s)AbortSignal\.timeout\(/g)];
    assert.equal(rawCalls.length, 1, `${file} should call AbortSignal.timeout only inside timeoutSignal helper`);
    assert.match(src, /function timeoutSignal\(/, `${file} must define timeoutSignal fallback`);
  }

  const buildPy = read('deploy/public-site/desktop-web/build-workspace.py');
  assert.match(buildPy, /viewport-fit=cover/);
  assert.match(buildPy, /db\.onclose=\(\)=>\{idbPromise=null;\}/);
  assert.match(buildPy, /db\.onversionchange=/);
  assert.match(buildPy, /db\.onclose=\(\)=>\{fideCacheDbPromise=null;\}/);
  assert.match(buildPy, /cpIsIdbClosedError/);
  assert.match(buildPy, /window\.addEventListener\("pagehide"/);
  assert.match(buildPy, /let __cpPopup=null;\s*\n\s*try\{__cpPopup=window\.open\("","_blank"\);\}catch\(_\)\{\}/);

  const sw = read('public/sw.js');
  assert.match(sw, /if \(response\.redirected\)/);
  assert.match(sw, /response\.ok && response\.type === 'basic'/);

  const host = read('deploy/public-site/desktop-web/host.js');
  assert.match(host, /navigator\.storage\?\.persist/);
  assert.match(host, /removeAttribute\('accept'\)/);
  assert.match(host, /memoryFallback/);

  const fideCache = read('deploy/public-site/desktop-web/fide-cache.js');
  assert.match(fideCache, /transaction = db\.transaction\(storeName, 'readonly'\);/);
  assert.match(fideCache, /transaction = db\.transaction\(storeName, 'readwrite'\);/);
});
