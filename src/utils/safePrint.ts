/**
 * Safari/WebKit-safe synchronous print and delayed Blob download helpers.
 *
 * - Keeps `window.print()` inside the direct user-gesture handler (no async/timers).
 * - Guards against double-click / re-entrant export calls.
 * - Revokes object URLs only after a safe delay (default 60s) so Safari never
 *   aborts downloads before reading the Blob.
 * - Enforces a conservative Blob size guard and records lightweight telemetry.
 */

export interface ExportTelemetryEntry {
  ts: string;
  action: 'print' | 'download';
  status: 'started' | 'completed' | 'blocked-reentrant' | 'error';
  label: string;
  safari: boolean;
  bytes?: number;
  error?: string;
}

export interface SafePrintOptions {
  label?: string;
  onError?: (message: string) => void;
  beforePrint?: () => void;
  afterPrint?: () => void;
  unlockDelayMs?: number;
}

export interface SafeDownloadOptions {
  revokeDelayMs?: number;
  maxBytes?: number;
  onError?: (message: string) => void;
}

const MAX_TELEMETRY_ENTRIES = 50;
const DEFAULT_REVOKE_DELAY_MS = 60_000;
const DEFAULT_MAX_BLOB_BYTES = 25 * 1024 * 1024;
const DEFAULT_PRINT_UNLOCK_DELAY_MS = 60_000;
const SAFARI_POST_PRINT_ARM_DELAY_MS = 600;

let isPrinting = false;
let isDownloading = false;

export function isSafariWebKit(userAgent?: string): boolean {
  const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  if (!ua) return false;

  const isOtherBrowser = /(Chrome|Chromium|CriOS|Edg|EdgiOS|OPR|OPiOS|Firefox|FxiOS)/i.test(ua);
  const isIOSWebKit = /(iPad|iPhone|iPod)/i.test(ua) && /AppleWebKit/i.test(ua) && !isOtherBrowser;
  const isIPadDesktopUA =
    userAgent === undefined &&
    typeof navigator !== 'undefined' &&
    navigator.platform === 'MacIntel' &&
    (navigator.maxTouchPoints ?? 0) > 1 &&
    /AppleWebKit/i.test(ua) &&
    !isOtherBrowser;
  const isDesktopSafari = /Safari/i.test(ua) && !isOtherBrowser;
  return isIOSWebKit || isIPadDesktopUA || isDesktopSafari;
}

export function recordExportTelemetry(entry: Omit<ExportTelemetryEntry, 'ts' | 'safari'> & { safari?: boolean }): ExportTelemetryEntry {
  const record: ExportTelemetryEntry = {
    ts: new Date().toISOString(),
    safari: entry.safari ?? isSafariWebKit(),
    action: entry.action,
    status: entry.status,
    label: entry.label,
    ...(entry.bytes !== undefined ? { bytes: entry.bytes } : {}),
    ...(entry.error !== undefined ? { error: entry.error } : {}),
  };

  try {
    const win = typeof window !== 'undefined' ? (window as unknown as Record<string, unknown>) : null;
    if (win) {
      const existing = Array.isArray(win.__cpExportTelemetry) ? (win.__cpExportTelemetry as ExportTelemetryEntry[]) : [];
      existing.push(record);
      if (existing.length > MAX_TELEMETRY_ENTRIES) {
        existing.splice(0, existing.length - MAX_TELEMETRY_ENTRIES);
      }
      win.__cpExportTelemetry = existing;
      if (typeof CustomEvent === 'function' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent('cp:export-telemetry', { detail: record }));
      }
    }
  } catch {
    // Telemetry must never break exports.
  }

  return record;
}

