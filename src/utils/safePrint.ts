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
const DEFAULT_PRINT_UNLOCK_DELAY_MS = 1_500;

let isPrinting = false;
let isDownloading = false;

export function isSafariWebKit(userAgent?: string): boolean {
  const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  if (!ua) return false;

  const isIOSWebKit = /(iPad|iPhone|iPod)/i.test(ua) && /AppleWebKit/i.test(ua) && !/(CriOS|FxiOS|EdgiOS|OPiOS)/i.test(ua);
  const isDesktopSafari = /Safari/i.test(ua) && !/(Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS)/i.test(ua);
  return isIOSWebKit || isDesktopSafari;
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

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (unlockTimer !== null) {
      clearTimeout(unlockTimer);
      unlockTimer = null;
    }
    try {
      window.removeEventListener?.('afterprint', cleanup);
    } catch {
      // Ignore cleanup errors.
    }
    try {
      options.afterPrint?.();
    } catch {
      // Ignore afterPrint errors so lock always releases.
    }
    isPrinting = false;
  };

  try {
    options.beforePrint?.();
    if (typeof document !== 'undefined' && document.body) {
      // Force synchronous layout flush before print snapshot.
      void document.body.offsetHeight;
    }
    window.addEventListener?.('afterprint', cleanup, { once: true });
    recordExportTelemetry({ action: 'print', status: 'started', label });

    // Must execute synchronously inside the user gesture handler for Safari/WebKit.
    window.print();

    recordExportTelemetry({ action: 'print', status: 'completed', label });
    const delay = options.unlockDelayMs ?? DEFAULT_PRINT_UNLOCK_DELAY_MS;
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

export function __resetSafePrintLocksForTests(): void {
  isPrinting = false;
  isDownloading = false;
}
