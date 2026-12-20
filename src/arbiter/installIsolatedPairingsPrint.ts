import { isSafariWebKit, recordExportTelemetry } from '../utils/safePrint';

const PRINT_ROOT_ID = 'cp-organizer-pairings-print-root';
const PRINT_BODY_CLASS = 'cp-organizer-pairings-isolated-print';
let cleanupTimer: number | null = null;
let safariArmTimer: number | null = null;
let activeFinish: (() => void) | null = null;
let isolatedPrintActive = false;

function cleanupPrintClone() {
  if (activeFinish) {
    window.removeEventListener('afterprint', activeFinish);
    window.removeEventListener('focus', activeFinish);
    window.removeEventListener('pointerdown', activeFinish);
    activeFinish = null;
  }
  document.body.classList.remove(PRINT_BODY_CLASS);
  document.getElementById(PRINT_ROOT_ID)?.remove();
  if (cleanupTimer !== null) {
    window.clearTimeout(cleanupTimer);
    cleanupTimer = null;
  }
  if (safariArmTimer !== null) {
    window.clearTimeout(safariArmTimer);
    safariArmTimer = null;
  }
  isolatedPrintActive = false;
}

function printIsolated(sheet: HTMLElement) {
  if (isolatedPrintActive) {
    recordExportTelemetry({ action: 'print', status: 'blocked-reentrant', label: 'isolated-pairings' });
    return;
  }
  cleanupPrintClone();
  isolatedPrintActive = true;

  try {
    (document.activeElement as HTMLElement | null)?.blur?.();
  } catch {
    // Ignore blur errors.
  }

  const root = document.createElement('div');
  root.id = PRINT_ROOT_ID;
  root.setAttribute('aria-hidden', 'false');

  const clone = sheet.cloneNode(true) as HTMLElement;
  clone.removeAttribute('aria-hidden');
  clone.setAttribute('data-isolated-print-sheet', 'true');
  root.appendChild(clone);
  document.body.appendChild(root);
  document.body.classList.add(PRINT_BODY_CLASS);

  const finish = () => cleanupPrintClone();
  activeFinish = finish;
  window.addEventListener('afterprint', finish, { once: true });
  cleanupTimer = window.setTimeout(finish, 60000);

  if (isSafariWebKit()) {
    safariArmTimer = window.setTimeout(() => {
      safariArmTimer = null;
      if (!isolatedPrintActive) return;
      window.addEventListener('focus', finish, { once: true });
      window.addEventListener('pointerdown', finish, { once: true });
    }, 600);
    // Keep window.print() synchronous inside the direct user-gesture handler for Safari/WebKit.
    void root.offsetHeight;
    try {
      recordExportTelemetry({ action: 'print', status: 'started', label: 'isolated-pairings' });
      window.print();
      recordExportTelemetry({ action: 'print', status: 'completed', label: 'isolated-pairings' });
    } catch (err) {
      cleanupPrintClone();
      recordExportTelemetry({
        action: 'print',
        status: 'error',
        label: 'isolated-pairings',
        error: err instanceof Error ? err.message : String(err),
      });
    }
    return;
  }

  // Two animation frames guarantee that the cloned bulletin has entered layout
  // before Chromium takes its print snapshot.
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => window.print());
  });
}

// Capture before React's delegated click handler. This prevents the legacy
// in-place print path from running and removes all dependency on App wrappers.
document.addEventListener('click', event => {
  const target = event.target instanceof Element ? event.target.closest('.organizer-pairings-print') : null;
  if (!target) return;

  const panel = target.closest('.organizer-pairings-panel');
  const sheet = panel?.querySelector<HTMLElement>('.organizer-pairings-print-sheet');
  if (!sheet) return;

  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();
  printIsolated(sheet);
}, true);