export function triggerSafePrint(options: SafePrintOptions = {}): boolean {
  const label = options.label || 'document';
  if (isPrinting) {
    recordExportTelemetry({ action: 'print', status: 'blocked-reentrant', label });
    return false;
  }

  if (typeof window === 'undefined' || typeof window.print !== 'function') {
    const message = 'Printing is not available in this browser environment.';
    recordExportTelemetry({ action: 'print', status: 'error', label, error: message });
    options.onError?.(message);
    return false;
  }

  isPrinting = true;
  let cleanedUp = false;
  let unlockTimer: ReturnType<typeof setTimeout> | null = null;
  let armTimer: ReturnType<typeof setTimeout> | null = null;
  const safari = isSafariWebKit();

  const removeSafariListeners = () => {
    try {
      window.removeEventListener?.('focus', cleanup);
      window.removeEventListener?.('pointerdown', cleanup);
      window.removeEventListener?.('keydown', cleanup);
    } catch {
      // Ignore listener removal errors.
    }
  };

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (unlockTimer !== null) {
      clearTimeout(unlockTimer);
      unlockTimer = null;
    }
    if (armTimer !== null) {
      clearTimeout(armTimer);
      armTimer = null;
    }
    try {
      window.removeEventListener?.('afterprint', cleanup);
    } catch {
      // Ignore cleanup errors.
    }
    removeSafariListeners();
    try {
      options.afterPrint?.();
    } catch {
      // Ignore afterPrint errors so lock always releases.
    }
    isPrinting = false;
  };

  try {
    options.beforePrint?.();
    try {
      const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
      active?.blur?.();
    } catch {
      // Ignore blur errors.
    }
    if (typeof document !== 'undefined' && document.body) {
      // Force synchronous layout flush before print snapshot.
      void document.body.offsetHeight;
    }
    window.addEventListener?.('afterprint', cleanup, { once: true });
    const delay = options.unlockDelayMs ?? DEFAULT_PRINT_UNLOCK_DELAY_MS;
    if (safari && (options.unlockDelayMs === undefined || delay >= SAFARI_POST_PRINT_ARM_DELAY_MS)) {
      armTimer = setTimeout(() => {
        armTimer = null;
        if (cleanedUp) return;
        try {
          window.addEventListener?.('focus', cleanup, { once: true });
          window.addEventListener?.('pointerdown', cleanup, { once: true });
          window.addEventListener?.('keydown', cleanup, { once: true });
        } catch {
          // Ignore listener registration errors.
        }
      }, SAFARI_POST_PRINT_ARM_DELAY_MS);
    }
    recordExportTelemetry({ action: 'print', status: 'started', label });

    // Must execute synchronously inside the user gesture handler for Safari/WebKit.
    window.print();

    recordExportTelemetry({ action: 'print', status: 'completed', label });
    unlockTimer = setTimeout(cleanup, Math.max(0, delay));
    return true;
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    const message = `Could not open the print dialog for ${label}: ${detail}`;
    cleanup();
    try {
      console.error('Safe print failed:', err);
    } catch {
      // Ignore logging errors.
    }
    recordExportTelemetry({ action: 'print', status: 'error', label, error: detail });
    options.onError?.(message);
    return false;
  }
}

export function safeDownloadBlob(blob: Blob, filename: string, options: SafeDownloadOptions = {}): boolean {
  const label = filename || 'download';
  if (isDownloading) {
    recordExportTelemetry({ action: 'download', status: 'blocked-reentrant', label });
    return false;
  }

  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BLOB_BYTES;
  if (blob.size > maxBytes) {
    const message = `Export "${label}" (${Math.round(blob.size / (1024 * 1024))} MB) exceeds the safe browser download limit (${Math.round(maxBytes / (1024 * 1024))} MB). Try exporting a smaller selection or use TXT/print view.`;
    recordExportTelemetry({ action: 'download', status: 'error', label, bytes: blob.size, error: message });
    options.onError?.(message);
    return false;
  }

  isDownloading = true;
  let url = '';
  let link: HTMLAnchorElement | null = null;
  const revokeDelayMs = options.revokeDelayMs ?? DEFAULT_REVOKE_DELAY_MS;

  try {
    url = URL.createObjectURL(blob);
    link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    recordExportTelemetry({ action: 'download', status: 'started', label, bytes: blob.size });

    // Trigger synchronously inside the user gesture handler.
    link.click();

    recordExportTelemetry({ action: 'download', status: 'completed', label, bytes: blob.size });
    const capturedUrl = url;
    const capturedLink = link;
    setTimeout(() => {
      try {
        capturedLink.remove();
      } catch {
        // Ignore DOM removal errors.
      }
      try {
        URL.revokeObjectURL(capturedUrl);
      } catch {
        // Ignore revoke errors.
      }
    }, revokeDelayMs);
    return true;
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    const message = `Could not download "${label}": ${detail}`;
    try {
      link?.remove();
    } catch {
      // Ignore cleanup errors.
    }
    if (url) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore revoke errors.
      }
    }
    try {
      console.error('Safe download failed:', err);
    } catch {
      // Ignore logging errors.
    }
    recordExportTelemetry({ action: 'download', status: 'error', label, bytes: blob.size, error: detail });
    options.onError?.(message);
    return false;
  } finally {
    setTimeout(() => {
      isDownloading = false;
    }, 150);
  }
}

