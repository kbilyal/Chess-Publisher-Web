import { applyOrganizerAuthentication, REMOTE_CLOUD_API_BASE } from '../cloud/cloudWorkspaceApi';

const clean = (value: unknown) => value == null ? '' : String(value).trim();
const enc = (value: unknown) => encodeURIComponent(String(value));

export type ArbiterSessionSummary = {
  id: string;
  name: string;
  deviceId?: string;
  createdAt?: string;
  lastSeenAt?: string;
  lastSubmitAt?: string;
  online?: boolean;
};

export type ArbiterAccessStatus = {
  ok: boolean;
  tournamentId: string;
  grant: null | {
    id: string;
    createdAt?: string;
    lastUsedAt?: string;
  };
  sessions: ArbiterSessionSummary[];
  pendingResults: number;
};

export type ArbiterSubmission = {
  id: string;
  tournamentId: string;
  round: number;
  board: number;
  whiteKey: string;
  blackKey: string;
  result: string;
  baseRevision: number;
  sessionId: string;
  arbiterName: string;
  createdAt?: string;
  updatedAt?: string;
};

export type ArbiterTournamentView = {
  id: string;
  name: string;
  revision: number;
  round: string;
  players: Array<{
    localKey: string;
    pairingNumber: number;
    name: string;
    rating: number;
    fed: string;
    fideId: string;
    title?: string;
  }>;
  pairings: {
    liveBoards: Record<string, Array<{
      board: number;
      whiteKey: string;
      blackKey: string;
      result: string;
      entryType?: string;
    }>>;
    finalizedRounds?: Record<string, boolean>;
    roundStatus?: Record<string, string>;
  };
};

type ArbiterResponseBase = {
  ok: boolean;
  role: 'arbiter';
  permissions: { pairings: true; results: true; publish: false };
  session: { id: string; name: string };
};
type ArbiterTournamentResponse = ArbiterResponseBase & {
  unchanged?: false;
  tournament: ArbiterTournamentView;
};
type ArbiterPollResponse = ArbiterTournamentResponse | (ArbiterResponseBase & {
  unchanged: true;
  tournament: Pick<ArbiterTournamentView, 'id' | 'revision'>;
});

async function request(path: string, options: {
  method?: string;
  token?: string;
  body?: unknown;
} = {}) {
  const headers = new Headers({ Accept: 'application/json' });
  applyOrganizerAuthentication(headers, options.token);
  let body: BodyInit | undefined;
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(20000)
      : undefined;
    response = await fetch(`${REMOTE_CLOUD_API_BASE}${path}`, {
      method: options.method || 'GET',
      headers,
      body,
      // Guest requests must never inherit an organizer cookie.
      credentials: path.startsWith('/api/v1/arbiter/') ? 'omit' : 'include',
      cache: 'no-store',
      ...(signal ? { signal } : {})
    });
  } catch (error: any) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new Error(path.startsWith('/api/v1/arbiter/')
        ? 'Request timed out. Check your connection. Tournament updates retry automatically; unsent results can be sent again.'
        : 'Request timed out. Check your connection and press ↕ SYNC again.');
    }
    throw new Error(error?.message || 'Arbiter Access is unavailable.');
  }

  const raw = await response.text();
  let payload: any = null;
  try { payload = raw ? JSON.parse(raw) : null; }
  catch { payload = { raw }; }

  if (!response.ok) {
    const error: any = new Error(clean(payload?.message) || `HTTP ${response.status}`);
    error.status = response.status;
    error.code = clean(payload?.error) || `http_${response.status}`;
    error.classification = clean(payload?.classification) || undefined;
    const rawRetry = response.headers?.get?.('Retry-After');
    const retrySec = rawRetry ? Math.ceil(Number(rawRetry)) : NaN;
    if (Number.isFinite(retrySec) && retrySec > 0) {
      error.retryAfterSec = Math.min(60, retrySec);
    }
    error.currentRevision = Number.isFinite(Number(payload?.currentRevision)) ? Number(payload.currentRevision) : null;
    error.payload = payload;
    throw error;
  }
  return payload;
}

export const arbiterApi = {
  organizerStatus: (organizerToken: string, tournamentId: string) =>
    request(`/api/v1/cloud/tournaments/${enc(tournamentId)}/arbiter-access`, { token: organizerToken }) as Promise<ArbiterAccessStatus>,

  createGrant: (organizerToken: string, tournamentId: string) =>
    request(`/api/v1/cloud/tournaments/${enc(tournamentId)}/arbiter-access`, {
      method: 'POST',
      token: organizerToken
    }) as Promise<ArbiterAccessStatus & { accessUrl: string }>,

  revokeGrant: (organizerToken: string, tournamentId: string) =>
    request(`/api/v1/cloud/tournaments/${enc(tournamentId)}/arbiter-access`, {
      method: 'DELETE',
      token: organizerToken
    }) as Promise<{ ok: boolean; revoked: boolean }>,

  organizerPendingResults: (organizerToken: string, tournamentId: string) =>
    request(`/api/v1/cloud/tournaments/${enc(tournamentId)}/arbiter-results`, { token: organizerToken }) as Promise<{ ok: boolean; results: ArbiterSubmission[] }>,

  acknowledgeResults: async (
    _organizerToken: string,
    _tournamentId: string,
    submissions: Array<Pick<ArbiterSubmission, 'id' | 'updatedAt'>>
  ) => {
    // Desktop Download Results is the single acknowledgement boundary.
    // Web Companion may mirror a submitted result into its working snapshot,
    // but it must never remove that submission from the pending Cloud queue.
    // This guarantees the desktop program can still download, persist, verify
    // and only then ACK the exact id + updatedAt version.
    const requested = submissions
      .map(item => ({ id: clean(item.id), updatedAt: clean(item.updatedAt) }))
      .filter(item => item.id && item.updatedAt).length;
    return { ok: true, acknowledged: 0, guarded: true, requested, deferredToDesktop: true };
  },

  join: (accessCode: string, name: string, deviceId: string) =>
    request('/api/v1/arbiter/join', {
      method: 'POST',
      body: { accessCode, name, deviceId }
    }) as Promise<{ ok: boolean; sessionToken: string; session: { id: string; name: string }; tournament: { id: string; name: string } }>,

  tournament: (sessionToken: string) =>
    request('/api/v1/arbiter/tournament', { token: sessionToken }) as Promise<ArbiterTournamentResponse>,

  // Older Workers ignore these query parameters and return the full view.
  // A conditional response is only used for routine reads, never write preflight.
  pollTournament: (sessionToken: string, known: Pick<ArbiterTournamentView, 'id' | 'revision'>) =>
    request(`/api/v1/arbiter/tournament?knownTournamentId=${enc(known.id)}&knownRevision=${enc(known.revision)}`, { token: sessionToken }) as Promise<ArbiterPollResponse>,

  submitResult: (sessionToken: string, input: {
    round: number;
    board: number;
    whiteKey: string;
    blackKey: string;
    result: string;
    baseRevision: number;
  }) => request('/api/v1/arbiter/results', {
    method: 'POST',
    token: sessionToken,
    body: input
  }) as Promise<{ ok: boolean; revision: number; unchanged?: boolean; submission: ArbiterSubmission | null }>
};