export async function safeCopyText(text: string): Promise<boolean> {
  const value = String(text ?? '');
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fall through to synchronous execCommand fallback for Safari/WebKit contexts.
  }

  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
    return false;
  }

  let textarea: HTMLTextAreaElement | null = null;
  try {
    textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus?.();
    textarea.select?.();
    textarea.setSelectionRange?.(0, value.length);
    const copied = typeof document.execCommand === 'function' ? Boolean(document.execCommand('copy')) : false;
    return copied;
  } catch {
    return false;
  } finally {
    try {
      textarea?.remove?.();
    } catch {
      // Ignore cleanup errors.
    }
  }
}

function escapeHtmlText(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildStandalonePrintableHtml(title: string, bodyHtml: string, extraCss = ''): string {
  const safeTitle = escapeHtmlText(title || 'Chess-Publisher Report');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${safeTitle}</title>
<style>
  @page { size: A4 portrait; margin: 12mm; }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: #fff;
    color: #0f172a;
    font: 12px/1.35 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .cp-standalone-toolbar {
    position: sticky;
    top: 0;
    z-index: 10;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 16px;
    background: #f1f5f9;
    border-bottom: 1px solid #cbd5e1;
  }
  .cp-standalone-toolbar-actions { display: flex; gap: 8px; }
  .cp-standalone-btn {
    min-height: 36px;
    padding: 6px 14px;
    border-radius: 7px;
    border: 1px solid #cbd5e1;
    background: #fff;
    color: #0f172a;
    font: 600 13px/1 system-ui, -apple-system, sans-serif;
    cursor: pointer;
  }
  .cp-standalone-btn-primary {
    background: #175d9e;
    border-color: #175d9e;
    color: #fff;
  }
  .cp-standalone-sheet {
    max-width: 210mm;
    margin: 0 auto;
    padding: 12mm;
    background: #fff;
  }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #cbd5e1; padding: 5px 7px; text-align: left; vertical-align: middle; font-variant-numeric: tabular-nums; }
  th { background: #f1f5f9; font-weight: 700; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  .no-print { display: none !important; }
  @media screen {
    body { background: #e2e8f0; }
    .cp-standalone-sheet { margin: 16px auto; box-shadow: 0 2px 14px rgba(15, 23, 42, 0.14); }
  }
  @media print {
    .cp-standalone-toolbar { display: none !important; }
    html, body { background: #fff !important; margin: 0 !important; padding: 0 !important; }
    .cp-standalone-sheet { max-width: none !important; margin: 0 !important; padding: 0 !important; box-shadow: none !important; }
  }
  ${extraCss}
</style>
</head>
<body>
  <div class="cp-standalone-toolbar">
    <span><strong>${safeTitle}</strong> — Choose &ldquo;Save as PDF&rdquo; or a printer in the print dialog.</span>
    <div class="cp-standalone-toolbar-actions">
      <button type="button" class="cp-standalone-btn cp-standalone-btn-primary" onclick="window.print()">Print / Save as PDF</button>
      <button type="button" class="cp-standalone-btn" onclick="window.close()">Close</button>
    </div>
  </div>
  <main class="cp-standalone-sheet">${bodyHtml}</main>
</body>
</html>`;
}

export function __resetSafePrintLocksForTests(): void {
  isPrinting = false;
  isDownloading = false;
}
